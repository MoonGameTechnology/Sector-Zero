import { describe, it, expect } from 'vitest';
import { heroPortraitHtml, portraitMarkup } from './heroPortraits';

describe('портреты героев', () => {
  it('герой из атласа — вырез клетки атласа, Учёный — отдельный портрет', () => {
    expect(heroPortraitHtml('commander')).toContain('portraits');
    const scientist = heroPortraitHtml('scientist');
    expect(scientist).toContain('scientist');
    expect(scientist).not.toContain('portraits');
    // Отдельный портрет — квадрат целиком, а не четверть атласа.
    expect(scientist).toContain('width:100%');
    expect(heroPortraitHtml('nobody')).toBe('');
  });

  it('только у Командира подставляет крупный план лица из профиля', () => {
    const portrait = heroPortraitHtml('commander', '/officer.webp');
    expect(portrait).toContain('src="/officer.webp"');
    expect(portrait).toContain('width:160%');
    expect(heroPortraitHtml('ravager', '/officer.webp')).toBe(heroPortraitHtml('ravager'));
    expect(heroPortraitHtml('nobody', '/officer.webp')).toBe('');
  });

  it('адрес с кавычками не рвёт атрибут: встроенный SVG приходит целым', () => {
    // Однофайловая сборка встраивает SVG как `data:`-URL с сырыми кавычками атрибутов.
    const url = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg">&amp;</svg>';
    const html = portraitMarkup(url);
    const src = /<img src="([^"]*)"/.exec(html)?.[1];
    expect(src?.replace(/&quot;/g, '"').replace(/&amp;/g, '&')).toBe(url);
  });
});
