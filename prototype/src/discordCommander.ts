import { chooseCommander } from './commanderSetup';
import { httpBase } from '../../decisions/matchQuery';
import { saveSession } from '../../decisions/sessionStore';
import { writeLocal } from './localStore';
import terms from '../../packages/protocol/src/registrationTerms.json';
import { requestWebAdConsent } from './webAdConsent';

/** The web redirect and native code exchange share the same picker and final account write. */
export async function finishDiscordCommander(base: string, ticket: string, suggested: string, { allowAds, ...proof }: {email: string; emailCode: string; emailTicket: string; ageConfirmed: true; allowAds?: true}): Promise<void> {
  const choice = await chooseCommander(suggested, async ({ login, portrait }) => {
    const response = await fetch(httpBase(base) + '/auth/discord/commander', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket, login, portrait, ...proof, acceptedTerms: terms.sha256 }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await response.json();
    if (response.status === 409) return body.error === 'E_EMAIL_TAKEN' ? 'acc.mail-taken' : 'acc.nick.taken';
    if (body.error === 'E_AGE_REQUIRED') return 'welcome.age-required';
    if (body.error === 'E_REGISTRATION_CODE') return 'registration.need-code';
    if (response.status === 429) return 'acc.rate-limited';
    if (body.error === 'E_NICKNAME_BLOCKED') return 'acc.nick.blocked';
    if (!response.ok || typeof body.token !== 'string' || body.login !== login) return 'auth.discord.failed';
    saveSession(localStorage, base, { login, token: body.token });
    writeLocal('void.nick', login);
    if (allowAds) await requestWebAdConsent(body.token, true);
    return null;
  });
  if (choice) location.reload();
}
