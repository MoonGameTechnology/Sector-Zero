import { LOCALE, t } from '../../localization/runtime';
import { requestAccountDeletion, sessionToken } from './accountSession';

export function mountPrivacyLinks(): void {
  const url = (globalThis as { __BUILD__?: { privacyUrl?: string } }).__BUILD__?.privacyUrl;
  for (const id of ['legal-terms', 'legal-rules']) {
    const dialog = document.getElementById(id) as HTMLDialogElement | null;
    dialog?.querySelector('button')?.addEventListener('click', () => dialog.close());
    document.querySelectorAll(`a[href="#${id}"]`).forEach(link => {
      link.addEventListener('click', event => {
        event.preventDefault();
        const body = dialog?.querySelector<HTMLElement>('.legal-body');
        const text = dialog?.querySelector<HTMLTemplateElement>(`template[lang="${LOCALE}"]`);
        if (!dialog || !body || !text) return;
        body.lang = LOCALE;
        body.textContent = text.content.textContent;
        dialog.showModal();
        body.scrollTop = 0;
      });
    });
  }
  const privacyLinks = ['cl-privacy', 'cr-privacy', 'hub-privacy']
    .map(id => document.getElementById(id) as HTMLAnchorElement | null)
    .filter(link => link !== null);
  for (const link of privacyLinks) {
    if (url === 'privacy.html') {
      link.hidden = false;
      link.href = url;
      link.addEventListener('click', event => {
        event.preventDefault();
        const dialog = document.createElement('dialog');
        dialog.setAttribute('aria-label', t('welcome.privacy'));
        dialog.className = 'legal-document';
        const heading = document.createElement('h2');
        heading.textContent = t('welcome.privacy');
        const body = document.createElement('div');
        body.className = 'legal-body'; body.lang = 'ru'; body.tabIndex = 0;
        body.setAttribute('role', 'status');
        body.textContent = '…';
        // Display only the text of the APK's verified local asset. Game CSP forbids frames.
        void fetch(url, { redirect: 'error' }).then(async response => {
          if (!response.ok) throw Error('E_POLICY_ASSET');
          const text = new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('pre')?.textContent;
          if (!text) throw Error('E_POLICY_ASSET');
          body.textContent = text;
        }).catch(() => { body.textContent = t('privacy.read-error'); });
        const close = document.createElement('button'); close.type = 'button';
        close.textContent = t('privacy.close'); close.style.minHeight = '44px';
        close.addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', () => dialog.remove());
        dialog.append(heading, body, close); document.body.append(dialog); dialog.showModal();
      });
    } else link.hidden = true;
  }
  if (url === undefined && location.origin === 'https://playaverion.com' && privacyLinks.length > 0) {
    const webPolicy = '/privacy.txt';
    fetch(webPolicy, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(5000) })
      .then(response => {
        if (!response.ok || !/^text\/plain(?:;|$)/i.test(response.headers.get('content-type') ?? '')) return;
        for (const link of privacyLinks) {
          link.href = webPolicy;
          link.hidden = false;
        }
      })
      .catch(() => undefined);
  }
}

export function mountAccountDeletion(base: () => string | null, accepted: () => void, allowed: () => boolean = () => true): () => Promise<void> {
  const button = document.getElementById('set-delete-account');
  let generation = 0;
  const refresh = async (): Promise<void> => {
    const current = ++generation;
    if (button) button.hidden = true;
    const server = base();
    if (!button || !allowed() || !server || !sessionToken(server)) return;
    try {
      const response = await fetch(`${server.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:').replace(/\/$/, '')}/auth/status`, { signal: AbortSignal.timeout(5000) });
      const status = response.ok ? await response.json() as { enabled?: unknown; accountDeletion?: unknown } : null;
      if (current === generation && button.isConnected && server === base() && sessionToken(server) && allowed())
        button.hidden = !(status?.enabled === true && status.accountDeletion === true);
    } catch { /* Leave hidden until capability can be confirmed. */ }
  };
  if (button) button.hidden = true;
  button?.addEventListener('click', () => {
    if (button.hidden || !allowed()) return;
    const server = base();
    const token = server ? sessionToken(server) : null;
    if (!server || !token) return;
    const current = (): boolean => server === base() && sessionToken(server) === token && allowed();
    const dialog = document.createElement('dialog');
    dialog.style.cssText =
      'max-width:32rem;width:90%;padding:1.5rem;color:inherit;background:var(--panel,#17202b);border:1px solid currentColor';
    const heading = document.createElement('h2');
    heading.id = 'account-delete-heading';
    heading.textContent = t('account.delete.title');
    dialog.setAttribute('aria-labelledby', heading.id);
    const warning = document.createElement('p');
    warning.textContent = t('account.delete.warning');
    const form = document.createElement('form');
    const label = document.createElement('label');
    label.textContent = t('account.delete.password');
    const password = document.createElement('input');
    password.type = 'password';
    password.autocomplete = 'current-password';
    password.required = true;
    label.append(password);
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.textContent = t('auth.password.show');
    eye.addEventListener('click', () => {
      password.type = password.type === 'password' ? 'text' : 'password';
      eye.textContent = t(
        password.type === 'password' ? 'auth.password.show' : 'auth.password.hide',
      );
    });
    const confirmation = document.createElement('label');
    confirmation.style.display = 'block';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.required = true;
    confirmation.append(check, document.createTextNode(t('account.delete.confirm')));
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.textContent = t('account.delete.send');
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.autofocus = true; // showModal must not focus the password and summon the keyboard.
    cancel.textContent = t('account.delete.cancel');
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      password.value = '';
      dialog.remove();
    });
    form.append(label, eye, confirmation, status, submit, cancel);
    dialog.append(heading, warning, form);
    let busy = false;
    dialog.addEventListener('cancel', (event) => {
      if (busy) event.preventDefault();
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || !check.checked || !password.value) return;
      // Confirmation is for the account/server that opened this dialog. A login
      // from another tab must never turn it into confirmation for another account.
      if (!current()) {
        dialog.close();
        await refresh();
        return;
      }
      busy = true;
      submit.disabled = true;
      cancel.disabled = true;
      const secret = password.value;
      password.value = '';
      password.type = 'password';
      eye.textContent = t('auth.password.show');
      const result = await requestAccountDeletion(server, secret);
      busy = false;
      submit.disabled = false;
      cancel.disabled = false;
      const sameTarget = server === base() && allowed() &&
        (result === 'pending' ? sessionToken(server) === null : sessionToken(server) === token);
      if (result === 'superseded' || !sameTarget) {
        dialog.close();
        await refresh();
        return;
      }
      if (result === 'pending') {
        dialog.close();
        accepted();
      } else
        status.textContent = t(
          result === 'password'
            ? 'account.delete.password-error'
            : result === 'unavailable'
              ? 'account.delete.unavailable'
              : 'account.delete.failed',
        );
    });
    document.body.append(dialog);
    dialog.showModal();
  });
  return refresh;
}
