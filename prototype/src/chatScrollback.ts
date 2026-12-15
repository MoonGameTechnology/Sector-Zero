import type { ChatHistoryQuery, ChatMessage } from '../../packages/protocol/src/index';
import type { SessionMsg } from './conversations';

export function chatLine(m: ChatMessage): SessionMsg {
  return {
    at: m.at,
    realAt: m.sentAt ?? Date.now(),
    from: m.from,
    to: m.channel === 'dm' ? (m.to ?? m.from) : m.channel,
    text: m.text,
    sys: false,
    chatId: m.id,
    ...(m.coalitionId && { coalitionId: m.coalitionId }),
  };
}

/** Keep the latest line per conversation for the list and only the expanded
 * pages of the currently open thread. The server owns the full history. */
export class ChatScrollback {
  private previews = new Map<string, SessionMsg>();
  private key = '';
  private coalitionId?: string;
  setCoalition(id?: string): boolean {
    if (id === this.coalitionId) return false;
    this.coalitionId = id;
    this.previews.delete('coalition');
    if (this.key === 'coalition') {
      this.key = '';
      this.lines = [];
      this.before = undefined;
      this.loaded = this.pending = this.more = false;
    }
    return true;
  }
  private lines: SessionMsg[] = [];
  private before?: string;
  private loaded = false;
  private pending = false;
  private more = false;
  note(m: ChatMessage, me: string, line: SessionMsg): void {
    const key = m.channel === 'dm' ? (m.from === me ? m.to! : m.from) : m.channel;
    this.previews.set(key, line);
    if (this.loaded && key === this.key && !this.lines.some((row) => row.chatId === m.id))
      this.lines.push(line);
  }
  view(key: string, live: SessionMsg[]): SessionMsg[] {
    const preview = this.previews.get(key);
    const rows = key === this.key ? this.lines : [];
    if (!rows.length && !preview) return live;
    const merged = [...rows];
    const known = new Set(rows.map((m) => m.chatId));
    for (const m of preview ? [...live, preview] : live) {
      if (m.chatId && known.has(m.chatId)) continue;
      merged.push(m);
      if (m.chatId) known.add(m.chatId);
    }
    return merged.sort((a, b) => a.at - b.at || (a.realAt ?? 0) - (b.realAt ?? 0));
  }
  canLoad(key: string): boolean {
    return key === this.key && !this.pending && (!this.loaded || this.more);
  }
  request(key: string, older: boolean, send: (q: ChatHistoryQuery) => void): void {
    if (this.key !== key) {
      this.key = key;
      this.lines = [];
      this.before = undefined;
      this.more = this.loaded = this.pending = false;
    }
    if (!this.canLoad(key) || (!older && this.loaded)) return;
    const query: ChatHistoryQuery =
      key === 'session' || key === 'coalition' ? { channel: key } : { channel: 'dm', to: key };
    if (this.before) query.before = this.before;
    this.pending = true;
    send(query);
  }
  accept(query: ChatHistoryQuery, messages: ChatMessage[], more: boolean): boolean {
    const key = query.channel === 'dm' ? query.to : query.channel;
    if (query.channel === 'coalition' && query.coalitionId !== this.coalitionId) return false;
    if (this.key !== key || !this.pending || this.before !== query.before) return false;
    this.lines.unshift(...messages.map(chatLine));
    this.before = this.lines[0]?.chatId;
    this.loaded = true;
    this.pending = false;
    this.more = more && messages.length > 0;
    return true;
  }
  retry(): void {
    this.pending = false;
  }
}
