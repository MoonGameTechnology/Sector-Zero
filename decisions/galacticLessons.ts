import { yardDefended, squadronSupported } from './academyOperations';
import { spaceWon } from './academySpaceBattle';
import { spiesWon } from './academySpies';
import { tradeWon } from './academyTrade';
import { empireWon } from './academyEmpire';
import { graduationWon } from './academyGraduation';
import { thirdWon } from './academyThirdSide';
import {
  ACADEMY_ACTS,
  GALACTIC_LESSONS,
  TRAINING_BLOCKS,
  type AcademyAct,
  type GalacticLesson,
} from '../packages/protocol/src/training';
import { GUIDE_TARGET, GUIDE_ASSAULT } from './firstMatchGuide';
import { hullFraction, type GameState, type GameData } from '../packages/shared-core/src/index';
export { ACADEMY_ACTS, GALACTIC_LESSONS, TRAINING_BLOCKS, type AcademyAct, type GalacticLesson };
export const LESSON_HOME = 'home_1';
export const LESSON_FLEET = 'lesson-fleet';
export const LESSON_RELAY = 'relay';
/** Act I: the home militia that the frigate carries (ONB-20). The survivors of the first
 *  assault stay as the garrison of the taken planet and make the second landing. */
export const LANDING_TROOPS = 4;

// Each of the old qualifications covered both lessons in one of the new blocks.
const legacy = ['outpost', 'research', 'repair', 'air', 'landing'];
export function readQualifications(raw: string | null): GalacticLesson[] {
  try {
    const ids: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(ids)) return [];
    const completed = new Set(ids);
    TRAINING_BLOCKS.forEach((block, i) => {
      if (completed.has(legacy[i])) for (const lesson of block) completed.add(lesson);
    });
    return GALACTIC_LESSONS.filter((id) => completed.has(id));
  } catch {
    return [];
  }
}

/**
 * The recommended next act (ONB-19, owner's resolution 2026-12-01): the course runs in
 * `ACADEMY_ACTS` order, because each act adds its mechanic to the chain of the previous
 * ones. The first act not yet passed; none when every act is passed.
 */
export function nextAct(done: readonly GalacticLesson[]): AcademyAct | undefined {
  return ACADEMY_ACTS.find((act) => !done.includes(act));
}

/** Inspect the actual exercise outcome, also when the player skips a hint. */
export function lessonWon(id: GalacticLesson, s: GameState, me: string, data: GameData): boolean {
  const site = s.planets[GUIDE_ASSAULT];
  const ship = s.fleets[LESSON_FLEET];
  switch (id) {
    case 'air-operation':
      // The shuttle's landing takes the world, and with it the act (the last of the four
      // air objectives implies it). A world taken by fleet first ends the act too: the
      // pirates' raid needs their world, and a strike on your own world has no target.
      return site?.owner === me;
    case 'first-landing':
      return (
        site?.owner === me &&
        (!s.planets[GUIDE_TARGET] || s.planets[GUIDE_TARGET]!.owner === me) &&
        s.planets[LESSON_RELAY]?.owner === me &&
        s.players[me]?.technologies?.completed.includes('frigate_design') === true
      );
    case 'space-battle':
      return spaceWon(s, me);
    case 'third-side':
      return thirdWon(s, me);
    case 'spies':
      return spiesWon(s, me);
    case 'trade':
      return tradeWon(s, me);
    case 'empire':
      return empireWon(s, me, data);
    case 'graduation':
      return graduationWon(s, me);
    case 'hold-yard':
      return yardDefended(s, data);
    case 'flagship-support':
      return squadronSupported(s, me);
    case 'navigation':
      return s.planets[GUIDE_TARGET]?.owner === me;
    case 'mining':
      return s.planets[GUIDE_TARGET]?.buildings.some((b) => b.type === 'metal_station') === true;
    case 'science':
      return s.players[me]?.technologies?.completed.includes('frigate_design') === true;
    case 'shipyard':
      return Object.values(s.fleets).some(
        (f) => f.owner === me && f.units.some((u) => u.unit === 'frigate' && u.count > 0),
      );
    case 'combat':
      return !!ship && !s.fleets.lesson_patrol;
    case 'docking':
      return ship?.location === LESSON_HOME && hullFraction(ship, data) >= 0.999;
    case 'sortie':
      return (
        !!site &&
        site.garrison.reduce(
          (hp, stack) => hp + (stack.hp ?? stack.count * data.units[stack.unit]!.stats.hp!),
          0,
        ) <
          2 * data.units.militia!.stats.hp! &&
        s.planets[LESSON_HOME]?.hangar?.some((sq) =>
          sq.units.some((u) => u.unit === 'bomber' && u.count > 0),
        ) === true
      );
    case 'missile':
      return (
        !!site &&
        (site.buildings.find((b) => b.type === 'radar')?.hp ?? 0) < data.buildings.radar!.hp
      );
    case 'transport':
      return (
        !!site &&
        site.owner === me &&
        (site.garrison.find((u) => u.unit === 'militia')?.count ?? 0) >= 4
      );
    case 'assault':
      return site?.owner === me;
  }
}
