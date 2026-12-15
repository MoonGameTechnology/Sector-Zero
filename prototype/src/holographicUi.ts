/** Presentation adapter for the existing HUD. Commands and windows keep their hosts. */
import { initGameSelect } from './gameSelect';
import { t } from '../../localization/runtime';
import { esc } from './format';
import { holoIcon, skinIcon, type HoloIcon } from './holographicIcons';
import { motionOn, glowOn, uiScalePct } from './graphicsPrefs';
import { supportsHolography, selectionGap, selectionWindowPosition, selectionThread, windowInsets, type HoloPoint, type WindowInsets } from './holographicLayout';
import { initFloatingWindows } from './floatingWindows';
import { narrowLayouts, pcScale } from '../../decisions/pcScale';
import { fitColumns, fitLayout, type FitLayout } from '../../decisions/selectionWindowFit';
import { windowRevealPan } from '../../decisions/sheetReveal';

/** Где CSS зумит интерфейс (PC-блок `prototype/styles/08-pc.css`): ПК с мышью от 900 px.
 *  Масштаб считается только там — иначе `--vph` поделили бы на зум, которого у слоёв нет. */
const PC_ZOOM_QUERY = '(min-width:900px) and (hover:hover) and (pointer:fine)';

interface HolographicHost {
  commands: HTMLElement;
  top: HTMLElement;
  side: HTMLElement;
  exit(): void;
  details(): void;
  dismiss(): void;
  selectionKey(): string;
  selectionAnchor(): HoloPoint | null;
  /** Ширина, которую у правого края держит другая панель (список «◇ Авиация»): окно выбора
   *  открывается левее неё, и оба окна живут вместе. */
  rightInset?(): number;
  /** Сдвинуть карту на (dx, dy) экранных px: окно открылось поверх своего объекта. */
  reveal?(dx: number, dy: number): void;
  /** Радиус в экранных px того, что рисуется вокруг выбранного (кольцо орбиты с флотами). */
  selectionReach?(): number;
}

/** `aside` встаёт между приказами и «Подробнее»: окно флота консолью кладёт туда ⇅-меню
 *  десанта, и сетка окна ставит его поверх колонки «Десант». `tools` — кнопки шапки перед
 *  ✕ (📌 закрепа флота, `quickDock.ts`). */
export function commandWindowHtml(
  commands: string,
  title: string,
  sub: string,
  details = true,
  aside = '',
  tools = '',
): string {
  return (
    `<div class="holo-command-head"><div><b>${esc(title)}</b><span>${esc(sub)}</span></div>` +
    tools +
    `<button type="button" data-holo-action="close" class="holo-command-close btn-x" aria-label="${esc(t('card.close'))}">✕</button></div>` +
    `<div class="holo-command-body">${commands}</div>` +
    aside +
    (details
      ? `<button type="button" data-holo-action="details" class="holo-command-details btn-quiet">${esc(t('hud.command-details'))}</button>`
      : '')
  );
}

