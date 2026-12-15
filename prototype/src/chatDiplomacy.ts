import { t } from '../../localization/runtime';
import {
  getOffer,
  getStance,
  hasFixedSides,
  hasMapShare,
  hasMapShareOffer,
  type DiplomaticStance,
  type GameState,
} from '../../packages/shared-core/src/index';
import { isTradeTreaty } from '../../packages/shared-core/src/state/tradeIncome';
import { treatyHistory } from '../../packages/shared-core/src/state/treaties';
import { STANCES, stanceRank } from './diploEvents';
import { esc } from './format';
import { supportsSessionTrade, supportsMatchAction } from './matchRulesCatalog';

interface Host {
  state(): GameState;
  me(): string;
  name(seat: string): string;
  stanceLabel(stance: DiplomaticStance): string;
  stanceBlock(seat: string, stance: DiplomaticStance): string | null;
  declare(seat: string, stance: DiplomaticStance): void;
  withdraw(seat: string, stance: DiplomaticStance): void;
  maps(seat: string): void;
  treaty(seat: string, op: string): void;
}

const explanations: Record<string, string> = {
  passage: 'diplo.help.passage',
  trade: 'diplo.help.trade',
  transfer: 'diplo.help.transfer',
  maps: 'diplo.help.maps',
  pact: 'diplo.help.pact',
  alliance: 'diplo.help.alliance',
  embargo: 'diplo.help.embargo',
  war: 'diplo.help.war',
  peace: 'diplo.help.peace',
  history: 'diplo.help.history',
  withdraw: 'diplo.help.withdraw',
};

type Section = 'consent' | 'self' | 'history';
interface Choice {
  id: string;
  section: Section;
  label: string;
  hint?: string;
  disabled?: boolean;
  confirm?: string;
  run(): void;
}

function choices(host: Host, seat: string): Choice[] {
  const s = host.state(),
    me = host.me(),
    who = host.name(seat);
  const current = getStance(s, me, seat);
  const items: Choice[] = [];
  const actor = s.players[me],
    other = s.players[seat];
  const active = actor?.status === 'active' && other?.status === 'active';
  const fixed =
    hasFixedSides(s.modeId) &&
    !actor?.npc &&
    !other?.npc &&
    actor?.team !== undefined &&
    other?.team !== undefined;
  const treaties = supportsMatchAction('diplomacy.treaty');
  if (treaties && active && current !== 'war') {
    for (const id of ['new', 'trade'] as const) {
      if (id === 'trade' && !supportsSessionTrade()) continue;
      if (
        treatyHistory(s, me, seat).some(
          (row) => row.status === 'pending' && !row.give.territory && isTradeTreaty(row) === (id === 'trade'),
        )
      )
        continue;
      items.push({
        id,
        section: 'consent',
        label: t(id === 'trade' ? 'treaty.trade' : 'treaty.passage'),
        run: () => host.treaty(seat, id),
      });
    }
  }
  if (active && current !== 'war' && !actor?.ai && !other?.ai && !actor?.npc && !other?.npc &&
    supportsMatchAction('diplomacy.transfer')) {
    const cooling = (actor?.territoryTransferReadyAt ?? 0) > s.time;
    const pending = treatyHistory(s, me, seat).some(row => row.status === 'pending' && row.give.territory);
    items.push({
      id: 'transfer',
      section: 'consent',
      label: t('treaty.transfer'),
      disabled: cooling || pending,
      hint: cooling ? t('err.territory-transfer-cooldown') : pending ? t('treaty.pending') : undefined,
      run: () => host.treaty(seat, 'transfer'),
    });
  }
  if (active && current !== 'war' && supportsMatchAction('diplomacy.mapshare')) {
    const live = hasMapShare(s, me, seat),
      incoming = hasMapShareOffer(s, seat, me),
      sent = hasMapShareOffer(s, me, seat);
    const verb = live ? 'end' : incoming ? 'accept' : 'offer';
    items.push({
      id: verb + '-maps',
      section: live || incoming ? 'self' : 'consent',
      label: live
        ? t('diplo.menu.end-maps')
        : incoming
          ? t('diplo.menu.accept', { what: t('comms.mapshare') })
          : t('diplo.menu.maps'),
      disabled: !live && !incoming && sent,
      hint: !live && !incoming && sent ? t('diplo.menu.wait', { who }) : undefined,
      confirm: live ? t('treaty.apply') : incoming ? t('diplo.offer.accept') : t('treaty.send'),
      run: () => host.maps(seat),
    });
  }
  if (active && supportsMatchAction('diplomacy.embargo'))
    items.push({
      id: 'embargo',
      section: 'self',
      label: t('diplo.menu.embargo'),
      run: () => host.treaty(seat, 'embargo'),
    });
  const offerLabels = {
    peace: 'diplo.menu.peace',
    pact: 'diplo.menu.pact',
    alliance: 'diplo.menu.alliance',
  };
  for (const stance of STANCES) {
    if (!active || fixed || stance === current || !supportsMatchAction('diplomacy.declare'))
      continue;
    const warmer = stanceRank(stance) > stanceRank(current);
    const incoming = warmer && getOffer(s, seat, me) === stance,
      sent = warmer && getOffer(s, me, seat) === stance;
    const block = host.stanceBlock(seat, stance);
    const verb = warmer ? (incoming ? 'accept' : 'offer') : 'set';
    const label =
      stance === 'war'
        ? t('war.confirm.go')
        : incoming
          ? t('diplo.menu.accept', { what: host.stanceLabel(stance) })
          : warmer
            ? t(offerLabels[stance])
            : t('diplo.menu.switch', { what: host.stanceLabel(stance) });
    items.push({
      id: verb + '-' + stance,
      section: warmer && !incoming ? 'consent' : 'self',
      label,
      disabled: !!block || (!incoming && sent),
      hint: block ? t(block) : !incoming && sent ? t('diplo.menu.wait', { who }) : undefined,
      confirm:
        stance === 'war'
          ? label
          : !warmer
            ? t('treaty.apply')
            : incoming
              ? t('diplo.offer.accept')
              : t('treaty.send'),
      run: () => host.declare(seat, stance),
    });
  }
  const sentStance = getOffer(s, me, seat);
  if (actor?.status === 'active' && sentStance && supportsMatchAction('diplomacy.withdraw'))
    items.push({
      id: 'withdraw-' + sentStance,
      section: 'self',
      label: t('diplo.offer.withdraw', { stance: host.stanceLabel(sentStance) }),
      run: () => host.withdraw(seat, sentStance),
    });
  if (treaties)
    items.push({
      id: 'history',
      section: 'history',
      label: t('diplo.menu.history', { who }),
      run: () => host.treaty(seat, 'list'),
    });
  return items;
}

