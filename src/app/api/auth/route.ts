import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  createSessionToken,
  isPasswordProtectionEnabled,
  isRequestAuthorized,
  verifyAccessPassword,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const protectedMode = isPasswordProtectionEnabled();
  const authenticated = await isRequestAuthorized();
  return NextResponse.json({
    protected: protectedMode,
    authenticated,
  });
}

export async function POST(req: Request) {
  if (!isPasswordProtectionEnabled()) {
    return NextResponse.json({
      ok: true,
      protected: false,
      authenticated: true,
    });
  }

  try {
    const body = await req.json();
    const password = typeof body?.password === "string" ? body.password : "";

    if (!password || !verifyAccessPassword(password)) {
      return NextResponse.json(
        { error: "Password atau PIN salah." },
        { status: 401 }
      );
    }

    const { token, maxAge } = createSessionToken();
    const res = NextResponse.json({
      ok: true,
      protected: true,
      authenticated: true,
    });

    res.cookies.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge,
    });

    return res;
  } catch {
    return NextResponse.json(
      { error: "Permintaan login tidak valid." },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const res = NextResponse.json({
    ok: true,
    authenticated: false,
  });
  res.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
