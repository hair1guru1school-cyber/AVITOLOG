'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const source = fs.readFileSync(process.env.CASH_BASE_SOURCE || require('node:path').resolve(__dirname, '../../js/ai-import.js'), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
function environment({ rows = [{ id: 'cash1', name: 'Тестовые ворота', emoji: '🔧', paid: '12500', paymentHistory: [{ date: '2026-09-10', amount: 12500 }], nextPaymentDate: '2026-10-10' }], projects = [], clients = [], suffix = '' } = {}) {
  const values = new Map(), nodes = new Map(), key = name => name.includes('_month_') ? name.replace('_month_', suffix + '_month_') : name + suffix;
  values.set(key('avitolog_assets_my_v2'), JSON.stringify(rows));
  values.set(key('avitolog_projects'), JSON.stringify({ projects, hiddenProjects: [], tasks: [{ id: 'keep-task' }], projectGroupsV1: { version: 1 } }));
  values.set(key('avitolog_clients'), JSON.stringify(clients));
  const localStorage = { getItem: name => values.get(name) ?? null, setItem: (name, value) => values.set(name, String(value)), removeItem: name => values.delete(name), get length() { return values.size; }, key: index => [...values.keys()][index] };
  const window = { AVITOLOG_BACKEND_MODE: true, AVITOLOG_BACKEND_SERVER_ONLY: true, AVITOLOG_BACKEND_INITIAL_SYNC_READY: true, AVITOLOG_KEY: key, AVITOLOG_KEY_SUFFIX: suffix, AVITOLOG_USER: suffix ? 'sasha' : 'fil', __avitologBackendIdentity: () => ({ id: 'actor' }), getCrmClients: () => JSON.parse(values.get(key('avitolog_clients'))), addEventListener() {} };
  window.__avitologBackendCommitStatePatch = async (keys, build) => { const result = build(Object.fromEntries(values)); Object.entries(result).forEach(([k, v]) => values.set(k, v)); return true; };
  const document = { getElementById: id => nodes.get(id) || null, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, dispatchEvent() {} };
  nodes.set('assetsDetailPanel', {}); nodes.set('assetsDetailContent', { innerHTML: '' }); nodes.set('crmSt', { style: {} });
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [Clock.now()])); }
    static now() { return Date.parse('2027-01-10T12:00:00Z'); }
  }
  const end = source.lastIndexOf('})();');
  vm.runInNewContext(source.slice(0, end) + 'window.testCash={cashBindingContext,updateAssetsDetailPanel,assetsGetMyForVisibleMonth,addFromBaseToActive,setMonth:m=>{_assetsViewMonth=m;}};\n' + source.slice(end), { window, document, localStorage, URL, Date: Clock, Intl, JSON, Math, Set, Promise, console: { warn() {} }, setTimeout: () => 1, clearTimeout() {}, CustomEvent: function() {} });
  const read = name => JSON.parse(values.get(key(name)) || 'null');
  const button = index => { const attrs = { 'data-cash-context': window.testCash.cashBindingContext(), 'data-cash-row': JSON.stringify(window.testCash.assetsGetMyForVisibleMonth()[index]) }; return { disabled: false, textContent: 'Добавить в базу', getAttribute: k => attrs[k] }; };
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
test('shows the button for missing picker entries even with a project link and preserves markup', () => {
  const h = environment(); h.window.testCash.updateAssetsDetailPanel('me', 0);
  assert.match(h.nodes.get('assetsDetailContent').innerHTML, /Добавить в базу/);
  assert.match(h.nodes.get('assetsDetailContent').innerHTML, /История оплат/);
  const linked = environment({ rows: [{ id: 'cash', name: 'Known', projectId: 'p1' }], projects: [{ id: 'p1', title: 'Known' }] }); linked.window.testCash.updateAssetsDetailPanel('me', 0);
  assert.match(linked.nodes.get('assetsDetailContent').innerHTML, /__assetsAddProjectToBase/);
  linked.values.set(linked.key('avitolog_assets_base_v2'), JSON.stringify([{ name: ' known ' }]));
  linked.window.testCash.updateAssetsDetailPanel('me', 0);
  assert.doesNotMatch(linked.nodes.get('assetsDetailContent').innerHTML, /__assetsAddProjectToBase/);
});
test('uses a fresh matching project on the server without creating a duplicate', async () => {
  const h = environment(); const button = h.button(0);
  h.values.set(h.key('avitolog_projects'), JSON.stringify({ projects: [{ id: 'already', title: 'Тестовые ворота' }] }));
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

const my = 'avitolog_assets_my_v2', base = 'avitolog_assets_base_v2', agency = 'avitolog_assets_sasha_v2';
const dec = '_month_2026-12', jan = '_month_2027-01';
const put = (h, key, data) => h.values.set(h.key(key), JSON.stringify(data));

test('December history writes only to scoped picker; picker activation never recharges December', async () => {
  const h = environment({ projects: [{ id: 'p', title: 'Existing' }], suffix: '_sasha' });
  const original = h.read(my), archived = { id:'old', name:'Existing', projectId:'p', paid:'20 000', paymentDate:'18.12.2026', paymentHistory:[{date:'2026-12-18',amount:20000}] };
  put(h, my+dec, [archived]);
  h.window.testCash.setMonth('2026-12');
  h.window.testCash.updateAssetsDetailPanel('me',0);
  assert.match(h.nodes.get('assetsDetailContent').innerHTML, /Добавить в базу/);
  assert.equal(await h.add(h.button(0)), true);
  assert.equal(h.read(base)[0].projectId,'p');
  assert.equal(h.read(base)[0].paid,'20 000');
  assert.equal(h.values.has(base),false);
  assert.deepEqual(h.read(my+dec),[archived]);
  assert.deepEqual(h.read(my), original);
  assert.equal(h.read(my+jan),null);
  assert.equal(h.read('avitolog_projects').projects.length,1);
  assert.equal(h.read('avitolog_clients').length,0);
  assert.match(h.nodes.get('assetsDetailContent').innerHTML,/В базе/);
  assert.equal(await h.add(h.button(0)),false);
  assert.equal(h.read(base).length,1);
  h.window.testCash.setMonth(null);
  h.window.__renderAssetsPage = () => {}; h.window.testCash.addFromBaseToActive(0);
  assert.equal(h.read(my)[1].projectId,'p');
  assert.equal(h.read(my)[1].paid,'');
  assert.equal(h.read(my)[1].paymentHistory,undefined);
});

test('picker-only legacy record is already in base; conflicting IDs or broken picker do not overwrite', async () => {
  for (const picker of [[{name:' known '}],[{name:'Known',projectId:'q'}],{}]) {
    const h = environment({rows:[{name:'Known',projectId:'p'}],projects:[{id:'p',title:'Known'}]});
    put(h,base,picker);
    h.window.testCash.updateAssetsDetailPanel('me',0);
    assert.doesNotMatch(h.nodes.get('assetsDetailContent').innerHTML,/__assetsAddProjectToBase/);
    assert.equal(await h.add(h.button(0)),false);
    assert.deepEqual(h.read(base),picker);
  }
});

test('folder and client link reuse an existing project with a different title; stale archive button does nothing', async () => {
  const h=environment({projects:[{id:'p',title:'Different',crmClientId:'c1'}],clients:[{client_id:'c1',folderId:'folder'}]});
  put(h,my+dec,[{name:'Old',crmClientRecordId:'c1',folderId:'folder',paid:'35000'}]);
  h.window.testCash.setMonth('2026-12');
  const stale=h.button(0);
  h.window.testCash.setMonth(null);
  assert.equal(await h.add(stale),false);
  h.window.testCash.setMonth('2026-12');
  assert.equal(await h.add(h.button(0)),true);
  assert.deepEqual(h.read(my+dec),[{name:'Old',crmClientRecordId:'c1',folderId:'folder',paid:'35000'}]);
  assert.equal(h.read('avitolog_projects').projects.length,1);
  assert.equal(h.read(base)[0].projectId,'p');
});

test('archived unlinked payment creates one project, never rewrites the snapshot or the live ledger', async () => {
  const h = environment();
  const row = { name: 'Old ledger', paid:'70000', paymentDate:'2026-12-17', paymentHistory:[{date:'2026-12-17',amount:70000}] };
  put(h,my+dec,[row]);
  const before = h.values.get(h.key(my+dec)), live = h.values.get(h.key(my));
  h.window.testCash.setMonth('2026-12');
  assert.equal(await h.add(h.button(0)),true);
  assert.equal(await h.add(h.button(0)),false);
  assert.equal(h.values.get(h.key(my+dec)),before);
  assert.equal(h.values.get(h.key(my)),live);
  assert.equal(h.read('avitolog_projects').projects.length,1);
  assert.equal(h.read(base)[0].projectId,h.read('avitolog_projects').projects[0].id);
});
