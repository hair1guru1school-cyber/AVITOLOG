'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = process.env.ACCOUNT_STATISTICS_ROOT || path.resolve(__dirname, '../..');
const load = file => import(pathToFileURL(path.join(root, 'supabase/functions/_shared', file)).href);
const NOW = Date.parse('2026-12-11T12:00:00Z');
const ORG = '2d775d05-277d-4955-82cd-f2abfaa25311', ACTOR = 'd1915d6d-2f70-4c75-be95-454dd1b64dce';
const ACCOUNT = '33333333-3333-4333-8333-333333333333', VERSION = '44444444-4444-4444-8444-444444444444';
const SECRET = 'test-provider-secret-not-returned';
const env = { AVITO_ACCOUNTS_ENABLED: '1', AVITO_CLIENT_INVITES_ENABLED: '1', AVITO_CALLBACK_LOGGING_CONFIRMED: 'true', AVITO_CLIENT_ID: 'test-client', AVITO_CLIENT_SECRET: 'test-client-secret', AVITO_PUBLIC_ORIGIN: 'https://avitoboss.online', AVITO_RELAY_SECRET: 'test-relay-secret', AVITO_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'), SUPABASE_URL: 'https://supabase.invalid', SUPABASE_ANON_KEY: 'test-anon', SUPABASE_SERVICE_ROLE_KEY: 'test-service' };
const response = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const period = { dateFrom: '2026-12-09', dateTo: '2026-12-11' };
function providerData(from = period.dateFrom, to = period.dateTo) {
  const groupings = [];
  for (let time = Date.parse(from + 'T00:00:00Z'); time <= Date.parse(to + 'T00:00:00Z'); time += 86400000) groupings.push({ type: 'dates', id: time / 1000, metrics: [{ slug: 'views', value: 4 }, { slug: 'contacts', value: 1 }, { slug: 'favorites', value: 0 }, { slug: 'spending', value: 12345 }] });
  return { result: { dataTotalCount: groupings.length, groupings } };
}
async function harness(source, options = {}) {
  const accounts = await load('avito-accounts-core.mjs'), invites = await load('avito-invites-core.mjs'), oauth = await load('avito-core.mjs');
  const row = { id: ACCOUNT, organization_id: ORG, avito_user_id: '123', display_name: 'Own', status: 'connected', credential_version: source === 'personal' ? VERSION : 1, scopes: options.scopes || ['user:read', 'stats:read'], token_expires_at: new Date(NOW + 3600000).toISOString() };
  const encrypted = source === 'personal' ? await accounts.encryptAccountSecrets({ client_id: 'client-id', client_secret: SECRET, access_token: SECRET }, env.AVITO_TOKEN_ENCRYPTION_KEY, 'avito-personal:1:' + ORG + ':' + ACCOUNT) : await oauth.encryptTokens({ access_token: SECRET, refresh_token: SECRET }, env.AVITO_TOKEN_ENCRYPTION_KEY, 'avito:1:' + ORG + ':' + ACCOUNT);
  const calls = [], reserves = [];
  let role = 'owner';
  const get = async (org, id) => org === ORG && id === ACCOUNT ? { ...row, scopes: row.scopes.slice() } : null;
  const store = source === 'personal' ? { getAccount: get, async getSecrets() { return { credential_version: row.credential_version, encrypted_payload: encrypted }; }, async reserve(...args) { reserves.push(args); return !options.rateLimit && !(options.readLimit && args[2] === 'read'); } } : { get, async secrets() { return { encrypted_tokens: encrypted }; }, async reserve(value) { reserves.push(value); return !options.rateLimit && !(options.readLimit && value.p_action === 'read'); } };
  const fetch = async (input, init) => {
    const url = new URL(input);
    if (url.origin === env.SUPABASE_URL) {
      if (url.pathname === '/auth/v1/user') return new Headers(init.headers).get('authorization') === 'Bearer owner' ? response({ id: ACTOR }) : response({}, 401);
      if (url.pathname === '/rest/v1/organization_members') return response(url.searchParams.get('organization_id') === 'eq.' + ORG ? [{ role }] : []);
      throw Error('Unexpected storage request');
    }
    assert.equal(url.origin, 'https://api.avito.ru'); assert.equal(url.pathname, '/stats/v2/accounts/123/items'); assert.equal(init.method, 'POST'); assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + SECRET);
    calls.push(JSON.parse(init.body));
    if (options.provider) return options.provider({ row, calls, setRole: value => { role = value; } });
    return response(providerData(calls.at(-1).dateFrom, calls.at(-1).dateTo));
  };
  let factory = source === 'personal' ? accounts.createAvitoAccountsHandler : invites.createAvitoInvitesHandler;
  if (process.env.ACCOUNT_STATISTICS_EDGES) {
    const vm = require('node:vm'), fs = require('node:fs');
    const name = source === 'personal' ? 'avito-accounts' : 'avito-invites';
    const globals = { crypto: require('node:crypto').webcrypto, structuredClone, fetch: globalThis.fetch, Request, Response, Headers, URL, URLSearchParams, TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, AbortController, AbortSignal, DOMException, atob, btoa, setTimeout, clearTimeout, setInterval, clearInterval, console: { info() {}, warn() {} }, Deno: { env: { get() {} }, serve() {} } };
    factory = vm.runInNewContext(fs.readFileSync(path.join(process.env.ACCOUNT_STATISTICS_EDGES, name + '.ts'), 'utf8') + '\n' + factory.name, globals);
  }
  const handler = factory({ env, store, fetch, now: () => NOW, statisticsWait: { maxWait: 0 } });
  async function request(value = period, extra = {}) {
    const route = '/api/integrations/' + (source === 'personal' ? 'avito-accounts/accounts' : 'avito-invites/connections') + '/' + ACCOUNT + '/refresh';
    const body = JSON.stringify(await (source === 'personal' ? accounts.sealAccountRequest : invites.sealInviteRequest)({ organization_id: ORG, statistics_period: value, ...extra }, env.AVITO_RELAY_SECRET, route));
    const authorization = 'Bearer owner', timestamp = String(NOW / 1000);
    const signature = await accounts.signAccountRelayRequest({ timestamp, method: 'POST', path: route, body, authorization }, env.AVITO_RELAY_SECRET);
    const result = await handler(new Request('https://edge.invalid' + route, { method: 'POST', headers: { Authorization: authorization, Origin: env.AVITO_PUBLIC_ORIGIN, 'Content-Type': 'application/json', 'x-avito-relay-secret': signature, 'x-avito-relay-timestamp': timestamp }, body }));
    const data = await result.json(); assert.ok(!JSON.stringify(data).includes(SECRET)); return { status: result.status, value: data };
  }
  return { request, row, calls, reserves, setRole: value => { role = value; } };
}
test('strict periods, real calendar dates, Moscow day boundary and 93-day cap', async () => {
  const { accountStatisticsPeriod: validate } = await load('avito-account-statistics.mjs');
  assert.equal(validate(period, NOW).days, 3);
  for (const value of [{ dateFrom: '2026-02-30', dateTo: '2026-03-02' }, { ...period, dateTo: '2026-12-12' }, { ...period, dateFrom: '2026-12-12' }, { ...period, dateFrom: '2026-01-01' }, { ...period, extra: 1 }, null]) assert.throws(() => validate(value, NOW), { code: 'invalid_period' });
  assert.equal(validate({ dateFrom: '2026-12-12', dateTo: '2026-12-12' }, Date.parse('2026-12-11T21:00Z')).days, 1);
});
test('bounded reader coalesces, expires, separates identities and rechecks access', async () => {
  const { createAccountStatisticsReader } = await load('avito-account-statistics.mjs');
  let time = NOW, count = 0, allowed = true;
  const read = createAccountStatisticsReader({ now: () => time });
  const context = { identity: ['actor', 'account', 'version'], guard: async () => { if (!allowed) throw Error('revoked'); }, load: async () => { count++; await new Promise(resolve => setTimeout(resolve, 5)); return { available: true }; } };
  await Promise.all([read(context, period), read(context, period)]); assert.equal(count, 1);
  assert.equal((await read(context, period)).cached, true);
  await read({ ...context, identity: ['other', 'account', 'version'] }, period); assert.equal(count, 2);
  time += 60001; await read(context, period); assert.equal(count, 3);
  allowed = false; await assert.rejects(read(context, period), /revoked/);
});
test('historical admission waits for a shared API slot without sending provider requests', async () => {
  const { reserveStatisticsPeriod } = await load('avito-account-statistics.mjs');
  let calls = 0, waits = 0, guards = 0;
  const busy = () => Object.assign(Error('try_later'), { code: 'try_later', status: 429 });
  await reserveStatisticsPeriod(async () => { if (++calls < 3) throw busy(); }, async () => { guards++; }, { maxWait: 4000, wait: async milliseconds => { assert.equal(milliseconds, 2000); waits++; } });
  assert.equal(calls, 3); assert.equal(waits, 2); assert.equal(guards, 2);
  await assert.rejects(reserveStatisticsPeriod(async () => { throw busy(); }, async () => {}, { maxWait: 0 }), { code: 'try_later' });
  let revoked = false;
  await assert.rejects(reserveStatisticsPeriod(async () => { if (!revoked) throw busy(); }, async () => { if (revoked) throw Error('revoked'); }, { maxWait: 2000, wait: async () => { revoked = true; } }), /revoked/);
});
for (const source of ['personal', 'oauth']) {
  test(source + ' custom period, normalized rubles, null gaps, guarded cache and no overview writes', async () => {
    const h = await harness(source);
    const result = await h.request(); assert.equal(result.status, 200, JSON.stringify(result.value));
    assert.equal(result.value.statistics.dateFrom, period.dateFrom); assert.equal(result.value.statistics.days.length, 3);
    assert.equal(result.value.statistics.totals.views, 12); assert.equal(result.value.statistics.totals.spending, 370.35);
    assert.equal(result.value.statistics.totals.contactsMessenger, null); assert.equal(result.value.overview, undefined);
    assert.equal(h.calls[0].grouping, 'day'); assert.equal(h.calls[0].dateTo, period.dateTo);
    assert.equal((await h.request()).value.cached, true); assert.equal(h.calls.length, 1);
    h.setRole('manager'); assert.equal((await h.request()).status, 403);
  });
  test(source + ' rejects invalid dates/mixed requests without provider calls', async () => {
    const h = await harness(source);
    assert.equal((await h.request({ ...period, dateTo: '2026-12-12' })).status, 400);
    assert.equal((await h.request(period, { statistics_only: true })).status, 400); assert.equal(h.calls.length, 0);
  });
  test(source + ' 93 days use a single provider request, respecting one-per-minute API quota', async () => {
    const h = await harness(source);
    const result = await h.request({ dateFrom: '2026-09-10', dateTo: '2026-12-11' });
    assert.equal(result.status, 200, JSON.stringify(result.value)); assert.equal(h.calls.length, 1);
    assert.equal(result.value.statistics.days.length, 93); assert.equal(result.value.statistics.totals.views, 372);
    assert.equal(h.calls[0].dateFrom, '2026-09-10'); assert.equal(h.calls[0].dateTo, '2026-12-11');
  });
  test(source + ' drops results after credentials change during fetch', async () => {
    const h = await harness(source, { provider({ row }) { row.credential_version = source === 'personal' ? ACCOUNT : 2; return response(providerData()); } });
    assert.equal((await h.request()).status, 409);
  });
  test(source + ' screenshot period works when background read quota is exhausted', async () => {
    const h = await harness(source, { readLimit: true });
    const result = await h.request({ dateFrom: '2026-10-26', dateTo: '2026-12-11' });
    assert.equal(result.status, 200, JSON.stringify(result.value));
    assert.equal(result.value.statistics.days.length, 47); assert.equal(result.value.statistics.totals.views, 188);
    assert.equal(h.calls.length, 1);
    for (const reservation of h.reserves) {
      assert.equal(source === 'personal' ? reservation[2] : reservation.p_action, 'statistics');
      assert.equal(source === 'personal' ? reservation[3] : reservation.p_connection_id, ACCOUNT);
    }
  });
  test(source + ' provider failure not cached and rate limit respected', async () => {
    const h = await harness(source, { provider() { return response({}, 503); } });
    assert.equal((await h.request()).status, 502); assert.equal((await h.request()).status, 502); assert.ok(h.calls.length >= 2);
    const limited = await harness(source, { rateLimit: true }); assert.equal((await limited.request()).status, 429); assert.equal(limited.calls.length, 0);
  });
}
test('OAuth requires statistics scope', async () => {
  const h = await harness('oauth', { scopes: ['user:read'] }); assert.equal((await h.request()).status, 403); assert.equal(h.calls.length, 0);
});
