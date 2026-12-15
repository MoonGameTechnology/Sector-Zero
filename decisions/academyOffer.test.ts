import { describe, expect, it } from 'vitest';
import type { GameState } from '../packages/shared-core/src/index';
import { ACADEMY_ACTS } from '../packages/protocol/src/training';
import { ACT_FOR_INTRO, actOffer, inMultiSideBattle, spaceBattleStarted } from './academyOffer';

const battles = (...owners: (string | null)[][]) =>
  ({
    battles: Object.fromEntries(
      owners.map((sides, i) => [`b${i}`, { sides: sides.map((owner) => ({ owner })) }]),
    ),
  }) as unknown as Pick<GameState, 'battles'>;

describe('ONB-26: акт при первой встрече механики', () => {
  it('каждая вводная ведёт к существующему акту', () => {
    for (const act of Object.values(ACT_FOR_INTRO)) expect(ACADEMY_ACTS).toContain(act);
  });

  it('пройденный акт не называется (правило 1)', () => {
    expect(actOffer('market', [])).toBe('trade');
    expect(actOffer('market', ['trade'])).toBeUndefined();
    expect(actOffer('tech', [])).toBeUndefined();
    // Intro ids that are names on Object.prototype are not acts.
    for (const id of ['constructor', 'toString', 'hasOwnProperty', '__proto__'])
      expect(actOffer(id, [])).toBeUndefined();
  });

  it('бой трёх сторон — только с игроком внутри (правило 3)', () => {
    expect(inMultiSideBattle(battles(['me', 'vega']), 'me')).toBe(false);
    expect(inMultiSideBattle(battles(['me', 'vega', null]), 'me')).toBe(true);
    expect(inMultiSideBattle(battles(['a', 'b', 'c']), 'me')).toBe(false);
    expect(inMultiSideBattle({ battles: {} } as Pick<GameState, 'battles'>, 'me')).toBe(false);
  });

  it('свой космический бой — по событию начала боя на орбите', () => {
    const started = (phase: string, attacker: string, defender: string) => [
      { type: 'battle.started', payload: { phase, attacker, defender } },
    ];
    expect(spaceBattleStarted(started('orbital', 'me', 'patrol'), 'me')).toBe(true);
    expect(spaceBattleStarted(started('orbital', 'patrol', 'me'), 'me')).toBe(true);
    expect(spaceBattleStarted(started('ground', 'me', 'patrol'), 'me')).toBe(false);
    expect(spaceBattleStarted(started('orbital', 'a', 'b'), 'me')).toBe(false);
    expect(spaceBattleStarted([{ type: 'planet.captured', payload: {} }], 'me')).toBe(false);
  });
});
