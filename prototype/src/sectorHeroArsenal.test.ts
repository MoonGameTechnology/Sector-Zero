import { arsenalSkillIds, ownedSkillCount, skillInfoHtml } from './arsenalSkills';
import { beforeAll, expect, it } from 'vitest';
import { shippedGameData } from '../../data/bundle';
import { freshSectorZeroProgress, newSectorHero } from '../../decisions/sectorZeroProgress';
import { setLocale, tData } from '../../localization/runtime';
import { sectorHeroArsenalHtml, type HeroArsenalTab } from './sectorHeroArsenal';
import { arsenalHeroDetailHtml } from './arsenalHeroes';
import { heroRewardHtml } from './heroRewards';

const data = shippedGameData();
beforeAll(() => setLocale('ru'));
const p = freshSectorZeroProgress(data);
const html = (tab: HeroArsenalTab) =>
  sectorHeroArsenalHtml(
    p,
    data,
    { heroId: 'commander', tab, fx: null },
    () => '<div data-test-ship></div>',
  );
it('корабль открыт в карточке своего героя, рядом способности', () => {
  expect(html('ship')).toContain('data-test-ship');
  expect(html('ship')).toContain('data-prep="hero-tab" data-id="battle"');
  expect(html('battle')).not.toContain('data-test-ship');
});
it('показывает врождённый эффект без расхода слота и сроки активных навыков', () => {
  const commander = html('battle');
  expect(commander).toContain('Врождённая · Маяк сбора');
  expect(commander).not.toContain('data-id="rally_beacon"');
  expect(commander).toContain('Перезарядка · 18');
  expect(commander).not.toContain('Коридор');
  const scientist = sectorHeroArsenalHtml(
    { ...p, heroes: { scientist: newSectorHero('scientist', data) } },
    data,
    { heroId: 'scientist', tab: 'battle', fx: null },
    () => '',
  );
  expect(scientist).toContain('Врождённая · Полевая лаборатория');
  expect(scientist).toContain('data-id="ballistic_model"');
  expect(scientist).not.toContain('data-id="field_lab"');
});
it('закрытый герой и босс не получают доступ к оснащению', () => {
  const boss = Object.keys(data.heroes).find((id) => data.heroes[id]!.boss)!;
  expect(html('ship')).not.toContain(`data-prep="hero" data-id="${boss}"`);
  const closed = sectorHeroArsenalHtml(
    p,
    data,
    { heroId: 'vanguard', tab: 'ship', fx: null },
    () => 'SHIP-SHOULD-NOT-RENDER',
  );
  expect(closed).not.toContain('SHIP-SHOULD-NOT-RENDER');
});
it('каталог хаба основной игры говорит о партии и не ведёт в Sector Zero', () => {
  const result = arsenalHeroDetailHtml('commander');
  expect(result).toContain('новой партии');
  expect(result).not.toContain('data-ar-hero-match');
  expect(result).not.toContain('data-ar-hero-sector');
  expect(result).toContain('ar-skill-tiles ar-hero-skills');
  expect(result).not.toContain('undefined');
});
it('показывает только постоянную врождённую способность архетипа', () => {
  for (const [hero, expected] of Object.entries({
    commander: 'rally_beacon', vanguard: 'vanguard_impulse', scientist: 'field_lab',
    ravager: 'annihilate', warden: 'bulwark',
  })) {
    const html = arsenalHeroDetailHtml(hero);
    expect(html.match(/class="ar-hero-skill ar-fixed-skill"/g) ?? []).toHaveLength(1);
    expect(html).toContain(`<b>${tData((data.heroPassives[expected] ?? data.heroAbilities[expected])!.name)}</b>`);
    const total = ({ commander: 4, ravager: 3, vanguard: 2, warden: 1, scientist: 2 } as Record<string, number>)[hero]!;
    expect(html.match(/data-ar-skill-slot=/g) ?? []).toHaveLength(total - 1);
  }
});
it('звёзды показывают точный переход', () => {
  const star = heroRewardHtml(
    { kind: 'star', hero: 'commander', id: 'commander', from: 1, to: 3 },
    2,
    data,
  );
  expect(star).toContain('1 → 3');
  expect(star.match(/class="mr-new"/g)).toHaveLength(2);
  expect(star.match(/class="mr-existing"/g)).toHaveLength(1);
});

it('opens one configurable skill at two stars and prices the next one in named tokens', () => {
  const detail = arsenalHeroDetailHtml('commander', {
    heroProgress: { commander: { stars: 2, tokens: 19 } },
  });
  expect(detail.match(/data-ar-skill-slot=/g)).toHaveLength(1);
  expect(detail).toContain('★ 2 / 4');
  expect(detail).toMatch(/data-ar-star="commander"[^>]+disabled/);
  const funded = arsenalHeroDetailHtml('commander', {
    heroProgress: { commander: { stars: 2, tokens: 20 } },
  });
  expect(funded).toMatch(/data-ar-star="commander" data-from="2">/);
});

