(() => {
  const DEFAULT_TARGET = '2030-01-01T00:00:00';
  const DEFAULT_TITLE = 'До отпуска';
  const DEFAULT_START = '2029-01-01T00:00:00';
  const store = {
    get(k) {
      try {
        return localStorage.getItem(k);
      } catch (e) {
        return null;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, v);
      } catch (e) {}
    },
  };
  let targetStr = store.get('cd_target') || DEFAULT_TARGET;
  let titleStr = store.get('cd_title') || DEFAULT_TITLE;
  let startStr = store.get('cd_start') || DEFAULT_START;

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const wait = (ms) =>
    new Promise((resolve) => {
      let elapsed = 0,
        previous = performance.now();
      function advance(now) {
        if (document.hidden) {
          document.addEventListener(
            'visibilitychange',
            () => {
              previous = performance.now();
              requestAnimationFrame(advance);
            },
            { once: true },
          );
          return;
        }
        elapsed += Math.min(100, now - previous);
        previous = now;
        if (elapsed >= ms) resolve();
        else requestAnimationFrame(advance);
      }
      requestAnimationFrame(advance);
    });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (x) => {
    x = clamp(x, 0, 1);
    return x * x * (3 - 2 * x);
  };
  function plural(n, one, few, many) {
    const a = n % 10,
      b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 4 && (b < 10 || b >= 20)) return few;
    return many;
  }

  const soldier = $('soldier'),
    planeEl = $('plane'),
    pctEl = $('pct'),
    shadowEl = $('pshadow'),
    scene = $('scene');

  /* ---------- геометрия сцены ---------- */
  const VBW = 340,
    STAIR_FOOT = 22,
    STAIR_TOP = 72,
    DOOR_X = 92,
    SILL = 50,
    DOOR_H = 40;
  const SOLDIER_H = 70,
    FEET = 21;
  function geom() {
    const sr = scene.getBoundingClientRect(),
      pr = planeEl.getBoundingClientRect();
    const k = pr.width / VBW;
    return { k, foot: pr.left - sr.left + STAIR_FOOT * k };
  }

  // Match a standing passenger to the cabin door in the same SVG units as the stairs.
  const passengerScale = (k) => (DOOR_H * 0.9 * k) / SOLDIER_H;
  let lastProgress = 0;
  function placeSoldier(progress) {
    lastProgress = progress;
    const g = geom();
    // Keep uniform details readable on the nearer lane. Only the last steps
    // before boarding bring the soldier back to the aircraft's physical scale.
    const boarding = phase === 'board';
    const near = 1.32;
    const projected = (near * progress) / (1 + (near - 1) * progress);
    const depth = 1 - projected;
    const laneHeight = clamp(innerWidth * 0.13, 47, 66);
    const scale = boarding ? passengerScale(g.k) : laneHeight * (1 + (near - 1) * depth) / SOLDIER_H;
    const lane = Math.min(24, parseFloat(getComputedStyle(soldier).bottom) * 0.37);
    const down = boarding ? 0 : lane * (0.46 + 0.54 * depth);
    const stop = g.foot - FEET - (boarding ? 0 : laneHeight * 0.45);
    const x = 14 + (stop - 14) * projected;
    soldier.style.left = x + 'px';
    soldier.style.transform = 'translateY(' + down + 'px) scale(' + scale + ')';
    $('route').style.width = progress * 100 + '%';
    pctEl.textContent = 'пройдено ' + Math.floor(progress * 100) + '%';
  }

  /* ---------- отдать честь по тапу ---------- */
  let saluteTimer;
  soldier.addEventListener('click', () => {
    if (phase !== 'walk') return;
    soldier.classList.add('salute');
    clearTimeout(saluteTimer);
    saluteTimer = setTimeout(() => soldier.classList.remove('salute'), 1800);
    if (navigator.vibrate)
      try {
        navigator.vibrate(30);
      } catch (e) {}
  });

  /* ---------- посадка и взлёт ---------- */
  let phase = 'walk',
    runId = 0,
    flight = null,
    landing = null,
    home = false;

  async function launch() {
    if (phase !== 'walk') return;
    phase = 'board';
    const my = ++runId;
    soldier.classList.remove('salute');
    placeSoldier(1);
    await wait(1100);
    if (my !== runId) return;
    pctEl.classList.add('gone');
    // подъём по трапу: сначала по ступеням, потом по площадке к двери
    const k = geom().k;
    const s = passengerScale(k);
    soldier.classList.add('aboard');
    const up = soldier.animate(
      [
        { transform: 'translate(0,0) scale(' + s + ')' },
        {
          transform: `translate(${(STAIR_TOP - STAIR_FOOT) * k}px, ${-SILL * k}px) scale(${s})`,
          offset: 0.72,
        },
        { transform: `translate(${(DOOR_X - STAIR_FOOT) * k}px, ${-SILL * k}px) scale(${s})` },
      ],
      { duration: 2600, easing: 'linear', fill: 'forwards' },
    );
    await up.finished.catch(() => {});
    if (my !== runId) return;
    soldier.classList.add('gone');
    await wait(700);
    if (my !== runId) return;
    planeEl.classList.add('closed'); // дверь закрывается, трап отъезжает
    await wait(1500);
    if (my !== runId) return;
    phase = 'flight';
    startFlight(my);
  }

  function startFlight(my) {
    const r = planeEl.getBoundingClientRect();
    const vw = innerWidth,
      vh = innerHeight;
    const g0 = { x: r.left + r.width * 0.706, y: r.top + r.height * 0.986 };
    const SPOOL = 0.8,
      T1 = 3.8,
      D = 8.5; // раскрутка, разбег, набор высоты (сек)
    const roll = vw * 0.34,
      A = (2 * roll) / (T1 * T1),
      v1 = A * T1;
    const L = { x: g0.x - roll, y: g0.y };
    const C = { x: L.x - (v1 * D) / 4, y: L.y - vh * 0.05 }; // скорость в точке отрыва совпадает с разбегом
    const E = { x: -vw * 0.08, y: vh * 0.26 };
    flight = { my, t0: performance.now(), g0, SPOOL, T1, D, A, L, C, E, done: false };
  }

  function stepFlight(now) {
    const f = flight;
    if (!f || f.done) return;
    const t = (now - f.t0) / 1000 - f.SPOOL;
    let x = 0,
      y = 0,
      rot = 0,
      sc = 1,
      op = 1;
    if (t > 0 && t < f.T1) {
      x = (-f.A * t * t) / 2;
      rot = 9 * smooth((t - (f.T1 - 0.6)) / 0.9);
      if (t > 1 && Math.random() < 0.7) puff(f.g0.x + x - 4, f.g0.y - 3, 'dust');
    } else if (t >= f.T1) {
      const tau = clamp((t - f.T1) / f.D, 0, 1),
        u = 1 - (1 - tau) * (1 - tau),
        iu = 1 - u;
      const px = iu * iu * f.L.x + 2 * u * iu * f.C.x + u * u * f.E.x;
      const py = iu * iu * f.L.y + 2 * u * iu * f.C.y + u * u * f.E.y;
      x = px - f.g0.x;
      y = py - f.g0.y;
      // нос смотрит по траектории (самолёт летит носом влево)
      const dx = 2 * iu * (f.C.x - f.L.x) + 2 * u * (f.E.x - f.C.x),
        dy = 2 * iu * (f.C.y - f.L.y) + 2 * u * (f.E.y - f.C.y);
      const ang = clamp(Math.atan2(-dy, -dx) * 57.3, 0, 26);
      const ramp = 9 * smooth((t - (f.T1 - 0.6)) / 0.9);
      rot = ramp + (ang - ramp) * smooth(tau * 5);
      sc = 1 - 0.92 * (1 - Math.pow(1 - tau, 1.5));
      op = tau > 0.82 ? 1 - (tau - 0.82) / 0.18 : 1;
      if (tau > 0.08 && !f.retracted) {
        f.retracted = true;
        planeEl.classList.add('gearup');
      }
      if (t - f.T1 > 0.25 && tau < 0.9) {
        const e = $('exh').getBoundingClientRect();
        puff(e.left, e.top, 'trail', sc);
      }
      if (tau >= 1) f.done = true;
    }
    applyPlane(x, y, rot, sc, op);
  }

  function applyPlane(x, y, rot, sc, op) {
    planeEl.style.transform = `translate(${x}px, ${y}px) rotate(${rot}deg) scale(${sc})`;
    planeEl.style.opacity = op;
    const lift = -y;
    shadowEl.style.transform = `translateX(${x}px) scaleX(${sc * clamp(1 - lift / 300, 0.3, 1)})`;
    shadowEl.style.opacity = clamp(1 - lift / 70, 0, 1) * op;
  }

  /* ---------- посадка (сверху справа → касание → пробег) ---------- */
  function startLanding(onStop) {
    planeEl.style.transform = '';
    const r = planeEl.getBoundingClientRect();
    const vw = innerWidth,
      vh = innerHeight;
    const g0 = { x: r.left + r.width * 0.706, y: r.top + r.height * 0.986 };
    const parkLeft = (vw - r.width) / 2;
    const P = { x: g0.x + (parkLeft - r.left), y: g0.y };
    const roll = vw * 0.12;
    const T = { x: P.x + roll, y: g0.y };
    const C = { x: T.x + vw * 0.1, y: T.y - vh * 0.035 };
    const S = { x: C.x, y: vh * 0.1 };
    const D = 5.5;
    const vEnd = (1.6 * 2 * (C.x - T.x)) / D; // скорость в момент касания
    const dec = (vEnd * vEnd) / (2 * roll);
    landing = {
      t0: performance.now(),
      g0,
      T,
      C,
      S,
      D,
      vEnd,
      dec,
      Tr: vEnd / dec,
      gear: false,
      td: false,
      stopped: false,
      onStop,
    };
    applyPlane(S.x - g0.x, S.y - g0.y, 2.5, 0.15, 0);
  }

  function stepLanding(now) {
    const L = landing;
    if (!L || L.stopped) return;
    const t = (now - L.t0) / 1000;
    let x,
      y = 0,
      rot,
      sc = 1,
      op = 1;
    if (t < L.D) {
      const tau = Math.max(0, t / L.D),
        u = Math.pow(tau, 1.6),
        iu = 1 - u;
      x = iu * iu * L.S.x + 2 * u * iu * L.C.x + u * u * L.T.x - L.g0.x;
      y = iu * iu * L.S.y + 2 * u * iu * L.C.y + u * u * L.T.y - L.g0.y;
      sc = 0.15 + 0.85 * Math.pow(tau, 1.25);
      rot = 2.5 + 4 * smooth((tau - 0.78) / 0.22); // выравнивание перед касанием
      op = clamp(tau / 0.08, 0, 1);
      if (!L.gear && tau > 0.3) {
        L.gear = true;
        planeEl.classList.remove('gearup');
      }
    } else {
      const tr = Math.min(t - L.D, L.Tr);
      x = L.T.x - (L.vEnd * tr - 0.5 * L.dec * tr * tr) - L.g0.x;
      rot = 6.5 * (1 - smooth(tr / 1.3)); // опускается нос
      const mg = $('mg').getBoundingClientRect();
      if (!L.td) {
        L.td = true;
        for (let i = 0; i < 14; i++) puff(mg.left, mg.top - 2, 'dust');
      } else if (tr < 1.6 && Math.random() < 0.6) puff(mg.left, mg.top - 2, 'dust');
      if (t - L.D >= L.Tr) {
        L.stopped = true;
        setTimeout(() => {
          if (landing === L) planeEl.classList.remove('ll');
        }, 1200);
        L.onStop();
      }
    }
    applyPlane(x, y, rot, sc, op);
  }

  /* ---------- прилёт в Барнаул ---------- */
  async function startHome() {
    const my = ++runId;
    home = true;
    phase = 'home';
    flight = null;
    particles.length = 0;
    document.body.classList.add('home');
    $('panel').classList.remove('open');
    $('welcome').hidden = false;
    $('citysign').hidden = false;
    clearTimeout(saluteTimer);
    soldier.getAnimations().forEach((a) => a.cancel());
    soldier.classList.remove('salute', 'ready', 'gone', 'left', 'waving');
    soldier.style.visibility = 'hidden';
    planeEl.classList.add('closed', 'gearup', 'll');
    await new Promise((res) => startLanding(res));
    if (my !== runId) return;
    await wait(500);
    if (my !== runId) return;
    planeEl.classList.remove('closed'); // дверь открывается, подъезжает трап
    await wait(900);
    if (my !== runId) return;
    // Солдатик приветствует Барнаул из двери самолёта
    const sr = scene.getBoundingClientRect(),
      pr = planeEl.getBoundingClientRect(),
      k = pr.width / VBW;
    soldier.style.transition = 'none';
    soldier.style.left = pr.left - sr.left + STAIR_FOOT * k - FEET + 'px';
    soldier.classList.add('left', 'waving');
    soldier.style.visibility = '';
    const s = passengerScale(k),
      door = `translate(${(DOOR_X - STAIR_FOOT) * k}px, ${-SILL * k}px) scale(${s})`;
    soldier.animate(
      [
        { transform: door, opacity: 0 },
        { transform: door, opacity: 1 },
      ],
      { duration: 900, easing: 'ease-out', fill: 'forwards' },
    );
    if (navigator.vibrate)
      try {
        navigator.vibrate(40);
      } catch (e) {}
  }

  function resetScene() {
    runId++;
    phase = 'walk';
    flight = null;
    particles.length = 0;
    soldier.getAnimations().forEach((a) => a.cancel());
    soldier.classList.remove('gone', 'salute', 'aboard');
    pctEl.classList.remove('gone');
    if (landing && !landing.stopped) landing.onStop();
    landing = null;
    soldier.classList.remove('left', 'waving');
    soldier.style.transition = '';
    soldier.style.transform = '';
    soldier.style.visibility = '';
    soldier.classList.add('ready');
    planeEl.classList.remove('closed', 'll', 'gearup');
    planeEl.style.transform = '';
    planeEl.style.opacity = '';
    shadowEl.style.transform = '';
    shadowEl.style.opacity = '';
  }

  /* ---------- таймер ---------- */
  function renderStatic() {
    $('title').textContent = titleStr;
    document.title = titleStr;
    const t = new Date(targetStr);
    $('target').textContent = isNaN(t)
      ? ''
      : t.toLocaleString('ru-RU', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });
  }

  const shown = {};
  function setNum(id, val, big) {
    if (shown[id] === val) return;
    const first = shown[id] === undefined;
    shown[id] = val;
    const el = $(id);
    el.textContent = val;
    if (big) el.style.fontSize = val.length > 3 ? 'min(' + Math.floor(85 / val.length) + 'vw,11vh)' : '';
    if (first || !el.animate || eco) return;
    el.animate(
      big
        ? [
            { transform: 'scale(1.06)', opacity: 0.7 },
            { transform: 'scale(1)', opacity: 1 },
          ]
        : [
            {
              transform: 'translateY(-14%) scale(1.12)',
              textShadow: '0 0 16px #7fffd4, 0 0 34px rgba(127,255,212,.8)',
              color: '#ffffff',
            },
            {
              transform: 'translateY(0) scale(1)',
              textShadow: '0 0 10px rgba(127,255,212,.55), 0 0 22px rgba(127,255,212,.25)',
              color: '#f3fffb',
            },
          ],
      { duration: big ? 700 : 450, easing: 'cubic-bezier(.2,.9,.3,1)' },
    );
  }

  function showDone(on) {
    document.querySelector('.progress').hidden = on;
    $('counter').hidden = on;
    $('done').hidden = !on;
  }

  function tick() {
    if (home) return;
    const diff = new Date(targetStr) - new Date();
    const over = isNaN(diff) || diff <= 0;
    if (over) {
      showDone(true);
      launch();
      return;
    }
    showDone(false);
    const span = new Date(targetStr) - new Date(startStr);
    const progress = span > 0 ? clamp(1 - diff / span, 0, 1) : 0;
    if (phase === 'walk') placeSoldier(progress);
    const total = Math.floor(diff / 1000);
    const d = Math.floor(total / 86400),
      h = Math.floor((total % 86400) / 3600),
      m = Math.floor((total % 3600) / 60),
      s = total % 60;
    setNum('d', String(d), true);
    $('dl').textContent = plural(d, 'день', 'дня', 'дней');
    setNum('h', pad(h));
    $('hl').textContent = plural(h, 'час', 'часа', 'часов');
    setNum('m', pad(m));
    $('ml').textContent = plural(m, 'минута', 'минуты', 'минут');
    setNum('s', pad(s));
    $('sl').textContent = plural(s, 'секунда', 'секунды', 'секунд');
  }

  /* ---------- настройки ---------- */
  let seasonMode = store.get('cd_season') || 'auto';
  let dynamic = store.get('cd_dynamic') !== '0',
    fixedHour = store.get('cd_period') || '13';
  let eco = store.get('cd_eco') === '1';
  const baseQuality = (navigator.hardwareConcurrency || 4) <= 4 || (navigator.deviceMemory || 4) <= 2 ? 1 : 0;
  let q = eco ? 2 : baseQuality;
  const seasonAt = (d) =>
    seasonMode === 'auto'
      ? ['winter', 'spring', 'summer', 'autumn'][Math.floor(((d.getMonth() + 1) % 12) / 3)]
      : seasonMode;
  $('dynamic').onchange = () => ($('period').hidden = $('dynamic').checked);
  $('gear').onclick = () => {
    $('name').value = titleStr;
    $('when').value = targetStr;
    $('from').value = startStr;
    $('season').value = seasonMode;
    $('dynamic').checked = dynamic;
    $('period').value = fixedHour;
    $('eco').checked = eco;
    $('dynamic').onchange();
    $('panel').classList.add('open');
    document.querySelector('.sheet').scrollTop = 0;
  };
  $('cancel').onclick = () => $('panel').classList.remove('open');
  $('panel').onclick = (e) => {
    if (e.target.id === 'panel') $('cancel').click();
  };
  $('save').onclick = () => {
    let v = $('when').value,
      f = $('from').value;
    if (!v || !f || !(new Date(f) < new Date(v))) {
      $('from').setCustomValidity('Начало пути должно быть раньше приезда');
      $('from').reportValidity();
      return;
    }
    if (v.length === 16) v += ':00';
    if (f.length === 16) f += ':00';
    const changed = v !== targetStr || f !== startStr;
    targetStr = v;
    startStr = f;
    titleStr = $('name').value.trim() || DEFAULT_TITLE;
    seasonMode = $('season').value;
    dynamic = $('dynamic').checked;
    fixedHour = $('period').value;
    eco = $('eco').checked;
    for (const [key, value] of Object.entries({
      title: titleStr,
      start: f,
      target: v,
      season: seasonMode,
      dynamic: +dynamic,
      period: fixedHour,
      eco: +eco,
    }))
      store.set('cd_' + key, value);
    $('panel').classList.remove('open');
    if (changed) resetScene();
    q = eco ? 2 : baseQuality;
    builtFor = '';
    renderStatic();
    tick();
  };
  $('when').oninput = $('from').oninput = () => $('from').setCustomValidity('');
  $('secret').onclick = () => {
    if (!home) {
      resetScene();
      $('back').hidden = false;
      startHome();
    }
  };
  $('back').onclick = () => {
    home = false;
    document.body.classList.remove('home');
    $('back').hidden = $('welcome').hidden = $('citysign').hidden = true;
    resetScene();
    tick();
  };
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (home) $('back').click();
      else $('cancel').click();
    }
  });

  /* =====================================================================
     ФОН: небо, звёзды, сияние, город, лес, аэропорт, снег (3 слоя)
     Статичные слои рисуются один раз в кэш — кадр стоит дёшево.
     ===================================================================== */
  const bg = $('sky'),
    bctx = bg.getContext('2d');
  const fx = $('fx'),
    fctx = fx.getContext('2d');
  const rnd = (a, b) => a + Math.random() * (b - a);
  // качество: 0 — полное, 1 — слабое железо, 2 — облегчённое (включается само, если кадры не успевают)
  let W,
    H,
    dpr,
    horizon,
    aur,
    actx,
    AW,
    AH,
    stars = [],
    snowFar = [],
    snowMid = [],
    snowNear = [];
  let builtFor = '';
  const particles = [];

  // спрайты
  function sprite(size, stops) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, col]) => g.addColorStop(o, col));
    x.fillStyle = g;
    x.fillRect(0, 0, size, size);
    return c;
  }
  const flake = sprite(32, [
    [0, 'rgba(255,255,255,1)'],
    [0.35, 'rgba(255,255,255,.8)'],
    [1, 'rgba(255,255,255,0)'],
  ]);
  const glowRed = sprite(32, [
    [0, 'rgba(255,120,110,1)'],
    [0.25, 'rgba(255,60,60,.6)'],
    [1, 'rgba(255,0,0,0)'],
  ]);
  const puffSpr = sprite(32, [
    [0, 'rgba(235,242,255,.9)'],
    [0.5, 'rgba(225,235,255,.35)'],
    [1, 'rgba(220,230,255,0)'],
  ]);

  const bands = [
    { col: [120, 255, 205], a: 0.55, base: 0.36, h: 0.32, f1: 1.1, f2: 3.1, s1: 0.00013, s2: 0.0002, o: 0 },
    { col: [170, 130, 255], a: 0.38, base: 0.3, h: 0.26, f1: 0.8, f2: 2.3, s1: 0.0001, s2: 0.00017, o: 2.1 },
    { col: [90, 200, 255], a: 0.3, base: 0.44, h: 0.22, f1: 1.5, f2: 3.7, s1: 0.00016, s2: 0.00011, o: 4.2 },
  ].map((b) => {
    // вертикальная «полоска» занавеса: яркая внизу, тает вверх
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 64;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 64);
    const [r, gg, bb] = b.col;
    g.addColorStop(0, `rgba(${r},${gg},${bb},0)`);
    g.addColorStop(0.55, `rgba(${r},${gg},${bb},.25)`);
    g.addColorStop(0.88, `rgba(${r},${gg},${bb},.95)`);
    g.addColorStop(1, `rgba(${r},${gg},${bb},0)`);
    x.fillStyle = g;
    x.fillRect(0, 0, 1, 64);
    b.strip = c;
    return b;
  });

  function build() {
    dpr = Math.min(window.devicePixelRatio || 1, [2, 1.5, 1][q]);
    // в Android WebView при запуске окно может на миг иметь нулевой размер
    W = innerWidth || document.documentElement.clientWidth || screen.width || 360;
    H = innerHeight || document.documentElement.clientHeight || screen.height || 640;
    builtFor = innerWidth + 'x' + innerHeight;
    for (const c of [bg, fx]) {
      c.width = Math.max(1, Math.round(W * dpr));
      c.height = Math.max(1, Math.round(H * dpr));
    }
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    horizon = $('ground').getBoundingClientRect().top + 1;
    if (!(horizon > 40)) horizon = H - 90;

    lightKey = null;
    lighting(new Date());
    // сияние: низкое разрешение, растягивается — мягко и дёшево
    AW = Math.max(1, Math.ceil(W / (q === 2 ? 4 : 3)));
    AH = Math.max(1, Math.ceil((horizon * 0.62) / 3));
    aur = document.createElement('canvas');
    aur.width = AW;
    aur.height = AH;
    actx = aur.getContext('2d');

    const n = (W * H) / 10000;
    stars = Array.from({ length: Math.round(n * 4.2) }, () => ({
      x: Math.random() * W,
      y: Math.random() * horizon * 0.8,
      r: Math.random() < 0.12 ? rnd(1.4, 2) : rnd(0.6, 1.2),
      p: Math.random() * 6.28,
      sp: rnd(900, 2200),
    }));
    const flakes = (count, r0, r1, v0, v1) =>
      Array.from({ length: Math.round(count) }, () => ({
        x: Math.random() * (W + 40) - 20,
        y: Math.random() * H,
        r: rnd(r0, r1),
        v: rnd(v0, v1),
        w: Math.random() * 6.28,
        ws: rnd(0.6, 1.4),
      }));
    const k = [1, 0.7, 0.45][q];
    stars.length = Math.round(stars.length * [1, 0.8, 0.6][q]);
    snowFar = flakes(n * 3.2 * k, 0.5, 1.1, 10, 18);
    snowMid = flakes(n * 1.8 * k, 1.3, 2.3, 26, 40);
    snowNear = flakes(n * 0.38 * k, 3, 5.5, 55, 85);
  }

  // параллакс: наклон телефона или движение мыши
  let par = 0,
    parT = 0;
  // Some Android WebViews emit no orientation events until the device moves.
  let orientationAt = -Infinity;
  addEventListener('deviceorientation', (e) => {
    if (!document.hidden && Number.isFinite(e.gamma)) {
      orientationAt = performance.now();
      parT = clamp(e.gamma / 25, -1, 1);
    }
  });
  addEventListener('devicemotion', (e) => {
    if (document.hidden || performance.now() - orientationAt < 500) return;
    const x = e.accelerationIncludingGravity?.x;
    if (Number.isFinite(x)) parT = clamp(-x / 4.15, -1, 1);
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') parT = (e.clientX / W - 0.5) * 2;
  });

  function puff(x, y, kind, sc = 1) {
    if (particles.length > 260) return;
    particles.push(
      kind === 'trail'
        ? {
            x: x + rnd(-1, 1),
            y: y + rnd(-1, 1),
            vx: rnd(-4, 4),
            vy: rnd(-3, 3),
            r0: 2.5 * sc + 1,
            r1: 12 * sc + 4,
            life: 2.6,
            age: 0,
            a: 0.75,
          }
        : {
            x: x + rnd(-6, 6),
            y: y,
            vx: rnd(10, 40),
            vy: rnd(-16, -4),
            r0: 2,
            r1: 9,
            life: 0.9,
            age: 0,
            a: 0.55,
          },
    );
  }

  let rt = 0;
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      build();
      if (phase === 'walk') placeSoldier(lastProgress);
    }, 120);
  });
  let last = performance.now(),
    frameNo = 0;
  function drawSnow(ctx, arr, dt, k, sprite) {
    const ox = par * k;
    if (!sprite) ctx.beginPath();
    for (const f of arr) {
      f.y += f.v * dt;
      f.w += dt * f.ws;
      f.x += Math.sin(f.w) * 12 * dt * (f.r / 2);
      if (f.y > H + 6) {
        f.y = -6;
        f.x = Math.random() * (W + 40) - 20;
      }
      const X = f.x + ox;
      if (sprite) {
        const s = f.r * 2.6;
        ctx.drawImage(flake, X - s / 2, f.y - s / 2, s, s);
      } else {
        ctx.moveTo(X + f.r, f.y);
        ctx.arc(X, f.y, f.r, 0, 6.283);
      }
    }
    if (!sprite) ctx.fill();
  }

  function weather(ctx, arr, dt, k, sprite) {
    if (season === 'summer') return;
    if (season === 'winter') {
      drawSnow(ctx, arr, dt, k, sprite);
      return;
    }
    const rain = season === 'spring';
    if (rain) {
      ctx.beginPath();
      ctx.strokeStyle = '#e2f6ff99';
      ctx.lineWidth = sprite ? 1.3 : 0.85;
    }
    for (let i = 0; i < arr.length; i++) {
      const f = arr[i];
      if (!rain && i % 5 !== 0) continue;
      f.w += dt * f.ws * 2;
      f.y += f.v * dt * (rain ? 6 : 0.75);
      f.x += dt * (rain ? -26 : Math.cos(f.w) * 16 + 5);
      if (f.x < -18) f.x = W + 15;
      if (f.y > H + 8) {
        f.y = -6;
        f.x = rnd(-14, W + 14);
      }
      let x = f.x + par * k;
      if (rain) {
        ctx.moveTo(x, f.y);
        ctx.lineTo(x - 1.6, f.y + f.r * 5);
      } else {
        ctx.fillStyle = ['#fbc646', '#e37525', '#bf4827'][i % 3];
        ctx.beginPath();
        ctx.ellipse(
          x,
          f.y,
          f.r * 1.6,
          Math.max(0.4, f.r * 0.8 * Math.abs(Math.sin(f.w))),
          f.w,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    if (rain) ctx.stroke();
  }

  let sceneArt, season, lightKey;
  function lighting(date) {
    const hour = dynamic ? date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600 : +fixedHour;
    season = seasonAt(date);
    const key = season + ':' + Math.floor(hour * 120);
    if (key === lightKey) return;
    lightKey = key;
    document.documentElement.dataset.season = season;
    const base = H - parseFloat(getComputedStyle(soldier).bottom);
    sceneArt = airportArt({ width: W, height: H, horizon, base, scale: dpr, season, hour, quality: q });
    const style = document.documentElement.style;
    style.setProperty('--lamps', sceneArt.lamps);
    style.setProperty('--exposure', 1 - sceneArt.night * 0.19);
    style.setProperty('--stretch', 1 + 0.23 * Math.abs(Math.sin(((hour - 12) * Math.PI) / 12)));
    document.body.classList.toggle('eco', eco);
  }
  function paint(strip, x = 0) {
    bctx.drawImage(strip.c, x, strip.y, strip.w, strip.h);
  }
  function backdrop(now, dt) {
    const a = sceneArt;
    bctx.globalAlpha = 1;
    paint(a.sky);
    if (a.night > 0.04)
      for (const s of stars) {
        bctx.globalAlpha = a.night * (0.35 + 0.65 * Math.abs(Math.sin(now / s.sp + s.p)));
        bctx.fillStyle = '#fff9da';
        bctx.fillRect(s.x + par * 1.5, s.y, s.r, s.r);
      }
    if (season === 'winter' && a.night > 0.1) aurora(now, a.night);
    const cloudX = (now * 0.003 + par * 3 + W * 2) % (W * 2);
    bctx.globalAlpha = 1 - a.night * 0.75;
    paint(a.clouds, cloudX - W * 2);
    paint(a.clouds, cloudX);
    bctx.globalAlpha = 1;
    paint(a.hills, -a.margin + par * 3);
    bctx.globalAlpha = 0.5;
    bctx.fillStyle = '#f7faff';
    weather(bctx, snowFar, dt, 3);
    bctx.globalAlpha = 1;
    paint(a.city, -a.margin + par * 6);
    paint(a.woods, -a.margin + par * 11);
    if (season === 'autumn' || season === 'winter') {
      bctx.fillStyle = '#eeeeff';
      for (let i = 0; i < 5; i++) {
        bctx.globalAlpha = 0.065;
        bctx.beginPath();
        bctx.ellipse(
          ((now * 0.009 + i * W * 0.36) % (W * 1.6)) - 0.3 * W,
          horizon - (20 + i * 9) * a.U,
          W * 0.33,
          8 * a.U,
          0,
          0,
          Math.PI * 2,
        );
        bctx.fill();
      }
    }
    bctx.globalAlpha = 1;
    const offset = par * 15;
    paint(a.front, -a.margin + offset);
    bctx.globalAlpha = 0.2 + 0.8 * Math.pow(Math.max(0, Math.cos(now * 0.004)), 5);
    bctx.drawImage(glowRed, W * 0.19 + offset - 8, horizon - 130 * a.U - 8, 16, 16);
    bctx.globalAlpha = 0.75;
    bctx.fillStyle = '#eef4ff';
    weather(bctx, snowMid, dt, 7);
    bctx.globalAlpha = 1;
  }

  function aurora(t, strength) {
    // сияние обновляется через кадр — оно медленное
    if (q === 0 ? frameNo % 2 === 1 : frameNo % 3 !== 1) {
    } else {
      actx.globalCompositeOperation = 'source-over';
      actx.clearRect(0, 0, AW, AH);
      actx.globalCompositeOperation = 'lighter';
      for (const b of bands) {
        for (let x = 0; x < AW; x++) {
          const xf = (x / AW) * 6.283;
          const yb =
            AH * b.base +
            Math.sin(xf * b.f1 + t * b.s1 + b.o) * AH * 0.1 +
            Math.sin(xf * b.f2 - t * b.s2 + b.o) * AH * 0.04;
          const h = AH * (b.h + 0.1 * Math.sin(x * 0.045 + t * 0.00025 + b.o));
          let a =
            b.a *
            (0.5 + 0.5 * Math.sin(x * 0.13 + t * 0.0004 + b.o) * Math.sin(x * 0.031 - t * 0.00021 + b.o));
          a *= 0.75 + 0.25 * Math.sin(t * 0.00035 + b.o);
          if (a < 0.02) continue;
          actx.globalAlpha = a;
          actx.drawImage(b.strip, x, yb - h, 1.6, h * 1.15);
        }
      }
    }
    bctx.globalAlpha = strength;
    bctx.globalCompositeOperation = 'lighter';
    bctx.drawImage(aur, 0, 0, AW, AH, par * 3, 0, W, horizon * 0.62);
    bctx.globalCompositeOperation = 'source-over';
  }
  let perfT0 = 0,
    perfN = 0,
    perfLast = 0,
    lastDraw = 0,
    animationId = 0,
    tickTimer,
    hiddenAt;
  function frame(now) {
    if (document.hidden) return;
    animationId = requestAnimationFrame(frame);
    const cap = eco ? 49 : q === 2 ? 31 : 15;
    if (now - lastDraw < cap) return;
    if (!builtFor && innerWidth > 0 && innerHeight > 0) {
      build();
      if (phase === 'walk') placeSoldier(lastProgress);
    }
    if (!sceneArt) return;
    if (!perfT0 || now - perfLast > 250) {
      perfT0 = now;
      perfN = 0;
    }
    lastDraw = perfLast = now;
    perfN++;
    if (now - perfT0 > 2200) {
      const fps = (perfN * 1000) / (now - perfT0);
      if (fps < 38 && q < 2) {
        q++;
        builtFor = '';
      }
      perfT0 = now;
      perfN = 0;
    }
    draw(now);
  }
  function update() {
    tick();
    if (sceneArt) lighting(new Date());
  }
  function visibility() {
    cancelAnimationFrame(animationId);
    clearInterval(tickTimer);
    document.body.classList.toggle('paused', document.hidden);
    if (document.hidden) {
      hiddenAt = performance.now();
      soldier.getAnimations().forEach((a) => a.pause());
      return;
    }
    if (hiddenAt != null) {
      const delta = performance.now() - hiddenAt;
      if (flight) flight.t0 += delta;
      if (landing) landing.t0 += delta;
      soldier
        .getAnimations()
        .filter((a) => a.playState === 'paused')
        .forEach((a) => a.play());
      hiddenAt = null;
    }
    update();
    tickTimer = setInterval(update, 1000);
    animationId = requestAnimationFrame(frame);
  }
  function draw(now) {
    window.__f = (window.__f || 0) + 1;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frameNo++;
    par += (parT - par) * Math.min(1, dt * 3);
    const t = now;

    backdrop(now, dt);
    // передний слой: крупный снег + инверсионный след
    fctx.clearRect(0, 0, W, H);
    stepFlight(now);
    stepLanding(now);
    if (particles.length) {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) {
          particles.splice(i, 1);
          continue;
        }
        const k = p.age / p.life;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const r = p.r0 + (p.r1 - p.r0) * Math.sqrt(k);
        fctx.globalAlpha = p.a * (1 - k) * (1 - k);
        fctx.drawImage(puffSpr, p.x - r, p.y - r, r * 2, r * 2);
      }
    }
    fctx.globalAlpha = 0.85;
    weather(fctx, snowNear, dt, 16, true);
    fctx.globalAlpha = 1;
  }
  document.addEventListener('visibilitychange', visibility);
  renderStatic();
  visibility();
  requestAnimationFrame(() => {
    soldier.classList.add('ready');
  });
})();
