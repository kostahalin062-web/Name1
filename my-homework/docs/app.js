(function () {
  'use strict';

  const DEFAULT_URL = 'https://www.asu.ru/timetable/students/15/2129441855/?file=2129441855.ics';
  const LOCAL_ICS = './schedule.ics';
  const PAGES_ICS = 'https://kostahalin062-web.github.io/Name1/schedule.ics';

  // Running inside the Android app (APK built with Capacitor)?
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const Plugins = NATIVE ? (window.Capacitor.Plugins || {}) : {};
  const LN = Plugins.LocalNotifications || null;
  const DAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

  // ---------- storage ----------
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem('dz.' + key);
        return v == null ? fallback : JSON.parse(v);
      } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('dz.' + key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
    },
  };

  const state = {
    lessons: store.get('lessons', []),
    homework: store.get('homework', []),
    settings: Object.assign({ url: DEFAULT_URL, remindTime: '18:00', remindDefault: true }, store.get('settings', {})),
    lastUpdate: store.get('lastUpdate', null),
    lastCheckDay: store.get('lastCheckDay', null),
    calName: store.get('calName', ''),
    selected: todayYmd(),
    tab: 'schedule',
    openLesson: null,
  };

  // ---------- helpers ----------
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function pad(n) { return String(n).padStart(2, '0'); }

  function ymd(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function fromYmd(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
  function mondayOf(d) { const r = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addDays(r, -((r.getDay() + 6) % 7)); }
  function todayYmd() { return ymd(new Date()); }
  function nowHM() { const n = new Date(); return `${pad(n.getHours())}:${pad(n.getMinutes())}`; }
  function prettyDate(s) { const d = fromYmd(s); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; }
  function relDate(s) {
    const diff = Math.round((fromYmd(s) - fromYmd(todayYmd())) / 86400000);
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Завтра';
    if (diff === -1) return 'Вчера';
    return prettyDate(s);
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  const lkey = (l) => l.date + 'T' + l.start;

  function save() {
    store.set('lessons', state.lessons);
    store.set('homework', state.homework);
    store.set('settings', state.settings);
    store.set('lastUpdate', state.lastUpdate);
    store.set('lastCheckDay', state.lastCheckDay);
    store.set('calName', state.calName);
    syncReminders();
  }

  // ---------- homework model ----------
  // Homework remembers only the lesson where it was given (subject + date/time).
  // The lesson it is due for is looked up every time: the next lesson with the same
  // subject in the current schedule. So when the schedule changes or the next lesson
  // appears on the site later, the homework automatically moves to the right lesson.
  function nextLesson(h) {
    const from = h.fromDate + 'T' + (h.fromStart || '00:00');
    for (const l of state.lessons) {
      if (l.subject === h.subject && !l.cancelled && lkey(l) > from) return l;
    }
    return null;
  }
  // When the homework is due: a deadline chosen by hand (h.dueDate) wins,
  // otherwise the next lesson of the same subject.
  function due(h) {
    if (h.dueDate) {
      const lesson = state.lessons.find((l) => l.subject === h.subject && l.date === h.dueDate && !l.cancelled) || null;
      return { date: h.dueDate, lesson, custom: true };
    }
    const lesson = nextLesson(h);
    return lesson ? { date: lesson.date, lesson, custom: false } : null;
  }
  const dueKey = (d) => (d ? d.date + 'T' + (d.lesson ? d.lesson.start : '23:59') : '9999');
  function hwFor(lesson) {
    return state.homework.filter((h) => { const d = due(h); return d && d.lesson && d.lesson.uid === lesson.uid; });
  }
  function hwGivenAt(lesson) {
    return state.homework.filter((h) => h.fromUid === lesson.uid ||
      (h.subject === lesson.subject && h.fromDate === lesson.date && h.fromStart === lesson.start));
  }
  function pendingCount() { return state.homework.filter((h) => !h.done).length; }

  // Upgrade homework saved by the earlier version of the app.
  function migrate() {
    let changed = false;
    for (const h of state.homework) {
      if (h.fromDate) continue;
      const src = h.fromUid && state.lessons.find((l) => l.uid === h.fromUid);
      h.fromDate = src ? src.date : (h.createdAt || new Date().toISOString()).slice(0, 10);
      h.fromStart = src ? src.start : '00:00';
      delete h.due; delete h.lessonUid;
      changed = true;
    }
    if (changed) save();
  }

  // ---------- schedule loading ----------
  // A complete, empty calendar is a successful response during breaks.
  // Never treat a login page, an empty body or a broken event as a holiday.
  function readCalendar(text) {
    const raw = text.trim().replace(/\r\n?/g, '\n');
    if (!raw) throw new Error('Пустой ответ. Файл ICS не получен.');
    if (!/^BEGIN:VCALENDAR\n[\s\S]*END:VCALENDAR$/.test(raw) ||
        !/^END:VCALENDAR$/m.test(raw) || /<html\b|<!doctype html/i.test(raw)) {
      throw new Error('Ответ не является полным календарём ICS.');
    }
    const stack = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('BEGIN:')) stack.push(line.slice(6));
      if (line.startsWith('END:') && stack.pop() !== line.slice(4)) {
        throw new Error('Повреждённая структура ICS.');
      }
    }
    if (stack.length || (raw.match(/^BEGIN:VCALENDAR$/gm) || []).length !== 1) {
      throw new Error('Повреждённая структура ICS.');
    }
    const result = window.parseICS(raw);
    const starts = (raw.match(/^BEGIN:VEVENT$/gm) || []).length;
    const ends = (raw.match(/^END:VEVENT$/gm) || []).length;
    if (starts !== ends || result.lessons.length !== starts ||
        (starts === 0 && /^.*VEVENT.*$/mi.test(raw)) ||
        result.lessons.some(l => ymd(fromYmd(l.date)) !== l.date || !l.subject.trim())) {
      throw new Error('Не удалось разобрать занятия в ICS.');
    }
    return result;
  }

  function applyICS({ calName, lessons }, source, period) {
    if (!lessons.length) {
      // Retain the timestamp and source of the actual lessons still on screen.
      if (!state.lessons.length && calName) {
        state.calName = calName;
        store.set('calName', calName);
      }
      state.lastCheckDay = todayYmd();
      store.set('lastCheckDay', state.lastCheckDay);
      return;
    }
    const min = period?.start || lessons[0].date;
    const max = period?.end || lessons[lessons.length - 1].date;
    const kept = state.lessons.filter(l => l.date < min || l.date > max);
    state.lessons = kept.concat(lessons).sort((a, b) => lkey(a).localeCompare(lkey(b)));
    if (calName) state.calName = calName;
    state.lastUpdate = { at: new Date().toISOString(), source };
    state.lastCheckDay = todayYmd();
    save();
  }

  const emptyMessage = () => 'Расписание получено. Пар нет.' +
    (state.lessons.length ? ' Сохранённые занятия оставлены.' : '');
  const stamp = at => new Date(at).toLocaleString('ru-RU', {
    day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', second:'2-digit',
  });
  let report = store.get('scheduleReport', null);
  let refreshGeneration = 0;
  let refreshing = false;

  function diagnostics() {
    const last = state.lastUpdate;
    const synced = store.get('lastSiteSync', null);
    const imported = store.get('fileImport', null);
    const rows = (report?.attempts || []).map(a => {
      const http = a.local ? 'На устройстве' : Number(a.http) ? 'HTTP ' + Number(a.http) : a.pending ? 'Запрос…' : 'Нет ответа';
      const range = a.first ? ' · ' + fromYmd(a.first).toLocaleDateString('ru-RU') +
        ' – ' + fromYmd(a.last).toLocaleDateString('ru-RU') : '';
      const details = [a.transport, a.protocol, a.netError, a.ms != null ? a.ms + ' мс' : '',
        a.bytes != null ? a.bytes + ' Б' : ''].filter(Boolean).join(' · ');
      const freshness = a.checked ? 'Копия проверена ' + fromYmd(a.checked).toLocaleDateString('ru-RU') +
        (a.checked < ymd(addDays(new Date(), -1)) ? ' · устарела' : '') : '';
      const result = a.count == null ? '' : 'ICS получен · Пар: ' + a.count + range;
      return `<article class="probe ${a.pending ? 'waiting' : a.error ? 'failed' : 'success'}">
        <div><strong>${esc(a.name)}</strong><b>${http}</b></div>
        ${details ? '<p class="hint">' + esc(details) + '</p>' : ''}
        <p>${esc(result || (a.pending ? 'Проверяем соединение…' : ''))}</p>
        ${a.error ? '<p>' + esc(a.code && a.code !== 'HTTP' ? a.code + ' · ' : '') + esc(a.error) + '</p>' : ''}
        ${a.count === 0 ? '<p>Занятий нет. Это корректный ответ.</p>' : ''}
        ${freshness ? '<p>' + esc(freshness) + '</p>' : ''}
        ${!a.error && a.last && a.last < todayYmd() ? '<p>Только прошедшие занятия.</p>' : ''}
      </article>`;
    }).join('');
    $('#diag-result').innerHTML = (report ? '<p class="hint">Проверка · ' + stamp(report.at) + (report.version === '2.0.6' ? '' : ' · до обновления') + '</p>' : '') +
      (report?.period ? '<p class="hint">3 недели · ' + fromYmd(report.period.start).toLocaleDateString('ru-RU') +
        ' – ' + fromYmd(report.period.end).toLocaleDateString('ru-RU') + '</p>' : '') +
      (rows || '<p>Проверок пока не было.</p>') +
      '<dl><dt>Успешная проверка сайта группы</dt><dd>' +
      (synced ? stamp(synced.at) + ' · Пар: ' + synced.count : 'Ещё не было') +
      (imported ? '</dd><dt>Последний импорт ICS</dt><dd>' + stamp(imported.at) + ' · Пар: ' + imported.count : '') +
      '</dd><dt>Показано в расписании</dt><dd>' +
      (state.lessons.length ? 'В памяти устройства · Пар: ' + state.lessons.length : 'Занятий нет') +
      '</dd><dt>Последняя загрузка занятий</dt><dd>' +
      (last ? esc(last.source) + ' · ' + stamp(last.at) : 'Ещё не было') + '</dd></dl>';
    $('#diag-run').textContent = refreshing ? 'Запустить заново' : 'Проверить сейчас';
  }

  // Do not save raw exceptions: Android may include URLs, query strings and IP addresses.
  function networkFailure(err, timedOut) {
    const info = [err?.code, err?.name, err?.message, typeof err === 'string' ? err : ''].join(' ');
    if (timedOut) return ['TIMEOUT', 'Время ожидания истекло.'];
    if (/UnknownHostException|EAI_(NONAME|AGAIN|NODATA)|unable to resolve host|ERR_NAME_NOT_RESOLVED/i.test(info))
      return ['DNS', 'Не удалось определить адрес сервера.'];
    if (/CertPath|CertificateException|SSLPeerUnverified|certificate|trust anchor/i.test(info))
      return ['TLS_CERT', 'Не удалось проверить сертификат. Проверьте дату и время устройства.'];
    if (/SSL|TLS|handshake/i.test(info))
      return ['TLS', 'Не удалось установить защищённое соединение.'];
    if (/SocketTimeout|ETIMEDOUT|timed? out|timeout/i.test(info))
      return ['TIMEOUT', /read timed out|read timeout/i.test(info) ? 'Истекло время чтения ответа.' : 'Истекло время ожидания соединения или ответа.'];
    if (/ENETUNREACH|EHOSTUNREACH|NoRouteToHost|network is unreachable/i.test(info))
      return ['NO_ROUTE', 'Сеть или маршрут до сервера недоступны.'];
    if (/ECONNREFUSED|connection refused/i.test(info))
      return ['REFUSED', 'Сервер отклонил соединение.'];
    if (/ECONNRESET|connection reset|unexpected end of stream|EOFException/i.test(info))
      return ['RESET', 'Соединение прервано при обмене данными.'];
    if (/cleartext|not permitted|SecurityException/i.test(info))
      return ['POLICY', 'Android запретил соединение. Проверьте, что ссылка использует HTTPS.'];
    if (/redirect|ProtocolException/i.test(info))
      return ['PROTOCOL', 'Ошибка протокола или перенаправления.'];
    if (/ConnectException|failed to connect/i.test(info))
      return ['CONNECT', 'Не удалось установить соединение с сервером.'];
    if (/MalformedURL|URISyntaxException/i.test(info)) return ['URL', 'Проверьте ссылку группы.'];
    if (navigator.onLine === false) return ['OFFLINE', 'Устройство сообщает об отсутствии сети.'];
    return ['NETWORK', 'Сетевой запрос не выполнен. Причина не передана.'];
  }

  function cronetFailure(err, expired, attempt) {
    const code = expired ? 'TIMEOUT' : err?.code;
    const match = /^NET_(\d+)_(-?\d+)$/.exec(code);
    if (match) {
      attempt.netError = 'net ' + match[2];
      const id = Number(match[2]);
      if (id <= -200 && id >= -299) return ['TLS_CERT', 'Не удалось проверить сертификат.'];
      if ([-107, -113, -117, -150].includes(id)) return ['TLS', 'Ошибка защищённого соединения.'];
    }
    const reason = match ? ['NETWORK','DNS','OFFLINE','CHANGED','TIMEOUT','CLOSED','TIMEOUT',
      'REFUSED','RESET','NO_ROUTE','QUIC'][Number(match[1])] : code;
    const messages = new Map([
      ['DNS','Не удалось определить адрес сервера.'], ['OFFLINE','Нет сети.'],
      ['CHANGED','Сеть изменилась во время запроса.'], ['TIMEOUT','Время ожидания истекло.'],
      ['CLOSED','Соединение закрыто.'], ['REFUSED','Сервер отклонил подключение.'],
      ['RESET','Соединение сброшено.'], ['NO_ROUTE','Сервер недоступен.'],
      ['QUIC','Ошибка протокола QUIC.'], ['REDIRECT','Недопустимое перенаправление.'],
      ['TOO_LARGE','Размер ICS превышает 4 МБ.'], ['UNAVAILABLE','Не удалось запустить Cronet.']
    ]);
    return messages.has(reason) ? [reason, messages.get(reason)] : ['NETWORK','Ошибка подключения Cronet.'];
  }

  function httpFailure(status) {
    if (status === 401 || status === 403) return 'Сайт ограничил доступ к файлу.';
    if (status === 404) return 'Файл не найден. Проверьте ссылку группы.';
    if (status === 429) return 'Слишком много запросов. Повторите позже.';
    if (status >= 500) return 'Ошибка сервера. Повторите позже.';
    return 'Сервер не вернул расписание.';
  }

  async function fetchText(url, attempt, direct, cronet) {
    const started = performance.now();
    const controller = new AbortController();
    const limit = cronet ? 15000 : direct ? 20000 : 12000;
    let timer, timedOut = false;
    attempt.transport = cronet ? 'Cronet' : attempt.local ? 'Файл APK' : direct ? 'Android HTTP' : NATIVE ? 'WebView' : 'Браузер';
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error());
        controller.abort();
      }, limit);
    });
    try {
      // Capacitor's patched fetch routes GET through the WebView proxy. The
      // native plugin preserves Android error codes and the ICS response text.
      const request = cronet ? Plugins.ScheduleCronet.get({url}) : direct ? Plugins.CapacitorHttp.get({
        url,
        responseType: 'text',
        connectTimeout: 8000,
        readTimeout: 10000,
        disableRedirects: false,
        headers: {
          'Accept': 'text/calendar, application/octet-stream;q=0.9, */*;q=0.5',
          'User-Agent': navigator.userAgent,
          'Cache-Control': 'no-cache',
        },
      }) : fetch(url, { cache: 'no-store', signal: controller.signal });
      const res = await Promise.race([request, timeout]);
      if (cronet && /^(h[23](-[0-9]+)?|http\/1\.[01])$/.test(res.protocol)) attempt.protocol = res.protocol;
      attempt.http = Number(res.status) || 0;
      if (!attempt.http) throw new Error();
      if (attempt.http < 200 || attempt.http >= 300) {
        attempt.code = 'HTTP';
        throw new Error(httpFailure(attempt.http));
      }
      const body = (cronet || direct) ? res.data : await Promise.race([res.text(), timeout]);
      const text = body == null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
      attempt.bytes = new TextEncoder().encode(text).length;
      if (/^\s*(?:<!doctype\s+html|<html\b)/i.test(text)) {
        attempt.code = 'HTML';
        throw new Error('Ответ не является календарём ICS. Сайт вернул страницу HTML.');
      }
      return text;
    } catch (err) {
      if (attempt.code) throw err;
      const [code, reason] = cronet ? cronetFailure(err, timedOut, attempt) : networkFailure(err, timedOut);
      attempt.code = code;
      if (cronet) attempt.retry = !['TLS_CERT','TLS','REDIRECT','TOO_LARGE'].includes(code);
      else attempt.retry = direct && ['TIMEOUT', 'CONNECT', 'NETWORK', 'RESET', 'DNS'].includes(code);
      throw new Error(reason);
    } finally {
      clearTimeout(timer);
      attempt.ms = Math.round(performance.now() - started);
    }
  }


  function scheduleRequest(link) {
    if (!/^https?:\/\/(?:www\.)?asu\.ru\/timetable\//i.test(link)) return { url: link };
    const address = new URL(link);
    if (!address.searchParams.has('file')) return { url: link };
    const monday = mondayOf(new Date());
    const start = ymd(monday), end = ymd(addDays(monday, 20));
    address.searchParams.set('date', start.replace(/-/g, '') + '-' + end.replace(/-/g, ''));
    address.searchParams.sort();
    return { url: address.href, period: { start, end } };
  }

  async function refresh(manual, restart = false) {
    if (refreshing && !restart) return;
    refreshing = true;
    const generation = ++refreshGeneration;
    $('#btn-refresh').classList.add('spin');
    if (manual || !state.lessons.length) setStatus('Обновляю расписание…');
    const link = state.settings.url || DEFAULT_URL;
    const { url, period } = scheduleRequest(link);
    const ownGroup = link === DEFAULT_URL;
    const university = /^https?:\/\/(?:[\w-]+\.)*asu\.ru(?:[/:?#]|$)/i.test(url);
    const sources = [[url, university ? 'сайт АлтГУ' : 'ссылка группы']];
    if (ownGroup) {
      sources.push([(NATIVE ? PAGES_ICS : LOCAL_ICS) + '?t=' + Date.now(), 'копия на GitHub']);
      if (NATIVE && !state.lessons.length) sources.push([LOCAL_ICS, 'встроенная копия', true]);
    }
    report = { at: new Date().toISOString(), attempts: [], period, version: '2.0.6' };
    let accepted;
    while (sources.length) {
      const [address, name, local = false, retry = false] = sources.shift();
      const cronet = !retry && /^https:\/\/(www\.)?asu\.ru\//i.test(address) && typeof Plugins.ScheduleCronet?.get === 'function';
      const direct = !cronet && retry !== 'webview' && !local && /^https:\/\//i.test(address) && typeof Plugins.CapacitorHttp?.get === 'function';
      const attempt = { name, local, pending: true };
      report.attempts.push(attempt);
      const request = fetchText(address, attempt, direct, cronet);
      diagnostics();
      try {
        const text = await request;
        if (generation !== refreshGeneration) return;
        const calendar = readCalendar(text);
        const windowDates = address === url ? period : null;
        if (windowDates) {
          // ASU can include a fourth week. Validate the full ICS before filtering.
          const seen = new Set();
          calendar.lessons = calendar.lessons.filter(l => {
            if (l.date < period.start || l.date > period.end) return false;
            const key = JSON.stringify([l.uid, l.date, l.start]);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        }
        const entries = calendar.lessons;
        attempt.count = entries.length;
        attempt.first = entries[0]?.date;
        attempt.last = entries[entries.length - 1]?.date;
        if (name === 'копия на GitHub') {
          attempt.checked = /^X-DZ-CHECKED:(\d{4}-\d{2}-\d{2})\r?$/m.exec(text)?.[1];
          if (attempt.checked && attempt.checked < ymd(addDays(new Date(), -1))) {
            throw new Error('С момента проверки копии прошло больше суток. Скачайте ICS через браузер.');
          }
          if (entries.length && attempt.last < todayYmd()) {
            throw new Error('В копии только прошлые занятия. Скачайте ICS через браузер.');
          }
        }
        applyICS(calendar, name, windowDates);
        accepted = attempt;
        if (address === url) store.set('lastSiteSync', { at: new Date().toISOString(), count: entries.length });
        if (local) {
          state.lastCheckDay = null;
          store.set('lastCheckDay', null);
        }
        break;
      } catch (err) {
        if (generation !== refreshGeneration) return;
        attempt.error = err.message;
        if (attempt.retry) sources.unshift([address, name, local, cronet ? 'android' : 'webview']);
      } finally { attempt.pending = false; }
    }
    refreshing = false;
    store.set('scheduleReport', report);
    diagnostics();
    $('#btn-refresh').classList.remove('spin');
    if (accepted) {
      const expired = accepted.last && accepted.last < todayYmd();
      const backup = accepted.name !== report.attempts[0].name;
      let message = expired ? 'В расписании только прошлые занятия.' : '';
      if (!accepted.count) message = emptyMessage();
      if (backup) message = 'Используется ' + accepted.name + '. ' + message;
      setStatus(message, !!expired || backup);
      render();
      if (manual && !message && !$('#dlg-diagnostics').open) toast('Расписание обновлено');
    } else {
      setStatus(state.lessons.length ? 'Обновление не удалось. Показаны сохранённые занятия.'
        : 'Не удалось загрузить расписание. Откройте диагностику в настройках.', true);
    }
  }

  $('#btn-diagnostics').onclick = () => {
    $('#diag-note').textContent = 'Проверка заново запрашивает расписание по сохранённой ссылке и обновляет занятия.';
    diagnostics();
    $('#dlg-diagnostics').showModal();
  };
  $('#diag-run').onclick = () => {
    if (normalizeUrl($('#set-url').value) !== state.settings.url) {
      $('#diag-note').textContent = 'Сначала сохраните новую ссылку в настройках.';
      return;
    }
    refresh(true, true);
  };


  // The schedule is checked once a day.
  function refreshIfNewDay() {
    if (state.lastCheckDay !== todayYmd() || (report && report.version !== '2.0.6')) refresh(false);
  }

  function setStatus(text, warn) {
    const el = $('#status');
    el.textContent = text;
    el.classList.toggle('warn', !!warn);
  }

  let toastTimer;
  function toast(text) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    (Array.from(document.querySelectorAll('dialog[open]')).pop() || document.body).append(el);
    el.setAttribute('role','status');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // ---------- reminders ----------
  // By default fires the day before the due date at settings.remindTime;
  // a time chosen by hand (h.remindAt, "YYYY-MM-DDTHH:MM") wins.
  function defaultRemindAt(date) {
    if (!date) return null;
    const [hh, mm] = (state.settings.remindTime || '18:00').split(':').map(Number);
    const d = addDays(fromYmd(date), -1);
    d.setHours(hh || 0, mm || 0, 0, 0);
    return d.getTime();
  }
  function parseLocal(s) {
    const [date, time] = s.split('T');
    const d = fromYmd(date);
    const [hh, mm] = (time || '00:00').split(':').map(Number);
    d.setHours(hh || 0, mm || 0, 0, 0);
    return d.getTime();
  }
  function toLocalInput(ms) {
    const d = new Date(ms);
    return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function remindAt(h) {
    if (h.remindAt) return parseLocal(h.remindAt);
    const d = due(h);
    return d ? defaultRemindAt(d.date) : null;
  }
  function remindLabel(at) {
    const d = new Date(at);
    return `${relDate(ymd(d)).toLowerCase()} в ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function syncReminders() {
    if (!LN && !window.ReminderDB) return;
    const list = [];
    for (const h of state.homework) {
      if (!h.remind || h.done) continue;
      const d = due(h);
      const at = remindAt(h);
      if (at == null) continue;
      let when = '';
      if (d) {
        const days = Math.round((fromYmd(d.date) - fromYmd(ymd(new Date(at)))) / 86400000);
        when = days === 0 ? 'Сегодня' : days === 1 ? 'Завтра' : 'К ' + prettyDate(d.date).toLowerCase();
      }
      const l = d && d.lesson;
      list.push({
        id: h.id,
        key: h.id + '@' + at,
        at,
        from: Date.parse(h.remindFrom || h.createdAt) || 0,
        title: `${when ? when + ': ' : ''}${h.subject}`,
        body: h.text + (l ? `\nПара: ${prettyDate(l.date)}, ${l.start}${l.room ? ', ауд. ' + l.room : ''}`
          : d ? `\nСдать до: ${prettyDate(d.date)}` : ''),
      });
    }
    if (LN) scheduleNative(list);
    else window.ReminderDB.set('reminders', list).catch(() => {});
  }

  // In the APK reminders are real Android alarms: exact time, even when the app is closed.
  const TEST_NOTIFICATION_ID = 1;
  function nativeId(key) {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    return (Math.abs(h) % 2000000000) + 10;
  }
  let nativeChain = Promise.resolve();
  function scheduleNative(list) {
    nativeChain = nativeChain.then(async () => {
      const perm = await LN.checkPermissions();
      if (perm.display !== 'granted') return;
      const pending = (await LN.getPending()).notifications.filter((n) => n.id !== TEST_NOTIFICATION_ID);
      if (pending.length) await LN.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
      const now = Date.now();
      const items = list.filter((r) => r.at > now && r.at > r.from).map((r) => ({
        id: nativeId(r.key),
        title: r.title,
        body: r.body,
        largeBody: r.body,
        smallIcon: 'ic_stat_dz',
        schedule: { at: new Date(r.at), allowWhileIdle: true },
        extra: { goto: 'homework' },
      }));
      if (items.length) await LN.schedule({ notifications: items });
    }).catch(() => {});
  }

  async function fireDueReminders() {
    if (NATIVE || !window.ReminderDB || !('serviceWorker' in navigator)) return;
    try { await window.ReminderDB.fireDue(await navigator.serviceWorker.ready); } catch { /* ignore */ }
  }

  // Returns true when notifications are allowed (asks the first time).
  async function ensureNotifyPermission() {
    if (LN) {
      try {
        let p = await LN.checkPermissions();
        if (p.display !== 'granted') p = await LN.requestPermissions();
        if (p.display === 'granted') { syncReminders(); return true; }
      } catch { /* ignore */ }
      toast('Уведомления запрещены — разрешите их в настройках Android');
      return false;
    }
    if (typeof Notification === 'undefined') { toast('Этот браузер не поддерживает уведомления'); return false; }
    if (Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
      if (Notification.permission === 'granted') setupBackgroundSync();
    }
    if (Notification.permission !== 'granted') {
      toast('Уведомления запрещены — разрешите их в настройках Chrome');
      return false;
    }
    return true;
  }

  async function setupBackgroundSync() {
    if (NATIVE) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      if (!('periodicSync' in reg)) return;
      const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
      if (st.state === 'granted') await reg.periodicSync.register('dz-reminders', { minInterval: 60 * 60 * 1000 });
    } catch { /* not supported */ }
  }

  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const dark = theme === 'dark' || (theme === 'system' && systemTheme.matches);
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name=theme-color]').content = dark ? '#161e2e' : '#ffffff';
  }
  const savedTheme = () => store.get('theme', 'system');
  applyTheme(savedTheme());
  const followTheme = () => applyTheme(document.documentElement.dataset.theme);
  if (systemTheme.addEventListener) systemTheme.addEventListener('change', followTheme);
  else systemTheme.addListener(followTheme);
  document.querySelectorAll('[name=theme]').forEach(r => r.onchange = () => applyTheme(r.value));
  $('#dlg-settings').addEventListener('close', () => applyTheme(savedTheme()));

  // ---------- rendering ----------
  function render() {
    $('#title').textContent = state.tab === 'schedule' ? 'Расписание' : 'Моё ДЗ';
    $('#btn-refresh').hidden = state.tab !== 'schedule';
    $('#week-nav').hidden = state.tab !== 'schedule';
    $('#view-schedule').hidden = state.tab !== 'schedule';
    $('#view-homework').hidden = state.tab !== 'homework';
    document.querySelectorAll('.tab').forEach(t => {
      const active = t.dataset.tab === state.tab;
      t.classList.toggle('active', active);
      t.setAttribute('aria-current', active ? 'page' : 'false');
    });
    const n = pendingCount();
    const badge = $('#hw-badge');
    badge.hidden = n === 0;
    badge.textContent = n;
    if (state.tab === 'schedule') renderSchedule(); else renderHomework();
  }

  function typeClass(t) { return { 'лек.': 'lec', 'пр.з.': 'prac', 'лаб.': 'lab' }[t] || 'other'; }

  function selectDay(date) {
    if (!date) return;
    state.selected = date;
    render();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $('#view-schedule').animate([{opacity: .45, transform: 'translateY(4px)'}, {opacity: 1, transform: 'none'}], {duration: 180});
    }
    window.scrollTo(0, 0);
  }
  function shiftWeek(delta) {
    selectDay(ymd(addDays(fromYmd(state.selected), delta * 7)));
  }
  function renderSchedule() {
    const date = state.selected, day = fromYmd(date);
    const monday = mondayOf(day), today = todayYmd(), hm = nowHM();
    const month = day.toLocaleString('ru-RU', { month: 'long' });
    $('#month').textContent = month[0].toUpperCase() + month.slice(1) + ' ' + day.getFullYear();
    $('#jump').value = date;
    $('#days').innerHTML = ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((name,i) => {
      const dt = addDays(monday,i), key = ymd(dt);
      const has = state.lessons.some(l => l.date === key && !l.cancelled);
      return `<button data-day="${key}" aria-label="${prettyDate(key)}" aria-pressed="${key === date}"
        class="${key === today ? 'today' : ''} ${has ? 'has' : ''}">${name}<b>${dt.getDate()}</b></button>`;
    }).join('');
    const lessons = state.lessons.filter(l => l.date === date);
    const n = lessons.filter(l => !l.cancelled).length;
    const label = [today,ymd(addDays(new Date(),1)),ymd(addDays(new Date(),-1))].includes(date)
      ? relDate(date) + ', ' + day.getDate() + ' ' + MONTHS[day.getMonth()] : prettyDate(date);
    let html = `<div class="section-title"><h2>${label}</h2><span>${n} ${n === 1 ? 'пара' : n >= 2 && n <= 4 ? 'пары' : 'пар'}</span></div>`;
    if (!lessons.length) {
      const nearest = state.lessons.find(l => l.date > date && !l.cancelled) ||
        [...state.lessons].reverse().find(l => l.date < date && !l.cancelled);
      html += `<div class="placeholder">${icon('calendar')}<h2>${state.lessons.length || report?.attempts?.some(a => a.count === 0) ? 'На этот день пар нет' : 'Нет расписания'}</h2>
        ${nearest ? `<button class="btn ghost" data-day="${nearest.date}">${nearest.date > date ? 'Ближайшие' : 'Последние'} пары · ${fromYmd(nearest.date).getDate()} ${MONTHS[fromYmd(nearest.date).getMonth()]}</button>`
        : '<button class="btn ghost" data-settings>Настроить расписание</button>'}</div>`;
    }
    for (const l of lessons) {
      const hw = [...new Set([...hwFor(l), ...hwGivenAt(l)])];
      const open = hw.filter(h => !h.done).length;
      const isNow = !l.cancelled && date === today && l.start <= hm && hm < l.end;
      const past = date < today || (date === today && l.end && l.end <= hm);
      html += `<button class="lesson slot type-${typeClass(l.typeShort)} ${isNow ? 'now' : ''} ${past ? 'past' : ''} ${l.cancelled ? 'cancelled' : ''}" data-uid="${esc(l.uid)}">
        <span class="time"><b>${esc(l.start)}</b><span>${esc(l.end)}</span></span>
        <span class="track"></span>
        <span class="card">
          <span class="card-head"><span class="kind">${esc(l.type || 'Занятие')}</span>
            ${isNow ? '<span class="live">Сейчас</span>' : l.cancelled ? '<span class="overdue">Отменено</span>' : ''}
            ${hw.length ? `<span class="hw-pill ${open ? '' : 'ok'}">${icon(open ? 'tasks':'check')} ДЗ${open > 1 ? ' '+open : ''}</span>` : ''}
          </span>
          <span class="subj">${esc(l.subject)}</span>
          <span class="meta">${l.room ? `<span>${icon('pin')}Ауд. ${esc(l.room)}</span>` : ''}${l.teacher ? `<span>${icon('user')}${esc(l.teacher)}</span>` : ''}</span>
        </span></button>`;
    }
    const parts = [today,ymd(addDays(new Date(),1))].map(key => {
      const count = state.homework.filter(h => !h.done && due(h)?.date === key).length;
      return count ? relDate(key).toLowerCase() + ' — ' + count : '';
    }).filter(Boolean);
    if (parts.length) html += `<button class="banner" data-goto="homework">${icon('tasks')} Сдать ДЗ ${parts.join(', ')} ${icon('right')}</button>`;
    if (state.lastUpdate) {
      const d = new Date(state.lastUpdate.at);
      html += `<p class="updated">${state.calName ? esc(state.calName) + '<br>' : ''}Обновлено ${d.toLocaleDateString('ru-RU')} в ${d.toLocaleTimeString('ru-RU', { hour:'2-digit', minute:'2-digit' })} · ${esc(state.lastUpdate.source)}</p>`;
    }
    $('#view-schedule').innerHTML = html;
  }

  function renderHomework() {
    const today = todayYmd();
    const pending = state.homework.filter((h) => !h.done).map((h) => ({ h, d: due(h) }));
    pending.sort((a, b) => dueKey(a.d).localeCompare(dueKey(b.d)));
    const done = state.homework.filter((h) => h.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));

    const total = state.homework.length;
    const pct = total ? Math.round(done.length * 100 / total) : 0;
    const expanded = $('.done-block')?.open;
    let html = '<div class="progress"><div><span>Мой прогресс</span><strong>' + done.length + ' из ' + total + '</strong>заданий выполнено</div>' +
      '<div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><circle cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="' + pct + ' 100"/></svg>' + pct + '%</div></div>';
    if (!pending.length) {
      html += '<div class="placeholder">' + icon('tasks') + '<h2>' + (total ? 'Всё сделано!' : 'Заданий пока нет') + '</h2><p>Нажмите на плюс или выберите пару в расписании.</p></div>';
    } else {
      const groups = new Map();
      for (const it of pending) {
        const k = it.d ? it.d.date : '';
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(it);
      }
      for (const [date, items] of groups) {
        const overdue = date && date < today;
        const head = !date ? 'Без срока'
          : (overdue ? 'Просрочено · ' : '') + relDate(date);
        html += `<h2 class="due-head ${overdue ? 'overdue' : ''}">${esc(head)}</h2>
          <ul class="hw-list">${items.map((it) => hwItem(it.h, true)).join('')}</ul>`;
      }
    }
    if (done.length) {
      html += `<details class="done-block" ${expanded ? "open" : ""}><summary>Выполнено (${done.length})</summary>
        <ul class="hw-list">${done.map((h) => hwItem(h, true)).join('')}</ul>
        <button class="btn ghost small" id="btn-clear-done">Удалить выполненные</button></details>`;
    }
    $('#view-homework').innerHTML = html;
  }

  function hwItem(h, showSubject) {
    const d = due(h), at = remindAt(h);
    const date = d ? fromYmd(d.date) : null;
    const label = d ? `${date.getDate()} ${MONTHS[date.getMonth()]}${d.lesson ? ', '+d.lesson.start : ''}` : 'К следующей паре';
    return `<li class="hw ${h.done ? 'done' : ''}" data-id="${esc(h.id)}">
      <button class="check" data-act="toggle" aria-label="${h.done ? 'Вернуть в работу' : 'Отметить выполненным'}"><span>${h.done ? icon('check') : ''}</span></button>
      <div class="hw-body">
        ${showSubject ? `<div class="hw-subj">${esc(h.subject)}</div>` : ''}
        <button class="hw-text" data-act="edit">${esc(h.text)}</button>
        ${!h.done ? `<button class="hw-when" data-act="when" aria-label="Изменить срок и время напоминания">
          <span>${icon('calendar')}${label}</span>
          ${h.remind && at ? `<span>${icon('clock')}${esc(remindLabel(at))}</span>` : ''}
        </button>` : ''}
        <div class="hw-actions">
          ${!h.done ? `<button class="bell ${h.remind ? 'on' : ''}" data-act="bell" aria-pressed="${!!h.remind}" aria-label="${h.remind ? 'Выключить напоминание' : 'Включить напоминание'}">${icon(h.remind ? 'bell':'mute')}</button>` : ''}
          <button data-act="edit" aria-label="Изменить текст">${icon('edit')}</button>
          <button class="del" data-act="delete" aria-label="Удалить">${icon('trash')}</button>
        </div>
      </div>
    </li>`;
  }

  // ---------- lesson dialog ----------
  function openLesson(uidValue) {
    const l = typeof uidValue === 'object' ? uidValue : state.lessons.find((x) => x.uid === uidValue);
    if (!l) return;
    state.openLesson = l;
    $('#lesson-info').innerHTML = `
      <div class="li-type type-${typeClass(l.typeShort)}">${esc(l.type)}</div>
      <h2>${esc(l.subject)}</h2>
      <p>${esc(prettyDate(l.date))}, ${esc(l.start)}–${esc(l.end)}</p>
      <p>${l.room ? 'Аудитория ' + esc(l.room) : ''}${l.teacher ? ' · ' + esc(l.teacher) : ''}</p>`;
    if (l.manual) $('#lesson-info').innerHTML = '<h2>' + esc(l.subject) + '</h2>';
    renderLessonHw();
    $('#hw-text').value = '';
    $('#hw-remind').checked = state.settings.remindDefault !== false;
    state.draft = { dueDate: null, remindAt: null };
    updateDuePreview();
    if ($('#dlg-pick').open) $('#dlg-pick').close();
    $('#dlg-lesson').showModal();
    $('#dlg-lesson').scrollTop = 0;
  }

  function updateDuePreview() {
    const l = state.openLesson;
    if (!l) return;
    const draft = draftHw();
    const d = due(draft);
    if (draft.dueDate) {
      $('#due-preview').innerHTML = `Сдать до: <b>${esc(prettyDate(d.date).toLowerCase())}</b>${d.lesson ? ` (пара в ${esc(d.lesson.start)})` : ''}`;
    } else {
      $('#due-preview').innerHTML = d
        ? `Сдать к следующей паре: <b>${esc(prettyDate(d.date).toLowerCase())}, ${esc(d.lesson.start)}</b> · ${esc(d.lesson.type)}`
        : 'Следующей пары по этому предмету пока нет в расписании. Как только она появится на сайте, ДЗ привяжется к ней автоматически.';
    }
    const at = remindAt(draft);
    const el = $('#remind-preview');
    $('#remind-title').textContent = draft.remindAt ? 'Напомнить' : 'Напомнить накануне';
    if (!$('#hw-remind').checked) el.textContent = 'выключено';
    else if (at == null) el.textContent = 'накануне следующей пары, когда она появится';
    else if (at <= Date.now()) el.textContent = 'время уже прошло — напоминания не будет';
    else el.textContent = remindLabel(at);
  }

  function draftHw() {
    const l = state.openLesson;
    return { subject: l.subject, fromDate: l.date, fromStart: l.start,
      dueDate: state.draft && state.draft.dueDate, remindAt: state.draft && state.draft.remindAt };
  }

  // ---------- custom deadline and reminder time ----------
  // target: { draft: true } for the homework being written, or { id } for a saved one.
  function openWhen(target) {
    state.whenTarget = target;
    const h = target.draft ? draftHw() : state.homework.find((x) => x.id === target.id);
    if (!h) return;
    $('#when-subject').textContent = h.subject;
    $('#when-due').value = h.dueDate || '';
    $('#when-remind').value = h.remindAt || '';
    updateWhenHints();
    $('#dlg-when').showModal();
  }
  function whenBase() {
    const t = state.whenTarget;
    return t.draft ? draftHw() : state.homework.find((x) => x.id === t.id);
  }
  function updateWhenHints() {
    const base = whenBase();
    if (!base) return;
    const auto = nextLesson(base);
    $('#when-due-hint').textContent = auto
      ? `Пусто — к следующей паре: ${prettyDate(auto.date).toLowerCase()}, ${auto.start}`
      : 'Пусто — к следующей паре, когда она появится в расписании';
    const dueDate = $('#when-due').value || (auto && auto.date);
    const def = defaultRemindAt(dueDate);
    $('#when-remind-hint').textContent = def
      ? `Пусто — накануне: ${remindLabel(def)}`
      : 'Пусто — накануне срока';
  }
  function saveWhen() {
    const dueDate = $('#when-due').value || null;
    const remindAtV = $('#when-remind').value || null;
    const t = state.whenTarget;
    if (t.draft) {
      state.draft = { dueDate, remindAt: remindAtV };
      if (remindAtV) $('#hw-remind').checked = true;
      updateDuePreview();
      return;
    }
    const h = state.homework.find((x) => x.id === t.id);
    if (!h) return;
    h.dueDate = dueDate;
    h.remindAt = remindAtV;
    h.remindFrom = new Date().toISOString();
    if (remindAtV) h.remind = true;
    save();
    render();
    if (state.openLesson && $('#dlg-lesson').open) { renderLessonHw(); updateDuePreview(); }
    if (h.remind) {
      ensureNotifyPermission();
      const at = remindAt(h);
      toast(at == null ? 'Сохранено' : at > Date.now() ? 'Напомню ' + remindLabel(at) : 'Сохранено · время напоминания уже прошло');
    } else {
      toast('Сохранено');
    }
  }

  function renderLessonHw() {
    const l = state.openLesson;
    const due = hwFor(l);
    const given = hwGivenAt(l).filter((h) => !due.includes(h));
    let html = '';
    if (due.length) html += '<li class="sub">Нужно сделать к этой паре</li>' + due.map((h) => hwItem(h, false)).join('');
    if (given.length) html += '<li class="sub">Задано на этой паре</li>' + given.map((h) => hwItem(h, false)).join('');
    if (!html) html = '<li class="empty">Заданий пока нет</li>';
    $('#lesson-hw').innerHTML = html;
  }

  function addHomework() {
    const l = state.openLesson;
    const text = $('#hw-text').value.trim();
    if (!l || !text) return false;
    const remind = $('#hw-remind').checked;
    const draft = state.draft || {};
    state.homework.push({
      id: uid(), subject: l.subject, text,
      fromUid: l.uid, fromDate: l.date, fromStart: l.start,
      dueDate: draft.dueDate || null, remindAt: draft.remindAt || null,
      remind, done: false, createdAt: new Date().toISOString(),
    });
    state.draft = { dueDate: null, remindAt: null };
    save();
    if (remind) ensureNotifyPermission();
    return true;
  }

  function hwAction(id, act) {
    const i = state.homework.findIndex((h) => h.id === id);
    if (i < 0) return;
    const h = state.homework[i];
    if (act === 'edit') {
      $('#edit-subject').textContent = h.subject;
      $('#edit-text').value = h.text;
      $('#dlg-edit').dataset.id = h.id;
      $('#dlg-edit').showModal();
      return;
    }
    if (act === 'toggle') {
      h.done = !h.done;
      h.doneAt = h.done ? new Date().toISOString() : null;
    } else if (act === 'bell') {
      h.remind = !h.remind;
      if (h.remind) {
        h.remindFrom = new Date().toISOString();
        ensureNotifyPermission();
        const at = remindAt(h);
        toast(!at ? 'Напомню накануне, когда пара появится в расписании'
          : at > Date.now() ? 'Напомню ' + remindLabel(at) : 'Время напоминания уже прошло');
      } else {
        toast('Напоминание выключено');
      }
    } else if (act === 'when') {
      openWhen({ id });
      return;
    } else if (act === 'delete') {
      if (!confirm('Удалить задание?')) return;
      state.homework.splice(i, 1);
    }
    save();
    render();
    if (state.openLesson && $('#dlg-lesson').open) { renderLessonHw(); updateDuePreview(); }
  }

  // ---------- "+" : pick one of today's lessons ----------
  function openPicker() {
    const today = todayYmd();
    let day = state.tab === 'schedule' ? state.selected : today;
    let lessons = state.lessons.filter((l) => l.date === day);
    if (!lessons.length) {
      // No lessons today — offer the most recent day with lessons.
      const past = state.lessons.filter((l) => l.date <= day);
      if (past.length) { day = past[past.length - 1].date; lessons = state.lessons.filter((l) => l.date === day); }
    }
    $('#pick-title').textContent = 'Выберите пару · ' + relDate(day).toLowerCase();
    $('#pick-list').innerHTML = lessons.length
      ? lessons.map((l) => `<button class="lesson type-${typeClass(l.typeShort)}" data-uid="${esc(l.uid)}">
          <div class="time"><b>${esc(l.start)}</b><span>${esc(l.end)}</span></div>
          <div class="body"><div class="subj">${esc(l.subject)}</div><div class="meta"><span class="kind">${esc(l.type)}</span></div></div>
        </button>`).join('')
      : '<p class="empty">В расписании нет пар.</p>';
    $('#manual-subject').value = '';
    $('#dlg-pick').showModal();
  }

  $('#edit-save').onclick = e => {
    const h = state.homework.find(x => x.id === $('#dlg-edit').dataset.id);
    const text = $('#edit-text').value.trim();
    if (!h || !text) { e.preventDefault(); $('#edit-text').focus(); return; }
    h.text = text;
    save(); render();
    if ($('#dlg-lesson').open) renderLessonHw();
  };
  $('#jump').onclick = e => {
    if (e.target.showPicker) {
      try { e.target.showPicker(); e.preventDefault(); } catch { /* use native picker */ }
    }
  };
  $('#jump').onchange = e => selectDay(e.target.value);
  $('#days').onclick = e => {
    const day = e.target.closest('[data-day]');
    if (day) selectDay(day.dataset.day);
  };
  $('#view-schedule').onclick = e => {
    const day = e.target.closest('[data-day]');
    if (day) selectDay(day.dataset.day);
    if (e.target.closest('[data-settings]')) $('#btn-menu').click();
  };
  // ---------- events ----------
  document.addEventListener('click', (e) => {
    const lessonBtn = e.target.closest('.lesson');
    if (lessonBtn) { openLesson(lessonBtn.dataset.uid); return; }
    const actBtn = e.target.closest('[data-act]');
    if (actBtn) {
      e.preventDefault();
      hwAction(actBtn.closest('[data-id]').dataset.id, actBtn.dataset.act);
      return;
    }
    const tab = e.target.closest('.tab, [data-goto]');
    if (tab) { state.tab = tab.dataset.tab || tab.dataset.goto; render(); window.scrollTo(0, 0); return; }
    if (e.target.id === 'btn-clear-done' && confirm('Удалить все выполненные задания?')) {
      state.homework = state.homework.filter((h) => !h.done);
      save(); render();
    }
  });

  $('#prev-week').onclick = () => shiftWeek(-1);
  $('#next-week').onclick = () => shiftWeek(1);
  $('#this-week').onclick = () => selectDay(todayYmd());
  $('#btn-refresh').onclick = () => refresh(true);
  $('#fab-add').onclick = openPicker;
  $('#manual-add').onclick = () => {
    const subject = $('#manual-subject').value.trim();
    if (!subject) { $('#manual-subject').focus(); return; }
    openLesson({ uid: uid(), subject, manual: true, date: todayYmd(), start: nowHM(), type: '' });
  };

  $('#btn-add-hw').onclick = (e) => {
    e.preventDefault();
    if (addHomework()) {
      $('#hw-text').value = '';
      $('#dlg-lesson').close();
      render();
      toast('Задание добавлено');
    } else {
      $('#hw-text').focus();
    }
  };
  $('#dlg-lesson').addEventListener('close', () => { if (!$('#dlg-lesson').open) state.openLesson = null; });
  $('#btn-when').onclick = () => openWhen({ draft: true });
  $('#when-due').oninput = updateWhenHints;
  $('#btn-when-save').onclick = saveWhen;
  $('#btn-when-reset').onclick = (e) => {
    e.preventDefault();
    $('#when-due').value = '';
    $('#when-remind').value = '';
    updateWhenHints();
  };
  $('#btn-when-quick').onclick = (e) => {
    // quick fill: remind at the usual time the day before the chosen deadline
    e.preventDefault();
    const base = whenBase();
    const auto = base && nextLesson(base);
    const dueDate = $('#when-due').value || (auto && auto.date);
    const def = defaultRemindAt(dueDate);
    $('#when-remind').value = toLocalInput(def || Date.now() + 3600 * 1000);
  };
  $('#hw-remind').onchange = () => {
    updateDuePreview();
    if ($('#hw-remind').checked) ensureNotifyPermission();
  };

  $('#btn-menu').onclick = () => {
    document.querySelectorAll('[name=theme]').forEach(r => { r.checked = r.value === savedTheme(); });
    $('#set-url').value = state.settings.url || '';
    $('#set-remind-time').value = state.settings.remindTime || '18:00';
    $('#set-remind-default').checked = state.settings.remindDefault !== false;
    $('#dlg-settings').showModal();
    $('#dlg-settings').scrollTop = 0;
  };
  // Accepts both the group page (…/timetable/students/15/2129441855/) and the export
  // link (…/?file=2129441855.ics); a page link is turned into the export link.
  function normalizeUrl(u) {
    u = (u || '').trim();
    if (!u) return DEFAULT_URL;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    const m = /^https?:\/\/(?:www\.)?asu\.ru\/(timetable\/[^?#]*?)\/?(?:[?#].*)?$/i.exec(u);
    if (m && !/[?&]file=/.test(u)) {
      const id = (m[1].match(/(\d+)$/) || [])[1];
      if (id) return `https://www.asu.ru/${m[1]}/?file=${id}.ics`;
    }
    return u;
  }

  $('#btn-save-settings').onclick = () => {
    store.set('theme', document.documentElement.dataset.theme);
    const url = normalizeUrl($('#set-url').value);
    const changed = url !== state.settings.url;
    state.settings.url = url;
    if (changed) {
      refreshGeneration++; refreshing = false;
      report = null; store.set('fileImport', null); store.set('scheduleReport', null); store.set('lastSiteSync', null);
      // another group: forget the old schedule (homework stays)
      state.lessons = [];
      state.calName = '';
      state.lastUpdate = null;
      state.lastCheckDay = null;
    }
    state.settings.remindTime = $('#set-remind-time').value || '18:00';
    state.settings.remindDefault = $('#set-remind-default').checked;
    save();
    render();
    if (changed) refresh(true);
  };
  $('#btn-test-notify').onclick = async () => {
    if (!(await ensureNotifyPermission())) return;
    if (LN) {
      await LN.schedule({ notifications: [{
        id: TEST_NOTIFICATION_ID, title: 'Проверка напоминаний',
        body: 'Уведомления работают! Так будет выглядеть напоминание о ДЗ.',
        smallIcon: 'ic_stat_dz', schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: true },
      }] });
      toast('Уведомление придёт через пару секунд');
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification('Проверка напоминаний', {
      body: 'Уведомления работают! Так будет выглядеть напоминание о ДЗ.',
      icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: './#homework' },
    });
  };
  function importCalendar(text, incoming) {
    const calendar = readCalendar(text);
    const count = calendar.lessons.length;
    if (incoming && count) {
      const first = prettyDate(calendar.lessons[0].date);
      const last = prettyDate(calendar.lessons[count - 1].date);
      if (!confirm('Открыть расписание из файла ICS?\nПар: ' + count + ' · ' + first +
          ' — ' + last + '\nЗанятия за этот период будут заменены. ДЗ сохранятся.')) return;
    }
    applyICS(calendar, 'файл ICS');
    refreshGeneration++;
    refreshing = false;
    $('#btn-refresh').classList.remove('spin');
    if ($('#dlg-diagnostics').open) $('#dlg-diagnostics').close();
    if ($('#dlg-settings').open) $('#dlg-settings').close();
    report = store.get('scheduleReport', null);
    store.set('fileImport', {at: new Date().toISOString(), count});
    setStatus(count ? '' : emptyMessage());
    render();
    toast(count ? 'Загружено из ICS · Пар: ' + count : 'Файл ICS прочитан. Пар нет.');
  }

  $('#set-file').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 4194304) throw new Error('Файл больше 4 МБ');
      importCalendar(await file.text(), false);
    } catch (err) { alert('Не удалось прочитать файл: ' + err.message); }
    e.target.value = '';
  };

  if (Plugins.ScheduleFiles) {
    Plugins.ScheduleFiles.addListener('calendar', event => {
      if (event.error) {
        alert('Нет доступа к файлу или он больше 4 МБ. Выберите ICS в настройках.');
        return;
      }
      try { importCalendar(event.text, true); }
      catch (err) { alert('Не удалось прочитать файл: ' + err.message); }
    });
  }

  async function downloadInBrowser() {
    try {
      const url = new URL(scheduleRequest(normalizeUrl($('#set-url').value)).url);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
      if (NATIVE) await Plugins.ScheduleFiles.download({ url: url.href });
      else window.open(url.href, '_blank', 'noopener,noreferrer');
    } catch {
      alert('Не удалось открыть браузер. Проверьте ссылку HTTPS и наличие браузера.');
    }
  }
  $('#download-ics').onclick = downloadInBrowser;
  $('#diag-download').onclick = downloadInBrowser;
  $('#diag-import').onclick = () => $('#set-file').click();

  $('#btn-backup').onclick = async () => {
    const json = JSON.stringify({ homework: state.homework }, null, 2);
    if (NATIVE && Plugins.Filesystem && Plugins.Share) {
      // The Android WebView can't download files — save to cache and open the share sheet.
      try {
        const { uri } = await Plugins.Filesystem.writeFile({
          path: `dz-backup-${todayYmd()}.json`, data: json, directory: 'CACHE', encoding: 'utf8',
        });
        await Plugins.Share.share({ title: 'Резервная копия ДЗ', files: [uri], dialogTitle: 'Сохранить копию ДЗ' });
      } catch (err) {
        if (!/cancel/i.test(String(err && err.message))) alert('Не удалось сохранить копию: ' + (err && err.message));
      }
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dz-backup-${todayYmd()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#set-restore').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.homework)) throw new Error('неверный формат');
      const ids = new Set(state.homework.map((h) => h.id));
      const added = data.homework.filter(h => {
        if (!h || typeof h.id !== 'string' || !h.id || ids.has(h.id)) return false;
        if (typeof h.subject !== 'string' || typeof h.text !== 'string' ||
            (h.dueDate && !/^\d{4}-\d\d-\d\d$/.test(h.dueDate)) ||
            (h.remindAt && !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(h.remindAt))) throw new Error('неверный формат задания');
        ids.add(h.id);
        return true;
      });
      if (added.length && added.some(h => h.remind && !h.done)) ensureNotifyPermission();
      state.homework = state.homework.concat(added);
      migrate(); save(); render();
      $('#dlg-settings').close();
      toast(`Восстановлено заданий: ${added.length}`);
    } catch (err) { alert('Не удалось восстановить: ' + err.message); }
    e.target.value = '';
  };

  // Close dialogs by tapping the backdrop.
  document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  // Swipe left/right to change week.
  let tx = null, ty = null;
  $('main').addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  $('main').addEventListener('touchend', (e) => {
    if (tx == null || state.tab !== 'schedule') return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    tx = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) { shiftWeek(dx < 0 ? 1 : -1); }
  }, { passive: true });

  let renderedDay = todayYmd();
  function updateDay() {
    if (renderedDay !== todayYmd() && state.selected === renderedDay) state.selected = todayYmd();
    renderedDay = todayYmd();
    render();
  }
  window.addEventListener('online', refreshIfNewDay);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    updateDay();
    fireDueReminders();
    refreshIfNewDay();
  });

  if (LN) {
    LN.addListener('localNotificationActionPerformed', () => { state.tab = 'homework'; render(); });
    LN.checkPermissions().then((p) => { if (p.display === 'prompt' && state.homework.some((h) => h.remind)) ensureNotifyPermission(); }).catch(() => {});
  }
  if (!NATIVE && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data && e.data.type === 'open-homework') { state.tab = 'homework'; render(); }
    });
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') setupBackgroundSync();
  }
  if (location.hash === '#homework') state.tab = 'homework';

  migrate();
  syncReminders();
  render();

  if (report?.attempts?.some(a => a.count === 0) && state.lastCheckDay === todayYmd() &&
      (!state.lastUpdate || report.at >= state.lastUpdate.at)) setStatus(emptyMessage());
  refreshIfNewDay();
  setTimeout(fireDueReminders, 1500);
  setInterval(() => { if (state.tab === "schedule" && !document.querySelector("dialog[open]")) updateDay(); fireDueReminders(); refreshIfNewDay(); }, 60 * 1000);
})();
