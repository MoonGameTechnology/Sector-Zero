/**
 * Ники соседей по сетевой партии — хозяин карты «кресло → ник».
 *
 * Правила разбора и частоты — `decisions/seatNicks.ts`; здесь только запрос и хранение.
 * Карта живёт, пока игрок в сети: выход из партии её стирает, иначе в следующей партии
 * на тех же креслах стояли бы чужие ники.
 */
import { nicksFromSeats, nicksRefreshDue } from '../../decisions/seatNicks';
import { detach } from './detach';
import { fetchSeats } from './matchJoin';

import type { GameState } from '../../packages/shared-core/src/state/gameState';
import { t } from '../../localization/runtime';
import { houseDisplayName } from './setupSeats';

/** Scenario NPCs keep their scripted names; an unresolved network seat has a neutral label. */
export function syncSeatNames(names: Record<string, string>, state: GameState, network: boolean, me: string, own?: string): void {
  for (const player of Object.values(state.players)) {
    names[player.id] = network && !player.npc
      ? seatNick(player.id) ?? (player.id === me ? own : undefined) ?? t('comms.seat-name', { id: player.id.replace(/^p(?=\d+$)/, '') })
      : houseDisplayName(player.name);
  }
}

let nicks: Record<string, string> = {};
let lastAt: number | null = null;
/** Партия, которой принадлежит карта: запрос, вернувшийся из прошлой, не пишет в новую. */
let forMatch = '';
let requestVersion = 0;

/** Ник игрока в этом кресле; `undefined` — неизвестен (соло, бот, сервер без поля). */
export function seatNick(seat: string): string | undefined {
  return nicks[seat];
}

/** Переспросить расклад мест (не чаще промежутка из `decisions`, `force` — сразу).
 *  `changed` зовётся, только если ответ пришёл и что-то поменял. */
export function refreshSeatNicks(
  base: string,
  matchId: string,
  nick: string,
  changed: () => void,
  force = false,
): void {
  if (matchId !== forMatch) {
    nicks = {};
    lastAt = null;
    forMatch = matchId;
  }
  const now = Date.now();
  if (!force && !nicksRefreshDue(lastAt, now)) return;
  lastAt = now;
  const version = ++requestVersion;
  detach(
    'ники игроков',
    (async () => {
      let next: Record<string, string>;
      try {
        const res = await fetchSeats(base, matchId, nick);
        if (!res.ok) return;
        next = nicksFromSeats(await res.json());
      } catch {
        return; // тихий опрос: связь моргнула — останутся прежние ники
      }
      if (version !== requestVersion || matchId !== forMatch || JSON.stringify(next) === JSON.stringify(nicks)) return;
      nicks = next;
      changed();
    })(),
  );
}

/** Забыть ники: игрок вышел из сетевой партии. */
export function clearSeatNicks(): void {
  requestVersion++;
  nicks = {};
  lastAt = null;
  forMatch = '';
}
