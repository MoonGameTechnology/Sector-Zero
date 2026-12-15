import p1 from '../../docs/mockups/player-profile/assets/portrait-01.webp';
import p2 from '../../docs/mockups/player-profile/assets/portrait-02.webp';
import p3 from '../../docs/mockups/player-profile/assets/portrait-03.webp';
import p4 from '../../docs/mockups/player-profile/assets/portrait-04.webp';
import p5 from '../../docs/mockups/player-profile/assets/portrait-05.webp';
import p6 from '../../docs/mockups/player-profile/assets/portrait-06.webp';
import p7 from '../../docs/mockups/player-profile/assets/portrait-07.webp';
import p8 from '../../docs/mockups/player-profile/assets/portrait-08.webp';
import p9 from '../../docs/mockups/player-profile/assets/portrait-09.webp';
import p10 from '../../docs/mockups/player-profile/assets/portrait-10.webp';
import p11 from '../../docs/mockups/player-profile/assets/portrait-11.webp';
import p12 from '../../docs/mockups/player-profile/assets/portrait-12.webp';
import p13 from '../../docs/mockups/player-profile/assets/portrait-13.webp';
import p14 from '../../docs/mockups/player-profile/assets/portrait-14.webp';
import p15 from '../../docs/mockups/player-profile/assets/portrait-15.webp';
import p16 from '../../docs/mockups/player-profile/assets/portrait-16.webp';
import p17 from '../../docs/mockups/player-profile/assets/portrait-17.webp';
import p18 from '../../docs/mockups/player-profile/assets/portrait-18.webp';
import p19 from '../../docs/mockups/player-profile/assets/portrait-19.webp';
import p20 from '../../docs/mockups/player-profile/assets/portrait-20.webp';
import p21 from '../../docs/mockups/player-profile/assets/portrait-21.webp';
import p22 from '../../docs/mockups/player-profile/assets/portrait-22.webp';
import p23 from '../../docs/mockups/player-profile/assets/portrait-23.webp';
import p24 from '../../docs/mockups/player-profile/assets/portrait-24.webp';
import p25 from '../../docs/mockups/player-profile/assets/portrait-25.webp';
import p26 from '../../docs/mockups/player-profile/assets/portrait-26.webp';
import p27 from '../../docs/mockups/player-profile/assets/portrait-27.webp';
import p28 from '../../docs/mockups/player-profile/assets/portrait-28.webp';
import p29 from '../../docs/mockups/player-profile/assets/portrait-29.webp';
import p30 from '../../docs/mockups/player-profile/assets/portrait-30.webp';
import p31 from '../../docs/mockups/player-profile/assets/portrait-31.webp';
import p32 from '../../docs/mockups/player-profile/assets/portrait-32.webp';
import p33 from '../../docs/mockups/player-profile/assets/portrait-33.webp';
import p34 from '../../docs/mockups/player-profile/assets/portrait-34.webp';
import p35 from '../../docs/mockups/player-profile/assets/portrait-35.webp';
import p36 from '../../docs/mockups/player-profile/assets/portrait-36.webp';
import p37 from '../../docs/mockups/player-profile/assets/portrait-37.webp';
import p38 from '../../docs/mockups/player-profile/assets/portrait-38.webp';
import p39 from '../../docs/mockups/player-profile/assets/portrait-39.webp';
import p40 from '../../docs/mockups/player-profile/assets/portrait-40.webp';
import medals from '../../docs/mockups/player-profile/assets/medals.webp';
import contribution from '../assets/contribution-medal.svg';
import tutorial from '../assets/tutorial-medal.svg';
import seasonPortrait from '../assets/season-portrait.svg';
import seasonMedal from '../assets/season-medal.svg';
import respect from '../assets/respect-medal.svg';
// The build inlines an SVG as a percent-encoded data URL that keeps its quote marks, and
// these URLs go into HTML attributes and CSS url('…'): both quotes are encoded as well.
const quoteSafe = (url: string): string => url.replace(/"/g, '%22').replace(/'/g, '%27');
export const CONTRIBUTION_MEDAL = quoteSafe(contribution);
export const TUTORIAL_MEDAL = quoteSafe(tutorial);
/** «Слово чести» (likes, owner 2026-12-02). Temporary art like the season medal. */
export const RESPECT_MEDAL = quoteSafe(respect);
/** Season-track portraits by cosmetic id. Temporary art until the generated portrait
 *  replaces `season-portrait.svg` (owner 2026-12-01). */
export const LOOK_PORTRAITS: Readonly<Partial<Record<string, string>>> = {
  frontier_officer_portrait: quoteSafe(seasonPortrait),
};
/** The season medal; its degree is drawn over it. Temporary art, like the portrait. */
export const SEASON_MEDAL = quoteSafe(seasonMedal);
export const PORTRAITS = [
  p1,
  p2,
  p3,
  p4,
  p5,
  p6,
  p7,
  p8,
  p9,
  p10,
  p11,
  p12,
  p13,
  p14,
  p15,
  p16,
  p17,
  p18,
  p19,
  p20,
  p21,
  p22,
  p23,
  p24,
  p25,
  p26,
  p27,
  p28,
  p29,
  p30,
  p31,
  p32,
  p33,
  p34,
  p35,
  p36,
  p37,
  p38,
  p39,
  p40,
] as const;
export const MEDAL_ATLAS = medals;
