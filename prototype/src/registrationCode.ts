/** Only the account flow in platform/cloudflare.ts is available in this client. */
export async function requestRegistrationCode(_base: string, _email: string): Promise<string> {
  throw new Error('registration.unavailable');
}
