/**
 * Plays the game through the debug API using only virtual sticks and buttons.
 * Serialised into the page. Runs until the phase leaves combat or `limit`
 * simulated seconds pass, then reports what it saw.
 */
export function playUntilBreak({ limit, seed, sloppiness }) {
  const H = window.__HOLLOW_PACT__;
  let r = seed >>> 0;
  const rnd = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
  const seen = (window.__seen ??= { states: {}, transitions: {}, last: {}, bossPhases: {} });
  const answered = new Set();
  let t = 0;
  while (t < limit) {
    const s = H.getState();
    if (s.phase === 'draft' || s.phase === 'victory' || s.phase === 'defeat' || s.phase === 'title') break;
    for (const e of s.enemies) {
      seen.states[e.state] = (seen.states[e.state] ?? 0) + 1;
      const prev = seen.last[e.id];
      if (prev && prev !== e.state) seen.transitions[`${prev}>${e.state}`] = (seen.transitions[`${prev}>${e.state}`] ?? 0) + 1;
      seen.last[e.id] = e.state;
      if (e.archetype === 'ruin_sovereign') seen.bossPhases[e.phase] = true;
    }
    const p = s.player;
    const live = s.enemies.filter((e) => e.state !== 'DEAD').sort((a, b) => a.distance - b.distance);
    const press = [];
    let dir = null;
    const target = live.find((e) => e.state === 'CORE_EXPOSED') ?? live[0];
    const threat = live.filter((e) => e.impactIn !== null && e.impactIn < 0.14 && e.distance < 12).sort((a, b) => a.impactIn - b.impactIn)[0];
    const blade = s.hazards.find((h) => h.impactIn < 0.1 && Math.hypot(h.x - p.x, h.z - p.z) < h.radius + 0.4);
    if (threat && !answered.has(`${threat.id}:${threat.attack}:${threat.phase}`)) {
      // Decide once per attack; sometimes be late or not react at all.
      answered.add(`${threat.id}:${threat.attack}:${threat.phase}`);
      if (rnd() > sloppiness) press.push(threat.parryable && threat.distance < 6 ? 'guard' : 'dodge');
      if (press[0] === 'dodge') dir = Math.atan2(threat.x - p.x, threat.z - p.z) + (rnd() > 0.5 ? 1.7 : -1.7);
    } else if (blade) {
      press.push('dodge');
      dir = Math.atan2(p.x - blade.x, p.z - blade.z) || rnd() * 6;
    }
    if (!threat) answered.clear();
    if (target && !press.length) {
      const to = Math.atan2(target.x - p.x, target.z - p.z);
      if (s.canExtract) press.push('skill');
      else if (target.distance > 1.7) dir = to;
      else press.push('attack');
      if (!s.canExtract && target.distance < 5 && p.skillCooldown <= 0 && rnd() < 0.05) press.push('skill');
      if (!s.canExtract && target.distance < 6 && target.state !== 'DEAD' && s.deck.slots.some((x) => x.cooldown <= 0) && rnd() < 0.02) press.push('summon');
    }
    const a = dir === null ? null : dir - s.camera.yaw;
    H.setInput({ press, moveX: a === null ? 0 : -Math.sin(a), moveY: a === null ? 0 : Math.cos(a) });
    H.advance(1 / 60, false);
    t += 1 / 60;
  }
  H.setInput(null);
  return { simulated: t, state: H.getState(), seen: { states: seen.states, transitions: seen.transitions, bossPhases: Object.keys(seen.bossPhases).map(Number) } };
}
