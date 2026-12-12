import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  SYSTEM_SAVING_BASE_RATE_ID,
} from "@/lib/savings-policy";

type PrismaExecutor = typeof prisma | Prisma.TransactionClient;

const DAY_MS = 86_400_000;
const POLICY_PRIORITY = {
  BASIC: 1,
  PERIOD: 2,
  PROMOTIONAL: 3,
} as const;

export function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function addMonths(date: Date, months: number) {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

export function calculateDailyInterestDecimal(
  principal: Prisma.Decimal,
  annualRatePercent: Prisma.Decimal,
) {
  return principal.mul(annualRatePercent).div(100).div(365).toDecimalPlaces(2);
}

export async function resolveCurrentSavingRate(
  bankId: string | null,
  executor: PrismaExecutor = prisma,
  at = new Date(),
) {
  if (!bankId) {
    const systemBase = await executor.systemSavingBaseRate.findUnique({
      where: { id: SYSTEM_SAVING_BASE_RATE_ID },
    });

    return {
      annualRatePercent: systemBase?.annualRatePercent ?? new Prisma.Decimal(0),
      source: "SYSTEM_BASIC",
    };
  }

  const policies = await executor.savingInterestPolicy.findMany({
    where: {
      bankId,
      isActive: true,
      OR: [
        { type: { in: ["BASIC", "PROMOTIONAL"] } },
        {
          type: "PERIOD",
          startDate: { lte: at },
          endDate: { gte: at },
        },
      ],
    },
    orderBy: { createdAt: "desc" },
  });

  const selected = policies.sort((first, second) => {
    const priorityDiff =
      POLICY_PRIORITY[second.type] - POLICY_PRIORITY[first.type];

    if (priorityDiff !== 0) {
      return priorityDiff;
    }

    return Number(second.annualRatePercent.sub(first.annualRatePercent));
  })[0];

  if (selected) {
    return {
      annualRatePercent: selected.annualRatePercent,
      source: selected.type,
    };
  }

  const systemBase = await executor.systemSavingBaseRate.findUnique({
    where: { id: SYSTEM_SAVING_BASE_RATE_ID },
  });

  return {
    annualRatePercent: systemBase?.annualRatePercent ?? new Prisma.Decimal(0),
    source: "SYSTEM_BASIC",
  };
}

export async function resolveBasicSavingRate(
  bankId: string | null,
  executor: PrismaExecutor = prisma,
) {
  const bankBasic = bankId
    ? await executor.savingInterestPolicy.findFirst({
        where: {
          bankId,
          type: "BASIC",
          isActive: true,
        },
        orderBy: { updatedAt: "desc" },
      })
    : null;

  if (bankBasic) {
    return bankBasic.annualRatePercent;
  }

  const systemBase = await executor.systemSavingBaseRate.findUnique({
    where: { id: SYSTEM_SAVING_BASE_RATE_ID },
  });

  return systemBase?.annualRatePercent ?? new Prisma.Decimal(0);
}

type SavingRecord = Prisma.SavingGetPayload<{ include: { account: true } }>;

/** Adds one row of interest per day after `lastAccruedAt`, up to `until`. */
async function accrueDays(
  saving: SavingRecord,
  until: Date,
  tx: Prisma.TransactionClient,
) {
  const lastAccruedAt = startOfUtcDay(saving.lastAccruedAt ?? saving.startDate);

  if (lastAccruedAt >= until) {
    return saving;
  }

  const days = Math.floor((until.getTime() - lastAccruedAt.getTime()) / DAY_MS);
  let accruedInterest = saving.accruedInterest;
  const accrualRows = [];

  for (let index = 1; index <= days; index += 1) {
    const accrualDate = new Date(lastAccruedAt.getTime() + index * DAY_MS);
    const interestAmount = calculateDailyInterestDecimal(
      saving.principalRemaining,
      saving.interestRate,
    );
    accruedInterest = accruedInterest.plus(interestAmount);

    accrualRows.push({
      savingId: saving.id,
      accrualDate,
      principal: saving.principalRemaining,
      annualRatePercent: saving.interestRate,
      interestAmount,
      accruedInterestAfter: accruedInterest,
    });
  }

  await tx.savingDailyAccrual.createMany({
    data: accrualRows,
    skipDuplicates: true,
  });

  await tx.savingHistory.create({
    data: {
      savingId: saving.id,
      action: "DAILY_ACCRUAL",
      principalChange: new Prisma.Decimal(0),
      interestChange: accruedInterest.sub(saving.accruedInterest),
      principalBalanceAfter: saving.principalRemaining,
      note: `Accrued ${days} day(s)`,
    },
  });

  return tx.saving.update({
    where: { id: saving.id },
    data: { accruedInterest, lastAccruedAt: until },
    include: { account: true },
  });
}

/**
 * Savings that were accrued past their maturity date (before auto renewal
 * existed) fall back to the interest of the term only, on the principal that
 * is still in the saving. The days after maturity are then accrued again in
 * the renewed term.
 */
async function rewindToMaturity(
  saving: SavingRecord,
  maturityDay: Date,
  tx: Prisma.TransactionClient,
) {
  const termRows = await tx.savingDailyAccrual.findMany({
    where: {
      savingId: saving.id,
      accrualDate: { gt: startOfUtcDay(saving.startDate), lte: maturityDay },
    },
  });
  const accruedInterest = termRows.reduce(
    (sum, row) =>
      sum.plus(
        row.interestAmount
          .mul(saving.principalRemaining)
          .div(row.principal)
          .toDecimalPlaces(2),
      ),
    new Prisma.Decimal(0),
  );

  await tx.savingDailyAccrual.deleteMany({
    where: { savingId: saving.id, accrualDate: { gt: maturityDay } },
  });

  return tx.saving.update({
    where: { id: saving.id },
    data: { accruedInterest, lastAccruedAt: maturityDay },
    include: { account: true },
  });
}

/**
 * Starts the next term on the maturity date: the term's interest is added to
 * the principal and the rates are those in force on that date. Returns null
 * when no rate is configured.
 */
async function renewSaving(saving: SavingRecord, tx: Prisma.TransactionClient) {
  const startDate = saving.maturityDate;
  const { bankId } = saving.account;
  const { annualRatePercent } = await resolveCurrentSavingRate(bankId, tx, startDate);

  if (annualRatePercent.lte(0) || saving.termMonths <= 0) {
    return null;
  }

  const basicRate = await resolveBasicSavingRate(bankId, tx);
  const interest = saving.accruedInterest;
  const principal = saving.principalRemaining.plus(interest);

  await tx.savingHistory.create({
    data: {
      savingId: saving.id,
      action: "AUTO_RENEWAL",
      principalChange: interest,
      interestChange: interest,
      principalBalanceAfter: principal,
      note: `Tự gia hạn ${saving.termMonths} tháng, lãi suất ${annualRatePercent.toString()}%`,
    },
  });

  return tx.saving.update({
    where: { id: saving.id },
    data: {
      principal,
      principalRemaining: principal,
      interestRate: annualRatePercent,
      basicInterestRateAtOpen: basicRate,
      startDate,
      maturityDate: addMonths(startDate, saving.termMonths),
      accruedInterest: new Prisma.Decimal(0),
      lastAccruedAt: startOfUtcDay(startDate),
    },
    include: { account: true },
  });
}

async function settleSaving(
  savingId: string,
  tx: Prisma.TransactionClient,
  now: Date,
) {
  // Row lock: concurrent requests (layout + page, two withdrawals) queue here
  // and then see each other's result.
  await tx.$queryRaw`SELECT id FROM "Saving" WHERE id = ${savingId} FOR UPDATE`;

  let saving = await tx.saving.findUnique({
    where: { id: savingId },
    include: { account: true },
  });

  if (!saving || saving.status !== "ACTIVE" || saving.principalRemaining.lte(0)) {
    return saving;
  }

  const today = startOfUtcDay(now);

  // One pass per term that has ended, then the running term.
  for (;;) {
    const maturityDay = startOfUtcDay(saving.maturityDate);

    if (maturityDay > today) {
      return accrueDays(saving, today, tx);
    }

    const lastAccruedAt = startOfUtcDay(saving.lastAccruedAt ?? saving.startDate);
    saving =
      lastAccruedAt > maturityDay
        ? await rewindToMaturity(saving, maturityDay, tx)
        : await accrueDays(saving, maturityDay, tx);

    const renewed: SavingRecord | null = await renewSaving(saving, tx);

    if (!renewed) {
      return saving;
    }

    saving = renewed;
  }
}

/**
 * Brings a saving up to date: daily interest, plus automatic renewal of every
 * term that has matured without being withdrawn.
 */
export async function accrueSavingUntilToday(
  savingId: string,
  executor: PrismaExecutor = prisma,
  now = new Date(),
) {
  if (typeof (executor as typeof prisma).$transaction === "function") {
    return (executor as typeof prisma).$transaction((tx) =>
      settleSaving(savingId, tx, now),
    );
  }

  return settleSaving(savingId, executor, now);
}

export async function accrueActiveSavingsForUser(userId: string) {
  const savings = await prisma.saving.findMany({
    where: {
      status: "ACTIVE",
      account: { userId },
    },
    select: { id: true },
  });

  for (const saving of savings) {
    await accrueSavingUntilToday(saving.id);
  }
}
