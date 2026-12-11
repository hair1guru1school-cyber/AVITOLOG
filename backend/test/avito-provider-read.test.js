'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const test = require('node:test');
const SECRET = 'test-only-relay-secret-with-more-than32characters';
const POISON = 'PRIVATE-provider-token-chat-body-never-log';
const DOMAIN = 'avito-provider-read:v1:';
const ENDPOINT = 'https://avitoboss.online/integrations/avito-accounts/provider-read.php';
const load = () => import('../../supabase/functions/_shared/avito-provider-read.mjs');
const aad = (direction, box) => DOMAIN + direction + '\n' + box.ts + '\n' + box.nonce;
const proof = (direction, box) => crypto.createHmac('sha256', SECRET).update(aad(direction, box) + '\n' + box.iv + '\n' + box.tag + '\n' + box.ciphertext).digest('hex');
const key = direction => crypto.createHash('sha256').update(DOMAIN + direction + ':' + SECRET).digest();
function decrypt(box) {
  assert.equal(box.proof, proof('request', box));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key('request'), Buffer.from(box.iv, 'base64'));
  decipher.setAAD(Buffer.from(aad('request', box))); decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.ciphertext, 'base64')), decipher.final()]).toString());
}
function responseBox(request, options = {}) {
  const box = { v: 1, ts: request.ts, nonce: options.nonce || request.nonce };
  const iv = Buffer.alloc(12, 5), cipher = crypto.createCipheriv('aes-256-gcm', key('response'), iv);
  cipher.setAAD(Buffer.from(aad('response', box)));
  const metadata = { status: options.status || 200, content_type: options.type === undefined ? 'application/json' : options.type };
  const raw = options.raw === undefined ? Buffer.from(JSON.stringify({ value: POISON })) : options.raw;
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(JSON.stringify(metadata) + '\n'), raw])), cipher.final()]);
  Object.assign(box, { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: encrypted.toString('base64') });
  box.proof = proof('response', box);
  return box;
}
function harness(options = {}) {
  const calls = [], logs = [];
  return {
    calls, logs,
    options: { relaySecret: SECRET, preferDirectAccounts: false, onDiagnostic: record => logs.push(record), fetch: async (input, init) => {
      calls.push({ input, init });
      if (input !== ENDPOINT) return 'fallback';
      const box = JSON.parse(init.body), payload = decrypt(box);
      calls.at(-1).payload = payload;
      if (options.send) return options.send(box, init, payload);
      return new Response(JSON.stringify(responseBox(box, options)), { headers: { 'content-type': 'application/json' } });
    } }
  };
}
const auth = { Authorization: 'Bearer ' + POISON };

test('encrypted REG read preserves exact provider status/body/content type without exposing bearer in the outer request', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness({ status: 401, type: 'application/problem+json' });
  const response = await createAvitoProviderReadFetch(h.options)('https://api.avito.ru/core/v1/accounts/self', { headers: auth, redirect: 'error' });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('content-type'), 'application/problem+json');
  assert.deepEqual(await response.json(), { value: POISON });
  const call = h.calls[0];
  assert.equal(call.input, ENDPOINT); assert.equal(call.init.method, 'POST'); assert.equal(call.init.redirect, 'error'); assert.equal(call.init.credentials, 'omit');
  assert.equal(new Headers(call.init.headers).has('authorization'), false);
  assert.equal(call.init.body.includes(POISON), false);
  assert.deepEqual(Object.keys(call.payload).sort(), ['authorization', 'body', 'deadline', 'method', 'path']);
  assert.equal(call.payload.authorization, 'Bearer ' + POISON);
  assert.equal(call.payload.path, '/core/v1/accounts/self');
  assert.equal(JSON.stringify(h.logs).includes(POISON), false);
});

