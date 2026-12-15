/**
 * ИМЕНА ИГРОКОВ НАД ИХ ТЕРРИТОРИЕЙ при отдалении карты (заказ владельца 2026-12-09: «на
 * максимальном зуме названия планет убираются, а имена игроков появляются на их территории,
 * как в стратегиях про галактические империи»).
 *
 * 1. **Имя проступает там же, где растворяются провинции.** Непрозрачность растёт от
 *    `provinceDetail` 0.5 до 0 (`mapLod.ts`): то же число, по которому при отдалении гаснут
 *    внутренние границы и дороги, только полоса вдвое уже — имя появляется уже на общем
 *    плане, а не на середине щипка. Анимации нет: имя следует за масштабом, который задаёт
 *    игрок, поэтому режиму «меньше движения» выключать нечего.
 * 2. **Имена планет уходят навстречу.** Их множитель — `1 − alpha` имени игрока: на общем
 *    плане подписей миров нет вовсе, даже своих, и в середине перехода не бывает двух
 *    полных слоёв текста сразу.
 * 3. **Одна подпись на игрока — над его самым большим связным куском.** Территория рвётся
 *    войной на островки; имя над каждым засорило бы карту. Кусок — миры одного владельца,
 *    связанные дорогами карты. Место — средняя точка его миров.
 * 4. **Владелец — как его ЗНАЕТ зритель**, не правда мира: вызывающий отдаёт ту же функцию,
 *    которой красится политическая заливка (`knownOwner`). Иначе имя выдало бы скрытый
 *    туманом захват.
 * 5. **Размер — по размаху территории.** Кегль подбирается так, чтобы имя легло на ширину
 *    куска, и зажат в [{@link EMPIRE_FONT_MIN}, {@link EMPIRE_FONT_MAX}] px и долю ширины
 *    экрана: на телефоне имя большой державы не шире экрана, имя одного мира всё равно
 *    читается.
 * 6. **Имена не наезжают друг на друга.** Раньше раскладывается большая территория. Не
 *    влезает — имя уменьшается до минимального кегля, потом сдвигается на строку вверх или
 *    вниз; места нет — не рисуется: лучше без одного имени, чем два нечитаемых. Занятые
 *    прямоугольники возвращаются, чтобы подписи областей (`regionName.ts`) их обходили.
 */

/** Минимальный кегль имени игрока, px: читается на телефоне. */
export const EMPIRE_FONT_MIN = 13;
/** Максимальный кегль имени игрока, px. */
export const EMPIRE_FONT_MAX = 44;
/** Доля ширины экрана, выше которой кегль не растёт (правило 5). */
const FONT_PER_WIDTH = 0.085;

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/** Непрозрачность имён игроков при детализации провинций `provinceDetail` 0..1 (правило 1). */
export function empireLabelAlpha(provinceDetail: number): number {
  return clamp01(1 - 2 * provinceDetail);
}

/** Множитель непрозрачности имён планет (правило 2). */
export function planetNameFade(provinceDetail: number): number {
  return 1 - empireLabelAlpha(provinceDetail);
}

export interface EmpireNode {
  id: string;
  x: number;
  y: number;
  links: readonly string[];
}

/** Территория игрока под подпись: средняя точка и рамка самого большого куска (мир. коорд.). */
export interface EmpireTerritory {
  owner: string;
  /** Миров в куске — порядок важности при раскладке. */
  size: number;
  x: number;
  y: number;
  minX: number;
  maxX: number;
}

/** Самый большой связный кусок каждого владельца (правила 3, 4). Порядок: крупнее раньше,
 *  при равенстве — по id владельца, чтобы раскладка не мигала от кадра к кадру. */
