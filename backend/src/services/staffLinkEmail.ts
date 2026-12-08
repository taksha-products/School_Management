import type { PasswordTokenPurpose } from "../models/PasswordToken";
import { appUrl, sendEmail, type SendEmailResult } from "./email";

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const formatExpiry = (date: Date): string =>
  date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });

/**
 * Emails a staff member their one-time link to set (invite) or reset their password.
 * The link itself is never shown to the admin.
 */
export const emailStaffLink = async (params: {
  to: { name: string; email: string };
  schoolName: string;
  purpose: PasswordTokenPurpose;
  token: string;
  expiresAt: Date;
}): Promise<SendEmailResult> => {
  const { to, schoolName, purpose, token, expiresAt } = params;
  const link = `${appUrl()}/set-password?token=${encodeURIComponent(token)}`;
  const invite = purpose === "invite";
  const expiry = formatExpiry(expiresAt);

  const subject = invite
    ? `Set up your ${schoolName} staff account`
    : `Reset your ${schoolName} staff password`;
  const intro = invite
    ? `${schoolName} has added you as staff on EduNex. Set your password to sign in.`
    : `Your school admin at ${schoolName} sent you a link to choose a new password.`;
  const action = invite ? "Set your password" : "Choose a new password";

  const text = [
    `Hi ${to.name},`,
    "",
    intro,
    "",
    `${action}: ${link}`,
    "",
    `This link works once and expires on ${expiry} (IST). Then sign in with ${to.email}.`,
    "If you weren't expecting this email, you can ignore it.",
    "",
    schoolName
  ].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;background:#f4f5f6;font-family:Arial,Helvetica,sans-serif;color:#141414">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f6;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:16px;padding:28px">
<tr><td>
<p style="margin:0 0 4px;font-size:13px;color:#6b7280">${escapeHtml(schoolName)}</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">Hi ${escapeHtml(to.name)},</h1>
<p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#374151">${escapeHtml(intro)}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 20px;border-radius:10px">${escapeHtml(action)}</a></p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#6b7280">This link works once and expires on ${escapeHtml(expiry)} (IST). Then sign in with <strong>${escapeHtml(to.email)}</strong>.</p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#6b7280">If the button doesn't work, copy this address into your browser:<br><span style="word-break:break-all;color:#374151">${escapeHtml(link)}</span></p>
<p style="margin:16px 0 0;font-size:12px;color:#9ca3af">If you weren't expecting this email, you can ignore it.</p>
</td></tr></table>
</td></tr></table>
</body></html>`;

  return sendEmail({ to: { address: to.email, name: to.name }, subject, html, text });
};
