import "server-only";

import nodemailer from "nodemailer";
import { getMailEnv } from "../env";

export async function deliverAuthEmail(message: {
  to: string;
  subject: string;
  text: string;
}) {
  try {
    const env = getMailEnv();
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      requireTLS: env.SMTP_PORT !== 465,
      tls: { minVersion: "TLSv1.2" },
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    const info = await transport.sendMail({
      ...message,
      from: { name: "Saarthi AI", address: env.EMAIL_FROM },
    });
    if (info.accepted.length !== 1) throw new Error("SMTP did not accept the message.");
  } catch {
    // Provider errors may include addresses, credentials, or message content.
    console.error("Saarthi authentication email delivery failed.");
  }
}
