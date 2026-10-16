export interface MailEnv {
  MAIL_FROM?: string;
  RESEND_API_KEY?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  REGISTRATION_SECRET?: string;
}

export function mailReady(env: MailEnv): boolean {
  return Boolean(env.MAIL_FROM && (env.RESEND_API_KEY || (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASSWORD)) && registrationSecret(env));
}
export function registrationSecret(env: MailEnv): string | null {
  const secret = env.REGISTRATION_SECRET ?? env.RESEND_API_KEY ?? env.SMTP_PASSWORD;
  return secret && secret.length >= 24 ? secret : null;
}

export async function sendRegistrationCode(env: MailEnv, email: string, code: string, lang: string): Promise<void> {
  if (!mailReady(env)) throw new Error('E_MAIL_UNAVAILABLE');
  const russian = lang === 'ru';
  const subject = russian ? 'Sector Zero — код подтверждения почты' : 'Sector Zero — verify your email';
  const text = russian
    ? `Код подтверждения: ${code}\n\nОн действует 10 минут. Если вы не регистрировались в Sector Zero, просто проигнорируйте это письмо.`
    : `Verification code: ${code}\n\nIt expires in 10 minutes. If you did not register for Sector Zero, ignore this email.`;
  if (env.RESEND_API_KEY) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [email], subject, text }), signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('E_MAIL_UNAVAILABLE');
    return;
  }
  // Independent SMTP transport; no dependency on the main game's server.
  const { default: nodemailer } = await import('nodemailer');
  const port = Number(env.SMTP_PORT ?? 465);
  if (![465, 587].includes(port)) throw new Error('E_MAIL_UNAVAILABLE');
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST, port, secure: port === 465, requireTLS: port === 587,
    auth: { user: env.SMTP_USER!, pass: env.SMTP_PASSWORD! },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 8000,
    tls: { rejectUnauthorized: true }, logger: false, debug: false,
  });
  try { await transport.sendMail({ from: env.MAIL_FROM, to: email, subject, text }); }
  catch { throw new Error('E_MAIL_UNAVAILABLE'); }
  finally { transport.close(); }
}
