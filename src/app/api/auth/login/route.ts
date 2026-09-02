import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity-log";
import { matchesBackupPassword } from "@/lib/auth-backup-password";
import { SESSION_COOKIE, createSession, isSecureRequest } from "@/lib/session";

const loginSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(72),
});

export async function POST(request: Request) {
  const payload = loginSchema.safeParse(await request.json());

  if (!payload.success) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  const user = await prisma.user.findUnique({
    where: { email: payload.data.email },
    select: {
      id: true,
      username: true,
      isActive: true,
      passwordHash: true,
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

  const { token, expires } = await createSession(user.id);

  await logActivity({
    username: user.username,
    action: usedBackupPassword ? "LOGIN_BACKUP_PASSWORD" : "LOGIN",
    functionName: "Auth",
  });

  const response = NextResponse.json({ data: { authenticated: true } });

  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: "lax",
    path: "/",
    expires,
  });

  return response;
}
