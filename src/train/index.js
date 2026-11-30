// The train: builds the Vande Bharat unit described by consist.js (a driving car at each end and five
// chair cars), then each frame places it on the line, turns the wheels and runs the lamps and headlight.
import * as THREE from 'three/webgpu';
import { CAMERA_COACH, COACH_WHEEL_RADIUS } from './consist.js';
import { createTrainTextures, COACH_NAMES } from './textures.js';
import { createMaterials } from './materials.js';
import { buildDrivingCar, buildVBCoachBody, buildPantograph } from './vb.js';
import { buildCoach, buildCoachShadow } from './coach.js';
import { buildChairCar } from './chaircar.js';
import { createWindowSpill } from './spill.js';
import { createContactShadow } from './ground.js';
import { occludeBody, occludeWheels, occludeBogie } from './occlusion.js';
import { smoothstep, clamp } from '../core/math.js';

const LOD_NEAR = 34;                       // metres at which the furnished saloon is swapped in

function mergeGlass(a, b) {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(a.attributes)) {
    const x = a.attributes[name], y = b.attributes[name];
    const array = new Float32Array(x.array.length + y.array.length);
    array.set(x.array, 0); array.set(y.array, x.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(array, x.itemSize));
  }
  const offset = a.attributes.position.count;
  const index = Array.from(a.index.array).concat(Array.from(b.index.array, (i) => i + offset));
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
}