export function initHolographicUi(host: HolographicHost) {
  // Выпадающие списки — игровые, а не окно системы (заказ владельца 2026-11-19).
  initGameSelect();
  const navigation = document.querySelector<HTMLElement>('.holo-nav');
  const back = document.getElementById('holo-back');
  if (back) back.innerHTML = holoIcon('caret-left');
  // Replace only the decorative leading text, preserving labels, badges and listeners.
  const railIcons: Record<string, HoloIcon> = {
    'rail-diplo': 'handshake', 'rail-msgs': 'envelope-simple', 'rail-coal': 'shield',
    'rail-spy': 'detective', 'rail-pings': 'broadcast',
    'rail-tech': 'atom', 'rail-constructor': 'hammer', 'rail-steward': 'moon',
    'rail-market': 'arrows-left-right', 'rail-trader': 'arrows-left-right', 'rail-chat': 'chat-circle-text',
    'rail-log': 'list-bullets', 'rail-help': 'question', 'rail-settings': 'sliders-horizontal',
    'rail-exit': 'sign-out',
  };
  for (const [id, icon] of Object.entries(railIcons)) {
    const button = document.getElementById(id);
    const leading = button?.firstChild;
    if (!button || !leading || leading.nodeType !== 3) continue;
    const markup = skinIcon(icon, esc(leading.textContent ?? ''));
    leading.remove();
    button.insertAdjacentHTML('afterbegin', markup);
  }
  const selection = document.createElement('div');
  selection.id = 'holo-selection-window';
  selection.style.display = 'none';
  const sideHome = document.createComment('selection information home');
  const commandHome = document.createComment('selection commands home');
  host.side.parentNode!.insertBefore(sideHome, host.side);
  host.commands.parentNode!.insertBefore(commandHome, host.commands);
  document.body.appendChild(selection);
  const thread = document.createElement('div');
  thread.id = 'holo-selection-thread';
  thread.setAttribute('aria-hidden', 'true');
  thread.innerHTML = '<svg width="100%" height="100%"><path class="holo-thread-glow"/><path class="holo-thread-line"/></svg>';
  document.body.appendChild(thread);
  const threadPaths = thread.querySelectorAll<SVGPathElement>('path');
  let threadPath = '';
  const windows = initFloatingWindows();
  const pcZoom = typeof window !== 'undefined' ? window.matchMedia?.(PC_ZOOM_QUERY) : undefined;
  let enabled = false;
  let inGame = false;
  let signature = '';
  let width = 1280;
  let height = 720;
  let scale = 1;
  let selected = '';
  let revealPending = false;
  /** Раскладка окна выбора в прошлом кадре: сменилась — окно возвращают в экран. */
  let selectionLayout = '';
  let productionLayout = '';
  /** Для чего подобрана ширина окна (UIX-14.2): узел сведений и раскладка с размером экрана.
   *  Сведения перерисовываются новым узлом `.pscroll`, поэтому сравнения узлов хватает, чтобы
   *  мерить только новое содержимое, а не каждый кадр. */
  const unfitted = { content: null as Element | null, key: '', columns: 0 };
  let fitted = unfitted;
  // Подбор под запасным шрифтом врал бы на ширину строк: шрифт пришёл — подобрать заново.
  document.fonts?.ready
    .then(() => {
      fitted = unfitted;
    })
    .catch(() => {
      /* шрифты не пришли — подбор остаётся по запасному */
    });
  /** Ширина окна по содержимому (`selectionWindowFit.ts`): ступень — атрибут `data-fit`, ширину
   *  ступени задаёт `holographic.css`. Окно ставят на ступень и смотрят, не прячет ли оно часть
   *  сведений: колонки газеты, ушедшие вправо, или низ под рамкой. 0 — у окна своя ширина. */
  const fitWidth = (layout: FitLayout | null): number => {
    const content = host.side.querySelector<HTMLElement>('.pscroll');
    if (!layout || !content) {
      delete selection.dataset.fit;
      return 0;
    }
    const key = `${layout}|${width}|${height}|${scale}`;
    if (content !== fitted.content || key !== fitted.key) {
      const hides = (el: HTMLElement): boolean =>
        el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
      const columns = fitColumns(layout, (n) => {
        selection.dataset.fit = String(n);
        return hides(content) || hides(host.side);
      });
      fitted = { content, key, columns };
    }
    selection.dataset.fit = String(fitted.columns);
    return fitted.columns;
  };
  /** Where the HUD chrome ends: the resource bar, the tab row and the objectives/wave
   *  line on the right. Windows must not open or be dragged above it. */
  let chromeBottom = 12;
  /** Поля, на которые окно не встаёт (`WindowInsets`): колонка инструментов слева, ряд
   *  закреплённых флотов справа, полоса скорости и памятка клавиш снизу. */
  let insets: WindowInsets = windowInsets();
  /** Что из нижних и боковых полос видно сейчас (`layoutWindows`). */
  let chromeBars = '';
  const measureChrome = (): void => {
    const nav = navigation?.getBoundingClientRect();
    if (nav && nav.width > 0)
      document.body.style.setProperty('--holo-nav-end', `${Math.ceil(nav.right + 8)}px`);
    let bottom = 12;
    for (const el of [host.top, navigation, document.getElementById('devline'), document.getElementById('railtoggle')]) {
      const r = el?.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) bottom = Math.max(bottom, Math.ceil(r.bottom + 10));
    }
    chromeBottom = bottom;
    const live = enabled && inGame;
    const box = (id: string): DOMRect | null => {
      const r = document.getElementById(id)?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? r : null;
    };
    // Колонка под курсором раскрывает подписи и становится шире: тогда поле слева прежнее.
    const tools = document.getElementById('railtools');
    const opened = typeof tools?.matches === 'function' && tools.matches(':hover, :focus-within');
    const rail = opened ? null : box('railtools');
    const dock = box('qdock');
    // Вводная «впервые» (`#intro`) встаёт у низа поля над полосой скорости: окно над ней,
    // а не под ней — иначе она закрывала низ окна (дерево технологий, производство).
    const introRoot = document.getElementById('intro');
    const intro = introRoot?.classList.contains('show')
      ? introRoot.querySelector?.('.inbox')?.getBoundingClientRect()
      : undefined;
    const low = [box('speedbar'), box('key-memo'), intro && intro.height > 0 ? intro : null]
      .flatMap((r) => (r ? [r.top] : []));
    insets = live
      ? {
          top: chromeBottom,
          left: rail ? Math.ceil(rail.right + 10) : insets.left,
          right: dock ? Math.ceil(width - dock.left + 10) : 12,
          bottom: low.length ? Math.ceil(height - Math.min(...low) + 10) : 12,
        }
      : windowInsets();
    windows.setInsets(insets);
  };
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(measureChrome).observe(host.top);
    if (navigation) new ResizeObserver(measureChrome).observe(navigation);
  }
  document.getElementById('holo-back')?.addEventListener('click', host.exit);
  // Keep the real command delegate on its original, stable host.
  host.commands.addEventListener('click', (e) => {
    const action = (e.target as Element).closest<HTMLElement>('[data-holo-action]')?.dataset.holoAction;
    if (!action) return;
    e.stopImmediatePropagation();
    if (action === 'details') host.details();
    if (action === 'close') host.dismiss();
  });

  return {
    active: (): boolean => enabled,
    sync(w: number, h: number, coarse: boolean, inMatch: boolean): void {
      const supported = supportsHolography(w, h, coarse);
      // The redesigned console is the only desktop/tablet UI. Ignore the retired
      // void.holography preference; phones keep their dedicated responsive layout.
      const next = supported;
      const zoom = next && pcZoom?.matches ? pcScale(w, h, uiScalePct()) : 1;
      const sig = `${w}|${h}|${supported}|${next}|${inMatch}|${motionOn()}|${glowOn()}|${zoom}`;
      if (sig === signature) return;
      signature = sig;
      width = w;
      height = h;
      scale = zoom;
      inGame = inMatch;
      if (!next || !inMatch) thread.style.display = 'none';
      document.body.classList.toggle('holo-available', supported);
      document.body.classList.toggle('holo-ui', next);
      document.body.classList.toggle('holo-in-match', next && inMatch);
      document.body.classList.toggle('holo-still', !motionOn());
      document.body.classList.toggle('holo-no-glow', !glowOn());
      // UIX-2.1: интерфейс ПК растёт с окном (`decisions/pcScale.ts`). Слоям зум ставит CSS
      // через `--pcz` (`holographic.css`), здесь — только его величина.
      if (zoom === 1) document.body.style.removeProperty('--holo-pcz');
      else document.body.style.setProperty('--holo-pcz', String(zoom));
      // Узкие раскладки — по раскладке под зумом, а не по окну (`narrowLayouts`, UIX-2.2).
      for (const [name, on] of Object.entries(narrowLayouts(w, h, zoom)))
        document.body.classList.toggle(name, on);
      if (next !== enabled) {
        if (next) {
          selection.appendChild(host.commands);
          selection.appendChild(host.side);
          selected = '';
        } else {
          windows.sync(false, w, h);
          sideHome.parentNode!.insertBefore(host.side, sideHome.nextSibling);
          commandHome.parentNode!.insertBefore(host.commands, commandHome.nextSibling);
          selection.style.display = 'none';
        }
      }
      enabled = next;
      measureChrome();
    },
    layoutWindows(): void {
      // Памятка клавиш, вводная и ряд флотов появляются и пропадают сами: поля окон меряются
      // заново, когда сменилось, что из них видно (без замера каждый кадр).
      const bars = [
        document.getElementById('key-memo')?.hidden,
        document.getElementById('intro')?.classList.contains('show'),
        document.getElementById('qdock')?.childElementCount,
      ].join();
      if (bars !== chromeBars) {
        chromeBars = bars;
        measureChrome();
      }
      if (enabled) {
        const info = host.side.style.display !== 'none';
        const commands = host.commands.classList.contains('show');
        // Окно флота консолью (макет владельца 2026-09-27): обе половины нарисованы под
        // неё — лист с «Составом» и «Десантом», ряд с «Приказами». Раскладывает их сетка
        // окна, поэтому окно — grid, а не колонка/строка.
        const fleetConsole = info && commands && !!host.side.querySelector('.fconsole') &&
          !!host.commands.querySelector('.fc-orders');
        selection.classList.toggle('has-info', info);
        const detailsOpen = host.side.classList.contains('details-open');
        selection.classList.toggle('details-open', detailsOpen);
        selection.classList.toggle('has-commands', commands);
        selection.classList.toggle('fleet-console', fleetConsole);
        // Пустой трюм колонку «Десант» не рисует (`decisions/landColumn.ts`) — сетка
        // окна сужается на её ширину, а не держит пустое место.
        const noLand = fleetConsole && !host.side.querySelector('.fc-land');
        selection.classList.toggle('no-land', noLand);
        const shown = inGame && (info || commands);
        selection.style.display = shown ? (fleetConsole ? 'grid' : 'flex') : 'none';
        // Ширина по содержимому (UIX-14.2) меряется на видимом окне — после `display` и до
        // замера окна под место открытия ниже.
        const world = !!host.side.querySelector('.pscroll > .ptabs, .pscroll > .pscan, .pscroll > .world-dossier-cols');
        const fit = shown
          ? fitWidth(fitLayout({ info, commands, fleetConsole, details: detailsOpen, world }))
          : 0;
        // Любая смена раскладки окна (лист, ряд приказов, консоль, колонка «Десант», ступень
        // ширины) меняет его ширину, и окно у правого края ушло бы за экран. Пример — плейтест
        // 2026-10-09, PT-08: «Курс» прячет лист, узкую карточку утащили к краю, отмена
        // прицела вернула консоль шириной 1229 px, крестик оказался за экраном.
        const layout = [info, detailsOpen, commands, fleetConsole, noLand, fit].join();
        if (layout !== selectionLayout) {
          selectionLayout = layout;
          windows.refit('holo-selection-window');
        }
        // The command header replaces the former dossier header; keep its live
        // orbit, damage and supply notes while removing the duplicate title.
        if (info && commands) {
          const caption = host.commands.querySelector<HTMLElement>('.holo-command-head span');
          const details = host.side.querySelector<HTMLElement>('.ptitle span')?.textContent;
          if (caption && details && caption.textContent !== details) caption.textContent = details;
        }
        const key = host.selectionKey() + (host.side.classList.contains('details-open') ? ':details' : '');
        if (inGame && (info || commands) && key !== selected) {
          const anchor = host.selectionAnchor();
          if (anchor) {
            const box = selection.getBoundingClientRect();
            measureChrome();
            windows.openAt('holo-selection-window', selectionWindowPosition(anchor,
              { width: box.width, height: box.height },
              { width: width - (host.rightInset?.() ?? 0), height }, insets, host.selectionReach?.() ?? 0));
            revealPending = true;
          }
          selected = key;
        }
        if (!key) selected = '';
      }
      // «Производство» выдвигает каталог открытой линии и становится шире: окно у правого
      // края ушло бы за экран, поэтому смена раскладки возвращает его в экран.
      const production = document.querySelector('#constructor.show .cnbox.pw-cat-open') ? 'catalog' : 'lanes';
      if (production !== productionLayout) {
        productionLayout = production;
        windows.refit('constructor');
      }
      // Window coordinates only respond to the user's drag/keys and viewport resize.
      windows.sync(enabled, width, height, scale);
      const box = enabled && inGame ? windows.bounds('holo-selection-window') : null;
      let anchor = box ? host.selectionAnchor() : null;
      // Окно открылось поверх своего объекта: карта один раз подвигается, окно стоит.
      if (revealPending && box && anchor) {
        const room = { width: width - (host.rightInset?.() ?? 0), height };
        const pan = windowRevealPan(anchor, box, room, chromeBottom, selectionGap(host.selectionReach?.() ?? 0));
        if (pan && host.reveal) {
          host.reveal(pan.dx, pan.dy);
          anchor = host.selectionAnchor();
        }
      }
      revealPending = false;
      const line = box && anchor && anchor.x >= 0 && anchor.y >= 0 && anchor.x <= width && anchor.y <= height
        ? selectionThread(anchor, box) : null;
      thread.style.display = line ? 'block' : 'none';
      if (line) {
        const round = (n: number): number => Math.round(n * 2) / 2;
        const path = `M${round(line.from.x)} ${round(line.from.y)} L${round(line.to.x)} ${round(line.to.y)}`;
        if (path !== threadPath) {
          threadPaths.forEach((item) => item.setAttribute('d', path));
          threadPath = path;
        }
      }
    },
  };
}
