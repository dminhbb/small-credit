import { NextResponse } from "next/server";
import { FALLBACK_SESSION_COOKIE } from "@/lib/fallback-session";

export async function POST() {
  const response = NextResponse.json({ data: { loggedOut: true } });

  response.cookies.set(FALLBACK_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return response;
}
