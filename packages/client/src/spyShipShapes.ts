/**
 * Корабли шпионов на карте (SPM-1, заказ владельца 2026-11-20): три силуэта — «Игла», «Скат» и
 * «Жало» — в той же сетке 24×24 носом вверх, что и корпуса флотов (`shipShapes.ts`). Каждому
 * шпиону выпадает один из них случайно, но навсегда: выбор — функция хозяина, слота и
 * поколения шпиона, поэтому тот же шпион всегда на том же корабле, а замена погибшего может
 * прилететь на другом. Только геометрия: цвет, пунктир «стелс» и прозрачность задаёт вызов.
 */

export const SPY_SHIP_SHAPES = {
  needle: {
    hull: 'M12 0.8 13.6 6.4 14 10 18.6 15.3 20.2 19.3 15.5 17.4 14.4 18.1 13.3 22.2H10.7L9.6 18.1 8.5 17.4 3.8 19.3 5.4 15.3 10 10 10.4 6.4Z',
    detail:
      'M12 4.4 10.9 10.8 12 14.2 13.1 10.8ZM12 14.2V19.6M10 10 10.2 14.4 11.1 17.4V20.5M14 10 13.8 14.4 12.9 17.4V20.5' +
      'M10.2 13 6 17.1 8.8 16 10.7 16.8M13.8 13 18 17.1 15.2 16 13.3 16.8',
    engines: 'M11 21.3H13',
  },
  ray: {
    hull: 'M12 2.2 14.3 4.5Q16 8.4 22.8 12.1L19 15.6 16.7 15.4 15 17.1 14.2 15.3 12.9 21.4H11.1L9.8 15.3 9 17.1 7.3 15.4 5 15.6 1.2 12.1Q8 8.4 9.7 4.5Z',
    detail:
      'M12 4.6 9.9 8.8 12 12.6 14.1 8.8ZM12 12.6V18.6M8.7 7 8.9 10.5 10.5 13.5 10 16.4M15.3 7 15.1 10.5 13.5 13.5 14 16.4' +
      'M9 10.4 3.7 12.5 5.6 14 9.9 12.7M15 10.4 20.3 12.5 18.4 14 14.1 12.7',
    engines: 'M11.3 20.5H12.7',
  },
  sting: {
    hull: 'M9 0.9 10.6 7.1 12 8.3 13.4 7.1 15 0.9 16.9 6.6 16.5 9.8 19.8 14.3 20.3 17.8 16.1 15.6 15.5 19 13.9 19.9 13.4 22.1H10.6L10.1 19.9 8.5 19 7.9 15.6 3.7 17.8 4.2 14.3 7.5 9.8 7.1 6.6Z',
    detail:
      'M9 4.1 8.7 8.1 10 11.7 8.1 14.1 5.5 15.5M15 4.1 15.3 8.1 14 11.7 15.9 14.1 18.5 15.5' +
      'M12 8.3 10 11.7 10.5 15.2 12 18.8 13.5 15.2 14 11.7ZM12 11V14.6M8.1 14.1 10 15.8 10.2 18.3M15.9 14.1 14 15.8 13.8 18.3',
    engines: 'M10.9 21.3H13.1',
  },
} as const;

export type SpyShipId = keyof typeof SPY_SHIP_SHAPES;

const SPY_SHIP_IDS = Object.keys(SPY_SHIP_SHAPES) as SpyShipId[];

/** Корабль шпиона `id` поколения `gen` у игрока `owner`: случайный на вид, но всегда один и
 *  тот же для той же тройки (FNV-1a по строке «хозяин:слот:поколение»). */
export function spyShipOf(owner: string, id: number, gen: number): SpyShipId {
  let h = 0x811c9dc5;
  const key = `${owner}:${id}:${gen}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return SPY_SHIP_IDS[h % SPY_SHIP_IDS.length]!;
}

type ShipPaths = { hull: Path2D; detail: Path2D; engines: Path2D };
const paths = new Map<SpyShipId, ShipPaths>();

function spyShipPaths(id: SpyShipId): ShipPaths {
  let cached = paths.get(id);
  if (!cached) {
    const shape = SPY_SHIP_SHAPES[id];
    cached = {
      hull: new Path2D(shape.hull),
      detail: new Path2D(shape.detail),
      engines: new Path2D(shape.engines),
    };
    paths.set(id, cached);
  }
  return cached;
}

/** Нарисовать корабль шпиона в текущей системе координат (бокс 24×24 с центром в 12,12):
 *  пунктирный контур и бледная заливка — «стелс», чтобы его не путали с флотом. Цвет —
 *  `fillStyle`/`strokeStyle` вызова; пунктир и толщины ставит и снимает сама. */
export function drawSpyShip(g: CanvasRenderingContext2D, id: SpyShipId, detail: boolean): void {
  const p = spyShipPaths(id);
  const alpha = g.globalAlpha;
  g.lineJoin = 'round';
  g.globalAlpha = alpha * 0.22;
  g.fill(p.hull, 'evenodd');
  g.globalAlpha = alpha;
  g.lineWidth = detail ? 0.95 : 1.2;
  g.setLineDash([1.6, 1.1]);
  g.stroke(p.hull);
  g.setLineDash([]);
  if (!detail) return;
  g.shadowBlur = 0;
  g.lineWidth = 0.45;
  g.stroke(p.detail);
  g.lineWidth = 1.15;
  g.stroke(p.engines);
}
