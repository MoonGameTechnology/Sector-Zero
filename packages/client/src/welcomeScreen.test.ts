import { describe, expect, it } from 'vitest';
import { LOCALE, LOCALE_IDS, LOCALE_LABEL } from '../../../localization/core';
import {
  createWelcomeModel,
  resolveWelcomeAction,
  nextCallsign,
  defaultStrings,
  CALLSIGNS,
  type AuthProviderId,
} from './welcomeScreen';

describe('createWelcomeModel', () => {
  it('describes the screen from the default strings', () => {
    const m = createWelcomeModel();
    expect(m.title).toBe('AVERION');
    expect(m.tagline).toBe(defaultStrings.tagline);
    expect(m.language).toBe(LOCALE);
    expect(m.legal.map((l) => l.id)).toEqual(['imprint', 'terms', 'privacy', 'support']);
  });

  it('offers every known language as a chip, exactly one of them active', () => {
    // Data-driven from `/localization`: a new locale file must appear in the picker
    // without touching this screen, and the active one is the locale actually loaded.
    const m = createWelcomeModel();
    expect(m.languages.map((l) => l.id)).toEqual(LOCALE_IDS);
    expect(m.languages.map((l) => l.label)).toEqual(LOCALE_IDS.map((id) => LOCALE_LABEL[id]));
    expect(m.languages.filter((l) => l.active).map((l) => l.id)).toEqual([LOCALE]);
  });

  it('exposes Discord as a real provider; Google + Apple stay stubs (no Facebook)', () => {
    const m = createWelcomeModel();
    expect(m.providers.map((p) => p.id)).toEqual(['discord', 'google', 'apple']);
    expect(m.providers.find((p) => p.id === 'discord')?.available).toBe(true);
    expect(m.providers.filter((p) => p.id !== 'discord').every((p) => !p.available)).toBe(true);
  });

  it('is i18n-driven — a custom strings bundle flows through', () => {
    const m = createWelcomeModel({
      ...defaultStrings,
      title: 'VD',
      newPlayer: 'New',
      providerLabels: { google: 'G', apple: 'A', discord: 'D' },
    });
    expect(m.title).toBe('VD');
    expect(m.newPlayerLabel).toBe('New');
    expect(m.providers.map((p) => p.label)).toEqual(['D', 'G', 'A']);
  });

  it('produces a JSON-serialisable model', () => {
    const m = createWelcomeModel();
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });
});

describe('resolveWelcomeAction', () => {
  const model = createWelcomeModel();

  it('routes a new player into the browser to be assigned a callsign', () => {
    expect(resolveWelcomeAction({ kind: 'newPlayer' }, model)).toEqual({
      ok: true,
      route: 'browse',
      mode: 'new',
    });
  });

  it('offers no route that starts a match before sign-in', () => {
    // The welcome screen sits in front of authentication: nothing on it may spin up a
    // session. Every successful outcome must land in the match browser, never in play.
    const outcomes = [
      resolveWelcomeAction({ kind: 'newPlayer' }, model),
      resolveWelcomeAction({ kind: 'signIn', provider: 'google' }, model),
      resolveWelcomeAction({ kind: 'login', nick: 'Alice' }, model),
    ];
    for (const out of outcomes) expect(out.ok && out.route).toBe('browse');
  });

  it('treats a stubbed provider as guest entry with a localisable notice', () => {
    const out = resolveWelcomeAction({ kind: 'signIn', provider: 'google' }, model);
    expect(out).toEqual({
      ok: true,
      route: 'browse',
      mode: 'new',
      noticeKey: 'guest_stub',
      provider: 'google',
    });
  });

  it('routes an available provider as a returning sign-in', () => {
    const live = createWelcomeModel();
    live.providers = live.providers.map((p) =>
      p.id === 'apple' ? { ...p, available: true } : p,
    );
    expect(resolveWelcomeAction({ kind: 'signIn', provider: 'apple' }, live)).toEqual({
      ok: true,
      route: 'browse',
      mode: 'returning',
      provider: 'apple',
    });
  });

  it('routes Discord as a real returning sign-in (AC-1.1)', () => {
    expect(resolveWelcomeAction({ kind: 'signIn', provider: 'discord' }, model)).toEqual({
      ok: true,
      route: 'browse',
      mode: 'returning',
      provider: 'discord',
    });
  });

  it('fail-secure: rejects an unknown provider with a stable code', () => {
    const out = resolveWelcomeAction(
      { kind: 'signIn', provider: 'facebook' as AuthProviderId },
      model,
    );
    expect(out).toEqual({ ok: false, code: 'E_UNKNOWN_PROVIDER' });
  });

  it('fail-secure: rejects an empty / whitespace login nick', () => {
    expect(resolveWelcomeAction({ kind: 'login', nick: '' }, model)).toEqual({
      ok: false,
      code: 'E_NO_NICK',
    });
    expect(resolveWelcomeAction({ kind: 'login', nick: '   ' }, model)).toEqual({
      ok: false,
      code: 'E_NO_NICK',
    });
  });

  it('routes a returning login with the trimmed nick', () => {
    expect(resolveWelcomeAction({ kind: 'login', nick: '  Alice ' }, model)).toEqual({
      ok: true,
      route: 'browse',
      mode: 'returning',
      nick: 'Alice',
    });
  });
});

describe('nextCallsign', () => {
  it('is deterministic: word cycles, suffix counts up from 1', () => {
    // Words come from the active locale (`t('callsign.*')`, LOC-3) — assert against
    // `CALLSIGNS` itself, not a hardcoded language, so the test passes under any locale.
    expect(nextCallsign(0)).toBe(`${CALLSIGNS[0]}-1`);
    expect(nextCallsign(1)).toBe(`${CALLSIGNS[1]}-2`);
    expect(nextCallsign(CALLSIGNS.length)).toBe(`${CALLSIGNS[0]}-9`);
  });

  it('stays in range for any sequence number', () => {
    for (let n = 0; n < 50; n++) {
      expect(nextCallsign(n).endsWith(`-${n + 1}`)).toBe(true);
    }
  });
});
