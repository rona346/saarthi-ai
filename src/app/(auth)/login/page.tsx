import type { Metadata } from "next";
import { AuthPage } from "@/features/auth/auth-page";

export const metadata: Metadata = { title: "Sign in | Saarthi AI" };

export default function LoginPage() {
  return <AuthPage mode="login" />;
}