it('показывает заработанный уровень перехвата в свободном слоте Авангарда', () => {
  const view = (pursuitRank?: number) => arsenalHeroDetailHtml('vanguard', {
    presetSlot: 0, heroProgress: { vanguard: { stars: 2, pursuitRank } },
  });
  expect(view()).not.toContain('data-ar-skill-pick="pursuit"');
  expect(view(4)).toContain('data-ar-skill-pick="pursuit"');
  expect(view(4)).toContain('Курс перехвата · 4');
});

it('shares card ranks among heroes and keeps their signature outside configurable slots', () => {
  const ranks = { warp_jump: 3, annihilate: 4 };
  for (const id of ['commander', 'ravager']) {
    const detail = arsenalHeroDetailHtml(id, {
      presetSlot: 0, heroProgress: { [id]: { stars: 2, skillRanks: ranks } },
    });
    expect(detail).toMatch(/data-ar-skill-pick="warp_jump"[^>]*>.*? · III</);
    expect(skillInfoHtml('warp_jump', { [id]: { stars: 2, skillRanks: ranks } })).toContain('Ранг карточки III');
    expect(detail).not.toContain('data-ar-skill-pick="decoy_signal"');
    expect(detail.includes('data-ar-skill-pick="annihilate"')).toBe(id !== 'ravager');
  }
  const fresh = arsenalHeroDetailHtml('vanguard', { heroProgress: { vanguard: { stars: 1, skillRanks: {} } } });
  const progress = { vanguard: { stars: 1, skillRanks: {} } };
  expect(ownedSkillCount(progress)).toBe(0);
  expect(arsenalSkillIds).toHaveLength(12);
  expect(skillInfoHtml('rally_beacon', progress)).toContain('Шанс за финал: 0,12375');
  expect(skillInfoHtml('warp_jump', progress)).toContain('Шанс за финал: 0,061875');
  expect(fresh).not.toContain('data-ar-skill-pick="warp_jump"');
  const guest = arsenalHeroDetailHtml('vanguard', { presetSlot: 0 });
  expect(guest).not.toContain('data-ar-skill-pick="warp_jump"');
  expect(guest).not.toContain('Карточки навыков аккаунта');
});

it('shows each earned signature card in its fixed slot while leaving the base skill available', () => {
  const skills = {
    commander: 'rally_beacon', vanguard: 'vanguard_impulse', scientist: 'field_lab',
    ravager: 'annihilate', warden: 'bulwark',
  } as const;
  for (const [hero, skill] of Object.entries(skills)) {
    const view = (rank: number) => arsenalHeroDetailHtml(hero, {
      presetSlot: 0, heroProgress: { [hero]: { stars: 2, skillRanks: rank ? { [skill]: rank } : {} } },
    });
    const name = tData((data.heroPassives[skill] ?? data.heroAbilities[skill])!.name);
    for (const [rank, numeral] of ['','I','II','III','IV'].entries()) {
      const detail = view(rank);
      const fixed = detail.match(/<button type="button" class="ar-hero-skill ar-fixed-skill"[^>]+>([\s\S]*?)<\/button>/)?.[1] ?? '';
      expect(fixed).toContain('<b>' + name + (rank ? ' · ' + numeral : '') + '</b>');
      expect(detail).not.toContain(`data-ar-skill-pick="${skill}"`);
      expect(fixed).toContain('Врождённая');
      if (skill === 'vanguard_impulse') expect(skillInfoHtml(skill)).toContain('радиусе 42');
    }
  }
});

it('explains automatic upgrades and previews just the next card at the actual account rank', () => {
  const view = (pursuitRank?: number) => skillInfoHtml('pursuit', { commander: { stars: 2, skillRanks: {}, pursuitRank } });
  expect(view()).toContain('Следующая карточка → I</b><br>Скорость +10% · 6ч');
  expect(view(2)).toContain('Следующая карточка → III</b><br>Скорость +16% · 16ч');
  expect(view(2)).toContain('Каждый дубль автоматически');
  expect(view(4)).toContain('Макс. уровень');
  expect(view(4)).not.toContain('Следующая карточка');
  expect(view(4)).not.toContain('Шанс за финал');
  expect(skillInfoHtml('pursuit')).not.toContain('Следующая карточка');
  const scan = skillInfoHtml('scan', { commander: { stars: 1, skillRanks: { scan: 1 } } });
  expect(scan).toContain('Следующая карточка → II');
  expect(scan).toContain('3,5ч');
});
