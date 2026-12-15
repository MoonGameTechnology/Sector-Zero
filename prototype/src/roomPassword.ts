import { t } from '../../localization/runtime';

export function askRoomPassword(): Promise<string | null> {
  const dialog = document.createElement('dialog');
  dialog.className = 'legal-document';
  const form = document.createElement('form');
  form.method = 'dialog';
  const label = document.createElement('label');
  label.textContent = t('collection.roomPassword');
  const input = document.createElement('input');
  input.type = 'password';
  input.autocomplete = 'off';
  input.maxLength = 128;
  input.required = true;
  const enter = document.createElement('button');
  enter.type = 'submit';
  enter.value = 'join';
  enter.textContent = t('seatpick.go');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = t('hud.close');
  cancel.onclick = () => dialog.close();
  label.append(input);
  form.append(label, enter, cancel);
  dialog.append(form);
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.onclose = () => {
      resolve(dialog.returnValue === 'join' ? input.value : null);
      dialog.remove();
    };
    dialog.showModal();
  });
}