test('exact REG read allowlist includes current wallet/listings/tariff/messages, CPA and stats; readonly POST body stays encrypted', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness(), fetch = createAvitoProviderReadFetch(h.options);
  const routes = [
    '/core/v1/accounts/123/balance/', '/core/v1/items?page=1&per_page=99&status=active', '/tariff/info/1',
    '/messenger/v3/accounts/123/chats/chat%3A123/messages/?limit=50&offset=0'
  ];
  for (const route of routes) { const response = await fetch('https://api.avito.ru' + route, { headers: auth }); await response.text(); assert.equal(h.calls.at(-1).payload.path, route); }
  for (const route of ['/cpa/v3/balanceInfo', '/stats/v2/accounts/123/items']) {
    const body = route.startsWith('/cpa/') ? '{}' : '{"dateFrom":"2026-10-20","dateTo":"2026-10-21","grouping":"day","limit":1000,"offset":0,"metrics":["views"]}';
    await fetch('https://api.avito.ru' + route, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body });
    assert.equal(h.calls.at(-1).payload.body, body);
    assert.equal(h.calls.at(-1).payload.method, 'POST');
    assert.equal(h.calls.at(-1).init.body.includes('dateFrom'), false);
  }
  assert.equal(h.calls.length, 6);
});

const CHAT_LIST = 'https://api.avito.ru/messenger/v2/accounts/123/chats?limit=50&offset=0&chat_types=u2i%2Cu2u';
test('non-JSON direct statistics quota refusal is not retried through another route', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const body = JSON.stringify({ dateFrom: '2026-10-26', dateTo: '2026-11-25', grouping: 'day', limit: 1000, offset: 0, metrics: ['views'] });
  const h = harness({ raw: Buffer.from('{"result":{"groupings":[]}}') }), relay = h.options.fetch;
  h.options.preferDirectAccounts = true;
  h.options.fetch = async (url, init) => {
    if (url !== ENDPOINT) { h.calls.push({ input: url }); return new Response('<html>edge refusal</html>', { status: 429, headers: { 'content-type': 'text/html' } }); }
    return relay(url, init);
  };
  const result = await createAvitoProviderReadFetch(h.options)('https://api.avito.ru/stats/v2/accounts/123/items', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body });
  assert.equal(result.status, 429); assert.equal(h.calls.length, 1);
});
test('JSON Avito statistics 429 remains authoritative and is not retried through REG', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const body = JSON.stringify({ dateFrom: '2026-10-26', dateTo: '2026-11-25', grouping: 'day', limit: 1000, offset: 0, metrics: ['views'] });
  let calls = 0;
  const fetch = createAvitoProviderReadFetch({ relaySecret: SECRET, fetch: async () => { calls++; return new Response('{"error":"rate_limit"}', { status: 429, headers: { 'content-type': 'application/json' } }); } });
  assert.equal((await fetch('https://api.avito.ru/stats/v2/accounts/123/items', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body })).status, 429);
  assert.equal(calls, 1);
});
test('account metrics read directly with the same token and bounded exact read bodies; provider errors remain authoritative', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const stats = JSON.stringify({ dateFrom: '2026-09-10', dateTo: '2026-12-11', grouping: 'day', limit: 1000, offset: 0, metrics: ['views', 'contacts', 'favorites', 'spending'] });
  for (const [route, method, body] of [
    ['/core/v1/accounts/self', 'GET'], ['/core/v1/accounts/123/balance/', 'GET'], ['/tariff/info/1', 'GET'],
    ['/core/v1/items?page=1&per_page=99&status=active', 'GET'], ['/cpa/v3/balanceInfo', 'POST', '{}'],
    ['/stats/v2/accounts/123/items', 'POST', stats]
  ]) {
    const calls = [], fetch = createAvitoProviderReadFetch({ relaySecret: SECRET, fetch: async (url, init) => { calls.push({ url, init }); return new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }); } });
    const result = await fetch('https://api.avito.ru' + route, { method, headers: { ...auth, 'Content-Type': 'application/json' }, body });
    assert.equal(result.status, 200); assert.equal(calls.length, 1); assert.equal(calls[0].url, 'https://api.avito.ru' + route);
    assert.equal(calls[0].init.body, body); assert.equal(new Headers(calls[0].init.headers).get('authorization'), auth.Authorization);
    assert.equal(calls[0].init.redirect, 'error'); assert.equal(calls[0].init.credentials, 'omit');
  }
  for (const status of [401, 403, 429]) {
    let calls = 0;
    const response = await createAvitoProviderReadFetch({ relaySecret: SECRET, fetch: async () => { calls++; return new Response('{}', { status }); } })('https://api.avito.ru/core/v1/accounts/self', { headers: auth });
    assert.equal(response.status, status); assert.equal(calls, 1);
  }
});

