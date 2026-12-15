/**
 * ИМЕНА ИГРОКОВ НАД ТЕРРИТОРИЕЙ: когда проступают, где стоят, каким кеглем и как не
 * наезжают друг на друга.
 */
import { describe, expect, it } from 'vitest';
import {
  EMPIRE_FONT_MAX,
  EMPIRE_FONT_MIN,
  empireLabelAlpha,
  empireTerritories,
  layoutEmpireLabels,
  planetNameFade,
  type LabelBox,
} from './empireName';

const node = (id: string, x: number, y: number, links: string[] = []) => ({ id, x, y, links });

describe('проступание при отдалении', () => {
  it('на общем плане имя видно полностью, вблизи его нет', () => {
    expect(empireLabelAlpha(0)).toBe(1);
    expect(empireLabelAlpha(0.5)).toBe(0);
    expect(empireLabelAlpha(1)).toBe(0);
  });

  it('имена планет уходят навстречу: на общем плане их нет, вблизи — полностью', () => {
    expect(planetNameFade(0)).toBe(0);
    expect(planetNameFade(1)).toBe(1);
    for (const d of [0, 0.1, 0.25, 0.4, 0.6])
      expect(planetNameFade(d) + empireLabelAlpha(d)).toBe(1);
  });
});

describe('территории', () => {
  it('одна подпись на игрока — над самым большим связным куском, в его средней точке', () => {
    const nodes = [
      node('a', 0, 0, ['b']),
      node('b', 100, 0, ['c']),
      node('c', 200, 60),
      node('d', 900, 900, ['e']),
      node('e', 1000, 900),
    ];
    const owners: Record<string, string> = { a: 'p1', b: 'p1', c: 'p1', d: 'p1', e: 'p2' };
    const out = empireTerritories(nodes, (id) => owners[id] ?? null);
    expect(out).toEqual([
      { owner: 'p1', size: 3, x: 100, y: 20, minX: 0, maxX: 200 },
      { owner: 'p2', size: 1, x: 1000, y: 900, minX: 1000, maxX: 1000 },
    ]);
  });

  it('связь, записанная у одного конца дороги, связывает оба; чужой мир кусок рвёт', () => {
    const nodes = [
      node('a', 0, 0),
      node('b', 10, 0, ['a', 'c']),
      node('c', 20, 0, ['d']),
      node('d', 30, 0),
    ];
    const owners: Record<string, string> = { a: 'p1', b: 'p1', c: 'p2', d: 'p1' };
    const p1 = empireTerritories(nodes, (id) => owners[id] ?? null).find((t) => t.owner === 'p1');
    expect(p1?.size).toBe(2);
    expect(p1?.x).toBe(5);
  });

  it('ничьи миры имени не дают; при равенстве порядок по id владельца', () => {
    const nodes = [node('a', 0, 0), node('b', 50, 0), node('c', 90, 0)];
    const owners: Record<string, string | null> = { a: 'p2', b: null, c: 'p1' };
    expect(empireTerritories(nodes, (id) => owners[id] ?? null).map((t) => t.owner)).toEqual([
      'p1',
      'p2',
    ]);
  });
});

describe('раскладка', () => {
  const unit = (text: string): number => text.length * 0.7;

  it('кегль ложится на ширину территории и зажат в пределах', () => {
    const [wide] = layoutEmpireLabels(
      [{ owner: 'p1', text: 'ABCDE', x: 500, y: 300, span: 175 }],
      unit,
      { width: 1200 },
    );
    expect(wide!.font).toBe(EMPIRE_FONT_MAX);
    const [fit] = layoutEmpireLabels(
      [{ owner: 'p1', text: 'ABCDE', x: 500, y: 300, span: 105 }],
      unit,
      { width: 1200 },
    );
    expect(fit!.font).toBeCloseTo(30);
    const [small] = layoutEmpireLabels(
      [{ owner: 'p1', text: 'ABCDE', x: 500, y: 300, span: 10 }],
      unit,
      { width: 1200 },
    );
    expect(small!.font).toBe(EMPIRE_FONT_MIN);
  });

  it('на узком экране телефона кегль не растёт выше доли ширины', () => {
    const [label] = layoutEmpireLabels(
      [{ owner: 'p1', text: 'AB', x: 180, y: 300, span: 5000 }],
      unit,
      { width: 360 },
    );
    expect(label!.font).toBeLessThanOrEqual(360 * 0.085 + 1e-9);
    expect(label!.font).toBeGreaterThanOrEqual(EMPIRE_FONT_MIN);
  });

  it('имена не наезжают друг на друга; занятые прямоугольники возвращаются', () => {
    const taken: LabelBox[] = [];
    const out = layoutEmpireLabels(
      [
        { owner: 'p1', text: 'ALPHA', x: 400, y: 300, span: 300 },
        { owner: 'p2', text: 'BETA', x: 410, y: 305, span: 300 },
      ],
      unit,
      { width: 1200 },
      taken,
    );
    expect(taken.length).toBe(out.length);
    for (let i = 0; i < taken.length; i++)
      for (let j = i + 1; j < taken.length; j++) {
        const a = taken[i]!,
          b = taken[j]!;
        expect(a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top).toBe(
          false,
        );
      }
    expect(out[0]!.owner).toBe('p1');
  });

  it('места нет — имя не рисуется', () => {
    const taken: LabelBox[] = [{ left: 0, right: 1200, top: 0, bottom: 800 }];
    expect(
      layoutEmpireLabels(
        [{ owner: 'p1', text: 'A', x: 600, y: 400, span: 50 }],
        unit,
        { width: 1200 },
        taken,
      ),
    ).toEqual([]);
  });

  it('имя у края экрана сдвигается внутрь', () => {
    const [label] = layoutEmpireLabels(
      [{ owner: 'p1', text: 'ABCDEFGH', x: 5, y: 300, span: 10 }],
      unit,
      { width: 400 },
    );
    expect(label!.x - (unit('ABCDEFGH') * label!.font) / 2).toBeGreaterThanOrEqual(6 - 1e-9);
  });
});
