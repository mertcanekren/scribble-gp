/** Pure track maths. No rendering here, so it also runs in Node for the simulation test. */
export const ROAD_HALF = 4.4;
export const LIMIT = 155;
const CONTROL = 72;
const STEP = 1.5;
const MIN_RADIUS = 12.5;
const BRIDGE = 7;
const COARSE = 511;
const FINE = 4095;
const SIDE = 24;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Measures a closed line.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} pts Points.
 * @returns {number} Length including the closing piece.
 */
export function loopLength(pts) {
  return pts.reduce((n, p, i) => n + dist(p, pts[(i + 1) % pts.length]), 0);
}

/**
 * Spreads points evenly along a closed line.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} pts Points.
 * @param {number} count Wanted number of points.
 * @returns {Array<[number, number]>} Even points.
 */
function resample(pts, count) {
  const gap = loopLength(pts) / count, out = [];
  let i = 0, walked = 0;
  for (let k = 0; k < count; k++) {
    const at = k * gap;
    let d = dist(pts[i], pts[(i + 1) % pts.length]);
    while (walked + d < at && i < pts.length - 1) { walked += d; i++; d = dist(pts[i], pts[(i + 1) % pts.length]); }
    const t = d ? Math.min(1, (at - walked) / d) : 0, a = pts[i], b = pts[(i + 1) % pts.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

/**
 * Draws a smooth closed curve through control points.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} control Control points.
 * @returns {Array<[number, number]>} About 576 points, whatever the number of control points.
 */
function spline(control) {
  const m = control.length, parts = Math.ceil((CONTROL * 8) / m), pts = [];
  for (let i = 0; i < m; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((o) => control[(i + o + m) % m]);
    for (let s = 0; s < parts; s++) {
      const t = s / parts, q = (x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t ** 3);
      pts.push([q(0), q(1)]);
    }
  }
  return pts;
}

/**
 * Turns a hand-drawn stroke into the control points stored in a link: as few as the shape allows, so the link stays short.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} stroke Drawn points; the ends are joined.
 * @returns {Array<[number, number]>} Control points.
 */
export function controlPoints(stroke) {
  let pts = resample(stroke, CONTROL);
  for (let k = 0; k < 2; k++) {
    pts = pts.map((p, i) => {
      const a = pts[(i + CONTROL - 1) % CONTROL], b = pts[(i + 1) % CONTROL];
      return [p[0] * 0.5 + (a[0] + b[0]) * 0.25, p[1] * 0.5 + (a[1] + b[1]) * 0.25];
    });
  }
  const smooth = spline(pts);
  for (let count = 12; count < CONTROL; count += 2) {
    const few = resample(smooth, count).map((p) => p.map((v) => real(quant(v, COARSE), COARSE))), line = spline(few);
    if (smooth.every((p) => line.some((q) => dist(p, q) < 2.5))) return few;
  }
  return pts.map((p) => p.map((v) => real(quant(v, COARSE), COARSE)));
}

/**
 * Radius of the circle through three points.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {[number, number]} a First point.
 * @param {[number, number]} b Middle point.
 * @param {[number, number]} c Last point.
 * @returns {number} Radius, Infinity on a straight.
 */
function radius(a, b, c) {
  const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return area < 1e-6 ? Infinity : (dist(a, b) * dist(b, c) * dist(c, a)) / (2 * area);
}

/**
 * Finds where the line crosses itself.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} p Even points.
 * @returns {Array<[number, number]>} Index pairs.
 */
function crossings(p) {
  const n = p.length, out = [];
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) for (let j = i + 10; j < n; j++) {
    if (i + n - j < 10) continue;
    const a = p[i], b = p[(i + 1) % n], c = p[j], d = p[(j + 1) % n];
    if (Math.abs(a[0] - c[0]) > 4 || Math.abs(a[1] - c[1]) > 4) continue;
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) out.push([i, j]);
  }
  return out;
}

/**
 * Builds the complete track. The same control points always give the same track.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} control Control points.
 * @returns {{n: number, step: number, length: number, p: Array, t: Array, h: Array<number>, k: Array<number>, bridges: number}} Points, tangents, heights and curvature.
 */
export function buildTrack(control) {
  let pts = spline(control);
  const fit = () => { pts = resample(pts, Math.max(60, Math.round(loopLength(pts) / STEP))); };
  fit();
  for (let round = 0; round < 260; round++) {
    const n = pts.length;
    let tight = false;
    const mark = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (radius(pts[(i + n - 3) % n], pts[i], pts[(i + 3) % n]) < MIN_RADIUS) {
        tight = true;
        for (let o = -5; o <= 5; o++) mark[(i + o + n) % n] = 1;
      }
    }
    if (!tight) break;
    for (let pass = 0; pass < 4; pass++) {
      pts = pts.map((q, i) => {
        if (!mark[i]) return q;
        const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
        return [(q[0] + a[0] + b[0]) / 3, (q[1] + a[1] + b[1]) / 3];
      });
    }
    fit();
  }

  const n = pts.length, length = loopLength(pts), step = length / n;
  let h = new Array(n).fill(0);
  const crossed = crossings(pts);
  const lows = [];
  const gapTo = (i, list) => list.reduce((g, j) => Math.min(g, Math.min((i - j + n) % n, (j - i + n) % n)), n);
  for (const [i, j] of crossed) {
    const [over, under] = gapTo(i, lows) > gapTo(j, lows) ? [i, j] : [j, i];
    lows.push(under);
    const top = h[under] + BRIDGE, flat = 9 / step, ramp = Math.min(46 / step, n / 3);
    for (let o = -Math.ceil(flat + ramp); o <= flat + ramp; o++) {
      const x = Math.max(0, Math.abs(o) - flat) / ramp, at = (over + o + n) % n;
      h[at] = Math.max(h[at], top * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, x))));
    }
  }

  const k = pts.map((q, i) => 1 / radius(pts[(i + n - 3) % n], q, pts[(i + 3) % n]));
  let start = 0, best = Infinity;
  for (let i = 0; i < n; i++) {
    let cost = 0;
    for (let o = -14; o < 26; o++) cost += k[(i + o + n) % n] * 30 + h[(i + o + n) % n];
    if (cost < best - 1e-6) { best = cost; start = i; }
  }
  const turn = (list) => [...list.slice(start), ...list.slice(0, start)];
  pts = turn(pts);
  h = turn(h);
  const t = pts.map((q, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], d = dist(a, b) || 1;
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  });
  const kTurned = turn(k);
  const sk = pts.map((q, i) => {
    const a = pts[(i + n - 3) % n], c = pts[(i + 3) % n];
    const cross = (q[0] - a[0]) * (c[1] - q[1]) - (q[1] - a[1]) * (c[0] - q[0]);
    return (cross >= 0 ? 1 : -1) * kTurned[i];
  });
  const chicane = new Uint8Array(n);
  let chicanes = 0;
  for (let i = 0; i < n; i++) {
    if (Math.abs(sk[i]) < 0.036 || h[i] >= 0.6) continue;
    for (let d = 6; d <= 20; d++) {
      const j = (i + d) % n;
      if (h[j] >= 0.6) break;
      if (sk[i] * sk[j] < 0 && Math.abs(sk[j]) >= 0.036) {
        if (!chicane[i]) chicanes++;
        for (let m = 0; m <= d; m++) chicane[(i + m) % n] = 1;
        i += d;
        break;
      }
    }
  }
  return { n, step, length, p: pts, t, h, k: kTurned, sk, bridges: crossed.length, chicane, chicanes };
}

