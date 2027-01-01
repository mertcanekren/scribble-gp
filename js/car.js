import { ROAD_HALF, clamp, placeOn } from './track.js';

const TOP_SPEED = 47;
const MAX_OFF = 20;
const SURFACES = {
  asphalt: { top: TOP_SPEED, power: 24, brake: 36, grip: 4.8, driftGrip: 2.1, steer: 2.75, driftSteer: 3.3 },
  dirt: { top: 44, power: 23, brake: 32, grip: 3.1, driftGrip: 1.5, steer: 3.1, driftSteer: 3.6 },
  ice: { top: 46, power: 20, brake: 22, grip: 1.7, driftGrip: 1.15, steer: 2.6, driftSteer: 3.0 },
};

/**
 * Creates a car standing on the start line.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {object} track Track.
 * @returns {object} Car state.
 */
export function newCar(track) {
  const at = placeOn(track, 0, 0);
  return { x: at.x, z: at.z, y: at.y, heading: at.heading, vx: 0, vz: 0, i: 0, s: 0, lat: 0, slope: 0, steer: 0, speed: 0, slip: 0, off: false, lost: 0, frac: 0, straight: 0, boost: false, drift: 0, apex: 0, exitBoost: 0 };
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
  Object.assign(car, { x: at.x, z: at.z, heading: at.heading, vx: Math.cos(at.heading) * 8, vz: Math.sin(at.heading) * 8, lat: 0, lost: 0, drift: 0, apex: 0, exitBoost: 0 });
}

/**
 * Advances the car by one fixed step. The throttle is always open.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param {object} car Car state.
 * @param {object} track Track.
 * @param {{steer: number, brake: boolean}} input Steering from -1 (left) to 1 (right).
 * @param {number} dt Seconds.
 * @param {string} [surface] Track surface: asphalt, dirt, or ice.
 */
export function stepCar(car, track, input, dt, surface = 'asphalt') {
  const surf = SURFACES[surface] || SURFACES.asphalt;
  const steerRate = input.steer === 0 ? 16 : (input.steer * car.steer < 0 ? 18 : 6.5);
  car.steer += (input.steer - car.steer) * Math.min(1, dt * steerRate);
  const curvedSteer = Math.sign(car.steer) * (Math.abs(car.steer) * 0.68 + car.steer * car.steer * 0.32);
  const fx = Math.cos(car.heading), fz = Math.sin(car.heading);
  let along = car.vx * fx + car.vz * fz, side = -car.vx * fz + car.vz * fx;
  const signedK = track.sk ? track.sk[car.i] : 0;
  if (!car.off && Math.abs(signedK) > 0.024 && along > 14) {
    if (car.lat * Math.sign(signedK) > ROAD_HALF * 0.42) {
      car.apex = Math.min(1, car.apex + dt * 2.8);
    } else {
      car.apex = Math.max(0, car.apex - dt * 0.9);
    }
  } else if (!car.off && !input.brake && Math.abs(signedK) <= 0.022) {
    if (car.apex > 0.25) {
      car.exitBoost = Math.max(car.exitBoost, Math.min(0.95, car.apex * 0.95));
      car.apex = 0;
    } else {
      car.apex = Math.max(0, car.apex - dt * 2);
    }
  }
  if (car.off || input.brake) {
    car.exitBoost = 0;
  } else if (car.exitBoost > 0) {
    car.exitBoost = Math.max(0, car.exitBoost - dt);
  }
  const exitActive = car.exitBoost > 0;
  const straightAhead = !car.off && !input.brake && Math.abs(car.steer) < 0.16 && track.k[car.i] < 0.022 && along > 26;
  car.straight = straightAhead ? car.straight + dt : Math.max(0, car.straight - dt * 3);
  car.boost = car.straight > 1.4;
  const top = surf.top + (car.boost ? 7 : exitActive ? 3 : 0);
  const accel = surf.power + (car.boost ? 6 : 0) + (exitActive ? 10 : 0);
  const power = accel * (1 - Math.max(0, along) / top);
  along += (input.brake ? (along > 0 ? -surf.brake : 0) : power) * dt - car.slope * 14 * dt;
  if (input.brake && along < 0) along = 0;
  if (car.off && along > 15) along -= (along - 15) * 2.6 * dt;
  if (track.chicane?.[car.i] && Math.abs(car.lat) > ROAD_HALF - 0.55) along *= Math.max(0.85, 1 - dt * 1.5);
  if (!car.off && along > 22 && input.brake && Math.abs(car.steer) > 0.25) {
    car.drift = Math.sign(car.steer);
  } else if (car.drift !== 0) {
    const keepDrift = !car.off && along > 18 && (input.steer * car.drift > 0 || (input.steer === 0 && Math.abs(car.slip) > 2.2));
    if (!keepDrift) car.drift = 0;
  }
  const drifting = car.drift !== 0 || (input.brake && Math.abs(input.steer) > 0.2);
  const totalBefore = Math.hypot(along, side);
  side *= Math.exp(-dt * (car.off ? 3 : drifting ? surf.driftGrip : surf.grip));
  if (!car.off && !input.brake && along > 0) {
    const lost = Math.max(0, totalBefore - Math.hypot(along, side));
    along += lost * (drifting ? 0.45 : 0.58);
  }
  car.heading += curvedSteer * dt * (drifting ? surf.driftSteer : surf.steer) * Math.min(1, Math.abs(along) / 10) / (1 + Math.abs(along) / 88);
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
