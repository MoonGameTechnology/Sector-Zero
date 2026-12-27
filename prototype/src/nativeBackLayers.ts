import type { BackLayer } from './backLayers';
import { closeMatchDescription, isMatchDescriptionOpen } from './matchDescription';
import { closeFortressDialog, isFortressDialogOpen } from './fortressDialog';
import { heroRewardBackLayer } from './heroRewards';
import { closeDefectorDialog, isDefectorDialogOpen } from './defectorDialog';

/** Нативный верхний слой закрывается раньше экранов под ним. Награды ждут других dialog. */
function diplomacyDialog(): HTMLDialogElement | null {
  const dialog = document.querySelector<HTMLDialogElement>('dialog.tr-dialog[open]');
  return dialog?.open === true ? dialog : null;
}
const moduleDetail = () => document.querySelector<HTMLDialogElement>('dialog.sz-detail[open]');
const profileAward = () => document.getElementById('profile-award') as HTMLDialogElement | null;
export const NATIVE_BACK_LAYERS: BackLayer[] = [
  heroRewardBackLayer('hero-reward'),
  heroRewardBackLayer('match-hero-reward'),
  { id: 'match-description', isOpen: isMatchDescriptionOpen, close: closeMatchDescription },
  { id: 'fortress-order', isOpen: isFortressDialogOpen, close: closeFortressDialog },
  { id: 'defector-offer', isOpen: isDefectorDialogOpen, close: closeDefectorDialog },
  { id: 'chat-diplomacy', isOpen: () => !!diplomacyDialog(), close: () => diplomacyDialog()?.close() },
  { id: 'module-detail', isOpen: () => !!moduleDetail(), close: () => moduleDetail()?.close() },
  { id: 'profile-award', isOpen: () => profileAward()?.open === true, close: () => profileAward()?.close() },
];