/**
 * Converts a distance and side offset into a world position.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {object} track Track.
 * @param {number} s Distance from the start line.
 * @param {number} lat Offset to the right of the driving direction.
 * @returns {{x: number, y: number, z: number, heading: number, slope: number}} Position.
 */
export function placeOn(track, s, lat) {
  const { n, p, t, h, step } = track;
  const f = (((s / step) % n) + n) % n, i = Math.floor(f) % n, j = (i + 1) % n, u = f - Math.floor(f);
  const mix = (a, b) => a + (b - a) * u;
  const tx = mix(t[i][0], t[j][0]), tz = mix(t[i][1], t[j][1]);
  return { x: mix(p[i][0], p[j][0]) - tz * lat, z: mix(p[i][1], p[j][1]) + tx * lat, y: mix(h[i], h[j]), heading: Math.atan2(tz, tx), slope: (h[j] - h[i]) / step };
}

/**
 * Number of ghost positions in a link, one about every half second.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {number} ms Lap time.
 * @returns {number} Count.
 */
function ghostCount(ms) {
  return clamp(Math.ceil(ms / 500), 4, 120) + 1;
}

/**
 * Packs a track and an optional ghost lap into text for the address bar.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} control Control points.
 * @param {{ms: number, samples: Array<[number, number]>}|null} ghost Ghost; samples are lap fraction and side offset.
 * @returns {string} URL-safe text.
 */
export function encode(control, ghost) {
  let text = '', held = 0, size = 0;
  const put = (value, bits) => {
    for (let b = bits - 1; b >= 0; b--) {
      held = (held << 1) | ((value >> b) & 1);
      if (++size === 6) { text += DIGITS[held]; held = size = 0; }
    }
  };
  // Tracks from older links sit on a finer grid. Rounding them would change the track under the ghost.
  const fine = control.flat().some((v) => Math.abs(real(quant(v, COARSE), COARSE) - v) > 1e-6);
  put(2, 6);
  put(control.length, 7);
  put(Number(fine), 1);
  put(Number(Boolean(ghost)), 1);
  for (const v of control.flat()) put(quant(v, fine ? FINE : COARSE), fine ? 12 : 9);
  if (ghost) {
    const count = ghostCount(ghost.ms), keys = [];
    for (let i = 0; i < count; i++) {
      const f = (i / (count - 1)) * (ghost.samples.length - 1), a = ghost.samples[Math.floor(f)], b = ghost.samples[Math.ceil(f)], u = f % 1;
      keys.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
    }
    const most = clamp(Math.ceil(Math.max(...keys.slice(1).map((k, i) => k[0] - keys[i][0])) * 4095 - 1e-6), 1, 4095), unit = most / 4095 / 127;
    put(ghost.ms, 20);
    put(most, 12);
    let at = 0;
    keys.forEach(([s, lat], i) => {
      // Steps are measured from the rounded position, so the error never adds up.
      if (i) { const step = clamp(Math.round((s - at) / unit), 0, 127); at += step * unit; put(step, 7); }
      put(Math.round(clamp(lat / SIDE, -1, 1) * 31) + 31, 6);
    });
  }
  if (size) put(0, 6 - size);
  return text;
}