test('direct account read transport failures retain the encrypted fallback, but invalid statistics bodies cannot go directly to Avito', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness(), original = h.options.fetch; h.options.preferDirectAccounts = true;
  h.options.fetch = async (url, init) => { if (url !== ENDPOINT) { h.calls.push({ input: url }); throw new TypeError('network'); } return original(url, init); };
  const response = await createAvitoProviderReadFetch(h.options)('https://api.avito.ru/core/v1/accounts/self', { headers: auth });
  assert.equal(response.status, 200); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].input, ENDPOINT);
  for (const body of ['{}', '{"url":"https://evil.invalid"}', JSON.stringify({ dateFrom: '2026-01-01', dateTo: '2026-11-04', grouping: 'day', limit: 1000, offset: 0, metrics: ['views'] }), JSON.stringify({ dateFrom: '2026-11-01', dateTo: '2026-11-04', grouping: 'day', limit: 1000, offset: 0, metrics: ['unknown'] })]) {
    const invalid = harness(); invalid.options.preferDirectAccounts = true;
    await createAvitoProviderReadFetch(invalid.options)('https://api.avito.ru/stats/v2/accounts/123/items', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body });
    assert.equal(invalid.calls.length, 1); assert.equal(invalid.calls[0].input, ENDPOINT);
  }
});

test('chat lists use a bounded direct read with exact authorization and pagination, preserving HTTP errors', async () => {
  const { createAvitoProviderReadFetch } = await load();
  for (const status of [200, 401, 429, 503]) {
    const calls = [], fetch = createAvitoProviderReadFetch({ relaySecret: SECRET, fetch: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ chats: [] }), { status, headers: { 'content-type': 'application/json' } });
    } });
    const response = await fetch(CHAT_LIST, { headers: auth });
    assert.equal(response.status, status); assert.deepEqual(await response.json(), { chats: [] });
    assert.equal(calls.length, 1); assert.equal(calls[0].url, CHAT_LIST);
    assert.equal(new Headers(calls[0].init.headers).get('authorization'), auth.Authorization);
    assert.equal(calls[0].init.method, 'GET'); assert.equal(calls[0].init.redirect, 'error');
    assert.equal(calls[0].init.credentials, 'omit'); assert.ok(calls[0].init.signal instanceof AbortSignal);
  }
});

test('failed direct chat transport or oversized body falls back to the existing encrypted REG read', async () => {
  const { createAvitoProviderReadFetch } = await load();
  for (const failure of ['transport', 'body']) {
    const h = harness(), relay = h.options.fetch;
    h.options.fetch = async (url, init) => {
      if (url === ENDPOINT) return relay(url, init);
      h.calls.push({ input: url, init });
      if (failure === 'transport') throw new TypeError('network');
      return new Response('too big', { headers: { 'content-length': '1048577' } });
    };
    const response = await createAvitoProviderReadFetch(h.options)(CHAT_LIST, { headers: auth });
    assert.deepEqual(await response.json(), { value: POISON });
    assert.equal(h.calls.length, 2); assert.equal(h.calls[0].input, CHAT_LIST);
    assert.equal(h.calls[1].input, ENDPOINT);
    assert.equal(h.calls[1].payload.path, new URL(CHAT_LIST).pathname + new URL(CHAT_LIST).search);
    assert.equal(h.calls[1].init.body.includes(POISON), false);
  }
});

test('caller cancellation during direct chat read never starts the relay fallback', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const controller = new AbortController(), calls = [];
  const fetch = createAvitoProviderReadFetch({ relaySecret: SECRET, fetch: (url, init) => {
    calls.push(url);
    return new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
  } });
  const pending = fetch(CHAT_LIST, { headers: auth, signal: controller.signal });
  controller.abort(new DOMException('cancelled', 'AbortError'));
  await assert.rejects(pending, error => error.name === 'AbortError');
  assert.deepEqual(calls, [CHAT_LIST]);
});

test('270-day per-item statistics use the encrypted read route without changing the body or exposing account IDs', async () => {
  const { createAvitoProviderReadFetch } = await load(), h = harness();
  const body = JSON.stringify({ itemIds: [1234, 5678], dateFrom: '2026-01-28', dateTo: '2026-10-24', fields: ['uniqContacts', 'uniqViews', 'uniqFavorites'], periodGrouping: 'month' });
  const response = await createAvitoProviderReadFetch(h.options)('https://api.avito.ru/stats/v1/accounts/123/items', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body });
  await response.text();
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].input, ENDPOINT);
  assert.equal(h.calls[0].payload.path, '/stats/v1/accounts/123/items'); assert.equal(h.calls[0].payload.body, body);
  for (const privateValue of ['uniqContacts', 'periodGrouping', '2026-01-28', POISON]) assert.equal(h.calls[0].init.body.includes(privateValue), false);
  assert.equal(JSON.stringify(h.logs).includes(POISON), false);
});

