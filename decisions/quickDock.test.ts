import { describe, expect, it } from 'vitest';
import { PIN_SLOTS, livePins, pinState, rememberPick, returnShown, togglePin, type LastPick } from './quickDock';

describe('закреплённые флоты', () => {
  it('закреп добавляется в конец и снимается повторным нажатием', () => {
    expect(togglePin([], 'f1')).toEqual(['f1']);
    expect(togglePin(['f1', 'f2'], 'f3')).toEqual(['f1', 'f2', 'f3']);
    expect(togglePin(['f1', 'f2', 'f3'], 'f2')).toEqual(['f1', 'f3']);
  });

  it(`больше ${PIN_SLOTS} не закрепляется`, () => {
    const full = Array.from({ length: PIN_SLOTS }, (_, i) => `f${i}`);
    expect(togglePin(full, 'extra')).toEqual(full);
    expect(togglePin(full, 'f0')).toHaveLength(PIN_SLOTS - 1);
  });

  it('погибший флот уходит, слоты сдвигаются', () => {
    expect(livePins(['a', 'b', 'c'], (id) => id !== 'b')).toEqual(['a', 'c']);
  });

  it('состояние слота: бой важнее полёта, полёт важнее стоянки', () => {
    expect(pinState({ battleId: 'b1', movement: {} })).toBe('battle');
    expect(pinState({ battleId: null, movement: {} })).toBe('moving');
    expect(pinState({ battleId: null, movement: null })).toBe('idle');
  });
});

describe('возврат к последнему выделенному', () => {
  const fleet: LastPick = { kind: 'fleet', id: 'f1' };
  const spy: LastPick = { kind: 'spy', id: 3 };

  it('пустое выделение память не стирает, новое — заменяет', () => {
    expect(rememberPick(fleet, null)).toBe(fleet);
    expect(rememberPick(fleet, spy)).toBe(spy);
    expect(rememberPick(null, null)).toBeNull();
  });

  it('кнопка видна, только когда ничего не выделено и запомненное живо', () => {
    const alive = () => true;
    expect(returnShown(fleet, false, alive)).toBe(true);
    expect(returnShown(fleet, true, alive)).toBe(false);
    expect(returnShown(null, false, alive)).toBe(false);
    expect(returnShown(fleet, false, () => false)).toBe(false);
  });
});
