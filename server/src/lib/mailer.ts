import fs from 'node:fs';
import path from 'node:path';
import nodemailer, { type Transporter } from 'nodemailer';
import { config, isProd } from '../config.js';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

function createTransport(): Transporter | null {
  if (config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS) {
    return nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465, // 465 = TLS from the start; 587 upgrades with STARTTLS
      auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
    });
  }
  if (config.SMTP_URL) return nodemailer.createTransport(config.SMTP_URL);
  return null;
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let transport: Transporter | null | undefined;
function getTransport() {
  if (transport === undefined) transport = createTransport();
  return transport;
}

// Gmail and most providers only deliver mail sent "from" the account that logged in.
const fromAddress = () => config.MAIL_FROM ?? (config.SMTP_USER ? `DevFlow <${config.SMTP_USER}>` : 'DevFlow <no-reply@devflow.local>');

/** True when SMTP settings exist, i.e. emails really go out (the welcome screen mentions the email only then). */
export const mailEnabled = () => !!getTransport();

/** Called at startup: says in the server log whether email will really be sent. */
export async function checkMailer() {
  const t = getTransport();
  if (!t) {
    console.info('[mail] No SMTP settings: emails are not sent. In development they are printed here and saved to server/dev-mail/.');
    return;
  }
  try {
    await t.verify();
    console.info(`[mail] SMTP ready: sending as ${fromAddress()}`);
  } catch (err) {
    console.error(`[mail] SMTP login failed, so emails will not arrive: ${(err as Error).message}`);
    if (config.SMTP_HOST?.includes('gmail')) {
      console.error('[mail] For Gmail, SMTP_PASS must be a Google App Password (2-Step Verification on), not your normal password.');
    }
  }
}

/** Sends an email over SMTP. Without SMTP, development prints the email and saves it in dev-mail/
 *  so links (like password resets) can still be used; production only warns, since links must never reach logs. */
export async function sendMail(mail: Mail) {
  const t = getTransport();
  if (t) {
    const info = await t.sendMail({ from: fromAddress(), ...mail });
    console.info(`[mail] Sent "${mail.subject}" to ${mail.to} (${info.response})`);
    if (config.SMTP_USER && mail.to.toLowerCase() === config.SMTP_USER.toLowerCase()) {
      // Gmail files mail you send to yourself under Sent, not Inbox.
      console.info('[mail] Note: this went to the same address it was sent from; Gmail shows it under "Sent", not "Inbox".');
    }
    return;
  }
  if (isProd) {
    console.warn(`[mail] SMTP is not configured, so "${mail.subject}" was not sent.`);
    return;
  }
  const text = `To: ${mail.to}\nSubject: ${mail.subject}\nDate: ${new Date().toISOString()}\n\n${mail.text}\n`;
  // Also kept as a file in dev-mail/ (git-ignored), so the newest email is easy to open.
  const dir = path.resolve('dev-mail');
  await fs.promises.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}-${mail.to.replace(/[^\w.@-]/g, '_')}.txt`);
  await fs.promises.writeFile(file, text);
  console.info(`\n[mail] SMTP not configured; this email was not sent (saved to ${file}).\n${text}`);
}
