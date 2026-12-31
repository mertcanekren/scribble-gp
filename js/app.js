import { newCar, putBack, stepCar } from './car.js';
import { Sound } from './sound.js';
import { buildTrack, clamp, controlPoints, decode, encode, loopLength, placeOn } from './track.js';
import { World } from './world.js';

const TICK = 1 / 120;
const SAMPLE_EVERY = 6;
const NICK_KEY = 'scribble_nick';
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
let currentCode = null;
let holderNick = '';
let leaderboard = [];
let lapsCount = 0;
let playerNick = readStoredNick();
let pendingLap = null;
let gallerySort = 'popular';
let lastClock = '';
let lastKmh = '';
let lastGear = '';
let lastGap = '';

/**
 * Validates and normalizes a nickname to match server rules.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} raw Raw input text.
 * @returns {string} Clean nickname, or empty string if invalid.
 */
function validNick(raw) {
  const clean = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N} _.-]/gu, '')
    .trim();
  return clean.length >= 2 && clean.length <= 20 ? clean : '';
}

/**
 * Reads a previously saved nickname from localStorage.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @returns {string} Stored nickname or empty string.
 */
function readStoredNick() {
  try {
    return validNick(localStorage.getItem(NICK_KEY) || '');
  } catch {
    return '';
  }
}

/**
 * Updates the active player nickname and reflects it in the header button.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} nick Validated nickname.
 */
function setNick(nick) {
  playerNick = validNick(nick);
  try {
    if (playerNick) localStorage.setItem(NICK_KEY, playerNick);
    else localStorage.removeItem(NICK_KEY);
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
  $('nick-btn').textContent = playerNick ? `@${playerNick}` : 'Set nick';
}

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
  $('speedo').hidden = next !== 'count' && next !== 'race';
  $('panel').hidden = next !== 'done';
  $('keys').hidden = next !== 'count' && next !== 'race';
  if (next !== 'count') { $('count').textContent = ''; lastCount = ''; }
  if (next === 'done') $('race').focus({ preventScroll: true });
}

/**
 * Renders the track leaderboard using safe DOM APIs.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<{rank: number, nick: string, ms: number}>} rows Ranked lap entries.
 * @param {number} totalLaps Total completed laps on this track.
 */
function renderBoard(rows, totalLaps = lapsCount) {
  leaderboard = Array.isArray(rows) ? rows : [];
  lapsCount = Number(totalLaps) || 0;
  const board = $('board');
  const list = $('board-list');
  list.textContent = '';
  if (!leaderboard.length && !currentCode) {
    board.hidden = true;
    return;
  }
  board.hidden = false;
  $('board-laps').textContent = lapsCount === 1 ? '1 lap' : `${lapsCount} laps`;
  if (!leaderboard.length) {
    const empty = document.createElement('li');
    empty.className = 'board__row';
    const rank = document.createElement('span');
    rank.className = 'board__rank';
    rank.textContent = '–';
    const msg = document.createElement('span');
    msg.className = 'board__nick';
    msg.textContent = 'No named times yet';
    empty.append(rank, msg);
    list.append(empty);
    return;
  }
  for (const row of leaderboard) {
    const li = document.createElement('li');
    const isRecord = row.rank === 1;
    const isMe = playerNick && row.nick.toLowerCase() === playerNick.toLowerCase();
    li.className = 'board__row' + (isRecord ? ' is-record' : '') + (isMe ? ' is-me' : '');
    const rank = document.createElement('span');
    rank.className = 'board__rank';
    rank.textContent = `#${row.rank}`;
    const nick = document.createElement('span');
    nick.className = 'board__nick';
    nick.textContent = row.nick;
    const time = document.createElement('span');
    time.className = 'board__time';
    time.textContent = clock(row.ms);
    li.append(rank, nick, time);
    list.append(li);
  }
}

/**
 * Shows or hides the inline nickname claim form after finishing a lap without a nickname.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {boolean} show Whether to display the form.
 * @param {string} message Optional inline feedback message.
 */
