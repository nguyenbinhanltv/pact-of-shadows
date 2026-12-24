/**
 * Headless WebGL verification. Serves the production build and runs three
 * independent Chromium instances in parallel:
 *
 *   shots  the five required screenshots at 2x
 *   rules  controls, parry and dodge windows, resonance, floor teardown leaks
 *   run    an input-only bot climbs floors 1-5 and writes docs/run-telemetry.md
 *
 * Any uncaught page error or console error fails the run.
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { preview } from 'vite';
import { loadPlaywright, ROOT } from '../lib/tools.mjs';
import { playUntilBreak } from './bot.js';

const SHOTS = path.join(ROOT, 'docs/screenshots');
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const started = Date.now();
const failures = [];
const lines = [];
const problems = [];

const check = (name, ok, detail = '') => {
  lines.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(name);
};

const playwright = loadPlaywright();
if (!playwright) {
  console.error('Playwright is not installed. Run "pnpm install" first.');
  process.exit(1);
}
const { chromium } = playwright.api;
const server = await preview({ root: ROOT, preview: { port: 0, host: '127.0.0.1' }, logLevel: 'warn' });
const base = server.resolvedUrls.local[0];

async function open(label, { width = 1280, height = 720, dpr = 1, query = '' } = {}) {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
  page.on('pageerror', (e) => problems.push(`[${label}] uncaught: ${e.stack ?? e.message}`));
  page.on('console', (m) => {
    // Chromium reports software readback stalls as warnings; only errors count.
    if (m.type() === 'error') problems.push(`[${label}] console: ${m.text()}`);
  });
  page.on('requestfailed', (r) => problems.push(`[${label}] request failed: ${r.url()}`));
  await page.goto(`${base}?adaptive=0&seed=20&shadow=1024&dpr=${dpr}${query}`);
  await page.waitForSelector('.title', { timeout: 60_000 });
  await page.evaluate(() => window.__HOLLOW_PACT__.pause());
  const run = (fn, arg) => page.evaluate(fn, arg);
  return { browser, page, run };
}

// ------------------------------------------------------------- screenshots
async function shots() {
  await mkdir(SHOTS, { recursive: true });
  const { browser, page, run } = await open('shots', { dpr: 2, query: '&samples=4' });
  const snap = async (name) => {
    // Let one-shot UI animations finish; the game itself is stepped by hand and does not move.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations !== Infinity)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
    const file = path.join(SHOTS, name);
    await page.screenshot({ path: file });
    const { size } = await stat(file);
    check(`captured ${name}`, size > 100_000, `${Math.round(size / 1024)} KB`);
  };

  await run(() => {
    const H = window.__HOLLOW_PACT__;
    H.jumpFloor(1, true);
    H.advance(2.5, false);
    H.advance(1 / 60);
  });
  await snap('floor1-idle.png');

  const parry = await run(() => {
    const H = window.__HOLLOW_PACT__;
    H.triggerParry();
    H.advance(0.2, false);
    const broke = H.getState().enemies[0].state;
    H.advance(1.3, false);
    const exposed = H.getState().enemies[0].state;
    H.triggerExtract();
    H.advance(0.62);
    return { broke, exposed, player: H.getState().player.state };
  });
  check('parry breaks Toughness, then the core is exposed', parry.broke === 'STAGGERED' && parry.exposed === 'CORE_EXPOSED', `${parry.broke} > ${parry.exposed}`);
  check('extraction in progress', parry.player === 'extract', parry.player);
  await snap('parry-extract.png');

  const tri = await run(() => {
    const H = window.__HOLLOW_PACT__;
    H.jumpFloor(4, true);
    H.setDeck(['wraith_blade', 'void_lancer', 'ruin_sovereign'], 2);
    H.advance(1.1, false);
    H.summon();
    H.advance(1.02);
    return H.getState();
  });
  check('Tri-Pact Overload summons all three echoes', tri.deck.tier === 'tri' && tri.deck.slots.every((s) => s.cooldown > 0), tri.deck.resonance);
  await snap('resonance-summon.png');

  const draft = await run(() => {
    const H = window.__HOLLOW_PACT__;
    H.setDeck(['wraith_blade', 'cinder_hound', 'tide_warden'], 1, 0);
    H.jumpFloor(3, true);
    H.advance(0.4, false);
    H.forceCoreDrop('void_lancer');
    H.advance(0.4, false);
    H.forceCoreDrop('wraith_blade');
    H.advance(1.8, false);
    H.openDraft();
    H.advance(0.9);
    return H.getState();
  });
  check('draft offers the collected cores', draft.phase === 'draft' && draft.offers.length === 2, draft.offers.map((o) => o.archetype).join(', '));
  await page.waitForFunction(() => [...document.querySelectorAll('.draft img')].every((i) => i.complete));
  await snap('draft-modal.png');

  const boss = await run(() => {
    const H = window.__HOLLOW_PACT__;
    H.setDeck(['wraith_blade', 'void_lancer', 'tide_warden'], 2, 2);
    H.jumpFloor(5, true);
    H.advance(3.4, false);
    H.setBossPhase(3);
    H.advance(1.9, false);
    // Hold on the last beat of the first wind-up after the roar.
    for (let i = 0; i < 400; i++) {
      const b = H.getState().enemies[0];
      if (b.impactIn !== null && b.impactIn < 0.2) break;
      H.advance(1 / 60, false);
    }
    H.advance(1 / 60);
    return H.getState().enemies[0];
  });
  check('boss is in phase 3', boss.phase === 3, `${boss.state} ${boss.attack}`);
  await snap('boss-phase3.png');
  await browser.close();
}

// ------------------------------------------------------------------- rules
async function rules() {
  const { browser, page, run } = await open('rules', { width: 960, height: 540, query: '&samples=0' });

  // Real key and mouse events.
  await run(() => {
    const H = window.__HOLLOW_PACT__;
    H.jumpFloor(1);
    H.godMode(true); // enemies must not stagger the hunter while inputs are tested
    H.advance(0.1);
  });
  const held = async (key, seconds) => {
    const from = await run(() => window.__HOLLOW_PACT__.getState().player);
    await page.keyboard.down(key);
    const to = await run((s) => (window.__HOLLOW_PACT__.advance(s, false), window.__HOLLOW_PACT__.getState().player), seconds);
    await page.keyboard.up(key);
    return { dx: to.x - from.x, dz: to.z - from.z, state: to.state };
  };
  const w = await held('w', 0.4);
  const d = await held('d', 0.4);
  check('W runs away from the camera, D to its right', w.dz < -1 && d.dx > 1, `W dz ${w.dz.toFixed(1)} m, D dx ${d.dx.toFixed(1)} m`);
  await run(() => window.__HOLLOW_PACT__.advance(0.3, false));
  const after = {};
  for (const [key, want] of [['j', 'attack'], [' ', 'dodge'], ['Shift', 'dodge'], ['f', 'guard'], ['k', 'skill'], ['l', 'summon'], ['r', 'summon'], ['e', 'skill']]) {
    await page.keyboard.press(key);
    after[key] = await run(() => (window.__HOLLOW_PACT__.advance(1 / 30, false), window.__HOLLOW_PACT__.getState().player.state));
    check(`${key === ' ' ? 'Space' : key.toUpperCase()} starts ${want}`, after[key] === want, after[key]);
    // Long enough for the skill to recharge before its second key is tried.
    await run(() => window.__HOLLOW_PACT__.advance(3, false));
  }
  await page.mouse.move(480, 270);
  for (const [button, want] of [['left', 'attack'], ['right', 'guard']]) {
    await page.mouse.click(480, 270, { button });
    const got = await run(() => (window.__HOLLOW_PACT__.advance(1 / 30, false), window.__HOLLOW_PACT__.getState().player.state));
    check(`${button} mouse button starts ${want}`, got === want, got);
    await run(() => window.__HOLLOW_PACT__.advance(0.9, false));
  }

  // Timing windows, measured from the button press to the impact.
  const defend = (button, lead) =>
    run(([button, lead]) => {
      const H = window.__HOLLOW_PACT__;
      H.jumpFloor(1, true);
      H.advance(1.2, false);
      const hp = H.getState().player.hp;
      H.stageAttack(lead);
      H.setInput({ press: [button], hold: button === 'guard' ? ['guard'] : [] });
      let slowest = 1;
      let states = [];
      for (let i = 0; i < 30; i++) {
        H.advance(1 / 60, false);
        const s = H.getState();
        slowest = Math.min(slowest, s.enemyScale);
        if (states.at(-1) !== s.player.state) states.push(s.player.state);
      }
      H.setInput(null);
      return { lost: hp - H.getState().player.hp, slowest, states, enemy: H.getState().enemies[0].state };
    }, [button, lead]);
  for (const lead of [0.05, 0.17]) {
    const r = await defend('guard', lead);
    check(`guard ${lead * 1000} ms before impact parries`, r.states.includes('parry') && r.lost === 0, `lost ${r.lost} HP, enemy ${r.enemy}`);
  }
  for (const lead of [0.21, 0.3]) {
    const r = await defend('guard', lead);
    check(`guard ${lead * 1000} ms before impact only blocks`, !r.states.includes('parry') && r.lost > 0 && r.lost < 40, `lost ${Math.round(r.lost)} HP`);
  }
  const mash = await run(() => {
    const H = window.__HOLLOW_PACT__;
    H.jumpFloor(1, true);
    H.advance(1.2, false);
    H.stageAttack(0.2);
    let parried = false;
    for (let i = 0; i < 24; i++) {
      // Attack is hammered on every frame; guard goes in 100 ms before impact.
      H.setInput({ press: i === 6 ? ['attack', 'guard'] : ['attack'] });
      H.advance(1 / 60, false);
      parried ||= H.getState().player.state === 'parry';
    }
    H.setInput(null);
    return parried;
  });
  check('mashing attack does not cancel a parry', mash);
  const perfect = await defend('dodge', 0.1);
  check('Shadow Step 100 ms before impact is a perfect dodge', perfect.lost === 0 && perfect.slowest < 0.25, `enemy time down to ${perfect.slowest.toFixed(2)}x`);
  const plain = await defend('dodge', 0.2);
  check('Shadow Step 200 ms before impact only evades', plain.lost === 0 && plain.slowest === 1, `enemy time ${plain.slowest}x`);

  // Resonance table.
  const tiers = await run(() => {
    const H = window.__HOLLOW_PACT__;
    return [['wraith_blade', 'cinder_hound', 'tide_warden'], ['wraith_blade', 'void_lancer', 'tide_warden'], ['cinder_hound', 'tide_warden', 'ruin_sovereign'], ['wraith_blade', 'void_lancer', 'ruin_sovereign']].map((d) => (H.setDeck(d), H.getState().deck.tier));
  });
  check('resonance tiers', tiers.join() === 'none,dual,dual,tri', tiers.join(', '));

  // Climb the tower three times; GPU object counts must come back to the same value.
  const laps = await run(() => {
    const H = window.__HOLLOW_PACT__;
    const out = [];
    for (let lap = 0; lap < 3; lap++) {
      for (let f = 1; f <= 5; f++) {
        H.jumpFloor(f, true);
        H.advance(1.4);
        H.summon();
        H.advance(0.4);
      }
      H.jumpFloor(1, true);
      H.advance(1.4);
      const { geometries, textures, programs, tracked, scopes } = H.getState().gpu;
      out.push({ geometries, textures, programs, tracked: tracked.total, scopes: scopes.length, disposed: H.perf().disposed });
    }
    return out;
  });
  const [, b, c] = laps;
  check('no GPU growth across 15 floor teardowns', b.geometries === c.geometries && b.textures === c.textures && b.tracked === c.tracked && b.programs === c.programs, `${c.geometries} geometries, ${c.textures} textures, ${c.programs} programs, ${c.tracked} tracked; ${c.disposed} freed`);

  // Perf overlay and pause through the real UI, with the clock running.
  await run(() => window.__HOLLOW_PACT__.resume());
  await page.keyboard.press('Backquote');
  await page.waitForSelector('.perf', { timeout: 15_000 });
  const perf = await run(() => window.__HOLLOW_PACT__.perf());
  check('PerfOverlay shows live numbers', /Draw calls/.test(await page.locator('.perf').innerText()), `${perf.drawCalls} draw calls, ${perf.triangles.toLocaleString('en-US')} triangles, software-rendered ${perf.fps.toFixed(0)} FPS`);
  check('draw calls stay under 150', perf.drawCalls < 150, String(perf.drawCalls));
  await page.keyboard.press('Escape');
  await page.waitForSelector('.pause', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.waitForSelector('.pause', { state: 'detached', timeout: 15_000 });
  check('pause and resume', true);
  await browser.close();
}

// ------------------------------------------------------------------ playthrough
async function playthrough() {
  const { browser, page, run } = await open('run', { width: 960, height: 540, query: '&samples=0' });
  await run(() => window.__HOLLOW_PACT__.resume());
  await page.getByRole('button', { name: 'Enter the tower' }).click();
  await page.waitForFunction(() => window.__HOLLOW_PACT__.getState().phase === 'intro', null, { timeout: 20_000 });
  await run(() => window.__HOLLOW_PACT__.pause());

  // Alternates between the two draft choices so both paths are exercised.
  const plan = [['Devour', 2], ['Keep', 1], ['Devour', 3], ['Keep', 3]];
  let last;
  let retries = 0;
  const path_ = [];
  for (let guard = 0; guard < 24; guard++) {
    last = await run(playUntilBreak, { limit: 60, seed: 11 + guard * 97, sloppiness: 0.12 });
    const { phase, floor } = last.state;
    if (phase === 'victory') break;
    if (phase === 'draft') {
      const [choice, slot] = plan[floor - 1];
      const before = last.state.deck;
      await run(() => window.__HOLLOW_PACT__.advance(1 / 60));
      await page.keyboard.press(String(slot));
      await page.locator(`.choice.${choice.toLowerCase()}`).click();
      const now = await run(() => window.__HOLLOW_PACT__.getState().deck);
      path_.push(`${choice} slot ${slot}`);
      const ok = choice === 'Keep' ? now.slots[slot - 1].stars === before.slots[slot - 1].stars + 1 && now.hunger === before.hunger : now.hunger === before.hunger + 1;
      check(`floor ${floor} draft: ${choice} applies`, ok, `${now.resonance}, Soul Hunger ${now.hunger}`);
      await run(() => window.__HOLLOW_PACT__.advance(1, false));
    } else if (phase === 'defeat') {
      if (++retries > 3) break;
      await run(() => window.__HOLLOW_PACT__.advance(1 / 60));
      await page.getByRole('button', { name: /Retry floor/ }).click();
      await run(() => window.__HOLLOW_PACT__.advance(1, false));
    }
  }
  check('bot climbs from floor 1 to victory', last.state.phase === 'victory', `reached floor ${last.state.floor}, ${last.state.phase}, ${retries} retries`);
  const { states, transitions, bossPhases } = last.seen;
  const wanted = ['IDLE', 'APPROACH', 'TELEGRAPH', 'ACTIVE_HITBOX', 'RECOVERY', 'STAGGERED', 'CORE_EXPOSED'];
  check('every AI state was visited', wanted.every((s) => states[s]), Object.keys(states).join(', '));
  const chain = ['IDLE>APPROACH', 'APPROACH>TELEGRAPH', 'TELEGRAPH>ACTIVE_HITBOX', 'ACTIVE_HITBOX>RECOVERY', 'STAGGERED>CORE_EXPOSED'];
  check('AI follows the specified order', chain.every((k) => transitions[k]) && !transitions['APPROACH>ACTIVE_HITBOX'] && !transitions['IDLE>ACTIVE_HITBOX']);
  check('boss fought in all three phases', bossPhases.join() === '1,2,3', bossPhases.join(', '));

  await run(() => window.__HOLLOW_PACT__.advance(0.5));
  await page.waitForSelector('.result');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export/ }).click()]);
  check('telemetry export downloads', download.suggestedFilename() === 'run-telemetry.md', download.suggestedFilename());
  const md = await run(() =>
    window.__HOLLOW_PACT__.exportTelemetry(['Recorded by `pnpm verify`: a scripted bot plays the production build using only the game\'s own inputs, and deliberately ignores about one attack in eight. Its reactions are frame-perfect, so read these numbers as a pacing and regression baseline, not as human performance.']),
  );
  await writeFile(path.join(ROOT, 'docs/run-telemetry.md'), md);
  await browser.close();
}

const jobs = { shots, rules, run: playthrough };
await Promise.all(
  Object.entries(jobs)
    .filter(([k]) => !only.length || only.includes(k))
    .map(async ([k, fn]) => {
      const t = Date.now();
      try {
        await fn();
      } catch (e) {
        check(`${k} completed`, false, e.message.split('\n').slice(0, 6).join(' | '));
      }
      lines.push(`     ${k} took ${((Date.now() - t) / 1000).toFixed(1)} s`);
    }),
);
check('zero uncaught page errors and console errors', problems.length === 0, problems.length ? `${problems.length}` : '');
console.log(lines.join('\n'));
if (problems.length) console.log(`\n${[...new Set(problems)].join('\n')}`);
console.log(`\n${failures.length ? `${failures.length} checks failed` : 'All checks passed'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
await server.close();
process.exit(failures.length ? 1 : 0);