/**
 * Limits a number to a range.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {number} v Value.
 * @param {number} a Minimum.
 * @param {number} b Maximum.
 * @returns {number} Limited value.
 */
export function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

/**
 * Rounds a coordinate to a whole step on a grid.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {number} v Coordinate.
 * @param {number} top Highest step.
 * @returns {number} Integer from 0 to top.
 */
function quant(v, top) {
  return Math.round(((clamp(v, -LIMIT, LIMIT) + LIMIT) / (2 * LIMIT)) * top);
}

/**
 * Turns a grid step back into a coordinate.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {number} q Integer from 0 to top.
 * @param {number} top Highest step.
 * @returns {number} Coordinate.
 */
function real(q, top) {
  return (q / top) * 2 * LIMIT - LIMIT;
}

/**
 * Reads a link. Links come from strangers, so anything unexpected is rejected.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} text Text made by encode.
 * @returns {{control: Array<[number, number]>, ghost: object|null}|null} Content, or null when the link is broken.
 */
export function decode(text) {
  if (!/^[\w-]{30,1600}$/.test(text)) return null;
  if (text[0] !== DIGITS[2]) return decodeOld(text);
  let at = 0;
  // Reading past the end gives zeros; the length check below rejects such links.
  const take = (bits) => {
    let value = 0;
    for (; bits; bits--, at++) value = value * 2 + ((DIGITS.indexOf(text[Math.floor(at / 6)] ?? 'A') >> (5 - (at % 6))) & 1);
    return value;
  };
  take(6);
  const count = take(7), fine = take(1), haunted = take(1), control = [];
  if (count < 12 || count > CONTROL) return null;
  const next = () => (fine ? real(take(12), FINE) : real(take(9), COARSE));
  for (let i = 0; i < count; i++) control.push([next(), next()]);
  if (loopLength(control) < 100) return null;
  let ghost = null;
  if (haunted) {
    const ms = take(20), unit = take(12) / 4095 / 127, keys = [];
    if (ms < 2000 || ms > 600000 || !unit) return null;
    for (let i = 0, s = 0; i < ghostCount(ms); i++) {
      if (i) s += take(7) * unit;
      keys.push([s, ((take(6) - 31) / 31) * SIDE]);
    }
    ghost = { ms, samples: soften(keys) };
  }
  return text.length === Math.ceil(at / 6) ? { control, ghost } : null;
}

/**
 * Fills the half seconds between ghost positions with a smooth line.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} keys Ghost positions from a link.
 * @returns {Array<[number, number]>} Eight times as many samples, evenly spaced in time.
 */
function soften(keys) {
  const out = [];
  for (let i = 0; i < keys.length - 1; i++) {
    const b = keys[i], c = keys[i + 1], a = keys[i - 1] ?? b, d = keys[i + 2] ?? c;
    for (let k = 0; k < 8; k++) {
      const t = k / 8;
      out.push([0, 1].map((x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t ** 3)));
    }
  }
  return [...out, keys.at(-1)];
}

/**
 * Reads the longer links made before the short format, so shared challenges keep working.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} text Text from the address bar.
 * @returns {{control: Array<[number, number]>, ghost: object|null}|null} Content, or null when the link is broken.
 */
function decodeOld(text) {
  if (!/^[\w-]{100,1600}$/.test(text)) return null;
  let raw;
  try { raw = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)); } catch { return null; }
  if (raw[0] !== 1 || raw[1] !== CONTROL) return null;
  const end = 2 + CONTROL * 3;
  if (raw.length < end) return null;
  const control = [];
  for (let i = 2; i < end; i += 3) control.push([real((raw[i] << 4) | (raw[i + 1] >> 4), FINE), real(((raw[i + 1] & 15) << 8) | raw[i + 2], FINE)]);
  if (loopLength(control) < 100) return null;
  let ghost = null;
  if (raw.length > end + 4) {
    const ms = (raw[end] << 16) | (raw[end + 1] << 8) | raw[end + 2], count = raw[end + 3];
    if (ms < 2000 || ms > 600000 || count < 2 || raw.length !== end + 4 + count * 3) return null;
    const samples = [];
    for (let i = end + 4; i < raw.length; i += 3) samples.push([(((raw[i] << 8) | raw[i + 1]) / 65535) * 1.1 - 0.05, ((raw[i + 2] - 128) / 127) * 24]);
    ghost = { ms, samples };
  }
  return { control, ghost };
}
