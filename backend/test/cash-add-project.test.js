'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const source = fs.readFileSync(process.env.CASH_BASE_SOURCE || require('node:path').resolve(__dirname, '../../js/ai-import.js'), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
function environment({ rows = [{ id: 'cash1', name: 'Артем Ворота / Сваи', emoji: '🔧', paid: '48000', paymentHistory: [{ date: '2026-10-20', amount: 48000 }], nextPaymentDate: '2026-11-19' }], projects = [], clients = [], suffix = '' } = {}) {
  const values = new Map(), nodes = new Map(), key = name => name + suffix;
  values.set(key('avitolog_assets_my_v2'), JSON.stringify(rows));
  values.set(key('avitolog_projects'), JSON.stringify({ projects, hiddenProjects: [], tasks: [{ id: 'keep-task' }], projectGroupsV1: { version: 1 } }));
  values.set(key('avitolog_clients'), JSON.stringify(clients));
  const localStorage = { getItem: name => values.get(name) ?? null, setItem: (name, value) => values.set(name, String(value)), removeItem: name => values.delete(name), get length() { return values.size; }, key: index => [...values.keys()][index] };
  const window = { AVITOLOG_BACKEND_MODE: true, AVITOLOG_BACKEND_SERVER_ONLY: true, AVITOLOG_BACKEND_INITIAL_SYNC_READY: true, AVITOLOG_KEY: key, AVITOLOG_KEY_SUFFIX: suffix, AVITOLOG_USER: suffix ? 'sasha' : 'fil', __avitologBackendIdentity: () => ({ id: 'actor' }), getCrmClients: () => JSON.parse(values.get(key('avitolog_clients'))), addEventListener() {} };
  window.__avitologBackendCommitStatePatch = async (keys, build) => { const result = build(Object.fromEntries(values)); Object.entries(result).forEach(([k, v]) => values.set(k, v)); return true; };
  const document = { getElementById: id => nodes.get(id) || null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, dispatchEvent() {} };
  nodes.set('assetsDetailPanel', {}); nodes.set('assetsDetailContent', { innerHTML: '' }); nodes.set('crmSt', { style: {} });
  const end = source.lastIndexOf('})();');
  vm.runInNewContext(source.slice(0, end) + 'window.testCash={cashBindingContext,updateAssetsDetailPanel};\n' + source.slice(end), { window, document, localStorage, URL, Date, Intl, JSON, Math, Set, Promise, console: { warn() {} }, setTimeout: () => 1, clearTimeout() {}, CustomEvent: function() {} });
  const read = name => JSON.parse(values.get(key(name)) || 'null');
  const button = index => { const attrs = { 'data-cash-context': window.testCash.cashBindingContext(), 'data-cash-row': JSON.stringify(read('avitolog_assets_my_v2')[index]) }; return { disabled: false, textContent: 'Добавить в базу', getAttribute: k => attrs[k] }; };
  return { window, values, nodes, read, key, button, add: (b, index = 0) => window.__assetsAddProjectToBase(b, 'me', index) };
}

