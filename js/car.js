import { ROAD_HALF, clamp, placeOn } from './track.js';

const TOP_SPEED = 47;
const MAX_OFF = 20;

/**
 * Creates a car standing on the start line.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {object} track Track.
 * @returns {object} Car state.
 */
export function newCar(track) {
  const at = placeOn(track, 0, 0);
  return { x: at.x, z: at.z, y: at.y, heading: at.heading, vx: 0, vz: 0, i: 0, s: 0, lat: 0, slope: 0, steer: 0, speed: 0, slip: 0, off: false, lost: 0, frac: 0 };
}

/**
 * Puts the car back on the middle of the road.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {object} car Car state.
 * @param {object} track Track.
 */
export function putBack(car, track) {
  const at = placeOn(track, car.s, 0);
  Object.assign(car, { x: at.x, z: at.z, heading: at.heading, vx: Math.cos(at.heading) * 8, vz: Math.sin(at.heading) * 8, lat: 0, lost: 0 });
}

/**
 * Advances the car by one fixed step. The throttle is always open.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {object} car Car state.
 * @param {object} track Track.
 * @param {{steer: number, brake: boolean}} input Steering from -1 (left) to 1 (right).
 * @param {number} dt Seconds.
 */
export function stepCar(car, track, input, dt) {
  car.steer += (input.steer - car.steer) * Math.min(1, dt * 9);
  const fx = Math.cos(car.heading), fz = Math.sin(car.heading);
  let along = car.vx * fx + car.vz * fz, side = -car.vx * fz + car.vz * fx;
  const power = 30 * (1 - Math.max(0, along) / TOP_SPEED);
  along += (input.brake ? (along > 0 ? -44 : 0) : power) * dt - car.slope * 14 * dt;
  if (input.brake && along < 0) along = 0;
  if (car.off && along > 15) along -= (along - 15) * 2.6 * dt;
  const drifting = input.brake && Math.abs(input.steer) > 0.2;
  side *= Math.exp(-dt * (car.off ? 3 : drifting ? 2.4 : 7.5));
  car.heading += car.steer * dt * (drifting ? 3.3 : 2.75) * Math.min(1, Math.abs(along) / 11) / (1 + Math.abs(along) / 160);
  car.vx = along * fx - side * fz;
  car.vz = along * fz + side * fx;
  car.x += car.vx * dt;
  car.z += car.vz * dt;
  car.speed = along;
  car.slip = side;

  const { n, p, t, step } = track;
  let best = Infinity, at = car.i;
  for (let o = -6; o <= 8; o++) {
    const i = (car.i + o + n) % n, d = (car.x - p[i][0]) ** 2 + (car.z - p[i][1]) ** 2;
    if (d < best) { best = d; at = i; }
  }
  const dx = car.x - p[at][0], dz = car.z - p[at][1], [tx, tz] = t[at];
  let moved = at - car.i;
  if (moved > n / 2) moved -= n;
  if (moved < -n / 2) moved += n;
  car.i = at;
  const whole = Math.round(car.s / step - car.frac) + moved;
  car.frac = clamp((dx * tx + dz * tz) / step, -0.5, 0.5);
  car.s = (whole + car.frac) * step;
  car.lat = -dx * tz + dz * tx;

  const here = placeOn(track, car.s, 0);
  const wall = here.y > 0.9 ? ROAD_HALF - 0.8 : MAX_OFF;
  if (Math.abs(car.lat) > wall) {
    const sign = Math.sign(car.lat), push = Math.abs(car.lat) - wall;
    car.x += tz * sign * push;
    car.z -= tx * sign * push;
    const out = (-car.vx * tz + car.vz * tx) * sign;
    if (out > 0) { car.vx += tz * sign * out * 1.15; car.vz -= tx * sign * out * 1.15; car.vx *= 0.992; car.vz *= 0.992; }
    car.lat = sign * wall;
  }
  car.off = Math.abs(car.lat) > ROAD_HALF + 0.5;
  car.y = here.y;
  car.slope = here.slope;
  car.lost = car.off ? car.lost + dt : 0;
  if (car.lost > 3) putBack(car, track);
}
