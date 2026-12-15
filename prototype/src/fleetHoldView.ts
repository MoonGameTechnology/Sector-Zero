import { reserveFlightBadge } from './flightTag';
import { viewWidth } from './mapCamera';
/** Fleet hold readouts: fixed-width bars replace per-unit map pips. */
import { holdBadgePosition, type FleetHold } from '../../decisions/fleetHolds';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { livePctHtml } from './liveTimers';
import {
  FLEET_COUNT_FONT,
  countTextWidth,
  drawFleetSign,
  fleetCountWidth,
} from '../../packages/client/src/fleetCountBadge';
import { drawChevron } from './veteranChevrons';

const number = (n: number): string => String(Math.round(n * 10) / 10);
const color = (m: FleetHold): string => (m.kind === 'hangar' ? '#7bdce8' : '#e6bc7b');
const icon = (m: FleetHold): string => (m.kind === 'hangar' ? '◇' : '▣');
const label = (m: FleetHold): string =>
  m.kind === 'hangar' ? t('cargo.meter.hangar') : t('cargo.meter.troops');

/** Visible figures are actual cargo; the striped segment and its own caption are
 * reservations. A full hold is normal, not a red damage/warning state. */
export function fleetHoldsHtml(meters: readonly FleetHold[]): string {
  if (!meters.length) return '';
  return `<div class="holdmeters">${meters
    .map((m) => {
      const status =
        m.over > 0
          ? t('cargo.meter.over', { n: number(m.over) })
          : t('cargo.meter.free', { n: number(m.free) });
      // Доля — живой узел (`liveTimers.ts`): с цифрой в разметке карточка флота
      // пересобиралась бы с каждым процентом вместе с кнопками приказов.
      const loading =
        m.reserved > 0
          ? t('cargo.meter.loading', { n: number(m.reserved), p: livePctHtml(m.loadingWindows) })
          : '';
      // Выгрузка по таймеру (MSB-9): войска ещё в трюме, строка говорит, что они сходят.
      const unloading =
        m.unloading > 0
          ? t('cargo.meter.unloading', { n: number(m.unloading), p: livePctHtml(m.unloadingWindows) })
          : '';
      return `<div class="holdmeter${m.over > 0 ? ' over' : ''}" style="--hold-color:${color(m)}">
      <div class="holdmeter-head"><span>${icon(m)} ${esc(label(m))}</span><b>${number(m.used)} / ${number(m.capacity)}</b></div>
      <div class="holdmeter-track" aria-hidden="true"><i style="width:${m.usedFraction * 100}%"></i><i class="reserved" style="width:${m.reservedFraction * 100}%"></i></div>
      <div class="holdmeter-note"><span>${esc(status)}</span>${loading ? `<span class="holdmeter-loading">${loading}</span>` : ''}${unloading ? `<span class="holdmeter-loading">${unloading}</span>` : ''}</div>
    </div>`;
    })
    .join('')}</div>`;
}

/** All readings stay upright; their box moves away from the planet, independently
 * of the ship's heading. Unselected fleets use short bars; selection/close zoom adds
 * exact figures. The model is supplied only for the player's own fleets.
 *
 * It runs for every fleet on every frame, so it does without save()/restore(): each save
 * leaves ~0.8 KB on the browser's heap that only a major GC frees (`fleetCountBadge.ts`).
 * It sets what it uses and leaves the fill, stroke, line width, text alignment and
 * {@link FLEET_COUNT_FONT} set — the caller's own save() around its layer takes them back. */