export function openChatDiplomacy(host: Host, seat: string, warOnly = false): void {
  const me = host.me();
  if (seat === me || !host.state().players[seat]) return;
  if (warOnly && !choices(host, seat).some((item) => item.id === 'set-war' && !item.disabled))
    return;
  const dialog = document.createElement('dialog');
  dialog.className = 'tr-dialog dp-menu';
  dialog.setAttribute('aria-labelledby', 'dp-menu-title');
  const row = (item: Choice): string => {
    const kind =
      item.id === 'new'
        ? 'passage'
        : item.id.startsWith('withdraw-')
          ? 'withdraw'
          : item.id.split('-').at(-1)!;
    return `<div class="dp-choice"><button type="button" data-choice="${item.id}" ${item.disabled ? 'disabled' : ''}>
      <span>${esc(item.label)}${item.hint ? `<small>${esc(item.hint)}</small>` : ''}</span><span aria-hidden="true">›</span></button>
      <details><summary aria-label="${esc(t('diplo.explain', { what: item.label }))}">!</summary><p>${esc(t(explanations[kind]!))}</p></details></div>`;
  };
  const section = (items: Choice[], key: Section, title: string) => {
    const group = items.filter((item) => item.section === key);
    return group.length
      ? `<section><h3>${esc(title)}</h3>${group.map(row).join('')}</section>`
      : '';
  };
  let selected: string | undefined = warOnly ? 'set-war' : undefined;
  let lastView = '';
  function paint(): void {
    const who = host.name(seat),
      items = choices(host, seat);
    const choice = items.find((item) => item.id === selected && !item.disabled);
    if (!choice) selected = undefined;
    const stance = host.stanceLabel(getStance(host.state(), me, seat));
    const signature = JSON.stringify([who, stance, selected, items]);
    if (signature === lastView) return;
    lastView = signature;
    const focused = dialog.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.choice
      : undefined;
    dialog.innerHTML = `<header><div><b>${esc(who)}</b><small>${esc(stance)}</small></div>
      <button type="button" class="btn-x" data-dismiss aria-label="${esc(t('hud.close'))}">✕</button></header>`;
    if (choice) {
      dialog.innerHTML +=
        `<h2 id="dp-menu-title">${esc(choice.label)}</h2>` +
        (selected === 'set-war'
          ? `<p>${esc(t('diplo.menu.war-hint', { who }))}</p>`
          : selected === 'offer-maps' || selected === 'accept-maps'
            ? `<p>${esc(t('comms.mapshare.hint'))}</p>`
            : '') +
        `<footer><button type="button" data-cancel>${esc(t('war.confirm.cancel'))}</button><button type="button" data-confirm="${choice.id}">${esc(choice.confirm!)}</button></footer>`;
    } else {
      dialog.innerHTML +=
        `<h2 id="dp-menu-title">${esc(t('card.diplomacy'))}</h2>` +
        section(items, 'consent', t('diplo.menu.consent', { who })) +
        section(items, 'self', t('diplo.menu.self')) +
        items
          .filter((item) => item.section === 'history')
          .map(row)
          .join('');
    }
    const previous =
      focused && !choice
        ? dialog.querySelector<HTMLButtonElement>(`[data-choice="${CSS.escape(focused)}"]:enabled`)
        : null;
    (
      previous ??
      dialog.querySelector<HTMLButtonElement>(choice ? '[data-cancel]' : '[data-dismiss]')
    )?.focus();
  }
  dialog.onclick = (event) => {
    const btn = (event.target as Element).closest('button');
    if (!btn || btn.disabled) return;
    if ('dismiss' in btn.dataset) return dialog.close();
    if ('cancel' in btn.dataset) {
      if (warOnly) return dialog.close();
      selected = undefined;
      return paint();
    }
    // Re-evaluate the exact intent. An offer arriving mid-dialog must never turn Send into Accept.
    const id = btn.dataset.choice ?? btn.dataset.confirm;
    if (host.me() !== me || !host.state().players[seat]) return dialog.close();
    const choice = choices(host, seat).find((item) => item.id === id && !item.disabled);
    if (!choice) {
      selected = undefined;
      return paint();
    }
    if (choice.confirm && (!btn.dataset.confirm || btn.dataset.confirm !== selected)) {
      selected = choice.id;
      return paint();
    }
    dialog.close();
    choice.run();
  };
  dialog.addEventListener('diplo-refresh', paint);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  paint();
  document.body.append(dialog);
  dialog.showModal();
  if (warOnly) dialog.querySelector<HTMLButtonElement>('[data-cancel]')?.focus();
}
