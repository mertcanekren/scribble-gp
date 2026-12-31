import { newCar, putBack, stepCar } from './car.js';
import { Sound } from './sound.js';
import { buildTrack, clamp, controlPoints, decode, encode, loopLength, placeOn } from './track.js';
import { World } from './world.js';

const TICK = 1 / 120;
const SAMPLE_EVERY = 6;
const TOUCH = matchMedia('(pointer: coarse)').matches;
const $ = (id) => document.getElementById(id);
const canvas = $('view');
const sound = new Sound();
const held = new Set();
const touches = new Map();

let world;
/** Modes: draw, fly (track folds up), count, race, done (panel over the orbiting track). */
let mode = 'draw';
let modeTime = 0;
let stroke = null;
let control = null;
let track = null;
let car = null;
let best = null;
let rival = null;
let lap = { ticks: 0, samples: [] };
let spare = 0;
let lastCount = '';
let saving = null;

/**
 * Formats milliseconds as a lap time.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {number} ms Milliseconds.
 * @returns {string} For example 0:18.42.
 */
function clock(ms) {
  const c = Math.floor(ms / 10);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
}

/**
 * Returns the ghost to race against: the challenge from the link, or the own best lap once it is quicker.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @returns {{ms: number, samples: Array}|null} Ghost.
 */
function opponent() {
  return best && (!rival || best.ms < rival.ms) ? best : rival;
}

/**
 * Changes the mode and the visible controls.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} next Mode name.
 */
function setMode(next) {
  mode = next;
  modeTime = 0;
  document.body.classList.toggle('is-racing', next !== 'draw');
  $('intro').hidden = next !== 'draw';
  $('hud').hidden = next !== 'count' && next !== 'race';
  $('panel').hidden = next !== 'done';
  $('keys').hidden = next !== 'count' && next !== 'race';
  if (next !== 'count') { $('count').textContent = ''; lastCount = ''; }
  if (next === 'done') $('race').focus({ preventScroll: true });
}

/**
 * Goes back to an empty page.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} text Instruction or problem to show.
 */
function startDrawing(text = 'Draw a loop in one stroke.') {
  world.clearTrack();
  world.clearStroke();
  stroke = control = track = best = rival = null;
  $('intro-text').textContent = text;
  saving = null;
  history.replaceState(null, '', home());
  setMode('draw');
}

/**
 * Builds a track and places the car on it.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} points Control points.
 * @returns {boolean} False when the drawing cannot become a track.
 */
function openTrack(points) {
  const built = buildTrack(points);
  if (built.length < 190 || built.bridges > 24) return false;
  control = points;
  track = built;
  car = newCar(track);
  world.setTrack(track);
  world.clearStroke();
  world.placeCar(world.player, car);
  return true;
}

/**
 * Puts everything on the start line and begins the countdown.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 */
function startRace() {
  car = newCar(track);
  lap = { ticks: 0, samples: [] };
  spare = 0;
  world.setRise(1);
  world.showCars(true, Boolean(opponent()));
  $('keys').textContent = TOUCH ? 'Hold left or right to steer. Both to brake.' : '← → steer   ↓ brake and drift   R restart';
  $('clock').textContent = clock(0);
  $('gap').textContent = '';
  setMode('count');
}

/**
 * Finishes the stroke and turns it into a track.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 */
function finishStroke() {
  const pts = stroke;
  stroke = null;
  if (pts.length < 8 || loopLength(pts) < 200) return startDrawing('That line is a bit short. Draw a bigger loop.');
  // Encoding first guarantees that friends get exactly the same track from the link.
  if (!openTrack(decode(encode(controlPoints(pts), null)).control)) return startDrawing('That one is impossible to drive. Try a simpler loop.');
  world.showCars(true, false);
  setMode('fly');
}

/**
 * Shows the result of a lap.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 */
function finishLap() {
  const ms = Math.round(lap.ticks * TICK * 1000);
  const before = opponent();
  const record = !best || ms < best.ms;
  lap.samples.push([1, car.lat]);
  if (record) { best = { ms, samples: lap.samples }; world.celebrate(car); }
  const diff = before ? Math.abs(ms - before.ms) / 1000 : 0;
  const won = before && ms < before.ms;
  $('panel-title').textContent = !before ? 'Your track, your record' : won ? (before === rival ? 'Challenge beaten' : 'New best lap') : (before === rival ? 'The ghost wins this one' : 'Your best lap still stands');
  $('panel-time').textContent = clock(ms);
  $('panel-note').textContent = before ? `${diff.toFixed(2)} s ${won ? 'faster than' : 'behind'} the ghost.` : 'Race again and your best lap drives along as a ghost.';
  $('race').textContent = 'Race again';
  $('share').hidden = $('post').hidden = false;
  shorten(opponent().text ?? encode(control, opponent()));
  sound.beep(won || !before ? 880 : 330, 0.4);
  setMode('done');
}

