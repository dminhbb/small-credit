import { createHmac, timingSafeEqual } from "node:crypto";

export const FALLBACK_SESSION_COOKIE = "sc_fallback_session";
export const FALLBACK_SESSION_MAX_AGE = 60 * 60; // seconds — matches the app's stated session lifetime

function getSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;

  if (!secret) {
    throw new Error(
      "Missing AUTH_SECRET (or NEXTAUTH_SECRET) required to sign fallback sessions",
    );
  }

  return secret;
}

function sign(payload: string): string {
  return createHmac("sha256", getSecret()).update(payload).digest("base64url");
}

/**
 * Stateless session used only when a backup password login succeeds while
 * Supabase Auth itself is unavailable. It never touches Supabase, so
 * proxy.ts and getServerSession() can authenticate the user even during a
 * full Supabase outage.
 */
export function createFallbackSessionToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email, exp: Date.now() + FALLBACK_SESSION_MAX_AGE * 1000 }),
    "utf8",
  ).toString("base64url");

  return `${payload}.${sign(payload)}`;
}

export function verifyFallbackSessionToken(
  token: string | undefined | null,
): string | null {
  if (!token) {
    return null;
  }

  const [payload, signature] = token.split(".");

  if (!payload || !signature) {
    return null;
  }

  const expectedSignature = sign(payload);
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expectedSignature);

  if (
    signatureBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(signatureBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      email?: string;
      exp?: number;
    };

    if (!data.email || !data.exp || data.exp < Date.now()) {
      return null;
    }

    return data.email;
  } catch {
    return null;
  }
}
