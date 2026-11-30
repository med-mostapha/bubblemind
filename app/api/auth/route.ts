import scaleKit from "@/lib/scalekit";
import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    // Reuse a pending state if there is one: a duplicate request to this
    // route (e.g. a double click or a client-side navigation followed by a
    // full one) must not overwrite the state already sent to ScaleKit.
    // The callback deletes the cookie after use, and it expires after 10 min.
    const cookieStore = await cookies();
    const existing = cookieStore.get("sk_state")?.value;
    const state =
      existing && /^[0-9a-f]{32}$/.test(existing)
        ? existing
        : crypto.randomBytes(16).toString("hex");
    cookieStore.set("sk_state", state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 10,
    });
    const rediretctUrl = process.env.SCALEKIT_REDIRECT_URI;
    const options = {
      scopes: ["openid", "profile", "email", "offline_access"],
      state,
    };
    const authorizationUrl = scaleKit.getAuthorizationUrl(
      rediretctUrl!,
      options,
    );
    return NextResponse.redirect(authorizationUrl);
  } catch (error) {
    console.error("Error during authentication:", error);
    return NextResponse.json(
      { error: "Authentication failed to generate authorization URL" },
      { status: 500 },
    );
  }
}
