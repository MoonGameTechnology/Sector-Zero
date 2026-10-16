import { registrationSecret, type MailEnv } from './mail';

export interface Registration {
  email: string;
  login: string;
  displayName: string;
  salt: string;
  passwordHash: string;
  codeHash: string;
  expiresAt: number;
}
const encoder = new TextEncoder();
async function key(env: MailEnv) {
  const secret = registrationSecret(env);
  if (!secret) throw new Error('E_MAIL_UNAVAILABLE');
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode('sector-zero-registration.v1:' + secret));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sealRegistration(value: Registration, env: MailEnv): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), encoder.encode(JSON.stringify(value))));
  const bytes = new Uint8Array(iv.length + encrypted.length); bytes.set(iv); bytes.set(encrypted, iv.length);
  return btoa(String.fromCharCode(...bytes));
}
export async function openRegistration(token: string, env: MailEnv, now: number): Promise<Registration | null> {
  if (token.length > 4096) return null;
  try {
    const bytes = Uint8Array.from(atob(token), c => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await key(env), bytes.slice(12));
    const value = JSON.parse(new TextDecoder().decode(plain)) as Registration;
    return typeof value.email === 'string' && typeof value.login === 'string' && typeof value.passwordHash === 'string' &&
      typeof value.codeHash === 'string' && value.expiresAt > now ? value : null;
  } catch { return null; }
}
