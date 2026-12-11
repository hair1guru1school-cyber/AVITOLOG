const DAY = 86400000;
const failure = (status, code) => Object.assign(new Error(code), { status, code });

export function accountStatisticsPeriod(value, time = Date.now()) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== 'dateFrom,dateTo') throw failure(400, 'invalid_period');
  const { dateFrom, dateTo } = value;
  const valid = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date + 'T00:00:00Z')) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date;
  if (!valid(dateFrom) || !valid(dateTo)) throw failure(400, 'invalid_period');
  const days = (Date.parse(dateTo + 'T00:00:00Z') - Date.parse(dateFrom + 'T00:00:00Z')) / DAY + 1;
  if (days < 1 || days > 93 || dateFrom < '2000-01-01' || dateTo > new Date(time + 10800000).toISOString().slice(0, 10)) throw failure(400, 'invalid_period');
  return { dateFrom, dateTo, days };
}

export async function reserveStatisticsPeriod(reserve, guard, { wait = ms => new Promise(resolve => setTimeout(resolve, ms)), maxWait = 60000 } = {}) {
  await guard();
  for (let attempt = 0; ; attempt++) {
    try { await reserve(); await guard(); return; }
    catch (error) {
      if (error.status !== 429 || error.code !== 'try_later' || attempt >= Math.floor(maxWait / 2000)) throw error;
      await wait(2000);
    }
  }
}

export function createAccountStatisticsReader({ now = Date.now } = {}) {
  const cache = new Map(), pending = new Map();
  return async function read(context, value) {
    const period = accountStatisticsPeriod(value, now());
    const key = JSON.stringify([...context.identity, period.dateFrom, period.dateTo]);
    await context.guard();
    const saved = cache.get(key);
    if (saved && saved.expires > now()) { await context.guard(); return { ...saved.result, cached: true }; }
    if (pending.has(key)) { const result = await pending.get(key); await context.guard(); return { ...result, cached: true }; }
    const task = (async () => {
      const history = await context.load(period);
      await context.guard();
      const result = { history, fetched_at: new Date(now()).toISOString(), cached: false };
      const today = new Date(now() + 10800000).toISOString().slice(0, 10);
      cache.delete(key); cache.set(key, { result, expires: now() + (period.dateTo === today ? 60000 : 300000) });
      while (cache.size > 64) cache.delete(cache.keys().next().value);
      return result;
    })();
    pending.set(key, task);
    try { const result = await task; await context.guard(); return result; }
    finally { if (pending.get(key) === task) pending.delete(key); }
  };
}
