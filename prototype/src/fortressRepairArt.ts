import { effectiveStats, forkSiteInBattle, type Fleet, type GameData, type GameState } from '../../packages/shared-core/src/index';
import { FORTRESS_BODY, fortressSiteOf } from '../../packages/shared-core/src/state/fortress';

export interface RepairLights { health: number; welding: boolean }

/** Only the owner's live hull conveys repair orders. The simulation pauses welding during battle. */
export function fortressRepairLights(s: GameState, f: Fleet, me: string, data: GameData): RepairLights | undefined {
  const body = f.units[0];
  if (f.owner !== me || body?.unit !== FORTRESS_BODY) return;
  const site = fortressSiteOf(s, f.id);
  if (!site?.fortress || site.fortress.assembly) return;
  const def = data.units[body.unit];
  if (!def) return;
  const full = effectiveStats(def, body, data).hp ?? 0;
  if (full <= 0) return;
  const health = Math.min(1, Math.max(0, (body.hp ?? full) / full));
  const order = site.fortress.repair;
  return { health, welding: !!order && order.remainingHp > 0 && health < 1 && !forkSiteInBattle(s, site) };
}

const ports = [[6, 6], [18, 6], [18, 18], [6, 18]] as const;

/** Four service lights in hull-local coordinates. Arcs move to the next unlit section. */
export function paintRepairLights(g: CanvasRenderingContext2D, state: RepairLights, now: number, motion: boolean): void {
  g.save();
  const restored = Math.floor(state.health * ports.length);
  for (const [i, [x, y]] of ports.entries()) {
    g.fillStyle = i < restored ? '#82e3d9' : '#284849';
    g.fillRect(x - 1.2, y - 0.7, 2.4, 1.4);
  }
  if (state.welding) {
    const [x, y] = ports[Math.min(3, restored)]!;
    const cycle = ((now + restored * 137) % 1260) / 1260;
    g.fillStyle = '#ffb65c';
    g.fillRect(x - 1, y - 1, 2, 2);
    if (motion && cycle < 0.36) {
      const t = cycle / 0.36;
      g.strokeStyle = '#ffcc80';
      g.lineWidth = 0.85;
      g.globalAlpha *= 1 - t;
      for (let i = 0; i < 4; i++) {
        const angle = (restored - 1.5) * Math.PI / 2 + i * 0.51;
        const dx = Math.cos(angle), dy = Math.sin(angle), r = 1.4 + t * (6 + i);
        g.beginPath();
        g.moveTo(x + dx * r, y + dy * r);
        g.lineTo(x + dx * (r + 2.4), y + dy * (r + 2.4));
        g.stroke();
      }
    }
  }
  g.restore();
}
