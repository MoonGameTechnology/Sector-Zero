import { t } from '../../localization/runtime';
import sovereignDisc from '../assets/sovereign-sun-disc.svg';
import warrantSeal from '../assets/warrant-seal.svg';
import { esc } from './format';

export const currencyArt = { sovereigns: sovereignDisc, warrants: warrantSeal } as const;

export function currencyName(currency: keyof typeof currencyArt): string {
  return t(currency === 'warrants' ? 'meta.reward.warrants' : 'shop.tab.sovereigns');
}

export function currencyIcon(currency: keyof typeof currencyArt): string {
  return `<img class="currency-icon" src="${esc(currencyArt[currency])}" alt="${esc(currencyName(currency))}" width="18" height="18">`;
}

/** Render the two currency markers in localized economy copy, escaping the rest as text. */
export function currencyHtml(text: string): string {
  return esc(text).replace(/[◆⌖]/g, marker => currencyIcon(marker === '◆' ? 'sovereigns' : 'warrants'));
}

/** Plain-text equivalents for native tooltips and notices that cannot contain images. */
export function currencyText(text: string): string {
  return text.replace(/[◆⌖]/g, marker => currencyName(marker === '◆' ? 'sovereigns' : 'warrants'));
}

/** Update live labels without parsing localized text as markup. */
export function setCurrencyLabel(target: Element, text: string): void {
  target.replaceChildren(...text.split(/([◆⌖])/).map(part => {
    if (part !== '◆' && part !== '⌖') return part;
    const currency = part === '◆' ? 'sovereigns' : 'warrants';
    const img = target.ownerDocument.createElement('img');
    img.className = 'currency-icon';
    img.src = currencyArt[currency];
    img.alt = currencyName(currency);
    img.width = img.height = 18;
    return img;
  }));
}
