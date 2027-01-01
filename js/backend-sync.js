(function () {
  'use strict';
  if (!window.AVITOLOG_BACKEND_MODE) return;

  var cfg = window.AVITOLOG_SUPABASE || {};
  var coreKeys = {
    avitolog_clients: true, avitolog_projects: true, crm_tasks_v1: true,
    avitolog_clients_sasha: true, avitolog_projects_sasha: true, crm_tasks_v1_sasha: true
  };
  var coreEnabled = false;
  var financeEnabled = false;
  var contentEnabled = false;
  var timers = {};
  var pendingWrites = {};
  var writeInFlight = {};
  var writeInFlightTasks = {};
  var statePatchLocks = {};
  var confirmedProjectSnapshots = {};
  var appliedRevisions = {};
  var statusEl;
  var persistentSessionKey = 'avitolog_backend_session_v1';
  var serverOnlyMode = !!window.AVITOLOG_BACKEND_SERVER_ONLY;
  var pullTimer = null;
  var lastLocalWriteAt = 0;
  var initialSyncReady = !serverOnlyMode;
  var finishInitialRead;
  var initialReadDone = new Promise(function (resolve) { finishInitialRead = resolve; });
  var currentPull = null;
  var currentPullScope = '';
  var refreshPromise = null;
  var authWriteTail = Promise.resolve();
  var authRevision = 0;
  var sashaOwnerEditScope = '';
  var sashaOwnerEditRequested = false;
  try { sashaOwnerEditRequested = new URLSearchParams(window.location.search).get('editSasha') === '1'; } catch (editIntentError) {}
  function authCache(action, value) {
    return new Promise(function (resolve) {
      var db, transaction, settled = false, result = null;
      var timer = setTimeout(function () { finish(null); }, 1800);
      function finish(answer) {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (answer === null && transaction) { try { transaction.abort(); } catch (error) {} }
        if (db) { try { db.close(); } catch (error) {} }
        resolve(answer);
      }
      try {
        if (!window.indexedDB) return finish(null);
        var open = window.indexedDB.open('avitolog_backend_auth', 1);
        open.onupgradeneeded = function () { open.result.createObjectStore('session'); };
        open.onerror = open.onblocked = function () { finish(null); };
        open.onsuccess = function () {
          db = open.result;
          if (settled) { db.close(); return; }
          try {
            transaction = db.transaction('session', action === 'read' ? 'readonly' : 'readwrite');
            var store = transaction.objectStore('session');
            var request = action === 'read' || action === 'invalidate' ? store.get('current') : store.put(value, 'current');
            request.onsuccess = function () {
              result = request.result;
              if (action === 'invalidate' && result && result.access_token === value.access_token && String(result.refresh_token || '') === String(value.refresh_token || '')) store.put(null, 'current');
            };
            transaction.oncomplete = function () { finish(action === 'read' ? result : true); };
            transaction.onerror = transaction.onabort = function () { finish(null); };
          } catch (error) { finish(null); }
        };
      } catch (error) { finish(null); }
    });
  }
  if (serverOnlyMode) window.AVITOLOG_BACKEND_INITIAL_SYNC_READY = false;
  var DIRTY_RETRY_TTL_MS = 14 * 24 * 60 * 60 * 1000;
  var DIRTY_QUEUE_KEY = 'avitolog_backend_dirty_keys_v1';
  var PENDING_PAYLOAD_PREFIX = 'avitolog_backend_pending_payload_';
  function tokenUserId(accessToken) {
    try {
      var encoded = String(accessToken || '').split('.')[1] || '';
      encoded = encoded.replace(/-/g, '+').replace(/_/g, '/');
      while (encoded.length % 4) encoded += '=';
      var uid = String(JSON.parse(atob(encoded)).sub || '').toLowerCase();
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(uid)) return uid;
    } catch (e) {}
    return '';
  }
  function backendIdentity() {
    var data = sessionData();
    return { id: tokenUserId(data && data.access_token), email: String((data && data.email) || '').trim().toLowerCase() };
  }
  window.__avitologBackendIdentity = backendIdentity;
  window.__avitologBackendCachedViewScope = function () {
    if (!serverOnlyMode) return '';
    var data = sessionData(), uid = backendIdentity().id;
    var profile = window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'sasha' : 'fil';
    var org = cfg.profileOrganizations && cfg.profileOrganizations[profile];
    if (!uid || !org || !data || jwtExpiry(data.access_token) <= Math.floor(Date.now() / 1000)) return '';
    return String(cfg.url || '') + '|' + uid + '|' + profile + '|' + org;
  };
  function pendingWriteScope() {
    if (!serverOnlyMode) return '';
    var uid = backendIdentity().id;
    return uid ? uid + '_' + (window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'sasha' : 'fil') : '';
  }
  function dirtyQueueKey() {
    return DIRTY_QUEUE_KEY + (serverOnlyMode ? '_v2_' + pendingWriteScope() : '');
  }
  function pendingPayloadPrefix() {
    return PENDING_PAYLOAD_PREFIX + (serverOnlyMode ? 'v2_' + pendingWriteScope() + '_' : '');
  }
  function pendingWriteMatchesScope(pending) {
    return !serverOnlyMode || !!(pending && pending.scope && pending.scope === pendingWriteScope());
  }
  function assertPendingWriteScope(scope, accessToken) {
    if (!scope) return;
    var tokenScope = tokenUserId(accessToken) + '_' + (window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'sasha' : 'fil');
    if (scope !== pendingWriteScope() || scope !== tokenScope) throw new Error('Account changed; the unsaved draft is retained');
  }
  function revisionSignatureStorageKey() {
    return 'avitolog_backend_revision_signature_' + (window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'sasha' : 'fil');
  }
  function dirtyStorageKey(key) {
    return 'avitolog_backend_dirty_' + (serverOnlyMode ? 'v2_' + pendingWriteScope() + '_' : '') + String(key || '').replace(/[^\w.-]+/g, '_');
  }
  function pendingPayloadKey(key) {
    return pendingPayloadPrefix() + String(key || '').replace(/[^\w.-]+/g, '_');
  }
  function parseStoredJson(raw) {
    try { return JSON.parse(raw || 'null'); } catch (e) { return null; }
  }
  function shadowWriteRaw(key, value) {
    try {
      if (window.__crmShadow && typeof window.__crmShadow.writeLive === 'function') {
        window.__crmShadow.writeLive(String(key), String(value == null ? '' : value));
      }
    } catch (e) {}
  }
  function readShadowLiveAll() {
    return new Promise(function(resolve) {
      try {
        if (!window.__crmShadow || typeof window.__crmShadow.readAllLive !== 'function') return resolve(null);
        window.__crmShadow.readAllLive(function(rows) { resolve(rows || null); });
      } catch (e) { resolve(null); }
    });
  }
  function pendingPayloadFromRaw(key, raw) {
    var data = parseStoredJson(raw);
    if (!data || String(data.key || '') !== String(key || '')) return null;
    if (!pendingWriteMatchesScope(data)) return null;
    var ts = Number(data.ts || 0);
    if (!ts || (Date.now() - ts) > DIRTY_RETRY_TTL_MS) return null;
    return {
      key: String(data.key),
      value: String(data.value == null ? '' : data.value),
      previousValue: String(data.previousValue == null ? '' : data.previousValue),
      scope: String(data.scope || ''),
      ts: ts, cashStartedAt: Number(data.cashStartedAt || ts)
    };
  }
  function readPendingPayloadCached(key, shadowRows) {
    if (serverOnlyMode) {
      var newest = null;
      var pKey = pendingPayloadKey(key);
      var candidates = [];
      try { candidates.push(localStorage.getItem(pKey)); } catch (eLocal) {}
      try { candidates.push(sessionStorage.getItem(pKey)); } catch (eSession) {}
      candidates.push(shadowRows && shadowRows[pKey] && shadowRows[pKey].value);
      candidates.forEach(function(raw) {
        var payload = pendingPayloadFromRaw(key, raw);
        if (payload && (!newest || payload.ts >= newest.ts)) newest = payload;
      });
      return newest;
    }
    var raw = storageGetAny(pendingPayloadKey(key));
    if (!raw && shadowRows && shadowRows[pendingPayloadKey(key)]) {
      raw = String(shadowRows[pendingPayloadKey(key)].value || '');
    }
    return pendingPayloadFromRaw(key, raw);
  }
  async function readPendingPayload(key, shadowRows) {
    var hit = readPendingPayloadCached(key, shadowRows);
    if (hit) return hit;
    var rows = shadowRows || await readShadowLiveAll();
    return readPendingPayloadCached(key, rows);
  }
  function rememberPendingPayload(key, value, previousValue, cashStartedAt) {
    if (!key) return;
    var raw = JSON.stringify({
      key: String(key),
      value: String(value == null ? '' : value),
      previousValue: String(previousValue == null ? '' : previousValue),
      scope: pendingWriteScope(),
      ts: Date.now(), cashStartedAt: Number(cashStartedAt || 0)
    });
    var pKey = pendingPayloadKey(key);
    try { sessionStorage.setItem(pKey, raw); } catch (eSession) {}
    try { localStorage.setItem(pKey, raw); } catch (eLocal) {}
    shadowWriteRaw(pKey, raw);
  }
  function clearPendingPayload(key) {
    var pKey = pendingPayloadKey(key);
    try { sessionStorage.removeItem(pKey); } catch (eSession) {}
    try { localStorage.removeItem(pKey); } catch (eLocal) {}
    shadowWriteRaw(pKey, '');
  }
  function storageGetAny(key) {
    var value = '';
    try { value = localStorage.getItem(key) || ''; } catch (eLocal) {}
    if (!value) { try { value = sessionStorage.getItem(key) || ''; } catch (eSession) {} }
    return value;
  }
  function readDirtyKeys() {
    var out = [];
    var seen = {};
    var rawQueues = [storageGetAny(dirtyQueueKey())];
    if (serverOnlyMode) { try { rawQueues.push(sessionStorage.getItem(dirtyQueueKey())); } catch (eSession) {} }
    rawQueues.forEach(function(raw) {
      try {
        JSON.parse(raw || '[]').forEach(function(key) {
          if (key && !seen[key]) { seen[key] = true; out.push(key); }
        });
      } catch (e) {}
    });
    return out;
  }
  function writeDirtyKeys(keys) {
    var raw = JSON.stringify((keys || []).filter(Boolean));
    try { localStorage.setItem(dirtyQueueKey(), raw); } catch (eLocal) {}
    try { sessionStorage.setItem(dirtyQueueKey(), raw); } catch (eSession) {}
    shadowWriteRaw(dirtyQueueKey(), raw);
  }
  async function readDirtyKeysWithShadow(shadowRows) {
    var out = readDirtyKeys();
    var seen = {};
    out.forEach(function(key) { if (key) seen[key] = true; });
    var rows = shadowRows || await readShadowLiveAll();
    if (rows) {
      var dirtyRow = rows[dirtyQueueKey()];
      try {
        JSON.parse((dirtyRow && dirtyRow.value) || '[]').forEach(function(key) {
          if (key && !seen[key]) { seen[key] = true; out.push(key); }
        });
      } catch (e) {}
      Object.keys(rows).forEach(function(rowKey) {
        if (rowKey.indexOf(pendingPayloadPrefix()) !== 0) return;
        var data = parseStoredJson(rows[rowKey] && rows[rowKey].value);
        var key = data && data.key;
        if (serverOnlyMode && !pendingPayloadFromRaw(key, rows[rowKey].value)) return;
        if (key && !seen[key]) { seen[key] = true; out.push(key); }
      });
    }
    return out;
  }
  function rememberDirtyKey(key) {
    var keys = readDirtyKeys();
    if (keys.indexOf(key) < 0) { keys.push(key); writeDirtyKeys(keys); }
  }
  function forgetDirtyKey(key) {
    var keys = readDirtyKeys().filter(function(item) { return item !== key; });
    writeDirtyKeys(keys);
  }
  function markDirty(key) {
    if (!key) return;
    try { localStorage.setItem(dirtyStorageKey(key), String(Date.now())); } catch (e) {}
    try { sessionStorage.setItem(dirtyStorageKey(key), String(Date.now())); } catch (e2) {}
    rememberDirtyKey(key);
  }
  function clearDirty(key) {
    if (!key) return;
    try { localStorage.removeItem(dirtyStorageKey(key)); } catch (e) {}
    try { sessionStorage.removeItem(dirtyStorageKey(key)); } catch (e2) {}
    forgetDirtyKey(key);
  }
  function isRecentlyDirty(key) {
    try {
      var ts = Number(storageGetAny(dirtyStorageKey(key)) || 0);
      return !!ts && (Date.now() - ts) < DIRTY_RETRY_TTL_MS;
    } catch (e) {
      return false;
    }
  }

  function ensureStatus() {
    if (statusEl) return statusEl;
    statusEl = document.createElement('div');
    statusEl.style.cssText = 'position:fixed;z-index:2147483647;right:12px;bottom:12px;padding:7px 10px;border-radius:8px;background:#584713;color:#fff;font:700 11px Segoe UI,Arial,sans-serif;box-shadow:0 2px 12px #0008';
    document.body.appendChild(statusEl);
    return statusEl;
  }

  function isFinanceKey(key) {
    return /^avitolog_goals_v1(?:_sasha)?(?:_month_\d{4}-\d{2})?$/.test(key) ||
      /^avitolog_goal_achievements_v1(?:_sasha)?$/.test(key) ||
      /^avitolog_assets_(?:my|sasha|base)_v2(?:_sasha)?(?:_month_\d{4}-\d{2})?$/.test(key);
  }
  function isContentKey(key) {
    if (/^avitolog_kp_editor(?:_|$)/.test(String(key || ''))) return false;
    if (key === 'avitolog_kp_preview_width' || key === 'avitolog_kp_editor_zoom') return false;
    return /^avitolog_kp_/.test(key) || key === 'avito_kp_saved_client_packages_v1' || key === 'avito_kp_custom' ||
      key === 'avitolog_aoax_autoloads_v1' ||
      /^crm_ads_(?:expenses_v1|expenses_month_\d{4}-\d{2}|posts_plan_v1|posts_source_v1|links_v1|posts_sync_queue_v1)$/.test(key);
  }
  function isAllowed(key) { return Boolean(coreKeys[key] || isFinanceKey(key) || isContentKey(key)); }
  function isQuotaStorageError(error) {
    var name = String((error && error.name) || '');
    var message = String((error && error.message) || '');
    return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || /exceeded the quota|quota/i.test(message);
  }
  function applyStorageValue(key, value, liveValue) {
    if (serverOnlyMode && isProjectsStorageKey(key)) {
      try { confirmedProjectSnapshots[key] = { scope: pendingWriteScope(), data: JSON.parse(value) }; } catch (snapshotError) {}
    }
    if (typeof liveValue === 'string') value = liveValue;
    var target = window.AVITOLOG_BACKEND_STORAGE_TARGET;
    var prefix = typeof window.AVITOLOG_BACKEND_STORAGE_PREFIX === 'string' ? window.AVITOLOG_BACKEND_STORAGE_PREFIX : 'sb_backend::';
    try {
      if (target) Storage.prototype.setItem.call(target, prefix + key, value);
      else localStorage.setItem(key, value);
      // A merged server snapshot must replace the cached project objects too.
      try {
        if (isProjectsStorageKey(key) && typeof window.__projectsApplyBackendValue === 'function') {
          window.__projectsApplyBackendValue(key, value);
        }
      } catch (projectMemoryError) {}
      return true;
    } catch (error) {
      if (isQuotaStorageError(error) && (isContentKey(key) || isFinanceKey(key) || isProjectsStorageKey(key) || isClientsStorageKey(key))) {
        shadowWriteRaw(key, value);
        if (/^avitolog_assets_/.test(String(key || '')) &&
            typeof window.__assetsApplyBackendValue === 'function') {
          window.__assetsApplyBackendValue(key, value);
        }
        if (isProjectsStorageKey(key) && typeof window.__projectsApplyBackendValue === 'function') {
          window.__projectsApplyBackendValue(key, value);
        }
        if (isClientsStorageKey(key) && typeof window.__crmClientsApplyBackendValue === 'function') {
          window.__crmClientsApplyBackendValue(key, value);
        }
        if (isGoalsStorageKey(key) && typeof window.__goalsApplyBackendValue === 'function') {
          window.__goalsApplyBackendValue(key, value);
        }
        console.warn('Backend key kept outside full localStorage:', key);
        return false;
      }
      throw error;
    }
  }
  function isSashaScopedKey(key) {
    return /_sasha(?:_month_\d{4}-\d{2})?$/.test(String(key || ''));
  }
  function isBackendSessionSasha() {
    var data = sessionData();
    return tokenUserId(data && data.access_token) === 'd1915d6d-2f70-4c75-be95-454dd1b64dce';
  }
  function isSashaOwnerEditing() {
    return initialSyncReady && !!sashaOwnerEditScope &&
      sashaOwnerEditScope === pendingWriteScope() && backendIdentity().id === 'aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49' && window.AVITOLOG_KEY_SUFFIX === '_sasha';
  }
  function canWriteSashaProfile() { return isBackendSessionSasha() || isSashaOwnerEditing(); }
  function isServerOnlySashaViewer() {
    return serverOnlyMode && window.AVITOLOG_KEY_SUFFIX === '_sasha' && !canWriteSashaProfile();
  }
  window.__avitologBackendReadOnly = isServerOnlySashaViewer;
  async function confirmSashaOwnerEditing() {
    if (!sashaOwnerEditRequested || !serverOnlyMode || window.AVITOLOG_KEY_SUFFIX !== '_sasha' || backendIdentity().id !== 'aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49') return;
    var expected = pendingWriteScope(), organization = cfg.profileOrganizations && cfg.profileOrganizations.fil;
    if (!organization) return;
    var userResponse = await authFetch(cfg.url + '/auth/v1/user', {}, expected);
    if (!userResponse.ok) return;
    var user = await userResponse.json();
    if (user.id !== 'aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49' || expected !== pendingWriteScope()) return;
    var memberResponse = await authFetch(cfg.url + '/rest/v1/organization_members?select=organization_id,user_id,role&organization_id=eq.' + encodeURIComponent(organization) + '&user_id=eq.' + encodeURIComponent(user.id), {}, expected);
    if (!memberResponse.ok) return;
    var memberships = await memberResponse.json();
    if (expected === pendingWriteScope() && Array.isArray(memberships) && memberships.some(function(member) { return member.user_id === user.id && member.organization_id === organization && ['owner','admin'].indexOf(member.role) >= 0; })) sashaOwnerEditScope = expected;
  }
  function isCurrentProfileWritableKey(key) {
    var sashaProfile = window.AVITOLOG_KEY_SUFFIX === '_sasha';
    if (isServerOnlySashaViewer()) return false;
    if (isContentKey(key)) return !sashaProfile;
    return sashaProfile ? isSashaScopedKey(key) : !isSashaScopedKey(key);
  }
  function parseSession(raw) {
    try { return JSON.parse(raw || 'null'); } catch (e) { return null; }
  }
  function jwtExpiry(accessToken) {
    try {
      var payload = String(accessToken || '').split('.')[1] || '';
      payload = payload.replace(/-/g, '+').replace(/_/g, '/');
      while (payload.length % 4) payload += '=';
      return Number(JSON.parse(atob(payload)).exp || 0);
    } catch (e) { return 0; }
  }
  function sessionData() {
    var candidates = [];
    try {
      [
        sessionStorage.getItem('avitolog_backend_preview_session'),
        sessionStorage.getItem('avitolog_backend_app_session'),
        localStorage.getItem(persistentSessionKey)
      ].forEach(function(raw) {
        var data = parseSession(raw);
        if (!data || !data.access_token) return;
        var expiresAt = Number(data.expires_at || jwtExpiry(data.access_token) || 0);
        var active = !expiresAt || expiresAt > Math.floor(Date.now() / 1000) + 60;
        // Prefer a currently usable token, then a renewable session. This keeps
        // an obsolete sessionStorage record from hiding the persistent token.
        var score = (active ? 20000000000000 : 0) + (data.refresh_token ? 10000000000000 : 0) + expiresAt;
        candidates.push({ data: data, score: score });
      });
    } catch (e) {}
    candidates.sort(function(a, b) { return b.score - a.score; });
    return candidates.length ? candidates[0].data : null;
  }
  function clearBackendSession() {
    authRevision += 1;
    try { sessionStorage.removeItem('avitolog_backend_preview_session'); } catch (e1) {}
    try { sessionStorage.removeItem('avitolog_backend_app_session'); } catch (e2) {}
    try { localStorage.removeItem(persistentSessionKey); } catch (e3) {}
    authWriteTail = authWriteTail.then(function () { return authCache('write', null); });
  }
  function isSessionExpiredError(error) {
    return /session expired|jwt expired|invalid refresh token|refresh_token/i.test(String((error && error.message) || error || ''));
  }
  function showReauthStatus(prefix) {
    if (window.AVBSaveStatus && window.AVBSaveStatus.set('supabase-auth', 'error', (prefix || 'Supabase') + ': сессия истекла.', { label: 'Войти', run: function () { window.location.href = 'backend-preview.html?return=app&reauth=1&v=20260925-session-renewal-1'; } }) !== false) return;
    ensureStatus();
    statusEl.innerHTML = '';
    statusEl.style.background = '#701b2b';
    var text = document.createElement('span');
    text.textContent = (prefix || 'Supabase') + ': сессия истекла. ';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Войти';
    btn.style.cssText = 'margin-left:8px;padding:3px 8px;border:0;border-radius:6px;background:#ffd0dc;color:#24050b;font:800 11px Segoe UI,Arial,sans-serif;cursor:pointer';
    btn.onclick = function () {
      window.location.href = 'backend-preview.html?return=app&reauth=1&v=20260925-session-renewal-1';
    };
    statusEl.appendChild(text);
    statusEl.appendChild(btn);
  }
  async function saveSession(data) {
    authRevision += 1;
    var previous = sessionData() || {};
    var expiresAt = Number(data.expires_at || 0);
    if (!expiresAt && data.expires_in) expiresAt = Math.floor(Date.now() / 1000) + Number(data.expires_in);
    var value = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || previous.refresh_token || '',
      expires_at: expiresAt || jwtExpiry(data.access_token),
      email: String((data.user && data.user.email) || data.email || previous.email || '').toLowerCase()
    };
    var packed = JSON.stringify(value);
    try {
      if (sessionStorage.getItem('avitolog_backend_preview_session')) sessionStorage.setItem('avitolog_backend_preview_session', packed);
      if (sessionStorage.getItem('avitolog_backend_app_session')) sessionStorage.setItem('avitolog_backend_app_session', packed);
      if (!sessionStorage.getItem('avitolog_backend_preview_session') && !sessionStorage.getItem('avitolog_backend_app_session')) {
        sessionStorage.setItem('avitolog_backend_app_session', packed);
      }
    } catch (sessionPersistError) {}
    try { localStorage.setItem(persistentSessionKey, packed); } catch (persistError) {}
    var write = authWriteTail.then(function () { return authCache('write', value); });
    authWriteTail = write.then(function () {}, function () {});
    await write;
    return value;
  }
  async function token(forceRefresh) {
    var data = sessionData();
    if (!data || !data.access_token) return null;
    var expiresAt = Number(data.expires_at || jwtExpiry(data.access_token) || 0);
    if (!forceRefresh && (!expiresAt || expiresAt > Math.floor(Date.now() / 1000) + 60)) return data.access_token;
    if (!data.refresh_token) return null;
    if (refreshPromise) return refreshPromise;
    var revision = authRevision;
    refreshPromise = (async function() {
      try {
        var latest = sessionData();
        if (latest && latest.access_token !== data.access_token && Number(latest.expires_at || jwtExpiry(latest.access_token)) > Math.floor(Date.now() / 1000) + 60) return latest.access_token;
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, 12000) : null;
        var response;
        try {
          response = await fetch(cfg.url + '/auth/v1/token?grant_type=refresh_token', {
            method: 'POST', headers: { apikey: cfg.publishableKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ refresh_token: data.refresh_token }),
            signal: controller ? controller.signal : undefined
          });
        } finally { if (timer) clearTimeout(timer); }
        var refreshed = await response.json();
        if (revision !== authRevision) {
          var current = sessionData();
          return current && Number(current.expires_at || jwtExpiry(current.access_token)) > Math.floor(Date.now() / 1000) + 60 ? current.access_token : null;
        }
        if (!response.ok || !refreshed.access_token) {
          var recovered = sessionData();
          if (recovered && recovered.access_token !== data.access_token && Number(recovered.expires_at || jwtExpiry(recovered.access_token)) > Math.floor(Date.now() / 1000) + 60) return recovered.access_token;
          var rejected = /invalid.refresh.token|refresh_token_not_found|refresh_token_already_used|invalid_grant|session_not_found|refresh token.*not found/i.test(String(refreshed.error_code || refreshed.code || '') + ' ' + String(refreshed.msg || refreshed.message || refreshed.error_description || refreshed.error || ''));
          if ((response.status === 400 || response.status === 401) && rejected) {
            [[sessionStorage, 'avitolog_backend_preview_session'], [sessionStorage, 'avitolog_backend_app_session'], [localStorage, persistentSessionKey]].forEach(function (entry) {
              try {
                var value = parseSession(entry[0].getItem(entry[1]));
                if (value && value.access_token === data.access_token && String(value.refresh_token || '') === String(data.refresh_token || '')) entry[0].removeItem(entry[1]);
              } catch (error) {}
            });
            var invalidation = authWriteTail.then(function () { return authCache('invalidate', data); });
            authWriteTail = invalidation.then(function () {}, function () {});
            await invalidation;
          }
          return null;
        }
        var saved = await saveSession(refreshed);
        return authRevision === revision + 1 ? saved.access_token : null;
      } finally {
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }
  async function headers(extra) {
    var accessToken = await token();
    if (!accessToken) throw new Error('Supabase session expired');
    return Object.assign({ apikey: cfg.publishableKey, Authorization: 'Bearer ' + accessToken }, extra || {});
  }
  async function authFetch(url, options, scope) {
    options = options || {};
    var requestOptions = Object.assign({}, options, { headers: await headers(options.headers || {}) });
    assertPendingWriteScope(scope, String(requestOptions.headers.Authorization || '').replace(/^Bearer\s+/i, ''));
    var response = await fetch(url, requestOptions);
    if (response.status !== 401) return response;
    var refreshed = await token(true);
    if (!refreshed) return response;
    assertPendingWriteScope(scope, refreshed);
    requestOptions.headers = Object.assign({}, requestOptions.headers, { Authorization: 'Bearer ' + refreshed });
    return fetch(url, requestOptions);
  }
  window.__avitologBackendReconnect = function () {
    window.location.href = 'backend-preview.html?return=app&reauth=1&v=20260925-session-renewal-1';
  };
  function setStatus(text, error, key) {
    if (window.AVBSaveStatus && window.AVBSaveStatus.set(key ? 'supabase:' + key : 'supabase', error ? 'error' : /^Supabase: (сохраняю|дописываю)/.test(text) ? 'busy' : /сохранено · версия|изменения подтверждены сервером/.test(text) ? 'saved' : 'info', text) !== false) return;
    if (!statusEl && !error && !window.AVITOLOG_BACKEND_PREVIEW) return;
    ensureStatus();
    statusEl.textContent = text;
    statusEl.style.background = error ? '#701b2b' : '#073f35';
  }
  function rememberRevision(key, revision) {
    var rev = Number(revision || 0);
    if (!key || !rev) return;
    appliedRevisions[key] = Math.max(Number(appliedRevisions[key] || 0), rev);
  }
  function isOlderOrSameRevision(key, revision) {
    var rev = Number(revision || 0);
    var known = Number(appliedRevisions[key] || 0);
    return !!rev && !!known && rev <= known;
  }
  function isGuardedCashKey(key) {
    return /^avitolog_assets_(?:my|sasha|base)_v2(?:_sasha)?(?:_month_\d{4}-\d{2})?$/.test(key);
  }
  async function cashCas(checks, edits, scope, month) {
    if (!scope || scope !== pendingWriteScope() || checks.some(function(check) { return !isGuardedCashKey(check.key) || !isCurrentProfileWritableKey(check.key); })) {
      throw new Error('Контекст кассы изменился');
    }
    var response = await authFetch(cfg.url + '/rest/v1/rpc/avitolog_cash_cas_v1', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_sasha: window.AVITOLOG_KEY_SUFFIX === '_sasha',
        p_owner_edit: !!isSashaOwnerEditing(), p_checks: checks, p_edits: edits, p_roll_month: month || null })
    }, scope);
    if (!response.ok) throw new Error(response.status === 409
      ? 'Касса изменилась на сервере; черновик сохранён'
      : 'Сервер не подтвердил запись кассы (HTTP ' + response.status + ')');
    var result = await response.json();
    if (scope !== pendingWriteScope() || !Array.isArray(result) || result.length !== edits.length ||
        new Set(result.map(function(row) { return row.storage_key; })).size !== edits.length ||
        result.some(function(row) { return !Number.isSafeInteger(row.revision) || row.revision < 1 ||
          !edits.some(function(edit) { return row.storage_key === edit.key; }); })) {
      throw new Error('Не удалось подтвердить версию кассы');
    }
    return result;
  }
  function cashBusinessMonth(stamp) {
    var d=new Date(stamp-5*60*60*1000);
    var p=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).formatToParts(d);
    return p.find(function(x){return x.type==='year';}).value+'-'+p.find(function(x){return x.type==='month';}).value;
  }
  function cashLiveKey(key) { return /^avitolog_assets_(?:my|sasha)_v2(?:_sasha)?$/.test(key); }
  async function writeKey(key, value, scope, previousValue, cashStartedAt) {
    if (serverOnlyMode && isSashaScopedKey(key) && !canWriteSashaProfile()) throw new Error('Профиль Саши открыт только для просмотра; его данные не изменены');
    if (serverOnlyMode && !scope) scope = pendingWriteScope();
    if (isGuardedCashKey(key)) {
      if (!serverOnlyMode || !scope || !isCurrentProfileWritableKey(key)) throw new Error('Запись кассы требует подключения к серверу');
      if (typeof previousValue !== 'string') throw new Error('Перезагрузите кассу и повторите изменение; исходная версия неизвестна');
      var rows = await readRemote(), current = rows.find(function(row) { return row.storage_key === key; });
      if (scope !== pendingWriteScope()) throw new Error('Контекст кассы изменился');
      if (cashLiveKey(key)) {
        var month = cashBusinessMonth(Date.now());
        if (!cashStartedAt || cashBusinessMonth(cashStartedAt)!==month) throw new Error('Черновик кассы из другого месяца. Проверьте его вручную; он не был потерян.');
        var snapshotKey=key+'_month_'+month;
        var legacyDraft=pendingWrites[snapshotKey];
        if (writeInFlight[snapshotKey] || statePatchLocks[snapshotKey] ||
            legacyDraft && (!pendingWriteMatchesScope(legacyDraft) || legacyDraft.value!==value)) {
          throw new Error('Есть отдельный несохранённый черновик снимка кассы.');
        }
        var monthly=rows.find(function(row) { return row.storage_key===snapshotKey; });
        var currentText=current ? current.value_text : '';
        var monthlyText=monthly ? monthly.value_text : '';
        function clearLegacyIfConfirmed() {
          if (!legacyDraft || pendingWrites[snapshotKey]!==legacyDraft) return;
          clearTimeout(timers[snapshotKey]); delete timers[snapshotKey]; delete pendingWrites[snapshotKey];
          clearDirty(snapshotKey); clearPendingPayload(snapshotKey);
        }
        if (currentText===value && monthlyText===value) { clearLegacyIfConfirmed(); return current; }
        if (currentText!==previousValue || monthly && monthlyText!==previousValue && monthlyText!==value) {
          throw new Error('Касса или снимок изменились на сервере; черновик сохранён');
        }
        statePatchLocks[snapshotKey]=true;
        try {
          var pair=await cashCas([{key:key,revision:current ? current.revision : 0},{key:snapshotKey,revision:monthly ? monthly.revision : 0}],
            [{key:key,value:String(value)},{key:snapshotKey,value:String(value)}],scope);
          var ack=pair.find(function(row){return row.storage_key===key;});
          var monthAck=pair.find(function(row){return row.storage_key===snapshotKey;});
          rememberRevision(key,ack.revision);
          clearLegacyIfConfirmed();
          if (!pendingWrites[snapshotKey] && Number(appliedRevisions[snapshotKey] || 0)<=monthAck.revision) {
            rememberRevision(snapshotKey,monthAck.revision);applyStorageValue(snapshotKey,value);
          }
          return ack;
        } finally { delete statePatchLocks[snapshotKey]; if (pendingWrites[snapshotKey]) schedulePendingWrite(snapshotKey,0); }
      }
      if (current && current.value_text === value) return current; // duplicate ack
      if ((current ? current.value_text : '') !== previousValue) throw new Error('Касса изменилась на сервере; черновик сохранён');
      var saved = await cashCas([{key:key,revision:current ? current.revision : 0}], [{key:key,value:String(value)}], scope);
      rememberRevision(key,saved[0].revision);
      return saved[0];
    }
    var response = await authFetch(cfg.url + '/rest/v1/rpc/' + (isSashaOwnerEditing() && isSashaScopedKey(key) ? 'upsert_sasha_owner_state' : 'upsert_frontend_state'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: key, p_value: String(value == null ? '' : value) })
    }, scope);
    if (!response.ok) throw new Error('[' + key + '] ' + ((await response.text()) || 'Supabase write failed'));
    var result = await response.json();
    rememberRevision(key, result && result.revision);
    return result;
  }
  function writeKeyKeepalive(key, value) {
    if (isGuardedCashKey(key)) return false; // browser drafts survive reload; never POST blindly
    try {
      if (serverOnlyMode && isSashaScopedKey(key) && !canWriteSashaProfile()) return false;
      var data = sessionData();
      var accessToken = data && data.access_token;
      if (!accessToken || !key) return false;
      if (data && data.expires_at && Number(data.expires_at) <= Math.floor(Date.now() / 1000) + 60) return false;
      var body = JSON.stringify({ p_key: key, p_value: String(value == null ? '' : value) });
      if (body.length > 60000) return false;
      fetch(cfg.url + '/rest/v1/rpc/' + (isSashaOwnerEditing() && isSashaScopedKey(key) ? 'upsert_sasha_owner_state' : 'upsert_frontend_state'), {
        method: 'POST',
        keepalive: true,
        headers: {
          apikey: cfg.publishableKey,
          Authorization: 'Bearer ' + accessToken,
          'Content-Type': 'application/json'
        },
        body: body
      }).catch(function () {});
      return true;
    } catch (e) {
      return false;
    }
  }
  function isProjectsStorageKey(key) {
    return /^avitolog_projects(?:_sasha)?$/.test(String(key || ''));
  }
  function isClientsStorageKey(key) {
    return /^avitolog_clients(?:_sasha)?$/.test(String(key || ''));
  }
  function isGoalsStorageKey(key) {
    return /^avitolog_goals_v1(?:_sasha)?(?:_month_\d{4}-\d{2})?$/.test(String(key || ''));
  }
  function parseJsonValue(value) {
    try { return JSON.parse(value || ''); } catch (e) { return null; }
  }
  function stableJson(value) {
    try { return JSON.stringify(value == null ? null : value); } catch (e) { return String(value); }
  }
  function backendItemId(item) {
    item = item || {};
    return String(item.id || item.projectId || item.task_id || item.client_id || item.uuid || '').trim();
  }
  function mergeArrayByChangedIds(remoteArr, previousArr, nextArr) {
    remoteArr = Array.isArray(remoteArr) ? remoteArr : [];
    previousArr = Array.isArray(previousArr) ? previousArr : [];
    nextArr = Array.isArray(nextArr) ? nextArr : [];
    if (!remoteArr.length && nextArr.length) return nextArr.slice();
    var prevById = {};
    var nextById = {};
    var changedById = {};
    var removedById = {};
    previousArr.forEach(function (item) {
      var id = backendItemId(item);
      if (id) prevById[id] = item;
    });
    nextArr.forEach(function (item) {
      var id = backendItemId(item);
      if (id) nextById[id] = item;
    });
    Object.keys(nextById).forEach(function (id) {
      if (!prevById[id] || stableJson(prevById[id]) !== stableJson(nextById[id])) changedById[id] = nextById[id];
    });
    Object.keys(prevById).forEach(function (id) {
      if (!nextById[id]) removedById[id] = prevById[id];
    });
    var out = [];
    var seen = {};
    remoteArr.forEach(function (item) {
      var id = backendItemId(item);
      if (id && removedById[id] && stableJson(item) === stableJson(removedById[id])) return;
      if (id && changedById[id]) {
        out.push(changedById[id]);
        seen[id] = true;
        return;
      }
      out.push(item);
      if (id) seen[id] = true;
    });
    Object.keys(changedById).forEach(function (id) {
      if (!seen[id]) out.push(changedById[id]);
    });
    return out;
  }
  function mergeProjectIntakeContext(remote, next, projectId) {
    function validate(value) {
      if (!value || typeof value !== 'object' || Array.isArray(value) || value.format !== 'avitoboss-project-context-v1' ||
          ['fil', 'sasha'].indexOf(value.profile) < 0 || typeof value.actor !== 'string' || !value.actor.trim() ||
          value.projectId !== String(projectId) || !Array.isArray(value.entries) || value.entries.some(function(entry) {
            return !entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.id !== 'string' || !entry.id || entry.id.length > 100 || /\s/.test(entry.id);
          })) throw new Error('Project context is malformed; the unsaved draft is retained');
    }
    validate(next);
    if (remote !== undefined) {
      validate(remote);
      if (remote.profile !== next.profile || remote.actor !== next.actor || remote.projectId !== next.projectId) throw new Error('Project context owner changed; the unsaved draft is retained');
    }
    var entries = [], found = new Map();
    (remote ? remote.entries : []).concat(next.entries).forEach(function(entry) {
      if (found.has(entry.id)) {
        if (stableJson(found.get(entry.id)) !== stableJson(entry)) throw new Error('Project context entry conflict; the unsaved draft is retained');
        return;
      }
      found.set(entry.id, entry); entries.push(entry);
    });
    var out = Object.assign({}, remote || {}, next, { entries: entries });
    if (stableJson(entries) !== stableJson(next.entries)) out.drivePending = true;
    if (unescape(encodeURIComponent(JSON.stringify(out))).length > 5 * 1024 * 1024) throw new Error('Project context is too large; the unsaved draft is retained');
    return out;
  }
  function preserveManualProjectZone(remote, previous, next, out) {
    var marker = next.zoneIntentV1, remoteMarker = remote.zoneIntentV1, previousMarker = previous.zoneIntentV1;
    var remoteParent = remoteMarker && remoteMarker.id || '';
    var causal = marker && (marker.parentId === remoteParent || Array.isArray(marker.ancestorIds) && marker.ancestorIds.length <= 16 && marker.ancestorIds.indexOf(remoteParent) !== -1);
    var intended = marker && marker.version === 1 && marker.source === 'manual' &&
      typeof marker.id === 'string' && marker.id.length > 0 && marker.id.length <= 200 &&
      marker.id !== (previousMarker && previousMarker.id) && causal &&
      ['active', 'second_chance', 'archive'].indexOf(marker.zone) !== -1 && marker.zone === next.zone;
    if ((out.zone || 'active') !== (remote.zone || 'active') && !intended) {
      if (Object.prototype.hasOwnProperty.call(remote, 'zone')) out.zone = remote.zone; else delete out.zone;
    }
    if (intended) out.zoneIntentV1 = marker;
    else if (remoteMarker) out.zoneIntentV1 = remoteMarker;
    else delete out.zoneIntentV1;
    return out;
  }
  window.__avitologBackendReconcileProjectZones = function(data) {
    var key = window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'avitolog_projects_sasha' : 'avitolog_projects';
    var saved = confirmedProjectSnapshots[key];
    if (!serverOnlyMode || !initialSyncReady || !saved || saved.scope !== pendingWriteScope() || !data || !Array.isArray(data.projects)) return false;
    var changed = false;
    ['projects','hiddenProjects'].forEach(function(field) {
    var rows = (saved.data[field] || []).concat(saved.data[field === 'projects' ? 'hiddenProjects' : 'projects'] || []), byId = Object.create(null);
    rows.forEach(function(p) { if (!Object.prototype.hasOwnProperty.call(byId, backendItemId(p))) byId[backendItemId(p)] = p; });
    (data[field] || []).forEach(function(p) {
      var remote = byId[backendItemId(p)]; if (!remote) return;
      var result = preserveManualProjectZone(remote, remote, p, Object.assign({}, p));
      if ((p.zone || 'active') !== (result.zone || 'active')) { p.zone = result.zone; p.sortOrder = remote.sortOrder; changed = true; }
      if (stableJson(p.zoneIntentV1) !== stableJson(result.zoneIntentV1)) { if (result.zoneIntentV1) p.zoneIntentV1 = result.zoneIntentV1; else delete p.zoneIntentV1; changed = true; }
    });
    });
    return changed;
  };
  window.__avitologBackendReadConfirmedProjects = function() {
    var key = window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'avitolog_projects_sasha' : 'avitolog_projects';
    var saved = confirmedProjectSnapshots[key];
    return serverOnlyMode && initialSyncReady && saved && saved.scope === pendingWriteScope() ? JSON.parse(JSON.stringify(saved.data)) : null;
  };
  function mergeProjectRecordByChanges(remoteItem, previousItem, nextItem) {
    if (!remoteItem || !previousItem || !nextItem) return nextItem;
    var out = Object.assign({}, remoteItem);
    Object.keys(nextItem).forEach(function(field) {
      if (!Object.prototype.hasOwnProperty.call(previousItem, field) ||
          stableJson(previousItem[field]) !== stableJson(nextItem[field])) {
        if (field === 'crmData' && isProjectGroupCrmChange(previousItem.crmData, nextItem.crmData)) {
          out.crmData = Object.assign({}, remoteItem.crmData, { project_group_id: (nextItem.crmData || {}).project_group_id });
        } else if (field === 'events') out.events = mergeProjectCalendarEvents(remoteItem.events, previousItem.events, nextItem.events, remoteItem, previousItem, nextItem);
        else if (field === 'childLineEvents' && stableJson(remoteItem.childLines) === stableJson(previousItem.childLines) && stableJson(nextItem.childLines) === stableJson(previousItem.childLines)) {
          out.childLineEvents = (nextItem.childLineEvents || []).map(function(events,index){ return mergeProjectCalendarEvents((remoteItem.childLineEvents || [])[index], (previousItem.childLineEvents || [])[index], events, remoteItem, previousItem, nextItem); });
        } else out[field] = field === 'intakeContextV1' ? mergeProjectIntakeContext(remoteItem[field], nextItem[field], nextItem.id) : nextItem[field];
      }
    });
    Object.keys(previousItem).forEach(function(field) {
      if (Object.prototype.hasOwnProperty.call(nextItem, field)) return;
      // Older CRM snapshots may omit context; omission never deletes the server history.
      if (field === 'intakeContextV1') return;
      if (stableJson(remoteItem[field]) === stableJson(previousItem[field])) delete out[field];
    });
    if (Object.prototype.hasOwnProperty.call(remoteItem, 'projectGroupId') && stableJson(remoteItem.projectGroupId) !== stableJson(previousItem.projectGroupId) && (nextItem.projectGroupSource === 'auto' || nextItem.projectGroupId === '')) {
      out.projectGroupId = remoteItem.projectGroupId;
      out.projectGroupSource = remoteItem.projectGroupSource;
      if (out.crmData && remoteItem.crmData && Object.prototype.hasOwnProperty.call(remoteItem.crmData, 'project_group_id')) out.crmData.project_group_id = remoteItem.crmData.project_group_id;
    }
    if(projectManualAutoloadChoice(remoteItem,previousItem,nextItem)==='remote'){
      var beforeManual=Date.parse(previousItem.autoloadManualOverrideAt||''),afterManual=Date.parse(nextItem.autoloadManualOverrideAt||'');
      if(Number.isFinite(afterManual)&&afterManual>(Number.isFinite(beforeManual)?beforeManual:0)&&projectActiveRangesSnapshot(out)!==projectActiveRangesSnapshot(remoteItem)){
        // A disjoint row edit rebases onto the latest project timestamp.
        var rebasedManual=new Date(Date.parse(remoteItem.autoloadManualOverrideAt)+1).toISOString();
        out.autoloadUpdatedAt=rebasedManual;out.autoloadManualOverrideAt=rebasedManual;
      }else{
        ['autoloadUpdatedAt','autoloadManualOverrideAt','aoaxAutoloadManualClear'].forEach(function(field){if(Object.prototype.hasOwnProperty.call(remoteItem,field))out[field]=remoteItem[field];else delete out[field];});
        if(remoteItem.clientPath&&Object.prototype.hasOwnProperty.call(remoteItem.clientPath,'autoload'))out.clientPath=Object.assign({},out.clientPath,{autoload:remoteItem.clientPath.autoload});
      }
    }
    return preserveManualProjectZone(remoteItem, previousItem, nextItem, out);
  }
  function projectManualAutoloadChoice(remote,previous,next){
    if(!remote||!previous||!next)return '';
    var fresh=Date.parse(remote.autoloadManualOverrideAt||''),before=Date.parse(previous.autoloadManualOverrideAt||''),after=Date.parse(next.autoloadManualOverrideAt||'');
    if(Number.isFinite(after)&&after>(Number.isFinite(before)?before:0)&&(!Number.isFinite(fresh)||after>fresh))return 'local';
    if(Number.isFinite(fresh)&&(!Number.isFinite(after)||after<fresh))return 'remote';
    return '';
  }
  function projectActiveRangesSnapshot(project){
    function ranges(events){return (Array.isArray(events)?events:[]).filter(function(event){return event&&event.type==='active_range';});}
    return stableJson([ranges(project.events),(Array.isArray(project.childLineEvents)?project.childLineEvents:[]).map(ranges)]);
  }
  function mergeProjectCalendarEvents(remote, previous, next, remoteProject, previousProject, nextProject) {
    remote = Array.isArray(remote) ? remote : []; previous = Array.isArray(previous) ? previous : []; next = Array.isArray(next) ? next : [];
    var types = new Set(previous.concat(next).map(function(event){return event && event.type;}));
    var out = remote.slice();
    types.forEach(function(type){
      var before = previous.filter(function(event){return event && event.type === type;}), after = next.filter(function(event){return event && event.type === type;});
      if (stableJson(before) === stableJson(after)) return;
      var fresh = remote.filter(function(event){return event && event.type === type;});
      if(type==='active_range'&&stableJson(fresh)!==stableJson(before)&&stableJson(fresh)!==stableJson(after)){
        var choice=projectManualAutoloadChoice(remoteProject,previousProject,nextProject);
        if(choice==='remote')return;
        if(choice==='local'){out=out.filter(function(event){return !event||event.type!==type;}).concat(after);return;}
      }
      if (stableJson(fresh) !== stableJson(before) && stableJson(fresh) !== stableJson(after)) throw new Error('Этот участок календаря изменён в другом окне. Черновик сохранён; обновите данные перед повтором.');
      out = out.filter(function(event){return !event || event.type !== type;}).concat(after);
    });
    return out;
  }
  function isProjectGroupCrmChange(previousCrm, nextCrm) {
    previousCrm = previousCrm || {}; nextCrm = nextCrm || {};
    return Object.keys(previousCrm).concat(Object.keys(nextCrm)).every(function(key) { return key === 'project_group_id' || stableJson(previousCrm[key]) === stableJson(nextCrm[key]); });
  }
  function isProjectJournalOnlyChange(previousItem, nextItem) {
    // Metadata-only edits must not resurrect a project deleted in another window.
    var journals = ['paymentJournalV1', 'intakeContextV1', 'projectGroupId', 'projectGroupSource'];
    if (isProjectGroupCrmChange(previousItem && previousItem.crmData, nextItem && nextItem.crmData)) journals.push('crmData');
    if (!previousItem || !nextItem || !journals.some(function(field) { return stableJson(previousItem[field]) !== stableJson(nextItem[field]); })) return false;
    return Object.keys(previousItem).concat(Object.keys(nextItem)).every(function(field) {
      return journals.indexOf(field) >= 0 || stableJson(previousItem[field]) === stableJson(nextItem[field]);
    });
  }
  function mergeProjectArrayByChanges(remoteArr, previousArr, nextArr) {
    remoteArr = Array.isArray(remoteArr) ? remoteArr : [];
    previousArr = Array.isArray(previousArr) ? previousArr : [];
    nextArr = Array.isArray(nextArr) ? nextArr : [];
    var previousById = {};
    var nextById = {};
    previousArr.forEach(function(item) {
      var id = backendItemId(item);
      if (id) previousById[id] = item;
    });
    nextArr.forEach(function(item) {
      var id = backendItemId(item);
      if (id) nextById[id] = item;
    });
    var out = [];
    var seen = {};
    remoteArr.forEach(function(remoteItem) {
      var id = backendItemId(remoteItem);
      if (!id) {
        out.push(remoteItem);
        return;
      }
      var previousItem = previousById[id];
      var nextItem = nextById[id];
      if (previousItem && !nextItem) {
        if (stableJson(remoteItem) !== stableJson(previousItem)) {
          out.push(remoteItem);
          seen[id] = true;
        }
        return;
      }
      if (nextItem && (!previousItem || stableJson(previousItem) !== stableJson(nextItem))) {
        out.push(previousItem ? mergeProjectRecordByChanges(remoteItem, previousItem, nextItem) : nextItem);
        seen[id] = true;
        return;
      }
      out.push(remoteItem);
      seen[id] = true;
    });
    nextArr.forEach(function(nextItem) {
      var id = backendItemId(nextItem);
      if (id && !seen[id] && !isProjectJournalOnlyChange(previousById[id], nextItem) &&
          (!previousById[id] || stableJson(previousById[id]) !== stableJson(nextItem))) {
        out.push(nextItem);
        seen[id] = true;
      }
    });
    return out;
  }
  function mergeHiddenProjectsByChanges(remoteArr, previousArr, nextArr) {
    var remoteById = {}, previousById = {}, nextById = {}, journalOnlyById = {};
    (Array.isArray(remoteArr) ? remoteArr : []).forEach(function(item) { remoteById[backendItemId(item)] = item; });
    (Array.isArray(previousArr) ? previousArr : []).forEach(function(item) { previousById[backendItemId(item)] = item; });
    (Array.isArray(nextArr) ? nextArr : []).forEach(function(item) {
      var id = backendItemId(item);
      if (id) nextById[id] = item;
      if (id && isProjectJournalOnlyChange(previousById[id], item)) journalOnlyById[id] = item;
    });
    return mergeArrayByChangedIds(remoteArr, previousArr, nextArr).filter(function(item) {
      var id = backendItemId(item);
      return !journalOnlyById[id] || !!remoteById[id];
    }).map(function(item) {
      var id = backendItemId(item);
      if (journalOnlyById[id]) return mergeProjectRecordByChanges(remoteById[id], previousById[id], journalOnlyById[id]);
      var remote = remoteById[id], previous = previousById[id], next = nextById[id];
      if (!remote || !previous || !next) return item;
      // Hidden business edits keep their legacy precedence, but cannot replace newer context.
      var out = Object.assign({}, item);
      if (Object.prototype.hasOwnProperty.call(next, 'intakeContextV1') && stableJson(previous.intakeContextV1) !== stableJson(next.intakeContextV1)) out.intakeContextV1 = mergeProjectIntakeContext(remote.intakeContextV1, next.intakeContextV1, next.id);
      else if (Object.prototype.hasOwnProperty.call(remote, 'intakeContextV1')) out.intakeContextV1 = remote.intakeContextV1;
      else delete out.intakeContextV1;
      return preserveManualProjectZone(remote, previous, next, out);
    });
  }
  function mergeProjectsValue(remoteValue, previousValue, nextValue) {
    var remote = parseJsonValue(remoteValue);
    var previous = parseJsonValue(previousValue);
    var next = parseJsonValue(nextValue);
    if (!remote || !previous || !next || !Array.isArray(previous.projects) || !Array.isArray(next.projects)) return nextValue;
    var previousCount = previous.projects.length + (Array.isArray(previous.hiddenProjects) ? previous.hiddenProjects.length : 0);
    var nextCount = next.projects.length + (Array.isArray(next.hiddenProjects) ? next.hiddenProjects.length : 0);
    if (previousCount - nextCount >= 3 && Array.isArray(previous.tasks) && Array.isArray(next.tasks) && previous.tasks.length - next.tasks.length >= 3) {
      throw new Error('Старая копия одновременно убирает проекты и задачи. Запись остановлена; черновик сохранён.');
    }
    var out = Object.assign({}, remote);
    if (next.projectGroupsV1 && stableJson(next.projectGroupsV1) !== stableJson(previous.projectGroupsV1)) {
      var catalog = next.projectGroupsV1, seenGroups = Object.create(null);
      if (catalog.version !== 1 || !Array.isArray(catalog.groups) || catalog.groups.length > 100 || catalog.groups.some(function(group) {
        if (!group || !/^[a-zA-Z0-9_-]{1,80}$/.test(group.id) || /^(?:__proto__|constructor|prototype)$/.test(group.id) || seenGroups[group.id] || typeof group.name !== 'string' || !group.name.trim() || group.name.length > 80 || typeof group.emoji !== 'string' || Array.from(group.emoji).length > 12 || /[\u0000-\u001f\u007f]/.test(group.name + group.emoji) || !/^#[0-9a-f]{6}$/i.test(group.color) || typeof group.deleted !== 'boolean') return true;
        seenGroups[group.id] = true; return false;
      })) throw new Error('Invalid project groups; the draft is retained');
      var previousGroups = previous.projectGroupsV1 && previous.projectGroupsV1.groups || [], remoteGroups = remote.projectGroupsV1 && remote.projectGroupsV1.groups || [];
      out.projectGroupsV1 = { version: 1, groups: mergeArrayByChangedIds(remoteGroups, previousGroups, catalog.groups).map(function(group) {
        var old = previousGroups.find(function(g) { return g.id === group.id; }), fresh = remoteGroups.find(function(g) { return g.id === group.id; }), changed = catalog.groups.find(function(g) { return g.id === group.id; });
        if (!old && fresh) return fresh;
        if (!old || !fresh || !changed) return group;
        var result = Object.assign({}, fresh); Object.keys(changed).forEach(function(key) { if (stableJson(old[key]) !== stableJson(changed[key])) result[key] = changed[key]; }); return result;
      }) };
      if (out.projectGroupsV1.groups.length > 100) throw new Error('Project group limit reached; the draft is retained');
    }
    if (next.projectsViewV1 && stableJson(next.projectsViewV1) !== stableJson(previous.projectsViewV1)) {
      var view = next.projectsViewV1, values = view.values;
      if (view.version !== 1 || view.profile !== 'sasha' || !values || !Number.isFinite(values.zoom) || values.zoom < .25 || values.zoom > 2 || !Number.isFinite(values.rowHeight) || values.rowHeight < 14 || values.rowHeight > 120 || !Number.isFinite(values.dayPx) || values.dayPx < 14 || values.dayPx > 64 || !Number.isFinite(values.stickyWidth) || values.stickyWidth < 0 || values.stickyWidth > 2200) throw new Error('Invalid project view settings; the draft is retained');
      out.projectsViewV1 = { version: 1, profile: 'sasha', values: { zoom: values.zoom, rowHeight: values.rowHeight, dayPx: values.dayPx, stickyWidth: values.stickyWidth }, updatedAt: view.updatedAt, updatedBy: view.updatedBy };
    }
    ['projects', 'hiddenProjects', 'tasks', 'taskLog'].forEach(function (field) {
      if (Array.isArray(next[field]) || Array.isArray(previous[field]) || Array.isArray(remote[field])) {
        out[field] = field === 'projects'
          ? mergeProjectArrayByChanges(remote[field], previous[field], next[field])
          : field === 'hiddenProjects'
            ? mergeHiddenProjectsByChanges(remote[field], previous[field], next[field])
            : mergeArrayByChangedIds(remote[field], previous[field], next[field]);
      }
    });
    if(out.projectGroupsV1&&out.projectGroupsV1.version===1&&Array.isArray(out.projectGroupsV1.groups)){
      var priorGroups=Object.create(null);(remote.projects||[]).forEach(function(p){priorGroups[backendItemId(p)]=p.projectGroupId;});
      (out.projects||[]).forEach(function(p){if(p.projectGroupId&&p.projectGroupId!==priorGroups[backendItemId(p)]&&!out.projectGroupsV1.groups.some(function(g){return g.id===p.projectGroupId&&!g.deleted;}))throw new Error('Группа удалена или изменена в другом окне. Выберите другую группу; черновик сохранён.');});
    }
    return JSON.stringify(out);
  }
  function mergeProjectsWithoutLoss(remoteValue, localValue) {
    var remote = parseJsonValue(remoteValue);
    var local = parseJsonValue(localValue);
    if (!remote || !local || !Array.isArray(remote.projects) || !Array.isArray(local.projects)) return localValue;
    var out = Object.assign({}, remote, local);
    var positions = {};
    out.projects = remote.projects.slice();
    out.projects.forEach(function(item, index) {
      var id = backendItemId(item);
      if (id) positions[id] = index;
    });
    local.projects.forEach(function(item) {
      var id = backendItemId(item);
      if (id && positions[id] != null) {
        var remoteItem = out.projects[positions[id]];
        out.projects[positions[id]] = preserveManualProjectZone(remoteItem, remoteItem, item, Object.assign({}, item));
      }
      else {
        if (id) positions[id] = out.projects.length;
        out.projects.push(item);
      }
    });
    return JSON.stringify(out);
  }
  function mergeClientArrayByChanges(remoteArr, previousArr, nextArr) {
    remoteArr = Array.isArray(remoteArr) ? remoteArr : [];
    previousArr = Array.isArray(previousArr) ? previousArr : [];
    nextArr = Array.isArray(nextArr) ? nextArr : [];
    var previousByKey = {};
    var nextByKey = {};
    var changedByKey = {};
    var removedByKey = {};
    previousArr.forEach(function(item) {
      var key = clientMergeKey(item);
      if (key) previousByKey[key] = item;
    });
    nextArr.forEach(function(item) {
      var key = clientMergeKey(item);
      if (key) nextByKey[key] = item;
    });
    Object.keys(nextByKey).forEach(function(key) {
      if (!previousByKey[key] || stableJson(previousByKey[key]) !== stableJson(nextByKey[key])) changedByKey[key] = nextByKey[key];
    });
    Object.keys(previousByKey).forEach(function(key) {
      if (!nextByKey[key]) removedByKey[key] = previousByKey[key];
    });
    var out = [];
    var seen = {};
    remoteArr.forEach(function(item) {
      var key = clientMergeKey(item);
      if (key && removedByKey[key] && stableJson(item) === stableJson(removedByKey[key])) return;
      if (key && changedByKey[key]) {
        out.push(changedByKey[key]);
        seen[key] = true;
        return;
      }
      out.push(item);
      if (key) seen[key] = true;
    });
    Object.keys(changedByKey).forEach(function(key) {
      if (!seen[key]) out.push(changedByKey[key]);
    });
    return out;
  }
  function mergeClientsValue(remoteValue, previousValue, nextValue) {
    var remote = parseJsonValue(remoteValue);
    var previous = parseJsonValue(previousValue);
    var next = parseJsonValue(nextValue);
    if (!Array.isArray(remote) || !Array.isArray(previous) || !Array.isArray(next)) return nextValue;
    return JSON.stringify(mergeClientArrayByChanges(remote, previous, next));
  }
  function mergeClientsWithoutLoss(remoteValue, localValue) {
    var remote = parseJsonValue(remoteValue);
    var local = parseJsonValue(localValue);
    if (!Array.isArray(remote) || !Array.isArray(local)) return localValue;
    var out = remote.slice();
    var positions = {};
    out.forEach(function(item, index) {
      var key = clientMergeKey(item);
      if (key) positions[key] = index;
    });
    local.forEach(function(item) {
      var key = clientMergeKey(item);
      if (key && positions[key] != null) out[positions[key]] = item;
      else {
        if (key) positions[key] = out.length;
        out.push(item);
      }
    });
    return JSON.stringify(out);
  }
  function mergeGoalWeekOrderByChanges(remoteOrder, previousOrder, nextOrder) {
    var remote = remoteOrder && typeof remoteOrder === 'object' && !Array.isArray(remoteOrder) ? remoteOrder : {};
    var previous = previousOrder && typeof previousOrder === 'object' && !Array.isArray(previousOrder) ? previousOrder : {};
    var next = nextOrder && typeof nextOrder === 'object' && !Array.isArray(nextOrder) ? nextOrder : {};
    var out = {};
    Object.keys(remote).forEach(function(month) {
      var value = remote[month];
      out[month] = value && typeof value === 'object' && !Array.isArray(value) ? Object.assign({}, value) : value;
    });
    var months = {};
    Object.keys(previous).forEach(function(month) { months[month] = true; });
    Object.keys(next).forEach(function(month) { months[month] = true; });
    Object.keys(months).forEach(function(month) {
      var prevMonth = previous[month] && typeof previous[month] === 'object' && !Array.isArray(previous[month]) ? previous[month] : {};
      var nextMonth = next[month] && typeof next[month] === 'object' && !Array.isArray(next[month]) ? next[month] : null;
      var remoteMonth = remote[month] && typeof remote[month] === 'object' && !Array.isArray(remote[month]) ? remote[month] : {};
      if (!nextMonth) {
        if (Object.prototype.hasOwnProperty.call(previous, month) && stableJson(remoteMonth) === stableJson(prevMonth)) delete out[month];
        return;
      }
      var mergedMonth = Object.assign({}, remoteMonth);
      Object.keys(nextMonth).forEach(function(week) {
        if (!Object.prototype.hasOwnProperty.call(prevMonth, week) || stableJson(prevMonth[week]) !== stableJson(nextMonth[week])) {
          mergedMonth[week] = nextMonth[week];
        }
      });
      Object.keys(prevMonth).forEach(function(week) {
        if (Object.prototype.hasOwnProperty.call(nextMonth, week)) return;
        if (stableJson(remoteMonth[week]) === stableJson(prevMonth[week])) delete mergedMonth[week];
      });
      out[month] = mergedMonth;
    });
    return out;
  }
  function mergeGoalsValue(remoteValue, previousValue, nextValue) {
    var remote = parseJsonValue(remoteValue);
    var previous = parseJsonValue(previousValue);
    var next = parseJsonValue(nextValue);
    if (!remote || !previous || !next || !Array.isArray(remote.projects) || !Array.isArray(previous.projects) || !Array.isArray(next.projects)) return nextValue;
    var out = Object.assign({}, remote);
    Object.keys(next).forEach(function(field) {
      if (field === 'projects') return;
      if (field === 'weekOrderByMonth') {
        out.weekOrderByMonth = mergeGoalWeekOrderByChanges(remote.weekOrderByMonth, previous.weekOrderByMonth, next.weekOrderByMonth);
        return;
      }
      if (field === 'sourceAccounts') {
        out.sourceAccounts = mergeArrayByChangedIds(remote.sourceAccounts, previous.sourceAccounts, next.sourceAccounts);
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(previous, field) || stableJson(previous[field]) !== stableJson(next[field])) out[field] = next[field];
    });
    Object.keys(previous).forEach(function(field) {
      if (field === 'projects' || field === 'weekOrderByMonth' || field === 'sourceAccounts' || Object.prototype.hasOwnProperty.call(next, field)) return;
      if (stableJson(remote[field]) === stableJson(previous[field])) delete out[field];
    });
    var deletedMap = {};
    var deletedIds = [];
    [remote.deletedProjectIds, next.deletedProjectIds].forEach(function(list) {
      (Array.isArray(list) ? list : []).forEach(function(id) {
        id = String(id || '');
        if (id && !deletedMap[id]) { deletedMap[id] = true; deletedIds.push(id); }
      });
    });
    out.deletedProjectIds = deletedIds;
    out.projects = mergeArrayByChangedIds(remote.projects, previous.projects, next.projects).filter(function(item) {
      var id = backendItemId(item);
      return !id || !deletedMap[id];
    });
    return JSON.stringify(out);
  }
  function mergeGoalsWithoutLoss(remoteValue, localValue) {
    var remote = parseJsonValue(remoteValue);
    var local = parseJsonValue(localValue);
    if (!remote || !local || !Array.isArray(remote.projects) || !Array.isArray(local.projects)) return localValue;
    var out = Object.assign({}, remote, local);
    out.weekOrderByMonth = mergeGoalWeekOrderByChanges(remote.weekOrderByMonth, {}, local.weekOrderByMonth);
    out.sourceAccounts = mergeArrayByChangedIds(remote.sourceAccounts, [], local.sourceAccounts);
    var deletedMap = {};
    var deletedIds = [];
    [remote.deletedProjectIds, local.deletedProjectIds].forEach(function(list) {
      (Array.isArray(list) ? list : []).forEach(function(id) {
        id = String(id || '');
        if (id && !deletedMap[id]) { deletedMap[id] = true; deletedIds.push(id); }
      });
    });
    out.deletedProjectIds = deletedIds;
    var positions = {};
    out.projects = remote.projects.slice();
    out.projects.forEach(function(item, index) {
      var id = backendItemId(item);
      if (id) positions[id] = index;
    });
    local.projects.forEach(function(item) {
      var id = backendItemId(item);
      if (id && deletedMap[id]) return;
      if (id && positions[id] != null) out.projects[positions[id]] = item;
      else {
        if (id) positions[id] = out.projects.length;
        out.projects.push(item);
      }
    });
    out.projects = out.projects.filter(function(item) {
      var id = backendItemId(item);
      return !id || !deletedMap[id];
    });
    return JSON.stringify(out);
  }
  async function prepareValueForWrite(key, value, previousValue, scope) {
    var scopedCash = serverOnlyMode && scope && /^avitolog_assets_/.test(key);
    if (!isProjectsStorageKey(key) && !isClientsStorageKey(key) && !isGoalsStorageKey(key) && !scopedCash) return value;
    try {
      var rows = await readRemote();
      var row = (rows || []).find(function (item) { return item && item.storage_key === key; });
      if (!row || !row.value_text) return value;
      if (scopedCash) {
        if (String(row.value_text) !== String(previousValue || '') && String(row.value_text) !== String(value)) {
          throw new Error('Cash changed on the server; the unsaved draft is retained');
        }
        return value;
      }
      if (isClientsStorageKey(key)) {
        return previousValue ? mergeClientsValue(row.value_text, previousValue, value) : mergeClientsWithoutLoss(row.value_text, value);
      }
      if (isGoalsStorageKey(key)) {
        return previousValue ? mergeGoalsValue(row.value_text, previousValue, value) : mergeGoalsWithoutLoss(row.value_text, value);
      }
      if (!previousValue) return mergeProjectsWithoutLoss(row.value_text, value);
      return mergeProjectsValue(row.value_text, previousValue, value);
    } catch (e) {
      if (scope) throw e;
      return value;
    }
  }
  function writeLabelForKey(key) {
    return coreKeys[key] ? 'CRM/проекты' : (isFinanceKey(key) ? 'кассу/цели' : 'КП/ADS');
  }
  function drainPendingWrite(key) {
    if (writeInFlight[key] || statePatchLocks[key]) {
      clearTimeout(timers[key]);
      timers[key] = setTimeout(function () { timers[key] = null; drainPendingWrite(key); }, 250);
      return;
    }
    var pending = pendingWrites[key];
    if (!pending) return;
    if (!pendingWriteMatchesScope(pending)) { delete pendingWrites[key]; return; }
    writeInFlight[key] = true;
    if (window.AVBSaveStatus) setStatus('Supabase: сохраняю ' + writeLabelForKey(key) + '...', false, key);
    var shouldWriteNext = false;
    var retryDelay = 0;
    var task = prepareValueForWrite(key, pending.value, pending.previousValue, pending.scope).then(function (prepared) {
      if (!pendingWriteMatchesScope(pending)) return null;
      return writeKey(key, prepared, pending.scope, pending.previousValue, pending.cashStartedAt || pending.ts).then(function (result) {
        return { result: result, prepared: prepared };
      });
    }).then(function (payload) {
      if (!payload || !pendingWriteMatchesScope(pending)) return;
      var confirmed = typeof payload.result.value_text === 'string' ? payload.result.value_text : payload.prepared;
      if (pendingWrites[key] === pending) {
        applyStorageValue(key, confirmed);
        delete pendingWrites[key];
        clearDirty(key);
        clearPendingPayload(key);
        setStatus('Supabase: сохранено · версия ' + payload.result.revision, false, key);
      } else {
        var nextPending = pendingWrites[key];
        if (nextPending && pendingWriteMatchesScope(nextPending)) {
          // Rebase only edits made after this request started; keep remote rows and calendar entries.
          if (isProjectsStorageKey(key)) nextPending.value = mergeProjectsValue(confirmed, pending.value, nextPending.value);
          else if (isClientsStorageKey(key)) nextPending.value = mergeClientsValue(confirmed, pending.value, nextPending.value);
          else if (isGoalsStorageKey(key)) nextPending.value = mergeGoalsValue(confirmed, pending.value, nextPending.value);
          nextPending.previousValue = confirmed;
          rememberPendingPayload(key, nextPending.value, nextPending.previousValue, nextPending.cashStartedAt || nextPending.ts);
          applyStorageValue(key, confirmed, nextPending.value);
        }
        shouldWriteNext = true;
        setStatus('Supabase: дописываю свежую версию...', false, key);
      }
    }).catch(function (error) {
      retryDelay = 5000;
      if (isSessionExpiredError(error)) { showReauthStatus('Supabase write'); return; }
      setStatus('Ошибка записи: ' + error.message, true, key);
    }).finally(function () {
      writeInFlight[key] = false;
      if (writeInFlightTasks[key] === task) delete writeInFlightTasks[key];
      if (shouldWriteNext || pendingWrites[key]) schedulePendingWrite(key, retryDelay);
    });
    writeInFlightTasks[key] = task;
  }
  function schedulePendingWrite(key, delay) {
    clearTimeout(timers[key]);
    timers[key] = setTimeout(function () {
      timers[key] = null;
      drainPendingWrite(key);
    }, delay);
  }
  function flushDeferredPendingWrites() {
    Object.keys(pendingWrites).forEach(function (key) {
      if (!timers[key]) schedulePendingWrite(key, 0);
    });
  }
  async function restoreScopedPendingWrites() {
    if (!serverOnlyMode) return;
    var scope = pendingWriteScope();
    if (!scope) return;
    var shadowRows = await readShadowLiveAll();
    if (scope !== pendingWriteScope()) return;
    var keys = await readDirtyKeysWithShadow(shadowRows);
    if (scope !== pendingWriteScope()) return;
    keys.forEach(function(key) {
      if (!isAllowed(key) || !isCurrentProfileWritableKey(key) || pendingWrites[key]) return;
      var payload = readPendingPayloadCached(key, shadowRows);
      if (payload) pendingWrites[key] = payload;
    });
  }
  function queueWrite(key, value, previousValue) {
    if (!isAllowed(key)) return;
    if (!isCurrentProfileWritableKey(key)) return;
    if (String(value == null ? '' : value) === String(previousValue == null ? '' : previousValue)) return;
    var scope = pendingWriteScope();
    if (serverOnlyMode && !scope) return;
    if (serverOnlyMode && initialSyncReady && window.AVITOLOG_EDIT_HISTORY) {
      try { window.AVITOLOG_EDIT_HISTORY.record(key, String(previousValue == null ? '' : previousValue), String(value == null ? '' : value)); } catch (historyError) {}
    }
    lastLocalWriteAt = Date.now();
    var enabled = coreKeys[key] ? coreEnabled : (isFinanceKey(key) ? financeEnabled : (isContentKey(key) && contentEnabled));
    if (!enabled && !serverOnlyMode) return;
    var earlierPending = pendingWrites[key];
    if (earlierPending && pendingWriteMatchesScope(earlierPending)) previousValue = earlierPending.previousValue;
    var cashStartedAt = earlierPending && pendingWriteMatchesScope(earlierPending) && (earlierPending.cashStartedAt || earlierPending.ts) || Date.now();
    pendingWrites[key] = { value: String(value == null ? '' : value), previousValue: String(previousValue == null ? '' : previousValue), scope: scope, ts: Date.now(), cashStartedAt: cashStartedAt };
    rememberPendingPayload(key, value, previousValue, cashStartedAt);
    markDirty(key);
    setStatus('Supabase: сохраняю ' + writeLabelForKey(key) + '...', false, key);
    if (serverOnlyMode && !initialSyncReady) return;
    var delay = (isClientsStorageKey(key) || key.indexOf('projects') >= 0 || isFinanceKey(key)) ? 0 : 700;
    schedulePendingWrite(key, delay);
  }
  function flushPendingWritesKeepalive() {
    // Scoped drafts survive reload; an unchecked unload write could bypass merging.
    if (serverOnlyMode) return;
    Object.keys(pendingWrites).forEach(function (key) {
      var pending = pendingWrites[key];
      if (!pending || !pendingWriteMatchesScope(pending)) return;
      try { clearTimeout(timers[key]); } catch (e0) {}
      writeKeyKeepalive(key, pending.value);
    });
  }
  window.addEventListener('pagehide', flushPendingWritesKeepalive);
  window.addEventListener('beforeunload', flushPendingWritesKeepalive);
  async function readRemote() {
    var sashaProfile = typeof window !== 'undefined' && window.AVITOLOG_KEY_SUFFIX === '_sasha';
    var scope = pendingWriteScope();
    var response = await authFetch(cfg.url + '/rest/v1/rpc/read_frontend_state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_sasha: !!sashaProfile })
    }, scope);
    if (!serverOnlyMode && !response.ok && response.status === 404) {
      response = await authFetch(cfg.url + '/rest/v1/frontend_state_records?select=storage_key,value_text,revision,updated_at&order=storage_key', {}, scope);
    }
    if (!response.ok) throw new Error((await response.text()) || 'frontend_state_records read failed');
    var rows = await response.json();
    if (scope && scope !== pendingWriteScope()) throw new Error('Account changed during server read');
    if (!Array.isArray(rows)) throw new Error('Server did not confirm the profile snapshot');
    var seen = Object.create(null);
    rows.forEach(function (row) {
      if (!row || typeof row.storage_key !== 'string' || typeof row.value_text !== 'string') throw new Error('Invalid profile snapshot');
      if (seen[row.storage_key]) throw new Error('Ambiguous profile snapshot: duplicate storage key');
      seen[row.storage_key] = true;
    });
    if (serverOnlyMode && window.AVBStartupCache) {
      var cacheOwner = window.__avitologBackendCachedViewScope();
      rows.forEach(function (row) {
        if (row.storage_key === 'avitolog_projects' + (sashaProfile ? '_sasha' : '')) window.AVBStartupCache.rememberProjects(cacheOwner, row.storage_key, row.value_text);
      });
    }
    return rows;
  }
  var cashRolloverInFlight = false;
  window.__avitologCashRollover = async function (contextOk, plan) {
    if (cashRolloverInFlight || !serverOnlyMode || !initialSyncReady || isServerOnlySashaViewer() ||
        typeof contextOk !== 'function' || !contextOk() || typeof plan !== 'function') return false;
    var scope = pendingWriteScope();
    if (!scope) return false;
    cashRolloverInFlight = true;
    var locked = [], changed = [];
    function safe() { return scope === pendingWriteScope() && contextOk(); }
    function busy(key) { return !!(pendingWrites[key] || writeInFlight[key] || statePatchLocks[key]); }
    try {
      var ready = await authFetch(cfg.url + '/rest/v1/rpc/avitolog_cash_rollover_ready_v1', { method: 'POST',
        headers: { 'Content-Type':'application/json' }, body: '{}' }, scope);
      if (!ready.ok || !safe()) return false;
      var month = await ready.json();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false;
      var rows = await readRemote();
      if (!safe()) return false;
      var task = plan(rows, month);
      if (!task || !task.edits.length || task.checks.some(function(check) { return busy(check.key); })) return false;
      locked = task.checks.map(function(check) { statePatchLocks[check.key] = true; return check.key; });
      var confirmed = await cashCas(task.checks, task.edits, scope, month);
      if (!safe()) return false; // server acknowledged; next profile read refreshes
      confirmed.forEach(function(row) {
        if (pendingWrites[row.storage_key] || Number(appliedRevisions[row.storage_key] || 0) > row.revision) return;
        rememberRevision(row.storage_key,row.revision);
        applyStorageValue(row.storage_key,task.edits.find(function(e) { return e.key === row.storage_key; }).value);
        changed.push(row.storage_key);
      });
      refreshOpenScreensAfterRemoteApply(changed,[]);
      return true;
    } finally {
      locked.forEach(function(key) { delete statePatchLocks[key]; if (pendingWrites[key]) schedulePendingWrite(key,0); });
      cashRolloverInFlight = false;
    }
  };
  async function ensureSashaTeamMember() {
    if (window.AVITOLOG_BACKEND_PREVIEW) return;
    var data = sessionData();
    var email = String((data && data.email) || '').toLowerCase();
    if (!email || email === 'cyplakovaleksandr153@gmail.com') return;
    var flag = 'avitolog_backend_sasha_member_checked_v2';
    try {
      if (sessionStorage.getItem(flag) === '1') return;
      sessionStorage.setItem(flag, '1');
    } catch (eFlag) {}
    try {
      await fetch(cfg.url + '/rest/v1/rpc/add_team_member_by_email', {
        method: 'POST',
        headers: await headers({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ p_email: 'cyplakovaleksandr153@gmail.com' })
      });
    } catch (e) {}
  }
  function isStaleRemoteRow(row) {
    var t = Date.parse((row && row.updated_at) || '');
    return !!t && (Date.now() - t) > 12 * 60 * 60 * 1000;
  }
  function shouldKeepLocalOverStaleRemote(row, localValue) {
    if (!serverOnlyMode || !row || !localValue || localValue === (row.value_text || '')) return false;
    if (!isCurrentProfileWritableKey(row.storage_key) || !isStaleRemoteRow(row)) return false;
    if (!hasProfileData(row.storage_key, localValue)) return false;
    return profileValueScore(row.storage_key, localValue) > profileValueScore(row.storage_key, row.value_text || '');
  }
  function shouldKeepLocalOverOlderLowerRemote(row, localValue, shadowRows) {
    if (!serverOnlyMode || !row || !localValue || localValue === (row.value_text || '')) return false;
    if (!isCurrentProfileWritableKey(row.storage_key) || !hasProfileData(row.storage_key, localValue)) return false;
    var localScore = profileValueScore(row.storage_key, localValue);
    var remoteScore = profileValueScore(row.storage_key, row.value_text || '');
    if (localScore <= remoteScore) return false;
    var localTs = 0;
    try { localTs = Date.parse((shadowRows && shadowRows[row.storage_key] && shadowRows[row.storage_key].updatedAt) || '') || 0; } catch (eLocalTs) {}
    var remoteTs = Date.parse((row && row.updated_at) || '') || 0;
    return !remoteTs || !localTs || localTs > remoteTs + 1000;
  }
  function pickLocalApplyCandidate(row, localValue, shadowRows) {
    if (!serverOnlyMode || !row || !isCurrentProfileWritableKey(row.storage_key)) return localValue || '';
    var remoteValue = row.value_text || '';
    var bestValue = localValue || '';
    var bestScore = profileValueScore(row.storage_key, bestValue);
    var remoteScore = profileValueScore(row.storage_key, remoteValue);
    var remoteTs = Date.parse((row && row.updated_at) || '') || 0;
    var shadowRow = shadowRows && shadowRows[row.storage_key];
    var shadowValue = shadowRow ? String(shadowRow.value || '') : '';
    if (shadowValue && shadowValue !== remoteValue && hasProfileData(row.storage_key, shadowValue)) {
      var shadowScore = profileValueScore(row.storage_key, shadowValue);
      var shadowTs = Date.parse((shadowRow && shadowRow.updatedAt) || '') || 0;
      if (shadowScore > Math.max(bestScore, remoteScore) && (!remoteTs || !shadowTs || shadowTs > remoteTs + 1000)) {
        bestValue = shadowValue;
      }
    }
    return bestValue;
  }
  async function applyRemoteRows(rows, options) {
    options = options || {};
    var remoteKeys = {};
    var appliedKeys = [];
    var fallbackKeys = [];
    var mergedWrites = [];
    // The first server-only pull replaces plain cache. Owner-scoped unsent
    // drafts are restored separately, after this authoritative baseline.
    var authoritativeInitial = !!options.authoritativeInitial;
    var shadowRows = serverOnlyMode || authoritativeInitial ? null : await readShadowLiveAll();
    (rows || []).forEach(function (row) {
      if (!isAllowed(row.storage_key)) return;
      remoteKeys[row.storage_key] = true;
      if (authoritativeInitial) {
        // Live edits are scoped intents, not the stale browser cache being replaced.
        if (pendingWrites[row.storage_key] && pendingWriteMatchesScope(pendingWrites[row.storage_key])) return;
        try { clearTimeout(timers[row.storage_key]); } catch (eInitialTimer) {}
        delete timers[row.storage_key];
        delete pendingWrites[row.storage_key];
        rememberRevision(row.storage_key, row.revision);
        appliedKeys.push(row.storage_key);
        if (!applyStorageValue(row.storage_key, row.value_text || '')) fallbackKeys.push(row.storage_key);
        return;
      }
      var localBeforeApply = '';
      try { localBeforeApply = localStorage.getItem(row.storage_key) || ''; } catch (localReadError) {}
      // Background reads must never promote a fuller browser cache into business data.
      if (!serverOnlyMode) localBeforeApply = pickLocalApplyCandidate(row, localBeforeApply, shadowRows);
      if (!serverOnlyMode && (shouldKeepLocalOverOlderLowerRemote(row, localBeforeApply, shadowRows) || shouldKeepLocalOverStaleRemote(row, localBeforeApply))) {
        markDirty(row.storage_key);
        rememberPendingPayload(row.storage_key, localBeforeApply, row.value_text || '');
        mergedWrites.push({ key: row.storage_key, value: localBeforeApply, previousValue: row.value_text || '', staleLocalRecovery: true });
        return;
      }
      var pendingPayload = readPendingPayloadCached(row.storage_key, shadowRows);
      var hasDirtyCandidate = serverOnlyMode ? isCurrentProfileWritableKey(row.storage_key) && !!pendingPayload && pendingWriteMatchesScope(pendingPayload) : isRecentlyDirty(row.storage_key) || pendingPayload;
      if (serverOnlyMode && hasDirtyCandidate) {
        // One write queue owns draft retries, including edits made during a save.
        if (!pendingWrites[row.storage_key]) {
          pendingWrites[row.storage_key] = pendingPayload;
          schedulePendingWrite(row.storage_key, 0);
        }
        return;
      }
      if (serverOnlyMode && hasDirtyCandidate && !pendingPayload && (isFinanceKey(row.storage_key) || coreKeys[row.storage_key])) {
        var dirtyValue = pendingPayload ? pendingPayload.value : localBeforeApply;
        var dirtyScore = profileValueScore(row.storage_key, dirtyValue || '');
        var remoteScore = profileValueScore(row.storage_key, row.value_text || '');
        var dirtyTime = Number((pendingPayload && pendingPayload.ts) || 0);
        if (!dirtyTime) {
          try { dirtyTime = Date.parse((shadowRows && shadowRows[row.storage_key] && shadowRows[row.storage_key].updatedAt) || '') || 0; } catch (eDirtyTime) {}
        }
        var remoteTime = Date.parse((row && row.updated_at) || '') || 0;
        var remoteIsSafer = dirtyScore < remoteScore ||
          (dirtyScore === remoteScore && dirtyTime && remoteTime && dirtyTime <= remoteTime);
        if (remoteIsSafer) {
          try { clearTimeout(timers[row.storage_key]); } catch (eTimer) {}
          delete timers[row.storage_key];
          delete pendingWrites[row.storage_key];
          clearDirty(row.storage_key);
          clearPendingPayload(row.storage_key);
          pendingPayload = null;
          hasDirtyCandidate = false;
        }
      }
      if (hasDirtyCandidate && (localBeforeApply || pendingPayload)) {
        mergedWrites.push({
          key: row.storage_key,
          value: pendingPayload ? pendingPayload.value : localBeforeApply,
          previousValue: pendingPayload ? pendingPayload.previousValue : '',
          scope: pendingPayload ? pendingPayload.scope : '',
          dirtyRetry: true
        });
        return;
      }
      if (pendingWrites[row.storage_key]) return;
      if (isOlderOrSameRevision(row.storage_key, row.revision) && (Number(row.revision) < Number(appliedRevisions[row.storage_key]) || localBeforeApply === row.value_text)) return;
      rememberRevision(row.storage_key, row.revision);
      appliedKeys.push(row.storage_key);
      var shouldMerge = false;
      var mergedState = shouldMerge ? mergeRemoteWithLocalValue(row.storage_key, row.value_text || '', localBeforeApply) : { value: row.value_text, changed: false };
      var valueToApply = mergedState.value;
      if (mergedState.changed) mergedWrites.push({ key: row.storage_key, value: valueToApply });
      if (!applyStorageValue(row.storage_key, valueToApply)) fallbackKeys.push(row.storage_key);
    });
    refreshOpenScreensAfterRemoteApply(appliedKeys, fallbackKeys);
    try {
      document.dispatchEvent(new CustomEvent('avitolog:backend-remote-applied', {
        detail: { keys: appliedKeys.slice(), remoteKeys: remoteKeys, fallbackKeys: fallbackKeys.slice() }
      }));
    } catch (appliedEventError) {}
    if (mergedWrites.length) {
      var mergedAppliedKeys = [];
      var mergedFallbackKeys = [];
      for (var mw = 0; mw < mergedWrites.length; mw++) {
        var preparedMerged = await prepareValueForWrite(mergedWrites[mw].key, mergedWrites[mw].value, mergedWrites[mw].previousValue || '', mergedWrites[mw].scope);
        await writeKey(mergedWrites[mw].key, preparedMerged, mergedWrites[mw].scope, mergedWrites[mw].previousValue);
        mergedAppliedKeys.push(mergedWrites[mw].key);
        if (!applyStorageValue(mergedWrites[mw].key, preparedMerged)) mergedFallbackKeys.push(mergedWrites[mw].key);
        clearDirty(mergedWrites[mw].key);
        clearPendingPayload(mergedWrites[mw].key);
      }
      refreshOpenScreensAfterRemoteApply(mergedAppliedKeys, mergedFallbackKeys);
    }
    return { remoteKeys: remoteKeys, appliedKeys: appliedKeys, mergedWrites: mergedWrites };
  }
  window.__avitologBackendPullNow = async function () {
    if (serverOnlyMode && !initialSyncReady) {
      var initial = await initialReadDone;
      if (!initial.ok) throw new Error(initial.message);
      return initial;
    }
    var scope = pendingWriteScope();
    if (currentPull && currentPullScope === scope) return currentPull;
    var task = (async function () {
      var rows = await readRemote();
      if (scope !== pendingWriteScope()) throw new Error('Account changed during server read');
      var res = await applyRemoteRows(rows);
      return { ok: true, applied: res.appliedKeys.length, keys: res.appliedKeys };
    })();
    currentPull = task;
    currentPullScope = scope;
    try { return await task; } finally { if (currentPull === task) { currentPull = null; currentPullScope = ''; } }
  };
  async function agencyAdsRpc(name, extra) {
    if (!initialSyncReady) throw new Error('initial_sync_pending');
    var organization = cfg.profileOrganizations && cfg.profileOrganizations.fil;
    if (!organization) throw new Error('agency_not_configured');
    var expected = pendingWriteScope();
    if (!expected) throw new Error('auth_required');
    var response = await authFetch(cfg.url + '/rest/v1/rpc/' + name, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ p_organization_id: organization }, extra || {}))
    }, expected);
    if (expected !== pendingWriteScope()) throw new Error('context_changed');
    if (!response.ok) { var error = new Error(response.status === 401 ? 'auth_required' : response.status === 403 ? 'agency_forbidden' : 'shared_ads_unavailable'); error.status = response.status; throw error; }
    return response.json();
  }
  // Private AVITO diary. Filter on the backend before data reaches the browser; existing RLS is the security boundary.
  window.__avitologReadWorkJournal = async function (month) {
    var expected = pendingWriteScope(), owner = 'aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49', organization = cfg.profileOrganizations && cfg.profileOrganizations.fil;
    if (!serverOnlyMode || !expected || !organization || window.AVITOLOG_KEY_SUFFIX === '_sasha' || backendIdentity().id !== owner || !/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('journal_context_unavailable');
    var parts=month.split('-').map(Number), next=new Date(Date.UTC(parts[0],parts[1],1)).toISOString().slice(0,7);
    var start=month+'-01T00:00:00+03:00', end=next+'-01T00:00:00+03:00', rows=[], offset=0, size=200;
    var params=new URLSearchParams({select:'id,source,source_id,project,direction,title,result,status,started_at,completed_at,correction_count,elapsed_minutes,active_minutes,updated_at',project:'eq.avitoboss',organization_id:'eq.'+organization,owner_id:'eq.'+owner,or:'(and(completed_at.gte.'+start+',completed_at.lt.'+end+'),and(completed_at.is.null,updated_at.gte.'+start+',updated_at.lt.'+end+'))',order:'updated_at.desc,source.asc,source_id.asc',limit:String(size)});
    do {
      params.set('offset',String(offset));
      var response=await authFetch(cfg.url+'/rest/v1/work_journal_entries?'+params.toString(),{method:'GET',signal:AbortSignal.timeout(30000)},expected);
      if(expected!==pendingWriteScope())throw new Error('context_changed');
      if(!response.ok)throw new Error(response.status===403?'journal_forbidden':'journal_unavailable');
      var batch=await response.json();if(expected!==pendingWriteScope())throw new Error('context_changed');
      if(!Array.isArray(batch)||batch.length>size||batch.some(function(e){return !e||e.project!=='avitoboss';}))throw new Error('journal_invalid_response');
      rows=rows.concat(batch);offset+=batch.length;
      if(batch.length<size)break;
      if(offset>=20000)throw new Error('journal_month_limit');
    }while(true);
    return {schema:'work-journal/v1',month:month,entries:rows.map(function(e){return {id:e.id,source:e.source,sourceId:e.source_id,project:e.project,direction:e.direction,title:e.title,result:e.result,status:e.status,startedAt:e.started_at,completedAt:e.completed_at,correctionCount:e.correction_count,elapsedMinutes:e.elapsed_minutes,activeMinutes:e.active_minutes,updatedAt:e.updated_at};})};
  };
  window.__avitologReadAgencyAds = function () { return agencyAdsRpc('read_agency_ads'); };
  window.__avitologReadAgencyAdsPeriod = async function (period, refresh) {
    if (!initialSyncReady) throw new Error('initial_sync_pending');
    var organization = cfg.profileOrganizations && cfg.profileOrganizations.fil, expected = pendingWriteScope();
    if (!organization || !expected || !period || !/^\d{4}-\d{2}-\d{2}$/.test(period.dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(period.dateTo)) throw new Error('invalid_period');
    var response = await authFetch(cfg.url + '/functions/v1/agency-ads-history', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({organizationId:organization,dateFrom:period.dateFrom,dateTo:period.dateTo,refresh:refresh===true}),signal:AbortSignal.timeout(120000)},expected);
    if (expected !== pendingWriteScope()) throw new Error('context_changed');
    var value = await response.json();if (!response.ok || !value.ok) throw new Error(value.error || 'history_unavailable');return value;
  };
  window.__avitologTelegramLeadsRequest = async function (action, payload) {
    if (['snapshot','configure','settings','assign','pin','folder'].indexOf(action) < 0 || !initialSyncReady || !serverOnlyMode || action !== 'snapshot' && isServerOnlySashaViewer()) throw new Error('telegram_context_unavailable');
    var expected = pendingWriteScope(), organization = cfg.profileOrganizations && cfg.profileOrganizations.fil;
    if (!expected || !organization) throw new Error('auth_required');
    var response = await authFetch(cfg.url + '/functions/v1/telegram-leads/' + action + '?organization_id=' + encodeURIComponent(organization), {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload || {}), signal:AbortSignal.timeout(60000)}, expected);
    if (expected !== pendingWriteScope()) throw new Error('context_changed');
    var result; try { result = await response.json(); } catch (_) { throw new Error('telegram_unavailable'); }
    if (!response.ok || result.ok !== true) throw new Error(result.error || 'telegram_unavailable');
    return result;
  };
  window.__avitologTelegramRequest = async function (action, payload) {
    var routes = { config: ['GET','config'], connect: ['POST','connect'], targets: ['POST','targets'], settings: ['PUT','settings'], send: ['POST','send'], jobs: ['GET','jobs'], assets: ['POST','assets'], example: ['POST','example'] };
    if (!Object.prototype.hasOwnProperty.call(routes,action) || !initialSyncReady || !serverOnlyMode || isServerOnlySashaViewer()) throw new Error('telegram_context_unavailable');
    var expected = pendingWriteScope(), profile = window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'sasha' : 'fil';
    var organization = cfg.profileOrganizations && cfg.profileOrganizations[profile];
    if (!expected || !organization) throw new Error('auth_required');
    var multipart = action === 'send' || action === 'assets';
    var requestHeaders = await headers(multipart ? {} : { 'Content-Type':'application/json' });
    assertPendingWriteScope(expected, String(requestHeaders.Authorization || '').replace(/^Bearer\s+/i,''));
    var endpoint = cfg.url + '/functions/v1/telegram-delivery/' + routes[action][1] + '?organization_id=' + encodeURIComponent(organization) + '&profile=' + profile;
    var response;
    try { response = await fetch(endpoint, { method:routes[action][0], headers:requestHeaders, body:routes[action][0] === 'GET' ? undefined : multipart ? payload : JSON.stringify(payload || {}), credentials:'omit', redirect:'error', signal:AbortSignal.timeout(multipart ? 120000 : 45000) }); }
    catch (_) { throw new Error(multipart ? 'send_unknown' : 'telegram_unavailable'); }
    if (expected !== pendingWriteScope()) throw new Error('context_changed');
    var result; try { result = await response.json(); } catch (_) { throw new Error(action === 'send' ? 'send_unknown' : 'telegram_unavailable'); }
    if (!response.ok || result.ok !== true) throw new Error(typeof result.error === 'string' ? result.error : action === 'send' ? 'send_unknown' : 'telegram_unavailable');
    return result;
  };
  window.__avitologBackendCommitStatePatch = async function (keys, build) {
    var scope = pendingWriteScope();
    if (!serverOnlyMode || !initialSyncReady || !scope || isServerOnlySashaViewer() || typeof build !== 'function' || !Array.isArray(keys) || !keys.length || keys.length > 2 || new Set(keys).size !== keys.length || keys.some(function(key) { return !/^avitolog_(projects|clients)(_sasha)?$/.test(key) || !isCurrentProfileWritableKey(key); })) throw new Error('Сохранение недоступно в текущем режиме.');
    if (keys.some(isProjectsStorageKey) && typeof window.__projectsPrepareManualSave === 'function') window.__projectsPrepareManualSave();
    function busy() { return keys.some(function(key) { return statePatchLocks[key]; }); }
    for (var wait = 0; busy() && wait < 50; wait++) { await new Promise(function(resolve) { setTimeout(resolve, 100); }); if (scope !== pendingWriteScope()) throw new Error('Режим изменился; черновик оставлен в карте.'); }
    if (busy()) throw new Error('Предыдущая запись ещё выполняется. Повторите сохранение.');
    keys.forEach(function(key) { statePatchLocks[key] = true; clearTimeout(timers[key]); delete timers[key]; });
    try {
      // Reserve the queue before awaiting an older background write, so refreshes cannot starve a manual save.
      var idleTimer;
      try { await Promise.race([Promise.all(keys.map(function(key) { return writeInFlightTasks[key] || Promise.resolve(); })), new Promise(function(resolve,reject) { idleTimer = setTimeout(function() { reject(new Error('Синхронизация ещё выполняется. Черновик оставлен в карте.')); }, 20000); })]); }
      finally { clearTimeout(idleTimer); }
      if (scope !== pendingWriteScope()) throw new Error('Режим изменился; черновик оставлен в карте.');
      for (var attempt = 0; attempt < 3; attempt++) {
        var rows = await readRemote(), values = {}, byKey = {};
        if (scope !== pendingWriteScope()) throw new Error('Режим изменился; черновик оставлен в карте.');
        keys.forEach(function(key) { var row = rows.find(function(item) { return item.storage_key === key; }); if (row) { values[key] = row.value_text; byKey[key] = row; } });
        var proposed = build(Object.assign({}, values));
        if (!proposed || typeof proposed !== 'object' || Object.keys(proposed).some(function(key) { return keys.indexOf(key) < 0; })) throw new Error('Некорректные поля сохранения.');
        var updates = Object.keys(proposed).map(function(key) {
          if (!byKey[key] || !byKey[key].revision || typeof proposed[key] !== 'string') throw new Error('Сервер ещё не загрузил данные проекта.');
          var prepared = isProjectsStorageKey(key) ? mergeProjectsValue(values[key], values[key], proposed[key]) : mergeClientsValue(values[key], values[key], proposed[key]);
          var parsed = JSON.parse(prepared);
          if (isProjectsStorageKey(key) ? !parsed || !Array.isArray(parsed.projects) : !Array.isArray(parsed)) throw new Error('Некорректные данные проекта.');
          return { key: key, expected_revision: byKey[key].revision, value: prepared };
        }).filter(function(item) { return stableJson(JSON.parse(item.value)) !== stableJson(JSON.parse(values[item.key])); });
        if (scope !== pendingWriteScope()) throw new Error('Режим изменился; черновик оставлен в карте.');
        if (updates.length) {
          var response = await authFetch(cfg.url + '/rest/v1/rpc/' + (isSashaOwnerEditing() ? 'compare_and_swap_sasha_owner_edits' : 'compare_and_swap_frontend_edits'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_edits: updates }) }, scope);
          if (!response.ok) { var message = await response.text(); if (/40001|conflict/i.test(message) && attempt < 2) continue; throw new Error(/40001|conflict/i.test(message) ? 'Данные изменились в другом окне. Повторите сохранение.' : 'Сервер не подтвердил запись: ' + message.slice(0, 300)); }
          var saved = await response.json();
          if (scope !== pendingWriteScope()) throw new Error('Режим изменился; проверьте сохранение после входа.');
          if (!Array.isArray(saved) || saved.length !== updates.length || new Set(saved.map(function(row) { return row.storage_key; })).size !== saved.length || saved.some(function(row) { return !updates.some(function(item) { return item.key === row.storage_key; }) || !row.revision; })) throw new Error('Сервер не подтвердил все изменения.');
          saved.forEach(function(row) { rememberRevision(row.storage_key, row.revision); var item=updates.find(function(update){return update.key===row.storage_key;}); if(item && typeof row.value_text==='string')item.value=row.value_text; });
        }
        var applied = [];
        updates.forEach(function(item) { try { if (window.AVITOLOG_EDIT_HISTORY) window.AVITOLOG_EDIT_HISTORY.record(item.key, values[item.key], item.value); } catch (historyError) {} });
        keys.filter(function(key) { return byKey[key]; }).forEach(function(key) {
          var update = updates.find(function(item) { return item.key === key; });
          var item = update || { key: key, value: values[key] };
          var pending = pendingWrites[item.key];
          if (update && pending && pendingWriteMatchesScope(pending)) {
            try {
              var rebased = isProjectsStorageKey(item.key) ? mergeProjectsValue(item.value, pending.previousValue || values[item.key], pending.value) : mergeClientsValue(item.value, pending.previousValue || values[item.key], pending.value);
              pending.value = isProjectsStorageKey(item.key) ? mergeProjectsValue(rebased, values[item.key], item.value) : mergeClientsValue(rebased, values[item.key], item.value);
              pending.previousValue = item.value; rememberPendingPayload(item.key, pending.value, pending.previousValue);
            } catch (draftError) { /* Keep the original durable draft for its guarded retry. */ }
          } else if (pending && pendingWriteMatchesScope(pending)) {
            pending.value = isProjectsStorageKey(item.key) ? mergeProjectsValue(item.value, pending.previousValue || values[item.key], pending.value) : mergeClientsValue(item.value, pending.previousValue || values[item.key], pending.value);
            pending.previousValue = item.value; rememberPendingPayload(item.key, pending.value, pending.previousValue);
          }
          applyStorageValue(item.key, item.value, pending && pendingWriteMatchesScope(pending) ? pending.value : undefined); applied.push(item.key);
          if (isClientsStorageKey(item.key) && typeof window.__crmClientsApplyBackendValue === 'function') window.__crmClientsApplyBackendValue(item.key, item.value);
        });
        refreshOpenScreensAfterRemoteApply(applied, []);
        document.dispatchEvent(new CustomEvent('avitolog:backend-remote-applied', { detail: { keys: applied, confirmedPatch: true } }));
        setStatus('Supabase: изменения подтверждены сервером');
        return true;
      }
    } finally { keys.forEach(function(key) { delete statePatchLocks[key]; if (pendingWrites[key]) schedulePendingWrite(key, 0); }); }
  };
  window.__avitologApplyEditHistory = async function (edits, direction) {
    var scope = pendingWriteScope(), history = window.AVITOLOG_EDIT_HISTORY;
    if (!serverOnlyMode || !initialSyncReady || !scope || isServerOnlySashaViewer() || !history || !Array.isArray(edits) || !edits.length || edits.length > 12 || !/^(undo|redo)$/.test(direction)) throw new Error('history_unavailable');
    var keys = edits.map(function (edit) { if (!edit || !history.allowed(edit.key) || !isCurrentProfileWritableKey(edit.key)) throw new Error('history_forbidden'); return edit.key; });
    function busy() { return keys.some(function (key) { return pendingWrites[key] || writeInFlight[key] || statePatchLocks[key]; }); }
    for (var wait = 0; busy() && wait < 50; wait++) await new Promise(function (resolve) { setTimeout(resolve, 100); });
    if (busy()) throw new Error('history_pending');
    var rows = await readRemote();
    if (scope !== pendingWriteScope()) throw new Error('context_changed');
    var updates = edits.map(function (edit) {
      var row = rows.find(function (item) { return item.storage_key === edit.key; });
      if (!row || !row.revision) throw new Error('history_conflict');
      var current = JSON.parse(row.value_text), next = history.apply(current, edit.ops, direction);
      if ((isProjectsStorageKey(edit.key) || isGoalsStorageKey(edit.key)) && (!next || !Array.isArray(next.projects)) || (isClientsStorageKey(edit.key) || /^crm_tasks_v1/.test(edit.key)) && !Array.isArray(next)) throw new Error('history_conflict');
      if (isProjectsStorageKey(edit.key)) {
        (next.projects || []).forEach(function (project) {
          var previous = (current.projects || []).find(function (item) { return item.id === project.id; });
          if (previous && (previous.zone || 'active') !== (project.zone || 'active')) {
            if (typeof window.setProjectZoneIntent !== 'function') throw new Error('history_unavailable');
            window.setProjectZoneIntent(project, project.zone || 'active');
          }
          if (previous && !!previous.mustLaunchRequired !== !!project.mustLaunchRequired) {
            project.mustLaunchUpdatedAt = new Date().toISOString();
            project.mustLaunchManualClearedAt = project.mustLaunchRequired ? '' : project.mustLaunchUpdatedAt;
          }
        });
      }
      return { key: edit.key, expected_revision: row.revision, value: JSON.stringify(next) };
    });
    if (busy()) throw new Error('history_pending');
    var response = await authFetch(cfg.url + '/rest/v1/rpc/' + (isSashaOwnerEditing() ? 'compare_and_swap_sasha_owner_edits' : 'compare_and_swap_frontend_edits'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_edits: updates }) }, scope);
    if (!response.ok) { var message = await response.text(); throw new Error(/40001|conflict/i.test(message) ? 'history_conflict' : 'history_save_failed'); }
    var saved = await response.json();
    if (scope !== pendingWriteScope()) throw new Error('context_changed');
    if (!Array.isArray(saved) || saved.length !== updates.length) throw new Error('history_save_failed');
    saved.forEach(function (row) { rememberRevision(row.storage_key, row.revision); var item=updates.find(function(update){return update.key===row.storage_key;}); if(item && typeof row.value_text==='string')item.value=row.value_text; });
    var applied = [];
    updates.forEach(function (item) {
      if (pendingWrites[item.key] || writeInFlight[item.key]) return;
      try {
      applyStorageValue(item.key, item.value); applied.push(item.key);
      if (isClientsStorageKey(item.key) && typeof window.__crmClientsApplyBackendValue === 'function') window.__crmClientsApplyBackendValue(item.key, item.value);
      if (isGoalsStorageKey(item.key) && typeof window.__goalsApplyBackendValue === 'function') window.__goalsApplyBackendValue(item.key, item.value);
      if (isClientsStorageKey(item.key) && typeof window.getActiveClient === 'function') {
        var activeClient = window.getActiveClient(), clients = JSON.parse(item.value);
        var match = activeClient && clients.find(function (client) { return activeClient.client_id ? client.client_id === activeClient.client_id : activeClient.folderId && client.folderId === activeClient.folderId; });
        if (match) { if (typeof window.fillClientForm === 'function') window.fillClientForm(match); if (typeof window.setActiveClient === 'function') window.setActiveClient(match); }
      }
      } catch (historyViewError) { console.warn('History saved; view refresh is pending'); }
    });
    refreshOpenScreensAfterRemoteApply(applied, []);
    try { if (typeof window.crmTaskRender === 'function') window.crmTaskRender(); } catch (historyTaskViewError) {}
    document.dispatchEvent(new CustomEvent('avitolog:backend-remote-applied', { detail: { keys: applied, undoRedo: true } }));
    return true;
  };
  window.__avitologSaveAgencyAdsSettings = function (ids, mapping) {
    if (window.AVITOLOG_KEY_SUFFIX === '_sasha') return Promise.reject(new Error('read_only'));
    return agencyAdsRpc('save_agency_ads_settings', { p_selected: ids, p_source_map: mapping });
  };
  function refreshVisibleProfile() {
    if (!serverOnlyMode || !initialSyncReady || document.hidden || Date.now() - lastLocalWriteAt < 3500) return;
    window.__avitologBackendPullNow().catch(function (error) { if (isSessionExpiredError(error)) showReauthStatus('Supabase read'); });
  }
  window.addEventListener('focus', refreshVisibleProfile);
  document.addEventListener('visibilitychange', refreshVisibleProfile);
  window.__avitologBackendHistory = async function (key, limit) {
    var storageKey = String(key || 'avitolog_clients_sasha');
    var response = await fetch(cfg.url + '/rest/v1/rpc/frontend_state_history', {
      method: 'POST',
      headers: await headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ p_key: storageKey, p_limit: limit || 25 })
    });
    var rows = await response.json();
    if (!response.ok) throw new Error((rows && rows.message) || 'frontend_state_history failed');
    return (rows || []).map(function(row) {
      var score = profileValueScore(storageKey, row.value_text || '');
      return Object.assign({}, row, { score: score });
    });
  };
  window.__avitologBackendRestoreHistory = async function (key, auditId) {
    var storageKey = String(key || 'avitolog_clients_sasha');
    var scope = pendingWriteScope(), archiveBefore = null;
    if (isGuardedCashKey(storageKey)) {
      if (!serverOnlyMode || !initialSyncReady || !scope || !isCurrentProfileWritableKey(storageKey)) throw new Error('Восстановление кассы недоступно в этом профиле');
      var match = storageKey.match(/_month_(\d{4}-\d{2})$/);
      var ym=cashBusinessMonth(Date.now());
      if (!match || match[1] >= ym) throw new Error('Можно восстановить только закрытый архив. Текущая касса и база выбора не меняются.');
      if (pendingWrites[storageKey] || writeInFlight[storageKey] || statePatchLocks[storageKey]) throw new Error('Дождитесь окончания записи архива');
      var current = (await readRemote()).find(function(row){return row.storage_key===storageKey;});
      if (!current || scope !== pendingWriteScope()) throw new Error('Архив ещё не загружен или профиль изменился');
      archiveBefore = current;
    }
    var rows = await window.__avitologBackendHistory(storageKey, 100);
    var hit = rows.find(function(row) { return String(row.audit_id) === String(auditId); });
    if (!hit || !hit.value_text) throw new Error('Версия не найдена: ' + auditId);
    if (archiveBefore) {
      if (scope !== pendingWriteScope() || pendingWrites[storageKey] || writeInFlight[storageKey] || statePatchLocks[storageKey]) throw new Error('Архив или профиль изменился');
      statePatchLocks[storageKey]=true;
      try {
        var saved=await cashCas([{key:storageKey,revision:archiveBefore.revision}],[{key:storageKey,value:hit.value_text}],scope);
        if (scope === pendingWriteScope() && !pendingWrites[storageKey]) {
          rememberRevision(storageKey,saved[0].revision);
          applyStorageValue(storageKey,hit.value_text);
        }
      } finally { delete statePatchLocks[storageKey]; if (pendingWrites[storageKey]) schedulePendingWrite(storageKey,0); }
    } else {
      await writeKey(storageKey, hit.value_text);
      localStorage.setItem(storageKey, hit.value_text);
    }
    refreshOpenScreensAfterRemoteApply([storageKey]);
    return { ok: true, key: storageKey, audit_id: hit.audit_id, score: hit.score };
  };
  function restoreEsc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function(ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function restoreMonthKey(delta) {
    var d = new Date();
    d.setMonth(d.getMonth() + Number(delta || 0));
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }
  function restoreLabelForKey(key) {
    var labels = {
      avitolog_clients_sasha: 'CRM клиенты Саши',
      avitolog_projects_sasha: 'Проекты Саши',
      crm_tasks_v1_sasha: 'Задачи Саши',
      avitolog_assets_my_v2_sasha: 'Касса Саши',
      avitolog_goals_v1_sasha: 'CRM воронка Саши LIVE',
      avitolog_goal_achievements_v1_sasha: 'Достижения Саши'
    };
    return labels[key] || key.replace('avitolog_goals_v1_sasha_month_', 'CRM воронка Саши ');
  }
  function ensureRestoreStyles() {
    if (document.getElementById('backendRestoreStyles')) return;
    var st = document.createElement('style');
    st.id = 'backendRestoreStyles';
    st.textContent = [
      '.backend-restore-backdrop{position:fixed;inset:0;z-index:2147482500;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;padding:22px}',
      '.backend-restore-modal{width:min(980px,94vw);max-height:88vh;overflow:auto;background:#0d1724;border:1px solid rgba(53,208,255,.45);border-radius:18px;box-shadow:0 26px 90px #000;color:#e9f7ff;font:13px Segoe UI,Arial,sans-serif}',
      '.backend-restore-head{display:flex;align-items:center;gap:12px;padding:16px 18px;border-bottom:1px solid rgba(53,208,255,.22);position:sticky;top:0;background:#0d1724;z-index:2}',
      '.backend-restore-head b{font-size:18px}.backend-restore-close{margin-left:auto;background:#1c2a3c;border:1px solid #38516e;color:#fff;border-radius:9px;padding:8px 11px;cursor:pointer}',
      '.backend-restore-body{padding:16px 18px}.backend-restore-tabs{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}.backend-restore-tab{border:1px solid rgba(53,208,255,.35);background:#122235;color:#dff8ff;border-radius:10px;padding:8px 10px;font-weight:800;cursor:pointer}.backend-restore-tab.on{background:#18c99b;color:#061411}',
      '.backend-restore-row{display:grid;grid-template-columns:110px 140px 1fr 100px 120px;gap:10px;align-items:center;padding:10px;border:1px solid rgba(53,208,255,.18);border-radius:12px;margin-bottom:8px;background:rgba(255,255,255,.035)}',
      '.backend-restore-row small{color:#8ca5ba}.backend-restore-row button{background:#20d6a0;border:0;border-radius:9px;padding:8px 10px;font-weight:900;cursor:pointer;color:#061411}.backend-restore-row button.danger{background:#ff6b88;color:#24050b}',
      '.backend-restore-meta{white-space:nowrap;color:#9fe7ff}.backend-restore-preview{font-family:Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#d5e8f5}.backend-restore-status{color:#9fe7ff;margin-bottom:10px;font-weight:800}'
    ].join('');
    document.head.appendChild(st);
  }
  function restorePreviewForValue(key, value) {
    try {
      var parsed = JSON.parse(value || '');
      if (Array.isArray(parsed)) {
        return parsed.slice(0, 4).map(function(x) { return (x && (x.company || x.name || x.title)) || 'запись'; }).join(' · ');
      }
      if (parsed && Array.isArray(parsed.projects)) {
        return parsed.projects.slice(0, 4).map(function(x) { return (x && (x.name || x.title)) || 'проект'; }).join(' · ');
      }
    } catch (e) {}
    return String(value || '').slice(0, 120);
  }
  function defaultRestoreKeys() {
    var cur = restoreMonthKey(0);
    var prev = restoreMonthKey(-1);
    return [
      'avitolog_clients_sasha',
      'avitolog_goals_v1_sasha',
      'avitolog_goals_v1_sasha_month_' + cur,
      'avitolog_goals_v1_sasha_month_' + prev,
      'avitolog_projects_sasha',
      'avitolog_assets_my_v2_sasha',
      'crm_tasks_v1_sasha'
    ];
  }
  async function renderRestoreHistory(key) {
    var root = document.getElementById('backendRestoreList');
    var status = document.getElementById('backendRestoreStatus');
    if (!root || !status) return;
    status.textContent = 'Загружаю историю: ' + restoreLabelForKey(key) + '...';
    root.innerHTML = '';
    document.querySelectorAll('.backend-restore-tab').forEach(function(btn) {
      btn.classList.toggle('on', btn.getAttribute('data-key') === key);
    });
    try {
      var rows = await window.__avitologBackendHistory(key, 40);
      status.textContent = rows.length ? ('Версий найдено: ' + rows.length) : 'История пустая по этому разделу.';
      root.innerHTML = rows.map(function(row) {
        var dt = row.created_at ? new Date(row.created_at).toLocaleString('ru-RU') : '';
        var preview = restorePreviewForValue(key, row.value_text || '');
        return '<div class="backend-restore-row">' +
          '<div class="backend-restore-meta">#' + restoreEsc(row.audit_id) + '<br><small>rev ' + restoreEsc(row.revision || '') + '</small></div>' +
          '<div>' + restoreEsc(dt) + '<br><small>' + restoreEsc(row.action || '') + '</small></div>' +
          '<div class="backend-restore-preview" title="' + restoreEsc(preview) + '">' + restoreEsc(preview || 'без превью') + '</div>' +
          '<div><b>' + restoreEsc(row.score || 0) + '</b><br><small>вес</small></div>' +
          '<button type="button" class="danger" data-restore-key="' + restoreEsc(key) + '" data-audit-id="' + restoreEsc(row.audit_id) + '">Вернуть</button>' +
        '</div>';
      }).join('');
    } catch (error) {
      status.textContent = 'Ошибка истории: ' + (error && error.message ? error.message : String(error));
    }
  }
  window.__avitologBackendOpenRestore = function () {
    ensureRestoreStyles();
    var old = document.getElementById('backendRestoreModal');
    if (old) old.remove();
    var keys = defaultRestoreKeys();
    var wrap = document.createElement('div');
    wrap.id = 'backendRestoreModal';
    wrap.className = 'backend-restore-backdrop';
    wrap.innerHTML = '<div class="backend-restore-modal" role="dialog" aria-modal="true">' +
      '<div class="backend-restore-head"><b>🛟 Восстановление из Supabase</b><span>Выбери раздел и версию. Это перезапишет только выбранный ключ.</span><button type="button" class="backend-restore-close">Закрыть</button></div>' +
      '<div class="backend-restore-body"><div class="backend-restore-tabs">' +
        keys.map(function(k) { return '<button type="button" class="backend-restore-tab" data-key="' + restoreEsc(k) + '">' + restoreEsc(restoreLabelForKey(k)) + '</button>'; }).join('') +
      '</div><div id="backendRestoreStatus" class="backend-restore-status"></div><div id="backendRestoreList"></div></div>' +
    '</div>';
    document.body.appendChild(wrap);
    wrap.addEventListener('click', function(e) {
      if (e.target === wrap || e.target.closest('.backend-restore-close')) {
        wrap.remove();
        return;
      }
      var tab = e.target.closest('.backend-restore-tab');
      if (tab) {
        renderRestoreHistory(tab.getAttribute('data-key'));
        return;
      }
      var restoreBtn = e.target.closest('[data-restore-key][data-audit-id]');
      if (restoreBtn) {
        var k = restoreBtn.getAttribute('data-restore-key');
        var id = restoreBtn.getAttribute('data-audit-id');
        if (!confirm('Восстановить "' + restoreLabelForKey(k) + '" из версии #' + id + '?')) return;
        restoreBtn.disabled = true;
        restoreBtn.textContent = '...';
        window.__avitologBackendRestoreHistory(k, id)
          .then(function() {
            restoreBtn.textContent = 'Готово';
            renderRestoreHistory(k);
          })
          .catch(function(error) {
            restoreBtn.disabled = false;
            restoreBtn.textContent = 'Вернуть';
            alert('Ошибка восстановления: ' + (error && error.message ? error.message : String(error)));
          });
      }
    });
    renderRestoreHistory(keys[0]);
  };
  function scoreMoney(value) {
    return Number(String(value || '').replace(/[^0-9.-]/g, '')) || 0;
  }
  function profileValueScore(key, value) {
    if (!value) return 0;
    try {
      var parsed = JSON.parse(value);
      if ((key.indexOf('projects') >= 0 || key.indexOf('goals') >= 0) && parsed && Array.isArray(parsed.projects)) {
        var score = parsed.projects.length * 100;
        parsed.projects.forEach(function(p) {
          if (!p) return;
          if (Array.isArray(p.events)) score += p.events.length * 3;
          if (Array.isArray(p.childLineEvents)) {
            p.childLineEvents.forEach(function(arr) { if (Array.isArray(arr)) score += arr.length * 3; });
          }
          if (String(p.cardsActive || '').trim()) score += 20 + scoreMoney(p.cardsActive);
          if (Array.isArray(p.childLineCardsActive)) {
            p.childLineCardsActive.forEach(function(value) {
              if (String(value || '').trim()) score += 20 + scoreMoney(value);
            });
          }
          if (p.mustLaunchRequired) score += 20;
          if (p.cardsActiveUpdatedAt) score += 2;
          if (p.mustLaunchUpdatedAt) score += 2;
          if (p.name && String(p.name).trim() && String(p.name).trim() !== 'Новый проект') score += 5;
          score += scoreMoney(p.saleAmount || p.mainPrice || p.paid || 0);
        });
        return score;
      }
      if (/^avitolog_assets_/.test(key) && Array.isArray(parsed)) {
        return parsed.length * 1000000 + parsed.reduce(function(sum, row) {
          if (!row) return sum;
          return sum + scoreMoney(row.paid) + scoreMoney(row.expected) + scoreMoney(row.soldFor) + scoreMoney(row.toAgent);
        }, 0);
      }
      if (Array.isArray(parsed)) return parsed.length;
    } catch (e) {}
    return String(value || '').length ? 1 : 0;
  }
  async function pushCurrentProfileStateNow(options) {
    options = options || {};
    var startedAt = Date.now();
    for (var idleStep = 0; idleStep < 100 && Object.keys(writeInFlight).some(function(key) { return writeInFlight[key]; }); idleStep++) {
      await new Promise(function(resolve) { setTimeout(resolve, 50); });
    }
    var byKey = {};
    function addRecord(key, value, priority) {
      if (!key || !isAllowed(key) || !isCurrentProfileWritableKey(key) || isGuardedCashKey(key)) return;
      value = value || '';
      var score = profileValueScore(key, value);
      var current = byKey[key];
      priority = Number(priority || 0);
      if (!current || priority > current.priority || (priority === current.priority && score > current.score)) {
        byKey[key] = { key: key, value: value, score: score, priority: priority };
      }
    }
    function collectFromStore(store, stripPrefix, priority) {
      if (!store) return;
      try {
        for (var i = 0; i < store.length; i++) {
          var rawKey = store.key(i);
          if (!rawKey) continue;
          var key = rawKey;
          if (stripPrefix) {
            if (rawKey.indexOf(stripPrefix) !== 0) continue;
            key = rawKey.slice(stripPrefix.length);
          }
          var rawValue = store.getItem(rawKey) || '';
          addRecord(key, rawValue, priority);
          var pendingKey = key.indexOf(PENDING_PAYLOAD_PREFIX) === 0 ? key.slice(PENDING_PAYLOAD_PREFIX.length) : key;
          var pending = pendingPayloadFromRaw(pendingKey, rawValue);
          if (pending) addRecord(pending.key, pending.value, 4);
        }
      } catch (e) {}
    }
    collectFromStore(localStorage, '', 1);
    var shadowRows = await readShadowLiveAll();
    Object.keys(shadowRows || {}).forEach(function(key) {
      var row = shadowRows[key];
      var raw = row && row.value != null ? String(row.value) : '';
      addRecord(key, raw, 3);
      var pendingKey = key.indexOf(PENDING_PAYLOAD_PREFIX) === 0 ? key.slice(PENDING_PAYLOAD_PREFIX.length) : key;
      var pending = pendingPayloadFromRaw(pendingKey, raw);
      if (pending) addRecord(pending.key, pending.value, 4);
    });
    if (serverOnlyMode && !isServerOnlySashaViewer() && !options.skipNative) {
      var nativeStore = window.AVITOLOG_BACKEND_NATIVE_STORAGE;
      var prefix = typeof window.AVITOLOG_BACKEND_STORAGE_PREFIX === 'string' ? window.AVITOLOG_BACKEND_STORAGE_PREFIX : '';
      collectFromStore(nativeStore, '', 2);
      if (window.AVITOLOG_BACKEND_STORAGE_TARGET && prefix) collectFromStore(window.AVITOLOG_BACKEND_STORAGE_TARGET, prefix, 2);
    }
    (options.authoritativeRecords || []).forEach(function(record) {
      if (record && record.key) addRecord(record.key, String(record.value == null ? '' : record.value), 10);
    });
    var records = Object.keys(byKey).map(function(key) { return byKey[key]; });
    var remoteRowsForPush = records.some(function(record) {
      return isProjectsStorageKey(record.key) || isClientsStorageKey(record.key) || isGoalsStorageKey(record.key);
    }) ? await readRemote() : [];
    var remoteByKeyForPush = {};
    (remoteRowsForPush || []).forEach(function(row) {
      remoteByKeyForPush[row.storage_key] = String(row.value_text == null ? '' : row.value_text);
    });
    // The ordinary cash edit queue already has exact predecessors. Manual
    // save/forcepush must never convert a raw shadow backup into remote money.
    var cashRecords = (options.authoritativeRecords || []).filter(function(r) {
      return r && isGuardedCashKey(r.key) && isCurrentProfileWritableKey(r.key);
    });
    if (cashRecords.length && serverOnlyMode) {
      var cashScope = pendingWriteScope();
      function unsettled() { return cashRecords.some(function(r) { return pendingWrites[r.key] || writeInFlight[r.key] || statePatchLocks[r.key]; }); }
      for (var attempt=0;unsettled() && attempt<80;attempt++) {
        cashRecords.forEach(function(r) { if (pendingWrites[r.key] && !writeInFlight[r.key] && !statePatchLocks[r.key] && attempt===0) schedulePendingWrite(r.key,0); });
        await new Promise(function(resolve){ setTimeout(resolve,250); });
        if (cashScope !== pendingWriteScope()) throw new Error('Профиль изменился, касса не сохранена');
      }
      if (unsettled()) throw new Error('Супабейс не подтвердил изменения кассы; черновики оставлены');
      var actual = await readRemote();
      if (cashScope !== pendingWriteScope()) throw new Error('Профиль изменился, касса не сохранена');
      cashRecords.forEach(function(r) {
        var found=actual.find(function(remote) { return remote.storage_key===r.key; });
        if (!found && r.value==='[]' || found && stableJson(JSON.parse(found.value_text))===stableJson(JSON.parse(r.value))) return;
        throw new Error('Касса отличается от сервера. Проверьте изменения в открытой кассе.');
      });
    }
    var written = [];
    for (var j = 0; j < records.length; j++) {
      if (hasProfileData(records[j].key, records[j].value)) {
        if (isProjectsStorageKey(records[j].key) && remoteByKeyForPush[records[j].key]) {
          records[j].value = mergeProjectsWithoutLoss(remoteByKeyForPush[records[j].key], records[j].value);
        }
        if (isClientsStorageKey(records[j].key) && remoteByKeyForPush[records[j].key]) {
          records[j].value = mergeClientsWithoutLoss(remoteByKeyForPush[records[j].key], records[j].value);
        }
        if (isGoalsStorageKey(records[j].key) && remoteByKeyForPush[records[j].key]) {
          records[j].value = mergeGoalsWithoutLoss(remoteByKeyForPush[records[j].key], records[j].value);
        }
        await writeKey(records[j].key, records[j].value);
        written.push(records[j]);
      }
    }
    if (options.verify) {
      var remoteRows = await readRemote();
      var remoteByKey = {};
      (remoteRows || []).forEach(function(row) { remoteByKey[row.storage_key] = String(row.value_text == null ? '' : row.value_text); });
      var mismatches = written.filter(function(record) { return remoteByKey[record.key] !== String(record.value); });
      if (mismatches.length) throw new Error('Supabase не подтвердил ключи: ' + mismatches.map(function(row) { return row.key; }).join(', '));
      written.forEach(function(record) {
        var pendingWrite = pendingWrites[record.key];
        if (!pendingWrite || Number(pendingWrite.ts || 0) > startedAt || String(pendingWrite.value) !== String(record.value)) return;
        try { clearTimeout(timers[record.key]); } catch (e) {}
        delete timers[record.key];
        delete pendingWrites[record.key];
        clearDirty(record.key);
        clearPendingPayload(record.key);
      });
      return { count: written.length, verified: written.length, keys: written.map(function(row) { return row.key; }) };
    }
    return written.length;
  }
  async function forceSashaLegacyProjectsToServer() {
    if (!serverOnlyMode || window.AVITOLOG_KEY_SUFFIX !== '_sasha' || !isBackendSessionSasha()) return false;
    var raw = '';
    try { raw = window.AVITOLOG_BACKEND_NATIVE_STORAGE && window.AVITOLOG_BACKEND_NATIVE_STORAGE.getItem('avitolog_projects') || ''; } catch (eNative) {}
    if (!raw) { try { raw = localStorage.getItem('avitolog_projects') || ''; } catch (eLocal) {} }
    if (!hasProfileData('avitolog_projects_sasha', raw)) throw new Error('Не нашёл старые локальные проекты Саши avitolog_projects');
    await writeKey('avitolog_projects_sasha', raw);
    try { localStorage.setItem('avitolog_projects_sasha', raw); } catch (eSet) {}
    setStatus('Supabase: проекты Саши заменены локальной истиной');
    return true;
  }
  window.__avitologBackendForceSashaLegacyProjectsToServer = forceSashaLegacyProjectsToServer;
  window.__avitologBackendPushCurrentProfileNow = pushCurrentProfileStateNow;
  function hasProfileData(key, value) {
    if (!value) return false;
    try {
      var parsed = JSON.parse(value);
      if (key.indexOf('clients') >= 0 || key.indexOf('tasks') >= 0 || /^avitolog_assets_/.test(key) || /^avitolog_goal_achievements_v1/.test(key)) return Array.isArray(parsed) && parsed.length > 0;
      if (key.indexOf('projects') >= 0 || key.indexOf('goals') >= 0) return parsed && Array.isArray(parsed.projects) && parsed.projects.length > 0;
    } catch (e) {}
    return false;
  }
  async function retryDirtyLocalWrites() {
    var shadowRows = await readShadowLiveAll();
    var keys = await readDirtyKeysWithShadow(shadowRows);
    var written = 0;
    var writtenKeys = [];
    var fallbackKeys = [];
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var pendingPayload = await readPendingPayload(key, shadowRows);
      if (!isAllowed(key) || !isCurrentProfileWritableKey(key) || (!isRecentlyDirty(key) && !pendingPayload) || pendingWrites[key]) continue;
      var value = '';
      var previousValue = '';
      if (pendingPayload) {
        value = pendingPayload.value;
        previousValue = pendingPayload.previousValue;
      } else {
        try { value = localStorage.getItem(key) || ''; } catch (eLocal) {}
      }
      if (!hasProfileData(key, value)) continue;
      var prepared = await prepareValueForWrite(key, value, previousValue);
      await writeKey(key, prepared, pendingPayload && pendingPayload.scope, pendingPayload ? previousValue : undefined, pendingPayload && (pendingPayload.cashStartedAt || pendingPayload.ts));
      writtenKeys.push(key);
      if (!applyStorageValue(key, prepared)) fallbackKeys.push(key);
      clearDirty(key);
      clearPendingPayload(key);
      written++;
    }
    if (written) refreshOpenScreensAfterRemoteApply(writtenKeys, fallbackKeys);
    return written;
  }
  function clientMergeKey(item) {
    item = item || {};
    var id = String(item.client_id || item.id || '').trim();
    if (id) return 'id:' + id;
    var folder = String(item.folderId || item.folder_id || item.drive_folder_id || item.folderLink || '').trim();
    if (folder) return 'folder:' + folder;
    var parts = [
      item.company || item.company_name || '',
      item.contact_name || item.contact || '',
      item.phone || '',
      item.telegram || item.tg || ''
    ].map(function(x) { return String(x || '').trim().toLowerCase(); }).filter(Boolean);
    return parts.length ? ('fields:' + parts.join('|')) : '';
  }
  function idMergeKey(item) {
    item = item || {};
    var id = String(item.id || item.projectId || item.task_id || item.client_id || '').trim();
    return id ? ('id:' + id) : '';
  }
  function assetMergeKey(item) {
    item = item || {};
    var id = String(item.id || item.paymentId || item.crmClientId || item.client_id || '').trim();
    if (id) return 'id:' + id;
    var name = String(item.name || item.client || item.project || '').trim().toLowerCase();
    var date = String(item.paymentDate || item.date || item.startDate || '').trim();
    var amount = String(item.paid || item.soldFor || item.toAgent || item.expected || '').replace(/\s+/g, '').trim();
    return name ? ('asset:' + [name, date, amount].join('|')) : '';
  }
  function mergeArraysByKey(remoteArr, localArr, keyFn) {
    var out = [];
    var seen = {};
    function add(item, preferExisting) {
      var key = keyFn(item);
      if (!key) key = 'anon:' + JSON.stringify(item || {});
      if (seen[key] != null) {
        if (!preferExisting) out[seen[key]] = item;
        return;
      }
      seen[key] = out.length;
      out.push(item);
    }
    (remoteArr || []).forEach(function(item) { add(item, true); });
    (localArr || []).forEach(function(item) { add(item, true); });
    return out;
  }
  function mergeRemoteWithLocalValue(key, remoteValue, localValue) {
    if (!localValue || localValue === remoteValue) return { value: remoteValue, changed: false };
    try {
      var remote = JSON.parse(remoteValue || '');
      var local = JSON.parse(localValue || '');
      var merged = null;
      if (key.indexOf('clients') >= 0 && Array.isArray(remote) && Array.isArray(local)) {
        merged = mergeArraysByKey(remote, local, clientMergeKey);
      } else if (key.indexOf('tasks') >= 0 && Array.isArray(remote) && Array.isArray(local)) {
        merged = mergeArraysByKey(remote, local, idMergeKey);
      } else if (/^avitolog_assets_/.test(key) && Array.isArray(remote) && Array.isArray(local)) {
        merged = mergeArraysByKey(remote, local, assetMergeKey);
      } else if (key.indexOf('projects') >= 0 && remote && local && Array.isArray(remote.projects) && Array.isArray(local.projects)) {
        merged = Object.assign({}, remote);
        merged.projects = mergeArraysByKey(remote.projects, local.projects, idMergeKey);
        merged.hiddenProjects = mergeArraysByKey(remote.hiddenProjects || [], local.hiddenProjects || [], idMergeKey);
        merged.tasks = mergeArraysByKey(remote.tasks || [], local.tasks || [], idMergeKey);
        merged.taskLog = mergeArraysByKey(remote.taskLog || [], local.taskLog || [], idMergeKey);
      }
      if (!merged) return { value: remoteValue, changed: false };
      var text = JSON.stringify(merged);
      return { value: text, changed: text !== remoteValue };
    } catch (error) {
      return { value: remoteValue, changed: false };
    }
  }
  function refreshOpenScreensAfterRemoteApply(changedKeys, fallbackKeys) {
    try {
      var keys = Array.isArray(changedKeys) ? changedKeys : [];
      var fallback = Array.isArray(fallbackKeys) ? fallbackKeys : [];
      var hasProjects = keys.some(function(key) { return /^avitolog_projects(?:_sasha)?$/.test(key); });
      var projectsInFallback = fallback.some(function(key) { return /^avitolog_projects(?:_sasha)?$/.test(key); });
      var hasAoax = keys.indexOf('avitolog_aoax_autoloads_v1') >= 0;
      var hasFinance = keys.some(function(key) { return isFinanceKey(key); });
      var hasCore = keys.some(function(key) { return coreKeys[key]; });
      setTimeout(function() {
        try {
          if ((hasProjects || hasAoax) && typeof window !== 'undefined') {
            // Project snapshots already updated the in-memory cache. Dropping it here
            // races with deferred local edits and can reopen an older browser copy.
            if (hasAoax && !hasProjects && !projectsInFallback && !pendingWrites[window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'avitolog_projects_sasha' : 'avitolog_projects']) {
              if (typeof window.__projectsPrepareManualSave === 'function') window.__projectsPrepareManualSave();
              if (!pendingWrites[window.AVITOLOG_KEY_SUFFIX === '_sasha' ? 'avitolog_projects_sasha' : 'avitolog_projects']) {
                window._projectsDataMem = null;
                window._projectsDataMemKey = null;
              }
            }
            if (window.projectsMode && typeof window.rerenderProjectsPreserveScroll === 'function') {
              window.rerenderProjectsPreserveScroll();
            } else if (window.projectsMode && typeof window.renderProjectsScreen === 'function') {
              window.renderProjectsScreen();
            }
          }
          if (hasFinance && window.assetsMode && typeof window.__renderAssetsPage === 'function') {
            window.__renderAssetsPage();
          }
          if ((hasFinance || hasProjects || hasCore) && window.goalsMode && window.AVITOLOG_GOALS && typeof window.AVITOLOG_GOALS.render === 'function') {
            window.AVITOLOG_GOALS.render();
          }
          if (hasCore && !window.projectsMode && !window.assetsMode && typeof window.refreshClientContents === 'function') {
            window.refreshClientContents(true);
          }
        } catch (renderError) {}
      }, 0);
    } catch (error) {}
  }
  async function seedCurrentProfile(remoteKeys) {
    if (serverOnlyMode || window.AVITOLOG_BACKEND_PREVIEW) return false;
    var suffix = window.AVITOLOG_KEY_SUFFIX === '_sasha' ? '_sasha' : '';
    var keys = ['avitolog_clients' + suffix, 'avitolog_projects' + suffix, 'crm_tasks_v1' + suffix];
    try {
      for (var li = 0; li < localStorage.length; li++) {
        var lk = localStorage.key(li);
        if (lk && isFinanceKey(lk) && isCurrentProfileWritableKey(lk) && keys.indexOf(lk) < 0) keys.push(lk);
      }
    } catch (localKeysError) {}
    var seeded = false;
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var value = localStorage.getItem(key) || '';
      if (!remoteKeys[key] && hasProfileData(key, value)) {
        await writeKey(key, value);
        seeded = true;
      }
    }
    return seeded;
  }
  function button(label, action) {
    ensureStatus();
    var el = document.createElement('button');
    el.type = 'button'; el.textContent = label;
    el.style.cssText = 'display:block;margin-top:6px;border:0;border-radius:6px;padding:5px 8px;background:#20d6a0;color:#07130f;font:800 11px Segoe UI,Arial,sans-serif;cursor:pointer';
    el.onclick = function () { action(el); };
    statusEl.appendChild(el);
  }
  async function enableCore(el) {
    el.disabled = true;
    try {
      var sashaProfile = window.AVITOLOG_KEY_SUFFIX === '_sasha';
      var clientsKey = sashaProfile ? 'avitolog_clients_sasha' : 'avitolog_clients';
      var projectsKey = sashaProfile ? 'avitolog_projects_sasha' : 'avitolog_projects';
      await writeKey(clientsKey, localStorage.getItem(clientsKey) || '[]');
      await writeKey(projectsKey, localStorage.getItem(projectsKey) || '{}');
      coreEnabled = true; setStatus('Supabase: CRM/Проекты ВКЛ · Касса/Цели ВЫКЛ');
      button('Включить запись кассы и целей', enableFinance);
    } catch (error) { el.disabled = false; setStatus('Не удалось включить CRM/проекты: ' + error.message, true); }
  }
  async function enableFinance(el) {
    el.disabled = true;
    try {
      var records = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key && isFinanceKey(key) && isCurrentProfileWritableKey(key)) records.push({ key: key, value: localStorage.getItem(key) || '' });
      }
      if (!records.length) throw new Error('Ключи кассы и целей не найдены');
      for (var j = 0; j < records.length; j++) await writeKey(records[j].key, records[j].value);
      financeEnabled = true;
      setStatus('Supabase: CRM/Проекты + Касса/Цели ВКЛ · КП/ADS ВЫКЛ');
      button('Включить запись КП и ADS', enableContent);
    } catch (error) { el.disabled = false; setStatus('Не удалось включить кассу/цели: ' + error.message, true); }
  }
  async function enableContent(el) {
    el.disabled = true;
    try {
      var records = [];
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (key && isContentKey(key)) records.push({key:key,value:localStorage.getItem(key)||''});
      }
      if (!records.length) throw new Error('Ключи КП и ADS не найдены');
      for (var j=0;j<records.length;j++) await writeKey(records[j].key,records[j].value);
      contentEnabled = true;
      setStatus('Supabase: CRM/Проекты + Касса/Цели + КП/ADS ВКЛ · ключей КП/ADS ' + records.length);
    } catch(error) { el.disabled=false;setStatus('Не удалось включить КП/ADS: '+error.message,true); }
  }

  document.addEventListener('avitolog:storage-write', function (event) {
    var detail = event.detail || {}; queueWrite(detail.key, detail.value, detail.previousValue);
  });
  document.addEventListener('DOMContentLoaded', async function () {
    var phase = 'start';
    try {
      var restoreBtn = document.getElementById('backendRestoreBtn');
      if (restoreBtn) restoreBtn.style.display = 'inline-flex';
    } catch (restoreBtnError) {}
    if (window.AVITOLOG_BACKEND_PREVIEW) {
      setStatus('Supabase: проверка записи...');
    }
    if (!sessionData()) { finishInitialRead({ ok: false, message: 'Supabase: требуется вход' }); showReauthStatus('Supabase'); return; }
    try {
      phase = 'team'; var startupScope = pendingWriteScope(), teamTask = ensureSashaTeamMember();
      var forceLocalToServer = false;
      var forceSashaLegacyProjects = false;
      try {
        var forceParams = new URLSearchParams(window.location.search);
        forceLocalToServer = forceParams.get('forceLocalToServer') === '1';
        forceSashaLegacyProjects = forceParams.get('forceSashaLegacyProjects') === '1';
      } catch (forceParamError) {}
      if (serverOnlyMode && forceSashaLegacyProjects) {
        phase = 'force-sasha-legacy-projects';
        await forceSashaLegacyProjectsToServer();
      } else if (serverOnlyMode && forceLocalToServer && !isServerOnlySashaViewer()) {
        phase = 'forcepush';
        await pushCurrentProfileStateNow({ skipNative: true });
      }
      // In server-only mode read the server first. Retrying a stale browser queue
      // before this read can roll a complete cash ledger back to an older copy.
      if (!serverOnlyMode) { phase = 'pre-dirty'; await retryDirtyLocalWrites(); }
      phase = 'read'; var rows;
      try { rows = await readRemote(); }
      catch (readError) { if (window.AVITOLOG_KEY_SUFFIX !== '_sasha' || startupScope !== pendingWriteScope()) throw readError; await teamTask; if (startupScope !== pendingWriteScope()) throw readError; rows = await readRemote(); }
      phase = 'apply'; var applied = await applyRemoteRows(rows, { authoritativeInitial: serverOnlyMode }); var remoteKeys = applied.remoteKeys; var appliedKeys = applied.appliedKeys;
      phase = 'restore-pending'; await restoreScopedPendingWrites();
      // Owner editing is explicit and starts only after applying the fresh server snapshot.
      phase = 'owner-edit'; await confirmSashaOwnerEditing();
      initialSyncReady = true;
      finishInitialRead({ ok: true, applied: appliedKeys.length, keys: appliedKeys.slice() });
      window.AVITOLOG_BACKEND_INITIAL_SYNC_READY = true;
      window.AVITOLOG_BACKEND_INITIAL_SYNC_ERROR = '';
      try {
        document.dispatchEvent(new CustomEvent('avitolog:backend-initial-ready', {
          detail: { keys: appliedKeys.slice() }
        }));
      } catch (readyEventError) {}
      phase = 'pending'; flushDeferredPendingWrites();
      // A server-only startup has just applied the authoritative snapshot.
      // Replaying the browser's old shadow queue here would undo that snapshot.
      if (!serverOnlyMode) { phase = 'dirty'; await retryDirtyLocalWrites(); }
      phase = 'seed';
      if (await seedCurrentProfile(remoteKeys)) {
        sessionStorage.removeItem(revisionSignatureStorageKey());
        if (!serverOnlyMode) {
          window.location.reload();
          return;
        }
      }
      var sashaProfile = window.AVITOLOG_KEY_SUFFIX === '_sasha';
      var clientsKey = sashaProfile ? 'avitolog_clients_sasha' : 'avitolog_clients';
      var projectsKey = sashaProfile ? 'avitolog_projects_sasha' : 'avitolog_projects';
      coreEnabled = window.AVITOLOG_BACKEND_PREVIEW ? Boolean(remoteKeys[clientsKey] && remoteKeys[projectsKey]) : true;
      financeEnabled = window.AVITOLOG_BACKEND_PREVIEW ? Object.keys(remoteKeys).some(isFinanceKey) : true;
      contentEnabled = window.AVITOLOG_BACKEND_PREVIEW ? Object.keys(remoteKeys).some(isContentKey) : true;
      setStatus((serverOnlyMode ? 'Supabase SERVER: ' : 'Supabase: ') + 'CRM/Проекты ' + (coreEnabled ? 'ВКЛ' : 'ВЫКЛ') + ' · Касса/Цели ' + (financeEnabled ? 'ВКЛ' : 'ВЫКЛ') + ' · КП/ADS ' + (contentEnabled ? 'ВКЛ' : 'ВЫКЛ'));
      if (!coreEnabled) button('Включить запись CRM/проектов', enableCore);
      else if (!financeEnabled) button('Включить запись кассы и целей', enableFinance);
      else if (!contentEnabled) button('Включить запись КП и ADS', enableContent);
      var revisionSignature = rows.filter(function(row) { return isAllowed(row.storage_key); })
        .map(function(row) { return row.storage_key + ':' + row.revision; }).join('|');
      var revisionKey = revisionSignatureStorageKey();
      if (rows.length && sessionStorage.getItem(revisionKey) !== revisionSignature) {
        sessionStorage.setItem(revisionKey, revisionSignature);
        if (!serverOnlyMode) window.location.reload();
      }
      if (serverOnlyMode && !pullTimer) {
        if (!isServerOnlySashaViewer()) {
          setStatus(sashaOwnerEditScope ? 'Саша: режим владельца · изменения сохраняются на сервере' : 'Supabase SERVER: сервер главный · изменения пишутся сразу');
        } else {
          setStatus('Саша: только просмотр · данные обновляются каждые 5 секунд');
        }
        pullTimer = setInterval(function () {
          if (document.hidden) return;
          if (Date.now() - lastLocalWriteAt < 3500) return;
          window.__avitologBackendPullNow().catch(function (pullError) {
            if (isSessionExpiredError(pullError)) { showReauthStatus('Supabase read'); return; }
            setStatus('Ошибка server pull: ' + pullError.message, true);
          });
        }, 5000);
      }
    } catch (error) {
      finishInitialRead({ ok: false, message: error && error.message ? error.message : 'Ошибка загрузки профиля' });
      window.AVITOLOG_BACKEND_INITIAL_SYNC_ERROR = 'Ошибка загрузки Supabase (' + phase + '): ' + (error && error.message ? error.message : String(error));
      try {
        document.dispatchEvent(new CustomEvent('avitolog:backend-initial-error', {
          detail: { phase: phase, message: window.AVITOLOG_BACKEND_INITIAL_SYNC_ERROR }
        }));
      } catch (initialErrorEventError) {}
      try {
        if (window.assetsMode && typeof window.__renderAssetsPage === 'function') window.__renderAssetsPage();
        if (window.goalsMode && window.AVITOLOG_GOALS && typeof window.AVITOLOG_GOALS.render === 'function') window.AVITOLOG_GOALS.render();
      } catch (initialErrorRenderError) {}
      if (isSessionExpiredError(error)) { showReauthStatus('Supabase ' + phase); return; }
      setStatus('Ошибка Supabase (' + phase + '): ' + error.message, true);
    }
  });
})();

