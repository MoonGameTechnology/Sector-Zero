import { describe, it, expect } from 'vitest';
import { builtTileHtml, tileLock } from './catalogTile';

describe('плитка каталога — замок повторного заказа', () => {
  it('«уже стоит» и «уже заказано» — разные состояния', () => {
    expect(tileLock('E_ALREADY_BUILT')).toBe('built');
    expect(tileLock('E_ALREADY_QUEUED')).toBe('queued');
    expect(tileLock('E_ALREADY_PAUSED')).toBe('queued');
  });

  it('ГАСЯТ ТОЛЬКО коды повтора — нехватка денег плитку не запирает', () => {
    expect(tileLock('E_INSUFFICIENT')).toBeNull(); // цену с дефицитом показывает сама плитка
    expect(tileLock('E_BOMBARDED')).toBeNull();
    expect(tileLock('E_WRONG_SECTOR')).toBeNull();
    expect(tileLock('E_INTERNAL')).toBeNull();
  });

  it('без отказа плитка открыта', () => {
    expect(tileLock(null)).toBeNull();
    expect(tileLock(undefined)).toBeNull();
  });

  it('МЕСТНАЯ ОЧЕРЕДЬ прототипа тоже запирает — ядро о ней не знает', () => {
    expect(tileLock(null, true)).toBe('queued');
    expect(tileLock('E_INSUFFICIENT', true)).toBe('queued');
  });

  it('вердикт ядра сильнее местной очереди', () => {
    expect(tileLock('E_ALREADY_BUILT', true)).toBe('built');
  });
});

describe('строка построенного здания', () => {
  const built = (over: Partial<Parameters<typeof builtTileHtml>[0]> = {}) =>
    builtTileHtml({ type: 'radar', level: 1, icon: '<i>⊚</i>', name: 'Radar Array', ...over });

  it('ИМЯ ПОДПИСАНО — одна иконка не отвечает на вопрос «что это»', () => {
    expect(built()).toContain('Radar Array');
  });

  it('ЭТО СТРОКА СПИСКА, А НЕ ПЛИТКА СЕТКИ: столбик не переносится и не растёт вширь', () => {
    expect(built()).toContain('class="asset-row built"');
    expect(built()).not.toContain('ptile');
  });

  it('иконка, имя и уровень идут одной строкой — уровень последний', () => {
    // `Radar Array` встречается и в атрибуте `data-name`, поэтому сравниваем позиции
    // ВИДИМОГО текста, а не первого вхождения подстроки.
    const html = built();
    expect(html.indexOf('bicon')).toBeLessThan(html.indexOf('<b>Radar Array</b>'));
    expect(html.indexOf('<b>Radar Array</b>')).toBeLessThan(html.indexOf('>L1<'));
  });

  it('УРОВЕНЬ ПОКАЗАН ВСЕГДА, даже у здания без апгрейдов', () => {
    expect(built()).toContain('L1');
    expect(built({ level: 3 })).toContain('L3');
    expect(built()).not.toContain('✓'); // галочка читалась как «готово», а не как уровень
  });

  it('строка ведёт в кодекс с текущим уровнем', () => {
    expect(built({ level: 2 })).toContain('data-codex="b:radar:2"');
    expect(built({ level: 2 })).toContain('data-desc="b:radar:2"');
  });

  it('построенное НЕ заказывается повторно — якоря заказа нет', () => {
    expect(built()).not.toContain('data-buildorder');
  });

  it('иконка вставляется разметкой, имя — текстом (CWE-79)', () => {
    const html = built({ icon: '<svg id="ic"></svg>', name: '<b>злое</b>' });
    expect(html).toContain('<svg id="ic">');
    expect(html).not.toContain('<b>злое</b>');
  });

  it('id здания экранируется — он уходит в атрибуты', () => {
    expect(built({ type: '"><img src=x>' })).not.toContain('<img src=x');
  });

  it('ДОХОД ПОКАЗАН — ради него в этот список и смотрят; стоит ПЕРЕД уровнем', () => {
    const html = built({ income: '<span class="rcost">+20</span>' });
    expect(html).toContain('class="prod"');
    expect(html).toContain('+20');
    expect(html.indexOf('class="prod"')).toBeLessThan(html.indexOf('>L1<'));
  });

  it('недоходное здание не печатает пустую колонку', () => {
    expect(built()).not.toContain('class="prod"');
    expect(built({ income: '' })).not.toContain('class="prod"');
  });
});
