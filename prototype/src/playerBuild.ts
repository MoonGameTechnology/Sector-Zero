/**
 * Боевая ли это сборка (`__PLAYER_BUILD__`, define сборщика). Читается через `typeof`, как в
 * `updater.ts`: модуль, которому профиль нужен в одной ветке, не должен падать в тестах и
 * инструментах, где define не задан, — там это тестовая сборка. В сборке esbuild подставляет
 * константу, и ветки тестовой сборки вырезаются из боевой.
 */
declare const __PLAYER_BUILD__: boolean | undefined;

export const PLAYER_BUILD = typeof __PLAYER_BUILD__ !== 'undefined' && __PLAYER_BUILD__ === true;
