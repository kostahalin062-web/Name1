const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const p = await browser.newPage({ viewport: { width: 360, height: 780 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (req) => {
      if (!req.url().startsWith('file:')) errors.push(req.url());
    });
    const demo = '2028-07-01T10:00:00';
    await p.clock.install({ time: new Date(demo) });
    await p.clock.pauseAt(new Date('2028-07-01T10:00:02'));
    await p.goto(pathToFileURL(path.resolve('www/index.html')).href);
    const advance = (ms) => p.clock.runFor(ms);
    const read = () =>
      p.evaluate(() => [localStorage.cd_target, localStorage.cd_start, localStorage.cd_title]);
    const verify = (condition, msg) => {
      assert.ok(condition, msg);
      console.log('OK', msg);
    };
    await advance(200);
    verify(
      await p.evaluate(() => document.documentElement.dataset.season === 'summer' && window.__f > 0),
      'local date and renderer',
    );
    await p.evaluate(() => {
      gear.click();
      document.querySelector('#name').value = 'До отпуска';
      document.querySelector('#from').value = '2028-06-01T10:00';
      document.getElementById('when').value = '2028-08-01T10:00';
      save.click();
    });
    await advance(1200);
    const old = await read();
    verify(await p.evaluate(() => {
      const aircraft = plane.getBoundingClientRect();
      const walker = soldier.getBoundingClientRect();
      return aircraft.width <= innerWidth * .62 && walker.height >= 47 && walker.right < aircraft.left;
    }), 'uniform stays visible in front of the smaller aircraft');
    verify(await p.evaluate(() => {
      const door = doorPanel.getBoundingClientRect();
      const railsBox = rails.getBoundingClientRect();
      return !!(doorPanel.compareDocumentPosition(stairs) & Node.DOCUMENT_POSITION_FOLLOWING)
        && railsBox.right < door.left && stairs.getBoundingClientRect().right >= door.right;
    }), 'near-side stairs reach the door without blocking it');
    await p.evaluate(() => {
      const ctx = document.getElementById('sky').getContext('2d');
      const draw = ctx.drawImage.bind(ctx);
      window.displacements = [];
      ctx.drawImage = (image, x, y, w, h) => {
        if (w === innerWidth + 56 && y > 0) window.displacements.push(x);
        draw(image, x, y, w, h);
      };
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', { gamma: 23 }));
    });
    await advance(480);
    verify(
      await p.evaluate(() => {
        const [mountain, city, forest, apron] = window.displacements.slice(-4);
        return mountain < city && city < forest && forest < apron && apron > -22;
      }),
      'tilt moves four layers at different speeds',
    );

    verify(
      await p.evaluate(() => d.textContent === '30' && pct.textContent.includes('49%')),
      'countdown and progress',
    );
    await p.reload();
    await advance(160);
    assert.deepEqual(await read(), old);
    verify(
      await p.evaluate(() => document.querySelector('#title').textContent === localStorage.cd_title),
      'legacy settings',
    );
    await p.evaluate(() => soldier.click());
    verify(await p.evaluate(() => soldier.classList.contains('salute')), 'salute');
    await advance(1900);
    verify(await p.evaluate(() => !soldier.classList.contains('salute')), 'salute ends');
    for (const [season, hour] of [
      ['spring', '6.8'],
      ['winter', '23'],
      ['summer', '13'],
      ['autumn', '19'],
    ]) {
      await p.evaluate(
        ([s, h]) => {
          gear.click();
          document.querySelector('#season').value = s;
          dynamic.checked = false;
          period.value = h;
          eco.checked = true;
          save.click();
        },
        [season, hour],
      );
      await advance(250);
      verify(
        await p.evaluate(
          (s) => document.documentElement.dataset.season === s && document.body.classList.contains('eco'),
          season,
        ),
        season,
      );
      verify(await p.evaluate((season) => {
        const visible = selector => getComputedStyle(soldier.querySelector(selector)).display !== 'none';
        const cuff = getComputedStyle(soldier.querySelector('.sarm .forearm')).stroke;
        return visible('.winter') === (season === 'winter') &&
          visible('.mild') === (season !== 'winter') &&
          visible('.long-cuff') === (season !== 'summer') &&
          (cuff === 'rgb(239, 171, 117)') === (season === 'summer');
      },season), 'uniform and salute sleeve: ' + season);
    }
    await p.setViewportSize({ width: 320, height: 568 });
    await advance(400);
    verify(
      await p.evaluate(
        () =>
          document.getElementById('plane').getBoundingClientRect().right <= innerWidth &&
          document.querySelector('.row').getBoundingClientRect().width <= innerWidth,
      ),
      'narrow Android screen',
    );
    await p.setViewportSize({ width: 360, height: 780 });
    await advance(400);
    await p.evaluate(() => {
      gear.click();
      secret.click();
    });
    await advance(850);
    await p.evaluate(() => back.click());
    await advance(200);
    verify(
      await p.evaluate(() => !document.body.classList.contains('home') && !soldier.style.visibility),
      'early return',
    );
    await p.evaluate(() => {
      gear.click();
      secret.click();
    });
    await advance(13100);
    verify(
      await p.evaluate(
        () => soldier.classList.contains('waving') && !document.querySelector('#friend') && !citysign.hidden,
      ),
      'Barnaul landing with only the passenger',
    );
    verify(
      await p.evaluate(() => {
        const aircraft = plane.getBoundingClientRect();
        const door = doorPanel.getBoundingClientRect();
        // Use the animation's final pose even with a virtual test clock.
        soldier.getAnimations().forEach((a) => a.finish());
        const actor = soldier.getBoundingClientRect();
        return (
          Math.abs((aircraft.left + aircraft.right) / 2 - innerWidth / 2) < 2 &&
          Math.abs(actor.bottom - door.bottom) < 2 &&
          actor.height <= door.height &&
          Math.abs(actor.left + actor.width / 2 - door.left - door.width / 2) < 2
        );
      }),
      'centered landing and passenger feet on sill',
    );
    if (process.env.TRIP_SCREEN) await p.screenshot({ path: process.env.TRIP_SCREEN });
    await p.evaluate(() => back.click());
    await advance(300);
    assert.deepEqual(await read(), old);
    verify(
      await p.evaluate(
        () => !counter.hidden && !document.body.classList.contains('home') && pct.textContent.includes('49%'),
      ),
      'return keeps saved dates and progress',
    );
    await p.evaluate(() => {
      gear.click();
      document.getElementById('when').value = '2028-07-01T10:00';
      save.click();
    });
    await advance(1800);
    verify(await p.evaluate(() => !done.hidden && soldier.getAnimations().length > 0), 'boarding');
    await p.evaluate(() => soldier.getAnimations().forEach((a) => a.finish()));
    await advance(6150);
    verify(
      await p.evaluate(
        () => plane.classList.contains('closed') && plane.style.transform.includes('translate'),
      ),
      'takeoff',
    );
    await advance(13000);
    verify(await p.evaluate(() => +plane.style.opacity < 0.01), 'flight finished');
    assert.deepEqual(errors, []);
    console.log('PASS offline');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
