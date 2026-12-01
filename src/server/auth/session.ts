import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from ".";

export async function getVerifiedStudent() {
  const requestHeaders = await headers();
  if (!requestHeaders.has("cookie")) return null;

  const result = await getAuth().api.getSession({
    headers: requestHeaders,
    query: { disableRefresh: true, disableCookieCache: true },
  });
  if (!result?.user.emailVerified) return null;

  return { id: result.user.id, name: result.user.name };
}

export async function requireVerifiedStudent() {
  const student = await getVerifiedStudent();
  if (!student) redirect("/login");
  return student;
}
