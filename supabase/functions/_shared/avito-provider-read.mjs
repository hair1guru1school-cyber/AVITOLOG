const PROVIDER_RELAY = 'https://avitoboss.online/integrations/avito-accounts/provider-read.php';
const DOMAIN = 'avito-provider-read:v1:';
const MAX_RESPONSE = 1048576, MAX_ENVELOPE = 1572864;
const encoder = new TextEncoder();
const base64 = bytes => {
  let text = '';
  for (let index = 0; index < bytes.length; index += 8192) text += String.fromCharCode(...bytes.subarray(index, index + 8192));
  return btoa(text);
};
const unbase64 = value => {
  if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new TypeError('Invalid provider envelope');
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
};
const fail = () => new TypeError('Provider read transport unavailable');
const aad = (direction, box) => DOMAIN + direction + '\n' + box.ts + '\n' + box.nonce;
const proofText = (direction, box) => aad(direction, box) + '\n' + box.iv + '\n' + box.tag + '\n' + box.ciphertext;
async function aesKey(secret, direction) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(DOMAIN + direction + ':' + secret));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function proof(secret, direction, box) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(proofText(direction, box)))), byte => byte.toString(16).padStart(2, '0')).join('');
}
async function seal(secret, direction, bytes, ts, nonce) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), box = { v: 1, ts, nonce };
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(aad(direction, box)) }, await aesKey(secret, direction), bytes));
  Object.assign(box, { iv: base64(iv), tag: base64(encrypted.subarray(-16)), ciphertext: base64(encrypted.subarray(0, -16)) });
  box.proof = await proof(secret, direction, box);
  return box;
}
async function open(secret, direction, box, expected, maximum) {
  if (!box || Object.keys(box).sort().join(',') !== 'ciphertext,iv,nonce,proof,tag,ts,v' || box.v !== 1 || box.ts !== expected.ts || box.nonce !== expected.nonce || !/^[a-f0-9]{64}$/.test(box.proof || '')) throw fail();
  const expectedProof = await proof(secret, direction, box);
  let difference = 0;
  for (let index = 0; index < 64; index++) difference |= expectedProof.charCodeAt(index) ^ box.proof.charCodeAt(index);
  if (difference) throw fail();
  const iv = unbase64(box.iv), tag = unbase64(box.tag), ciphertext = unbase64(box.ciphertext);
  if (iv.length !== 12 || tag.length !== 16 || ciphertext.length > maximum) throw fail();
  const combined = new Uint8Array(ciphertext.length + tag.length);
  combined.set(ciphertext); combined.set(tag, ciphertext.length);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(aad(direction, box)) }, await aesKey(secret, direction), combined));
}
function eligible(method, url) {
  if (url.protocol !== 'https:' || url.hostname !== 'api.avito.ru' || url.port || url.username || url.password) return false;
  const path = url.pathname, query = url.search.slice(1), id = '[1-9][0-9]{0,24}';
  if (method === 'POST') return !query && (path === '/cpa/v3/balanceInfo' || /^\/cpxpromo\/1\/(getPromotionsByItemIds|setManual|setAuto|remove)$/.test(path) || new RegExp('^/stats/v[12]/accounts/' + id + '/items$').test(path));
  if (method !== 'GET') return false;
  if (['/core/v1/accounts/self', '/tariff/info/1'].includes(path) || new RegExp('^/core/v1/accounts/' + id + '/balance/$').test(path)) return !query;
  if (new RegExp('^/cpxpromo/1/getBids/' + id + '$').test(path) || new RegExp('^/core/v1/accounts/' + id + '/items/' + id + '/$').test(path)) return !query;
  if (path === '/core/v1/items') return /^page=(?:[1-9][0-9]{0,2}|100[0-9]|101[01])&per_page=99&status=active$/.test(query);
  const page = 'limit=(?:[1-9][0-9]?|100)&offset=(?:0|[1-9][0-9]{0,2}|1000)';
  if (new RegExp('^/messenger/v2/accounts/' + id + '/chats$').test(path)) return new RegExp('^' + page + '&chat_types=u2i%2Cu2u$').test(query);
  const messages = path.match(new RegExp('^/messenger/v3/accounts/' + id + '/chats/([^/]+)/messages/$'));
  if (!messages || !new RegExp('^' + page + '$').test(query)) return false;
  try {
    const chat = decodeURIComponent(messages[1]);
    return Boolean(chat) && encoder.encode(chat).length <= 147 && !/[\p{Cc}\p{Cs}\\/%?#]/u.test(chat) && !['.', '..'].includes(chat) && encodeURIComponent(chat) === messages[1];
  } catch (_) { return false; }
}
async function boundedBytes(response, maximum) {
  if (Number(response.headers.get('content-length')) > maximum) { await response.body?.cancel().catch(() => {}); throw fail(); }
  const chunks = [], reader = response.body?.getReader();
  if (!reader) throw fail();
  let length = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maximum) { await reader.cancel(); throw fail(); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

function directAccountRead(method, url, body) {
  if (method === 'GET') return url.pathname === '/core/v1/accounts/self' || url.pathname === '/core/v1/items' || url.pathname === '/tariff/info/1' || /^\/core\/v1\/accounts\/[1-9][0-9]{0,24}\/balance\/$/.test(url.pathname);
  if (method !== 'POST') return false;
  if (url.pathname === '/cpa/v3/balanceInfo') return body === '{}';
  if (!/^\/stats\/v2\/accounts\/[1-9][0-9]{0,24}\/items$/.test(url.pathname)) return false;
  try {
    const value = JSON.parse(body);
    if (!value || Object.keys(value).sort().join(',') !== 'dateFrom,dateTo,grouping,limit,metrics,offset' || value.grouping !== 'day' || value.limit !== 1000 || value.offset !== 0) return false;
    const dates = [value.dateFrom, value.dateTo];
    if (dates.some(day => typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day)) return false;
    const span = Date.parse(value.dateTo) - Date.parse(value.dateFrom);
    return span >= 0 && span <= 92 * 86400000 && Array.isArray(value.metrics) && value.metrics.length > 0 && value.metrics.length <= 6 && new Set(value.metrics).size === value.metrics.length && value.metrics.every(metric => ['views', 'contacts', 'contactsShowPhone', 'contactsMessenger', 'favorites', 'spending'].includes(metric));
  } catch (_) { return false; }
}

async function tryDirectAccountRead(request, fetchImpl, body) {
  const controller = new AbortController(), abort = () => controller.abort(request.signal.reason);
  request.signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException('Direct account read timed out', 'TimeoutError')), 2000);
  let response;
  try {
    response = await fetchImpl(request.url, { method: request.method, headers: request.headers, ...(body === null ? {} : { body }), signal: controller.signal, redirect: 'error', credentials: 'omit' });
    const bytes = response.body ? await boundedBytes(response, MAX_RESPONSE) : new Uint8Array();
    if (controller.signal.aborted) throw controller.signal.reason;
    return new Response([204, 205, 304].includes(response.status) ? null : bytes, { status: response.status, headers: { 'Content-Type': response.headers.get('content-type') || 'application/octet-stream', 'Content-Length': String(bytes.length) } });
  } catch (_) {
    try { await response?.body?.cancel(); } catch (_) {}
    if (request.signal.aborted) throw request.signal.reason;
    return null;
  } finally { clearTimeout(timer); request.signal.removeEventListener('abort', abort); }
}

