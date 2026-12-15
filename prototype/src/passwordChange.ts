import { validLoginPassword } from '../../decisions/authRules';
import { t } from '../../localization/runtime';
import { requestPasswordChange, sessionRecord, sessionToken } from './accountSession';
import { validateNewPassword } from './passwordReset';

export function mountPasswordChange(accountBase: () => string | null): void {
  document.getElementById('set-change-password')?.addEventListener('click', () => {
    const base = accountBase();
    const session = base && sessionRecord(base);
    if (base && session) openPasswordChange(base, session, accountBase);
  });
}

function passwordField(key: string, name: string, autocomplete: string): [HTMLLabelElement, HTMLInputElement] {
  const label = document.createElement('label');
  const input = document.createElement('input');
  label.textContent = t(key);
  input.type = 'password';
  input.name = name;
  input.setAttribute('autocomplete', autocomplete);
  input.maxLength = 128;
  input.required = true;
  label.append(input);
  return [label, input];
}

function openPasswordChange(base: string, session: { login: string; token: string }, accountBase: () => string | null): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'account-password';
  const heading = document.createElement('h2');
  heading.id = 'account-password-heading';
  heading.textContent = t('welcome.reset.go');
  dialog.setAttribute('aria-labelledby', heading.id);

  const form = document.createElement('form');
  const username = document.createElement('input');
  username.name = 'username';
  username.autocomplete = 'username';
  username.value = session.login;
  username.hidden = true;
  const [currentLabel, current] = passwordField('account.delete.password', 'currentPassword', 'current-password');
  const [nextLabel, next] = passwordField('welcome.reset.title', 'newPassword', 'new-password');
  const [repeatLabel, repeat] = passwordField('welcome.reset.pass2', 'confirmPassword', 'new-password');
  const hint = document.createElement('p');
  hint.textContent = t('account.password.hint');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.className = 'btn-main';
  submit.textContent = t('production.save');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn-second';
  cancel.autofocus = true;
  cancel.textContent = t('production.cancel');
  cancel.addEventListener('click', () => dialog.close());
  const clear = (): void => { current.value = next.value = repeat.value = ''; };
  dialog.addEventListener('close', () => { clear(); dialog.remove(); });
  dialog.addEventListener('cancel', event => { if (submit.disabled && !form.hidden) event.preventDefault(); });
  form.append(username, hint, currentLabel, nextLabel, repeatLabel, submit);
  dialog.append(heading, form, status, cancel);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    if (accountBase() !== base || sessionToken(base) !== session.token) return dialog.close();
    const invalid = (key: string, field: HTMLInputElement): void => {
      status.textContent = t(key);
      field.focus();
    };
    if (!validLoginPassword(current.value)) return invalid('account.delete.password-error', current);
    const check = validateNewPassword(next.value, repeat.value);
    if (!check.ok) return invalid(check.key, check.focus === 'pass' ? next : repeat);
    if (current.value === next.value) return invalid('account.password.unchanged', next);
    submit.disabled = cancel.disabled = true;
    status.textContent = '';
    const result = await requestPasswordChange(base, current.value, next.value);
    submit.disabled = cancel.disabled = false;
    if (result === 'superseded' || accountBase() !== base) return dialog.close();
    if (result === 'changed') {
      clear();
      form.hidden = true;
      status.textContent = t('auth.reset.done');
      cancel.textContent = t('card.close');
      cancel.focus();
      return;
    }
    current.value = '';
    status.textContent = t({
      password: 'account.delete.password-error',
      policy: 'acc.pass.rule',
      unchanged: 'account.password.unchanged',
      limited: 'acc.rate-limited',
      failed: 'account.password.failed',
    }[result]);
  });
  document.body.append(dialog);
  dialog.showModal();
}