export function drawFleetHoldBadge(
  cx: CanvasRenderingContext2D,
  anchor: { x: number; y: number },
  planet: { x: number; y: number } | null,
  ships: number,
  meters: readonly FleetHold[],
  detailed: boolean,
  ownerColor: string,
  /** Высшая степень «Выслуги» во флоте (`fleetVeteranGrade`); >0 — у числа кораблей шеврон. */
  veteran = 0,
  clashSide = 0,
): { x: number; y: number; w: number; h: number } {
  cx.font = FLEET_COUNT_FONT;
  cx.textBaseline = 'middle';
  cx.textAlign = 'left';

  const count = String(ships);
  const countWidth = fleetCountWidth(cx, ships) + (veteran > 0 ? 10 : 0);
  const figures = meters.map((m) => `${number(m.used)}/${number(m.capacity)}`);
  const textWidth = detailed ? Math.max(0, ...figures.map((s) => countTextWidth(cx, s))) : 0;
  const meterWidth = meters.length ? 44 + (detailed ? textWidth + 5 : 0) : 0;
  const gutter = meters.length ? 7 : 0;
  const width = countWidth + gutter + meterWidth;
  const height = Math.max(26, meters.length * 12 + 4);
  const box = holdBadgePosition(anchor, planet, width, height);
  if (clashSide) {
    const desired = box.x + clashSide * (width / 2 + 19);
    box.y += Math.abs(clashSide) * (anchor.y + 10 - height / 2 - box.y);
    // At the viewport edge let a long cargo meter drop below its own hull.
    const vw = viewWidth();
    box.x = anchor.x >= 0 && anchor.x <= vw ? Math.max(4, Math.min(desired, vw - width - 4)) : desired;
    box.y += Math.min(24, Math.abs(box.x - desired));
  }

  // One shared frame: fleet tally on the left, hold occupancy on the right.
  // The old nested count badge created two competing borders and made the readout
  // look like two unrelated windows stuck together.
  cx.fillStyle = 'rgba(3,14,22,.88)';
  cx.fillRect(box.x, box.y, width, height);
  cx.strokeStyle = ownerColor;
  cx.lineWidth = 1;
  cx.strokeRect(box.x + 0.5, box.y + 0.5, width - 1, height - 1);
  cx.fillStyle = ownerColor;
  cx.fillRect(box.x, box.y, 3, height);

  const centerY = box.y + height / 2;
  drawFleetSign(cx, box.x + 7, centerY);
  cx.fillStyle = '#f4f8fc';
  cx.fillText(count, box.x + 20, centerY);
  // Ветераны во флоте (решение владельца 2026-09-25): шеврон сразу за числом кораблей.
  if (veteran > 0) drawChevron(cx, box.x + 26 + countTextWidth(cx, count), centerY);

  if (meters.length) {
    const dividerX = box.x + countWidth + 0.5;
    cx.strokeStyle = 'rgba(190,219,229,.22)';
    cx.beginPath();
    cx.moveTo(dividerX, box.y + 4);
    cx.lineTo(dividerX, box.y + height - 4);
    cx.stroke();

    const rowStart = box.y + (height - meters.length * 12) / 2;
    cx.font = '600 10px ui-monospace,Menlo,monospace';
    meters.forEach((m, index) => {
      const y = rowStart + index * 12;
      const x = box.x + countWidth + gutter;
      cx.fillStyle = color(m);
      cx.fillText(icon(m), x, y + 6);

      const barX = x + 11;
      const barWidth = 24;
      const barHeight = 5;
      cx.fillStyle = 'rgba(190,219,229,.17)';
      cx.fillRect(barX, y + 3, barWidth, barHeight);
      cx.fillStyle = color(m);
      cx.fillRect(barX, y + 3, barWidth * m.usedFraction, barHeight);
      if (m.reservedFraction > 0) {
        const left = barX + barWidth * m.usedFraction;
        const reservedWidth = barWidth * m.reservedFraction;
        cx.save();
        cx.beginPath();
        cx.rect(left, y + 3, reservedWidth, barHeight);
        cx.clip();
        cx.strokeStyle = color(m);
        cx.lineWidth = 1;
        for (let p = left - barHeight; p < left + reservedWidth; p += 4) {
          cx.beginPath();
          cx.moveTo(p, y + 3 + barHeight);
          cx.lineTo(p + barHeight, y + 3);
          cx.stroke();
        }
        cx.restore();
      }
      if (detailed) {
        cx.fillStyle = m.over > 0 ? '#ff8b7e' : '#e0edf2';
        cx.fillText(figures[index]!, barX + barWidth + 5, y + 6);
      }
    });
    cx.font = FLEET_COUNT_FONT;
  }
  // Где встала плашка: рядом с ней значок ангара носителя (`mapHangars.ts`).
  reserveFlightBadge(box.x, box.y, width, height);
  return { x: box.x, y: box.y, w: width, h: height };
}
