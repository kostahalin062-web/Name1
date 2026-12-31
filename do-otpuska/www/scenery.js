// Side-view airport. World coordinates are CSS pixels; paint the landscape only
// when the light or viewport changes. Separate strips allow sensor parallax.
function airportArt({ width: W, height: H, horizon: Y, base, scale, season, hour, quality }) {
  const winter = season === 'winter',
    spring = season === 'spring',
    autumn = season === 'autumn';
  let seed = 81453;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const r = (a, b) => a + (b - a) * rand(),
    pick = (a) => a[Math.floor(rand() * a.length)];
  const clamp = (x) => Math.max(0, Math.min(1, x)),
    smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
  const light = smooth((hour - 4.9) / 2.8) * smooth((21.1 - hour) / 3);
  const gold = Math.max(0, 1 - Math.min(Math.abs(hour - 6.7), Math.abs(hour - 19.2)) / 2.15);
  const night = 1 - light,
    lamps = smooth((night - 0.12) * 2);
  const mix = (a, b, t) =>
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const dawn = hour < 12;
  const tone = (d, n = '#172b46', even = '#e98b65') =>
    mix(n, mix(d, even, gold * (dawn ? 0.28 : 0.65)), light);
  const skyColors = [
    tone(spring ? '#36748a' : '#1869a1', '#091537', dawn ? '#99b6ca' : '#704f90'),
    tone(spring ? '#a1c9cc' : '#68c4e7', '#183d69', dawn ? '#adcfc8' : '#fa9872'),
    tone(winter ? '#fff3dc' : '#ffe6b7', '#687394', '#ffcd88'),
  ];
  let ctx;
  const margin = 28,
    B = W + margin * 2,
    depth = Math.min(Y * 0.56, 340),
    U = Math.min(1.7, W / 380, Y / 505);
  function layer(y, h, w = B) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * scale);
    c.height = Math.ceil(h * scale);
    ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    ctx.translate(0, -y);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    return { c, y, h, w };
  }
  function grad(y, end, ...cols) {
    const g = ctx.createLinearGradient(0, y, 0, end);
    cols.forEach((v, i) => g.addColorStop(i / (cols.length - 1), v));
    return g;
  }
  function box(x, y, w, h, c) {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  }
  function oval(x, y, w, h, c, angle = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    ctx.fillStyle = c;
    ctx.fill();
  }
  function path(a, c, line = 0) {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    for (let i = 2; i < a.length; i += 2) ctx.lineTo(a[i], a[i + 1]);
    if (line) {
      ctx.strokeStyle = c;
      ctx.lineWidth = line;
      ctx.stroke();
    } else {
      ctx.closePath();
      ctx.fillStyle = c;
      ctx.fill();
    }
  }
  function glow(x, y, radius, c, k = 1) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, c);
    g.addColorStop(1, c + '00');
    ctx.globalAlpha = k;
    box(x - radius, y - radius, 2 * radius, 2 * radius, g);
    ctx.globalAlpha = 1;
  }
  const sky = layer(0, Y + 3, W);
  box(0, 0, W, Y + 3, grad(0, Y, ...skyColors));
  const track = clamp((hour - 5) / 16);
  const sunX = W * (0.12 + 0.76 * track),
    sunY = Y * (0.84 - 0.117 * Math.sin(Math.PI * track));
  const moonX = W * 0.82,
    moonY = Y * 0.69;
  glow(sunX, sunY, 105 * U, '#fff2b0', 0.58 * light);
  ctx.globalAlpha = light;
  oval(sunX, sunY, 21 * U, 21 * U, '#fff9ce');
  glow(moonX, moonY, 88 * U, '#9ccfff', 0.43 * night);
  ctx.globalAlpha = night;
  oval(moonX, moonY, 20 * U, 20 * U, '#eff9ff');
  for (let i = 0; i < 8; i++)
    oval(moonX + r(-10, 10) * U, moonY + r(-11, 11) * U, r(1, 4) * U, 2 * U, '#b3cde644');
  ctx.globalAlpha = 1;
  const clouds = layer(0, Y, W * 2);
  for (let i = 0; i < 13; i++) {
    const x = r(131 * U, W * 2 - 131 * U),
      y = Y * r(0.42, 0.77),
      size = r(0.4, 1.3) * U;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    const edge = tone('#fffbdf', '#59789b', '#ffe4a8'),
      shade = tone(spring ? '#7996aa' : '#bedfea', '#293c63', '#d59396');
    ctx.globalAlpha = r(0.27, 0.65);
    for (let j = 0; j < 20; j++) {
      const dx = r(-79, 79),
        h = (1 - Math.abs(dx) / 98) * r(6, 23);
      oval(dx, -h * 0.58, r(10, 27), h, grad(-h * 1.6, h * 0.5, edge, shade));
    }
    oval(0, 3, 99, 4, shade);
    box(-122, 10, 120, 1.6, edge);
    ctx.restore();
  }
  if (!winter) {
    ctx.globalAlpha = light * 0.8;
    for (let i = 0; i < 6; i++) {
      const x = W * 0.17 + i * 13 * U,
        y = Y * 0.645 + Math.sin(i * 1.1) * 7 * U;
      ctx.strokeStyle = '#234561';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - 5, y - 2);
      ctx.quadraticCurveTo(x - 2, y - 2, x, y + 1);
      ctx.quadraticCurveTo(x + 2, y - 2, x + 5, y - 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  const hills = layer(Y - depth, depth + 1);
  // Jagged Altai silhouettes with a sun-facing ridge, snow caps and scree.
  for (let i = 0; i < 3; i++) {
    let pts = [];
    const c = tone(['#91b5c5', '#6a9eb0', '#467e94'][i], ['#44547e', '#33486a', '#263956'][i], '#9c7d91');
    for (let x = -30; x < B + 48; x += r(8, 24) * U) {
      const h =
        U *
        (111 -
          24 * i +
          20 * Math.cos((x / U) * 0.024 + i * 4) +
          13 * Math.cos((x / U) * 0.055 + 1) +
          r(-8, 8));
      if (pts.length) {
        const px = pts[pts.length - 2],
          py = pts[pts.length - 1];
        for (let j = 1; j < 5; j++)
          pts.push(px + ((x - px) * j) / 5, py + ((Y - h - py) * j) / 5 + r(-1.6, 1.6) * U);
      }
      pts.push(x, Y - h);
    }
    path([...pts, B + 80, Y, -38, Y], grad(Y - 145 * U, Y, c, skyColors[2]));
    for (let j = 2; j < pts.length - 3; j += 2) {
      const x = pts[j],
        y = pts[j + 1];
      if (y > pts[j - 1] || y > pts[j + 3] || j < 10 || j > pts.length - 12) continue;
      const a = pts[j - 10],
        b = pts[j + 10];
      path([a, pts[j - 9], x, y, b, pts[j + 11], x + 12 * U, y + 42 * U, x - 2 * U, y + 18 * U], c + 'b0');
      if (!i || (winter && i === 1)) {
        const z = Math.min(19 * U, (Y - y) * 0.16);
        path(
          [
            a,
            pts[j - 9],
            x,
            y,
            b,
            pts[j + 11],
            x + 5 * U,
            y + z * 0.44,
            x + 8 * U,
            y + z,
            x - 2 * U,
            y + z * 0.45,
            x - 6 * U,
            y + z * 0.75,
          ],
          tone('#f4faff', '#7688ac', '#ffcfad'),
        );
      }
    }
  }
  const city = layer(Y - depth, depth + 2);
  for (let i = 0; i < 2; i++)
    for (let x = 0; x < B; ) {
      const w = r(9, 24) * U,
        h = r(31, 78) * U * (i ? 0.7 : 1),
        y = Y - h;
      const wall = tone(
        pick(['#8aafbf', '#98b6bf', '#bdd0cd', '#8ca4b0']),
        i ? '#213753' : '#304967',
        '#aa7782',
      );
      box(x, y, w, h, wall);
      box(x, y, w * 0.2, h, '#233e5d38');
      box(x, y, w, 1, tone('#f2ded0', '#516083'));
      box(x + 3, y - 4, w * 0.36, 4, wall);
      if (rand() < 0.2) box(x + 6, y - 12, 1, 13, wall);
      for (let u = x + 2; u < x + w - 2; u += 4 * U)
        for (let v = y + 4; v < Y; v += 5 * U)
          box(u, v, 2 * U, 2.4 * U, rand() < 0.36 ? mix('#6594ac', '#ffda86', lamps) : '#16395359');
      x += w + r(-1, 4);
    }
  box(0, Y - 80 * U, B, 80 * U, grad(Y - 80 * U, Y, skyColors[2] + '00', skyColors[2] + 'a8'));

  const woods = layer(Y - depth, depth + 3);
  function pine(x, y, h, c) {
    box(x - 1, y - h, 2, h, tone('#714a37', '#19273c'));
    for (let k = 0; k < 6; k++) {
      const v = y - h + h * k * 0.127,
        w = h * (0.075 + 0.024 * k);
      path(
        [
          x,
          v,
          x + w * 0.4,
          v + h * 0.118,
          x + w,
          v + h * 0.22,
          x + w * 0.32,
          v + h * 0.194,
          x + w * 0.49,
          v + h * 0.23,
          x - w,
          v + h * 0.215,
          x - w * 0.4,
          v + h * 0.13,
        ],
        c,
      );
      path(
        [x, v, x - w, v + h * 0.215, x - w * 0.27, v + h * 0.15, x, v + h * 0.182],
        winter ? tone('#e3f6ff', '#7893b2') : '#ffe69b4a',
      );
    }
  }
  for (let i = 0; i < 2; i++)
    for (let x = 0; x < B; x += r(3, 8) * U) {
      pine(x, Y + 3, (r(21, 46) - i * 6) * U, tone(i ? '#275b50' : '#447976', i ? '#10213b' : '#1b3853'));
    }
  function tree(x, y, h) {
    const colors = autumn
      ? ['#a34328', '#d86821', '#f39823', '#ffd453']
      : spring
        ? ['#53865c', '#7aaa57', '#a5d366', '#daea8c']
        : ['#17574e', '#268465', '#5cab52', '#b1d85d'];
    const bark = tone('#60423b', '#1b2234');
    path([x - 2, y, x + 1, y - h, x + 2, y], bark);
    for (let i = 0; i < 10; i++) {
      const a = r(-0.29, 0.29) * h,
        v = y - h * r(0.52, 0.9);
      path([x, y - h * 0.28, x + a * 0.64, v + h * 0.13, x + a, v], bark, 1.1);
      if (winter) continue;
      for (let j = 0; j < 18; j++) {
        const w = r(0.032, 0.114) * h;
        oval(
          x + a + r(-1, 1) * w,
          v + r(-1, 1) * w - j * 0.007 * h,
          w,
          w * 0.83,
          tone(colors[Math.floor(j / 5)], ['#14223c', '#203556', '#314460', '#465b74'][Math.floor(j / 5)]),
        );
      }
    }
  }
  for (let i = 0; i < 21; i++) {
    const x = r(0, B),
      h = r(30, 61) * U;
    if (winter || i % 4 === 0) pine(x, Y, h, tone('#1f594d', '#102a40'));
    else tree(x, Y, h);
  }
  if (autumn || winter || spring)
    box(
      0,
      Y - 95 * U,
      B,
      98 * U,
      grad(Y - 95 * U, Y, skyColors[2] + '00', skyColors[2] + (spring ? '47' : 'a2')),
    );
  const front = layer(Y - depth, H - Y + depth + 1);
  const steel = tone('#425e6d', '#162136'),
    cream = tone('#f6e8cd', '#77869d'),
    glass = tone('#32849e', '#173958');
  ctx.save();
  ctx.translate(margin + W * 0.19, Y);
  ctx.scale(U, U);
  // Control tower and observation deck.
  box(-9, -85, 18, 85, steel);
  box(-7, -84, 10, 84, cream);
  for (let i = 0; i < 5; i++) box(-6, -45 - i * 8, 6, 4, glass);
  box(-16, -87, 32, 8, cream);
  path([-16, -86, -22, -103, 22, -103, 16, -86], steel);
  for (let i = -2; i <= 2; i++) {
    const x = i * 7;
    path(
      [x - 3, -89, x * 1.16 - 3, -101, x * 1.16 + 3, -101, x + 3, -89],
      grad(-101, -89, glass, mix('#a2e3e5', '#ffd58a', lamps)),
    );
  }
  path([-24, -103, -17, -108, 16, -108, 24, -103], cream);
  box(-24, -104, 48, 2, steel);
  box(-1, -130, 2, 23, steel);
  box(-10, -119, 1, 12, steel);
  box(6, -114, 7, 6, cream);
  oval(9, -114, 3.5, 3.5, cream);
  for (let i = -4; i <= 4; i++) box(i * 5, -88, 1, 8, steel);
  box(-21, -88, 42, 1, steel);
  box(-21, -80, 42, 2, steel);
  // Swept terminal roof, sun shades, doors and apron lights.
  box(-62, -37, 196, 37, cream);
  box(-62, -34, 196, 27, glass);
  for (let i = -60; i < 131; i += 8) {
    box(i, -33, 6.6, 21, grad(-33, -12, steel, mix('#93c7cf', '#ffcb79', lamps)));
    box(i, -24, 7, 1, steel);
    box(i + 1, -30, 1, 14, '#ffffff27');
    if (i % 3 === 0) box(i, -11, 6, 11, steel);
  }
  path([-69, -46, 80, -42, 145, -49, 135, -36, -61, -36], steel);
  path([-69, -46, 80, -44, 145, -49, 138, -44, 80, -40, -65, -43], cream);
  for (let i = -59; i < 135; i += 32) path([i, 0, i + 6, -37, i + 9, -37, i + 4, 0], cream);
  box(-40, -63, 78, 19, steel);
  ctx.font = 'bold 11px sans-serif';
  ctx.fillStyle = mix('#fff9ec', '#ffd99a', lamps);
  ctx.fillText('АЭРОПОРТ', -33, -50);
  if (winter) {
    box(-40, -64, 78, 2, '#d7eaff');
    box(-17, -109, 34, 2, '#eafaff');
  }
  ctx.restore();
  for (let x = margin + W * 0.55; x < B; x += 96 * U) {
    box(x, Y - 61 * U, 1.8, steel);
    box(x - 9, Y - 62 * U, 19, 3, steel);
    for (let i = -1; i <= 1; i++) {
      box(x + i * 6 - 2, Y - 60 * U, 5, 2, mix(cream, '#fffada', lamps));
      glow(x + i * 6, Y - 60 * U, 12, '#ffc45c', lamps * 0.8);
    }
    ctx.globalAlpha = lamps * 0.22;
    path([x - 9, Y - 59 * U, x + 10, Y - 59 * U, x + 28, Y, x - 28, Y], '#ffe8b1');
    ctx.globalAlpha = 1;
  }
  for (const x of [margin + W * 0.86, margin + W * 0.94, margin + W * 1.02]) {
    if (winter) pine(x, Y, 78 * U, tone('#24605d', '#183047'));
    else tree(x, Y, r(47, 77) * U);
  }
  const grass = tone(
    winter ? '#d8edf8' : autumn ? '#be8136' : spring ? '#95b959' : '#68a340',
    winter ? '#7285a7' : '#243552',
  );
  box(0, Y - 1, B, H - Y + 1, grad(Y, H, grass, steel));
  // Snow banks, striations in the grass and a perimeter fence.
  const stripHeight = (base - Y) * 0.4;
  for (let i = 0; i < 46; i++) {
    let x = r(-20, B),
      y = Y + r(1, stripHeight - 2);
    oval(
      x,
      y,
      r(6, 36),
      winter ? r(0.5, 4) : r(0.3, 1.4),
      mix(grass, rand() > 0.5 ? cream : steel, r(0.09, 0.47)),
    );
  }
  for (let x = 0; x < B; x += 18 * U) box(x, Y - 5, 1, 10, steel);
  for (const yy of [-4, 0]) box(0, Y + yy, B, 0.7, steel);
  if (winter || spring)
    for (let i = 0; i < (winter ? 45 : 9); i++) {
      const x = r(0, B),
        y = Y + r(4, 12);
      oval(x, y, r(7, 29), r(2, 7), grad(y - 6, y + 4, tone('#f2faff', '#96add2'), grass));
    }
  ctx.globalAlpha = 0.17 * light;
  const top = Y + stripHeight;
  const cast = (0.5 - track) * 80;
  path(
    [
      margin + W * 0.19 - 12,
      Y,
      margin + W * 0.19 + 10,
      Y,
      margin + W * 0.19 + cast + 19,
      top,
      margin + W * 0.19 + cast - 16,
      top,
    ],
    '#122745',
  );
  ctx.globalAlpha = 1;
  const mast = margin + W * 0.7;
  box(mast, Y - 38 * U, 1.7, 40 * U, cream);
  for (let i = 0; i < 4; i++) box(mast, Y - (i * 10 + 4) * U, 1.7, 5 * U, '#ee6d46');
  for (let i = 0; i < 5; i++) {
    const x = mast - i * 5 * U,
      y = Y - (37 - i * 0.9) * U;
    path(
      [x, y, x - 5 * U, y + U, x - 5 * U, y + (8 - i * 0.8) * U, x, y + (8 - i * 0.8) * U],
      i % 2 === 0 ? '#ed613b' : cream,
    );
  }
  const bottom = base + Math.min(31, (H - base) * 0.55);
  box(0, top, B, bottom - top, grad(top, bottom, tone('#77858b', '#354961'), tone('#4c5c6e', '#142336')));
  for (let i = 0; i < [1500, 1000, 600][quality]; i++)
    box(r(0, B), r(top, bottom), r(0.4, 4), r(0.3, 0.9), pick(['#fff9df33', '#0e193a36']));
  // Project the paving joints from one vanishing point. Unit spacing at
  // wheel contact grows toward the viewer, as do the edge lights.
  const eye = Y - 18 * U;
  const depthAt = (y) => (y - eye) / (base - eye);
  const project = (x, y) => B / 2 + (x - B / 2) * depthAt(y);
  for (let x = -B; x < B * 2; x += 74) {
    path([project(x, top), top, project(x, bottom), bottom], steel, 0.85);
  }
  for (let y = top + 6; y < bottom; y += 16 * depthAt(y) ** 2) {
    box(0, y, B, 0.65, '#172a414d');
  }
  for (const y of [top + 3, bottom - 4]) {
    box(0, y, B, 1.5, cream);
    const k = depthAt(y);
    for (let x = 9; x < B; x += 32 * k) {
      box(x - k, y - 3 * k, 2 * k, 4 * k, steel);
      glow(x, y - 3 * k, 10 * k, y < base ? '#ffcd6a' : '#63ceff', lamps);
      oval(x, y - 3 * k, 1.8 * k, 1.4 * k, mix(cream, '#fffef1', lamps));
    }
  }
  for (let x = -67; x < B + 67; x += 67) {
    const y = base + 8;
    path(
      [project(x, y), y, project(x + 40, y), y, project(x + 40, y + 3), y + 3, project(x, y + 3), y + 3],
      '#ffffe8ad',
    );
  }
  if (spring)
    for (let i = 0; i < 16; i++) {
      const x = r(0, B),
        y = r(top + 5, bottom);
      oval(x, y, r(6, 31), r(0.8, 2.4), skyColors[1] + '91');
      box(x - 6, y, 14, 0.7, '#fffbd9aa');
    }
  for (let x = 0; x < B; x += r(1, 3)) {
    const h = r(3, 14),
      y = bottom + r(7, 22);
    if (!winter)
      path(
        [x - 1, y, x + r(-4, 6), y - h, x + 2, y],
        mix(grass, rand() > 0.5 ? steel : cream, rand() * 0.65),
      );
    if (!winter && rand() < 0.13)
      oval(x, y - h, 1.6, 1.2, tone(pick(['#fdd668', '#fff4ec', '#f99858']), '#6b7595'));
  }
  if (winter || spring) {
    for (let i = 0; i < (winter ? 58 : 14); i++) {
      const x = r(0, B),
        y = i % 2 ? bottom + 12 : top - 4;
      oval(
        x,
        y,
        r(9, 43),
        i % 2 ? r(6, 14) : r(2, 7),
        grad(y - 8, y + 7, tone('#fffefa', '#a0b6d6'), tone('#9ec8e0', '#384c72')),
      );
    }
  }
  // Taxiway marker.
  box(margin + 14, bottom + 1, 40, 15, '#142234');
  box(margin + 15, bottom + 2, 38, 13, '#ffcb51');
  ctx.fillStyle = '#192438';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText('A  24 →', margin + 18, bottom + 12);
  return { sky, clouds, hills, city, woods, front, night, lamps, U, margin, angle: (hour - 12) * 4 };
}
