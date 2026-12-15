import { WEB_AD_CONSENT_REVISION } from '../../packages/protocol/src/webAdConsent';
import { PLAYER_BUILD } from './playerBuild';

export const webAdConsentAvailable = (): boolean =>
  PLAYER_BUILD && location.origin === 'https://playaverion.com' && window.top === window;

type ConsentChange = 'withdrawing' | 'saved';
const changes = new EventTarget();
let consentChannel: BroadcastChannel | null = null;
let pendingWithdrawal: string | null = null;

function channel(): BroadcastChannel | null {
  if (!consentChannel && typeof BroadcastChannel !== 'undefined') {
    consentChannel = new BroadcastChannel('averion-web-ad-consent');
    consentChannel.addEventListener('message', ({ data }) => {
      if (data === 'withdrawing' || data === 'saved') changes.dispatchEvent(new Event(data));
    });
  }
  return consentChannel;
}

export function watchWebAdConsent(onChange: (change: ConsentChange) => void): void {
  channel();
  changes.addEventListener('withdrawing', () => onChange('withdrawing'));
  changes.addEventListener('saved', () => onChange('saved'));
}

export function webAdWithdrawalPending(token: string): boolean {
  return pendingWithdrawal === token;
}

function notify(change: ConsentChange): void {
  changes.dispatchEvent(new Event(change));
  channel()?.postMessage(change);
}

export async function saveWebAdConsent(token: string, granted: boolean): Promise<boolean | null> {
  if (!granted) {
    pendingWithdrawal = token;
    notify('withdrawing');
  }
  const result = await requestWebAdConsent(token, granted);
  if (result !== null) {
    if (pendingWithdrawal === token) pendingWithdrawal = null;
    notify('saved');
  }
  return result;
}

export async function requestWebAdConsent(token: string, granted?: boolean): Promise<boolean | null> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  const options: RequestInit = {
    cache: 'no-store', credentials: 'omit', headers, redirect: 'error', signal: AbortSignal.timeout(5000),
  };
  if (granted !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.method = 'POST';
    options.body = JSON.stringify({ revision: WEB_AD_CONSENT_REVISION, granted });
  }
  try {
    const response = await fetch('/auth/web-ad-consent', options);
    if (!response.ok) return null;
    const result = await response.json() as { granted?: unknown };
    return typeof result.granted === 'boolean' ? result.granted : null;
  } catch {
    return null;
  }
}