export function empireTerritories(
  nodes: readonly EmpireNode[],
  ownerOf: (id: string) => string | null,
): EmpireTerritory[] {
  const owner = new Map<string, string>();
  for (const n of nodes) {
    const o = ownerOf(n.id);
    if (o !== null) owner.set(n.id, o);
  }
  // Дороги карты — в обе стороны: связь, записанная у одного конца, связывает оба.
  const near = new Map<string, string[]>();
  const link = (a: string, b: string): void => {
    const list = near.get(a);
    if (list) list.push(b);
    else near.set(a, [b]);
  };
  for (const n of nodes) {
    for (const id of n.links) {
      if (owner.get(n.id) === undefined || owner.get(n.id) !== owner.get(id)) continue;
      link(n.id, id);
      link(id, n.id);
    }
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const best = new Map<string, EmpireTerritory>();
  for (const n of nodes) {
    const o = owner.get(n.id);
    if (o === undefined || seen.has(n.id)) continue;
    const stack = [n.id];
    seen.add(n.id);
    let size = 0,
      sx = 0,
      sy = 0,
      minX = Infinity,
      maxX = -Infinity;
    while (stack.length > 0) {
      const p = byId.get(stack.pop()!)!;
      size++;
      sx += p.x;
      sy += p.y;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      for (const id of near.get(p.id) ?? []) {
        if (seen.has(id) || !byId.has(id)) continue;
        seen.add(id);
        stack.push(id);
      }
    }
    const was = best.get(o);
    if (was && was.size >= size) continue;
    best.set(o, { owner: o, size, x: sx / size, y: sy / size, minX, maxX });
  }
  return [...best.values()].sort(
    (a, b) => b.size - a.size || (a.owner < b.owner ? -1 : a.owner > b.owner ? 1 : 0),
  );
}

/** Имя на экране: `span` — ширина куска в px, точка — его середина в px. */
export interface EmpireLabelInput {
  owner: string;
  text: string;
  x: number;
  y: number;
  span: number;
}

export interface PlacedEmpireLabel {
  owner: string;
  text: string;
  x: number;
  y: number;
  font: number;
}

export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Разложить имена игроков на экране (правила 5, 6). `labels` — в порядке важности;
 * `measure(text)` — ширина строки при кегле 1 px тем начертанием, которым её нарисуют
 * (ширина растёт с кеглем линейно). `taken` дополняется прямоугольниками разложенных имён.
 */
export function layoutEmpireLabels(
  labels: readonly EmpireLabelInput[],
  measure: (text: string) => number,
  view: { width: number },
  taken: LabelBox[] = [],
  margin = 6,
): PlacedEmpireLabel[] {
  const out: PlacedEmpireLabel[] = [];
  const top = Math.max(EMPIRE_FONT_MIN, Math.min(EMPIRE_FONT_MAX, view.width * FONT_PER_WIDTH));
  for (const label of labels) {
    const unit = measure(label.text);
    if (!(unit > 0)) continue;
    const fit = Math.max(EMPIRE_FONT_MIN, Math.min(top, label.span / unit));
    const sizes = [fit];
    for (let f = fit * 0.8; f > EMPIRE_FONT_MIN; f *= 0.8) sizes.push(f);
    if (fit > EMPIRE_FONT_MIN) sizes.push(EMPIRE_FONT_MIN);
    let placed: PlacedEmpireLabel | null = null;
    for (const shift of [0, -1, 1]) {
      for (const font of sizes) {
        const width = unit * font;
        const height = font * 1.2;
        let x = label.x;
        if (x >= 0 && x <= view.width)
          x =
            width + 2 * margin >= view.width
              ? view.width / 2
              : Math.min(view.width - margin - width / 2, Math.max(margin + width / 2, x));
        const y = label.y + shift * height;
        const box = {
          left: x - width / 2,
          right: x + width / 2,
          top: y - height / 2,
          bottom: y + height / 2,
        };
        if (
          taken.some(
            (o) =>
              box.left < o.right && box.right > o.left && box.top < o.bottom && box.bottom > o.top,
          )
        )
          continue;
        taken.push(box);
        placed = { owner: label.owner, text: label.text, x, y, font };
        break;
      }
      if (placed) break;
    }
    if (placed) out.push(placed);
  }
  return out;
}
