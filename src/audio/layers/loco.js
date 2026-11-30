// The unit's own voice: the Vande Bharat is an electric multiple unit, so there are no exhaust beats.
// Under the floors the traction motors whine through their gears, rising with the speed; the inverters
// sing their stepped carrier tones while pulling away; the equipment blowers hum steadily.
import { Vector3 } from 'three/webgpu';
import { LOCO_ANCHORS, DRIVER_RADIUS } from '../../train/consist.js';
import { relate, attenuate, airCutoff, occlusionCutoff, dopplerFactor, ramp } from '../spatial.js';

/** Kept for anything that measured the old exhaust beat: a quarter turn of a wheel. */
export const BEAT = (Math.PI / 2) * DRIVER_RADIUS;

// Gear mesh frequency per metre a second of road speed, and the motors' own magnetic hum.
const GEAR_HZ = 23.5;
const HUM_HZ = 3.9;

export function createLoco(graph, { consist, random }) {
  const { audio, buffers } = graph;
  const bus = graph.buses.loco;

  const pan = graph.panner(bus);
  const tone = graph.filter('lowpass', 5000, 0.6, pan);
  const level = graph.gain(0, tone);

  // ---- traction motors: a gear whine with two overtones, and a low magnetic growl
  const whine = graph.gain(0, level);
  const whineTone = graph.filter('bandpass', 900, 0.9, whine);
  const oscs = [];
  const tonePart = (type, mult, amp, to) => {
    const g = graph.gain(amp, to);
    const o = audio.createOscillator();
    o.type = type;
    o.frequency.value = 50;
    o.connect(g);
    o.start();
    oscs.push({ o, mult });
    return o;
  };
  tonePart('sine', 1, 0.6, whineTone);
  tonePart('triangle', 2.003, 0.22, whineTone);
  tonePart('sine', 3.01, 0.09, whineTone);
  // the gearing never quite runs true: a slow waver of a few cents
  const waver = graph.gain(4);
  graph.loop(buffers.jitter, waver, 1.3, 0.7);
  for (const { o } of oscs) waver.connect(o.detune);

  const growl = graph.gain(0, level);
  const growlTone = graph.filter('lowpass', 420, 0.8, growl);
  const hum = audio.createOscillator();
  hum.type = 'sawtooth';
  hum.connect(growlTone);
  hum.start();

  // ---- the inverters: a carrier that climbs in steps while she pulls away, then settles
  const inverter = graph.gain(0, level);
  const invTone = graph.filter('bandpass', 1500, 4, inverter);
  const carrier = audio.createOscillator();
  carrier.type = 'square';
  carrier.connect(invTone);
  carrier.start();

  // ---- the blowers and the air conditioning: steady broadband air
  const blower = graph.gain(0, level);
  const blowerTone = graph.filter('bandpass', 380, 0.6, blower);
  graph.loop(buffers.hiss, blowerTone, 2.3, 0.5);
  const fans = graph.gain(0, level);
  const fansTone = graph.filter('bandpass', 2600, 0.8, fans);
  graph.loop(buffers.hiss, fansTone, 0.4, 0.8);

  const rel = {};
  const anchor = new Vector3();
  const state = { effort: 0.6, doppler: 1 };
  let wobble = random() * 10;

  function update(S) {
    // Pulling hard when gaining speed or climbing, easing off down grades and into stations.
    let target = 0.55 + S.accel * 0.2 + S.grade * 26 + 0.1 * Math.sin(S.now * 0.083) + 0.06 * Math.sin(S.now * 0.21 + 2);
    if (S.stationNear) target -= 0.4 * S.stationNear;
    if (S.accel < -0.6) target = 0.1;
    target = Math.max(0.08, Math.min(1, target));
    state.effort += (target - state.effort) * (S.fresh ? 1 : 1 - Math.exp(-S.dt / 0.9));
    wobble += S.dt;

    // the motors are spread along the unit; the leading power car is what a trackside ear catches first
    consist.localToWorld(0, LOCO_ANCHORS.chimney[0], 0.8, LOCO_ANCHORS.chimney[2], anchor);
    relate(S.listener, anchor.x, anchor.y, anchor.z, rel);
    const L = S.listener;
    const f = consist.vehicles[0].forward;
    state.doppler = S.interior ? 1 : dopplerFactor(-((f.x * S.v - L.vx) * rel.ux + (f.y * S.v - L.vy) * rel.uy + (f.z * S.v - L.vz) * rel.uz));

    const gain = (S.interior ? 0.32 : attenuate(rel.d, 22, 1.1) * 1.2 + 0.04) * S.hidden[0] * (1 + 0.25 * S.tunnel);
    const cutoff = Math.min(occlusionCutoff(S.hidden[0]), airCutoff(rel.d, rel.front, 48, 900));
    ramp(level.gain, gain, S.now, S.tau);
    ramp(tone.frequency, Math.max(900, cutoff), S.now, S.tau);
    ramp(pan.pan, S.interior ? rel.pan * 0.4 : rel.pan, S.now, S.tau);

    const v = Math.max(0, S.v), d = state.doppler;
    const moving = Math.min(1, v / 2.5);
    const e = state.effort;
    const gear = Math.max(20, v * GEAR_HZ) * d;
    for (const { o, mult } of oscs) ramp(o.frequency, gear * mult, S.now, 0.05);
    ramp(whineTone.frequency, Math.min(4200, gear * 1.4 + 200), S.now, 0.1);
    ramp(whine.gain, moving * (0.05 + 0.13 * e) * (0.7 + 0.3 * Math.min(1, v / 20)), S.now, 0.12);

    ramp(hum.frequency, Math.max(18, v * HUM_HZ * 4) * d, S.now, 0.05);
    ramp(growl.gain, moving * (0.03 + 0.07 * e), S.now, 0.15);

    // Below about 12 m/s the carrier steps up through its modes, each a little higher; then it holds.
    const steps = [560, 690, 830, 990, 1160];
    const mode = Math.min(steps.length - 1, Math.floor(v / 2.6));
    const slide = (v % 2.6) / 2.6;
    const pull = Math.max(0, Math.min(1, (14 - v) / 6)) * moving;
    const f0 = v < 13 ? steps[mode] * (1 + 0.32 * slide) : 1180 + 6 * Math.sin(wobble * 1.3);
    ramp(carrier.frequency, f0 * d, S.now, 0.04);
    ramp(invTone.frequency, f0 * d, S.now, 0.04);
    ramp(inverter.gain, (0.012 + 0.05 * pull) * (0.3 + 0.7 * e), S.now, 0.15);

    ramp(blower.gain, 0.05 + 0.03 * e, S.now, 0.3);
    ramp(fans.gain, 0.018, S.now, 0.3);
  }

  const none = () => {};
  return { update, reset: none, cancel: none, requeue: none, state, get scheduled() { return 0; } };
}
