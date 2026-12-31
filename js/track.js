/** Pure track maths. No rendering here, so it also runs in Node for the simulation test. */
export const ROAD_HALF = 4.4;
export const LIMIT = 155;
const CONTROL = 72;
const STEP = 1.5;
const MIN_RADIUS = 12.5;
const BRIDGE = 7;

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
 * Turns a hand-drawn stroke into the control points stored in a link.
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
  return pts;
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
  const m = control.length;
  let pts = [];
  for (let i = 0; i < m; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((o) => control[(i + o + m) % m]);
    for (let s = 0; s < 8; s++) {
      const t = s / 8, q = (x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t ** 3);
      pts.push([q(0), q(1)]);
    }
  }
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
  return { n, step, length, p: pts, t, h, k: turn(k), bridges: crossed.length };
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
 * Packs a track and an optional ghost lap into text for the address bar.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {Array<[number, number]>} control Control points.
 * @param {{ms: number, samples: Array<[number, number]>}|null} ghost Ghost; samples are lap fraction and side offset.
 * @returns {string} URL-safe text.
 */
export function encode(control, ghost) {
  const bytes = [1, control.length];
  for (const [x, z] of control) {
    const a = quant(x), b = quant(z);
    bytes.push(a >> 4, ((a & 15) << 4) | (b >> 8), b & 255);
  }
  if (ghost) {
    const count = Math.min(220, ghost.samples.length);
    bytes.push((ghost.ms >> 16) & 255, (ghost.ms >> 8) & 255, ghost.ms & 255, count);
    for (let i = 0; i < count; i++) {
      const f = (i / (count - 1)) * (ghost.samples.length - 1), a = ghost.samples[Math.floor(f)], b = ghost.samples[Math.ceil(f)], u = f % 1;
      const s = Math.round(clamp((a[0] + (b[0] - a[0]) * u + 0.05) / 1.1, 0, 1) * 65535);
      bytes.push(s >> 8, s & 255, Math.round(clamp((a[1] + (b[1] - a[1]) * u) / 24, -1, 1) * 127) + 128);
    }
  }
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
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
 * Stores a coordinate in 12 bits.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {number} v Coordinate.
 * @returns {number} Integer from 0 to 4095.
 */
function quant(v) {
  return Math.round(((clamp(v, -LIMIT, LIMIT) + LIMIT) / (2 * LIMIT)) * 4095);
}

/**
 * Reads a link. Links come from strangers, so anything unexpected is rejected.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {string} text Text made by encode.
 * @returns {{control: Array<[number, number]>, ghost: object|null}|null} Content, or null when the link is broken.
 */
export function decode(text) {
  if (!/^[\w-]{100,1600}$/.test(text)) return null;
  let raw;
  try { raw = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)); } catch { return null; }
  if (raw[0] !== 1 || raw[1] !== CONTROL) return null;
  const end = 2 + CONTROL * 3;
  if (raw.length < end) return null;
  const control = [], real = (q) => (q / 4095) * 2 * LIMIT - LIMIT;
  for (let i = 2; i < end; i += 3) control.push([real((raw[i] << 4) | (raw[i + 1] >> 4)), real(((raw[i + 1] & 15) << 8) | raw[i + 2])]);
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