test('PHP statistics v1 allows only bounded monthly history or thirty daily rows, preserving the old v2 shape', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../deploy/host0-avito/provider-read.php'), 'utf8');
  assert.match(source, /\$statisticsV1 = strpos\(\$path, '\/stats\/v1\/'\) === 0;/);
  assert.ok(source.includes("$bodyKeys !== ['dateFrom', 'dateTo', 'fields', 'itemIds', 'periodGrouping']"));
  assert.ok(source.includes("!in_array($body->periodGrouping, ['month', 'day'], true)"));
  assert.ok(source.includes("$body->fields !== ['uniqContacts', 'uniqViews', 'uniqFavorites']"));
  assert.match(source, /is_array\(\$body->itemIds\)/); assert.match(source, /count\(\$body->itemIds\) < 1/); assert.match(source, /count\(\$body->itemIds\) > 200/);
  assert.match(source, /count\(array_unique\(\$body->itemIds, SORT_REGULAR\)\) !== count\(\$body->itemIds\)/);
  assert.match(source, /foreach \(\$body->itemIds as \$item\) if \(!is_int\(\$item\) \|\| \$item <= 0 \|\| \$item > 9007199254740991\) return false;/);
  assert.ok(source.includes("$bodyKeys !== ['dateFrom', 'dateTo', 'grouping', 'limit', 'metrics', 'offset']"));
  assert.ok(source.includes("$body->grouping !== 'day' || $body->limit !== 1000 || $body->offset !== 0"));
  assert.match(source, /checkdate\(\(int\) \$match\[2\], \(int\) \$match\[3\], \(int\) \$match\[1\]\)/);
  assert.ok(source.includes("$to >= $from && $to - $from <= ($statisticsV1 ? ($body->periodGrouping === 'day' ? 29 : 269) : 92) * 86400"));
  const commonValidation = source.slice(source.indexOf("foreach ([$body->dateFrom, $body->dateTo]"), source.indexOf('function providerGuard'));
  assert.ok(commonValidation.includes("'T00:00:00Z'"));
});

test('listing pagination through page 1011 uses REG and matches the bounded PHP allowlist exactly', async () => {
  const { createAvitoProviderReadFetch } = await load(), h = harness(), fetch = createAvitoProviderReadFetch(h.options);
  const source = fs.readFileSync(path.join(__dirname, '../../deploy/host0-avito/provider-read.php'), 'utf8');
  const matched = source.match(/if \(\$path === '\/core\/v1\/items'\) return preg_match\('~([^']+)~D', \$query\) === 1;/);
  assert.ok(matched, 'Isolated PHP listing allowlist must remain explicit');
  const phpPattern = new RegExp(matched[1]);
  for (const page of [1, 20, 21, 99, 100, 999, 1000, 1009, 1010, 1011]) {
    const query = 'page=' + page + '&per_page=99&status=active', route = '/core/v1/items?' + query;
    assert.equal(phpPattern.test(query), true);
    const response = await fetch('https://api.avito.ru' + route, { headers: auth }); await response.text();
    assert.equal(h.calls.at(-1).input, ENDPOINT); assert.equal(h.calls.at(-1).payload.path, route);
  }
  for (const query of ['page=0&per_page=99&status=active', 'page=01&per_page=99&status=active', 'page=1012&per_page=99&status=active', 'page=10000&per_page=99&status=active', 'page=21&per_page=100&status=active', 'page=21&per_page=99&status=old', 'page=21&per_page=99&status=active&extra=1']) {
    assert.equal(phpPattern.test(query), false, query);
    assert.equal(await fetch('https://api.avito.ru/core/v1/items?' + query, { headers: auth }), 'fallback');
    assert.notEqual(h.calls.at(-1).input, ENDPOINT);
  }
});

