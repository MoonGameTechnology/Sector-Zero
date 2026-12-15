import { describe, it, expect } from 'vitest';
import { introFor, introForEvents } from './introTrigger';

describe('обучающие вставки — какой приказ что объясняет', () => {
  it('первый курс в сетевой партии объясняет, что мир идёт без игрока', () => {
    expect(introFor('fleet.move', false, true)).toBe('asyncDelay');
  });

  it('первое отступление объясняет отход', () => {
    expect(introFor('fleet.retreat', false, true)).toBe('retreat');
  });

  it('первый патруль объясняет круг и «Бить по радару»', () => {
    expect(introFor('shuttle.patrol', false, true)).toBe('patrol');
    expect(introFor('shuttle.patrol', false, false)).toBe('patrol');
  });

  it('СПИСОК ЗАКРЫТ: приказ без своей вставки не поднимает ничего', () => {
    expect(introFor('fleet.split', false, true)).toBeNull();
    expect(introFor('build.start', false, true)).toBeNull();
    expect(introFor('', false, true)).toBeNull();
  });
});

describe('обучающие вставки — тур владеет экраном', () => {
  it('ВО ВРЕМЯ ТУРА ВСТАВКИ МОЛЧАТ: двум учителям разом игрок не внемлет', () => {
    expect(introFor('fleet.move', true, true)).toBeNull();
    expect(introFor('fleet.retreat', true, true)).toBeNull();
  });
});

describe('обучающие вставки — только правда режима (правило 4)', () => {
  // Заказ владельца 2026-09-24: «убрать сообщение "мир идёт без вас"». В соло (схватка,
  // забег Sector Zero) мир без игрока стоит, а флот летит секундами — вставка лгала.
  it('в соло первый курс «Мир идёт без вас» не поднимает', () => {
    expect(introFor('fleet.move', false, false)).toBeNull();
  });

  it('прочие вставки от режима не зависят', () => {
    expect(introFor('fleet.retreat', false, false)).toBe('retreat');
  });
});

describe('обучающие вставки — пакет событий мира', () => {
  const battle = [{ type: 'battle.resolved', payload: { phase: 'ground', location: 'w' } }];
  const wounded = { planets: { w: { owner: 'me', garrison: [{ count: 2, hp: 3 }] } }, fleets: {} };

  it('первый раненый наземный отряд после боя объясняет госпиталь', () => {
    expect(introForEvents(battle, wounded, 'me', false)).toBe('hospital');
  });

  it('во время тура и без раненых — молчит', () => {
    expect(introForEvents(battle, wounded, 'me', true)).toBeNull();
    expect(introForEvents([], wounded, 'me', false)).toBeNull();
  });

  // ONB-26: first contact with a mechanic an academy act teaches.
  const calm = { planets: {}, fleets: {} };
  it('свой космический бой, бой трёх сторон и мир за лимитом поднимают свою вставку', () => {
    const started = [
      { type: 'battle.started', payload: { phase: 'orbital', attacker: 'me', defender: 'x' } },
    ];
    expect(introForEvents(started, calm, 'me', false)).toBe('spaceBattle');
    const three = {
      ...calm,
      battles: { b: { sides: [{ owner: 'me' }, { owner: 'x' }, { owner: 'y' }] } },
    } as never;
    expect(introForEvents([{ type: 'battle.round', payload: {} }], three, 'me', false)).toBe(
      'multiSide',
    );
    const captured = [{ type: 'planet.captured', payload: {} }];
    expect(introForEvents(captured, calm, 'me', false, () => true)).toBe('beyondLimit');
    expect(introForEvents(captured, calm, 'me', false, () => false)).toBeNull();
    expect(introForEvents(started, calm, 'me', true)).toBeNull();
  });
});
