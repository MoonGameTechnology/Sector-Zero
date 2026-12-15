import { httpBase } from '../../decisions/matchQuery';
import { detach } from './detach';
import { t } from '../../localization/runtime';
import type { SessionMsg } from './conversations';

export interface ReportSession {
  base: string;
  token: string;
  match: string;
}
export function reportConnection(
  server: { base: string; nick: string } | null,
  account: (base: string) => { login: string; token: string } | null,
  match: string,
): ReportSession | null {
  if (!server) return null;
  const auth = account(server.base);
  if (!auth || auth.login.toLowerCase() !== server.nick.toLowerCase()) return null;
  return { base: httpBase(server.base), token: auth.token, match };
}
type Target = { seat: string; nick: string };
function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  value = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}
function field(form: HTMLElement, title: string, control: HTMLElement): void {
  const label = element('label', t(title));
  label.append(control);
  form.append(label);
}
function option(select: HTMLSelectElement, value: string, label: string): void {
  const o = element('option', label);
  o.value = value;
  select.append(o);
}
const reasonKeys = ['abuse', 'callsign', 'cheating', 'other'] as const;
function failure(status: number, code?: string): string {
  if (code === 'E_REPORT_EVIDENCE') return t('report.evidence-gone');
  if (status === 429) return t('report.limit');
  if (status === 401 || status === 403) return t('report.denied');
  return t('report.error');
}
export function openReports(
  session: () => ReportSession | null,
  target?: Target,
  messages: SessionMsg[] = [],
): void {
  const auth = session();
  if (!auth) return;
  const dialog = element('dialog');
  dialog.className = 'report-dialog';
  const head = element('header');
  head.append(
    element('h2', target ? t('report.against', { nick: target.nick }) : t('report.mine')),
  );
  const close = element('button', '×');
  close.className = 'btn-x btn-cut';
  close.setAttribute('aria-label', t('card.close'));
  close.onclick = () => dialog.close();
  head.append(close);
  const area = element('div');
  const status = element('p');
  status.setAttribute('role', 'status');
  dialog.append(head, area, status);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  const get = async (path: string, body?: object) => {
    const current = session();
    if (
      !current ||
      current.base !== auth.base ||
      current.token !== auth.token ||
      current.match !== auth.match
    )
      throw Error(t('report.denied'));
    const res = await fetch(auth.base + path, {
      method: body ? 'POST' : 'GET',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      headers: {
        authorization: 'Bearer ' + auth.token,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json();
    if (!res.ok) throw Error(failure(res.status, data?.error));
    return data;
  };
  if (!target) {
    let offset = 0,
      busy = false;
    const list = async () => {
      if (busy) return;
      busy = true;
      status.textContent = t('report.loading');
      try {
        const { reports, measures, reportsUnavailable, measuresUnavailable } = await get(
          '/me/reports?offset=' + offset,
        );
        area.replaceChildren();
        for (const m of measures ?? []) {
          const row = element(
            'p',
            t('report.measure.' + m.measure) +
              ' · ' +
              t('report.reason.' + m.reason) +
              ' · ' +
              new Date(m.at).toLocaleString() +
              ' · #' +
              m.id,
          );
          if (m.measure.startsWith('mute'))
            row.append(
              element(
                'small',
                t('report.until', {
                  time: new Date(
                    m.at + (m.measure === 'mute1h' ? 3_600_000 : 86_400_000),
                  ).toLocaleString(),
                }),
              ),
            );
          area.append(row);
        }
        if (measures?.length) area.append(element('p', t('report.appeal')));
        for (const row of reports)
          area.append(
            element(
              'p',
              row.nick +
                ' · ' +
                t('report.reason.' + row.reason) +
                ' · ' +
                t('report.state.' + row.state) +
                ' · ' +
                new Date(row.created).toLocaleDateString() +
                ' · #' +
                row.id,
            ),
          );
        if (offset > 0 || reports.length === 25) {
          const pages = element('div');
          pages.className = 'report-pages';
          for (const [delta, key] of [
            [-25, 'report.prev'],
            [25, 'report.next'],
          ] as const) {
            const nav = element('button', t(key));
            nav.className = 'btn-second btn-cut';
            nav.disabled = delta < 0 ? offset === 0 : reports.length < 25;
            nav.onclick = () => {
              if (!busy) {
                offset += delta;
                detach('load own reports', list());
              }
            };
            pages.append(nav);
          }
          area.append(pages);
        }
        if (reportsUnavailable) status.textContent = t('report.list-unavailable');
        else if (measuresUnavailable) status.textContent = t('report.measures-unavailable');
        else status.textContent = reports.length || measures?.length ? '' : t('report.empty');
      } catch (e) {
        status.textContent =
          e instanceof TypeError
            ? t('report.error')
            : e instanceof Error
              ? e.message
              : t('report.error');
      } finally {
        busy = false;
      }
    };
    detach('load own reports', list());
    return;
  }
  const form = element('form'),
    reason = element('select'),
    msg = element('select'),
    detail = element('textarea');
  for (const key of reasonKeys) option(reason, key, t('report.reason.' + key));
  field(form, 'report.reason', reason);
  option(msg, '', t('report.no-message'));
  const seen = new Set<string>();
  for (const m of [...messages].sort((a, b) => (b.realAt ?? 0) - (a.realAt ?? 0))) {
    if (m.from !== target.seat || !m.chatId || seen.has(m.chatId)) continue;
    seen.add(m.chatId);
    option(msg, m.chatId, m.text);
    if (seen.size === 30) break;
  }
  if (seen.size) field(form, 'report.message', msg);
  detail.maxLength = 600;
  detail.rows = 4;
  field(form, 'report.detail', detail);
  const send = element('button', t('report.send'));
  send.type = 'submit';
  send.className = 'btn-main btn-cut';
  form.append(send);
  area.append(form);
  let stamp = '',
    request = '',
    busy = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!detail.value.trim() && !msg.value) {
      status.textContent = t('report.need-context');
      detail.focus();
      return;
    }
    const input = {
      seat: target.seat,
      nick: target.nick,
      reason: reason.value,
      detail: detail.value.trim(),
      messageId: msg.value || undefined,
    };
    const next = JSON.stringify(input);
    if (next !== stamp) {
      request = crypto.randomUUID();
      stamp = next;
    }
    busy = true;
    send.disabled = true;
    status.textContent = t('report.loading');
    try {
      const result = await get('/matches/' + encodeURIComponent(auth.match) + '/reports', {
        ...input,
        request,
      });
      form.remove();
      status.textContent = t('report.received', { id: result.id });
    } catch (e) {
      status.textContent =
        e instanceof TypeError
          ? t('report.error')
          : e instanceof Error
            ? e.message
            : t('report.error');
    } finally {
      busy = false;
      send.disabled = false;
    }
  };
}
