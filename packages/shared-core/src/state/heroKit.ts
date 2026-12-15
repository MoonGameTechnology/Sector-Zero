import type { ModuleId, ResourceBag } from './gameState';

/** Снаряжение героя, которое вступит в силу в конце переоснащения (HPR-1.6.1). */
export interface HeroKit {
  flagship?: string;
  modules?: ModuleId[];
  moduleSnapshot?: { stars: Record<string, number>; rarity: Record<string, string> };
  equipped?: string[];
}

/** Переоснащение живого героя в столице: всё, что заказано, ждёт `doneAt`; `paid` —
 *  списанная цена, она возвращается, если флот улетел, не дождавшись. */
export interface HeroRefit {
  heroId: string;
  doneAt: number;
  paid: ResourceBag;
  kit: HeroKit;
}
