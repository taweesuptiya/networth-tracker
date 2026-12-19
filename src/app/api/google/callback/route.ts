// Google sends the user back here after consent. Saves the refresh token for
// the signed-in user (RLS: own rows only). The token is never logged or shown.
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { exchangeCode, gmailProfileEmail } from "@/lib/google/api";

export const dynamic = "force-dynamic";

function back(request: NextRequest, status: string) {
  const res = NextResponse.redirect(new URL(`/statements?gmail=${status}`, request.url));
  res.cookies.set("g_oauth_state", "", { path: "/api/google", maxAge: 0 });
  return res;
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", request.url));

  const params = request.nextUrl.searchParams;
  const state = params.get("state");
  const expected = request.cookies.get("g_oauth_state")?.value;
  if (!state || !expected || state !== expected) return back(request, "bad_state");
  if (params.get("error")) return back(request, "denied");
  const code = params.get("code");
  if (!code) return back(request, "denied");

  try {
    const { accessToken, refreshToken } = await exchangeCode(code, request.nextUrl.origin);
    if (!refreshToken) return back(request, "no_refresh_token");
    const email = await gmailProfileEmail(accessToken);
    const { error } = await supabase
      .from("google_connections")
      .upsert(
        { user_id: user.id, email, refresh_token: refreshToken, last_error: null },
        { onConflict: "user_id,email" }
      );
    if (error) return back(request, "save_failed");
    return back(request, "connected");
  } catch {
    return back(request, "failed");
  }
}
