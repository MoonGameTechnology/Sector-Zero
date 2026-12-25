import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import worker, { confirmed, type StoreEnv } from '../cloudflare/rustore';
import { androidPlatform, type NativePort } from '../prototype/src/platform/android';
import { createWebPlatform } from '../prototype/src/platform/web';
import { applyStoreGrant } from '../decisions/storeGrant';
import type { SectorZeroProgress } from '../decisions/sectorZeroProgress';

const order = { order_id: crypto.randomUUID(), app: '3', sku: 'fixture', amount: 17, price: 19, currency: 'RUB', mode: 'sandbox' };
const purchase = crypto.randomUUID();
const invoice = '9007199254740993';
const body = { invoiceId: invoice, appId: 3, purchaseId: purchase, invoiceStatus: 'CONFIRMED',
  acknowledgementState: 'PENDING', order: { orderId: order.order_id, amountCurrent: order.price,
    amountCreate: order.price, currency: order.currency, itemCode: order.sku } };

it('accepts only a confirmed, unacknowledged invoice for this application, order and price', () => {
  const accept = (patch: object) => confirmed(invoice, purchase, order, { code: 'OK', body: { ...body, ...patch } });
  expect(accept({})).toBe(true);
  for (const patch of [{ invoiceStatus: 'PAID' }, { invoiceStatus: 'REFUNDED' }, { refundDate: 'today' },
    { invoiceId: '4' }, { purchaseId: crypto.randomUUID() }, { appId: 47 }, { acknowledgementState: 'ACKNOWLEDGED' }])
    expect(accept(patch)).toBe(false);
  for (const patch of [{ orderId: 'other' }, { amountCurrent: 0 }, { amountCreate: 5 }, { itemCode: 'other' }, { currency: 'USD' }])
    expect(accept({ order: { ...body.order, ...patch } })).toBe(false);
});

it('verifies sandbox orders against the API, keeping exact IDs, proof and grant across retries', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('mobile/rustore/orders.sql', 'utf8'));
  const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1,0,1]), hash: 'SHA-512' }, true, ['sign', 'verify']);
  const env: StoreEnv = {
    DB: { prepare: (sql: string) => ({ bind: (...args: string[]) => ({
      first: () => db.prepare(sql).get(...args), run: () => db.prepare(sql).run(...args),
    }) }) } as unknown as StoreEnv['DB'],
    RUSTORE_MODE: order.mode, RUSTORE_CONSOLE_ID: order.app, RUSTORE_PRODUCT_ID: order.sku,
    RUSTORE_PRICE_MINOR: String(order.price), RUSTORE_CURRENCY: order.currency,
    RUSTORE_SOVEREIGNS: String(order.amount), RUSTORE_KEY_ID: 'fixture',
    RUSTORE_PRIVATE_KEY: Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64'),
  };
  const proof = crypto.randomUUID();
  let id = '';
  const mockApi = vi.fn(async (url: string) => {
    if (url.endsWith('/public/auth/')) return Response.json({ code: 'OK', body: { jwe: 'test', ttl: 120 } });
    if (!url.endsWith('/public/sandbox/v2/invoices/' + invoice)) throw new Error('Unexpected endpoint');
    const response = { code: 'OK', body: { ...body, order: { ...body.order, orderId: id } } };
    return new Response(JSON.stringify(response).replace('"' + invoice + '"', invoice));
  });
  vi.stubGlobal('fetch', mockApi);
  function post(path: string, data: object) {
    const payload = JSON.stringify({ proof, mode: order.mode, sku: order.sku, ...data });
    return worker.fetch(new Request('https://fixture.invalid/' + path, { method: 'POST', body: payload,
      headers: { 'Content-Type': 'application/json', 'Content-Length': String(payload.length) } }), env);
  }
  try {
    expect((await post('offer', { price: 1, currency: order.currency })).ok).toBe(false);
    expect(mockApi).not.toHaveBeenCalled();
    const offer = await (await post('offer', { price: order.price, currency: order.currency })).json();
    id = offer.order;
    expect(offer.amount).toBe(order.amount);
    const request = { invoice, purchase, order: id, amount: 999 };
    expect((await post('verify', { ...request, mode: 'production' })).ok).toBe(false);
    expect((await post('verify', { ...request, proof: crypto.randomUUID() })).ok).toBe(false);
    let profile = { sovereigns: 2 } as SectorZeroProgress;
    env.RUSTORE_SOVEREIGNS = '50';
    for (let i = 0; i < 2; i++) {
      const result = await (await post('verify', request)).json();
      expect(result).toEqual({ receipt: invoice, amount: order.amount, sku: order.sku });
      profile = applyStoreGrant(profile, result.receipt, result.amount)!;
      expect(profile.sovereigns).toBe(2 + order.amount);
    }
    expect(applyStoreGrant(profile, '0', 1)).toBeNull();
    expect(applyStoreGrant(profile, '3', -1)).toBeNull();
    expect(db.prepare('SELECT COUNT(*) AS n FROM store_orders WHERE invoice IS NOT NULL').get()?.n).toBe(1);
  } finally {
    vi.unstubAllGlobals();
    db.close();
  }
});

it('serializes modal operations, ignores mismatches and resumes on timeout', async () => {
  vi.useFakeTimers();
  try {
    const port: NativePort = { onmessage: null, postMessage(text) {
      const { id, op } = JSON.parse(text);
      if (op === 'capabilities') this.onmessage!({ data: JSON.stringify({ id, status: 'ok', ads: true, sku: order.sku }) });
      else if (op === 'buy') this.onmessage!({ data: JSON.stringify({ id, status: 'ok', sku: 'other', receipt: invoice, amount: 17 }) });
      else this.onmessage!({ data: JSON.stringify({ id: id - 1, status: 'ok' }) });
    } };
    const player = await androidPlatform(createWebPlatform(), port);
    const events: boolean[] = [];
    player.onPlatformPause?.(v => events.push(v));
    const ad = player.ads.showRewardedAd({ placement: 'shop.sovereigns' });
    expect(await player.iap.purchase(order.sku)).toEqual({ status: 'unavailable' });
    await vi.advanceTimersByTimeAsync(180001);
    expect(await ad).toEqual({ status: 'unavailable' });
    expect(await player.iap.purchase(order.sku)).toEqual({ status: 'unavailable' });
    expect(events).toEqual([true, false, true, false]);
  } finally { vi.useRealTimers(); }
});
