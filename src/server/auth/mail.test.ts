import { describe, expect, it, vi } from "vitest";
import { deliverAuthEmail } from "./mail";
import { withAuthDiagnosticContext } from "./diagnostics";

vi.mock("server-only", () => ({}));

const { createTransport, getMailEnv } = vi.hoisted(() => ({
  createTransport: vi.fn(),
  getMailEnv: vi.fn(),
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("../env", () => ({ getMailEnv }));

describe("authentication mail diagnostics", () => {
  it("diagnoses SMTP rejection without exposing message data", async () => {
    getMailEnv.mockReturnValue({
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: 587,
      SMTP_USER: "synthetic-user",
      SMTP_PASS: "synthetic-secret",
      EMAIL_FROM: "no-reply@example.test",
    });
    createTransport.mockReturnValue({
      sendMail: vi.fn().mockRejectedValue(new Error("secret recipient and token")),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await withAuthDiagnosticContext("mail-test-correlation", () =>
        deliverAuthEmail({
          to: "student@example.test",
          subject: "Reset",
          text: "token=private-reset-token",
        }),
      );
      const diagnostic = output.mock.calls.flat().join(" ");
      expect(diagnostic).toContain("smtp_delivery_failed");
      expect(diagnostic).toContain("mail-test-correlation");
      expect(diagnostic).not.toContain("student@example.test");
      expect(diagnostic).not.toContain("private-reset-token");
      expect(diagnostic).not.toContain("synthetic-secret");
    } finally {
      output.mockRestore();
    }
  });

  it("diagnoses mail configuration failure without changing delivery behavior", async () => {
    getMailEnv.mockImplementation(() => {
      throw new Error("missing SMTP_PASS");
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await withAuthDiagnosticContext("mail-config-correlation", () =>
        deliverAuthEmail({
          to: "student@example.test",
          subject: "Reset",
          text: "private content",
        }),
      );
      expect(createTransport).not.toHaveBeenCalled();
      const diagnostic = output.mock.calls.flat().join(" ");
      expect(diagnostic).toContain("mail_config_invalid");
      expect(diagnostic).not.toContain("missing SMTP_PASS");
    } finally {
      output.mockRestore();
    }
  });

  it("does not reject delivery when the diagnostic sink throws", async () => {
    getMailEnv.mockReturnValue({
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: 587,
      SMTP_USER: "synthetic-user",
      SMTP_PASS: "synthetic-secret",
      EMAIL_FROM: "no-reply@example.test",
    });
    createTransport.mockReturnValue({
      sendMail: vi.fn().mockRejectedValue(new Error("private SMTP failure")),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("diagnostic sink unavailable");
    });
    try {
      await expect(
        withAuthDiagnosticContext("mail-sink-failure-correlation", () =>
          deliverAuthEmail({
            to: "student@example.test",
            subject: "Reset",
            text: "token=private-reset-token",
          }),
        ),
      ).resolves.toBeUndefined();
    } finally {
      output.mockRestore();
    }
  });
});
