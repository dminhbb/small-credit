import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export const SESSION_COOKIE = "sc_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60; // 60 minutes — matches the login page copy

type SessionUser = Prisma.UserGetPayload<{ include: { bank: true } }>;

function hashToken(token: string): string {
  // The cookie carries a 256-bit random token; only its hash is stored, so a
  // leaked DB row can't be replayed as a session cookie by itself.
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Issues a new DB-backed session for a user (self-hosted auth: no Supabase
 * involved). The raw token goes in the cookie; only its hash is persisted.
 */
export async function createSession(userId: string): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);

  await prisma.session.create({
    data: { sessionToken: hashToken(token), userId, expires },
  });

  // Opportunistic cleanup so the table doesn't grow unbounded. Best-effort:
  // must never block or fail a login.
  prisma.session
    .deleteMany({ where: { expires: { lt: new Date() } } })
    .catch(() => undefined);

  return { token, expires };
}

/**
 * Resolves a session cookie value to its user (with bank) in a single query.
 * Returns null for a missing, unknown, or expired token.
 */
export async function getSessionUser(
  token: string | undefined | null,
): Promise<SessionUser | null> {
  if (!token) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { sessionToken: hashToken(token) },
    include: { user: { include: { bank: true } } },
  });

  if (!session) {
    return null;
  }

  if (session.expires < new Date()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }

  return session.user;
}

export async function deleteSession(token: string | undefined | null): Promise<void> {
  if (!token) {
    return;
  }

  await prisma.session
    .deleteMany({ where: { sessionToken: hashToken(token) } })
    .catch(() => undefined);
}

/** Invalidates every other active session for a user, e.g. after a password reset. */
export async function deleteAllSessionsForUser(userId: string): Promise<void> {
  await prisma.session.deleteMany({ where: { userId } });
}

/**
 * Whether the session cookie should carry the `Secure` attribute. Deriving
 * this from `NODE_ENV === "production"` would break self-hosted/portable
 * deployments served over plain HTTP (e.g. `npm run start` on a LAN IP):
 * browsers silently drop Secure cookies set over HTTP, so login would look
 * like it succeeded but no cookie would actually be kept. Instead this
 * checks whether the request itself arrived over HTTPS, directly or via a
 * reverse proxy's `x-forwarded-proto` header.
 */
export function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto");

  if (forwardedProto) {
    return forwardedProto.split(",")[0]?.trim().toLowerCase() === "https";
  }

  return new URL(request.url).protocol === "https:";
}
