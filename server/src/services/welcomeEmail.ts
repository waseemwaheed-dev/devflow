import { config } from '../config.js';
import { escapeHtml, sendMail } from '../lib/mailer.js';

/**
 * "Congratulations, your account has been created" email, sent once when an account is made
 * (email sign-up or a first Google/GitHub sign-in). Never awaited by the caller: a mail problem
 * must not stop the sign-up.
 */
export function sendWelcomeEmail(user: { name: string; email: string }) {
  const first = user.name.trim().split(/\s+/)[0] || user.name;
  const url = config.APP_URL;
  const steps = ['Create your organization, or join one you were invited to', 'Add a project and plan the work on its board', 'Invite your team and assign tasks'];

  const text = [
    `Congratulations, ${first}!`,
    '',
    `Your DevFlow account has been created. You sign in with ${user.email}.`,
    '',
    "What's next:",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    `Open DevFlow: ${url}`,
    '',
    "If you didn't create this account, you can ignore this email or reply to let us know.",
  ].join('\n');

  const e = escapeHtml;
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f1f5f9;font-family:'Plus Jakarta Sans',Inter,Segoe UI,Arial,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(15,23,42,0.08)">
  <tr><td style="background:linear-gradient(135deg,#6366f1,#8b5cf6);background-color:#6366f1;padding:36px 32px;text-align:center">
    <div style="display:inline-block;width:64px;height:64px;line-height:64px;border-radius:50%;background:rgba(255,255,255,0.2);font-size:32px;color:#ffffff">&#10003;</div>
    <h1 style="margin:18px 0 6px;font-size:26px;line-height:1.2;color:#ffffff">Congratulations, ${e(first)}!</h1>
    <p style="margin:0;font-size:15px;color:#e0e7ff">Your DevFlow account has been created.</p>
  </td></tr>
  <tr><td style="padding:28px 32px 8px">
    <p style="margin:0 0 18px;font-size:15px;line-height:1.6;color:#334155">Welcome aboard. You sign in with <b style="color:#0f172a">${e(user.email)}</b>.</p>
    <p style="margin:0 0 10px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#64748b">What's next</p>
    ${steps
      .map(
        (s, i) =>
          `<p style="margin:0 0 10px;font-size:15px;line-height:1.5;color:#334155"><span style="display:inline-block;width:24px;height:24px;line-height:24px;margin-right:10px;border-radius:8px;background:#eef2ff;color:#4f46e5;font-weight:700;font-size:13px;text-align:center">${i + 1}</span>${e(s)}</p>`,
      )
      .join('\n    ')}
  </td></tr>
  <tr><td style="padding:18px 32px 30px;text-align:center">
    <a href="${e(url)}" style="display:inline-block;padding:13px 28px;border-radius:12px;background:#6366f1;color:#ffffff;font-weight:700;font-size:15px;text-decoration:none">Open DevFlow</a>
  </td></tr>
  <tr><td style="padding:18px 32px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#94a3b8;text-align:center">
    If you didn't create this account, you can ignore this email or reply to let us know.
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  sendMail({ to: user.email, subject: 'Congratulations, your DevFlow account has been created', text, html }).catch((err) =>
    console.error('[mail] welcome email failed:', err),
  );
}
