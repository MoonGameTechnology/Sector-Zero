import { t } from '../../localization/runtime';

export interface FriendSession { base: string; token: string }

export interface FriendReply {
  error?: string;
  rows?: unknown;
  incoming?: number;
  invites?: unknown;
  hideMatches?: unknown;
}

export async function friendApi(session: FriendSession, path: string, body?: unknown): Promise<FriendReply> {
  try {
    const response = await fetch(`${session.base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${session.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data && (body === undefined || data.ok === true)) return data;
    return { error: typeof data?.error === 'string' ? data.error : 'E_HTTP' };
  } catch {
    return { error: 'E_OFFLINE' };
  }
}

/** Человекочитаемая причина отказа сервера — по СТАБИЛЬНОМУ коду, а не по тексту. */
export function friendErrorText(code: string): string {
  switch (code) {
    case 'E_NO_ACCOUNT':
      return t('friends.err.no-account');
    case 'E_SELF':
      return t('friends.err.self');
    case 'E_EXISTS':
      return t('friends.err.exists');
    case 'E_LIMIT':
      return t('friends.err.limit');
    case 'E_RATE_LIMITED':
      return t('friends.err.too-fast');
    case 'E_NOT_SEATED':
      return t('friends.err.not-seated');
    default:
      return t('friends.err.generic');
  }
}
