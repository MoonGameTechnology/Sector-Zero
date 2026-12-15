import { t } from '../../localization/runtime';
import { blockedPublicName, validLogin } from '../../packages/protocol/src/inputPolicy';
import { reservedStaffName } from '../../packages/protocol/src/loginIdentity';
import { PORTRAITS } from './profileArt';

declare const __SECTOR_ZERO_ONLY__: boolean;

export interface CommanderChoice { login: string; portrait: number }

/** Shared final registration screen. The modal owns focus, including on a phone keyboard. */
export function chooseCommander(initial: string, confirm?: (choice: CommanderChoice) => Promise<string | null>): Promise<CommanderChoice | null> {
  if (typeof __SECTOR_ZERO_ONLY__ !== 'undefined' && __SECTOR_ZERO_ONLY__) return Promise.resolve(null);
  const dialog = document.createElement('dialog');
  dialog.className = 'commander-setup';
  dialog.setAttribute('aria-labelledby', 'commander-title');
  dialog.innerHTML = `<form><h2 id="commander-title"></h2><div class="commander-identity"><img alt=""><label><span></span><input name="login" required autocomplete="nickname"></label></div>
    <fieldset><legend></legend><div class="commander-faces"></div></fieldset><p role="status"></p>
    <footer><button type="button" class="btn-second"></button><button type="submit" class="btn-main"></button></footer></form>`;
  const form = dialog.querySelector('form')!;
  const input = form.querySelector('input')!;
  input.value = initial;
  const preview = form.querySelector<HTMLImageElement>('.commander-identity img')!;
  preview.src = PORTRAITS[0];
  dialog.querySelector('h2')!.textContent = t('welcome.new');
  form.querySelector('label span')!.textContent = t('welcome.register.nick');
  form.querySelector('legend')!.textContent = t('profile.tab.portrait');
  const grid = form.querySelector('.commander-faces')!;
  PORTRAITS.forEach((src, i) => {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'portrait';
    radio.value = String(i + 1);
    radio.checked = i === 0;
    radio.onchange = () => { if (radio.checked) preview.src = src; };
    const image = document.createElement('img');
    image.src = src;
    image.alt = t(`profile.portrait.${i + 1}`);
    label.append(radio, image);
    grid.append(label);
  });
  const back = form.querySelector<HTMLButtonElement>('[type=button]')!;
  const save = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const status = form.querySelector('p')!;
  input.oninput = () => { status.textContent = ''; };
  back.textContent = t('corp.medals.back');
  save.textContent = t('welcome.register.go');
  document.body.append(dialog);
  return new Promise(resolve => {
    let choice: CommanderChoice | null = null;
    let busy = false;
    dialog.addEventListener('close', () => { dialog.remove(); resolve(choice); }, { once: true });
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    back.onclick = () => dialog.close();
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      const login = input.value.trim();
      if (!validLogin(login) || blockedPublicName(login) || reservedStaffName(login)) {
        status.textContent = t(validLogin(login) ? 'acc.nick.blocked' : 'acc.nick.rule');
        input.focus();
        return;
      }
      const selected = { login, portrait: Number(new FormData(form).get('portrait')) };
      busy = true;
      save.disabled = back.disabled = input.disabled = form.querySelector('fieldset')!.disabled = true;
      try {
        const error = await confirm?.(selected);
        if (error) { status.textContent = t(error); return; }
        choice = selected;
        dialog.close();
      } catch {
        status.textContent = t('acc.server-down');
      } finally {
        busy = false;
        save.disabled = back.disabled = input.disabled = form.querySelector('fieldset')!.disabled = false;
      }
    };
    dialog.showModal();
    save.focus();
  });
}
