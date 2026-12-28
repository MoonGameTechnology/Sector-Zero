import { SWARM_SHAPES } from './swarmShapes';

/** Approved hulls, drawn from above in a 24×24 box, bow up.
 * Geometry only: SVG icons and cached Canvas paths consume the same contours.
 * Interiors are omitted at distance; the recognisable hull never becomes a triangle.
 */
export const SHIP_SHAPES = {
  drone: {
    hull: 'M12 1 14 5 14.8 9.5 22.8 12.8 22.5 14.3 14.9 13.5 16.7 16 16.2 21H13.6L12 18.5 10.4 21H7.8L7.3 16 9.1 13.5 1.5 14.3 1.2 12.8 9.2 9.5 10 5Z',
    detail:
      'M12 3.2 13.4 9 12 12 10.6 9ZM9.4 10.6 5 12.9 10.2 12.2 12 16 13.8 12.2 19 12.9 14.6 10.6' +
      'M8.9 20 8.6 16.6 10.1 14.7 11 17.1 10 19M15.1 20 15.4 16.6 13.9 14.7 13 17.1 14 19',
    engines: 'M8 21H10.2M13.8 21H16',
  },
  fighter: {
    hull: 'M12 .8 13.6 5.3 14 8.1 21.6 14.1 22.8 18.7 17.4 16.2 16.5 18.8 16.2 22H13.6L13 19.2 12 20 11 19.2 10.4 22H7.8L7.5 18.8 6.6 16.2 1.2 18.7 2.4 14.1 10 8.1 10.4 5.3Z',
    detail:
      'M12 3.5 10.7 9 12 12.5 13.3 9ZM10 9.5 8.6 14.2 3.3 16.5 4 14.6ZM14 9.5 15.4 14.2 20.7 16.5 20 14.6Z' +
      'M9 20.8 8.7 16.1 10.3 12.8 11 16.7ZM15 20.8 15.3 16.1 13.7 12.8 13 16.7ZM12 14V18.5',
    engines: 'M7.9 22H10.2M13.8 22H16.1',
  },
  scout: {
    hull: 'M12 .7 13.6 7.3 13.7 11 19.6 17.8 15.3 16.2 15.8 21.7H13.6L12 18.3 10.4 21.7H8.2L8.7 16.2 4.4 17.8 10.3 11 10.4 7.3Z',
    detail:
      'M12 4.5V10M10.3 13.6 12 10 13.7 13.6 12 16.4ZM7.1 16 9.7 13.3 9.4 15.3ZM16.9 16 14.3 13.3 14.6 15.3Z' +
      'M9.5 20.5 10 15.5 11 17.4M14.5 20.5 14 15.5 13 17.4',
    engines: 'M8.3 21.7H10.3M13.7 21.7H15.7',
  },
  strikeCraft: {
    hull: 'M5.2 1.7 8.1 3.4 10.3 8.2 12 6.7 13.7 8.2 15.9 3.4 18.8 1.7 20.7 7.9 20 13.1 21.4 15.2 20.4 21.2H16.5L15.6 18 12 19.5 8.4 18 7.5 21.2H3.6L2.6 15.2 4 13.1 3.3 7.9Z',
    detail:
      'M5.9 3.8 7.2 5 9.1 10.2 5 12 4.6 8ZM18.1 3.8 16.8 5 14.9 10.2 19 12 19.4 8ZM12 8.1 15.2 12.7 14 16.4H10L8.8 12.7Z' +
      'M11 12H13V14H11ZM4.8 19.9 4.1 15.6 6.6 13.2 7.6 16.3 6.6 20M19.2 19.9 19.9 15.6 17.4 13.2 16.4 16.3 17.4 20',
    engines: 'M4.1 21.2H7.1M16.9 21.2H19.9',
  },
  heavyStriker: {
    hull: 'M6 1.1 9 2.3 10.3 7.6H13.7L15 2.3 18 1.1 19.2 6.5 22.2 8.1 23 14 21.2 16.5 21 21H17.2L16.6 18.5 14.7 20.2 14 22H10L9.3 20.2 7.4 18.5 6.8 21H3L2.8 16.5 1 14 1.8 8.1 4.8 6.5Z',
    detail:
      'M6.7 3 8.2 4 9 10 6 12.4 5.5 8ZM17.3 3 15.8 4 15 10 18 12.4 18.5 8ZM4 8.8 4.9 14 3.4 15.3 2.4 13.4 2.9 9.1Z' +
      'M20 8.8 19.1 14 20.6 15.3 21.6 13.4 21.1 9.1ZM12 8.8 16 13 14 18H10L8 13ZM10.4 12.5H13.6L13 15.5H11Z' +
      'M4.1 20V17L6.6 14 8 17.5M19.9 20V17L17.4 14 16 17.5M10.1 19H13.9M12 19V21',
    engines: 'M3.3 21H6.5M10.4 22H13.6M17.5 21H20.7',
  },
  frigate: {
    hull: 'M9.9 .9 11.2 3.8V7.5L12 8.4 12.8 7.5V3.8L14.1 .9 15.2 8.7 14.5 12.4 15.9 13.8 17.9 18.9 17.4 21.9H14.4L13.5 17.3 12 20 10.5 17.3 9.6 21.9H6.6L6.1 18.9 8.1 13.8 9.5 12.4 8.8 8.7Z',
    detail:
      'M10 4.4 10.3 9 12 10.8 13.7 9 14 4.4M9.9 10.6 12 12 14.1 10.6 13.2 14.8 12 17.8 10.8 14.8ZM12 12V15' +
      'M7.7 20.8 7.4 18.8 8.9 14.2 10 15.8 8.9 20.5M16.3 20.8 16.6 18.8 15.1 14.2 14 15.8 15.1 20.5',
    engines: 'M6.9 21.9H9.4M14.6 21.9H17.1',
  },
  picketFrigate: {
    hull: 'M10 1 11.3 3.9V7L12 8 12.7 7V3.9L14 1 15.1 9.2 19 8 22.6 5.1 22.1 9.2 19.3 11.7 14.7 13.3 17.4 17 17.9 22H14.6L13.4 18 12 19.4 10.6 18 9.4 22H6.1L6.6 17 9.3 13.3 4.7 11.7 1.9 9.2 1.4 5.1 5 8 8.9 9.2Z',
    detail:
      'M10.1 4.7 10.4 9.1 12 10.6 13.6 9.1 13.9 4.7M2.8 7.8 5.4 10 9.4 11 12 12.6 14.6 11 18.6 10 21.2 7.8' +
      'M10.2 13 12 14 13.8 13 12 17.6ZM7.3 20.6 7.9 17 9.9 14.6 9.3 18.4 8.4 20.7M16.7 20.6 16.1 17 14.1 14.6 14.7 18.4 15.6 20.7',
    engines: 'M6.4 22H9.1M14.9 22H17.6',
  },
  cruiser: {
    hull: 'M12 .8 13.6 4.4 14.3 8 14.7 8.6 14.8 10.8 15.5 13.2 17.1 16.4 17.2 19.6 16.3 21H14.5L13.8 18 13.2 19.2 13 22H11L10.8 19.2 10.2 18 9.5 21H7.7L6.8 19.6 6.9 16.4 8.5 13.2 9.2 10.8 9.3 8.6 9.7 8 10.4 4.4Z',
    detail:
      'M12 2.5 10.8 7.8 10.1 9.4 10.1 12.6 10.6 14.5 10.3 16.2 11 18.8M12 2.5 13.2 7.8 13.9 9.4 13.9 12.6 13.4 14.5 13.7 16.2 13 18.8' +
      'M12 6.6 11.2 12.8 11.2 16.6 12 18.8 12.8 16.6 12.8 12.8ZM12 10V14.6M12 19V21' +
      'M9.8 12 7.9 16.7V19L8.7 19.8 9.6 15.7ZM14.2 12 16.1 16.7V19L15.3 19.8 14.4 15.7Z',
    engines: 'M7.9 21H9.4M11.2 22H12.8M14.6 21H16.1',
  },
  heavyCruiser: {
    hull: 'M12 .7 15.6 4.3 16.7 8.6 19.3 10.1 20.6 16.8 19.9 21.3H16.3L15.4 18.5 14.2 22.4H9.8L8.6 18.5 7.7 21.3H4.1L3.4 16.8 4.7 10.1 7.3 8.6 8.4 4.3Z',
    detail:
      'M12 2.4 9.5 5.2 9.1 9.4 8.1 12.6 9.2 17.5 10.7 20.9M12 2.4 14.5 5.2 14.9 9.4 15.9 12.6 14.8 17.5 13.3 20.9' +
      'M12 5 10.1 11 11 15H13L13.9 11ZM12 8.3V13M10.3 16.2H13.7L12 20ZM7.4 10 5.6 11.6 4.7 16.8 5.3 19.9 7 19 7.6 16 6.8 13Z' +
      'M16.6 10 18.4 11.6 19.3 16.8 18.7 19.9 17 19 16.4 16 17.2 13ZM9.4 6.5 12 4 14.6 6.5',
    engines: 'M4.6 21.3H7.3M10.4 22.4H13.6M16.7 21.3H19.4',
  },
  dreadnought: {
    hull: 'M12 .8 17 1.6 22.6 5.7 22.2 9.1 19.7 8.3 19.2 11.4 21 13.3 20.8 20.9H17.2L16.3 18.7 15.8 22.4H12.8L12 19.9 11.2 22.4H8.2L7.7 18.7 6.8 20.9H3.2L3 13.3 4.8 11.4 4.3 8.3 1.8 9.1 1.4 5.7 7 1.6Z',
    detail:
      'M2.6 7.4 7.3 5.4 9.5 2.4 6.9 3 2.6 6.1ZM21.4 7.4 16.7 5.4 14.5 2.4 17.1 3 21.4 6.1ZM12 1.9 9.7 5.6 10.4 9H13.6L14.3 5.6Z' +
      'M12 4V7.3M5.5 7.5 8.4 6.3 9 10 7.6 14.4 5.8 12.3ZM18.5 7.5 15.6 6.3 15 10 16.4 14.4 18.2 12.3Z' +
      'M4.4 19.6 4.2 13.9 6.6 15.3 5.9 19.6M19.6 19.6 19.8 13.9 17.4 15.3 18.1 19.6M9.6 21 8.9 15.5 10.3 10.3H13.7L15.1 15.5 14.4 21M12 11.7 10.5 15 12 18.6 13.5 15Z',
    engines: 'M3.6 20.9H6.5M8.5 22.4H11M13 22.4H15.5M17.5 20.9H20.4',
  },
  flagshipCommand: {
    hull: 'M12 0.8 13.7 4.3 14.4 7.6 16.3 10.2 19.7 12.7 22.2 15.7 23 18.3 19.2 16.9 16.5 17 15.2 18.4 15 21.5 13.5 21.5 13.1 19.9 12.8 22.7 11.2 22.7 10.9 19.9 10.5 21.5 9 21.5 8.8 18.4 7.5 17 4.8 16.9 1 18.3 1.8 15.7 4.3 12.7 7.7 10.2 9.6 7.6 10.3 4.3Z',
    detail:
      'M12 2.4 13.2 8.2 15 11.4 14.5 14.5 13.5 16.2 13 19M12 2.4 10.8 8.2 9 11.4 9.5 14.5 10.5 16.2 11 19' +
      'M15.8 11.2 19.4 13.8 21.5 16.7 18.5 15.8 16 16 14.5 17.4 15.8 11.2M8.2 11.2 4.6 13.8 2.5 16.7 5.5 15.8 8 16 9.5 17.4 8.2 11.2' +
      'M12 6.7 14 12 13.4 13.9 12 14.6 10.6 13.9 10 12ZM12 10V13M10.8 15.8 12 16.4 13.2 15.8M12 16.4V21.4',
    engines: 'M9.1 21.5H10.4M11.3 22.7H12.7M13.6 21.5H14.9',
  },
  flagshipAssault: {
    hull: 'M12 8.2 13.1 9.3 14 5.7 15.8 0.9 16.4 4.4 16.2 7.6 17.8 10.3 17.3 12.2 19.2 15.3 18.3 18.8 16.8 20.8 16.2 18.5 15.9 21.8 13.7 21.8 13.2 20.1 12.9 22.6 11.1 22.6 10.8 20.1 10.3 21.8 8.1 21.8 7.8 18.5 7.2 20.8 5.7 18.8 4.8 15.3 6.7 12.2 6.2 10.3 7.8 7.6 7.6 4.4 8.2 0.9 10 5.7 10.9 9.3Z',
    detail:
      'M15.6 3.8 14.7 9 13.8 11.1 15.1 13.2 16.5 11.2 15.6 8.2M8.4 3.8 9.3 9 10.2 11.1 8.9 13.2 7.5 11.2 8.4 8.2' +
      'M17.1 13.7 18.1 15.6 17.3 18.5 16.1 17 14.2 17.6 14.7 15.6 17.1 13.7M6.9 13.7 5.9 15.6 6.7 18.5 7.9 17 9.8 17.6 9.3 15.6 6.9 13.7' +
      'M12 9.5 14 13.9 13.1 16.2H10.9L10 13.9ZM12 11.6V15M10.7 17.4H13.3L12 20ZM9.1 18.3V20.6M14.9 18.3V20.6',
    engines: 'M8.2 21.8H10.1M11.2 22.6H12.8M13.9 21.8H15.8',
  },
  flagshipBastion: {
    hull: 'M12 1 14.1 1.3 15.2 2.4 15.5 5.3 16.7 3.9 19.5 5 22.5 9.7 22.5 12.1 20.9 12.8 22.3 14.1 20.2 18.8 17 20 16.2 18.6 15.8 21.8 13.6 21.8 13.1 20.5 12.9 22.7 11.1 22.7 10.9 20.5 10.4 21.8 8.2 21.8 7.8 18.6 7 20 3.8 18.8 1.7 14.1 3.1 12.8 1.5 12.1 1.5 9.7 4.5 5 7.3 3.9 8.5 5.3 8.8 2.4 9.9 1.3Z',
    detail:
      'M16.4 5.5 18.7 6 21.4 10 21.4 11.4 18 10 16.4 5.5M7.6 5.5 5.3 6 2.6 10 2.6 11.4 6 10 7.6 5.5' +
      'M21 14.5 19.4 18 17.4 18.7 15.8 16.2 18.3 12.8 21 14.5M3 14.5 4.6 18 6.6 18.7 8.2 16.2 5.7 12.8 3 14.5' +
      'M13.5 2.4 14.5 6.6 16.9 11.5 14.4 15.4 14.8 20.8M10.5 2.4 9.5 6.6 7.1 11.5 9.6 15.4 9.2 20.8' +
      'M12 2.5V6M12 6 14.4 9 14.4 12 12 13.5 9.6 12 9.6 9ZM10.8 9.6H13.2V11H10.8ZM10.4 15H13.6L13 18H11ZM12 18V21.4',
    engines: 'M8.3 21.8H10.2M11.2 22.7H12.8M13.8 21.8H15.7',
  },
  flagshipRaider: {
    hull: 'M12 0.7 13.7 7.4 14.1 11 16.8 12.4 19.2 7.5 19.7 13.7 17.8 18.1 17 14.4 14.6 14.3 15.2 17.2 14.7 21.7 13.3 21.7 12.7 20.2 12.6 22.7 11.4 22.7 11.3 20.2 10.7 21.7 9.3 21.7 8.8 17.2 9.4 14.3 7 14.4 6.2 18.1 4.3 13.7 4.8 7.5 7.2 12.4 9.9 11 10.3 7.4Z',
    detail:
      'M12 3.6 12.8 9.4 13.6 13.6 12.8 16.2 14 18.2 14 20.6M12 3.6 11.2 9.4 10.4 13.6 11.2 16.2 10 18.2 10 20.6' +
      'M14.2 12 17.4 13.5 18.9 10.5 18.5 14.4M9.8 12 6.6 13.5 5.1 10.5 5.5 14.4' +
      'M12 9.4 12.8 13.7 12 15 11.2 13.7ZM12 16.5V21.6',
    engines: 'M9.4 21.7H10.6M11.5 22.7H12.5M13.4 21.7H14.6',
  },
  evacuation: {
    hull: 'M12 1 15.5 3.5 16.4 8.6 19 10.2 19.8 16.6 18.8 20.6 15.4 21.8 14.2 19.8H9.8L8.6 21.8 5.2 20.6 4.2 16.6 5 10.2 7.6 8.6 8.5 3.5Z',
    detail:
      'M12 2.8 14 4.4 14.8 8.2H9.2L10 4.4ZM9.1 10H14.9L14 17.8H10ZM9.7 12.5H14.3M9.9 15H14.1' +
      'M7.8 10.4 6 11.6 5.4 16.6 6.4 19 8.3 18ZM16.2 10.4 18 11.6 18.6 16.6 17.6 19 15.7 18Z',
    engines: 'M5.7 20.8 8.3 21.7M15.7 21.7 18.3 20.8',
  },
  transport: {
    hull: 'M10.5 1H13.5L15 3V5L17.6 4.3 18.8 6.2V9L17.3 9.7 19.1 10.5V14.1L17.4 14.8 19.5 15.8 20 21.9H16L15 19H9L8 21.9H4L4.5 15.8 6.6 14.8 4.9 14.1V10.5L6.7 9.7 5.2 9V6.2L6.4 4.3 9 5V3Z',
    detail:
      'M10.1 3.4 12 2.3 13.9 3.4 13.4 7.6 12 9 10.6 7.6ZM12 4V7M9.3 6V16.1L10.6 17.8H13.4L14.7 16.1V6' +
      'M6.5 5.8 8.2 6.4V8.7L6.5 8.2ZM17.5 5.8 15.8 6.4V8.7L17.5 8.2ZM6.2 11H8.2V13.5H6.2ZM15.8 11H17.8V13.5H15.8Z' +
      'M5.3 20.6 5.8 16.5 8 15.8 7.1 20.6M18.7 20.6 18.2 16.5 16 15.8 16.9 20.6M10.7 10H13.3V16.3H10.7ZM10.7 13.1H13.3',
    engines: 'M4.4 21.9H7.6M16.4 21.9H19.6',
  },
  dropship: {
    hull: 'M9 4.2H15L17.5 7.6 20.6 6.3 22.9 10.8 22.3 15.3 20.6 16.4 20.3 20.3H16.9L15.3 17.9H8.7L7.1 20.3H3.7L3.4 16.4 1.7 15.3 1.1 10.8 3.4 6.3 6.5 7.6Z',
    detail:
      'M9.6 5.6H14.4L15.8 8.4H8.2ZM8.1 10H15.9V15L14.5 16.6H9.5L8.1 15ZM9.6 11.5H14.4M9.6 13.5H14.4' +
      'M4 8 6.7 9.3 6.3 14.3 3.7 13.7 2.6 11ZM20 8 17.3 9.3 17.7 14.3 20.3 13.7 21.4 11ZM4.8 19 4.5 15.4 7.3 16.4 6.2 19M19.2 19 19.5 15.4 16.7 16.4 17.8 19',
    engines: 'M4 20.3H6.8M17.2 20.3H20',
  },
  station: {
    hull: 'M8 1H16L18 5 22 7V17L18 19 16 23H8L6 19 2 17V7L6 5ZM8 5 5 8V16L8 19H16L19 16V8L16 5Z M9 8H15L17 12 15 16H9L7 12Z',
    detail: 'M12 1V8M12 16V23M2 7 8 10M16 14 22 17M2 17 8 14M16 10 22 7M10 10H14V14H10Z',
    engines: 'M10 12H14M12 10V14',
  },
  pirateSkiff: {
    hull: 'M12.7 .9 14.2 6.7 14.1 10.1 16.3 13.2 18.4 12.2 19.7 14.9 16.4 17.5 15.1 22.4H12.6L12 18.9 10.6 20.9H8.2L7.8 16.2 3.4 13.1 5 9.5 8.5 11 9.1 6.7Z',
    detail:
      'M12.5 3.3 10.2 8 9.8 12.4 11.6 15.7 13 13.2 12.5 7.6ZM11.5 10V13' +
      'M5.5 10.7 8.6 12.7 9.8 15.9 5 12.8ZM14.2 12.3 15.7 14.7 18.1 13.7 18.5 14.7 15.2 16.7 14 20.9M9.3 16.3 10 19.7M12.6 16.6 13.6 17.5',
    engines: 'M8.4 20.9H10.4M12.9 22.4H14.9',
  },
  pirateFrigate: {
    hull: 'M13.6 1 14.8 4.7 14.4 8.4 16.2 9.7 18.7 5.2 20.4 8.2 20.2 13.1 17.8 15.1 18.1 19.5 16.9 22H14L13.3 18.6 10.7 18.1 9.4 21.3H6.7L5.5 17 2.4 14.9 3.1 9.6 5.7 8.4 7.3 11 9 10.2 9.7 3.4Z',
    detail:
      'M13.1 2.6 10.7 4.4 10 10.1 8.7 13.5 11.5 16.6 14.9 15.5 15.3 10.7 13.2 9ZM11.3 8.4 13.6 12.3 12.1 14.7 10.3 13.1Z' +
      'M5.4 9.8 4.2 10.4 3.7 14.1 6.7 15.9 7.6 12.8ZM18.7 7.3 16.4 11.8 16.3 14.6 19.1 12.1ZM7.9 14.7 9.7 17.2 8.2 20.2M16.6 15.7 15.4 17.2 15.6 21',
    engines: 'M7 21.3H9.2M14.2 22H16.7',
  },
  pirateCruiser: {
    hull: 'M13 1 16.3 4.4 16.7 9 18.8 8.2 20.9 9.5 20.7 12.1 22.6 14.1 22 17.8 19.8 18.3 18.6 21.7H15L14.2 19.8 10.8 20.1 9.4 22.7H5.4L4.6 18.5 1.5 17.1 2.2 10.3 4.5 8.8 5.6 4.2 7.6 5.7 7.7 10.4 9 9 9.1 3.1Z',
    detail:
      'M12.9 2.5 15.1 5.2 15.6 10.3 17.4 13 15.5 17.6 10.7 18.3 8.1 15.4 8.6 11.9 10.3 9.5 10.5 4ZM12.3 4.5 14.3 9.3 13.3 11.7 10.8 11Z' +
      'M11 12.4 14.8 13.3 13.6 16 10.5 15.7ZM6 6.5 5.2 12 6.1 16.4 7 11.8M4 10.8 2.8 16.1 4.6 16.8' +
      'M17.2 10.2 19.5 9.9 19.4 12.7 21.3 14.6 20.8 16.6 17 17.3 18.8 13.1ZM6.1 17.7 8 17.2 9.6 19.2 8.4 21.5H6.8ZM15.6 18.8 18.3 18.6 17.7 20.5H16.3Z',
    engines: 'M5.8 22.7H9M15.4 21.7H18.2',
  },
  ...SWARM_SHAPES,
} as const;

