import { MATCH_NAME_MAX, validMatchName } from '../../packages/protocol/src/inputPolicy';
import type { MatchCreationSettings } from '../../decisions/matchCreation';
import { newMatchSummary, type Phrase } from '../../decisions/newMatchSettings';
import { t, tData } from '../../localization/runtime';
import { esc } from './format';
import { MAP_IDS, fixedSideMode, mapPreset, victoryFor, type MapId } from './mapCatalog';
import { mapPreviewSvg } from './mapPreview';

/** Окно «Настройки матча»: кнопка «Создать» на странице «Матчи» открывает его, а партию
 *  создаёт только подтверждение здесь. Право создавать проверяет сервер на самом запросе. */
let chosen: MapId = MAP_IDS[0];

const phrase = (p: Phrase): string => t(p.key, p.params);

/** Сводка правил: те же режим и условия победы, с которыми хост поднимет партию. */
export function matchSettingsHtml(mapId: MapId): string {
  // Режим — как его запишет `newGame`: команды карты, иначе режим из файла карты.
  const preset = mapPreset(mapId);
  const modeId = fixedSideMode(mapId) ?? preset.map?.mode;
  const summary = newMatchSummary({
    seats: preset.starts.length,
    ...(modeId ? { modeId } : {}),
    victory: victoryFor({ mapId, ...(modeId ? { modeId } : {}) }),
  });
  const mode = 'dataName' in summary.mode ? tData(summary.mode.dataName) : phrase(summary.mode);
  const item = (label: string, value: string): string =>
    `<div><dt>${esc(t(label))}</dt><dd>${esc(value)}</dd></div>`;
  return (
    mapPreviewSvg(preset.nodes, preset.starts) +
    `<p class="mcd-info">${esc(t(`setup.map.${mapId}-info`))}</p>` +
    `<dl>` +
    item('browser.description.players', phrase(summary.players)) +
    item('browser.description.mode', `${t('browser.mode.pvp')} · ${mode}`) +
    item('browser.description.goal', summary.goals.map(phrase).join(' · ')) +
    `</dl>`
  );
}

/** Выбор в окне: карта и, если сервер их предлагает, скорость и действия за золото. */
export interface MatchCreateChoice {
  mapId: MapId;
  name?: string;
  roomPassword?: string;
  allowPress?: true;
  preparationMinutes?: number;
  timeScale?: number;
  goldActions?: boolean;
  randomSpawn?: boolean;
}

/** Ряд кнопок-сегментов с одним выбранным. */
function segments(group: string, label: string, items: ReadonlyArray<{ value: string; text: string }>, on: string): string {
  const buttons = items
    .map(
      (it) =>
        `<button type="button" class="mcd-chip btn-second${it.value === on ? ' on' : ''}" data-${group}="${esc(it.value)}" ` +
        `aria-pressed="${it.value === on}">${esc(it.text)}</button>`,
    )
    .join('');
  return (
    `<div class="mcd-field"><span class="mcd-label">${esc(t(label))}</span>` +
    `<div class="mcd-segs mcd-${group}" role="group" aria-label="${esc(t(label))}">${buttons}</div></div>`
  );
}

export function matchCreateDialogHtml(choice: MatchCreateChoice, options: MatchCreationSettings): string {
  const chips = MAP_IDS.map(
    (id) =>
      `<button type="button" class="mcd-chip btn-second${id === choice.mapId ? ' on' : ''}" data-map="${id}" ` +
      `aria-pressed="${id === choice.mapId}">${esc(t(`setup.map.${id}`))}</button>`,
  ).join('');
  const speed =
    options.speeds.length > 1 && choice.timeScale !== undefined
      ? segments(
          'speed',
          'browser.description.speed',
          options.speeds.map((v) => ({ value: String(v), text: `×${v}` })),
          String(choice.timeScale),
        ) + `<p class="mcd-hint">${esc(t('browser.create.speed-hint', { n: choice.timeScale }))}</p>`
      : '';
  const gold =
    options.goldActions && choice.goldActions !== undefined
      ? segments(
          'gold',
          'browser.create.cards',
          [
            { value: 'on', text: t('browser.create.gold.on') },
            { value: 'off', text: t('browser.create.gold.off') },
          ],
          choice.goldActions ? 'on' : 'off',
        )
      : '';
  return (
    `<h2 id="match-create-title">${esc(t('browser.create.title'))}</h2>` +
    `<label class="mcd-field mcd-name"><span class="mcd-label">${esc(t('browser.create.name'))}</span>` +
    `<input data-match-name maxlength="${MATCH_NAME_MAX}" value="${esc(choice.name ?? '')}" placeholder="${esc(t(`setup.map.${choice.mapId}`))}"></label>` +
    `<div class="mcd-maps" role="group" aria-label="${esc(t('browser.create.map'))}">${chips}</div>` +
    `<div class="mcd-rules">${matchSettingsHtml(choice.mapId)}</div>` +
    (options.preparation ? `<label class="mcd-field mcd-name"><span class="mcd-label">${esc(t('browser.create.preparation'))}</span>` +
      `<input type="number" inputmode="numeric" min="0" step="1" data-preparation value="${choice.preparationMinutes ?? 0}" aria-describedby="mcd-preparation-hint"></label>` +
      `<p class="mcd-hint" id="mcd-preparation-hint">${esc(t('browser.create.preparation-hint'))}</p>` : '') +
    (options.randomSpawn ? segments('spawn', 'browser.create.spawn', [
      { value: 'choose', text: t('browser.create.spawn.choose') },
      { value: 'random', text: t('browser.create.spawn.random') },
    ], choice.randomSpawn ? 'random' : 'choose') : '') +
    speed +
    (gold && !options.privateOnly ? '<div data-card-setting>' + gold + '</div>' : '') + (options.privateRooms ? `<label>${esc(t('collection.roomPassword'))}<input type="password" maxlength="128" minlength="4" autocomplete="new-password" data-room-password${options.privateOnly ? ' required' : ''}></label><p>${esc(t('collection.matchHost.info'))}</p>` : '') +
    (options.allowPress ? `<label class="mcd-press"><input type="checkbox" data-allow-press${choice.allowPress ? ' checked' : ''}>${esc(t('press.allow'))}</label>` : '') +
    `<div class="mcd-actions">` +
    `<button type="button" class="mbtn btn-quiet" data-mcd-cancel>${esc(t('browser.create.cancel'))}</button>` +
    `<button type="button" class="mbtn btn-main" data-mcd-go>${esc(t('browser.create.confirm'))}</button>` +
    `</div>`
  );
}

