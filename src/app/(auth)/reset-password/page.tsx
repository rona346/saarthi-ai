import { EmailFlow } from "@/features/auth/email-flow";

export default function ResetPasswordPage() {
  return <EmailFlow mode="reset" />;
}
