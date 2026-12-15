import corporateUrl from '../art/cards/corporate-modules.webp';
import materialsUrl from '../art/cards/materials.webp';
import modulesUrl from '../art/cards/ship-modules.webp';
import skillsUrl from '../art/cards/hero-skills.webp';
import scientistsUrl from '../art/cards/scientists.webp';

/** Register each source once. In the APK the URL contains the whole image. */
export function installCollectionArt(style: CSSStyleDeclaration): void {
  const sources = { corporate: corporateUrl, material: materialsUrl, module: modulesUrl, skill: skillsUrl, scientist: scientistsUrl };
  for (const [kind, url] of Object.entries(sources)) {
    style.setProperty('--collection-' + kind, 'url("' + url + '")');
  }
}
