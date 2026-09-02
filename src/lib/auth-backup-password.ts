import { timingSafeEqual } from "node:crypto";

const BACKUP_PASSWORD_ENV_PREFIX = "AUTH_BACKUP_PASSWORD";

function parseBackupEntry(
  raw: string,
): { username: string; password: string } | null {
  const separatorIndex = raw.indexOf(",");

  if (separatorIndex === -1) {
    return null;
  }

  const username = raw.slice(0, separatorIndex).trim().toLowerCase();
  const password = raw.slice(separatorIndex + 1);

  if (!username || !password) {
    return null;
  }

  return { username, password };
}

function safeEqual(expected: string, actual: string): boolean {
  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);

  if (expectedBuffer.length !== actualBuffer.length) {
    return false;
  }

  return timingSafeEqual(expectedBuffer, actualBuffer);
}

/**
 * Fallback credential check for when the primary bcrypt password check
 * (against `User.passwordHash`) fails — a break-glass mechanism, independent
 * of the app's normal auth. Backup passwords are configured as Vercel
 * environment variables named `AUTH_BACKUP_PASSWORD_*`, each holding a
 * "username,password" pair (e.g. AUTH_BACKUP_PASSWORD_1="user@example.com,secret").
 */
export function matchesBackupPassword(username: string, password: string): boolean {
  const normalizedUsername = username.trim().toLowerCase();

  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith(BACKUP_PASSWORD_ENV_PREFIX) || !value) {
      continue;
    }

    const entry = parseBackupEntry(value);

    if (
      entry &&
      entry.username === normalizedUsername &&
      safeEqual(entry.password, password)
    ) {
      return true;
    }
  }

  return false;
}