export type ShipShapeId = keyof typeof SHIP_SHAPES;

const standard = { hull: 1.15, detail: 0.65, engines: 1.5, light: null } as const;
const contour = { hull: 0.76, detail: 0.34, engines: 0.9, light: 'rgba(239,254,255,0.77)' } as const;

/** Fine ribs for mobile hulls up close. Keep the bold outline at distance and on stations. */
export function shipStrokes(id: ShipShapeId, detail = true) {
  return detail && id !== 'station' ? contour : standard;
}

/** Presentation aliases only; never adds a class to the gameplay roster. */
export const UNIT_SHAPE: Readonly<Record<string, ShipShapeId>> = {
  scout_drone: 'drone',
  scout: 'scout',
  evac_transport: 'evacuation',
  interceptor: 'fighter',
  bomber: 'strikeCraft',
  heavy_striker: 'heavyStriker',
  frigate: 'frigate',
  picket_frigate: 'picketFrigate',
  cruiser: 'cruiser',
  heavy_cruiser: 'heavyCruiser',
  siege: 'dreadnought',
  hero: 'flagshipCommand',
  hero_assault: 'flagshipAssault',
  hero_bastion: 'flagshipBastion',
  hero_raider: 'flagshipRaider',
  // Owner decision 2026-09-26: the carrier and the landing ship are one hull, the
  // Carrier; the freighter is its picture and the dropship art belongs to the landing
  // shuttle alone.
  shuttle_carrier: 'transport',
  landing_shuttle: 'dropship',
  pirate_skiff: 'pirateSkiff',
  pirate_frigate: 'pirateFrigate',
  pirate_cruiser: 'pirateCruiser',
  // Owner decision 2026-10-03: the fortress stands on the map as one immobile unit
  // drawn with its own station model, not as a generic warship.
  fortress_guns: 'station',
};

