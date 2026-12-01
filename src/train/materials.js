// All train shading. Exterior paint and metal share one material (colour, gloss, firebox glow, lining and
// lettering all come from vertex data). Distant coach windows are ray-traced into an imaginary saloon.
// The real saloon is lit by the sun through its window holes plus light baked per vertex.
import * as THREE from 'three/webgpu';
import {
  Fn, vec2, vec3, vec4, float, attribute, uv, uniform, texture, mix, smoothstep, step, clamp, max, min, abs,
  sign, floor, fract, sin, cos, exp, pow, dot, length, normalize, reflect, fwidth, select, time,
  positionGeometry, normalGeometry, positionWorld, cameraPosition, modelWorldMatrix, modelWorldMatrixInverse,
  faceDirection, transformNormalToView, normalWorld, atan, If, toneMappingExposure, output, luminance,
} from 'three/tsl';
import { FIREHOLE, backheadZ } from './cab.js';
import { COACH, SEAT_ROWS } from './consist.js';

export function createMaterials(ctx, tex) {
  const { atmosphere, textures, g } = ctx;
  const U = atmosphere.uniforms;
  const noise = (p) => texture(textures.noise, p);

  const shared = {
    fire: g(0.7),                       // firebox glow on the outside paint, stronger after dark
    hearth: g(1),                       // the fire itself, as the cab sees it: flickering, the same all day
  };
  /** A uniform each mesh sets through its userData. */
  const per = (key, def) => uniform(def).onObjectUpdate(({ object }) => object.userData[key] ?? def);

  const lamps = per('lamps', 0);        // window and lamp light for this vehicle (dusk or tunnel)
  const skyOpen = per('skyOpen', 1);    // 1 in the open, small inside a tunnel
  const horizon = per('horizon', -1);   // baked skyline tangent toward the sun
  const nameRow = per('nameRow', 0);    // which coach name to letter
  const coachSeed = per('seed', 0);

  const WARM = vec3(1.0, 0.64, 0.31);
  const LED = vec3(1.0, 0.9, 0.74);    // the chair car's ceiling lights: a warm-white LED
  const safe = (v) => select(abs(v).lessThan(1e-4), float(1e-4), v);
  const localCamera = () => modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;

  // ---------------------------------------------------------------- exterior paint, metal, coal
  function paintMaterial() {
    const m = new THREE.MeshPhysicalNodeMaterial();
    m.name = 'train-paint';
    const base = attribute('color', 'vec3');
    const surf = attribute('surf', 'vec4');           // roughness, metalness, glow, clearcoat
    const panel = attribute('panel', 'vec4');         // u, v, half width, half height (metres)
    const tuv = uv();
    const P = positionGeometry;

    const flatFace = step(surf.w, -0.5);              // livery: big flat face that must not mirror the sun
    const coachLining = step(panel.w, -0.0001);       // coach style lining is flagged by a negative half height
    const roofPaint = step(surf.w, -0.1).mul(step(-0.5, surf.w));
    // bands of worn and glossier paint that run the length of a roof, as rain and soot leave it
    const bands = noise(vec2(positionGeometry.x.mul(1.15).add(0.21), positionGeometry.z.mul(0.019))).r;

    // Thin lining drawn as the outline of a rounded rectangle, box-filtered so it never crawls.
    const lining = Fn(() => {
      const hw = abs(panel.z), hh = abs(panel.w);
      const on = step(0.001, hw);
      const rad = min(float(0.055), min(hw, hh).mul(0.45));
      const q = abs(panel.xy).sub(vec2(hw, hh)).add(rad);
      const d = length(max(q, vec2(0, 0))).add(min(max(q.x, q.y), 0)).sub(rad).toVar();
      const aa = max(fwidth(d), 1e-5).toVar();
      const band = (at, w) => clamp(min(at.add(aa.mul(0.5)), w * 0.5).sub(max(at.sub(aa.mul(0.5)), -w * 0.5)).div(aa), 0, 1);
      const coach = panel.w.lessThan(0);
      const gold = select(coach, max(band(d, 0.0115), band(d.add(0.028), 0.0048)), band(d, 0.0125));
      const edge = select(coach, float(0), clamp(d.sub(0.013).div(aa).add(0.5), 0, 1));
      return vec2(gold.mul(on), edge.mul(on));
    })();

    const decal = texture(tex.decals.texture, vec2(tuv.x.sub(step(1.5, tuv.x).mul(2)), tuv.y.sub(step(1.5, tuv.x).mul(nameRow))));
    const mark = decal.a.mul(step(0, tuv.x));

    const grime = noise(vec2(P.z.mul(0.23).add(P.x.mul(0.13)), P.y.mul(0.43).add(P.x.mul(0.31))));
    const streak = noise(vec2(P.z.mul(1.25).add(P.x.mul(0.83)), P.y.mul(0.085)));

    // Service dirt: brown ballast dust and oil thrown up low down, soot settling on top of engine and tender.
    const speck = noise(vec2(P.z.mul(2.9).add(P.x.mul(1.7)), P.y.mul(3.3).add(P.x.mul(0.9)))).b;
    // Modern stock (the Vande Bharat flags it with a tiny negative panel height) is washed: far less dirt.
    const clean = step(panel.w, -0.0001).mul(step(-0.001, panel.w));
    const roadDust = smoothstep(1.75, 0.35, P.y).mul(grime.r.mul(0.9).add(speck.mul(0.6))).mul(surf.y.mul(0.6).oneMinus()).mul(clean.mul(-0.8).add(1)).clamp(0, 1);
    const soot = smoothstep(2.9, 3.58, P.y).mul(smoothstep(0.22, 0.72, grime.g.add(speck.mul(0.4)))).mul(surf.y.mul(0.6).oneMinus());
    // oil and wet ash run down from every joint and filler and are never quite wiped off
    const where = smoothstep(0.42, 0.72, grime.r);
    const oil = smoothstep(0.54, 0.78, streak.g.mul(0.42).add(grime.b.mul(0.66))).mul(where).mul(surf.y.mul(0.8).oneMinus()).mul(coachLining.mul(0.65).oneMinus());

    // Whatever carries no lettering has its baked occlusion in uv.y: the underframes and running gear.
    const occluded = mix(clamp(tuv.y, 0, 1), float(1), step(0, tuv.x));
    // Rivets, spokes, springs and beads turn through every angle inside one pixel. There the gloss has to
    // give way, or it sparkles on one frame and not the next.
    const busy = length(fwidth(normalWorld));

    const albedo = Fn(() => {
      const c = base.mul(grime.g.sub(0.5).mul(0.42).add(streak.b.sub(0.5).mul(where.mul(0.15).add(0.06))).mul(surf.y.mul(0.85).oneMinus()).mul(clean.mul(-0.7).add(1)).add(1)).toVar();
      c.assign(mix(c, vec3(0.006, 0.006, 0.006), lining.y));
      // The engine's lining is quiet ochre paint; the coaches carry gold leaf.
      c.assign(mix(c, mix(vec3(0.24, 0.12, 0.027), vec3(0.72, 0.36, 0.055), coachLining), lining.x));
      c.assign(mix(c, decal.rgb, mark));
      c.assign(mix(c, vec3(0.0055, 0.0042, 0.0028), oil.mul(0.36).mul(clean.oneMinus())));
      c.assign(mix(c, vec3(0.05, 0.033, 0.019), roadDust.mul(0.58)));
      c.assign(mix(c, vec3(0.0052, 0.005, 0.0048), soot.mul(0.66).mul(coachLining.oneMinus())));
      return c.mul(occluded);
    })();

    m.colorNode = albedo;
    // blotches of dull and polished paint, finer on the black work
    const patchy = speck.sub(0.5).mul(0.13).mul(surf.y.mul(0.8).oneMinus());
    const rough = clamp(surf.x.add(grime.r.sub(0.5).mul(0.24).add(streak.g.sub(0.5).mul(0.08)).mul(surf.y.mul(0.8).oneMinus()))
      .add(patchy).add(roadDust.mul(0.3)).add(soot.mul(0.24)).sub(oil.mul(0.07)).add(bands.sub(0.5).mul(0.55).mul(roofPaint))
      .add(smoothstep(0.16, 1.05, busy).mul(0.4)), 0.05, 1).toVar();
    m.roughnessNode = mix(rough, mix(mix(float(0.42), float(0.34), coachLining), rough, flatFace), max(lining.x, mark));
    const liningMetal = mix(mix(float(0.22), float(0.55), coachLining), float(0.04), flatFace);
    const metal = mix(mix(surf.y, liningMetal, lining.x), mix(float(0.4), float(0.03), flatFace), mark).toVar();
    m.metalnessNode = metal;
    const eyeRay = reflect(normalize(positionWorld.sub(cameraPosition)), normalWorld);
    const skyward = smoothstep(-0.08, 0.34, eyeRay.y);
    // Faces square to the line (cab front, tank back, coach ends) get a softer lacquer for the same reason.
    const endFace = smoothstep(0.93, 0.985, abs(normalGeometry.z));
    const coat = max(surf.w, 0).mul(lining.x.oneMinus()).mul(grime.b.mul(0.35).add(0.72)).mul(skyward.mul(0.76).add(0.24))
      .mul(endFace.mul(0.65).oneMinus()).mul(roadDust.oneMinus()).mul(soot.mul(0.7).oneMinus())
      .mul(smoothstep(0.14, 0.72, busy).oneMinus()).mul(occluded);
    m.clearcoatNode = coat;
    m.clearcoatRoughnessNode = float(0.085).add(streak.r.mul(0.09)).add(endFace.mul(0.22));
    m.specularIntensityNode = mix(mix(skyward.mul(0.3).add(0.1), float(1), clamp(metal.mul(2).add(lining.x), 0, 1)), float(0.3), flatFace);

    /**
     * What the built-in lights cannot give dark paint: the edge light of a low sun behind the train, the
     * bright band of horizon sky along the flanks, the sunlit fields thrown back up from below, and after
     * sunset the blue of the sky on everything the lamps do not reach.
     */
    const outdoorLight = Fn(() => {
      const N = normalize(normalWorld).toVar();
      const V = normalize(cameraPosition.sub(positionWorld)).toVar();
      const nv = clamp(dot(N, V), 0, 1).toVar();
      const R = reflect(V.negate(), N).toVar();
      const L = normalize(U.sunDir).toVar();
      const sun = U.sunColor.mul(U.sunIntensity).mul(U.sunVisible).mul(ctx.horizonVisibility(horizon, atmosphere)).mul(skyOpen).toVar();
      // a vehicle still partly in a bore sees much less sky than it will outside (and the eye is wide open)
      const exposed = skyOpen.mul(skyOpen).mul(skyOpen);

      // Rim: only where the eye looks toward the sun, on edges that turn toward it. Never on undersides.
      const into = smoothstep(-0.05, 0.85, dot(V.negate(), L));
      const turned = smoothstep(-0.32, 0.4, dot(N, L));
      // wide enough to hold several pixels on a round boiler seen from fifty metres, so it stays unbroken
      const edge = pow(nv.oneMinus(), 2.2).mul(smoothstep(0.62, 0.12, nv));
      const upward = smoothstep(-0.45, 0.35, N.y);
      // broken along the length by the same grime that breaks the gloss, so it never looks like an outline
      const wear = streak.r.mul(0.42).add(0.8);
      // Rivets and bolt heads turn through every angle inside one pixel and would sparkle: no rim on those.
      const turn1 = length(fwidth(N));
      // A rim wraps a rounded form: boiler, dome, chimney, roofs. It is kept off anything tightly curved
      // (beads, bevels, rods, spokes: more than a radian in about 5 cm), off dead flat faces (a 2 cm ledge
      // seen edge on would light up as a row of dots that crawl), and off whatever is under the footplate.
      const curl = turn1.div(max(length(fwidth(positionWorld)), 1e-5));
      const broad = smoothstep(22, 8, curl).mul(smoothstep(0.03, 0.16, curl)).mul(smoothstep(0.76, 0.99, occluded));
      // The edge keeps its strength down to the horizon (the sun's own intensity drops there while the sky
      // behind it stays bright); it still goes out when the sun sets or a hill or tunnel hides it.
      const rimSun = sun.mul(max(U.sunIntensity, 4.6).div(max(U.sunIntensity, 0.05)));
      const rim = rimSun.mul(into).mul(turned).mul(edge).mul(upward).mul(wear).mul(smoothstep(0.95, 0.3, turn1).mul(0.92).add(0.08)).mul(broad)
        // a flat plate seen at a shallow angle would light up all over, which is a wash and not a rim
        .mul(metal.mul(0.5).add(0.62)).mul(mix(float(1), float(0.06), flatFace)).mul(exposed)
        .mul(mix(float(1), smoothstep(0.34, 0.66, bands).mul(0.62).add(0.12), roofPaint));

      const night = smoothstep(0.4, 0.95, U.lamps).mul(skyOpen).toVar();

      // Horizon band and ground, seen in the gloss. A broken far skyline keeps the band from looking ruled.
      // (a level face would pick up the whole bright band at once and turn into a glowing strip)
      const gloss = clamp(max(surf.w.mul(0.9), metal.mul(0.55)).add(0.22), 0, 1)
        .mul(rough.mul(0.75).oneMinus()).mul(flatFace.mul(0.9).oneMinus()).mul(smoothstep(0.99, 0.86, N.y).mul(0.8).add(0.2)).toVar();
      const fres = pow(nv.oneMinus(), 5).mul(0.92).add(0.08).toVar();
      const turn = R.x.div(abs(R.z).add(abs(R.x)).add(1e-4)).add(sign(R.z).mul(0.7));
      const skyline = noise(vec2(turn.mul(0.9), 0.37)).g.sub(0.5).mul(0.05);
      const ry = R.y.sub(skyline);
      const bell = (at, width) => { const d = ry.sub(at).div(width); return exp(d.mul(d).negate()); };
      const band = bell(0.19, 0.095).mul(1.7).add(bell(0.55, 0.3).mul(0.3));
      const toward = clamp(dot(normalize(R.xz.add(vec2(1e-4, 0))), normalize(L.xz.add(vec2(1e-4, 0)))).mul(0.5).add(0.5), 0, 1);
      const bandColour = mix(U.horizonAway, U.horizonSun, pow(toward, 3)).mul(0.7).add(U.mid.mul(0.3));
      const reflected = bandColour.mul(band).mul(exposed).toVar();
      const field = vec3(0.6, 0.42, 0.16).mul(sun).mul(0.075).mul(exposed).add(U.groundBounce.mul(0.35).mul(exposed)).toVar();
      reflected.addAssign(field.mul(smoothstep(0.1, -0.36, ry)).mul(2.3));
      const tintMetal = mix(vec3(1, 1, 1), albedo.mul(1.4), metal);
      const calm = smoothstep(0.18, 0.85, length(fwidth(N))).mul(0.85).oneMinus().toVar();
      const sheen = reflected.mul(gloss).mul(fres.mul(0.55).add(0.035)).mul(tintMetal).mul(metal.mul(night).mul(-0.75).add(1)).mul(calm);
      // diffuse bounce onto whatever faces the ground
      const bounce = albedo.mul(field).mul(max(N.y.negate().add(0.25), 0)).mul(1.3);

      // Blue hour: a cool fill from above and a cold edge along the boiler and roofs.
      const blue = U.mid.mul(0.65).add(U.zenith.mul(0.35)).toVar();
      const up01 = N.y.mul(0.5).add(0.5);
      const fill = albedo.mul(blue).mul(up01.mul(2.4).add(0.5))
        .add(blue.mul(up01.mul(up01).mul(0.03).add(pow(nv.oneMinus(), 3).mul(max(N.y, 0).mul(0.34).add(0.05)))))
        .mul(night).mul(flatFace.mul(0.5).oneMinus()).mul(metal.mul(-0.82).add(1));
      // Bare steel (rods, tyres, motion) keeps a bright turned edge from the open sky even on the shadow side.
      const bright = smoothstep(0.55, 0.9, metal).mul(pow(nv.oneMinus(), 2)).mul(upward.mul(0.8).add(0.2)).mul(night.mul(-0.88).add(1)).mul(calm);
      return rim.mul(1.7).add(sheen).add(bounce).add(fill).add(bandColour.mul(albedo).mul(bright).mul(skyOpen).mul(0.42))
        .mul(occluded.mul(occluded));
    });

    m.emissiveNode = Fn(() => {
      const glow = surf.z;
      const flame = noise(vec2(P.x.mul(1.9).add(time.mul(0.31)), P.y.mul(2.6).sub(time.mul(0.9)))).g;
      const fireColour = vec3(1.0, 0.34, 0.055);
      const coals = fireColour.mul(glow.mul(0.5)).mul(smoothstep(0.2, 0.8, flame).mul(1.5).add(0.25));
      const washed = albedo.mul(3.2).add(0.012).mul(fireColour).mul(max(glow, 0));
      const fire = select(glow.greaterThan(3), coals, washed).mul(shared.fire).mul(step(0, glow));
      // Negative glow marks surfaces that catch spill from a lamp after dark.
      const spill = albedo.mul(1.7).add(0.03).mul(WARM).mul(max(glow.negate(), 0)).mul(lamps);
      return fire.add(spill).add(outdoorLight());
    })();
    {
      const R = reflect(normalize(positionWorld.sub(cameraPosition)), normalWorld);
      const turn = R.x.div(abs(R.z).add(abs(R.x)).add(1e-4)).add(sign(R.z).mul(0.7));
      const trees = noise(vec2(turn.mul(0.9), 0.37)).g.mul(0.16).add(noise(vec2(turn.mul(3.3), 0.71)).b.mul(0.07)).sub(0.08);
      const horizonLine = smoothstep(trees.sub(0.045), trees.add(0.045), R.y);
      const mirror = clamp(surf.y.mul(1.1), 0, 1);
      m.aoNode = skyOpen.mul(lamps.mul(0.75).add(1)).mul(mix(float(1), mix(float(0.36), float(1.15), horizonLine), mirror)).mul(occluded);
    }
    // Nothing smaller than a pixel may flare: as soon as the normal turns appreciably within one, the
    // finished colour is held under the level at which it would bloom (1.35), and lower still where it
    // turns right round, so a bead or an edge cannot twinkle from one frame to the next.
    {
      const cap = mix(mix(float(40), float(1.15), smoothstep(0.07, 0.19, busy)), float(0.6), smoothstep(0.19, 0.7, busy));
      const level = max(luminance(output.rgb), 1e-4);
      m.outputNode = vec4(output.rgb.mul(min(float(1), cap.div(level))), output.a);
    }
    m.userData.horizonNode = ctx.horizonVisibility(horizon, atmosphere);
    return m;
  }

  // ---------------------------------------------------------------- the footplate, lit by its own fire
  // Everything inside the cab. The outside paint's sky sheen, rim and field bounce would turn it into a
  // lit display case, so it has none: only the sun where the shadow map lets it in, a little sky at the
  // open back and the two doorways, and the fire, which is worked out per pixel and dies off quickly.
  function cabMaterial() {
    const m = new THREE.MeshStandardNodeMaterial();
    m.name = 'train-cab';
    const tint = attribute('color', 'vec3');
    const cm = attribute('cm', 'vec4');               // roughness, metalness, flame, openness
    const tuv = uv();
    const P = positionGeometry;
    const broad = noise(vec2(P.x.mul(0.83).add(P.z.mul(0.51)), P.y.mul(0.9).add(P.z.mul(0.27))));
    const fine = noise(vec2(P.x.mul(2.3).sub(P.z.mul(1.3)), P.y.mul(2.1).add(P.z.mul(0.9))));
    const run = noise(vec2(P.x.mul(1.9).add(P.z.mul(1.7)), P.y.mul(0.23)));
    const mark = step(0, tuv.x);                      // a gauge face
    const hot = vec3(FIREHOLE.x, FIREHOLE.y, backheadZ(FIREHOLE.x, FIREHOLE.y) - 0.055);

    const soot = smoothstep(0.34, 0.76, broad.g.add(run.g.sub(0.5).mul(0.55)).add(P.y.sub(2.45).mul(0.16)));
    const albedo = Fn(() => {
      const c = tint.mul(fine.b.mul(0.95).add(0.52)).mul(broad.r.mul(0.5).add(0.75)).toVar();
      // brown heat scale on the iron round the firehole
      const scale = smoothstep(0.58, 0.2, length(P.sub(hot))).mul(smoothstep(0.3, 0.7, fine.r));
      c.assign(mix(c, vec3(0.032, 0.0125, 0.0058), scale.mul(0.75)));
      c.assign(mix(c, vec3(0.0038, 0.0033, 0.0028), soot.mul(0.6).mul(cm.y.mul(0.35).oneMinus())));
      const dial = texture(tex.decals.texture, tuv);
      c.assign(mix(c, dial.rgb.mul(0.2), mark.mul(dial.a)));
      return c;
    })();
    const rough = clamp(cm.x.add(fine.g.sub(0.5).mul(0.34)).add(broad.b.sub(0.5).mul(0.2)).add(soot.mul(0.2)), 0.24, 1);
    const metal = cm.y.mul(soot.mul(0.55).oneMinus());
    m.colorNode = albedo;
    m.roughnessNode = mix(rough, float(0.2), mark);
    m.metalnessNode = metal;

    // how much sky a point can see: only the open back and the two doorways let any in
    const back = smoothstep(-5.15, -6.5, P.z);
    const door = smoothstep(0.75, 1.3, abs(P.x)).mul(smoothstep(-5.0, -5.8, P.z)).mul(smoothstep(1.7, 2.6, P.y));
    const down = smoothstep(-0.1, -0.7, normalGeometry.y);
    m.aoNode = clamp(back.mul(0.56).add(door.mul(0.36)).add(0.075), 0, 1).mul(mix(float(1), float(0.1), down)).mul(cm.w).mul(skyOpen);

    m.emissiveNode = Fn(() => {
      const n = normalize(normalGeometry).toVar();
      const toEye = normalize(localCamera().sub(P)).toVar();
      const w = hot.sub(P).toVar();
      const d = max(length(w), 0.03).toVar();
      const l = w.div(d).toVar();
      const lit = clamp(dot(n, l).mul(0.8).add(0.2), 0, 1).toVar();
      // the hole throws its light straight back into the cab and a little down on to the boards
      const cone = smoothstep(-0.28, 0.82, dot(l.negate(), normalize(vec3(0, -0.2, -1)))).toVar();
      const reach = float(1).div(pow(d, 2.6).add(0.075)).toVar();
      const thrown = albedo.mul(lit).mul(cone).mul(reach).mul(5.2);
      // what has bounced about once: dim, from every side, dying as fast
      const bounced = albedo.mul(float(0.72).div(d.mul(d).add(0.34)));
      // seen against the fire, the edges of anything in front of it catch the light
      const nv = clamp(dot(n, toEye), 0, 1);
      const edged = albedo.mul(1.4).add(0.0045).mul(pow(nv.oneMinus(), 3)).mul(smoothstep(-0.15, 0.75, dot(toEye.negate(), l)))
        .mul(min(reach, float(2.4))).mul(1.5);
      // warm glints on the sides of pipes, wheels and rivets that face the fire
      const half = normalize(l.add(toEye));
      const gloss = rough.oneMinus();
      const f0 = mix(vec3(0.03), albedo.mul(1.5), metal);
      const glint = f0.mul(pow(max(dot(n, half), 0), gloss.mul(gloss).mul(70).add(5)))
        .mul(cone.mul(0.78).add(0.22)).mul(min(reach, float(5))).mul(lit).mul(gloss.mul(1.1).add(0.25));
      // light spilling past the doors on to the ring and the plate just round it
      const ring = length(P.xy.sub(hot.xy).div(vec2(FIREHOLE.rx + 0.03, FIREHOLE.ry + 0.03)));
      const spill = exp(max(ring.sub(1), 0).mul(-3.4)).mul(step(0.9, ring)).mul(smoothstep(0.16, 0.02, abs(P.z.sub(hot.z))))
        .mul(albedo.mul(1.6).add(0.0022));
      // the updraught of light the deflector throws up the plate above the hole, and on to whoever stands
      // close: from outside this is the warm patch that shows in the doorway
      const rise = P.y.sub(FIREHOLE.y + 0.1);
      const column = exp(P.x.mul(P.x).mul(-2.6)).mul(smoothstep(-5.5, -4.75, P.z)).mul(smoothstep(-0.05, 0.16, rise))
        .mul(float(1).div(rise.mul(rise).mul(8).add(0.4)));
      // mostly an even warm wash (soot and oil take it alike), so no one fitting is picked out in outline
      const up = mix(albedo, vec3(0.026, 0.019, 0.0135), 0.84).mul(U.lamps.mul(1.6).add(5.8)).mul(column).mul(clamp(dot(n, vec3(0, -0.45, -0.89)).add(0.25), 0, 1));
      const warmth = vec3(1.0, 0.36, 0.075);
      const light = thrown.add(bounced).add(glint).add(spill).add(edged).add(up).mul(warmth).mul(shared.hearth).toVar();

      // the fire itself: tongues rising through a white-orange bed, darker toward the edges of the hole
      const tongue = noise(vec2(P.x.mul(1.7).add(time.mul(0.045)), P.y.mul(1.25).sub(time.mul(0.52)))).r;
      const flick = noise(vec2(P.x.mul(1.05).sub(time.mul(0.07)), P.y.mul(0.8).sub(time.mul(0.34)))).g;
      const uvHole = P.xy.sub(vec2(FIREHOLE.x, FIREHOLE.y)).div(vec2(FIREHOLE.rx, FIREHOLE.ry));
      const heat = tongue.mul(0.78).add(flick.mul(0.5)).sub(0.2).add(smoothstep(0.5, -0.85, uvHole.y).mul(0.3))
        .sub(dot(uvHole, uvHole).mul(0.22));
      const blaze = mix(mix(vec3(0.11, 0.012, 0.001), vec3(1.5, 0.33, 0.022), smoothstep(0.2, 0.55, heat)),
        vec3(3.6, 1.45, 0.2), smoothstep(0.6, 0.94, heat)).mul(shared.hearth.mul(0.55).add(0.5));
      // lumps lying in it: black crusts with the glow in their cracks
      const crack = noise(vec2(P.x.mul(5.9).add(P.z.mul(4.1)), P.y.mul(6.7).add(time.mul(0.035)))).a;
      const ember = mix(vec3(2.4, 0.62, 0.05), vec3(0.07, 0.009, 0.001), smoothstep(0.2, 0.62, crack))
        .mul(smoothstep(0.7, -0.6, n.y).mul(0.65).add(0.35)).mul(shared.hearth);
      const own = select(cm.z.greaterThan(1.5), ember, blaze);
      // an eye that has opened in a tunnel must not turn the fire white
      const eye = pow(clamp(toneMappingExposure, 0.9, 6), -0.6);
      return select(cm.z.greaterThan(0.5), own, light).mul(eye);
    })();
    // No sun on anything that faces down in here. The roof is two thin skins: a grazing low sun slips
    // between them in the shadow map and would sprinkle the soot with bright dots that crawl.
    m.userData.horizonNode = ctx.horizonVisibility(horizon, atmosphere)
      .mul(smoothstep(-0.55, -0.2, normalGeometry.y)).mul(smoothstep(3.3, 3.12, P.y));
    return m;
  }

  // ---------------------------------------------------------------- reflections of the countryside in glass
  /** What a window pane or polished panel facing outward reflects: sky, a far tree line, then fields. */
  const outsideReflection = (R) => {
    const turn = R.x.div(abs(R.z).add(abs(R.x)).add(1e-4)).add(sign(R.z).mul(0.7));
    const trees = noise(vec2(turn.mul(0.9), 0.37)).g.mul(0.14).add(noise(vec2(turn.mul(3.3), 0.71)).b.mul(0.06)).sub(0.075);
    const field = U.groundBounce.mul(noise(vec2(turn.mul(0.55), R.y.mul(2.6))).r.mul(0.9).add(0.35));
    const wood = field.mul(0.28).add(U.fogAway.mul(0.045));
    const land = mix(wood, field, smoothstep(0.0, 0.2, R.y.negate()));
    return mix(land, atmosphere.skyReflect(R), smoothstep(trees.sub(0.012), trees.add(0.012), R.y));
  };

  const sunSky = () => U.horizonSun.mul(0.5).add(U.mid.mul(0.4)).add(U.glow.mul(U.glowStrength).mul(0.2));
  const awaySky = () => U.horizonAway.mul(0.45).add(U.mid.mul(0.42)).add(U.zenith.mul(0.13));

  /** The window bay nearest a coach-local z. */
  const bayOf = (z) => floor(z.div(2.1).add(0.5)).mul(2.1);

  // ---------------------------------------------------------------- sunlight through the windows
  // The patches on the seats are computed, not read from a shadow map: for each point, does the ray toward
  // the sun leave through a window opening, past the transom, the toplight bars, the curtains and the
  // pelmet? The sun's own shadow cascades still gate the result, so trees, poles and furniture flicker
  // across it, and it swings as the coach follows the curves.
  // A film key, not a survey: for the windows the sun never lies flatter than this (at golden hour it would
  // skim over every seat) and is swung a little further to the side, so that its slanting window shapes
  // fall across the chair backs, the cloth and the carpet. It still turns with the coach on every curve.
  const KEY_TAN = Math.tan((24 * Math.PI) / 180);
  const KEY_TURN = (12 * Math.PI) / 180;
  const roundBox = (q, half, r) => {
    const d = abs(q).sub(half).add(r);
    return length(max(d, vec2(0, 0))).add(min(max(d.x, d.y), 0)).sub(r);
  };
  const windowSun = Fn(([p]) => {
    const raw = modelWorldMatrixInverse.mul(vec4(U.lightDir, 0)).xyz.toVar();
    // swung toward whichever side of the coach the sun is already on
    const swing = select(raw.x.greaterThanEqual(0), float(1), float(-1)).mul(select(raw.z.greaterThanEqual(0), float(1), float(-1)));
    const cs = float(Math.cos(KEY_TURN)), sn = swing.mul(Math.sin(KEY_TURN));
    const turned = vec2(raw.x.mul(cs).add(raw.z.mul(sn)), raw.z.mul(cs).sub(raw.x.mul(sn))).toVar();
    const dir = normalize(vec3(turned.x, max(raw.y, length(turned).mul(KEY_TAN)), turned.y)).toVar();
    const side = select(dir.x.greaterThanEqual(0), float(1), float(-1)).toVar();
    const sx = max(abs(dir.x), 0.04).toVar();
    const out = p.x.mul(side).toVar();                 // how far toward the sunward wall the point already is
    // where the ray meets the glass
    const t = max(float(1.356).sub(out).div(sx), 0).toVar();
    const q = p.add(dir.mul(t)).toVar();
    const zr = q.z.sub(bayOf(q.z));
    const soft = t.mul(0.0055).add(0.004).toVar();     // the penumbra widens with the distance from the frame
    // the Vande Bharat's wide fixed panes: one rounded opening per bay, no bars, the blinds rolled up
    const pane = roundBox(vec2(zr, q.y.sub(2.51)), vec2(0.75, 0.47), 0.1);
    const open = smoothstep(soft, soft.negate(), pane).mul(step(abs(q.z), 7.1)).toVar();
    // Most surfaces never see a window along this ray, so the rest is only worked out for those that do.
    If(open.greaterThan(0.001), () => {
      // The seat backs, row by row: the ray can cross a couple of them before it reaches the glass.
      const ahead = select(dir.z.greaterThanEqual(0), float(1), float(-1)).toVar();
      const dz = ahead.mul(max(abs(dir.z), 0.05)).toVar();
      const c0 = float(SEAT_ROWS[0] - 0.27), pitch = float(COACH.seatPitch);
      const cell = floor(p.z.sub(c0).div(pitch)).add(max(ahead, 0)).toVar();
      const behindBack = (k) => {
        const n = cell.add(ahead.mul(k));
        const zp = n.mul(pitch).add(c0);
        const tp = zp.sub(p.z).div(dz);
        const h = p.add(dir.mul(tp));
        const inBlock = step(COACH.threeBlock[0] + 0.02, h.x).mul(step(h.x, COACH.threeBlock[1] - 0.02)).add(step(COACH.twoBlock[0] + 0.02, h.x).mul(step(h.x, COACH.twoBlock[1] - 0.02)));
        const inHeight = smoothstep(COACH.floorY + 0.38, COACH.floorY + 0.42, h.y).mul(smoothstep(COACH.floorY + 1.42, COACH.floorY + 1.36, h.y));
        return inBlock.mul(inHeight).mul(step(0.08, tp)).mul(step(tp, t)).mul(step(0, n)).mul(step(n, COACH.seatRows - 1));
      };
      open.mulAssign(behindBack(0).oneMinus().mul(behindBack(1).oneMinus()).mul(behindBack(2).oneMinus()));
    });
    return open;
  });

  /** Radiance seen along a reflected ray inside the saloon (vehicle space). */
  const saloonReflection = Fn(([p, r, rough, level, open, tableDiscs]) => {
    const rx = safe(r.x), ry = safe(r.y), rz = safe(r.z);
    const tx = max(select(rx.greaterThan(0), float(1.31), float(-1.31)).sub(p.x).div(rx), 0);
    const ty = max(select(ry.greaterThan(0), float(3.66), float(1.28)).sub(p.y).div(ry), 0);
    const tz = max(select(rz.greaterThan(0), float(7.55), float(-7.55)).sub(p.z).div(rz), 0);
    const t = min(tx, min(ty, tz)).toVar();
    const h = p.add(r.mul(t)).toVar();
    const blur = rough.mul(t.add(0.15)).mul(0.9).add(0.012);
    const zr = h.z.sub(floor(h.z.div(2.1).add(0.5)).mul(2.1));
    const pane = smoothstep(blur.negate(), blur, float(0.74).sub(abs(zr)))
      .mul(smoothstep(blur.negate(), blur, h.y.sub(2.06)))
      .mul(smoothstep(blur.negate(), blur, float(2.96).sub(h.y)))
      .mul(step(abs(h.z), 7.1));
    const glassSky = mix(awaySky(), sunSky(), step(0, h.x)).mul(open)
      .mul(smoothstep(2.18, 2.62, h.y).mul(0.72).add(0.28));
    const ambient = sunSky().add(awaySky()).mul(0.11).mul(open).add(WARM.mul(level).mul(0.2)).toVar();
    const onSide = step(tx, t.add(1e-3));
    const onCeil = step(ty, t.add(1e-3)).mul(step(0, ry));
    const onFloor = step(ty, t.add(1e-3)).mul(step(ry, 0));
    const wall = vec3(0.42, 0.42, 0.41).mul(ambient);
    const out = mix(wall, glassSky, pane.mul(onSide)).toVar();
    out.assign(mix(out, vec3(0.75, 0.75, 0.73).mul(ambient).mul(1.5), onCeil));
    out.assign(mix(out, vec3(0.07, 0.075, 0.085).mul(ambient), onFloor));
    // The lamps themselves, as soft discs.
    const lampDisc = (at, radius) => {
      const w = at.sub(p);
      const d2 = max(dot(w, w), 0.01);
      const dist = d2.sqrt();
      const theta2 = max(float(1).sub(dot(w.div(dist), r)).mul(2), 0);
      const own = float(radius).div(dist);
      const spread = own.add(rough.mul(0.55));
      return exp(theta2.div(spread.mul(spread)).negate()).mul(own.mul(own).div(spread.mul(spread)));
    };
    const bay = clamp(floor(h.z.div(2.1).add(0.5)), -3, 3).mul(2.1);
    const tableLamp = lampDisc(vec3(sign(rx).mul(1.14), 2.34, bay), 0.085);
    // the LED light lines along the ceiling, seen as a run of soft patches
    const stripZ = clamp(h.z, -7.3, 7.3);
    const strip = lampDisc(vec3(sign(rx).mul(0.62), 3.68, stripZ), 0.1);
    out.addAssign(LED.mul(tableLamp.mul(tableDiscs).add(strip.mul(0.5))).mul(level.mul(3.0).add(0.4)));
    return out;
  });

  // ---------------------------------------------------------------- coach windows seen from outside
  function mappedGlass() {
    const m = new THREE.MeshBasicNodeMaterial();
    m.name = 'train-mapped-glass';
    const info = attribute('gl', 'vec4');             // window centre z, kind, window id, 0
    const colour = Fn(() => {
      const P = positionGeometry;
      const D = normalize(P.sub(localCamera())).toVar();
      const side = sign(P.x).toVar();
      const Dx = safe(D.x), Dy = safe(D.y), Dz = safe(D.z);
      const winZ = info.x, kind = info.y;

      const tf = side.mul(-1.31).sub(P.x).div(Dx);
      const tFar = select(tf.greaterThan(0), tf, float(40)).toVar();
      const tFloor = select(Dy.lessThan(0), float(1.28).sub(P.y).div(Dy), float(40)).toVar();
      const tCeil = select(Dy.greaterThan(0), float(3.66).sub(P.y).div(Dy), float(40)).toVar();
      const te = sign(Dz).mul(7.55).sub(P.z).div(Dz);
      const tEnd = select(te.greaterThan(0), te, float(40)).toVar();
      // The rows of reclining seats: each one an upright plane across both blocks, cushion to headrest.
      const c0 = float(SEAT_ROWS[0] - 0.3), pitch = float(COACH.seatPitch);
      const row0 = floor(P.z.sub(c0).div(pitch)).add(select(Dz.greaterThan(0), float(1), float(0))).toVar();
      const seatAt = (k) => {
        const n = row0.add(sign(Dz).mul(k));
        const zp = n.mul(pitch).add(c0);
        const ts = zp.sub(P.z).div(Dz);
        const h = P.add(D.mul(ts));
        const inBlock = h.x.greaterThan(COACH.threeBlock[0]).and(h.x.lessThan(COACH.threeBlock[1])).or(h.x.greaterThan(COACH.twoBlock[0]).and(h.x.lessThan(COACH.twoBlock[1])));
        const ok = inBlock.and(h.y.lessThan(COACH.floorY + 1.4)).and(h.y.greaterThan(COACH.floorY + 0.36))
          .and(ts.greaterThan(0)).and(n.greaterThanEqual(0)).and(n.lessThanEqual(COACH.seatRows - 1));
        return select(ok, ts, float(40));
      };
      const tSeat = min(seatAt(0), min(seatAt(1), seatAt(2))).toVar();
      const t = min(min(min(tFar, tFloor), min(tCeil, tEnd)), tSeat).toVar();
      const H = P.add(D.mul(t)).toVar();

      // The window id is rounded first: interpolation leaves it a hair uneven across the pane, and the hash
      // magnifies that into a different "random" number on every pixel (speckled windows).
      const rnd = fract(sin(floor(info.z.add(0.5)).mul(12.9898).add(coachSeed.mul(78.233))).mul(43758.5453)).toVar();
      const rnd2 = fract(rnd.mul(61.7)).toVar();
      const dim = select(rnd.lessThan(0.1), float(0.6), rnd2.mul(0.25).add(0.9));
      const lampLight = lamps.mul(dim).toVar();
      // By day the car is darker than the country outside, so the panes read mostly as glass.
      const day = U.mid.mul(0.5).add(U.horizonSun.mul(0.28)).add(U.horizonAway.mul(0.28)).mul(0.3).mul(skyOpen).toVar();
      const light = day.mul(smoothstep(1.35, 2.7, H.y).mul(0.5).add(0.6))
        .add(LED.mul(lampLight).mul(smoothstep(1.3, 3.6, H.y).mul(0.6).add(0.55))).toVar();

      // far wall: light grey panels with their own windows onto the other side of the line
      const zr = H.z.sub(floor(H.z.div(2.1).add(0.5)).mul(2.1));
      const farPane = H.y.greaterThan(2.06).and(H.y.lessThan(2.96)).and(abs(zr).lessThan(0.73)).and(abs(H.z).lessThan(7.1));
      const ridge = noise(vec2(H.z.mul(0.011).add(D.z.mul(0.4)), 0.43)).r.mul(0.07).sub(0.012);
      const skyBeyond = mix(mix(U.horizonAway, U.horizonSun, step(0, side.negate())), U.mid, smoothstep(0.0, 0.32, D.y));
      const landBeyond = mix(U.fogAway.mul(0.34), U.groundBounce.mul(0.75), smoothstep(-0.02, -0.2, D.y));
      const beyond = mix(landBeyond, skyBeyond, smoothstep(ridge.sub(0.006), ridge.add(0.006), D.y)).mul(skyOpen).mul(0.55);
      const gasket = abs(zr).greaterThan(0.71).or(H.y.lessThan(2.08)).or(H.y.greaterThan(2.94));
      const farWall = select(H.y.lessThan(1.42), vec3(0.2, 0.21, 0.23), vec3(0.42, 0.42, 0.41)).mul(light);
      const farColour = select(farPane, select(gasket, vec3(0.03, 0.03, 0.035).mul(light), beyond), farWall);

      // a seat: the blue moquette seen from in front, the grey shell from behind; the headrest a shade lighter
      const fromFront = Dz.lessThan(0);
      const headrest = H.y.greaterThan(COACH.floorY + 1.18);
      const moquette = select(headrest, vec3(0.05, 0.085, 0.24), vec3(0.03, 0.06, 0.19))
        .mul(smoothstep(COACH.floorY + 0.4, COACH.floorY + 1.3, H.y).mul(0.4).add(0.7));
      const shell = select(H.y.greaterThan(COACH.floorY + 0.98).and(H.y.lessThan(COACH.floorY + 1.2)), vec3(0.09, 0.095, 0.1), vec3(0.16, 0.17, 0.18));
      // the gaps between seats in a block
      const blockX = select(H.x.lessThan(0.2), H.x.sub(COACH.threeBlock[0]), H.x.sub(COACH.twoBlock[0]));
      const fx = fract(blockX.div(COACH.seatWidth));
      const seam = smoothstep(0.025, 0.006, min(fx, fx.oneMinus()).mul(COACH.seatWidth));
      const seatColour = select(fromFront, moquette, shell).mul(seam.mul(-0.6).add(1)).mul(light);

      const out = farColour.toVar();
      out.assign(select(tEnd.lessThanEqual(t), vec3(0.4, 0.4, 0.39).mul(light), out));
      out.assign(select(tSeat.lessThanEqual(t), seatColour, out));
      out.assign(select(tFloor.lessThanEqual(t), vec3(0.08, 0.085, 0.095).mul(light), out));
      const ledLine = smoothstep(0.09, 0.05, abs(abs(H.x).sub(0.62)));
      const ceiling = vec3(0.74, 0.74, 0.72).mul(light).mul(1.4).add(LED.mul(ledLine).mul(lampLight.mul(2.2).add(0.25)));
      out.assign(select(tCeil.lessThanEqual(t), ceiling, out));

      const sunLocal = normalize(modelWorldMatrixInverse.mul(vec4(U.sunDir, 0)).xyz);
      const toWall = side.mul(1.37).sub(H.x).div(safe(sunLocal.x));
      const entry = H.add(sunLocal.mul(toWall));
      const entryZ = entry.z.sub(floor(entry.z.div(2.1).add(0.5)).mul(2.1));
      const sunIn = smoothstep(0.02, 0.1, sunLocal.x.mul(side)).mul(step(0, toWall))
        .mul(smoothstep(2.05, 2.08, entry.y)).mul(smoothstep(2.97, 2.94, entry.y))
        .mul(smoothstep(0.74, 0.71, abs(entryZ))).mul(step(abs(entry.z), 7.1));
      const outlook = tFar.lessThanEqual(t).and(farPane);
      const sunPower = U.sunColor.mul(U.sunIntensity).mul(U.sunVisible).mul(ctx.horizonVisibility(horizon, atmosphere)).mul(skyOpen);
      out.mulAssign(sunPower.mul(sunIn).mul(select(outlook, float(0), float(0.12))).add(1));

      // the luggage racks along each side, with their aluminium edge
      const tRack = float(3.05).sub(P.y).div(Dy);
      const rack = P.add(D.mul(tRack));
      const rackMask = step(0, tRack).mul(step(tRack, t)).mul(step(0.95, abs(rack.x))).mul(step(abs(rack.x), 1.31)).mul(step(abs(rack.z), 7.5));
      const lip = smoothstep(0.03, 0.0, abs(abs(rack.x).sub(0.965)));
      out.assign(mix(out, mix(vec3(0.42, 0.42, 0.41), vec3(0.7, 0.71, 0.72), lip).mul(light.mul(0.85).add(0.02)), rackMask));

      // a few travellers: heads over the seat tops
      const seatZ = winZ.add(select(rnd2.greaterThan(0.5), float(0.45), float(-0.5)));
      const ts = seatZ.sub(P.z).div(Dz);
      const hs = P.add(D.mul(ts));
      const hx = select(hs.x.greaterThan(0.2), abs(hs.x.sub(1.07)), abs(hs.x.add(1.07)));
      const head = length(vec2(hx.div(0.085), hs.y.sub(COACH.floorY + 1.22).div(0.11)));
      const person = smoothstep(1.06, 0.94, head).mul(step(0, ts)).mul(step(ts, t.add(0.4))).mul(step(0.45, rnd));
      const hair = step(COACH.floorY + 1.25, hs.y);
      const figure = mix(vec3(0.3, 0.15, 0.08), vec3(0.02, 0.016, 0.012), hair.mul(select(Dz.lessThan(0), float(0.4), float(1))));
      out.assign(mix(out, figure.mul(light.mul(0.95).add(0.02)), person));

      // After dark every pane glows a clean, slightly warm white.
      const lit = smoothstep(0.3, 0.95, lamps).toVar();
      const high = smoothstep(2.02, 2.95, P.y);
      const paneGlow = vec3(1.0, 0.9, 0.72).mul(dim.mul(dim)).mul(high.mul(0.2).add(0.3));
      out.assign(mix(out, out.mul(0.8).add(paneGlow), lit));

      // reflection on top, with the slight ripple of old glass
      const wob = noise(vec2(P.z.mul(0.31).add(coachSeed), P.y.mul(0.47))).rg.sub(0.5);
      const N = normalize(modelWorldMatrix.mul(vec4(side, wob.y.mul(0.035), wob.x.mul(0.05), 0)).xyz);
      const V = normalize(positionWorld.sub(cameraPosition));
      const R = reflect(V, N).toVar();
      const facing = clamp(abs(dot(V, N)), 0, 1);
      // Seen almost edge on, a lit window still has to read as lit, so the mirroring gives way at dusk.
      const F = min(pow(float(1).sub(facing), 3.4).mul(0.86).add(lamps.mul(0.65).oneMinus().mul(0.17)), mix(float(1), float(0.28), lit))
        .add(step(1.5, kind).mul(lit.oneMinus()).mul(0.07));
      const refl = outsideReflection(R).mul(skyOpen);
      const glint = pow(max(dot(R, U.sunDir), 0), 700).mul(U.sunColor).mul(U.sunVisible).mul(9)
        .mul(ctx.horizonVisibility(horizon, atmosphere)).mul(skyOpen);
      return out.mul(float(1).sub(F)).add(refl.mul(F)).add(glint);
    });
    m.colorNode = vec4(colour(), 1);
    return m;
  }

  // ---------------------------------------------------------------- the camera coach's real panes
  function clearGlass() {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.name = 'train-clear-glass';
    m.forceSinglePass = true;
    const rgba = Fn(() => {
      const P = positionGeometry;
      const D = normalize(P.sub(localCamera())).toVar();
      const side = sign(P.x);
      const fromOutside = D.x.mul(side).lessThan(0);
      const facing = clamp(abs(D.x), 0, 1);
      const rim = pow(float(1).sub(facing), 5);
      const wob = noise(vec2(P.z.mul(0.31), P.y.mul(0.47))).rg.sub(0.5);
      const N = normalize(modelWorldMatrix.mul(vec4(side, wob.y.mul(0.03), wob.x.mul(0.045), 0)).xyz);
      const V = normalize(positionWorld.sub(cameraPosition));
      const outer = outsideReflection(reflect(V, N)).mul(skyOpen);
      const R = vec3(D.x.negate(), D.y.add(wob.y.mul(0.004)), D.z).toVar();
      const inner = saloonReflection(P, R, float(0.015), max(lamps, 0.1), skyOpen, float(0));

      // Seen from inside: a faint image of the room, a soft band of glare, and the dust and smoke grime
      // that gathers in the corners of every carriage window.
      const frame = roundBox(vec2(P.z.sub(bayOf(P.z)), P.y.sub(2.51)), vec2(0.75, 0.47), 0.11);
      const blot = noise(vec2(P.z.mul(1.9), P.y.mul(2.7))).g.mul(1.5).mul(noise(vec2(P.z.mul(7.1), P.y.mul(6.3))).b.add(0.45));
      const low = smoothstep(2.46, 2.04, P.y);
      const runs = max(noise(vec2(P.z.mul(0.37).add(P.y.mul(0.11)), P.y.mul(5.4))).b.sub(0.55), 0).mul(low).mul(0.5);
      const grime = clamp(smoothstep(-0.19, 0.005, frame).mul(blot).mul(low.mul(0.9).add(0.55)).add(runs), 0, 1);
      const sweep = noise(vec2(P.z.mul(0.52).add(P.y.mul(0.83)), 0.41)).r;
      const glare = smoothstep(0.5, 0.64, sweep).mul(smoothstep(0.8, 0.64, sweep));
      const sunLocal = normalize(modelWorldMatrixInverse.mul(vec4(U.sunDir, 0)).xyz);
      const veil = pow(max(dot(D, sunLocal), 0), 5).mul(U.sunVisible).mul(skyOpen);
      const dustColour = sunSky().mul(0.3).mul(skyOpen).add(U.sunColor.mul(veil).mul(0.5)).add(WARM.mul(lamps).mul(0.035));
      const dustAlpha = grime.mul(0.2).add(veil.mul(0.035));
      const sheenColour = sunSky().add(awaySky()).mul(0.55).mul(skyOpen).add(WARM.mul(lamps).mul(0.06));
      const sheenAlpha = glare.mul(0.028);
      const mirrorAlpha = rim.mul(0.55).add(0.042).add(noise(vec2(P.z.mul(0.9), P.y.mul(1.7))).g.mul(0.012));

      // The table lamps stand just inside the glass, so each shows again in it as a faint, shaped twin.
      const twin = (x) => {
        const tl = float(x).sub(P.x).div(safe(R.x));
        const h = P.add(R.mul(tl));
        const dz = h.z.sub(clamp(floor(h.z.div(2.1).add(0.5)), -3, 3).mul(2.1));
        const dy = h.y.sub(2.321);
        const soft = abs(tl).mul(0.0022).add(0.0028);
        const bar = (cy, halfH, halfW) => smoothstep(soft, soft.negate(), abs(dy.sub(cy)).sub(halfH))
          .mul(smoothstep(soft, soft.negate(), abs(dz).sub(halfW)));
        const halfWidth = mix(float(0.112), float(0.054), clamp(dy.add(0.07).div(0.14), 0, 1));
        const body = smoothstep(soft, soft.negate(), abs(dz).sub(halfWidth)).mul(smoothstep(soft, soft.negate(), abs(dy).sub(0.07)));
        const bulb = exp(length(vec2(dz, dy.add(0.02).mul(1.25))).mul(-30));
        const silkLight = body.mul(sin(dz.div(halfWidth).mul(17)).mul(0.2).add(0.8)).mul(float(0.62).sub(dy.mul(2.4))).mul(0.72).add(body.mul(bulb).mul(1.1));
        const wires = bar(0.068, 0.0045, 0.058).mul(0.75).add(bar(-0.072, 0.005, 0.117)).mul(1.25);
        const fringe = bar(-0.09, 0.014, 0.112).mul(step(0.5, fract(dz.mul(58)))).mul(0.75);
        const stem = bar(-0.19, 0.12, 0.008).add(bar(-0.215, 0.022, 0.024)).add(bar(-0.292, 0.008, 0.07)).mul(0.95);
        const glow = exp(length(vec2(dz, dy.add(0.03))).mul(-12)).mul(0.14);
        return silkLight.add(wires).add(fringe).add(stem).add(glow).mul(step(0, tl)).mul(step(abs(h.z), 7.1));
      };
      const twins = twin(1.16).add(twin(-1.16).mul(0.26));
      const evening = smoothstep(0.4, 0.95, lamps).mul(skyOpen);
      const silk = vec3(1.0, 0.58, 0.21).mul(max(lamps, 0.15).mul(1.5).add(0.2));
      const twinAlpha = twins.mul(0);   // (no table lamps in the chair car)
      // after dark the whole lit saloon stands faintly in the pane, not just the brightest things in it
      const roomAlpha = evening.mul(0.062);
      const blueAlpha = evening.mul(0.2);
      const blue = U.mid.mul(0.5).add(U.zenith.mul(0.5)).mul(0.62);

      const total = clamp(mirrorAlpha.add(dustAlpha).add(sheenAlpha).add(twinAlpha).add(roomAlpha).add(blueAlpha), 0, 0.9).toVar();
      const mixed = inner.mul(mirrorAlpha.add(roomAlpha)).add(dustColour.mul(dustAlpha)).add(sheenColour.mul(sheenAlpha)).add(silk.mul(twinAlpha))
        .add(blue.mul(blueAlpha))
        .div(max(total, 1e-3));
      return vec4(select(fromOutside, outer, mixed), select(fromOutside, rim.mul(0.86).add(0.13), total));
    });
    m.colorNode = rgba();
    return m;
  }

  // ---------------------------------------------------------------- the saloon
  const bake = attribute('bake', 'vec4');             // occlusion, sunward skylight, lamplight, leeward skylight
  const tint = attribute('color', 'vec3');
  const sr = attribute('sr', 'vec2');                 // roughness, reflectance at normal incidence
  const level = max(lamps, 0.16);                     // table lamps are never quite off
  const lampSpread = max(lamps, 0.07);                // but by day they hardly light the room

  const sunPower = () => U.sunColor.mul(U.sunIntensity).mul(U.sunVisible).mul(ctx.horizonVisibility(horizon, atmosphere)).mul(skyOpen);
  const afterDark = () => smoothstep(0.35, 0.9, lamps);

  /** Light that reaches a surface other than straight from the sun. */
  const indirect = () => {
    const sunSide = sunSky().mul(bake.y).mul(2.1);
    const lee = awaySky().mul(bake.w).mul(2.1);
    const lamp = LED.mul(bake.z).mul(lampSpread).mul(0.5).mul(afterDark().mul(-0.79).add(1));
    const bounce = sunPower().mul(vec3(1.0, 0.62, 0.46)).mul(0.021);
    const fill = sunSky().add(awaySky()).mul(0.045).mul(skyOpen).add(vec3(0.012, 0.008, 0.006).mul(afterDark().mul(-0.55).add(1)));
    // after dark the evening sky adds little to a lamp-lit room, or it would drown the pools under the lamps
    return sunSide.add(lee).mul(skyOpen).mul(afterDark().mul(-0.52).add(1)).add(bounce).add(fill).mul(bake.x.mul(0.75).add(0.25))
      .add(lamp.mul(bake.x.mul(0.5).add(0.5)));
  };

  /** After dark: the two LED light lines along the ceiling, thrown down over the seats. */
  const lampPool = (P, n) => {
    const one = (x) => {
      const w = vec3(x, 3.62, P.z).sub(P);
      const d2 = dot(w, w);
      const l = w.div(d2.add(1e-4).sqrt());
      const turned = clamp(dot(n, l).mul(0.6).add(0.4), 0, 1);
      return turned.mul(0.55).div(d2.mul(1.2).add(0.35));
    };
    return one(0.62).add(one(-0.62));
  };

  const threads = noise(vec2(positionGeometry.x.add(positionGeometry.z).mul(11), positionGeometry.y.add(positionGeometry.z.mul(0.45)).mul(11))).b;
  const pile = noise(vec2(positionGeometry.z.add(positionGeometry.x.mul(0.8)).mul(2.4), positionGeometry.y.mul(3.1))).g;
  const grain = clamp(threads.mul(0.9).add(pile.mul(1.1)).sub(0.02), 0.35, 1.6);

  /**
   * sun: { gain, add } is how a surface answers inside a window-shaped patch: its own colour multiplied,
   * plus a little of the sun's colour caught on the pile or weave, which is what turns crimson to salmon.
   */
  function saloonMaterial(name, { albedo, roughness, f0 = null, metal = false, sheen = null, reflections = true, side = THREE.FrontSide, extra = null, shininess = 1, sun = {}, levelLean = 0.42, fill = 1, lampGain = 1 }) {
    const m = sheen ? new THREE.MeshPhysicalNodeMaterial({ side }) : new THREE.MeshStandardNodeMaterial({ side });
    m.name = `saloon-${name}`;
    const { gain = 1, add = null, ref = 0 } = sun;
    const patch = windowSun(positionGeometry);
    const sunUp = patch.mul(U.sunVisible).mul(skyOpen);
    let direct = albedo.mul(sunUp.mul(gain - 1).add(1));
    if (add) {
      // The caught light follows the weave, the colour underneath (button hollows and contact shadows stay
      // in the patch) and the lie of the surface, so a patch never reads as flat paint.
      let caught = vec3(...add).mul(sunUp).mul(grain);
      if (ref) {
        const face = side === THREE.DoubleSide ? normalGeometry.mul(faceDirection) : normalGeometry;
        const toSun = normalize(modelWorldMatrixInverse.mul(vec4(U.sunDir, 0)).xyz);
        const lie = pow(max(dot(normalize(face), toSun), 0), 3).mul(0.8).add(0.5);
        caught = caught.mul(clamp(tint.r.div(ref), 0.08, 1.35)).mul(lie);
      }
      direct = direct.add(caught);
    }
    m.colorNode = direct;
    m.roughnessNode = roughness;
    m.metalnessNode = float(metal ? 1 : 0);
    if (sheen) {
      m.sheenNode = sheen;
      m.sheenRoughnessNode = float(0.34);
    }
    const emissive = Fn(() => {
      const P = positionGeometry;
      const V = normalize(localCamera().sub(P)).toVar();
      const N = side === THREE.DoubleSide ? normalGeometry.mul(faceDirection) : normalGeometry;
      const n = normalize(N).toVar();
      const nv = clamp(dot(n, V), 0, 1).toVar();
      const light = indirect().toVar();
      const out = (metal ? albedo.mul(light).mul(0.17) : albedo.mul(light)).toVar();
      // by day the big windows fill the pile with soft light; after dark only the lamps do
      if (fill !== 1) out.mulAssign(mix(float(fill), float(1), afterDark()));
      if (sheen) {
        // Velvet: the pile catches light at grazing angles.
        out.addAssign(sheen.mul(light).mul(pow(float(1).sub(nv), 2.2).mul(1.5).add(0.04)));
        // and in the sun the pile and the gold piping light up along every turned edge
        out.addAssign(sunPower().mul(patch).mul(pow(float(1).sub(nv), 3)).mul(vec3(1.0, 0.7, 0.5)).mul(0.03));
      }
      if (reflections) {
        const F0 = metal ? albedo : vec3(f0 ?? sr.y);
        const F = F0.add(vec3(1, 1, 1).sub(F0).mul(pow(float(1).sub(nv), 5)).mul(metal ? 1 : 0.8));
        const R = reflect(V.negate(), n);
        const seen = saloonReflection(P, R, roughness, level, skyOpen, float(1));
        out.addAssign(seen.mul(F).mul(bake.x.mul(0.65).add(0.35)).mul(shininess));
      }
      // Sunlit velvet and carpet throw a rosy light back up on to the ceiling and every underside.
      const under = max(n.y.negate(), 0).mul(smoothstep(-1.31, 1.31, P.x).mul(0.55).add(0.45));
      out.addAssign(albedo.mul(sunPower()).mul(vec3(0.9, 0.8, 0.72)).mul(under).mul(0.026));
      // the lamp pools cost nothing by day
      const night = afterDark().toVar();
      If(night.greaterThan(0.001), () => {
        const pool = lampPool(P, n).mul(night).toVar();
        out.addAssign(albedo.mul(LED).mul(pool).mul(metal ? 0.22 : 1.05 * lampGain).mul(bake.x.mul(0.7).add(0.3)));
        if (sheen) out.addAssign(sheen.mul(LED).mul(pool).mul(pow(float(1).sub(nv), 2)).mul(0.5));
      });
      if (extra) out.addAssign(extra);
      return out;
    })();
    m.emissiveNode = emissive;
    m.aoNode = bake.x.mul(0.07).mul(skyOpen);
    // A very low sun barely marks a level table. For the direct light only, level surfaces lean a little
    // toward it, so the window-shaped patches read on cloth and cushions while their shapes stay exact.
    {
      const flip = side === THREE.DoubleSide ? faceDirection : float(1);
      const n = normalGeometry.mul(flip);
      const sunLocal = normalize(modelWorldMatrixInverse.mul(vec4(U.sunDir, 0)).xyz);
      const level = smoothstep(0.55, 0.95, n.y);
      m.normalNode = transformNormalToView(normalize(n.add(sunLocal.mul(level.mul(metal ? 0.16 : levelLean))))).normalize();
    }
    m.userData.horizonNode = ctx.horizonVisibility(horizon, atmosphere).mul(patch).mul(skyOpen);
    return m;
  }

  const P = positionGeometry;
  const woodMap = texture(tex.wood, uv()).rgb.mul(tint);
  const inlayMap = texture(tex.inlay.texture, uv()).rgb.mul(tint);
  const figure = noise(P.zy.mul(1.7).add(P.x.mul(0.9))).g;
  const weave = noise(vec2(P.x.add(P.z).mul(5.3), P.y.add(P.z.mul(0.5)).mul(5.3))).b;
  const nap = noise(vec2(P.z.add(P.x.mul(0.7)).mul(1.9), P.y.mul(1.9).add(P.x))).g;
  const velvetAlbedo = tint.mul(weave.mul(0.5).add(0.75)).mul(nap.mul(0.66).add(0.68));
  const carpetUV = vec2(P.x.div(0.64).add(0.5), P.z.div(0.64));

  const saloon = {
    // Faces that look along the car (window jambs above all) meet the low sun edge on: left glossy, one of
    // them mirrors it into a hard white bar that blooms, so those are satin.
    wood: saloonMaterial('wood', { albedo: woodMap, roughness: max(figure.mul(0.13).add(0.17), smoothstep(0.7, 0.93, abs(normalGeometry.z)).mul(0.62)), f0: 0.05, shininess: 1.15, sun: { gain: 1.8, add: [0.022, 0.008, 0.003] } }),
    inlay: saloonMaterial('inlay', { albedo: inlayMap, roughness: figure.mul(0.1).add(0.15), f0: 0.05, shininess: 1.15, sun: { gain: 1.4, add: [0.01, 0.004, 0.002] } }),
    carpet: saloonMaterial('carpet', { albedo: texture(tex.carpet, carpetUV).rgb.mul(weave.mul(0.4).add(0.8)), roughness: float(1), reflections: false, sun: { gain: 3.4, add: [0.07, 0.042, 0.019] }, fill: 1.35 }),
    velvet: saloonMaterial('velvet', { albedo: velvetAlbedo, roughness: float(0.86), sheen: velvetAlbedo.mul(1.55).add(vec3(0.022, 0.006, 0.009).mul(clamp(tint.r.mul(9).sub(0.5), 0, 1))), reflections: false, sun: { gain: 1.75, add: [0.066, 0.041, 0.024], ref: 0.168 }, fill: 3.4, lampGain: 2.8 }),
    metal: saloonMaterial('metal', { albedo: tint, roughness: sr.x, metal: true }),
    matte: saloonMaterial('matte', { albedo: tint.mul(nap.mul(0.12).add(0.94)), roughness: sr.x, side: THREE.DoubleSide, sun: { gain: 1.5, add: [0.058, 0.033, 0.013], ref: 0.6 }, levelLean: 0.7, fill: 0.74 }),
    art: saloonMaterial('art', { albedo: texture(tex.art.texture, uv()).rgb.mul(tint), roughness: sr.x, side: THREE.DoubleSide, reflections: false, sun: { gain: 1.2 } }),
  };
  // lace needs cut-outs
  saloon.art.maskNode = texture(tex.art.texture, uv()).a.greaterThan(0.5);

  // lamp shades, frosted domes and bulbs: sr.x is how strongly each part glows
  {
    const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.62 });
    m.name = 'saloon-shade';
    const pleat = sin(uv().x.mul(Math.PI * 2 * 30)).mul(0.14).mul(sr.y).add(1);
    m.colorNode = tint.mul(pleat).mul(0.55);
    m.emissiveNode = tint.mul(pleat).mul(sr.x).mul(max(lamps, 0.15).mul(0.62).add(0.09));
    m.aoNode = float(0.12);
    m.userData.horizonNode = ctx.horizonVisibility(horizon, atmosphere);
    saloon.shade = m;
  }
  // wine glasses, tumblers, decanters
  {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    m.name = 'saloon-crystal';
    const rgba = Fn(() => {
      const p = positionGeometry;
      const V = normalize(localCamera().sub(p)).toVar();
      const n = normalize(normalGeometry).toVar();
      const nv = clamp(abs(dot(n, V)), 0, 1);
      const rim = pow(float(1).sub(nv), 2.2);
      const R = reflect(V.negate(), n);
      const seen = saloonReflection(p, R, float(0.03), level, skyOpen, float(1));
      // the two tall bright lines a window and a lamp lay down a round glass
      const flat = normalize(vec2(n.x, n.z).add(vec2(1e-5, 0)));
      const side = normalize(vec2(V.z.negate(), V.x).add(vec2(1e-5, 0)));
      const across = dot(flat, side);
      const lines = smoothstep(0.07, 0.015, abs(across.sub(0.62))).add(smoothstep(0.035, 0.008, abs(across.add(0.78))).mul(0.65))
        .mul(smoothstep(0.75, 0.25, abs(n.y)));
      const edge = smoothstep(0.42, 0.08, nv);
      const shine = sunSky().mul(1.5).add(WARM.mul(level).mul(0.9));
      const amber = sunPower().mul(windowSun(p)).mul(0.06).mul(rim.add(0.15));
      const alpha = clamp(rim.mul(0.66).add(0.075).add(lines.mul(0.7)).add(edge.mul(0.26)), 0, 0.94).toVar();
      const colour = seen.mul(rim.mul(0.8).add(0.3)).add(shine.mul(lines).mul(0.95)).add(sunSky().mul(edge).mul(0.3)).add(amber);
      return vec4(colour, alpha);
    });
    m.colorNode = rgba();
    saloon.crystal = m;
  }

  // shadow stand-ins: drawn into the sun's cascades only (they write nothing in the picture itself)
  const shadowOnly = new THREE.MeshBasicNodeMaterial();
  shadowOnly.name = 'train-shadow-proxy';
  shadowOnly.colorWrite = false;
  shadowOnly.depthWrite = false;
  shadowOnly.shadowSide = THREE.DoubleSide;
  shadowOnly.fog = false;

  // ---------------------------------------------------------------- exterior lamp lenses and halos
  const lens = new THREE.MeshBasicNodeMaterial();
  lens.name = 'train-lens';
    {
    const V = normalize(positionWorld.sub(cameraPosition));
    const nv = clamp(abs(dot(V, normalWorld)), 0, 1);
    const glass = outsideReflection(reflect(V, normalWorld)).mul(pow(float(1).sub(nv), 3).mul(0.75).add(0.1)).mul(skyOpen);
    lens.colorNode = tint.mul(lamps.mul(0.999).add(0.001)).add(glass.mul(lamps.mul(0.85).oneMinus()));
  }

  function haloMaterial() {
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    m.name = 'train-halo';
    m.fog = false;
    const tintU = uniform(new THREE.Color()).onObjectUpdate(({ object }, self) => self.value.copy(object.userData.haloColour));
    const strength = per('halo', 0);
    const r = length(uv().sub(0.5)).mul(2);
    const f = max(exp(r.mul(r).mul(-26)).mul(1.0).add(exp(r.mul(r).mul(-5.5)).mul(0.16)).sub(0.0007), 0);
    m.colorNode = vec4(tintU.mul(f).mul(strength), 1);
    return m;
  }

  return { shared, paint: paintMaterial(), cab: cabMaterial(), mapped: mappedGlass(), clear: clearGlass(), saloon, lens, haloMaterial, shadowOnly };
}