/**
 * Returns the address of the game without a track.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @returns {string} Path that ends with a slash.
 */
function home() {
  return new URL('.', location.href).pathname;
}

/**
 * Puts the track in the address bar and swaps it for a short link once the server has saved it.
 * Without the server the long link stays, and that one works everywhere.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} text Text made by encode.
 */
function shorten(text) {
  if (saving?.text === text) return;
  history.replaceState(null, '', home() + '#' + text);
  const job = saving = { text };
  job.done = fetch(home() + 'save.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ track: text }), signal: AbortSignal.timeout?.(4000) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`save.php answered ${r.status}`))))
    .then(({ code }) => { if (saving === job && /^[A-Za-z0-9]{6}$/.test(code)) history.replaceState(null, '', home() + code); })
    .catch((error) => { console.warn('Short link not available:', error.message); if (saving === job) saving = null; });
}

/**
 * Reads keyboard and touch steering.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @returns {{steer: number, brake: boolean}} Input for the car.
 */
function input() {
  const sides = [...touches.values()];
  const left = held.has('ArrowLeft') || held.has('KeyA') || sides.includes(-1);
  const right = held.has('ArrowRight') || held.has('KeyD') || sides.includes(1);
  const both = sides.includes(-1) && sides.includes(1);
  return { steer: Number(right) - Number(left), brake: both || ['ArrowDown', 'KeyS', 'Space'].some((k) => held.has(k)) };
}

/**
 * Finds the ghost at a moment of its lap.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {{ms: number, samples: Array}} ghost Ghost.
 * @param {number} ms Time since the start.
 * @returns {object} World position.
 */
function ghostAt(ghost, ms) {
  const f = clamp(ms / ghost.ms, 0, 1) * (ghost.samples.length - 1), i = Math.floor(f), j = Math.min(i + 1, ghost.samples.length - 1), u = f - i;
  const a = ghost.samples[i], b = ghost.samples[j];
  const s = (a[0] + (b[0] - a[0]) * u) * track.length;
  return { ...placeOn(track, s, a[1] + (b[1] - a[1]) * u), s };
}

/**
 * Shows how far ahead or behind the player is, in seconds.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {{ms: number, samples: Array}} ghost Ghost.
 * @param {number} ms Time since the start.
 */
function showGap(ghost, ms) {
  const at = car.s / track.length, i = ghost.samples.findIndex((s) => s[0] >= at);
  if (i < 1 || ms < 1500) return;
  const a = ghost.samples[i - 1], b = ghost.samples[i], u = (at - a[0]) / (b[0] - a[0] || 1);
  const gap = (ms - ((i - 1 + u) / (ghost.samples.length - 1)) * ghost.ms) / 1000;
  $('gap').textContent = (gap < 0 ? '−' : '+') + Math.abs(gap).toFixed(2);
  $('gap').className = 'hud__gap ' + (gap < 0 ? 'is-ahead' : 'is-behind');
}

/**
 * Advances the game by one frame.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {number} dt Seconds since the last frame.
 */
function frame(dt) {
  modeTime += dt;
  if (mode === 'draw') world.topView(1 - Math.exp(-dt * 6));
  if (mode === 'fly') {
    world.setRise(clamp((modeTime - 0.35) / 1.5, 0, 1));
    world.chase(car, clamp((modeTime - 0.9) / 2.1, 0, 1), dt);
    if (modeTime > 3.1) startRace();
  }
  if (mode === 'count') {
    world.chase(car, 1, dt);
    const text = modeTime < 0.6 ? '' : String(Math.max(1, 3 - Math.floor((modeTime - 0.6) / 0.7)));
    if (text !== lastCount) { $('count').textContent = lastCount = text; if (text) sound.beep(440); }
    if (modeTime > 2.7) { setMode('race'); sound.beep(880, 0.3); }
  }
  if (mode === 'race') {
    spare += dt;
    while (spare >= TICK && mode === 'race') {
      spare -= TICK;
      if (lap.ticks % SAMPLE_EVERY === 0) lap.samples.push([car.s / track.length, car.lat]);
      stepCar(car, track, input(), TICK);
      lap.ticks++;
      if (car.s >= track.length) finishLap();
      else if (lap.ticks * TICK > 590) startRace();
    }
    world.chase(car, 1, dt);
    if (car.off && car.speed > 6 || Math.abs(car.slip) > 5) world.kick(car);
  }
  if (mode === 'done') world.orbit(modeTime, dt);
  if (car && track) {
    world.placeCar(world.player, car, car.steer, clamp(car.steer * car.speed * 0.0022, -0.12, 0.12));
    const ghost = opponent(), ms = lap.ticks * TICK * 1000;
    if (ghost && (mode === 'count' || mode === 'race')) world.placeCar(world.ghost, ghostAt(ghost, ms));
    if (mode === 'race') { $('clock').textContent = clock(ms); if (ghost) showGap(ghost, ms); if (modeTime > 5) $('keys').hidden = true; }
  }
  sound.engine(car ? Math.max(0, car.speed) : 0, mode === 'race' || mode === 'count');
  world.render(dt);
}

/**
 * Briefly replaces a button label to confirm an action.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {HTMLButtonElement} button Button.
 * @param {string} text Temporary label.
 */
function confirmOn(button, text) {
  button.dataset.label ||= button.textContent;
  button.textContent = text;
  clearTimeout(button.timer);
  button.timer = setTimeout(() => { button.textContent = button.dataset.label; }, 1800);
}

/**
 * Connects pointer, keyboard and buttons.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 */
function bind() {
  let pen = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    if (mode === 'draw' && pen === null) {
      const p = world.toPage(e.clientX, e.clientY);
      if (!p) return;
      pen = e.pointerId;
      stroke = [p];
      $('intro').hidden = true;
    } else if (mode === 'race' || mode === 'count') touches.set(e.pointerId, e.clientX < innerWidth / 2 ? -1 : 1);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, e.clientX < innerWidth / 2 ? -1 : 1);
    if (e.pointerId !== pen || !stroke) return;
    for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      const p = world.toPage(c.clientX, c.clientY), last = stroke.at(-1);
      if (p && stroke.length < 3000 && Math.hypot(p[0] - last[0], p[1] - last[1]) > 1.5) stroke.push(p);
    }
    world.drawStroke(stroke);
  });
  const up = (e) => {
    touches.delete(e.pointerId);
    if (e.pointerId !== pen) return;
    pen = null;
    if (stroke) finishStroke();
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (mode === 'race' || mode === 'count') {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (e.code === 'KeyR' && !e.repeat) startRace();
      if (e.code === 'Backspace' && mode === 'race') putBack(car, track);
    }
    held.add(e.code);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => { held.clear(); touches.clear(); });
  addEventListener('resize', () => world.resize());
  addEventListener('hashchange', () => { if (!openLink(location.hash.slice(1))) startDrawing('That link is broken. Draw your own track instead.'); });

  for (const type of ['pointerup', 'keydown']) addEventListener(type, () => sound.unlock(), true);
  $('race').addEventListener('click', startRace);
  $('redraw').addEventListener('click', () => startDrawing());
  $('sound').addEventListener('click', (e) => {
    const on = sound.toggle();
    e.currentTarget.textContent = on ? 'Sound on' : 'Sound off';
    e.currentTarget.setAttribute('aria-pressed', String(on));
    e.currentTarget.blur();
  });
  $('share').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    await saving?.done;
    try { await navigator.clipboard.writeText(location.href); confirmOn(button, 'Copied'); } catch { confirmOn(button, 'Copy blocked'); }
  });
  $('post').addEventListener('click', () => {
    const text = `I drew this race track with one line. My lap: ${clock(opponent().ms)}. Beat my ghost:`;
    window.open('https://x.com/intent/post?' + new URLSearchParams({ text, url: location.href }), '_blank', 'noopener');
  });
}

