// Starts "Connect Gmail": sends the signed-in user to Google's consent screen.
import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { buildConsentUrl, googleClient } from "@/lib/google/api";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));
  if (!googleClient()) {
    return NextResponse.redirect(new URL("/statements?gmail=not_configured", request.url));
  }

  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(buildConsentUrl(request.nextUrl.origin, state));
  res.cookies.set("g_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/api/google",
    maxAge: 600,
  });
  return res;
}
