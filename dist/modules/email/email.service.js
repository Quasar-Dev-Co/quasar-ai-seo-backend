import { createRequire } from "node:module";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
const require = createRequire(import.meta.url);
const nodemailer = require("nodemailer");
let transporter = null;
function getTransporter() {
    if (!env.SMTP_HOST || !env.SMTP_USER) {
        return null;
    }
    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: env.SMTP_HOST,
            port: env.SMTP_PORT,
            secure: env.SMTP_SECURE,
            auth: {
                user: env.SMTP_USER,
                pass: env.SMTP_PASS,
            },
        });
    }
    return transporter;
}
function getFromAddress() {
    if (env.SMTP_FROM)
        return env.SMTP_FROM;
    if (env.SMTP_FROM_EMAIL) {
        return env.SMTP_FROM_NAME ? `${env.SMTP_FROM_NAME} <${env.SMTP_FROM_EMAIL}>` : env.SMTP_FROM_EMAIL;
    }
    return "Quasar AI SEO <noreply@quasarasoft.com>";
}
export const emailService = {
    isConfigured() {
        return getTransporter() !== null;
    },
    async sendPasswordResetEmail(toEmail, resetLink) {
        const t = getTransporter();
        const html = `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 20px;">
    <tr>
      <td align="center">
        <table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb 0%,#7c3aed 50%,#ec4899 100%);padding:32px 40px;text-align:center;">
              <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;letter-spacing:-0.03em;">QuasarAISEO</h1>
              <p style="margin:6px 0 0;color:#fff;font-size:13px;opacity:0.85;">Password Reset Request</p>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:36px 40px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">We received a request to reset your password for your QuasarAISEO account.</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#334155;">Click the button below to set a new password. This link will expire in <strong>30 minutes</strong>.</p>
              <!-- Button -->
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding:8px 0 28px;">
                    <a href="${resetLink}" style="display:inline-block;padding:14px 36px;background:linear-gradient(135deg,#2563eb 0%,#7c3aed 50%,#ec4899 100%);color:#fff;text-decoration:none;font-size:15px;font-weight:700;border-radius:12px;letter-spacing:-0.01em;">Reset My Password</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#64748b;">Or copy this link into your browser:</p>
              <p style="margin:0 0 24px;padding:12px 16px;background:#f1f5f9;border-radius:8px;font-size:12px;color:#475569;word-break:break-all;font-family:monospace;">${resetLink}</p>
              <p style="margin:0 0 0;font-size:13px;line-height:1.6;color:#64748b;">If you didn't request this, you can safely ignore this email. Your password will not be changed.</p>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding:24px 40px;background:#f8fafc;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">&copy; 2026 QuasarAISEO. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
        const text = `QuasarAISEO — Password Reset

We received a request to reset your password for your QuasarAISEO account.

Click the link below to set a new password (expires in 30 minutes):
${resetLink}

If you didn't request this, you can safely ignore this email. Your password will not be changed.`;
        if (!t) {
            // Dev mode: no SMTP configured — log the link so it can be tested
            logger.warn({ to: toEmail, resetLink }, "SMTP not configured — password reset link (dev mode)");
            return { sent: false };
        }
        try {
            await t.sendMail({
                from: getFromAddress(),
                to: toEmail,
                subject: "Reset your QuasarAISEO password",
                html,
                text,
            });
            logger.info({ to: toEmail }, "Password reset email sent");
            return { sent: true };
        }
        catch (err) {
            logger.error({ err, to: toEmail }, "Failed to send password reset email");
            return { sent: false, error: err instanceof Error ? err.message : "Unknown error" };
        }
    },
};
//# sourceMappingURL=email.service.js.map