function toggleNickClaim(show, message = '') {
  $('nick-claim').hidden = !show;
  $('nick-claim-msg').textContent = message;
  if (show) $('nick-claim-input').value = playerNick;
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
  currentCode = null;
  holderNick = '';
  pendingLap = null;
  renderBoard([], 0);
  toggleNickClaim(false);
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
  $('clock').textContent = lastClock = clock(0);
  $('gap').textContent = lastGap = '';
  lastKmh = '';
  lastGear = '';
  setMode('count');
  if (currentCode) loadTrackMeta(currentCode);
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
  currentCode = null;
  holderNick = '';
  pendingLap = null;
  renderBoard([], 0);
  world.showCars(true, false);
  setMode('fly');
}

/**
 * Syncs the active rival ghost to the server's #1 fastest record for the current track.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string|null|undefined} trackText Encoded #1 record track from the server.
 * @param {number|null|undefined} bestMs Server #1 lap time in milliseconds.
 * @param {string|undefined} nick Record holder nickname.
 */
function syncRecordGhost(trackText, bestMs, nick) {
  if (nick) holderNick = nick;
  if (!trackText) return;
  const decoded = decode(trackText);
  if (!decoded?.ghost) return;
  if (!rival || decoded.ghost.ms < rival.ms || (bestMs && decoded.ghost.ms === bestMs && rival.ms !== bestMs)) {
    rival = decoded.ghost;
    rival.text = trackText;
    if (mode === 'count' || mode === 'race') world.showCars(true, Boolean(opponent()));
    if (mode === 'done' && !best) {
      $('panel-title').textContent = holderNick ? `Record held by ${holderNick}` : 'Somebody drew this track and left a ghost on it';
      $('panel-time').textContent = clock(rival.ms);
      $('panel-note').textContent = 'Beat the #1 ghost to claim the record.';
    }
  }
}

/**
 * Submits a completed lap for an existing track code and updates the leaderboard.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} code Six-character track code.
 * @param {string} trackText Encoded track with ghost samples.
 * @param {number} ms Lap duration in milliseconds.
 */
async function submitLap(code, trackText, ms) {
  if (!code || !playerNick) return;
  try {
    const res = await fetch(home() + 'lap.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, nick: playerNick, track: trackText }),
      signal: AbortSignal.timeout?.(5000),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `lap.php answered ${res.status}`);
    pendingLap = null;
    toggleNickClaim(false);
    syncRecordGhost(data.best_track, data.best_ms, data.best_nick);
    renderBoard(data.leaderboard, data.laps_count);
    if (data.is_record) {
      $('panel-title').textContent = `New track record by ${playerNick}!`;
      $('panel-note').textContent = `Ranked #1 on this track (${data.laps_count} laps total).`;
      if (!rival || ms < rival.ms) rival = { ms, samples: lap.samples, text: trackText };
      sound.finish(true, true);
    } else if (data.rank) {
      const recordTxt = data.best_ms ? ` Record: ${clock(data.best_ms)}${data.best_nick ? ' by ' + data.best_nick : ''}.` : '';
      $('panel-note').textContent = `Ranked #${data.rank}.${recordTxt}`;
    }
  } catch (error) {
    console.warn('Lap submit failed:', error.message);
  }
}

/**
 * Fetches leaderboard metadata and ensures the #1 record ghost is current.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} code Six-character track code.
 */
async function loadTrackMeta(code) {
  if (!code) return;
  try {
    const res = await fetch(home() + `tracks.php?c=${encodeURIComponent(code)}`, { cache: 'no-store', signal: AbortSignal.timeout?.(5000) });
    if (!res.ok) return;
    const data = await res.json();
    if (currentCode !== code) return;
    syncRecordGhost(data.track, data.best_ms, data.best_nick || data.creator_nick);
    renderBoard(data.leaderboard, data.laps_count);
  } catch (error) {
    console.warn('Track metadata unavailable:', error.message);
  }
}

