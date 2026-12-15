import { t } from '../../localization/runtime';
import { detach } from './detach';
import { requestWebAdConsent, saveWebAdConsent } from './webAdConsent';

export function mountWebAdSettings(root: HTMLElement, session: () => string | null): void {
  const input = root.querySelector<HTMLInputElement>('#set-web-ads');
  const value = root.querySelector<HTMLElement>('#set-web-ads-val');
  const status = root.querySelector<HTMLElement>('#set-web-ads-status');
  const token = session();
  if (!input || !value || !status || !token) return;

  const update = async (granted?: boolean): Promise<void> => {
    if (session() !== token) return;
    input.disabled = true;
    status.textContent = '';
    const saved = granted === undefined
      ? await requestWebAdConsent(token)
      : await saveWebAdConsent(token, granted);
    if (!input.isConnected || session() !== token) return;
    input.disabled = saved === null && granted === undefined;
    const enabled = saved ?? (granted === false);
    input.checked = enabled;
    value.textContent = t(enabled ? 'settings.on' : 'settings.off');
    if (saved === null) status.textContent = t('shop.ads.unavailable');
  };

  input.setAttribute('aria-describedby', 'set-web-ads-hint');
  input.addEventListener('change', () => detach('shop ad settings', update(input.checked)));
  detach('shop ad settings', update());
}
