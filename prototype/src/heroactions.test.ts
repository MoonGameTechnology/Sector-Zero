import { describe, it, expect } from 'vitest';
import {
  newGame,
  order,
  castHeroAbility,
  spawnHero,
  installHeroModule,
  data,
} from './game';
import { advance } from './protoKernel';
import { unequipHeroAbility, equipHeroAbility } from '../../decisions/actions';
import type { GameState, Hero } from '@void/shared-core';

// Integration proof: the CORE hero engine (heroModule HERO-3..9) runs end-to-end against
// the prototype's inline catalogs + seeding. Core edge-cases live in shared-core's own
// hero.test.ts — here we only pin that the prototype wiring reaches each action.

function heroesOf(s: GameState, pid: string): Hero[] {
  return Object.values(s.heroes ?? {}).filter((h) => h.owner === pid);
}
const mainOf = (s: GameState, pid: string): Hero => heroesOf(s, pid).find((h) => h.fleetId)!;
const benched = (s: GameState, pid: string): Hero[] => heroesOf(s, pid).filter((h) => !h.fleetId);

/** Ближайший мир в радиусе коридора от корабля героя — цель для каста. */
function corridorTarget(s: GameState, hero: Hero): string {
  const origin = s.planets[s.fleets[hero.fleetId!]!.location!]!;
  return Object.values(s.planets).find(
    (p) =>
      p.id !== origin.id &&
      Math.hypot(p.position.x - origin.position.x, p.position.y - origin.position.y) <=
        (data.heroAbilities.corridor!.range ?? 0),
  )!.id;
}

describe('hero actions — the core engine over the prototype catalogs', () => {
  it('hero.spawn raises an undeployed roster hero at an owned world', () => {
    const s = newGame();
    const bench = benched(s, 'p1');
    expect(bench.length).toBeGreaterThan(0);
    const target = bench[0]!;
    const home = target.home!;
    const r = order(s, spawnHero('p1', target.id, home), s.time);
    expect(r.error).toBeUndefined();
    const raised = r.state.heroes![target.id]!;
    expect(raised.alive).toBe(true);
    expect(raised.fleetId).toBeTruthy();
    expect(r.state.fleets[raised.fleetId!]?.units.some((u) => u.unit === 'hero')).toBe(true);
  });

  it('«Коридор» без карточки заперт, а с ней кастуется первой ступенью и уходит в кулдаун', () => {
    let s = newGame();
    const main = mainOf(s, 'p1');
    // Коридор приходит только карточкой навыка из арсенала: дерева, которое его выдавало,
    // больше нет (HPR-1.7.1).
    expect(main.abilities).not.toContain('corridor');
    const near = corridorTarget(s, main);
    expect(order(s, castHeroAbility('p1', main.id, 'corridor', near), s.time).error).toBe(
      'E_NOT_EQUIPPED',
    );

    expect(order(s, unequipHeroAbility('p1', main.id, 'rally_beacon'), s.time).error).toBe('E_NO_ABILITY');
    const freed = order(s, unequipHeroAbility('p1', main.id, 'rally'), s.time);
    expect(freed.error).toBeUndefined();
    s = structuredClone(freed.state);
    s.heroes![main.id]!.abilities = [...(s.heroes![main.id]!.abilities ?? []), 'corridor']; // карточка
    const fitted = order(s, equipHeroAbility('p1', main.id, 'corridor'), s.time);
    expect(fitted.error).toBeUndefined();
    // Корабль в столице: смена встаёт заявкой и вступает по сроку переоснащения (HPR-1.6.1).
    const doneAt = fitted.state.fleets[main.fleetId!]!.refit!.doneAt;
    s = advance(fitted.state, doneAt).state;

    const r = order(s, castHeroAbility('p1', main.id, 'corridor', near), s.time);
    expect(r.error).toBeUndefined();
    expect(r.state.tempLanes?.map((lane) => lane.tier)).toEqual([1]);
    expect(r.state.heroes![main.id]!.cooldowns?.path).toBeGreaterThan(s.time);
  });

  it('hero.ability casts scan (hero.effect.reveal) and stores a time-boxed fog reveal', () => {
    const s = newGame();
    const main = mainOf(s, 'p1');
    expect(main.abilities).toContain('scan'); // type `reveal` — now wired via heroEffects
    const origin = s.fleets[main.fleetId!]!.location!; // in-range target (the hero's own node)
    const r = order(s, castHeroAbility('p1', main.id, 'scan', origin), s.time);
    expect(r.error).toBeUndefined();
    const reveals = r.state.heroes![main.id]!.activeReveals ?? [];
    expect(reveals.length).toBe(1);
    expect(reveals[0]!.center).toBe(origin);
    expect(r.state.heroes![main.id]!.cooldowns?.['fx:reveal']).toBeGreaterThan(s.time);
  });

  it('hero.install fits an ordinary ship module into the hero hull (HPR-1.5.2)', () => {
    const s = newGame();
    delete s.match.flagshipModules; // Previously saved match.
    const main = mainOf(s, 'p1');
    // Корабль главного героя в поле, в столице: заказ встаёт заявкой и вступит по сроку
    // переоснащения (HPR-1.6.1), а не сразу.
    const field = order(s, installHeroModule('p1', main.id, 'ion_engine'), s.time);
    expect(field.error).toBeUndefined();
    expect(field.state.heroes![main.id]!.modules ?? []).not.toContain('ion_engine');
    expect(field.state.fleets[main.fleetId!]!.refit!.kit.modules).toContain('ion_engine');
    const docked = benched(s, 'p1')[0]!;
    const r = order(s, installHeroModule('p1', docked.id, 'ion_engine'), s.time);
    expect(r.error).toBeUndefined();
    expect(r.state.heroes![docked.id]!.modules).toContain('ion_engine');
  });

  it('hero.ability recall (hero.effect.recall capability) warps a deployed ship home', () => {
    const s = newGame();
    // the ravager reserve (legendary «Разрушитель») carries recall — raise its ship first
    const rec = benched(s, 'p1').find((h) => (h.abilities ?? []).includes('recall'));
    expect(rec).toBeTruthy();
    const spawned = order(s, spawnHero('p1', rec!.id, rec!.home!), s.time);
    expect(spawned.error).toBeUndefined();
    const hero = spawned.state.heroes![rec!.id]!;
    const fleetId = hero.fleetId!;
    // pretend the ship travelled off to another node, then recall it (range-0, no target)
    const st = structuredClone(spawned.state);
    const away = Object.keys(st.planets).find((p) => p !== hero.home)!;
    st.fleets[fleetId]!.location = away;
    const r = order(st, castHeroAbility('p1', rec!.id, 'recall'), st.time);
    expect(r.error).toBeUndefined();
    expect(r.state.fleets[fleetId]?.location).toBe(hero.home); // warped back to the capital
    expect(r.state.heroes![rec!.id]?.cooldowns?.['fx:recall']).toBeGreaterThan(st.time);
  });

  it('hero.ability rally (hero.effect.aura capability) stores a live combat aura', () => {
    const s = newGame();
    const main = mainOf(s, 'p1'); // commander carries rally
    expect(main.abilities).toContain('rally');
    const r = order(s, castHeroAbility('p1', main.id, 'rally'), s.time); // range-0, no target
    expect(r.error).toBeUndefined();
    const auras = r.state.heroes![main.id]!.activeAuras;
    expect(auras?.length).toBe(1);
    expect(auras![0]!.bonus).toBe(0.1);
    expect(r.state.heroes![main.id]?.cooldowns?.['fx:aura']).toBeGreaterThan(s.time);
  });
});
