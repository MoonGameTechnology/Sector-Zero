/**
 * Память Роя — наблюдения завершённых столкновений (PVR-4.2, объём задан
 * `docs/sector-zero-roadmap.md` §3.9).
 *
 * Модуль отвечает на ОДИН вопрос: что против Роя фактически применили и с каким
 * эффектом. Он ничего не решает — выбор адаптации, порог и проект уровня живут в
 * `PVR-4.3`. Разделение не косметическое: наблюдение это ФАКТ симуляции, он обязан
 * быть в `GameState` (инвариант 2), а выбор ответа — тактика, и по ADR
 * `explanations/05-pve-ai-placement.md` тактика в ядре не живёт.
 *
 * **Отсюда же следует, где НЕ лежит окно памяти.** §3.9 задаёт окно профилем сложности
 * (`weak` — последние 4 столкновения, `strong` — весь забег), но сам профиль
 * (`AiProfile` в `game-client/src/ai.ts`) в состояние не попадает и попадать не должен —
 * это ровно та недетерминированная настройка, которую ADR 05 держит вне реплей-контракта.
 * Поэтому ядро копит наблюдения БЕЗ окна, а окно накладывает тот, кто принимает
 * решение, — чистой функцией `recalled` (`state/swarmRecall.ts`). Два матча с одинаковыми боями и разной
 * сложностью дают одинаковое состояние и разные выводы, и это правильно: разной должна
 * быть глубина взгляда, а не история.
 *
 * **Четыре правила честности §3.3 — это тесты кирпича, а не пожелания:**
 *
 * 1. **Только завершённое столкновение с эффектом.** Наблюдение заводит попадание с
 *    `damage > 0` по цели Роя. Пролёт разведчика, радарный контакт и увиденный состав
 *    флота не заводят ничего: этих событий модуль просто не слушает. Вылет, пока он в
 *    воздухе, Рою тоже не сообщает ничего — сообщает контакт.
 * 2. **Повторная телеметрия не считается дважды.** Одно столкновение даёт классу не
 *    больше одного наблюдения, сколько бы попаданий и участников в нём ни было.
 * 3. **Память не наказывает за игру.** Она живёт внутри `GameState` забега и не
 *    переживает его: новая попытка начинает с пустой памяти, а восстановленный забег
 *    возвращает СВОЮ (снимок `PVR-0.3` несёт состояние целиком).
 * 4. **Кошелёк не вход.** Модуль видит только события боя. Покупок, коллекции и
 *    профиля игрока он не читает физически — читать неоткуда.
 *
 * Класс оружия v1 — `strike`, ударный вылет (`shuttle.hit`): это тот класс, который
 * AD-01 обязан контрить, и отвечает ему `pointDefense` из `modules/shuttle.ts`.
 * Ракетного модуля в данных нет вовсе, поэтому §3.9 называет классом механику, которая
 * в движке есть.
 */
import type { GameModule, HandlerContext } from '../kernel/module';
import type { GameState, PlayerId, SwarmMemory, SwarmObservation } from '../state/gameState';
import type { ModePve } from '../data/schemas';

/** Класс оружия v1: удар челноков и бомбардировщиков. */
export const STRIKE_KIND = 'strike';

/** Секция `pve` режима матча, или `undefined` — матч не PvE и модуль инертен. */
function pveOf(h: HandlerContext): ModePve | undefined {
  const modeId = h.ctx.config?.modeId;
  return modeId === undefined ? undefined : h.ctx.data.modes[modeId]?.pve;
}

/**
 * Место, которое играет Рой. Читается из `state.pve`, если `pveModule` уже завёл его,
 * иначе — по фракции режима, тем же правилом (наименьший id), что и там: память может
 * понадобиться раньше первой волны, и ждать посева было бы молчаливой потерей боёв.
 */
function swarmSeat(state: GameState, cfg: ModePve): PlayerId | undefined {
  if (state.pve) return state.pve.npcPlayerId;
  let found: PlayerId | undefined;
  for (const [id, player] of Object.entries(state.players)) {
    if (player.faction !== cfg.npcFaction) continue;
    if (found === undefined || id < found) found = id;
  }
  return found;
}