/**
 * Opens a challenge.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} text Track text from the address or from the server.
 * @returns {boolean} False when the link is broken.
 */
function openLink(text) {
  const data = decode(text);
  if (!data || !openTrack(data.control)) return false;
  best = null;
  saving = null;
  rival = data.ghost;
  // Losing to this ghost shares the same link again. The older long links cannot be saved, so those are packed anew.
  if (rival && text[0] === 'C') rival.text = text;
  world.setRise(1);
  $('panel-title').textContent = rival ? 'Somebody drew this track and left a ghost on it' : 'Somebody drew this track';
  $('panel-time').textContent = rival ? clock(rival.ms) : '';
  $('panel-note').textContent = rival ? 'That is the time to beat.' : 'Nobody has set a time yet.';
  $('race').textContent = rival ? 'Race the ghost' : 'Race';
  $('share').hidden = $('post').hidden = true;
  setMode('done');
  return true;
}

try {
  world = new World(canvas);
  bind();
  const shared = location.hash.slice(1) || document.querySelector('meta[name="scribble-track"]')?.content;
  if (shared && !openLink(shared)) startDrawing('That link is broken. Draw your own track instead.');
  let last = performance.now();
  world.renderer.setAnimationLoop((now) => {
    frame(Math.min(0.05, Math.max(0, now - last) / 1000));
    last = now;
  });
} catch (error) {
  console.error(error);
  $('intro-text').textContent = 'This browser could not start WebGL, so the paper stays flat.';
}