test('other hosts, methods, token grants, sends, mark-read, ambiguous paths and queries delegate unchanged', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness(), fetch = createAvitoProviderReadFetch(h.options);
  const cases = [
    ['https://supabase.invalid/rest/v1/accounts', 'GET'], ['http://api.avito.ru/core/v1/accounts/self', 'GET'],
    ['https://api.avito.ru:444/core/v1/accounts/self', 'GET'], ['https://api.avito.ru.evil.invalid/core/v1/accounts/self', 'GET'],
    ['https://api.avito.ru/token', 'POST'], ['https://api.avito.ru/messenger/v1/accounts/1/chats/2/messages', 'POST'],
    ['https://api.avito.ru/messenger/v1/accounts/1/chats/2/read', 'POST'], ['https://api.avito.ru/core/v1/accounts/self', 'HEAD'],
    ['https://api.avito.ru/core/v1/accounts/self?url=https://evil.invalid', 'GET'], ['https://api.avito.ru/core/v1/items?page=1&per_page=99&status=active&host=evil', 'GET'],
    ['https://api.avito.ru/messenger/v3/accounts/123/chats/a%2Fb/messages/?limit=50&offset=0', 'GET'],
    ['https://api.avito.ru/messenger/v3/accounts/123/chats/%252F/messages/?limit=50&offset=0', 'GET'],
    ['https://api.avito.ru/stats/v2/accounts/01/items', 'POST']
  ];
  for (const [url, method] of cases) {
    const init = { method, headers: auth };
    assert.equal(await fetch(url, init), 'fallback');
    assert.equal(h.calls.at(-1).input, url); assert.equal(h.calls.at(-1).init, init);
  }
});

test('response nonce substitution, HMAC/ciphertext tampering, bad metadata and oversized bodies fail closed without retries', async () => {
  const { createAvitoProviderReadFetch } = await load();
  for (const condition of ['nonce', 'proof', 'ciphertext', 'redirect', 'metadata', 'body']) {
    const h = harness({ send: box => {
      const value = responseBox(box, condition === 'nonce' ? { nonce: 'f'.repeat(32) } : condition === 'redirect' ? { status: 302 } : condition === 'metadata' ? { type: 'bad\r\nheader' } : condition === 'body' ? { raw: Buffer.alloc(1048577, 65) } : {});
      if (condition === 'proof') value.proof = '0'.repeat(64);
      if (condition === 'ciphertext') value.ciphertext = 'AAAA';
      return new Response(JSON.stringify(value));
    } });
    await assert.rejects(createAvitoProviderReadFetch(h.options)('https://api.avito.ru/core/v1/accounts/self', { headers: auth }), /Provider read transport unavailable/);
    assert.equal(h.calls.length, 1);
    assert.equal(JSON.stringify(h.logs).includes(POISON), false);
  }
});

test('outer transport HTTP/redirect failures, invalid secret and body limits do not retry or silently fall back', async () => {
  const { createAvitoProviderReadFetch } = await load();
  for (const status of [302, 403, 429, 500]) {
    const h = harness({ send: () => new Response('PRIVATE BODY', { status }) });
    await assert.rejects(createAvitoProviderReadFetch(h.options)('https://api.avito.ru/core/v1/accounts/self', { headers: auth }));
    assert.equal(h.calls.length, 1);
  }
  const h = harness();
  await assert.rejects(createAvitoProviderReadFetch({ ...h.options, relaySecret: 'bad' })('https://api.avito.ru/core/v1/accounts/self', { headers: auth }));
  await assert.rejects(createAvitoProviderReadFetch(h.options)('https://api.avito.ru/cpa/v3/balanceInfo', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: 'x'.repeat(16385) }));
  assert.equal(h.calls.length, 0);
});

test('caller abort is honored before invocation and while waiting; never repeats the provider read', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness({ send: (box, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })) });
  const fetch = createAvitoProviderReadFetch(h.options), early = new AbortController(); early.abort();
  await assert.rejects(fetch('https://api.avito.ru/core/v1/accounts/self', { headers: auth, signal: early.signal }), error => error.name === 'AbortError');
  assert.equal(h.calls.length, 0);
  const controller = new AbortController(), pending = fetch('https://api.avito.ru/core/v1/accounts/self', { headers: auth, signal: controller.signal });
  while (!h.calls.length) await new Promise(resolve => setImmediate(resolve));
  controller.abort(new DOMException('test deadline', 'TimeoutError'));
  await assert.rejects(pending, error => error.name === 'TimeoutError');
  assert.equal(h.calls.length, 1);
});

