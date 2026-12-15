import { requestWebAdConsent, watchWebAdConsent, webAdWithdrawalPending } from './webAdConsent';
import { detach } from './detach';

const bannerOrigin = 'https://ads.playaverion.com';

export function mountShopBanner(shop: HTMLElement, session: () => string | null): (open: boolean) => void {
  let generation = 0;
  let open = false;
  let removeBanner: (() => void) | undefined;
  const canShow = (token: string): boolean => open && token === session() && !webAdWithdrawalPending(token);

  function showBanner(token: string): void {
    if (removeBanner) return;
    const frame = document.createElement('iframe');
    frame.title = 'VK';
    frame.className = 'shop-inpage';
    frame.sandbox.add('allow-same-origin', 'allow-scripts', 'allow-popups', 'allow-popups-to-escape-sandbox');
    function onEmpty(event: MessageEvent): void {
      if (event.origin === bannerOrigin && event.source === frame.contentWindow && event.data === 'shop-ad-empty') {
        removeBanner?.();
      }
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (!canShow(token)) { removeBanner?.(); return; }
      frame.src = bannerOrigin + '/shop';
    });
    frame.addEventListener('load', () => {
      if (canShow(token))
        frame.contentWindow?.postMessage('shop-ad-permit', bannerOrigin);
    });
    const verifyConsent = async (): Promise<void> => {
      if (!frame.isConnected || !frame.hasAttribute('src')) return;
      const observedGeneration = generation;
      const approved = canShow(token) ? await requestWebAdConsent(token) : false;
      if (!frame.isConnected || observedGeneration !== generation || approved === true) return;
      removeBanner?.();
    };
    const lease = window.setInterval(() => detach('shop ad consent', verifyConsent()), 60_000);
    removeBanner = () => {
      window.clearInterval(lease);
      observer.disconnect();
      window.removeEventListener('message', onEmpty);
      frame.remove();
      removeBanner = undefined;
    };
    window.addEventListener('message', onEmpty);
    shop.append(frame);
    observer.observe(frame);
  }

  async function refresh(): Promise<void> {
    const current = ++generation;
    const token = open ? session() : null;
    if (!token || webAdWithdrawalPending(token)) {
      removeBanner?.();
      return;
    }
    const granted = await requestWebAdConsent(token);
    if (current !== generation || !canShow(token)) return;
    if (granted === true) showBanner(token);
    else removeBanner?.();
  }

  watchWebAdConsent(change => {
    if (!open) return;
    if (change === 'withdrawing') {
      generation++;
      removeBanner?.();
    } else detach('shop ad consent', refresh());
  });
  return show => {
    if (open === show) return;
    open = show;
    detach('shop ad consent', refresh());
  };
}
