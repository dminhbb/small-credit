import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity-log";
import { matchesBackupPassword } from "@/lib/auth-backup-password";
import {
  FALLBACK_SESSION_COOKIE,
  FALLBACK_SESSION_MAX_AGE,
  createFallbackSessionToken,
} from "@/lib/fallback-session";
import {
  createSupabaseUser,
  findSupabaseUserByEmail,
  updateSupabaseUserPassword,
} from "@/lib/supabase-user-admin";

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(72),
});

async function syncSupabaseUser(
  email: string,
  password: string,
  profile: { fullName: string; role: string; isActive: boolean },
): Promise<void> {
  const authUser = await findSupabaseUserByEmail(email);

  if (authUser) {
    await updateSupabaseUserPassword(email, password);
  } else {
    await createSupabaseUser(email, password, profile);
  }
}

export async function POST(request: Request) {
  const payload = loginSchema.safeParse(await request.json());

  if (!payload.success) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { email: payload.data.email },
    select: {
      isActive: true,
      passwordHash: true,
      fullName: true,
      role: true,
    },
  });

  if (!user || !user.isActive) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  let passwordMatches = await bcrypt.compare(
    payload.data.password,
    user.passwordHash,
  );
  let usedBackupPassword = false;

  if (
    !passwordMatches &&
    matchesBackupPassword(payload.data.email, payload.data.password)
  ) {
    passwordMatches = true;
    usedBackupPassword = true;
  }

  if (!passwordMatches) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const profile = {
    fullName: user.fullName,
    role: user.role,
    isActive: user.isActive,
  };

  // Backup-password logins must not depend on Supabase: that dependency is
  // exactly what the backup path exists to route around. Sync to Supabase on
  // a best-effort basis and authenticate via a self-contained signed cookie
  // instead of the Supabase session.
  if (usedBackupPassword) {
    await logActivity({
      username: payload.data.email,
      action: "LOGIN_BACKUP_PASSWORD",
      functionName: "Auth",
    });

    try {
      await syncSupabaseUser(payload.data.email, payload.data.password, profile);
    } catch (error) {
      console.error(
        "[auth/login] Supabase sync failed during backup-password login",
        error,
      );
    }

    const response = NextResponse.json({
      data: { synchronized: true, fallbackSession: true },
    });

    response.cookies.set(
      FALLBACK_SESSION_COOKIE,
      createFallbackSessionToken(payload.data.email),
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: FALLBACK_SESSION_MAX_AGE,
      },
    );

    return response;
  }

  try {
    await syncSupabaseUser(payload.data.email, payload.data.password, profile);
  } catch (error) {
    console.error("[auth/login] Supabase sync failed", error);
    return NextResponse.json(
      { error: "Authentication account could not be synchronized" },
      { status: 503 },
    );
  }

  return NextResponse.json({ data: { synchronized: true } });
}
