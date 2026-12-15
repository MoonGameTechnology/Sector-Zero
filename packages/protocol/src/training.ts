export const TRAINING_BLOCKS = [
  ['navigation', 'mining'],
  ['science', 'shipyard'],
  ['combat', 'docking'],
  ['sortie', 'missile'],
  ['transport', 'assault'],
] as const;
export const PRACTICE_LESSONS = TRAINING_BLOCKS.flat();
export const ACADEMY_ACTS = [
  'first-landing',
  // ONB-21: the fleet's two levers — one fleet attacks, several defend.
  'space-battle',
  'hold-yard',
  'flagship-support',
  'air-operation',
  // ONB-22: a fight of several sides — the salvo splits, peace changes the sums.
  'third-side',
  // ONB-23: espionage — the spy's recon decides how many troops to land.
  'spies',
  // ONB-24: the session market — sell a surplus, buy the shortage; an embargo closes a lot.
  'trade',
  // ONB-25: an empire — integration, the control limit and the capital that centres it.
  'empire',
  // The graduation (owner's resolution 2026-12-03): a duel against the main-match bot, no
  // script — the act is passed by taking the bot's capital.
  'graduation',
] as const;
export type AcademyAct = (typeof ACADEMY_ACTS)[number];
export const isAcademyAct = (id: unknown): id is AcademyAct =>
  ACADEMY_ACTS.some((act) => act === id);
export const GALACTIC_LESSONS = [...ACADEMY_ACTS, ...PRACTICE_LESSONS] as const;
export const academyComplete = (done: (id: GalacticLesson) => boolean) =>
  PRACTICE_LESSONS.every(done);
export type GalacticLesson = (typeof GALACTIC_LESSONS)[number];
export const isGalacticLesson = (id: unknown): id is GalacticLesson =>
  GALACTIC_LESSONS.some((lesson) => lesson === id);

export function lessonForMap(mapId: string | undefined): GalacticLesson | undefined {
  const id = mapId?.startsWith('training-') ? mapId.slice(9) : undefined;
  return isGalacticLesson(id) ? id : undefined;
}

export const tutorialRef = { medalId: 'tutorial', grade: 3 } as const;
type TrainingReward = { sovereigns: number; warrants: number; xp: number };
export function tutorialShare(
  table: {
    academyAct?: TrainingReward;
    grades: { 3: TrainingReward };
    sovereignsOnly: readonly string[];
  },
  lesson: GalacticLesson,
) {
  const act = isAcademyAct(lesson);
  if (act && table.academyAct) return table.academyAct;
  const full = table.grades[tutorialRef.grade];
  const coinsOnly = table.sovereignsOnly.includes(tutorialRef.medalId);
  // Legacy catalogs paid acts the same amount as the first practice lesson.
  const i = act ? 0 : PRACTICE_LESSONS.indexOf(lesson);
  const count = PRACTICE_LESSONS.length;
  const part = (value: number) =>
    Math.floor((value * (i + 1)) / count) - Math.floor((value * i) / count);
  return {
    sovereigns: part(full.sovereigns),
    warrants: coinsOnly ? 0 : part(full.warrants),
    xp: coinsOnly ? 0 : part(full.xp),
  };
}
