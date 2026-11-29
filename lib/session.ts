import "server-only";

import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "user_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days

export interface UserSession {
  email: string;
  organization_id: string;
}

function getSecret(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set and at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(session: UserSession): Promise<string> {
  return new SignJWT({
    email: session.email,
    organization_id: session.organization_id,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(getSecret());
}

export async function verifySession(
  token: string | undefined,
): Promise<UserSession | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret(), {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.email !== "string" ||
      typeof payload.organization_id !== "string"
    ) {
      return null;
    }
    return { email: payload.email, organization_id: payload.organization_id };
  } catch {
    return null;
  }
}