/**
 * Sets the main race button label with an optional R shortcut keycap on desktop.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} label Button text.
 */
function setRaceLabel(label) {
  const btn = $('race');
  btn.textContent = label;
  if (!TOUCH) {
    const kbd = document.createElement('kbd');
    kbd.className = 'kbd';
    kbd.textContent = 'R';
    btn.append(kbd);
  }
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
  const encoded = encode(control, best);
  const shareText = opponent().text ?? encoded;

  $('panel-title').textContent = !before ? 'Your track, your record' : won ? (before === rival ? 'Challenge beaten' : 'New best lap') : (before === rival ? 'The ghost wins this one' : 'Your best lap still stands');
  $('panel-time').textContent = clock(ms);
  $('panel-note').textContent = before ? `${diff.toFixed(2)} s ${won ? 'faster than' : 'behind'} the ghost.` : 'Race again and your best lap drives along as a ghost.';
  setRaceLabel('Race again');
  $('share').hidden = $('post').hidden = false;

  if (currentCode) {
    history.replaceState(null, '', home() + currentCode);
    if (playerNick) {
      toggleNickClaim(false);
      submitLap(currentCode, encoded, ms);
    } else {
      pendingLap = { code: currentCode, track: encoded, ms };
      toggleNickClaim(true);
    }
  } else {
    pendingLap = playerNick ? null : { code: null, track: encoded, ms };
    toggleNickClaim(!playerNick);
    shorten(shareText);
  }

  sound.finish(won || !before, false);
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
  job.done = fetch(home() + 'save.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ track: text, nick: playerNick }),
    signal: AbortSignal.timeout?.(4000),
  })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`save.php answered ${r.status}`))))
    .then((data) => {
      if (saving === job && /^[A-Za-z0-9]{6}$/.test(data.code)) {
        currentCode = data.code;
        if (pendingLap && !pendingLap.code) pendingLap.code = data.code;
        history.replaceState(null, '', home() + data.code);
        if (Array.isArray(data.leaderboard)) {
          holderNick = data.best_nick || holderNick;
          renderBoard(data.leaderboard, data.laps_count);
        } else {
          loadTrackMeta(data.code);
        }
      }
    })
    .catch((error) => { console.warn('Short link not available:', error.message); if (saving === job) saving = null; });
}

/**
 * Opens the community tracks modal and loads the selected sort order.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} sort Sort key: "popular" or "recent".
 */
function openGallery(sort = gallerySort) {
  gallerySort = sort;
  $('gallery').hidden = false;
  held.clear();
  loadGallery(sort);
}

/**
 * Closes any open modal dialog.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 */
function closeModals() {
  $('gallery').hidden = true;
  $('nick-modal').hidden = true;
}

/**
 * Loads tracks from tracks.php and renders the card grid using safe DOM APIs.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} sort Sort key: "popular" or "recent".
 */
