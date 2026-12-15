import type {
  PublicCorpBattle,
  PublicCorpBattleRecord,
} from '../../packages/protocol/src/corpBattles';
import { LOCALE, t } from '../../localization/runtime';
import { esc } from './format';

const count = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const timestamp = (n: unknown): n is number => count(n) && Number.isFinite(new Date(n).getTime());
const outcomes = { win: 'corp.battle.win', draw: 'corp.battle.draw', loss: 'corp.battle.loss' };

function isRecord(value: unknown): value is PublicCorpBattleRecord {
  if (typeof value !== 'object' || value === null) return false;
  const r = value as Partial<PublicCorpBattleRecord>;
  return (
    count(r.wins) &&
    count(r.losses) &&
    count(r.draws) &&
    Array.isArray(r.battles) &&
    r.battles.every(
      (b: PublicCorpBattle | null) =>
        b &&
        timestamp(b.at) &&
        count(b.format) &&
        b.format > 0 &&
        (typeof b.opponent === 'string' || b.opponent === null) &&
        typeof b.outcome === 'string' &&
        Object.hasOwn(outcomes, b.outcome),
    ) &&
    (r.next === null ||
      (!!r.next && timestamp(r.next.at) && typeof r.next.id === 'string' && !!r.next.id))
  );
}

export class PublicCorpBattleHistory {
  private record: PublicCorpBattleRecord | null = null;
  private loading = false;
  private failed = false;

  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  get played(): number | null {
    const r = this.record;
    return r ? r.wins + r.losses + r.draws : null;
  }

  async load(paint: () => void): Promise<void> {
    if (this.loading || this.record?.next === null) return;
    this.loading = true;
    this.failed = false;
    paint();
    try {
      const cursor = this.record?.next;
      const query = cursor
        ? '?' + new URLSearchParams({ at: String(cursor.at), id: cursor.id })
        : '';
      const response = await fetch(this.url + query, {
        headers: { authorization: `Bearer ${this.token}` },
      });
      const page: unknown = response.ok ? await response.json() : null;
      if (!isRecord(page)) throw Error('E_BATTLE_RECORD');
      // Keep totals from the first page: a battle settled mid-scroll belongs above its cursor.
      this.record = this.record
        ? {
            ...this.record,
            next: page.next,
            battles: [...this.record.battles, ...page.battles],
          }
        : page;
    } catch {
      this.failed = true;
    } finally {
      this.loading = false;
      paint();
    }
  }

  html(): string {
    const record = this.record;
    let content = '';
    if (record) {
      const played = record.wins + record.losses + record.draws;
      if (!played) content = `<p class="pf-hint">${esc(t('corp.battles.none'))}</p>`;
      else {
        const rate = (record.wins / played).toLocaleString(LOCALE, {
          style: 'percent',
          maximumFractionDigits: 1,
        });
        const metric = (key: string, value: string): string =>
          `<div><dt>${esc(t(key))}</dt><dd>${esc(value)}</dd></div>`;
        const dates = new Intl.DateTimeFormat(LOCALE, {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });
        content =
          `<dl class="pf-battle-totals">` +
          metric('corp.combat.played', played.toLocaleString(LOCALE)) +
          metric('corp.combat.wins', record.wins.toLocaleString(LOCALE)) +
          metric('corp.combat.losses', record.losses.toLocaleString(LOCALE)) +
          metric('corp.combat.draws', record.draws.toLocaleString(LOCALE)) +
          metric('profile.corporation.win-rate', rate) +
          `</dl>` +
          `<h4>${esc(t('corp.combat.tab.history'))}</h4><ol class="pf-battle-list">` +
          record.battles
            .map((b) => {
              const date = new Date(b.at);
              return (
                `<li><b>${esc(b.opponent ?? t('corp.combat.unknown-corp'))}</b>` +
                `<span class="pf-outcome ${b.outcome}">${esc(t(outcomes[b.outcome]))}</span>` +
                `<small><time datetime="${date.toISOString()}">${esc(dates.format(date))}</time> · ${b.format}×${b.format}</small></li>`
              );
            })
            .join('') +
          `</ol>`;
      }
    }
    if (this.failed)
      content += `<p class="pf-hint" role="status">${esc(t('corp.combat.unavailable'))}</p>`;
    if (this.failed || record?.next) {
      const label = this.loading ? 'report.loading' : this.failed ? 'seatpick.retry' : 'news.more';
      content += `<button type="button" class="btn-second" data-profile-battles-more aria-disabled="${this.loading}">${esc(t(label))}</button>`;
    } else if (!record)
      content += `<p class="pf-hint" role="status">${esc(t('report.loading'))}</p>`;
    return `<section class="pf-corp-battles"><h3 tabindex="-1">${esc(t('welcome.browse.tab.corporate'))}</h3>${content}</section>`;
  }
}
