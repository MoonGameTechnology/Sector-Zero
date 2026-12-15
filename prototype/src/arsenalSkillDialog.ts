import { t } from '../../localization/runtime';
import type { GalacticHeroProgress } from '../../packages/shared-core/src/util/heroSkillPreset';
import { skillInfoHtml } from './arsenalSkills';
import { esc } from './format';

interface SkillView {
  heroProgress?: GalacticHeroProgress;
  presetBusy?: boolean;
  presetFailed?: boolean;
}

interface DialogHost {
  state(): SkillView;
  focusRoot(): HTMLElement;
  equip(id: string): void;
  changeSlot(index: number): void;
}

export function createSkillDialog(host: DialogHost) {
  let opened: { dialog: HTMLDialogElement; id: string; trigger: string } | undefined;

  function close() {
    if (!opened) return;
    const { dialog, trigger } = opened;
    opened = undefined;
    dialog.close();
    dialog.remove();
    host.focusRoot().querySelector<HTMLElement>(trigger)?.focus({ preventScroll: true });
  }

  function refresh(view: SkillView) {
    if (!opened) return;
    const { dialog, id } = opened;
    const action = dialog.querySelector<HTMLButtonElement>('[data-skill-action]');
    if (action) action.disabled = !!(view.presetBusy || view.presetFailed);
    const body = dialog.querySelector<HTMLElement>('.ar-skill-copy')!;
    const html = skillInfoHtml(id, view.heroProgress);
    if (body.innerHTML !== html) {
      const top = body.scrollTop;
      body.innerHTML = html;
      body.scrollTop = top;
    }
  }

  function show(el: HTMLElement) {
    const { arSkillInfo: id, arSkillPick, arSkillSlot } = el.dataset;
    if (!id || opened) return;
    const view = host.state();
    const html = skillInfoHtml(id, view.heroProgress);
    if (!html) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'ar-skill-dialog';
    dialog.setAttribute('aria-labelledby', 'ar-skill-title');
    const action = arSkillPick !== undefined ? t('hero.slot.equip') : arSkillSlot !== undefined ? t('arsenal.skills.change') : '';
    dialog.innerHTML = `<button type="button" class="btn-x" autofocus aria-label="${esc(t('arsenal.close'))}">✕</button><div class="ar-skill-copy">${html}</div>` +
      (action ? `<button type="button" class="btn-main" data-skill-action>${esc(action)}</button>` : '');

    // A server refresh may replace the original button while its dialog is open.
    const trigger = arSkillSlot !== undefined ? `[data-ar-skill-slot="${CSS.escape(arSkillSlot)}"]`
      : arSkillPick !== undefined ? `[data-ar-skill-pick="${CSS.escape(id)}"]`
      : (el.classList.contains('ar-fixed-skill') ? '.ar-fixed-skill' : '') + `[data-ar-skill-info="${CSS.escape(id)}"]`;
    opened = { dialog, id, trigger };
    dialog.querySelector('.btn-x')!.addEventListener('click', close);
    dialog.addEventListener('cancel', ev => { ev.preventDefault(); close(); });
    dialog.addEventListener('click', ev => {
      if (ev.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (ev.clientX < box.left || ev.clientX > box.right || ev.clientY < box.top || ev.clientY > box.bottom) close();
    });
    const button = dialog.querySelector<HTMLButtonElement>('[data-skill-action]');
    if (button) {
      button.disabled = !!(view.presetBusy || view.presetFailed);
      button.addEventListener('click', () => {
        close();
        if (arSkillPick !== undefined) host.equip(arSkillPick);
        else if (arSkillSlot !== undefined) host.changeSlot(Number(arSkillSlot));
      });
    }
    document.body.append(dialog);
    dialog.showModal();
  }

  return { show, close, refresh, isOpen: () => !!opened };
}