/** Swarm appearances for the shared roster, including the units used by PvE waves.
 * An appearance does not grant harvesting, infection, spawning or other abilities.
 */
export const SWARM_UNIT_SHAPE: Readonly<Record<string, ShipShapeId>> = {
  scout_drone: 'swarmScout',
  scout: 'swarmScout',
  interceptor: 'swarmFlock',
  bomber: 'swarmFlock',
  heavy_striker: 'swarmFlock',
  frigate: 'swarmFlock',
  picket_frigate: 'swarmFlock',
  cruiser: 'swarmHunter',
  // SIEGE-2: the Destroyer form passed from the removed siege lance to the heavy cruiser,
  // so every form of the owner's Swarm sheet still has a hull.
  heavy_cruiser: 'swarmDestroyer',
  landing_shuttle: 'swarmDevourer',
  siege: 'swarmDestroyer',
  shuttle_carrier: 'swarmSporeCarrier',
  swarm_brood_mother: 'swarmMatriarch',
  hero: 'swarmLeviathan',
  hero_assault: 'swarmLeviathan',
  hero_bastion: 'swarmLeviathan',
  hero_raider: 'swarmLeviathan',
};

type ShipPaths = { hull: Path2D; detail: Path2D; engines: Path2D };
const paths = new Map<ShipShapeId, ShipPaths>();

