/** Keep in step with the separate consent text at /ad-consent.txt. */
export const WEB_AD_CONSENT_REVISION = '2026-12-12';

export interface WebAdConsent {
  revision: string;
  granted: boolean;
  changedAt: string;
}
