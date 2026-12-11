'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = process.env.ACCOUNT_STATISTICS_ROOT || path.resolve(__dirname, '../..');
const context = { module: { exports: {} } };
require('node:vm').runInNewContext(require('node:fs').readFileSync(path.join(root, 'js/avito-account-statistics.js'), 'utf8'), context);
const statistics = context.module.exports;
test('period validation and null-safe selected totals', () => {
  const history = { available: true, dateFrom: '2026-12-01', dateTo: '2026-12-03', days: [{ date: '2026-12-01', contacts: 1, views: 4, favorites: 0, spending: 12.5 }, { date: '2026-12-02', contacts: null, views: 5, favorites: 0, spending: 4.75 }, { date: '2026-12-03', contacts: 3, views: 8, favorites: 2, spending: 0 }] };
  const range = statistics.selectHistory(history, '2026-12-01', '2026-12-02', '2026-12-11');
  assert.deepEqual(JSON.parse(JSON.stringify(range.totals)), { contacts: null, views: 9, favorites: 0, spending: 17.25 });
  assert.equal(range.coverage.contacts, 1); assert.equal(range.days.length, 2);
  assert.throws(() => statistics.selectHistory(history, '2026-12-01', '2026-12-04', '2026-12-11'));
  assert.throws(() => statistics.dates('2026-02-30', '2026-03-02', '2026-12-11'));
  assert.throws(() => statistics.dates('2026-12-12', '2026-12-12', '2026-12-11'));
  assert.equal(statistics.format(null, 'contacts'), '—');
  assert.equal(statistics.format(0, 'views'), '0');
});

