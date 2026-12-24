import type { D1Database } from '@cloudflare/workers-types';

// Separate Worker. No browser access, user cookies, client-supplied price or grant size.
export interface StoreEnv {
  DB: D1Database;
  RUSTORE_MODE?: string;
  RUSTORE_CONSOLE_ID?: string;
  RUSTORE_PRODUCT_ID?: string;
  RUSTORE_SOVEREIGNS?: string;
  RUSTORE_PRICE_MINOR?: string;
  RUSTORE_CURRENCY?: string;
  RUSTORE_KEY_ID?: string;
  RUSTORE_PRIVATE_KEY?: string;
}
const api = 'https://public-api-m.rustore.ru/public/';
const reply = (data: object, status = 200) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const reject = () => reply({ status: 'unavailable' }, 503);
const enc = new TextEncoder();
const id = (v: unknown): v is string => typeof v === 'string' && /^[1-9][0-9]{0,18}$/.test(v);
const uuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);

let cached: { keyId: string; expires: number; token: string } | undefined;

async function publicToken(env: StoreEnv): Promise<string> {
  const keyId = env.RUSTORE_KEY_ID;
  if (!keyId || !env.RUSTORE_PRIVATE_KEY) throw new Error('Disabled');
  if (cached?.keyId === keyId && cached.expires > Date.now()) return cached.token;
  const timestamp = new Date().toISOString();
  const key = await crypto.subtle.importKey('pkcs8',
    Uint8Array.from(atob(env.RUSTORE_PRIVATE_KEY), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' }, false, ['sign']);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(keyId + timestamp));
  const auth = await fetch(api + 'auth/', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keyId, timestamp, signature: btoa(String.fromCharCode(...new Uint8Array(signature))) }),
  });
  const data = await auth.json() as { code?: string; body?: { jwe?: string; ttl?: number } };
  if (!auth.ok || data.code !== 'OK' || !data.body?.jwe) throw new Error('Unavailable');
  cached = { keyId, expires: Date.now() + (Math.min(data.body.ttl ?? 0, 900) - 60) * 1000,
    token: data.body.jwe };
  return cached.token;
}

export interface Order {
  order_id: string; app: string; sku: string; price: number; currency: string;
  amount: number; mode: string;
}
export function confirmed(invoice: string, purchase: string, order: Order, data: unknown): boolean {
  const r = data as { code?: string; body?: { invoiceId?: string; appId?: number; purchaseId?: string;
    invoiceStatus?: string; acknowledgementState?: string; refundDate?: string;
    order?: { orderId?: string; itemCode?: string; amountCreate?: number; amountCurrent?: number; currency?: string } } };
  const b = r?.body;
  return id(invoice) && uuid(purchase) && r?.code === 'OK' && b?.invoiceStatus === 'CONFIRMED' &&
    !b.refundDate && b.acknowledgementState === 'PENDING' && String(b.invoiceId) === invoice &&
    String(b.appId) === order.app && b.purchaseId === purchase && b.order?.orderId === order.order_id &&
    b.order.itemCode === order.sku && b.order.currency === order.currency &&
    b.order.amountCreate === order.price && b.order.amountCurrent === order.price;
}

async function handle(request: Request, env: StoreEnv) {
  const path = new URL(request.url).pathname;
  const mode = env.RUSTORE_MODE;
  const app = env.RUSTORE_CONSOLE_ID;
  const sku = env.RUSTORE_PRODUCT_ID;
  const amount = Number(env.RUSTORE_SOVEREIGNS);
  const price = Number(env.RUSTORE_PRICE_MINOR);
  const currency = env.RUSTORE_CURRENCY;
  if (!id(app) || !sku || !currency || !/^[A-Z]{3}$/.test(currency) ||
      !Number.isSafeInteger(amount) || amount < 1 || !Number.isSafeInteger(price) || price < 1 ||
      !['sandbox','production'].includes(mode ?? '') || request.method !== 'POST' ||
      request.headers.get('Content-Type') !== 'application/json' ||
      Number(request.headers.get('Content-Length') ?? Infinity) > 2048) return reject();
  const data = await request.json() as Record<string, unknown>;
  if (data.mode !== mode || data.sku !== sku || !uuid(data.proof)) return reject();
  const proof = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(data.proof)))));
  if (path === '/offer') {
    if (data.price !== price || data.currency !== currency) return reject();
    await publicToken(env);
    const order = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO store_orders(order_id,proof,app,mode,sku,price,currency,amount) VALUES(?,?,?,?,?,?,?,?)')
      .bind(order,proof,app,mode,sku,price,currency,amount).run();
    return reply({ order, amount });
  }
  if (path !== '/verify' || !id(data.invoice) || !uuid(data.purchase) || !uuid(data.order)) return reject();
  const order = await env.DB.prepare('SELECT * FROM store_orders WHERE order_id=? AND proof=? AND app=? AND mode=? AND sku=?')
    .bind(data.order,proof,app,mode,sku).first<Order>();
  if (!order) return reject();
  const upstream = await fetch(api + (mode === 'sandbox' ? 'sandbox/' : '') + 'v2/invoices/' + data.invoice, {
    redirect: 'error', signal: AbortSignal.timeout(7000), headers: { 'Public-Token': await publicToken(env) },
  });
  if (!upstream.ok) return reject();
  // RuStore sends a numeric invoice ID. Preserve its decimal digits beyond JS safe integers.
  const invoice = JSON.parse((await upstream.text()).replace(/("invoiceId"\s*:\s*)([0-9]+)(?=\s*[,}])/g,'$1"$2"'));
  if (!confirmed(data.invoice, data.purchase, order, invoice)) return reject();
  const claimed = await env.DB.prepare('UPDATE store_orders SET invoice=?,purchase=? WHERE order_id=? AND (invoice IS NULL OR (invoice=? AND purchase=?)) RETURNING amount')
    .bind(data.invoice,data.purchase,data.order,data.invoice,data.purchase).first<{ amount: number }>();
  if (!claimed) return reject();
  return reply({ receipt: data.invoice, amount: claimed.amount, sku });
}

export default {
  async fetch(request: Request, env: StoreEnv) {
    try { return await handle(request, env); } catch { return reject(); }
  },
};
