/** DOM/navigation adapter for the operation half of the guided first match; it reads the
 * screen and moves the camera or windows, and never sends a game order. */
import { GUIDE_TROOP, guideHeroFleet } from '../../decisions/firstMatchGuide';
import { hasPlannedArmyLoad } from '../../decisions/armyTransferRows';
import { data } from './gameData';
import type { GameState } from '../../packages/shared-core/src/index';
import type { OperationUi } from './firstMatchOperation';
import {
  aiming,
  heroSpawnAim,
  assaultAim,
  mobileDraft,
  pickFleets,
  pickWorld,
  selFleet,
  selPlanet,
  selSquadron,
  strikeAim,
  troopsPlan,
} from './interaction';
import { focusWorld, panBy, world } from './mapCamera';
import { hangarBadgeRect } from './mapHangars';

interface OperationDomHost {
  world(): GameState;
  me(): string;
  mobile: boolean;
  expanded(): boolean;
  collapse(): void;
  market(good: string): void;
  render(): void;
}

export function operationUi(h: OperationDomHost): OperationUi {
  const hero = () => guideHeroFleet(h.world(), h.me());
  const point = (planet: string) =>
    h.world().planets[planet] ? world(h.world().planets[planet]!.position) : null;
  const details = () => {
    if (h.mobile && !h.expanded())
      document.querySelector<HTMLButtonElement>('#mobile-sheet [data-mobile="details"]')?.click();
  };
  const visible = (selector: string) =>
    Array.from(document.querySelectorAll(selector)).some((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    });
  return {
    mobile: h.mobile,
    visible,
    productionCount: () => Number(document.querySelector('#constructor .cn-sv')?.textContent ?? 1),
    selectedWorld: () => selPlanet,
    selectedFleet: () => selFleet,
    selectedSquadron: () => selSquadron,
    hangar: (spot) => hangarBadgeRect(spot),
    heroSelector: () => {
      const f = hero();
      return f ? `[data-act="selfleet"][data-arg="${CSS.escape(f.id)}"]` : null;
    },
    anchor: (planet) => {
      const p = point(planet);
      return p && p.x > 22 && p.x < innerWidth - 22 && p.y > 80 && p.y < innerHeight - 44
        ? { left: p.x - 22, top: p.y - 22, width: 44, height: 44 }
        : null;
    },
    show: (target) => {
      if (target.startsWith('market:')) {
        h.market(target.slice(7));
      } else if (target.startsWith('world:')) {
        focusWorld(target.slice(6));
        pickWorld(target.slice(6));
        h.render();
        details();
      } else if (target === 'hero') {
        const f = hero();
        if (!f) return;
        if (f.location) {
          focusWorld(f.location);
          pickWorld(f.location);
        } else pickFleets([f.id], (id) => h.world().fleets[id]?.owner === h.me());
        h.render();
        details();
      } else {
        if (h.mobile) h.collapse();
        focusWorld(target);
        // The desktop fleet console covers the middle and bottom of the map: the world
        // goes to the upper right, where no command button sits over it.
        const p = point(target);
        if (p)
          panBy(
            innerWidth * (h.mobile ? 0.5 : 0.78) - p.x,
            innerHeight * (h.mobile ? 0.46 : 0.3) - p.y,
          );
      }
    },
    intent: (kind) => {
      if (kind === 'details') return h.expanded();
      if (kind === 'spawn') return heroSpawnAim !== null;
      if (kind === 'move') return aiming;
      if (kind === 'assault') return assaultAim;
      if (kind.startsWith('assault-picked:'))
        return mobileDraft?.order === 'assault' &&
          mobileDraft.target.kind === 'planet' && mobileDraft.target.id === kind.slice(15);
      if (kind === 'strike') return strikeAim !== null;
      if (kind === 'troops-ready') return hasPlannedArmyLoad(h.world(), troopsPlan, GUIDE_TROOP, data);
      if (kind.startsWith('picked:'))
        return (
          mobileDraft?.order === 'move' &&
          mobileDraft.target.kind === 'planet' &&
          mobileDraft.target.id === kind.slice(7)
        );
      return false;
    },
  };
}
