import "server-only";

import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession, type UserSession } from "./session";

export const isAuthorized = async (): Promise<UserSession | null> => {
  const cookieStore = await cookies();
  return verifySession(cookieStore.get(SESSION_COOKIE)?.value);
};
