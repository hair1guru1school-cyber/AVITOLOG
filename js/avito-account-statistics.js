(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AvitoAccountStatistics = api;
})(typeof window === 'object' ? window : this, function () {
  'use strict';
  var METRICS = [['contacts', 'Контакты', '☎'], ['views', 'Просмотры', '👁'], ['favorites', 'Избранное', '♥'], ['spending', 'Расходы', '₽']];
  var DAY = 86400000;
  function known(value) { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER; }
  function dates(from, to, today) {
    function valid(day) { return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day + 'T00:00:00Z')) && new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day; }
    if (!valid(from) || !valid(to) || from > to || from < '2000-01-01' || to > today) throw Error('Выберите корректные даты: начало не позже конца, без будущих дней.');
    var count = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY + 1;
    if (count > 93) throw Error('За один раз можно посмотреть до 93 дней.');
    return Array.from({ length: count }, function (_, i) { return new Date(Date.parse(from + 'T00:00:00Z') + i * DAY).toISOString().slice(0, 10); });
  }
  function selectHistory(history, from, to, today) {
    var expected = dates(from, to, today), indexed = Object.create(null);
    if (!history || history.available !== true || !Array.isArray(history.days) || history.days.length > 93) throw Error('Статистика за этот период не получена.');
    history.days.forEach(function (row) {
      if (!row || typeof row.date !== 'string' || indexed[row.date]) throw Error('Неожиданный формат статистики.');
      indexed[row.date] = row;
    });
    if (from < history.dateFrom || to > history.dateTo || expected.some(function (day) { return !indexed[day]; })) throw Error('Выбранный период ещё не загружен.');
    var rows = expected.map(function (day) {
      var result = { date: day };
      METRICS.forEach(function (metric) { result[metric[0]] = known(indexed[day][metric[0]]) ? indexed[day][metric[0]] : null; });
      return result;
    });
    var totals = {}, coverage = {};
    METRICS.forEach(function (metric) {
      var key = metric[0], present = rows.filter(function (day) { return known(day[key]); });
      var sum = present.reduce(function (value, day) { return value + day[key]; }, 0);
      coverage[key] = present.length;
      totals[key] = present.length === rows.length && known(sum) ? sum : null;
    });
    return { dateFrom: from, dateTo: to, days: rows, totals: totals, coverage: coverage };
  }
  function format(value, metric) {
    if (!known(value)) return '—';
    return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: metric === 'spending' ? 2 : 0 }).format(value) + (metric === 'spending' ? ' ₽' : '');
  }
  function create(options) {
    var env = options.window || window, doc = env.document;
    var dialog = null, active = null, generation = 0, controls = null;
    var saved = new Map(), cache = new Map();
    function node(tag, className, value) {
      var el = doc.createElement(tag); if (className) el.className = className; if (value != null) el.textContent = value; return el;
    }
    function button(label, action) { var el = node('button', 'button', label); el.type = 'button'; el.addEventListener('click', action); return el; }
    function current() {
      if (!active) return false;
      if (options.isCurrent(active.target)) return true;
      reset(); return false;
    }
    function remember() {
      if (!active) return;
      saved.set(active.target.key, { from: controls.from.value, to: controls.to.value, metrics: active.metrics.slice() });
      while (saved.size > 32) saved.delete(saved.keys().next().value);
    }
    function render() {
      if (!current()) return;
      controls.results.replaceChildren();
      if (!active.result) return;
      var result = active.result;
      controls.results.appendChild(node('h3', 'account-statistics-result-title', result.dateFrom + ' — ' + result.dateTo + ' · МСК'));
      if (!active.metrics.length) { controls.results.appendChild(node('p', 'muted', 'Отметьте хотя бы один показатель.')); return; }
      var charts = node('div', 'account-statistics-charts');
      METRICS.filter(function (metric) { return active.metrics.indexOf(metric[0]) !== -1; }).forEach(function (metric) {
        var key = metric[0], card = node('section', 'statistics-card account-statistics-card');
        card.dataset.metric = key;
        card.appendChild(node('h4', '', metric[2] + ' ' + metric[1]));
        card.appendChild(node('strong', 'statistics-total', format(result.totals[key], key)));
        card.appendChild(node('span', 'account-statistics-coverage', 'Данных: ' + result.coverage[key] + ' из ' + result.days.length + ' дней'));
        var chart = node('div', 'statistics-chart account-statistics-chart');
        chart.setAttribute('aria-label', metric[1] + ' по дням');
        var maximum = result.days.reduce(function (max, day) { return known(day[key]) ? Math.max(max, day[key]) : max; }, 0);
        result.days.forEach(function (day) {
          var bar = node('span', 'statistics-bar'), title = day.date + ' · ' + metric[1] + ': ' + format(day[key], key);
          bar.dataset.known = known(day[key]) ? 'true' : 'false';
          bar.setAttribute('style', '--bar-height:' + (known(day[key]) ? maximum ? Math.max(2, Math.round(day[key] / maximum * 100)) : 2 : 0) + '%');
          bar.title = title; bar.setAttribute('aria-label', title); bar.tabIndex = 0;
          bar.appendChild(node('span', 'statistics-tooltip', title)); chart.appendChild(bar);
        });
        card.appendChild(chart); charts.appendChild(card);
      });
      controls.results.appendChild(charts);
      var tableWrap = node('div', 'account-statistics-table-wrap'), table = node('table', 'account-statistics-table');
      table.appendChild(node('caption', 'visually-hidden', 'Показатели по дням за выбранный период'));
      var selected = METRICS.filter(function (metric) { return active.metrics.indexOf(metric[0]) !== -1; });
      var thead = node('thead'), header = node('tr'); header.appendChild(node('th', '', 'Дата'));
      selected.forEach(function (metric) { header.appendChild(node('th', '', metric[1])); }); thead.appendChild(header); table.appendChild(thead);
      var body = node('tbody');
      result.days.forEach(function (day) { var row = node('tr'); row.appendChild(node('th', '', day.date)); selected.forEach(function (metric) { row.appendChild(node('td', '', format(day[metric[0]], metric[0]))); }); body.appendChild(row); });
      table.appendChild(body);
      var foot = node('tfoot'), total = node('tr'); total.appendChild(node('th', '', 'Итого'));
      selected.forEach(function (metric) { total.appendChild(node('td', '', format(result.totals[metric[0]], metric[0]))); }); foot.appendChild(total); table.appendChild(foot);
      tableWrap.appendChild(table); controls.results.appendChild(tableWrap);
      controls.results.appendChild(node('p', 'small muted', 'Прочерк — API не предоставил значение. При пропусках итог не подменяется нулём. Расходы — объявления и услуги, без бонусов.'));
    }
    function status(message, error) { controls.status.textContent = message; controls.status.dataset.error = error ? 'true' : 'false'; }
    async function load() {
      if (!current() || active.loading) return;
      var from = controls.from.value, to = controls.to.value;
      try { dates(from, to, options.today()); } catch (error) { status(error.message, true); return; }
      remember();
      var target = active.target, request = ++generation, key = JSON.stringify([target.key, from, to]);
      var knownCache = cache.get(key);
      if (knownCache && knownCache.expires > Date.now()) { active.result = knownCache.result; render(); status('Сохранённый результат · ' + knownCache.fetchedAt); return; }
      active.loading = true; controls.apply.disabled = true; status('Загружаем статистику… Предыдущий результат остаётся на экране.');
      try {
        var reply = await options.request(target, from, to);
        if (request !== generation || !current()) return;
        if (controls.from.value !== from || controls.to.value !== to) { status('Даты изменены. Нажмите «Показать» для нового периода.'); return; }
        var result = selectHistory(reply.statistics, from, to, options.today());
        var fetchedAt = new Date(reply.fetched_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
        cache.set(key, { result: result, fetchedAt: fetchedAt, expires: Date.now() + 60000 });
        while (cache.size > 32) cache.delete(cache.keys().next().value);
        active.result = result; render(); status('Обновлено: ' + fetchedAt + ' МСК' + (reply.cached ? ' · из кэша' : ''));
      } catch (error) {
        if (request === generation && current()) status((active.result ? 'Предыдущий результат сохранён. ' : '') + (error.message || 'Не удалось получить статистику.'), true);
      } finally {
        if (request === generation && active) { active.loading = false; controls.apply.disabled = false; }
      }
    }
    function close() { generation++; active = null; if (dialog && dialog.open) dialog.close(); }
    function reset() { close(); saved.clear(); cache.clear(); if (dialog) dialog.replaceChildren(); }
    function open(target, history, metric) {
      if (!target || !options.isCurrent(target)) return;
      close();
      if (!dialog) {
        dialog = node('dialog', 'account-statistics-dialog'); dialog.setAttribute('aria-labelledby', 'accountStatisticsTitle');
        dialog.addEventListener('close', function () { if (!dialog.open) { generation++; active = null; } });
        doc.body.appendChild(dialog);
      }
      dialog.replaceChildren();
      var remembered = saved.get(target.key), end = options.today();
      var start = new Date(Date.parse(end + 'T00:00:00Z') - 29 * DAY).toISOString().slice(0, 10);
      active = { target: target, metrics: remembered ? remembered.metrics.slice() : METRICS.map(function (item) { return item[0]; }), result: null, loading: false };
      var heading = node('header', 'account-statistics-heading'); heading.appendChild(node('h2', '', 'Статистика · ' + target.name)); heading.children[0].id = 'accountStatisticsTitle'; heading.appendChild(button('Закрыть', close)); dialog.appendChild(heading);
      var form = node('form', 'account-statistics-controls');
      controls = { from: node('input'), to: node('input'), results: node('div', 'account-statistics-results'), status: node('p', 'account-statistics-status') };
      [['С', 'from'], ['По', 'to']].forEach(function (item) { var label = node('label', '', item[0]); var input = controls[item[1]]; input.type = 'date'; input.required = true; input.min = '2000-01-01'; input.max = end; input.setAttribute('aria-label', item[1] === 'from' ? 'Дата начала' : 'Дата окончания'); label.appendChild(input); form.appendChild(label); });
      controls.from.value = remembered ? remembered.from : start; controls.to.value = remembered ? remembered.to : end;
      controls.apply = button('Показать', function () { load(); }); form.appendChild(controls.apply);
      form.addEventListener('submit', function (event) { event.preventDefault(); load(); }); dialog.appendChild(form);
      var presets = node('div', 'account-statistics-presets');
      [[1, 'Сегодня'], [7, '7 дней'], [30, '30 дней']].forEach(function (preset) { presets.appendChild(button(preset[1], function () { if (!current()) return; controls.from.value = new Date(Date.parse(end + 'T00:00:00Z') - (preset[0] - 1) * DAY).toISOString().slice(0, 10); controls.to.value = end; load(); })); });
      presets.appendChild(button('Прошлый месяц', function () { if (!current()) return; var first = end.slice(0, 7) + '-01', last = new Date(Date.parse(first + 'T00:00:00Z') - DAY).toISOString().slice(0, 10); controls.from.value = last.slice(0, 7) + '-01'; controls.to.value = last; load(); })); dialog.appendChild(presets);
      var fields = node('fieldset', 'account-statistics-metrics'); fields.appendChild(node('legend', '', 'Графики и столбцы таблицы'));
      METRICS.forEach(function (item) {
        var label = node('label'), check = node('input'); check.type = 'checkbox'; check.checked = active.metrics.indexOf(item[0]) !== -1; check.value = item[0]; check.setAttribute('aria-label', item[1]);
        check.addEventListener('change', function () { if (!current()) return; active.metrics = METRICS.filter(function (m) { return m[0] === item[0] ? check.checked : active.metrics.indexOf(m[0]) !== -1; }).map(function (m) { return m[0]; }); remember(); render(); });
        label.appendChild(check); label.appendChild(node('span', '', item[2] + ' ' + item[1])); fields.appendChild(label);
      }); dialog.appendChild(fields);
      controls.status.setAttribute('role', 'status'); dialog.appendChild(controls.status); dialog.appendChild(controls.results);
      dialog.showModal();
      try { active.result = selectHistory(history, controls.from.value, controls.to.value, options.today()); render(); status((history.stale ? 'Последние сохранённые данные' : 'Уже загруженные данные') + ' · МСК. Выберите даты и нажмите «Показать» для обновления.'); }
      catch (_) { load(); }
    }
    return { open: open, close: close, reset: reset };
  }
  return { create: create, dates: dates, selectHistory: selectHistory, format: format };
});