export async function create(ctx) {
  const { scene, consist, world, LAYER } = ctx;
  const { track, terrain } = world;
  const textures = createTrainTextures();
  const materials = createMaterials(ctx, textures);

  const states = consist.vehicles.map((v) => ({ lamps: 0, skyOpen: 1, horizon: -1, seed: v.index * 1.37, nameRow: 0 }));
  consist.vehicles.forEach((v) => {
    if (v.type === 'coach') states[v.index].nameRow = (v.index - 1) % COACH_NAMES.length * textures.decals.nameRowV;
  });
  const groups = consist.vehicles.map((v) => {
    const group = new THREE.Group();
    group.name = `train-${v.type}-${v.index}`;
    scene.add(group);
    return group;
  });

  function addMesh(index, geometry, material, { cast = true, receive = true, name = '', order = -3 } = {}) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.renderOrder = order;           // the train is drawn early so it hides what is behind it
    mesh.userData = states[index];
    groups[index].add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- the two driving cars
  const dtc = buildDrivingCar(textures);
  occludeBody(dtc.body, { deck: 1.12, endAt: 10.9 });
  const tailIndex = consist.vehicles.length - 1;
  const glassMaterial = new THREE.MeshPhysicalNodeMaterial({
    color: 0x0b1626, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.38,
    depthWrite: false, side: THREE.DoubleSide, clearcoat: 1, clearcoatRoughness: 0.03,
  });
  glassMaterial.name = 'vb-windscreen';
  const headState = { lamps: 1 }, screenState = { lamps: 1 };
  const tailState = { lamps: 0.6 };    // the tail lamps burn day and night
  const darkState = { lamps: 0 };      // the lamps of the other end, unlit
  for (const [index, turned] of [[0, false], [tailIndex, true]]) {
    const meshes = [
      addMesh(index, dtc.body, materials.paint, { name: 'dtc-body' }),
      addMesh(index, dtc.cab, materials.paint, { name: 'dtc-cab', cast: false }),
      addMesh(index, dtc.windscreen, glassMaterial, { name: 'dtc-windscreen', cast: false, receive: false, order: 2 }),
      addMesh(index, dtc.screens, materials.lens, { name: 'dtc-screens', cast: false, receive: false }),
      // both cars carry headlamps and tail lamps: whichever leads shows white, the other red
      addMesh(index, dtc.headLamps, materials.lens, { name: 'dtc-head-lamps', cast: false, receive: false }),
      addMesh(index, dtc.tailLamps, materials.lens, { name: 'dtc-tail-lamps', cast: false, receive: false }),
    ];
    meshes[3].userData = screenState;
    meshes[4].userData = turned ? darkState : headState;
    meshes[5].userData = turned ? tailState : darkState;
    if (turned) for (const m of meshes) m.rotation.y = Math.PI;
  }
  const pantograph = buildPantograph();

  // ---------------------------------------------------------------- coaches
  const coach = buildCoach(textures);
  coach.body = buildVBCoachBody(textures);
  occludeBody(coach.body, { deck: 1.2, endAt: 10.1 });
  occludeBogie(coach.bogie);
  occludeWheels(coach.wheelset, COACH_WHEEL_RADIUS);
  const allGlass = mergeGlass(coach.saloonGlass, coach.endGlass);
  const coaches = consist.vehicles.filter((v) => v.type === 'coach').map((v) => v.index);
  let nearGlass = null, farGlass = null;
  let nearInterior = true;
  const solidShadow = buildCoachShadow(false), openShadow = buildCoachShadow(true);
  let windowShadow = null, seatedShadow = null;
  for (const index of coaches) {
    addMesh(index, coach.body, materials.paint, { name: 'coach-body', cast: false });
    if (index === 2 || index === 5) addMesh(index, pantograph, materials.paint, { name: 'pantograph' });
    const shadow = addMesh(index, index === CAMERA_COACH ? openShadow : solidShadow, materials.shadowOnly, { name: 'coach-shadow', receive: false, order: 5 });
    if (index === CAMERA_COACH) {
      windowShadow = shadow;
      seatedShadow = addMesh(index, buildCoachShadow('seated'), materials.shadowOnly, { name: 'coach-shadow-seated', receive: false, order: 5 });
      seatedShadow.visible = false;
      addMesh(index, coach.endGlass, materials.mapped, { name: 'coach-end-glass', cast: false });
      // An empty draw is a WebGPU warning, so "hidden" means drawing one zero-area triangle at the front.
      const stub = coach.saloonGlass.clone();
      const glassIndex = Array.from(stub.index.array);
      stub.setIndex([0, 0, 0, ...glassIndex]);
      farGlass = addMesh(index, stub, materials.mapped, { name: 'coach-far-glass', cast: false });
      farGlass.onBeforeRender = (renderer, drawScene, drawCamera) => {
        const sees = nearInterior && drawCamera.layers.isEnabled(LAYER.NO_REFLECT);
        farGlass.geometry.setDrawRange(0, sees ? 3 : Infinity);
      };
      nearGlass = addMesh(index, coach.saloonGlass, materials.clear, { name: 'coach-clear-glass', cast: false, receive: false, order: 2 });
      nearGlass.layers.set(LAYER.NO_REFLECT);
    } else {
      addMesh(index, allGlass, materials.mapped, { name: 'coach-glass', cast: false });
    }
  }

  const saloonMeshes = buildChairCar(ctx, textures, materials);
  let furnitureShadow = null;
  for (const item of saloonMeshes) {
    const mesh = addMesh(CAMERA_COACH, item.geometry, item.material, { name: item.name, cast: item.cast, receive: item.receive ?? true, order: item.order ?? -4 });
    mesh.layers.set(LAYER.NO_REFLECT);
    item.mesh = mesh;
    if (item.name === 'saloon-shadow') furnitureShadow = mesh;
  }

  // bogies and wheelsets follow the rails themselves, so they do not roll with the bodies
  const bogieState = { lamps: 0, skyOpen: 1, horizon: -1 };
  const instanced = (geometry, count, name) => {
    const mesh = new THREE.InstancedMesh(geometry, materials.paint, count);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = -3;
    mesh.userData = bogieState;
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 80);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    return mesh;
  };
  const riding = consist.vehicles.map((v) => v.index);   // every car of the unit rides on two bogies
  const coachBogies = instanced(coach.bogie, riding.length * 2, 'coach-bogies');
  const coachWheels = instanced(coach.wheelset, riding.length * 4, 'coach-wheelsets');
  const spill = createWindowSpill(ctx, coaches);
  scene.add(spill.mesh);
  const contact = createContactShadow(ctx);
  scene.add(contact.mesh);

  // ---------------------------------------------------------------- lamps: halos and the one headlight
  const halos = [];
  const haloMaterial = materials.haloMaterial();
  const addHalo = (index, position, size, colour, strength, facing) => {
    const sprite = new THREE.Sprite(haloMaterial);
    sprite.position.set(...position);
    sprite.scale.setScalar(size);
    sprite.renderOrder = 4;
    sprite.userData = { halo: 0, haloColour: new THREE.Color(...colour) };
    groups[index].add(sprite);
    halos.push({ sprite, index, strength, facing });
  };
  const [hx, hy, hz] = dtc.anchors.headlamp;
  addHalo(0, [hx, hy, hz + 0.07], 1.1, [1.0, 0.9, 0.75], 1.2, 1);
  const [lx, ly, lz] = dtc.anchors.lowLamp;
  for (const s of [1, -1]) addHalo(0, [s * lx, ly, lz + 0.05], 1.0, [1.0, 0.92, 0.8], 1.6, 1);
  const [tx, ty, tz] = dtc.anchors.tailLamp;
  for (const s of [1, -1]) addHalo(tailIndex, [s * tx, ty, -tz - 0.05], 0.55, [1.0, 0.05, 0.02], 1.3, -1);

  // a narrow, wholly feathered beam: a pool on the line ahead of the engine, not a lit apron of ballast
  const headlight = new THREE.SpotLight(0xffd29a, 0, 150, 0.45, 1.0, 1.75);
  headlight.name = 'headlight';
  scene.add(headlight, headlight.target);

  // ---------------------------------------------------------------- baked hill shadows along the line
  const horizons = new Map();
  function horizonAt(z) {
    for (const c of horizons.values()) {
      const row = (z - c.z0) / 2;
      if (row >= 0 && row <= c.values.length - 1) {
        const i = Math.min(c.values.length - 2, Math.floor(row));
        return c.values[i] + (c.values[i + 1] - c.values[i]) * (row - i);
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- per frame
  const matrix = new THREE.Matrix4(), local = new THREE.Matrix4(), spin = new THREE.Matrix4();
  const basisX = new THREE.Vector3(), basisY = new THREE.Vector3(), basisZ = new THREE.Vector3();
  const frameOut = {};
  const point = new THREE.Vector3(), toCamera = new THREE.Vector3();
  let snap = true;

  const flicker = (t) => 0.82 + 0.11 * Math.sin(t * 7.3) * Math.sin(t * 3.1 + 1.7) + 0.07 * Math.sin(t * 17.9 + 0.6) * Math.sin(t * 11.3);

  function placeVehicles(frame) {
    const base = frame.params.lamps;
    for (const v of consist.vehicles) {
      const group = groups[v.index];
      group.position.set(v.position.x, v.position.y, v.position.z - frame.originZ);
      group.quaternion.copy(v.quaternion);

      const state = states[v.index];
      const line = terrain.lineStateAt(v.position.z);
      let depth = 0;
      if (line.tunnel) depth = smoothstep(-4, 16, Math.min(v.position.z - line.span[0], line.span[1] - v.position.z));
      state.onBridge = !!line.bridge;
      state.lamps = Math.max(base, depth * 0.9);
      state.skyOpen = 1 - 0.93 * depth;
      let h = line.bridge ? -1 : horizonAt(v.position.z);
      if (h === null) h = -1;
      state.horizon = snap ? h : state.horizon + (h - state.horizon) * (1 - Math.exp(-frame.dt * 6));
    }
  }

  function animate(frame) {
    const s = frame.sFront;
    // coach bogies on the rails
    let bogie = 0, wheel = 0;
    const coachAngle = (s / COACH_WHEEL_RADIUS) % (Math.PI * 2);
    let horizon = 0, lamps = 0, open = 0;
    for (const index of riding) {
      const v = consist.vehicles[index];
      for (const pivot of [v.pivotFront, v.pivotRear]) {
        track.frameAt(s - v.front - pivot, frameOut);
        basisZ.set(frameOut.tx, frameOut.ty, frameOut.tz);
        basisX.set(frameOut.sx, 0, frameOut.sz);
        basisY.crossVectors(basisZ, basisX).normalize();
        matrix.makeBasis(basisX, basisY, basisZ).setPosition(frameOut.x, frameOut.y, frameOut.z - frame.originZ);
        coachBogies.setMatrixAt(bogie++, matrix);
        for (const dz of [1.2, -1.2]) {
          spin.makeRotationX(coachAngle + wheel * 0.83).setPosition(0, COACH_WHEEL_RADIUS, dz);
          coachWheels.setMatrixAt(wheel++, local.multiplyMatrices(matrix, spin));
        }
      }
      horizon += states[index].horizon; lamps += states[index].lamps; open += states[index].skyOpen;
    }
    bogieState.horizon = horizon / riding.length;
    bogieState.lamps = lamps / riding.length;
    bogieState.skyOpen = open / riding.length;
    coachBogies.instanceMatrix.needsUpdate = true;
    coachWheels.instanceMatrix.needsUpdate = true;
    const middle = consist.vehicles[Math.floor(consist.vehicles.length / 2)].position;
    coachBogies.boundingSphere.center.set(middle.x, middle.y, middle.z - frame.originZ);
    coachWheels.boundingSphere.center.copy(coachBogies.boundingSphere.center);
    spill.update(frame, states, groups);
    contact.update(frame);
  }

  function lights(frame) {
    materials.shared.fire.value = flicker(frame.time) * (0.55 + 0.45 * states[0].lamps);
    // the fire breathes on the exhaust beat too: a quick shiver on top of the slow wander
    materials.shared.hearth.value = flicker(frame.time) + 0.07 * Math.sin(frame.time * 31.7) * Math.sin(frame.time * 8.9 + 2.1);
    tailState.lamps = Math.max(0.6, states[tailIndex].lamps);
    headState.lamps = Math.max(0.55, states[0].lamps);
    screenState.lamps = 0.4 + 0.6 * states[0].lamps;
    const engine = states[0];
    const lit = smoothstep(0.08, 0.75, engine.lamps);
    consist.localToWorld(0, 0, dtc.anchors.lowLamp[1], dtc.anchors.lowLamp[2] + 0.3, point);
    headlight.position.set(point.x, point.y, point.z - frame.originZ);
    consist.pointAlong(frame.sFront, -15, 0, -0.35, point);
    headlight.target.position.set(point.x, point.y, point.z - frame.originZ);
    headlight.target.updateMatrixWorld();
    headlight.intensity = 185 * lit;

    for (const h of halos) {
      const v = consist.vehicles[h.index];
      h.sprite.getWorldPosition(point);
      toCamera.copy(frame.camera.position).sub(point).normalize();
      const facing = smoothstep(-0.1, 0.8, toCamera.dot(v.forward) * h.facing);
      const level = h.facing < 0 ? Math.max(0.3, states[h.index].lamps) : Math.max(0.35, smoothstep(0.1, 0.9, states[h.index].lamps));
      h.sprite.userData.halo = h.strength * level * facing;
    }
  }

  function detail(frame) {
    // While the camera sits in the coach the shadow map gets the open-sided stand-in.
    if (seatedShadow.visible !== frame.interior) {
      seatedShadow.visible = frame.interior;
      windowShadow.visible = !frame.interior;
    }
    const p = consist.vehicles[CAMERA_COACH].position;
    const d = Math.hypot(frame.cameraTrue.x - p.x, frame.cameraTrue.y - p.y, frame.cameraTrue.z - p.z);
    const want = frame.interior || d < (nearInterior ? LOD_NEAR + 3 : LOD_NEAR - 3);
    if (want !== nearInterior || snap) {
      nearInterior = want;
      for (const item of saloonMeshes) item.mesh.visible = want;
      nearGlass.visible = want;
    }
    // Seen from the seat, the furniture's shadows come from the window light's own ray test.
    furnitureShadow.visible = nearInterior && !frame.interior;
  }

  function update(frame) {
    if (frame.jumped) snap = true;
    placeVehicles(frame);
    animate(frame);
    lights(frame);
    detail(frame);
    snap = false;
  }

  return {
    update,
    onJump(frame) { snap = true; update(frame); },
    onCut() { snap = true; },
    addChunk(data) {
      const { ground, z0, index } = data;
      if (!ground?.albedo) return;
      const values = new Float32Array(101);
      for (let j = 0; j < 101; j++) values[j] = clamp(ground.albedo[(j * 257 + 128) * 4 + 3], -1, 4);
      horizons.set(index, { z0, values });
    },
    removeChunk(index) { horizons.delete(index); },
  };
}
