import {
  GALACTIC_LESSONS,
  readQualifications,
  type GalacticLesson,
} from '../../decisions/galacticLessons';
import { academyComplete } from '../../packages/protocol/src/training';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { readLocal, writeLocal } from './localStore';

const key = (nick: string) => 'vd.qualifications.' + (nick.trim() || 'guest');
export const qualifications = (nick: string) => readQualifications(readLocal(key(nick)));
export function recordLesson(nick: string, lesson: GalacticLesson): boolean {
  const done = qualifications(nick);
  if (!done.includes(lesson)) done.push(lesson);
  writeLocal(key(nick), JSON.stringify(done));
  return academyComplete(id => done.includes(id));
}

type Auth = { base: string; token: string };
const ticketKey = (nick: string) => 'vd.lessonTickets.' + (nick.trim() || 'guest');
function tickets(nick: string): Record<string, string> {
  try {
    const raw: unknown = JSON.parse(readLocal(ticketKey(nick)) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(
      Object.entries(raw).filter(
        ([id, v]) => (GALACTIC_LESSONS as readonly string[]).includes(id) && typeof v === 'string' && v.length <= 128,
      ),
    ) as Record<string, string>;
  } catch {
    return {};
  }
}
function keepTicket(nick: string, lesson: GalacticLesson, ticket: string | null): void {
  const all = tickets(nick);
  if (ticket) all[lesson] = ticket;
  else delete all[lesson];
  writeLocal(ticketKey(nick), JSON.stringify(all));
}

/** A lesson starts with the server's ticket; its reward is paid only against it (offline: none). */
export async function startLessonTicket(
  nick: string,
  lesson: GalacticLesson,
  authorize: () => Promise<Auth | null>,
): Promise<void> {
  // A qualification already recorded keeps its own ticket: replaying it does not restart its clock.
  if (qualifications(nick).includes(lesson) && tickets(nick)[lesson]) return;
  const auth = await authorize();
  if (!auth) return;
  const response = await fetch(auth.base + '/profiles/rewards/tutorial/' + lesson + '/start', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + auth.token },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return;
  const { ticket } = (await response.json()) as { ticket?: unknown };
  if (typeof ticket === 'string') keepTicket(nick, lesson, ticket);
}

/** Restore other-device clears, then submit missing local qualifications that hold a lesson ticket. */
export async function syncLessonQualifications(
  nick: string,
  progress: Record<string, number>,
  auth: Auth,
  current: () => boolean,
): Promise<boolean> {
  for (const id of GALACTIC_LESSONS) {
    if (progress['lesson-' + id] && !qualifications(nick).includes(id)) recordLesson(nick, id);
  }
  let changed = false;
  for (const id of qualifications(nick)) {
    if (!current()) break;
    const ticket = tickets(nick)[id];
    if (progress['lesson-' + id]) {
      if (ticket) keepTicket(nick, id, null);
      continue;
    }
    if (!ticket) continue;
    const response = await fetch(auth.base + '/profiles/rewards/tutorial/' + id, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + auth.token, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket }),
      signal: AbortSignal.timeout(10000),
    });
    // Too soon waits for the next sync; a refused ticket is dropped, and replaying the lesson online pays.
    if (response.status === 409) continue;
    if (response.status === 403) {
      keepTicket(nick, id, null);
      continue;
    }
    if (!response.ok) break;
    keepTicket(nick, id, null);
    changed = true;
  }
  return changed;
}

export const lessonTitle = (id: GalacticLesson) => 'gw.lesson.' + id;

export function lessonBadgesHtml(nick: string): string {
  const badges = qualifications(nick).map(
    (id) => '<span class="pf-medal">✓ ' + esc(t(lessonTitle(id))) + '</span>',
  );
  return badges.length ? '<div class="pf-medals">' + badges.join('') + '</div>' : '';
}