test('raw response limit allows a full 1MiB without double-base64 expansion beyond the 1.5MiB envelope', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness({ raw: Buffer.alloc(1048576, 65), type: 'application/octet-stream' });
  const response = await createAvitoProviderReadFetch(h.options)('https://api.avito.ru/core/v1/accounts/self', { headers: auth });
  assert.equal((await response.arrayBuffer()).byteLength, 1048576);
});

test('PHP source contract pins config, crypto, TLS, private replay/rate/concurrency and bounded budgets without secret logging', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../deploy/host0-avito/provider-read.php'), 'utf8');
  assert.match(source, /getenv\('AVITO_RELAY_CONFIG'\)/); assert.match(source, /\['AVITO_RELAY_SECRET'\]/);
  assert.doesNotMatch(source, /AVITO_TOKEN_ENCRYPTION_KEY|SERVICE_ROLE|CLIENT_SECRET|curl_error\(|error_log\(/);
  assert.match(source, /hash_equals\(providerProof/); assert.match(source, /abs\(\$now - \$box\['ts'\]\) > 60/);
  assert.match(source, /openssl_decrypt\(/); assert.match(source, /openssl_encrypt\(/); assert.match(source, /providerAad\('response'/);
  assert.match(source, /flock\(\$file, LOCK_EX\)/); assert.match(source, /\$state\['count'\] >= 300/); assert.match(source, /isset\(\$state\['nonces'\]\[\$nonce\]\)/);
  assert.match(source, /\$slot < 8/); assert.match(source, /LOCK_EX \| LOCK_NB/);
  assert.match(source, /curl_init\('https:\/\/api\.avito\.ru' \./);
  assert.match(source, /CURLOPT_SSL_VERIFYPEER => true/); assert.match(source, /CURLOPT_SSL_VERIFYHOST => 2/);
  assert.match(source, /CURLOPT_PROXY => ''/); assert.match(source, /CURLOPT_FOLLOWLOCATION => false/);
  assert.match(source, /CURLOPT_PROTOCOLS => CURLPROTO_HTTPS/); assert.match(source, /CURLOPT_ENCODING => 'identity'/);
  assert.match(source, /PROVIDER_RAW_MAX = 1048576/); assert.match(source, /PROVIDER_ENVELOPE_MAX = 1572864/);
  assert.match(source, /\$budget = 4000/); assert.match(source, /\$budget = 8000/); assert.match(source, /35000 : 15000/);
  assert.doesNotMatch(source, /curl_init\(\$|CURLOPT_URL/);
});

test('authorized CPX details, ownership reads and promotion-list POST use the authenticated encrypted relay', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness(), fetch = createAvitoProviderReadFetch(h.options);
  for (const route of ['/cpxpromo/1/getBids/123456789', '/core/v1/accounts/123/items/123456789/']) {
    const response = await fetch('https://api.avito.ru' + route, { headers: auth });
    await response.text(); assert.equal(h.calls.at(-1).input, ENDPOINT); assert.equal(h.calls.at(-1).payload.path, route);
    assert.equal(h.calls.at(-1).payload.body, null);
  }
  const body = JSON.stringify({ itemIDs: [123, 456] });
  await fetch('https://api.avito.ru/cpxpromo/1/getPromotionsByItemIds', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json; charset=utf-8' }, body });
  assert.equal(h.calls.at(-1).payload.body, body);
  assert.equal(h.calls.at(-1).payload.path, '/cpxpromo/1/getPromotionsByItemIds');
  assert.equal(h.calls.at(-1).init.body.includes('itemIDs'), false);
  assert.equal(h.calls.length, 3);
});

test('only the three approved paid CPX operations relay exact typed financial bodies without leaking them', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const h = harness(), fetch = createAvitoProviderReadFetch(h.options);
  const operations = [
    ['/setManual', { itemID: 123456789, actionTypeID: 5, bidPenny: 156001, limitPenny: 250000 }],
    ['/setAuto', { itemID: 123456789, actionTypeID: 1, budgetPenny: 999999, budgetType: '1d' }],
    ['/setAuto', { itemID: 123456789, actionTypeID: 7, budgetPenny: 12345, budgetType: '7d' }],
    ['/setAuto', { itemID: 123456789, actionTypeID: 5, budgetPenny: 100000000000, budgetType: '30d' }],
    ['/remove', { itemID: 123456789 }]
  ];
  for (const [suffix, value] of operations) {
    const body = JSON.stringify(value), path = '/cpxpromo/1' + suffix;
    const response = await fetch('https://api.avito.ru' + path, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body });
    await response.text();
    const call = h.calls.at(-1);
    assert.equal(call.input, ENDPOINT); assert.equal(call.payload.path, path); assert.equal(call.payload.method, 'POST');
    assert.equal(call.payload.body, body); assert.deepEqual(JSON.parse(call.payload.body), value);
    assert.equal(call.init.redirect, 'error'); assert.equal(call.init.credentials, 'omit');
    assert.equal(new Headers(call.init.headers).has('authorization'), false);
    for (const privateValue of [POISON, 'itemID', 'bidPenny', 'budgetPenny', 'limitPenny', '123456789']) assert.equal(call.init.body.includes(privateValue), false, privateValue);
  }
  assert.equal(h.calls.length, operations.length);
  assert.equal(JSON.stringify(h.logs).includes('bidPenny'), false); assert.equal(JSON.stringify(h.logs).includes(POISON), false);
});

test('invalid CPX money, billing targets, periods, identifiers and extra properties fail before any network egress', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const manual = { itemID: 123, actionTypeID: 5, bidPenny: 1500, limitPenny: 10000 };
  const auto = { itemID: 123, actionTypeID: 5, budgetPenny: 20000, budgetType: '7d' };
  const cases = [];
  for (const name of ['bidPenny', 'limitPenny']) for (const value of [0, -1, 1.5, '1500', null, true, 100000000001, 9007199254740992]) cases.push(['/setManual', { ...manual, [name]: value }]);
  for (const value of [0, -1, 0.5, '20000', null, false, 100000000001]) cases.push(['/setAuto', { ...auto, budgetPenny: value }]);
  for (const value of [0, -1, 1.5, '123', null, true, 9007199254740992]) {
    cases.push(['/setManual', { ...manual, itemID: value }], ['/setAuto', { ...auto, itemID: value }], ['/remove', { itemID: value }]);
  }
  for (const value of [0, 2, '5', null, true]) cases.push(['/setManual', { ...manual, actionTypeID: value }], ['/setAuto', { ...auto, actionTypeID: value }]);
  for (const value of ['1D', '30', 'month', 7, null, true]) cases.push(['/setAuto', { ...auto, budgetType: value }]);
  cases.push(['/setManual', { ...manual, force: true }], ['/setAuto', { ...auto, price: 1 }], ['/remove', { itemID: 123, bidPenny: 100 }], ['/remove', {}]);
  const missing = { ...manual }; delete missing.limitPenny; cases.push(['/setManual', missing]);
  for (const [suffix, value] of cases) {
    const h = harness();
    await assert.rejects(createAvitoProviderReadFetch(h.options)('https://api.avito.ru/cpxpromo/1' + suffix, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(value) }), /Provider read transport unavailable/, suffix + JSON.stringify(value));
    assert.equal(h.calls.length, 0, suffix + JSON.stringify(value));
  }
});

test('CPX body parser rejects arrays, malformed JSON, wrong MIME, excessive size and invalid bulk IDs before sending', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const cases = [
    ['/remove', '[]', 'application/json'], ['/remove', 'null', 'application/json'], ['/remove', '{bad', 'application/json'],
    ['/remove', '{"itemID":123}', 'text/plain'], ['/remove', ' '.repeat(16385), 'application/json'],
    ['/getPromotionsByItemIds', JSON.stringify({ itemIDs: [] }), 'application/json'],
    ['/getPromotionsByItemIds', JSON.stringify({ itemIDs: [1, 1] }), 'application/json'],
    ['/getPromotionsByItemIds', JSON.stringify({ itemIDs: Array.from({ length: 201 }, (_, index) => index + 1) }), 'application/json'],
    ['/getPromotionsByItemIds', JSON.stringify({ itemIDs: [1, '2'] }), 'application/json'],
    ['/getPromotionsByItemIds', JSON.stringify({ itemIDs: [1, -2] }), 'application/json'],
    ['/getPromotionsByItemIds', JSON.stringify({ itemIDs: [1], extra: true }), 'application/json']
  ];
  for (const [suffix, body, type] of cases) {
    const h = harness();
    await assert.rejects(createAvitoProviderReadFetch(h.options)('https://api.avito.ru/cpxpromo/1' + suffix, { method: 'POST', headers: { ...auth, 'Content-Type': type }, body }));
    assert.equal(h.calls.length, 0);
  }
});

test('unknown or noncanonical CPX routes never bypass the allowlist through direct transport', async () => {
  const { createAvitoProviderReadFetch } = await load();
  const cases = [
    ['/cpxpromo/1/setManual?extra=1', 'POST'], ['/cpxpromo/1/setManual', 'GET'], ['/cpxpromo/1/setAuto', 'DELETE'],
    ['/cpxpromo/1/unknown', 'POST'], ['/cpxpromo/2/setManual', 'POST'], ['/cpxpromo/1/setManual/', 'POST'],
    ['/cpxpromo/1/getBids/01', 'GET'], ['/cpxpromo/1/getBids/123?extra=1', 'GET'],
    ['/cpxpromo%2F1%2FsetManual', 'POST'], ['/%63pxpromo/1/setManual', 'POST'],
    ['/%2563pxpromo/1/setManual', 'POST'], ['//cpxpromo/1/setManual', 'POST'], ['/CPXPROMO/1/setManual', 'POST']
  ];
  for (const [route, method] of cases) {
    const h = harness();
    await assert.rejects(createAvitoProviderReadFetch(h.options)('https://api.avito.ru' + route, { method, headers: { ...auth, 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: '{"itemID":123,"actionTypeID":5,"bidPenny":1500,"limitPenny":10000}' } : {}) }));
    assert.equal(h.calls.length, 0, method + ' ' + route);
  }
});

test('paid request transport failure, HTTP error, tampered response and caller abort never retry or fall back directly', async () => {
  const { createAvitoProviderReadFetch } = await load();
  for (const failure of ['network', 'http', 'tamper', 'abort']) {
    const controller = new AbortController();
    const h = harness({ send: (box, init) => {
      if (failure === 'network') throw new TypeError('private provider network details');
      if (failure === 'http') return new Response('unconfirmed', { status: 503 });
      if (failure === 'tamper') { const reply = responseBox(box); reply.proof = '0'.repeat(64); return new Response(JSON.stringify(reply)); }
      return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
    } });
    const pending = createAvitoProviderReadFetch(h.options)('https://api.avito.ru/cpxpromo/1/setManual', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{"itemID":123,"actionTypeID":5,"bidPenny":1500,"limitPenny":10000}', signal: controller.signal });
    if (failure === 'abort') { while (!h.calls.length) await new Promise(resolve => setImmediate(resolve)); controller.abort(); }
    await assert.rejects(pending);
    assert.equal(h.calls.length, 1, failure); assert.equal(h.calls[0].input, ENDPOINT);
    assert.equal(JSON.stringify(h.logs).includes('private'), false); assert.equal(JSON.stringify(h.logs).includes('bidPenny'), false);
  }
});

test('PHP CPX allowlist mirrors the exact paid paths, billing targets, integer money bounds and no-retry transport', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../deploy/host0-avito/provider-read.php'), 'utf8');
  assert.match(source, /\^\/cpxpromo\/1\/getBids\//);
  assert.match(source, /\/cpxpromo\/1\/getPromotionsByItemIds/);
  for (const operation of ['setManual', 'setAuto', 'remove']) assert.match(source, new RegExp('/cpxpromo/1/' + operation));
  assert.match(source, /\$keys === \['actionTypeID','bidPenny','itemID','limitPenny'\]/);
  assert.match(source, /\$keys === \['actionTypeID','budgetPenny','budgetType','itemID'\]/);
  assert.match(source, /in_array\(\$body->actionTypeID, \[1, 5, 7\], true\)/);
  assert.match(source, /in_array\(\$body->budgetType, \['1d','7d','30d'\], true\)/);
  for (const key of ['bidPenny', 'limitPenny', 'budgetPenny']) {
    assert.match(source, new RegExp('is_int\\(\\$body->' + key + '\\)'));
    assert.match(source, new RegExp('\\$body->' + key + ' > 0'));
    assert.match(source, new RegExp('\\$body->' + key + ' <= 100000000000'));
  }
  assert.equal((source.match(/curl_exec\(\$curl\)/g) || []).length, 1);
  assert.match(source, /if \(!providerAllowed\(\$payload, \$nowMs\)\) providerReject\(400\)/);
});

