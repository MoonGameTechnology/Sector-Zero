/**
 * Сторож Академии — статический, как соседние сторожа экрана подготовки: он живёт на DOM,
 * и поднимать его в vitest значило бы проверять мок.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const PREP = readFileSync(new URL('./sectorHeroArsenal.ts', import.meta.url), 'utf8');

describe('PVR-4.7 — босс Роя не герой Академии', () => {
  it('ростер Академии отбрасывает архетип-босса: его не нанимают и не открывают', () => {
    expect(PREP).toMatch(/Object\.entries\(data\.heroes\)\s*\.filter\(\(\[, def\]\) => !def\.boss\)/);
  });
});
