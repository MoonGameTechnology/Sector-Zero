import { LESSON_FLEET } from '../../decisions/galacticLessons';
import { radarSignatures } from '../../packages/shared-core/src/index';
import type { LessonHost } from './galacticLessons';
import { cam, centerOn, world } from './mapCamera';
import { vision } from './mapFog';
import { paintedContacts } from './mapRadar';
import type { SpotlightStep } from './spotlight';

/** Hold the raid outside visual range until the player has read the actual contact.
 *  Then follow the combat event for that sortie, even if the player fast-forwards. */
export function raidSteps(h: LessonHost): SpotlightStep[] {
  let contact: { x: number; y: number };
  let size: string;
  let strikeId: string;
  let downed = false;
  const acquire = () => {
    const s = h.world();
    const raid = s.strikes?.find((strike) => strike.squadronId === 'academy-raid');
    if (!raid) return false;
    const contacts = vision ? paintedContacts.values() : radarSignatures(s, h.me, h.data);
    for (const mark of contacts) {
      if (!mark.air || !mark.position) continue;
      contact = { ...mark.position };
      size = mark.size;
      strikeId = raid.id;
      return true;
    }
    return false;
  };
  const home = h.world().planets[h.home]!.position;
  const marker = (position: { x: number; y: number }) => {
    const p = world(position);
    return { left: p.x - 19, top: p.y - 19, width: 38, height: 38 };
  };
  return [
    {
      id: 'hold-yard.acquire',
      copy: 'gw.radar-sweep',
      target: null,
      holdClock: true,
      advance: { on: 'state', when: acquire },
    },
    {
      id: 'hold-yard.contact',
      copy: 'gw.radar-contact',
      target: null,
      holdClock: true,
      focus: () => centerOn(contact, cam.scale),
      anchor: () => marker(contact),
      markerLabel: () => '▲ ' + size,
      advance: { on: 'tap' },
    },
    {
      id: 'hold-yard.raid',
      copy: 'gw.raid',
      target: null,
      watch: true,
      focus: () =>
        centerOn({ x: (home.x + contact.x) / 2, y: (home.y + contact.y) / 2 }, cam.scale),
      onEvents: (events) => {
        for (const event of events) {
          if (event.type !== 'pd.fired') continue;
          const p = event.payload as {
            owner: string;
            fleetId: string;
            strikeId: string;
            downed: number;
          };
          if (
            p.owner === h.me &&
            p.fleetId === LESSON_FLEET &&
            p.strikeId === strikeId &&
            p.downed > 0
          )
            downed = true;
        }
      },
      advance: { on: 'state', when: () => downed },
    },
    {
      id: 'hold-yard.intercepted',
      copy: 'gw.raid-confirmed',
      focus: () => centerOn(home, cam.scale),
      anchor: () => marker(home),
      target: null,
      holdClock: true,
      advance: { on: 'tap' },
    },
  ];
}