test('creates a project and client, links this exact cash row, and leaves all payment data intact', async () => {
  const h = environment(), before = h.read('avitolog_assets_my_v2')[0];
  assert.equal(await h.add(h.button(0)), true);
  const project = h.read('avitolog_projects').projects[0], client = h.read('avitolog_clients')[0], row = h.read('avitolog_assets_my_v2')[0];
  assert.equal(project.title, before.name); assert.equal(project.crmClientId, client.client_id); assert.equal(row.projectId, project.id);
  assert.deepEqual(Object.fromEntries(Object.entries(row).filter(([k]) => !['projectId','crmClientRecordId'].includes(k))), before);
  assert.deepEqual(h.read('avitolog_projects').tasks, [{ id: 'keep-task' }]);
  assert.deepEqual(h.read('avitolog_projects').projectGroupsV1, { version: 1 });
  assert.match(h.nodes.get('assetsDetailContent').innerHTML, /В базе/);
  assert.doesNotMatch(h.nodes.get('assetsDetailContent').innerHTML, /__assetsAddProjectToBase/);
});
test('shows the button only for missing projects, escapes the row and preserves markup', () => {
  const h = environment(); h.window.testCash.updateAssetsDetailPanel('me', 0);
  assert.match(h.nodes.get('assetsDetailContent').innerHTML, /Добавить в базу/);
  assert.match(h.nodes.get('assetsDetailContent').innerHTML, /История оплат/);
  const linked = environment({ rows: [{ id: 'cash', name: 'Known', projectId: 'p1' }], projects: [{ id: 'p1', title: 'Known' }] }); linked.window.testCash.updateAssetsDetailPanel('me', 0);
  assert.doesNotMatch(linked.nodes.get('assetsDetailContent').innerHTML, /__assetsAddProjectToBase/);
});
test('uses a fresh matching project on the server without creating a duplicate', async () => {
  const h = environment(); const button = h.button(0);
  h.values.set(h.key('avitolog_projects'), JSON.stringify({ projects: [{ id: 'already', title: 'Артем Ворота / Сваи' }] }));
  assert.equal(await h.add(button), true); assert.equal(h.read('avitolog_projects').projects.length, 1); assert.equal(h.read('avitolog_assets_my_v2')[0].projectId, 'already');
});
test('reuses an existing linked client and folder', async () => {
  const h = environment({ rows: [{ id: 'cash', name: 'Gates', crmClientRecordId: 'c1' }], clients: [{ client_id: 'c1', company: 'Gates', folderId: 'folder', phone: 'keep-contact' }] });
  assert.equal(await h.add(h.button(0)), true); const p = h.read('avitolog_projects').projects[0];
  assert.equal(h.read('avitolog_clients').length, 1); assert.equal(p.crmClientId, 'c1'); assert.equal(p.folderId, 'folder'); assert.equal(p.crmData.phone, 'keep-contact');
});
test('rejects stale buttons and read-only mode without creating anything', async () => {
  const h = environment(), button = h.button(0); h.values.set(h.key('avitolog_assets_my_v2'), JSON.stringify([{ id: 'different', name: 'Other' }]));
  assert.equal(await h.add(button), false); assert.equal(h.read('avitolog_projects').projects.length, 0);
  const ro = environment(); ro.window.__avitologBackendReadOnly = () => true; assert.equal(await ro.add(ro.button(0)), false);
});
test('failed server save leaves the row unlinked and allows retry', async () => {
  const h = environment(), original = h.read('avitolog_assets_my_v2'), commit = h.window.__avitologBackendCommitStatePatch;
  h.window.__avitologBackendCommitStatePatch = async () => { throw Error('Server did not confirm'); };
  const button = h.button(0); assert.equal(await h.add(button), false); assert.equal(button.disabled, false); assert.deepEqual(h.read('avitolog_assets_my_v2'), original);
  h.window.__avitologBackendCommitStatePatch = commit; assert.equal(await h.add(h.button(0)), true);
});
test('double clicks create one project only', async () => {
  const h = environment(), commit = h.window.__avitologBackendCommitStatePatch; let release;
  h.window.__avitologBackendCommitStatePatch = async (...args) => { await new Promise(resolve => { release = resolve; }); return commit(...args); };
  const first = h.add(h.button(0)); assert.equal(await h.add(h.button(0)), false); release(); assert.equal(await first, true);
  assert.equal(h.read('avitolog_projects').projects.length, 1);
});
test('profile switching during save cannot link a different profile', async () => {
  const h = environment(); h.window.__avitologBackendCommitStatePatch = async (keys, build) => { h.window.AVITOLOG_USER = 'sasha'; build(Object.fromEntries(h.values)); };
  assert.equal(await h.add(h.button(0)), false); assert.equal(h.read('avitolog_assets_my_v2')[0].projectId, undefined);
});
test('a row edited during save stays untouched and retry reuses the committed project', async () => {
  const h = environment(), commit = h.window.__avitologBackendCommitStatePatch;
  h.window.__avitologBackendCommitStatePatch = async (...args) => { await commit(...args); const rows = h.read('avitolog_assets_my_v2'); rows[0].paid = '49000'; h.values.set(h.key('avitolog_assets_my_v2'), JSON.stringify(rows)); };
  assert.equal(await h.add(h.button(0)), false); assert.equal(h.read('avitolog_assets_my_v2')[0].projectId, undefined);
  h.window.__avitologBackendCommitStatePatch = commit; assert.equal(await h.add(h.button(0)), true); assert.equal(h.read('avitolog_projects').projects.length, 1); assert.equal(h.read('avitolog_assets_my_v2')[0].paid, '49000');
});
test('Sasha profile saves only Sasha keys and legacy rows get a stable ID', async () => {
  const h = environment({ rows: [{ name: 'Sasha project', paid: '100' }], suffix: '_sasha' });
  assert.equal(await h.add(h.button(0)), true); assert.ok(h.read('avitolog_assets_my_v2')[0].id); assert.equal(h.read('avitolog_projects').projects.length, 1); assert.equal(h.values.has('avitolog_projects'), false);
});