/** Начальный выбор: прошлая карта, скорость хоста по умолчанию, золото разрешено. */
export function initialChoice(options: MatchCreationSettings): MatchCreateChoice {
  const speed = options.defaultSpeed ?? options.speeds[options.speeds.length - 1];
  return {
    mapId: chosen,
    ...(options.speeds.length > 1 && speed !== undefined ? { timeScale: speed } : {}),
    ...(options.goldActions ? { goldActions: true } : {}),
  };
}

export function isMatchCreateDialogOpen(): boolean {
  return (document.getElementById('match-create-dialog') as HTMLDialogElement | null)?.open === true;
}

/** Открыть окно; `create` зовётся только по кнопке «Создать матч» с тем, что выбрано. */
export function openMatchCreateDialog(
  options: MatchCreationSettings,
  create: (mapId: MapId, settings: Omit<MatchCreateChoice, 'mapId'>) => void,
  initialMap?: MapId,
): void {
  if (isMatchCreateDialogOpen()) return;
  const choice = initialChoice(options);
  if (initialMap) choice.mapId = initialMap;
  const dialog = document.createElement('dialog');
  dialog.id = 'match-create-dialog';
  dialog.setAttribute('aria-labelledby', 'match-create-title');
  const render = (): void => {
    dialog.innerHTML = matchCreateDialogHtml(choice, options);
  };
  const syncPrivateCards = (): void => {
    const field = dialog.querySelector<HTMLElement>('[data-card-setting]');
    if (field) field.hidden = !!dialog.querySelector<HTMLInputElement>('[data-room-password]')?.value;
  };
  render();
  dialog.addEventListener('input', syncPrivateCards);
  dialog.addEventListener('click', (event) => {
    const target = (event.target as Element).closest<HTMLElement>('button');
    if (!target || !dialog.contains(target)) return;
    const name = dialog.querySelector<HTMLInputElement>('[data-match-name]')!;
    choice.name = name.value;
    if (options.allowPress && dialog.querySelector<HTMLInputElement>('[data-allow-press]')?.checked) choice.allowPress = true;
    else delete choice.allowPress;
    const preparation = dialog.querySelector<HTMLInputElement>('[data-preparation]');
    if (preparation && preparation.valueAsNumber > 0) choice.preparationMinutes = preparation.valueAsNumber;
    else delete choice.preparationMinutes;
    const password = dialog.querySelector<HTMLInputElement>('[data-room-password]');
    const value = password?.value ?? '';
    const d = target.dataset;
    if (d.map) chosen = choice.mapId = d.map as MapId;
    else if (d.speed) choice.timeScale = Number(d.speed);
    else if (d.spawn) choice.randomSpawn = d.spawn === 'random';
    else if (d.gold) choice.goldActions = d.gold === 'on';
    else if (target.hasAttribute('data-mcd-cancel')) return dialog.close();
    else if (target.hasAttribute('data-mcd-go')) {
      const trimmed = name.value.trim();
      name.setCustomValidity(validMatchName(trimmed) ? '' : t('browser.create.bad-name'));
      if (!name.reportValidity() || (preparation && !preparation.reportValidity()) || (password && !password.reportValidity())) return;
      if (trimmed) choice.name = trimmed;
      else delete choice.name;
      if (value) {
        choice.roomPassword = value;
        if (options.goldActions) choice.goldActions = false;
      }
      dialog.close();
      const { mapId, ...settings } = choice;
      return create(mapId, settings);
    } else return;
    const scroll = dialog.scrollTop;
    render();
    const updated = dialog.querySelector<HTMLInputElement>('[data-room-password]');
    if (updated) updated.value = value;
    syncPrivateCards();
    dialog.scrollTop = scroll;
    dialog.querySelector<HTMLElement>(`[aria-pressed="true"][data-${Object.keys(d)[0]}]`)?.focus();
  });
  // Escape закрывает только окно; глобальные клавиши приложения остаются под ним.
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove());
  document.body.appendChild(dialog);
  dialog.showModal();
}