/**
 * Зачесть наблюдение. Возвращает `true`, если оно новое.
 *
 * Порядковый номер выдаётся ПО СТОЛКНОВЕНИЮ, а не по наблюдению: два класса, применённые
 * в одном бою, обязаны попасть в одно окно памяти, иначе «последние 4 столкновения»
 * означало бы разное для разного оружия.
 */
function observe(memory: SwarmMemory, kind: string, engagement: string): number | null {
  if (memory.observations.some((o) => o.kind === kind && o.engagement === engagement)) return null;
  const known = memory.observations.find((o) => o.engagement === engagement);
  const ordinal = known?.ordinal ?? ++memory.engagements;
  memory.observations.push({ ordinal, kind, engagement } satisfies SwarmObservation);
  return ordinal;
}

export const swarmMemoryModule: GameModule = {
  id: 'swarmMemory',
  version: '1.3.0',
  setup(api) {
    // A witness remembers its own damaging contacts. If several groups
    // fought, a heavy report cannot be lent to an isolated ordinary witness.
    api.on('battle.resolved', (event, h) => {
      const c = h.state.swarmColony;
      if (!c?.heavyHits && !c?.contactHits) return;
      const { battleId } = event.payload as { battleId: string };
      const heavy = c.heavyHits?.[battleId] ?? [];
      const ordinary = c.contactHits?.[battleId] ?? [];
      for (const key of ['heavyHits', 'contactHits'] as const) {
        const pending = c[key];
        if (!pending) continue;
        delete pending[battleId];
        if (!Object.keys(pending).length) delete c[key];
      }
      const alive = (id: string) => h.state.fleets[id]?.owner === c.owner;
      const witnesses = heavy.filter(alive);
      const kind = witnesses.length ? 'heavy' : 'contact';
      if (!witnesses.length) witnesses.push(...ordinary.filter(alive));
      if (!witnesses.length) return;
      const memory = h.state.swarmMemory ?? { engagements: 0, observations: [] };
      const ordinal = observe(memory, kind, 'battle:' + battleId);
      if (ordinal === null) return;
      h.state.swarmMemory = memory;
      for (const witness of witnesses) {
        h.emit('swarm.observed', {
          owner: c.owner, kind, engagements: memory.engagements, ordinal, witness,
        });
      }
    });

    api.on('shuttle.hit', (event, h) => {
      const cfg = pveOf(h);
      if (!cfg) return; // не PvE — модуль инертен, как `pveModule`
      const p = event.payload as {
        strikeId?: unknown;
        targetId?: unknown;
        targetOwner?: unknown;
        damage?: unknown;
      };
      const damage = typeof p.damage === 'number' ? p.damage : 0;
      if (damage <= 0) return; // применение без эффекта наблюдением не является
      const swarm = swarmSeat(h.state, cfg);
      if (swarm === undefined || p.targetOwner !== swarm) return; // задели не Роя
      const strikeId = typeof p.strikeId === 'string' ? p.strikeId : String(p.strikeId ?? '');
      if (strikeId === '') return; // без идентификатора не отличить повтор от нового боя
      const memory: SwarmMemory = h.state.swarmMemory ?? { engagements: 0, observations: [] };
      const ordinal = observe(memory, STRIKE_KIND, `strike:${strikeId}`);
      if (ordinal === null) return; // та же телеметрия
      h.state.swarmMemory = memory;
      // `ordinal` и `witness` — для сети Роя: наблюдение рождается у СВИДЕТЕЛЯ (флот или
      // мир, по которому пришёлся удар) и дальше течёт только по связи.
      h.emit('swarm.observed', {
        owner: swarm,
        kind: STRIKE_KIND,
        engagements: memory.engagements,
        ordinal,
        ...(typeof p.targetId === 'string' ? { witness: p.targetId } : {}),
      });
    });
  },
};
