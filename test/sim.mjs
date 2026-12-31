// Drives a simple robot around awkward drawings: node test/sim.mjs
import assert from 'node:assert/strict';
import { ROAD_HALF, buildTrack, controlPoints, decode, encode, placeOn } from '../js/track.js';
import { newCar, stepCar } from '../js/car.js';

const curve = (f, n = 300) => Array.from({ length: n }, (_, i) => f((i / n) * Math.PI * 2));
const drawings = {
  oval: curve((a) => [Math.cos(a) * 120, Math.sin(a) * 70]),
  eight: curve((a) => [Math.sin(a) * 120, Math.sin(a * 2) * 60]),
  flower: curve((a) => [Math.cos(a) * (80 + 45 * Math.sin(a * 5)), Math.sin(a) * (80 + 45 * Math.sin(a * 5))], 600),
  knot: curve((a) => [(Math.sin(a) + 2 * Math.sin(2 * a)) * 40, (Math.cos(a) - 2 * Math.cos(2 * a)) * 40], 600),
  square: [[-90, -80], [90, -80], [90, 80], [-90, 80]],
  zigzag: [[-140, 60], [-100, -60], [-60, 40], [-20, -60], [20, 40], [60, -60], [100, 40], [140, -60], [140, 90], [-140, 90]],
  scribble: curve((a) => [Math.cos(a) * 60 + Math.cos(a * 7) * 70, Math.sin(a) * 60 + Math.sin(a * 7) * 60], 900),
  line: [[-100, 0], [100, 2]],
};
for (const [name, stroke] of Object.entries(drawings)) {
  const code = encode(controlPoints(stroke), null);
  const track = buildTrack(decode(code).control);
  assert.ok(track.p.flat().every(Number.isFinite) && track.h.every(Number.isFinite), name);
  const car = newCar(track), samples = [];
  let time = 0, offTime = 0;
  while (car.s < track.length && time < 120) {
    const ahead = placeOn(track, car.s + 7 + car.speed * 0.22, 0);
    let turn = Math.atan2(ahead.z - car.z, ahead.x - car.x) - car.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    let sharp = 0;
    for (let o = 2; o < 16; o++) sharp = Math.max(sharp, track.k[(car.i + o) % track.n]);
    stepCar(car, track, { steer: Math.max(-1, Math.min(1, turn * 3.5)), brake: car.speed > Math.min(47, 2.1 / Math.max(sharp, 0.01)) }, 1 / 120);
    time += 1 / 120;
    if (car.off) offTime += 1 / 120;
    if (samples.length < time * 20) samples.push([car.s / track.length, car.lat]);
  }
  assert.ok(car.s >= track.length, `${name}: robot never finished`);
  const packed = encode(decode(code).control, { ms: Math.round(time * 1000), samples });
  const back = decode(packed);
  assert.equal(back.ghost.ms, Math.round(time * 1000));
  assert.deepEqual(back.control, decode(code).control);
  let passed = back;
  for (let i = 0; i < 20; i++) passed = decode(encode(passed.control, passed.ghost));
  assert.deepEqual(passed.control, back.control);
  const moved = Math.max(...passed.ghost.samples.map((p, i) => Math.abs(p[0] - back.ghost.samples[i][0]) * track.length));
  assert.ok(moved < 1.5, `${name}: passing a link on moves the ghost by ${moved.toFixed(2)}`);
  assert.ok(packed.length < 500, `${name}: link is ${packed.length} long`);
  let drift = 0, sway = 0;
  for (let i = 0; i < samples.length; i++) {
    const f = (i / (samples.length - 1)) * (back.ghost.samples.length - 1), a = back.ghost.samples[Math.floor(f)], b = back.ghost.samples[Math.ceil(f)], u = f % 1;
    drift = Math.max(drift, Math.abs(a[0] + (b[0] - a[0]) * u - samples[i][0]) * track.length);
    sway = Math.max(sway, Math.abs(a[1] + (b[1] - a[1]) * u - samples[i][1]));
  }
  // The game refuses tracks with more than 24 bridges, so nobody races a ghost there.
  if (track.bridges <= 24) assert.ok(drift < 3 && sway < 2, `${name}: ghost is off by ${drift.toFixed(2)} along, ${sway.toFixed(2)} aside`);
  console.log(name.padEnd(9), `${Math.round(track.length)}u`, `${time.toFixed(2)}s`, `off ${offTime.toFixed(1)}s`, `bridges ${track.bridges}`, `maxH ${Math.max(...track.h).toFixed(1)}`, `minR ${(1 / Math.max(...track.k)).toFixed(1)}`, `link ${packed.length}`, `ghost ±${drift.toFixed(2)}/${sway.toFixed(2)}`);
}
for (const bad of ['', 'x'.repeat(300), '../../etc', 'AUg' + 'A'.repeat(200), '<script>'.repeat(30)]) assert.equal(decode(bad), null);
assert.ok(ROAD_HALF > 0);
console.log('ok');