/** Lazy, bounded cache: no Path2D allocation in a warmed-up animation frame. */
export function shipPaths(id: ShipShapeId): ShipPaths {
  let cached = paths.get(id);
  if (!cached) {
    const shape = SHIP_SHAPES[id];
    cached = {
      hull: new Path2D(shape.hull),
      detail: new Path2D(shape.detail),
      engines: new Path2D(shape.engines),
    };
    paths.set(id, cached);
  }
  return cached;
}

/** Caller owns transform, faction colour, alpha and glow. Never reads game state. */
export function drawShipShape(g: CanvasRenderingContext2D, id: ShipShapeId, detail: boolean): void {
  const p = shipPaths(id);
  const strokes = shipStrokes(id, detail);
  g.lineJoin = 'round';
  g.lineWidth = strokes.hull;
  g.fill(p.hull, 'evenodd');
  g.stroke(p.hull);
  if (!detail) return;
  // Only the exterior receives the caller's glow; interiors stay crisp at small sizes.
  g.shadowBlur = 0;
  g.lineWidth = strokes.detail;
  g.stroke(p.detail);
  g.lineWidth = strokes.engines;
  if (strokes.light) {
    const owner = g.strokeStyle;
    g.strokeStyle = strokes.light;
    g.stroke(p.engines);
    g.strokeStyle = owner;
  } else {
    g.stroke(p.engines);
  }
}