async function loadGallery(sort) {
  gallerySort = sort;
  for (const btn of document.querySelectorAll('.gallery__tabs button')) {
    const active = btn.dataset.sort === sort;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  const status = $('gallery-status');
  const grid = $('gallery-grid');
  const playersBox = $('gallery-players');
  grid.textContent = '';
  playersBox.textContent = '';
  const isPlayers = sort === 'players';
  grid.hidden = isPlayers;
  playersBox.hidden = !isPlayers;
  status.hidden = false;
  status.textContent = isPlayers ? 'Loading rankings…' : 'Loading tracks…';

  if (isPlayers) {
    try {
      const res = await fetch(home() + 'tracks.php?view=players&limit=50', { signal: AbortSignal.timeout?.(5000) });
      if (!res.ok) throw new Error(`tracks.php answered ${res.status}`);
      const data = await res.json();
      const rows = Array.isArray(data.players) ? data.players : [];
      if (!rows.length) {
        status.textContent = 'No ranked players yet. Set a nickname and finish a lap!';
        return;
      }
      status.hidden = true;
      const table = document.createElement('table');
      table.className = 'players__table';
      const thead = document.createElement('thead');
      const htr = document.createElement('tr');
      for (const [label, cls] of [['#', 'players__rank'], ['Player', ''], ['Records', 'is-num'], ['Tracks', 'is-num'], ['Laps', 'is-num']]) {
        const th = document.createElement('th');
        th.textContent = label;
        if (cls) th.className = cls;
        htr.append(th);
      }
      thead.append(htr);
      const tbody = document.createElement('tbody');
      for (const p of rows) {
        const tr = document.createElement('tr');
        const isRecord = p.rank === 1 && p.records_count > 0;
        const isMe = playerNick && p.nick.toLowerCase() === playerNick.toLowerCase();
        if (isRecord) tr.classList.add('is-record');
        if (isMe) tr.classList.add('is-me');
        const cRank = document.createElement('td');
        cRank.className = 'players__rank';
        cRank.textContent = `#${p.rank}`;
        const cNick = document.createElement('td');
        cNick.className = 'players__nick';
        cNick.textContent = p.nick;
        const cRec = document.createElement('td');
        cRec.className = 'is-num';
        cRec.textContent = String(p.records_count);
        const cTrk = document.createElement('td');
        cTrk.className = 'is-num';
        cTrk.textContent = String(p.tracks_count);
        const cLaps = document.createElement('td');
        cLaps.className = 'is-num';
        cLaps.textContent = String(p.total_laps);
        tr.append(cRank, cNick, cRec, cTrk, cLaps);
        tbody.append(tr);
      }
      table.append(thead, tbody);
      playersBox.append(table);
    } catch (error) {
      status.textContent = 'Could not load rankings right now.';
      console.warn('Rankings load failed:', error.message);
    }
    return;
  }

  try {
    const res = await fetch(home() + `tracks.php?sort=${encodeURIComponent(sort)}&limit=24`, { signal: AbortSignal.timeout?.(5000) });
    if (!res.ok) throw new Error(`tracks.php answered ${res.status}`);
    const data = await res.json();
    const list = Array.isArray(data.tracks) ? data.tracks : [];
    if (!list.length) {
      status.textContent = 'No tracks yet. Draw the first one and set the record!';
      return;
    }
    status.hidden = true;
    for (const item of list) {
      const card = document.createElement('div');
      card.className = 'track-card';
      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'track-card__main';
      const img = document.createElement('img');
      img.className = 'track-card__img';
      img.loading = 'lazy';
      img.alt = `Track ${item.code}`;
      img.src = home() + `preview.php?c=${encodeURIComponent(item.code)}`;
      const meta = document.createElement('div');
      meta.className = 'track-card__meta';
      const time = document.createElement('span');
      time.className = 'track-card__time';
      time.textContent = item.best_ms ? clock(item.best_ms) : 'No time';
      const laps = document.createElement('span');
      laps.className = 'track-card__laps';
      laps.textContent = item.laps_count === 1 ? '1 lap' : `${item.laps_count} laps`;
      meta.append(time, laps);
      const holder = document.createElement('span');
      holder.className = 'track-card__holder';
      const who = item.best_nick || item.creator_nick || '';
      holder.textContent = who ? `Record: ${who}` : `Code: ${item.code}`;
      main.append(img, meta, holder);
      main.addEventListener('click', () => openServerTrack(item.code));

      const actions = document.createElement('div');
      actions.className = 'track-card__actions';
      const raceBtn = document.createElement('button');
      raceBtn.type = 'button';
      raceBtn.className = 'is-main';
      raceBtn.textContent = 'Race';
      raceBtn.addEventListener('click', () => openServerTrack(item.code));
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Copy link';
      copyBtn.addEventListener('click', async () => {
        const url = new URL(item.code, location.origin + home()).href;
        try {
          await navigator.clipboard.writeText(url);
          confirmOn(copyBtn, 'Copied');
        } catch {
          confirmOn(copyBtn, 'Copy blocked');
        }
      });
      actions.append(raceBtn, copyBtn);
      card.append(main, actions);
      grid.append(card);
    }
  } catch (error) {
    status.textContent = 'Could not load tracks right now.';
    console.warn('Gallery load failed:', error.message);
  }
}

/**
 * Loads a community track by short code and opens its race panel with the #1 record ghost.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} code Six-character short code.
 */
async function openServerTrack(code) {
  try {
    const res = await fetch(home() + `tracks.php?c=${encodeURIComponent(code)}`, { cache: 'no-store', signal: AbortSignal.timeout?.(5000) });
    if (!res.ok) throw new Error(`tracks.php answered ${res.status}`);
    const data = await res.json();
    currentCode = data.code;
    holderNick = data.best_nick || data.creator_nick || '';
    if (openLink(data.track, data.code, holderNick)) {
      renderBoard(data.leaderboard, data.laps_count);
      history.replaceState(null, '', home() + data.code);
      closeModals();
    }
  } catch (error) {
    console.warn('Failed to open track:', error.message);
  }
}

/**
 * Opens the nickname modal.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 */
function openNickModal() {
  held.clear();
  $('nick-error').hidden = true;
  $('nick-input').value = playerNick;
  $('nick-modal').hidden = false;
  $('nick-input').focus();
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
  const text = (gap < 0 ? '−' : '+') + Math.abs(gap).toFixed(2);
  if (text !== lastGap) {
    lastGap = text;
    const el = $('gap');
    el.textContent = text;
    el.className = 'hud__gap ' + (gap < 0 ? 'is-ahead' : 'is-behind');
  }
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
    if (text !== lastCount) { $('count').textContent = lastCount = text; if (text) sound.countdown(false); }
    if (modeTime > 2.7) { setMode('race'); sound.countdown(true); }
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
    if (mode === 'count' || mode === 'race') {
      const spd = Math.max(0, car.speed);
      const kmh = String(Math.round(spd * 3.8));
      const gear = spd < 14 ? 'G1' : spd < 26 ? 'G2' : spd < 37 ? 'G3' : 'G4';
      const pct = Math.min(100, (spd / 47) * 100);
      if (kmh !== lastKmh) { lastKmh = kmh; $('speed-val').textContent = kmh; }
      if (gear !== lastGear) { lastGear = gear; $('speed-gear').textContent = gear; }
      const fill = $('speed-fill');
      fill.style.width = pct.toFixed(1) + '%';
      fill.classList.toggle('is-fast', pct > 84);
    }
    if (mode === 'race') {
      const c = clock(ms);
      if (c !== lastClock) { lastClock = c; $('clock').textContent = c; }
      if (ghost) showGap(ghost, ms);
      if (modeTime > 5) $('keys').hidden = true;
    }
  }
  sound.engine(car ? Math.max(0, car.speed) : 0, mode === 'race' || mode === 'count', car ? { slip: car.slip, off: car.off } : undefined);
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
    if (e.code === 'Escape' && (!$('gallery').hidden || !$('nick-modal').hidden)) {
      closeModals();
      return;
    }
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || !$('gallery').hidden || !$('nick-modal').hidden) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyR' && !e.repeat && track && (mode === 'race' || mode === 'count' || mode === 'done')) {
      e.preventDefault();
      startRace();
      return;
    }
    if (mode === 'race' || mode === 'count') {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (e.code === 'Backspace' && mode === 'race') putBack(car, track);
    }
    held.add(e.code);
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => { held.clear(); touches.clear(); });
  addEventListener('resize', () => world.resize());
  addEventListener('hashchange', () => {
    if (!openLink(location.hash.slice(1))) startDrawing('That link is broken. Draw your own track instead.');
  });

  for (const type of ['pointerup', 'keydown']) addEventListener(type, () => sound.unlock(), true);
  $('race').addEventListener('click', startRace);
  $('redraw').addEventListener('click', () => startDrawing());
  $('tracks-btn').addEventListener('click', () => openGallery('popular'));
  $('ranks-btn').addEventListener('click', () => openGallery('players'));
  $('panel-tracks').addEventListener('click', () => openGallery('popular'));
  $('gallery-close').addEventListener('click', closeModals);
  $('gallery').addEventListener('click', (e) => { if (e.target === $('gallery')) closeModals(); });
  for (const tab of document.querySelectorAll('.gallery__tabs button')) {
    tab.addEventListener('click', () => loadGallery(tab.dataset.sort));
  }

  $('nick-btn').addEventListener('click', openNickModal);
  $('nick-close').addEventListener('click', closeModals);
  $('nick-cancel').addEventListener('click', closeModals);
  $('nick-modal').addEventListener('click', (e) => { if (e.target === $('nick-modal')) closeModals(); });
  $('nick-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const clean = validNick($('nick-input').value);
    if (!clean) {
      $('nick-error').hidden = false;
      $('nick-error').textContent = 'Nickname must be 2–20 characters (letters, numbers, space, _ . -).';
      return;
    }
    setNick(clean);
    closeModals();
    renderBoard(leaderboard, lapsCount);
    if (pendingLap?.code) {
      await submitLap(pendingLap.code, pendingLap.track, pendingLap.ms);
    }
  });

  $('nick-claim').addEventListener('submit', async (e) => {
    e.preventDefault();
    const clean = validNick($('nick-claim-input').value);
    if (!clean) {
      $('nick-claim-msg').textContent = 'Nickname must be 2–20 characters.';
      return;
    }
    setNick(clean);
    if (saving?.done) await saving.done;
    const targetCode = pendingLap?.code || currentCode;
    if (targetCode && pendingLap) {
      await submitLap(targetCode, pendingLap.track, pendingLap.ms);
    } else {
      toggleNickClaim(false);
    }
  });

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
 * @param {string|null} code Optional six-character server track code.
 * @param {string} holder Optional nickname of the current record holder.
 * @returns {boolean} False when the link is broken.
 */
