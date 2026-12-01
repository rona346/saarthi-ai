import type { Metadata } from "next";
import { AuthPage } from "@/features/auth/auth-page";

export const metadata: Metadata = { title: "Sign up | Saarthi AI" };

export default function SignupPage() {
  return <AuthPage mode="signup" />;
}
