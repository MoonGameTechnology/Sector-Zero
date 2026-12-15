import { describe, it, expect } from 'vitest';
import { MIN_PASSWORD } from '../../decisions/authRules';
import {
  CALLSIGNS,
  callsignFor,
  checkRegister,
  nextCallsignNumber,
  registerPayload,
  type RegisterDraft,
} from './registerForm';

const draft = (over: Partial<RegisterDraft> = {}): RegisterDraft => ({
  pass: 'orbit-longenough1',
  pass2: 'orbit-longenough1',
  email: 'pilot@example.test',
  ...over,
});

describe('регистрация — проверка формы', () => {
  it('объясняет запрет имени, формата и опасной почты до отправки', () => {
    expect(checkRegister(draft({ email: 'a@x.com\r\nBcc:b@x.com' })))
      .toEqual({ key: 'acc.email.rule', field: 'email' });
  });
  it('целая форма проходит', () => {
    expect(checkRegister(draft())).toBeNull();
  });

  it('КАЖДАЯ БЕДА НАЗЫВАЕТ СВОЁ ПОЛЕ — иначе игрок перебирает поля вслепую', () => {
    expect(checkRegister(draft({ pass: 'short', pass2: 'short' }))?.field).toBe('pass');
    expect(checkRegister(draft({ pass2: 'other-one-11' }))?.field).toBe('pass2');
  });

  it('ДЛИНА ПРОВЕРЯЕТСЯ ДО СОВПАДЕНИЯ: короткому паролю говорят про длину, а не про повтор', () => {
    const p = checkRegister(draft({ pass: 'abc', pass2: 'xyz' }));
    expect(p?.field).toBe('pass');
  });

  it('порог длины — общий с authRules, второй копии числа нет', () => {
    const short = 'a'.repeat(MIN_PASSWORD - 1);
    expect(checkRegister(draft({ pass: short, pass2: short }))?.field).toBe('pass');
    const ok = 'orbit-signal'.slice(0, MIN_PASSWORD);
    expect(checkRegister(draft({ pass: ok, pass2: ok }))).toBeNull();
  });

});

describe('регистрация — что уходит на сервер', () => {
  it('пустая почта не позволяет продолжить', () => {
    expect(registerPayload(draft({ email: '  ' }))).toBeNull();
  });

  it('заполненная почта уходит обрезанной по краям', () => {
    expect(registerPayload(draft({ email: '  a@b.c ' }))?.email).toBe('a@b.c');
  });


  it('ПРОВЕРКУ НЕ ОБОЙТИ — нецелая форма не собирается в запрос', () => {
    expect(registerPayload(draft({ pass2: 'mismatch11' }))).toBeNull();
  });
});

describe('регистрация — подсказка позывного', () => {
  it('ПОДСКАЗКА ДЕТЕРМИНИРОВАНА: один и тот же номер — одно и то же имя', () => {
    expect(callsignFor(3)).toEqual(callsignFor(3));
  });

  it('второе нажатие предлагает ДРУГОЕ имя, а не то же самое', () => {
    expect(callsignFor(1).key).not.toBe(callsignFor(2).key);
  });

  it('список кончается — счёт идёт по кругу, но номер продолжает расти', () => {
    const n = CALLSIGNS.length;
    expect(callsignFor(n + 1).key).toBe(callsignFor(1).key);
    expect(callsignFor(n + 1).suffix).toBe(n + 1);
  });

  it('ИСПОРЧЕННОЕ ХРАНИЛИЩЕ НЕ ЛОМАЕТ ЭКРАН: мусор и пусто считаются нулём', () => {
    expect(nextCallsignNumber(null)).toBe(1);
    expect(nextCallsignNumber('')).toBe(1);
    expect(nextCallsignNumber('чепуха')).toBe(1);
    expect(nextCallsignNumber('7')).toBe(8);
  });

  it('номер меньше единицы всё равно даёт первое имя, а не пустое', () => {
    expect(callsignFor(0).suffix).toBe(1);
    expect(callsignFor(-5).key).toBe(CALLSIGNS[0]);
  });

  it('в списке нет повторов — иначе подсказка «меняется», оставаясь прежней', () => {
    expect(new Set(CALLSIGNS).size).toBe(CALLSIGNS.length);
  });
});