export function createAvitoProviderReadFetch(options = {}) {
  const fetchImpl = options.fetch || globalThis.fetch, secret = options.relaySecret;
  const log = (phase, status) => {
    try { options.onDiagnostic?.({ transport: 'reg_read', phase, ...(Number.isInteger(status) && status >= 200 && status <= 599 ? { status } : {}) }); } catch (_) {}
  };
  return async function providerReadFetch(input, init) {
    let url;
    try { url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url); } catch (_) { return fetchImpl(input, init); }
    const method = String(init?.method || input?.method || 'GET').toUpperCase();
    if (!eligible(method, url)) {
      let path = url.pathname;
      try { while (true) { const decoded = decodeURIComponent(path); if (decoded === path) break; path = decoded; } } catch (_) {}
      path = path.replace(/\\/g, '/').replace(/\/+/g, '/');
      if (url.hostname === 'api.avito.ru' && path.toLowerCase().startsWith('/cpxpromo')) throw fail();
      return fetchImpl(input, init);
    }
    const request = new Request(input, init), authorization = request.headers.get('authorization') || '';
    if (!/^Bearer [A-Za-z0-9._~+\/-]+=*$/i.test(authorization) || authorization.length > 4096 || typeof secret !== 'string' || !/^[\x21-\x7e]{32,256}$/.test(secret)) throw fail();
    if (request.signal.aborted) throw request.signal.reason;
    // The chat-list route can stall on the REG hop even while history reads work.
    // A bounded direct GET preserves the same authorization and pagination contract.
    if (method === 'GET' && /^\/messenger\/v2\/accounts\/[1-9][0-9]{0,24}\/chats$/.test(url.pathname)) {
      const directController = new AbortController(), abortDirect = () => directController.abort(request.signal.reason);
      request.signal.addEventListener('abort', abortDirect, { once: true });
      const directTimer = setTimeout(() => directController.abort(new DOMException('Direct chat read timed out', 'TimeoutError')), 4000);
      let directResponse;
      try {
        directResponse = await fetchImpl(request.url, { method: 'GET', headers: request.headers, signal: directController.signal, redirect: 'error', credentials: 'omit' });
        const bytes = await boundedBytes(directResponse, MAX_RESPONSE);
        if (directController.signal.aborted) throw directController.signal.reason;
        return new Response([204, 205, 304].includes(directResponse.status) ? null : bytes, { status: directResponse.status, headers: { 'Content-Type': directResponse.headers.get('content-type') || 'application/octet-stream', 'Content-Length': String(bytes.length) } });
      } catch (_) {
        try { await directResponse?.body?.cancel(); } catch (_) {}
        if (request.signal.aborted) throw request.signal.reason;
      } finally { clearTimeout(directTimer); request.signal.removeEventListener('abort', abortDirect); }
    }
    const controller = new AbortController(), onAbort = () => controller.abort(request.signal.reason);
    request.signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(new DOMException('Provider read timed out', 'TimeoutError')), 35000);
    try {
      let body = null;
      if (method === 'POST') {
        const bytes = await boundedBytes(request, 16384);
        body = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) throw fail();
        // Only these user-approved CPX operations may pass through the Russian relay.
        if (url.pathname.startsWith('/cpxpromo/')) {
          let value; try { value = JSON.parse(body); } catch (_) { throw fail(); }
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail();
          const keys = Object.keys(value).sort().join(','), positive = n => Number.isSafeInteger(n) && n > 0 && n <= 100000000000;
          if (url.pathname.endsWith('/getPromotionsByItemIds')) {
            if (keys !== 'itemIDs' || !Array.isArray(value.itemIDs) || !value.itemIDs.length || value.itemIDs.length > 200 || new Set(value.itemIDs).size !== value.itemIDs.length || value.itemIDs.some(id => !Number.isSafeInteger(id) || id <= 0)) throw fail();
          } else {
            if (!Number.isSafeInteger(value.itemID) || value.itemID <= 0) throw fail();
            if (url.pathname.endsWith('/setManual') && (keys !== 'actionTypeID,bidPenny,itemID,limitPenny' || ![1, 5, 7].includes(value.actionTypeID) || !positive(value.bidPenny) || !positive(value.limitPenny))) throw fail();
            if (url.pathname.endsWith('/setAuto') && (keys !== 'actionTypeID,budgetPenny,budgetType,itemID' || ![1, 5, 7].includes(value.actionTypeID) || !positive(value.budgetPenny) || !['1d', '7d', '30d'].includes(value.budgetType))) throw fail();
            if (url.pathname.endsWith('/remove') && keys !== 'itemID') throw fail();
          }
        }
      }
      // Only validated, read-only account metrics may avoid the slow relay hop.
      if (options.preferDirectAccounts !== false && directAccountRead(method, url, body)) {
        const direct = await tryDirectAccountRead(request, fetchImpl, body);
        if (direct) return direct;
      }
      const ts = Math.floor(Date.now() / 1000), nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
      const box = await seal(secret, 'request', encoder.encode(JSON.stringify({ method, path: url.pathname + url.search, authorization, body, deadline: Date.now() + 35000 })), ts, nonce);
      if (controller.signal.aborted) throw controller.signal.reason;
      log('request');
      const response = await fetchImpl(PROVIDER_RELAY, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(box), signal: controller.signal, redirect: 'error', credentials: 'omit' });
      if (response.status !== 200) { await response.body?.cancel().catch(() => {}); throw fail(); }
      const encoded = await boundedBytes(response, MAX_ENVELOPE);
      const envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(encoded));
      const bytes = await open(secret, 'response', envelope, { ts, nonce }, MAX_RESPONSE + 1024);
      const split = bytes.indexOf(10);
      if (split < 2 || split > 1024 || bytes.length - split - 1 > MAX_RESPONSE) throw fail();
      const metadata = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, split)));
      if (!metadata || Object.keys(metadata).sort().join(',') !== 'content_type,status' || !Number.isInteger(metadata.status) || metadata.status < 200 || metadata.status > 599 || metadata.status >= 300 && metadata.status < 400 || typeof metadata.content_type !== 'string' || metadata.content_type.length > 256 || /[\r\n\x00]/.test(metadata.content_type)) throw fail();
      const raw = bytes.subarray(split + 1), headers = { 'Content-Type': metadata.content_type || 'application/octet-stream', 'Content-Length': String(raw.length) };
      if (controller.signal.aborted) throw controller.signal.reason;
      log('response', metadata.status);
      return new Response([204, 205, 304].includes(metadata.status) ? null : raw, { status: metadata.status, headers });
    } catch (error) {
      log('failure');
      if (controller.signal.aborted) throw controller.signal.reason;
      throw fail();
    } finally { clearTimeout(timer); request.signal.removeEventListener('abort', onAbort); }
  };
}

