/**
 * AC-1.1 — клиентский клей Discord OAuth для PWA. Вынесен из main.ts (SLIM-1: большой
 * файл не растёт). Хозяин передаёт свои адрес сервера и строку статуса.
 */
import { t } from '../../../localization/core';
import { httpBase } from '../../../decisions/matchQuery';
import { saveSession } from '../../../decisions/sessionStore';

export interface DiscordOAuthHost {
  /** ws-база сервера (как у createSession — ключ sessionStore считается по ней). */
  base(): string;
  status(text: string): void;
}

/** Клик по «Discord»: доступность — по /auth/status в момент клика, а не на старте
 *  (офлайн-запуск PWA не зависит от сети). На телефоне authorize-ссылку перехватывает
 *  само приложение Discord (App Links). */
export async function startDiscordOAuth(host: DiscordOAuthHost): Promise<void> {
  const base = httpBase(host.base());
  try {
    const res = await fetch(`${base}/auth/status`, { headers: { accept: 'application/json' } });
    const body = (await res.json().catch(() => null)) as { discord?: unknown } | null;
    if (res.ok && body?.discord === true) {
      location.assign(`${base}/auth/discord`);
      return;
    }
    host.status(t('auth.discord.soon'));
  } catch {
    host.status(t('client.auth.offline'));
  }
}

/** Возврат из Discord: сервер привёз сессию ФРАГМЕНТОМ (#session=…&login=…), чтобы
 *  токен не попал в access-логи прокси. Сохраняем в sessionStore и стираем из адреса.
 *  Возвращает позывной вошедшего (или null — это обычный заход без OAuth). */
export function consumeOAuthCallback(host: DiscordOAuthHost): string | null {
  const hash = new URLSearchParams((location.hash ?? '').replace(/^#/, ''));
  if (hash.get('discord') === 'error') host.status(t('auth.discord.failed'));
  const token = hash.get('session');
  const login = hash.get('login');
  if (!token || !login) return null;
  saveSession(localStorage, host.base(), { login, token });
  history.replaceState(null, '', location.pathname + location.search);
  return login;
}
