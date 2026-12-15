import { describe, expect, it } from 'vitest';
import { switchLocalAccount } from './accountStorage';
const PROFILE = 'sector-zero.progress.v1';
function storage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
  } as Storage;
}
describe('browser progress is checkpointed per Cloudflare identity', () => {
  it('imports guest progress on first login and keeps guest/account copies apart on logout', () => {
    const local = storage(); local.setItem(PROFILE, 'guest-progress');
    switchLocalAccount(local, 'cf:a'); expect(local.getItem(PROFILE)).toBe('guest-progress');
    local.setItem(PROFILE, 'account-a-progress');
    switchLocalAccount(local, 'guest'); expect(local.getItem(PROFILE)).toBe('guest-progress');
    switchLocalAccount(local, 'cf:a'); expect(local.getItem(PROFILE)).toBe('account-a-progress');
  });
  it('never gives one authenticated account the previous account’s local run or profile', () => {
    const local = storage(); switchLocalAccount(local, 'cf:a');
    const unverified = 'sector-zero.progress.unverified.v1';
    local.setItem(unverified, 'legacy-a');
    local.setItem(PROFILE, 'private-a'); local.setItem('void.run.v1', 'run-a');
    switchLocalAccount(local, 'cf:b'); expect(local.getItem(PROFILE)).toBeNull(); expect(local.getItem('void.run.v1')).toBeNull();
    expect(local.getItem(unverified)).toBeNull();
    local.setItem(PROFILE, 'private-b'); switchLocalAccount(local, 'cf:a');
    expect(local.getItem(unverified)).toBe('legacy-a');
    expect(local.getItem(PROFILE)).toBe('private-a'); expect(local.getItem('void.run.v1')).toBe('run-a');
  });
  it('does not clear active progress when quota prevents the checkpoint', () => {
    const local = storage(); switchLocalAccount(local, 'cf:a'); local.setItem(PROFILE, 'private-a');
    local.setItem = () => { throw new Error('quota'); };
    expect(() => switchLocalAccount(local, 'cf:b')).toThrow('quota');
    expect(local.getItem(PROFILE)).toBe('private-a');
  });
});
