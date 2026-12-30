const { chromium } = require('playwright');
const fs = require('fs'),
  http = require('http'),
  assert = require('assert/strict');
const server = http.createServer((req, res) => {
  let f = req.url.split('?')[0];
  if (f === '/') f = '/index.html';
  if (!/^\/[a-zA-Z0-9._/-]+$/.test(f) || f.includes('..') || !fs.existsSync('docs' + f)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader(
    'content-type',
    {
      js: 'text/javascript',
      css: 'text/css',
      html: 'text/html',
      webmanifest: 'application/manifest+json',
      png: 'image/png',
    }[f.split('.').pop()] || 'text/plain',
  );
  res.end(fs.readFileSync('docs' + f));
});
const group = 'Группа 301 · АлтГУ',
  subjects = ['Высшая математика', 'Базы данных', 'Иностранный язык', 'Компьютерные сети'];
const lessons = [];
for (let day of [12, 13, 14, 15, 16, 19, 21])
  for (let [i, start] of ['08:00', '09:40', '11:20', '13:20'].entries())
    lessons.push({
      date: '2026-10-' + day,
      uid: day + '-' + i,
      subject: subjects[i],
      room: ['305', '212', '416', '312'][i],
      teacher: 'Преподаватель ' + (i + 1),
      type: ['Лекция', 'Лабораторная', 'Практика', 'Лекция'][i],
      typeShort: ['лек.', 'лаб.', 'пр.з.', 'лек.'][i],
      start,
      end: ['09:30', '11:10', '12:50', '14:50'][i],
    });
const hw = [
  'Решить задачи 12–16 на странице 54',
  'Подготовить отчёт по лабораторной работе № 3',
  'Прочитать текст и выписать новые слова',
  'Повторить модель OSI',
  'Разобрать примеры',
  'Составить схему',
].map((text, i) => ({
  text,
  id: 'h' + i,
  subject: subjects[i % 4],
  fromDate: '2026-10-' + [14, 13, 14, 15, 12, 12][i],
  fromUid: [14, 13, 14, 15, 12, 12][i] + '-' + (i % 4),
  fromStart: '07:00',
  dueDate: '2026-10-' + [15, 14, 15, 16, 13, 13][i],
  done: i > 2,
  remind: i !== 2,
  createdAt: '2026-10-12T00:00:00.000Z',
}));
let url,
  browser,
  errors = [];
async function open(native = true, seed = true, width = 412) {
  const p = await browser.newPage({
    viewport: { width, height: 948 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'ru-RU',
    timezoneId: 'Asia/Barnaul',
    colorScheme: 'light',
  });
  p.setDefaultTimeout(4500);
  p.on('pageerror', (e) => {
    errors.push(e.message);
    console.log('ERROR', e.message);
  });
  p.on('dialog', (d) => {
    console.log('dialog', d.message());
    d.accept();
  });
  await p.clock.setFixedTime(new Date('2026-10-14T10:12:00+07:00'));
  await p.addInitScript(
    ({ native, seed, lessons, hw, group }) => {
      if (seed && !localStorage.getItem('dz.lessons'))
        for (let [k, v] of Object.entries({
          lessons,
          homework: hw,
          calName: group,
          lastUpdate: { at: '2026-10-14T01:00:00Z', source: 'сайт АлтГУ' },
          lastCheckDay: '2026-10-14',
        }))
          localStorage.setItem('dz.' + k, JSON.stringify(v));
      if (native) {
        window.scheduled = [];
        window.Capacitor = {
          isNativePlatform: () => true,
          Plugins: {
            ScheduleFiles: {
              addListener: (key, fn) => {
                if (key === 'calendar') window.receiveICS = fn;
              },
              download: async (opts) => {
                window.browserDownload = opts.url;
              },
            },
            LocalNotifications: {
              checkPermissions: async () => ({ display: 'granted' }),
              addListener: (_, cb) => (window.notify = cb),
              getPending: async () => ({ notifications: scheduled }),
              cancel: async ({ notifications }) =>
                (window.scheduled = scheduled.filter((n) => !notifications.some((t) => t.id === n.id))),
              schedule: async ({ notifications }) => scheduled.push(...notifications),
            },
            Filesystem: {
              writeFile: async ({ data }) => {
                window.backup = data;
                return { uri: 'test' };
              },
            },
            Share: { share: async ({ files }) => (window.shared = files) },
          },
        };
      }
    },
    { native, seed, lessons, hw, group },
  );
  await p.route(/^https:/, (r) => {
    return r.abort();
  });
  await p.goto(url);
  return p;
}
server.listen(0, '127.0.0.1', async () => {
  url = 'http://127.0.0.1:' + server.address().port;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    await tests();
    assert.deepEqual(errors, []);
    console.log('PASS');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    server.close();
  }
});
async function tests() {
  const p = await open();
  const get = (k) => p.evaluate((k) => JSON.parse(localStorage['dz.' + k]), k);
  const click = (s) => p.click(s);
  const check = (v, name) => {
    assert.ok(v, name);
    console.log('OK', name);
  };
  const file = (sel, name, data, type = 'application/json') =>
    p.setInputFiles(sel, { name, mimeType: type, buffer: Buffer.from(data) });
  const when = async () =>
    p.evaluate(() => scheduled.map((n) => [n.body?.split('\n')[0], n.schedule.at.toLocaleString('sv-SE')]));
  check((await get('homework')).length === 6, '1.x state');
  await click('#next-week');
  check((await p.getAttribute('#days [aria-pressed=true]', 'data-day')) === '2026-10-21', 'next week');
  await click('#prev-week');
  await click('[data-day="2026-10-15"]');
  check((await p.locator('.slot').count()) === 4, 'select day');
  await p.fill('#jump', '2026-11-07');
  check((await p.locator('.placeholder').count()) === 1, 'date jump');
  await click('#this-week');
  check((await p.locator('.now').count()) === 1, 'today');
  await click('#fab-add');
  await click('#pick-list .lesson:first-child');
  await p.fill('#hw-text', 'Тест A');
  await click('#btn-add-hw');
  check(
    (await when()).some(([t, d]) => t === 'Тест A' && d === '2026-10-14 18:00:00'),
    'next lesson & evening reminder',
  );
  await click('.slot[data-uid="14-3"]');
  await p.fill('#hw-text', 'Тест Б');
  await click('#btn-when');
  await p.fill('#when-due', '2026-10-20');
  await click('#btn-when-quick');
  check((await p.inputValue('#when-remind')) === '2026-10-19T18:00', 'quick reminder');
  await p.fill('#when-remind', '2026-10-18T16:37');
  await click('#btn-when-save');
  await click('#btn-add-hw');
  const task = (await get('homework')).at(-1),
    sel = '[data-id="' + task.id + '"] ';
  check(
    task.dueDate === '2026-10-20' &&
      (await when()).some(([t, d]) => t === 'Тест Б' && d === '2026-10-18 16:37:00'),
    'manual date and minute',
  );
  await click('[data-tab=homework]');
  await click(sel + '[aria-label="Изменить текст"]');
  await p.fill('#edit-text', 'Изменено <b>');
  await click('#edit-save');
  const edited = (await get('homework')).at(-1);
  assert.deepEqual(edited, { ...task, text: 'Изменено <b>' });
  check((await p.locator(sel + '.hw-text b').count()) === 0, 'editing keeps all fields and escapes HTML');
  await click(sel + '.bell');
  check(!(await when()).some(([t]) => t === 'Изменено <b>'), 'reminder off');
  await click(sel + '.bell');
  check(
    (await when()).some(([t]) => t === 'Изменено <b>'),
    'reminder on',
  );
  await click(sel + '.hw-when');
  await click('#btn-when-reset');
  await click('#btn-when-save');
  check((await get('homework')).at(-1).dueDate === null, 'reset deadline');
  await click(sel + '.check');
  check(
    (await p.innerText('.ring')) === '50%' && !(await when()).some(([t]) => t === 'Изменено <b>'),
    'completion and progress',
  );
  await click('summary');
  await click(sel + '.check');
  check(!(await get('homework')).at(-1).done, 'undo done');
  await click('#btn-menu');
  await click('#btn-backup');
  const json = await p.evaluate(() => backup);
  check(
    JSON.parse(json).homework.length === 8 && (await p.evaluate(() => shared[0] === 'test')),
    'native share bridge',
  );
  await click('#btn-test-notify');
  check(await p.evaluate(() => scheduled.some((n) => n.id === 1)), 'test notification bridge');
  await click('.themes label:last-child');
  await p.fill('#set-remind-time', '19:15');
  await click('#btn-save-settings');
  await p.reload();
  check(
    (await get('theme')) === 'dark' &&
      (await get('settings')).remindTime === '19:15' &&
      (await when()).some(([t, d]) => t === 'Тест A' && d.endsWith('19:15:00')),
    'saved theme and custom default',
  );
  await p.evaluate(() => notify());
  await click(sel + '.del');
  check((await get('homework')).length === 7, 'notification opens homework and delete');
  await click('#btn-menu');
  await file('#set-restore', 'dz.json', json);
  await p.waitForSelector('#dlg-settings', { state: 'hidden' });
  check((await get('homework')).length === 8, 'restore and deduplication');
  await click('summary');
  await click('#btn-clear-done');
  check((await get('homework')).length === 5, 'clear done');
  await click('#btn-menu');
  await click('.themes label:nth-child(2)');
  await click('#btn-save-settings');
  check(
    (await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme)) === 'light',
    'light',
  );
  await click('#btn-menu');
  await click('.themes label:first-child');
  await click('#btn-save-settings');
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.waitForTimeout(300);
  check(
    (await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme)) === 'dark',
    'system dark',
  );
  await click('[data-tab=schedule]');
  const ics = fs.readFileSync('docs/schedule.ics', 'utf8');
  const count = (ics.match(/BEGIN:VEVENT/g) || []).length;
  await click('#btn-menu');
  await file('#set-file', 'calendar.ics', ics, 'text/calendar');
  await p.waitForSelector('#dlg-settings', { state: 'hidden' });
  check((await get('lessons')).length === lessons.length + count, 'ICS and history');
  await click('#btn-refresh');
  await p.waitForSelector('#status.warn');
  check((await get('lessons')).length === lessons.length + count, 'offline retains schedule');
  // Shift the fixture into the simulated current fortnight.
  const dated = ics.replace(
    /2026(11|12)([0-9]{2})T/g,
    (_, m, d) =>
      new Date(Date.UTC(2026, Number(m) - 1, Number(d) - 42)).toISOString().slice(0, 10).replace(/-/g, '') +
      'T',
  );
  const extra = dated.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/)[0];
  const oversized = dated.replace(
    'END:VCALENDAR',
    extra + '\n' + extra.replace(/20261012T/g, '20261102T') + '\nEND:VCALENDAR',
  );
  let hits = 0;
  await p.route(/^https:\/\/www\.asu\.ru\//, (r) => {
    hits++;
    return r.fulfill({ body: oversized, headers: { 'access-control-allow-origin': '*' } });
  });
  await click('#btn-refresh');
  await p.waitForFunction(() => !document.querySelector('#status').textContent);
  check(hits === 1 && (await get('lastUpdate')).source === 'сайт АлтГУ', 'manual sync simulated ASU');
  await p.evaluate(() => localStorage.removeItem('dz.lastCheckDay'));
  await p.reload();
  await p.waitForFunction(() => localStorage.getItem('dz.lastCheckDay'));
  check(hits === 2, 'automatic daily update');
  const refreshed = await get('lessons');
  check(
    refreshed.length === 2 * count &&
      refreshed.filter((l) => l.date <= '2026-11-01').length === count &&
      !refreshed.some((l) => l.date === '2026-11-02'),
    'three-week sync drops duplicates and fourth week, preserves imported dates outside range',
  );
  await click('#btn-menu');
  await p.fill('#set-url', 'asu.ru/timetable/students/15/98765/');
  await click('#btn-save-settings');
  await p.waitForFunction((n) => JSON.parse(localStorage['dz.lessons']).length === n, count);
  check(
    (await get('settings')).url.endsWith('98765/?file=98765.ics') && (await get('homework')).length === 5,
    'switch groups retains assignments',
  );
  await click('#fab-add');
  await p.fill('#manual-subject', 'Механика');
  await click('#manual-add');
  await p.fill('#hw-text', 'Задача');
  await click('#btn-add-hw');
  check((await get('homework')).at(-1).subject === 'Механика', 'manual subject');
  await click('#btn-menu');
  const legacy = {
    id: 'legacy',
    text: 'Задание старого формата',
    subject: 'Логика',
    createdAt: '2026-10-01T10:00:00Z',
    remind: false,
  };
  await file('#set-restore', 'legacy.json', JSON.stringify({ homework: [legacy, legacy] }));
  await p.waitForSelector('#dlg-settings', { state: 'hidden' });
  check(
    (await get('homework')).filter((h) => h.id === 'legacy' && h.fromDate === '2026-10-01').length === 1,
    'legacy migration and repeat IDs',
  );
  const before = await get('homework');
  await click('#btn-menu');
  await file('#set-restore', 'broken.json', '{"homework":[{"id":"bad","text":9}]}');
  await p.waitForTimeout(100);
  assert.deepEqual(await get('homework'), before);
  check(await p.locator('#dlg-settings').isVisible(), 'invalid import retained data');
  await p.close();
  const roll = await open(true, true, 360);
  const ranges = [];
  await roll.route(/^https:\/\/www\.asu\.ru\//, (r) => {
    ranges.push(new URL(r.request().url()).searchParams.get('date'));
    return r.fulfill({ body: oversized, headers: { 'access-control-allow-origin': '*' } });
  });
  for (const day of ['2026-10-18', '2026-10-19', '2026-12-31', '2027-01-04']) {
    await roll.clock.setFixedTime(new Date(day + 'T11:00:00+07:00'));
    await roll.reload();
    await roll.waitForFunction((d) => JSON.parse(localStorage['dz.lastCheckDay']) === d, day);
  }
  assert.deepEqual(ranges, [
    '20261012-20261101',
    '20261019-20261108',
    '20261228-20270117',
    '20270104-20270124',
  ]);
  check(
    await roll.evaluate(
      () =>
        JSON.parse(localStorage['dz.lessons']).filter((l) => l.date === '2026-11-02').length === 1 &&
        JSON.parse(localStorage['dz.homework']).length === 6,
    ),
    'Monday rollover, New Year and homework retention',
  );
  await roll.close();
  const probe = await open(true, true, 360);
  const empty = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Test//RU\r\nEND:VCALENDAR\r\n';
  let response = { body: empty };
  let fallbacks = 0;
  let reserve = ics;
  await probe.route(/^https:\/\/www\.asu\.ru\//, (r) =>
    r.fulfill({ ...response, headers: { 'access-control-allow-origin': '*' } }),
  );
  await probe.route(/^https:\/\/kostahalin062-web\.github\.io\//, (r) => {
    fallbacks++;
    return r.fulfill({ body: reserve, headers: { 'access-control-allow-origin': '*' } });
  });
  const retained = () =>
    probe.evaluate(() => [
      localStorage['dz.lessons'],
      localStorage['dz.homework'],
      localStorage['dz.lastUpdate'],
    ]);
  const original = await retained();
  const run = async () => {
    await probe.click('#diag-run');
    await probe.waitForFunction(() => document.querySelector('#diag-run').textContent === 'Проверить сейчас');
    return probe.locator('.probe').first().innerText();
  };
  await probe.click('#btn-menu');
  await probe.click('#btn-diagnostics');
  const first = await run();
  assert.deepEqual(await retained(), original);
  check(
    first.includes('HTTP 200') && first.includes('Пар: 0') && !fallbacks,
    'empty calendar succeeds without fallback or data loss',
  );
  await probe.waitForTimeout(300);
  if (process.env.DIAG_SCREEN) await probe.screenshot({ path: process.env.DIAG_SCREEN });
  response = { body: '<html>login</html>' };
  check(
    (await run()).includes('не является') &&
      fallbacks === 1 &&
      (await probe.locator('.probe.success').count()) === 1,
    'HTML and valid backup shown separately',
  );
  reserve = empty.replace('VERSION:2.0', 'VERSION:2.0\r\nX-DZ-CHECKED:2026-10-10');
  await run();
  check(
    (await probe.locator('.probe.failed').count()) === 2 &&
      (await probe.innerText('#diag-result')).includes('устарела'),
    'stale empty backup rejected',
  );
  reserve = ics;
  response = { status: 503, body: 'unavailable' };
  check((await run()).includes('HTTP 503'), 'HTTP failure');
  response = { body: '' };
  check((await run()).includes('Пустой ответ'), 'blank response is not a holiday');
  response = { body: empty.replace('END:VCALENDAR', 'BEGIN:VEVENT\nEND:VEVENT\nEND:VCALENDAR') };
  check((await run()).includes('разобрать'), 'broken event is not a holiday');
  response = { body: oversized };
  check(
    (await run()).includes('Пар: ' + count) && (await probe.locator('.probe').count()) === 1,
    'direct site success and lesson count',
  );
  // Match Capacitor's Android get() API, including its exception codes.
  await probe.evaluate(
    ({ empty, ics }) => {
      window.nativeCalls = [];
      window.Capacitor.Plugins.CapacitorHttp = {
        async get(options) {
          window.nativeCalls.push(options);
          if (!options.url.includes('www.asu.ru')) return { status: 200, data: ics };
          if (window.failure === 'http') return { status: 403, data: 'denied' };
          if (window.failure) throw { code: window.failure, message: 'private-value' };
          return { status: 200, data: empty };
        },
      };
    },
    { empty, ics },
  );
  await probe.evaluate((empty) => {
    window.Capacitor.Plugins.ScheduleCronet = {
      async get(options) {
        window.cronetUrl = options.url;
        if (window.cronetErr) throw { code: window.cronetErr };
        return { status: 200, protocol: 'h2', data: empty };
      },
    };
  }, empty);
  const msg = await run();
  check(
    msg.includes('Cronet') &&
      msg.includes('Пар: 0') &&
      msg.includes('h2') &&
      (await probe.evaluate(() => !window.nativeCalls.length)),
    'Cronet принимает пустой ICS без резервного запроса',
  );
  await probe.evaluate(() => (window.cronetErr = 'NET_8_-101'));
  check(
    (await run()).includes('RESET') &&
      (await probe.locator('.probe').nth(1).innerText()).includes('Android HTTP'),
    'После сброса Cronet используется Android HTTP',
  );
  await probe.evaluate(() => {
    delete window.Capacitor.Plugins.ScheduleCronet;
    window.nativeCalls = [];
  });
  const direct = await run();
  const options = await probe.evaluate(() => window.nativeCalls[0]);
  check(
    direct.includes('Android HTTP') &&
      direct.includes('Пар: 0') &&
      direct.includes('мс') &&
      options.responseType === 'text' &&
      options.url.endsWith('/?date=20261012-20261101&file=2129441855.ics') &&
      options.headers.Accept.includes('text/calendar') &&
      options.connectTimeout > 0 &&
      options.readTimeout > 0,
    'native Android GET keeps ICS query and accepts holiday calendar',
  );
  if (process.env.DIAG_SCREEN) await probe.screenshot({ path: process.env.DIAG_SCREEN });
  for (const [failure, code, retry] of [
    ['UnknownHostException', 'DNS', true],
    ['SocketTimeoutException', 'TIMEOUT', true],
    ['SSLHandshakeException', 'TLS', false],
    ['SSLPeerUnverifiedException', 'TLS_CERT', false],
    ['ConnectException', 'CONNECT', true],
    ['NoRouteToHostException', 'NO_ROUTE', false],
    ['http', 'HTTP 403', false],
  ]) {
    await probe.evaluate((failure) => {
      window.failure = failure;
    }, failure);
    const message = await run();
    const attempts = await probe.evaluate(() => JSON.parse(localStorage['dz.scheduleReport']).attempts);
    check(
      message.includes(code) &&
        attempts.length === 2 &&
        !JSON.stringify(attempts).includes('private-value') &&
        (retry
          ? attempts[1].transport === 'WebView' && attempts[1].name === 'сайт АлтГУ'
          : attempts[1].name === 'копия на GitHub'),
      'native error and retry policy: ' + code,
    );
  }
  await probe.evaluate(() => {
    delete window.Capacitor.Plugins.CapacitorHttp;
  });

  await probe.evaluate(() => {
    const real = window.fetch;
    window.fetch = (url, options) =>
      String(url).includes('www.asu.ru') ? new Promise(() => {}) : real(url, options);
    const later = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => later(fn, ms === 12000 ? 60 : ms, ...args);
  });
  check(
    (await run()).includes('Время ожидания') && (await probe.locator('.probe.success').count()) === 1,
    'timeout despite ignored abort, then fallback',
  );
  await probe.click('#dlg-diagnostics button.ghost');
  const previous = await retained();
  await probe.setInputFiles('#set-file', {
    name: 'break.ics',
    mimeType: 'text/calendar',
    buffer: Buffer.from(empty),
  });
  await probe.waitForSelector('#dlg-settings', { state: 'hidden' });
  assert.deepEqual(await retained(), previous);
  check((await probe.innerText('#status')).includes('Пар нет'), 'empty local ICS keeps history');
  await probe.click('#btn-menu');
  await probe.click('#download-ics');
  check(
    await probe.evaluate(() =>
      window.browserDownload.endsWith('/?date=20261012-20261101&file=2129441855.ics'),
    ),
    'Android external browser receives export URL',
  );
  await probe.evaluate((text) => window.receiveICS({ text }), empty);
  assert.deepEqual(await retained(), previous);
  check(
    await probe.evaluate(() => JSON.parse(localStorage['dz.fileImport']).count === 0),
    'empty Android intent preserves data',
  );
  await probe.evaluate((text) => window.receiveICS({ text }), ics);
  check(
    await probe.evaluate(() => JSON.parse(localStorage['dz.lastUpdate']).source === 'файл ICS'),
    'confirmed ICS opened in Android',
  );
  const valid = await retained();
  await probe.evaluate(() => window.receiveICS({ text: '<html>invalid</html>' }));
  assert.deepEqual(await retained(), valid);
  check(true, 'invalid incoming calendar leaves data intact');
  await probe.close();

  const q = await open(true, false, 320);
  await q.waitForFunction((n) => JSON.parse(localStorage['dz.lessons'] || '[]').length === n, count);
  check(
    await q.evaluate(() => document.documentElement.scrollWidth === 320),
    'offline first launch & narrow layout',
  );
  await q.click('.placeholder button');
  check(await q.evaluate(() => document.documentElement.scrollWidth === 320), 'narrow lesson timeline');
  await q.close();
  const w = await open(false, true);
  await w.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await w.click('#btn-menu');
  const dl = w.waitForEvent('download');
  await w.click('#btn-backup');
  const d = await dl;
  check(JSON.parse(fs.readFileSync(await d.path())).homework.length === 6, 'browser export');
  await w.waitForFunction(async () => (await ReminderDB.get('reminders', [])).length === 2);
  const result = await w.evaluate(async () => {
    Object.defineProperty(window, 'Notification', { value: { permission: 'granted' } });
    let alerts = [];
    const reg = { showNotification: async (title, opts) => alerts.push(opts.tag) };
    await ReminderDB.fireDue(reg);
    await ReminderDB.fireDue(reg);
    return alerts;
  });
  check(result.length === 1, 'web reminder fired once');
  await w.context().setOffline(true);
  await w.reload();
  await w.waitForSelector('.slot');
  check((await w.locator('.slot').count()) === 4, 'PWA offline reload');
  await w.close();
}