function openLink(text, code = null, holder = '') {
  const data = decode(text);
  if (!data || !openTrack(data.control)) return false;
  best = null;
  saving = null;
  pendingLap = null;
  currentCode = code;
  holderNick = holder;
  rival = data.ghost;
  // Losing to this ghost shares the same link again. The older long links cannot be saved, so those are packed anew.
  if (rival && text[0] === 'C') rival.text = text;
  world.setRise(1);
  toggleNickClaim(false);
  $('panel-title').textContent = rival
    ? (holderNick ? `Record held by ${holderNick}` : 'Somebody drew this track and left a ghost on it')
    : 'Somebody drew this track';
  $('panel-time').textContent = rival ? clock(rival.ms) : '';
  $('panel-note').textContent = rival ? 'Beat the #1 ghost to claim the record.' : 'Nobody has set a time yet.';
  setRaceLabel(rival ? 'Race the ghost' : 'Race');
  $('share').hidden = $('post').hidden = true;
  if (!currentCode) renderBoard([], 0);
  setMode('done');
  return true;
}

try {
  setNick(playerNick);
  world = new World(canvas);
  bind();
  const metaCode = document.querySelector('meta[name="scribble-code"]')?.content || null;
  const metaHolder = document.querySelector('meta[name="scribble-holder"]')?.content || '';
  const shared = location.hash.slice(1) || document.querySelector('meta[name="scribble-track"]')?.content;
  if (shared) {
    const code = location.hash.slice(1) ? null : metaCode;
    if (!openLink(shared, code, code ? metaHolder : '')) {
      startDrawing('That link is broken. Draw your own track instead.');
    } else if (code) {
      loadTrackMeta(code);
    }
  }
  let last = performance.now();
  world.renderer.setAnimationLoop((now) => {
    frame(Math.min(0.05, Math.max(0, now - last) / 1000));
    last = now;
  });
} catch (error) {
  console.error(error);
  $('intro-text').textContent = 'This browser could not start WebGL, so the paper stays flat.';
}
