import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPath, clamp, mulberry32, glowTexture, glow, std, GlowSet } from './utils.js';
import { SPOTS } from './config.js';
import { box, cyl, sphere, add } from './landmarks/kit.js';

/* ------------------------------------------------------------------ */
/* 折线路径                                                            */
/* ------------------------------------------------------------------ */

function makePolyPath(points, yOffset = 0) {
  const pts = points.map((p) => (p.isVector3 ? p.clone() : new THREE.Vector3(p[0], p[2] ?? 0, p[1])));
  if (yOffset) for (const p of pts) p.y += yOffset;
  const cum = new Float32Array(pts.length);
  for (let i = 1; i < pts.length; i += 1) cum[i] = cum[i - 1] + pts[i].distanceTo(pts[i - 1]);
  const length = cum[pts.length - 1] || 1;
  return {
    points: pts,
    cum,
    length,
    sample(u, outPos, outTan) {
      const t = clamp(u, 0, 1);
      const s = t * length;
      let lo = 0;
      let hi = pts.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= s) lo = mid;
        else hi = mid;
      }
      const segLen = cum[hi] - cum[lo] || 1;
      const f = clamp((s - cum[lo]) / segLen, 0, 1);
      outPos.lerpVectors(pts[lo], pts[hi], f);
      if (outTan) outTan.subVectors(pts[hi], pts[lo]).normalize();
      return outPos;
    },
  };
}

function smoothPolyPath(points, spacing = 9, { closed = false, yOffset = 0 } = {}) {
  const src = points.map((p) => [p[0], p[1]]);
  const curvePath = buildPath(src, { closed, smooth: true });
  const L = curvePath.length;
  const n = Math.max(4, Math.min(2000, Math.ceil(L / spacing)));
  const pts = [];
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  for (let i = 0; i <= n; i += 1) {
    curvePath.sample(i / n, pos, tan);
    pts.push([pos.x, pos.z]);
  }
  return makePolyPath(pts, yOffset);
}

// 江面中心线 + 半宽，用于保证船只始终位于河道内
function makeRiverPath(river) {
  const center = river.center || [];
  const half = river.half || [];
  if (center.length < 2) return null;
  const cum = [0];
  for (let i = 1; i < center.length; i += 1) cum.push(cum[i - 1] + Math.hypot(center[i][0] - center[i - 1][0], center[i][1] - center[i - 1][1]));
  const length = cum[cum.length - 1] || 1;
  return {
    length,
    sample(u, out) {
      const s = clamp(u, 0, 1) * length;
      let lo = 0;
      let hi = center.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= s) lo = mid;
        else hi = mid;
      }
      const segL = cum[hi] - cum[lo] || 1;
      const f = clamp((s - cum[lo]) / segL, 0, 1);
      const a = center[lo];
      const b = center[hi];
      const ha = half[lo] ?? half[hi] ?? 20;
      const hb = half[hi] ?? ha;
      out.x = a[0] + (b[0] - a[0]) * f;
      out.z = a[1] + (b[1] - a[1]) * f;
      out.half = ha + (hb - ha) * f;
      out.tx = (b[0] - a[0]) / segL;
      out.tz = (b[1] - a[1]) / segL;
      return out;
    },
  };
}

/* ------------------------------------------------------------------ */
/* 车辆                                                                */
/* ------------------------------------------------------------------ */

const boxG = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const wheelG = (r, w, x, y, z) => new THREE.CylinderGeometry(r, r, w, 10).rotateX(Math.PI / 2).translate(x, y, z);
const mergeGs = (geos) => {
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
};

function vehicleGeometries() {
  return {
    car: {
      body: mergeGs([boxG(4.5, 0.82, 1.86, 0, 0.95, 0), boxG(4.1, 0.3, 1.8, 0, 1.38, 0)]),
      glass: mergeGs([
        boxG(2.25, 0.68, 1.66, -0.15, 1.66, 0),
        wheelG(0.36, 0.28, 1.38, 0.44, 0.86),
        wheelG(0.36, 0.28, 1.38, 0.44, -0.86),
        wheelG(0.36, 0.28, -1.38, 0.44, 0.86),
        wheelG(0.36, 0.28, -1.38, 0.44, -0.86),
      ]),
      halfLen: 2.25,
      halfWidth: 0.93,
      lightY: 1.15,
    },
    bus: {
      body: mergeGs([boxG(11, 2.45, 2.52, 0, 1.82, 0), boxG(10.6, 0.35, 2.3, 0, 3.2, 0), boxG(2.2, 0.35, 1.7, 2.2, 3.55, 0)]),
      glass: mergeGs([
        boxG(10.3, 0.95, 2.58, 0, 2.55, 0),
        boxG(0.16, 1.3, 2.25, 5.47, 2.3, 0),
        boxG(0.16, 1.1, 2.25, -5.47, 2.4, 0),
        wheelG(0.5, 0.32, 3.55, 0.48, 1.18),
        wheelG(0.5, 0.32, 3.55, 0.48, -1.18),
        wheelG(0.5, 0.32, -3.55, 0.48, 1.18),
        wheelG(0.5, 0.32, -3.55, 0.48, -1.18),
      ]),
      halfLen: 5.5,
      halfWidth: 1.28,
      lightY: 1.2,
    },
    truck: {
      body: mergeGs([boxG(2.9, 2.45, 2.48, 3.0, 2.0, 0), boxG(7.1, 2.85, 2.55, -1.65, 2.2, 0)]),
      glass: mergeGs([
        boxG(0.16, 1.15, 2.15, 4.46, 2.45, 0),
        boxG(0.16, 1.0, 2.15, 1.74, 2.5, 0),
        wheelG(0.5, 0.34, 3.1, 0.5, 1.16),
        wheelG(0.5, 0.34, 3.1, 0.5, -1.16),
        wheelG(0.5, 0.34, -2.6, 0.5, 1.16),
        wheelG(0.5, 0.34, -2.6, 0.5, -1.16),
        wheelG(0.5, 0.34, -0.7, 0.5, 1.16),
        wheelG(0.5, 0.34, -0.7, 0.5, -1.16),
      ]),
      halfLen: 4.3,
      halfWidth: 1.3,
      lightY: 1.25,
    },
  };
}

const CAR_COLORS = ['#eceef0', '#d4d7da', '#a9afb5', '#7e858c', '#3d434a', '#1f242a', '#b8382f', '#c6532f', '#2d6a8f', '#3f7d6a', '#e4e0d3', '#5f6f8a', '#d8b24a'];
const BUS_COLORS = ['#2f8f9a', '#2e7fbf', '#58a06b', '#e8e6de', '#d8663f', '#3f6797'];
const TRUCK_COLORS = ['#e3e4e2', '#3f6ea8', '#c04c3e', '#6b7e8e', '#d4a63a', '#4c8a6e'];

function createTraffic(scene, data, landmarks) {
  const geos = vehicleGeometries();
  const rnd = mulberry32(13579);

  const routes = [];
  for (const r of data.trafficRoutes) {
    if (!r.p || r.p.length < 2) continue;
    const path = smoothPolyPath(r.p, 9);
    if (path.length < 150) continue;
    routes.push({ path, lane: clamp(r.w * 0.22, 1.7, 3.4), bridge: false });
  }
  const bridgeDefs = [
    ['linjiang', 2.25],
    ['third-bridge', 5.2],
    ['yangtze-bridge', 4.4],
  ];
  for (const [id, lane] of bridgeDefs) {
    const b = landmarks.bridges[id];
    if (!b || !b.routePts) continue;
    routes.push({ path: makePolyPath(b.routePts), lane, bridge: true });
  }
  const CORE = { x: 1150, z: 1800 };
  const weights = routes.map((r) => {
    const p = r.path.points[Math.floor(r.path.points.length / 2)];
    const dc = Math.hypot(p.x - CORE.x, p.z - CORE.z);
    return r.path.length * (0.3 + 3.1 * Math.exp(-dc / 2600));
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  const targetSlots = 9000;
  const vehicles = [];
  routes.forEach((route, ri) => {
    for (const dir of [1, -1]) {
      const count = Math.max(1, Math.round((weights[ri] / totalWeight) * (targetSlots / 2)));
      for (let k = 0; k < count; k += 1) {
        const roll = rnd();
        const kind = roll < 0.055 ? 'bus' : roll < 0.135 ? 'truck' : 'car';
        const speedBase = kind === 'bus' ? 9.5 + rnd() * 2.2 : kind === 'truck' ? 9 + rnd() * 2.8 : 12 + rnd() * 6;
        let color;
        if (kind === 'bus') color = BUS_COLORS[Math.floor(rnd() * BUS_COLORS.length)];
        else if (kind === 'truck') color = TRUCK_COLORS[Math.floor(rnd() * TRUCK_COLORS.length)];
        else if (rnd() < 0.14) color = '#e2ad2d';
        else if (rnd() < 0.08) color = '#2f9b78';
        else color = CAR_COLORS[Math.floor(rnd() * CAR_COLORS.length)];
        vehicles.push({
          route: ri,
          dir,
          frac: (k + 0.2 + rnd() * 0.6) / count,
          speed: speedBase,
          laneJitter: (rnd() - 0.5) * 0.7,
          kind,
          color,
          phase: rnd() * 10,
          slot: 0,
        });
      }
    }
  });
  for (let i = vehicles.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [vehicles[i], vehicles[j]] = [vehicles[j], vehicles[i]];
  }
  vehicles.forEach((v, i) => {
    v.slot = i;
  });
  const totalSlots = vehicles.length;

  const bodyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.42, metalness: 0.25 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#1b2732', roughness: 0.18, metalness: 0.5, emissive: '#16242f', emissiveIntensity: 0.15 });
  const kindMeshes = {};
  for (const kind of ['car', 'bus', 'truck']) {
    const list = vehicles.filter((v) => v.kind === kind);
    const body = new THREE.InstancedMesh(geos[kind].body, bodyMat, Math.max(1, list.length));
    const glass = new THREE.InstancedMesh(geos[kind].glass, glassMat, Math.max(1, list.length));
    body.count = list.length;
    glass.count = list.length;
    body.name = `traffic-body-${kind}`;
    glass.name = `traffic-glass-${kind}`;
    body.frustumCulled = false;
    glass.frustumCulled = false;
    body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    glass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    list.forEach((v, i) => {
      v.kindIndex = i;
      body.setColorAt(i, new THREE.Color(v.color));
    });
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    scene.add(body, glass);
    kindMeshes[kind] = { body, glass };
  }

  const lightPos = new Float32Array(totalSlots * 4 * 3);
  const lightCol = new Float32Array(totalSlots * 4 * 3);
  for (let i = 0; i < totalSlots; i += 1) {
    const o = i * 12;
    lightCol[o] = 1.0; lightCol[o + 1] = 0.93; lightCol[o + 2] = 0.78;
    lightCol[o + 3] = 1.0; lightCol[o + 4] = 0.93; lightCol[o + 5] = 0.78;
    lightCol[o + 6] = 1.0; lightCol[o + 7] = 0.16; lightCol[o + 8] = 0.08;
    lightCol[o + 9] = 1.0; lightCol[o + 10] = 0.16; lightCol[o + 11] = 0.08;
  }
  for (let i = 0; i < totalSlots * 4; i += 1) lightPos[i * 3 + 1] = -9999;
  const lightGeo = new THREE.BufferGeometry();
  lightGeo.setAttribute('position', new THREE.BufferAttribute(lightPos, 3));
  lightGeo.setAttribute('color', new THREE.BufferAttribute(lightCol, 3));
  const lightMat = new THREE.PointsMaterial({ size: 6.5, map: glowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, sizeAttenuation: true, toneMapped: false });
  const lights = new THREE.Points(lightGeo, lightMat);
  lights.name = 'traffic-lights';
  lights.frustumCulled = false;
  scene.add(lights);

  const dummy = new THREE.Object3D();
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  let currentActive = 0;

  function update(env, dt, state, time, camDist = 0) {
    const farHidden = camDist > 10500;
    for (const kind of ['car', 'bus', 'truck']) {
      kindMeshes[kind].body.visible = !farHidden;
      kindMeshes[kind].glass.visible = !farHidden;
    }
    lights.visible = !farHidden && clamp(env.lights * 1.05 + env.night * 0.08, 0, 1) > 0.02;
    if (farHidden) return;
    const active = Math.round(totalSlots * clamp(state.traffic, 0, 1));
    if (active < currentActive) {
      for (const kind of ['car', 'bus', 'truck']) {
        const km = kindMeshes[kind];
        for (const v of vehicles) {
          if (v.kind === kind && v.slot >= active && v.slot < currentActive) {
            km.body.setMatrixAt(v.kindIndex, zero);
            km.glass.setMatrixAt(v.kindIndex, zero);
          }
        }
      }
    }
    currentActive = active;
    for (const v of vehicles) {
      const o = v.slot * 12;
      if (v.slot >= active) {
        lightPos[o + 1] = -9999;
        lightPos[o + 4] = -9999;
        lightPos[o + 7] = -9999;
        lightPos[o + 10] = -9999;
        continue;
      }
      const route = routes[v.route];
      const path = route.path;
      v.frac = (v.frac + (dt * v.speed) / path.length) % 1;
      const u = v.dir > 0 ? v.frac : 1 - v.frac;
      path.sample(u, pos, tan);
      const lat = v.dir * (route.lane + v.laneJitter);
      const px = pos.x + -tan.z * lat;
      const pz = pos.z + tan.x * lat;
      const fx = tan.x * v.dir;
      const fz = tan.z * v.dir;
      const yaw = Math.atan2(-fz, fx);
      const geo = geos[v.kind];
      const y = pos.y + (route.bridge ? 0.1 : 0.3) + Math.sin(time * 9 + v.phase) * 0.012;
      dummy.position.set(px, y, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const km = kindMeshes[v.kind];
      km.body.setMatrixAt(v.kindIndex, dummy.matrix);
      km.glass.setMatrixAt(v.kindIndex, dummy.matrix);
      right.set(-fz, 0, fx);
      fwd.set(fx, 0, fz);
      const hl = geo.halfLen;
      const hw = geo.halfWidth * 0.68;
      const ly = y + geo.lightY;
      for (let s = 0; s < 2; s += 1) {
        const side = s === 0 ? -1 : 1;
        const idx = o + s * 3;
        lightPos[idx] = px + fwd.x * hl + right.x * hw * side;
        lightPos[idx + 1] = ly;
        lightPos[idx + 2] = pz + fwd.z * hl + right.z * hw * side;
      }
      for (let s = 0; s < 2; s += 1) {
        const side = s === 0 ? -1 : 1;
        const idx = o + 6 + s * 3;
        lightPos[idx] = px - fwd.x * hl + right.x * hw * side;
        lightPos[idx + 1] = ly;
        lightPos[idx + 2] = pz - fwd.z * hl + right.z * hw * side;
      }
    }
    for (const kind of ['car', 'bus', 'truck']) {
      const km = kindMeshes[kind];
      km.body.instanceMatrix.needsUpdate = true;
      km.glass.instanceMatrix.needsUpdate = true;
    }
    lightGeo.attributes.position.needsUpdate = true;
    const strength = clamp(env.lights * 1.05 + env.night * 0.08, 0, 1);
    lightMat.opacity = strength;
    lights.visible = strength > 0.02;
  }

  return { update, totalSlots, debug: { vehicles, routes, kindMeshes, lights } };
}

/* ------------------------------------------------------------------ */
/* 行人                                                                */
/* ------------------------------------------------------------------ */

function createPedestrians(scene) {
  const path = smoothPolyPath(SPOTS.zhongshan, 4);
  const rnd = mulberry32(8642);
  const MAX = 130;
  const mesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.24, 1.15, 4, 6), new THREE.MeshStandardMaterial({ roughness: 0.8 }), MAX);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  const clothes = ['#d94f45', '#e7b548', '#3f7fb5', '#4f9a76', '#e8e2d6', '#8a5aa8', '#e2834e', '#3d4959', '#c76b8a', '#f0c36b', '#5fa7b4'];
  const peds = [];
  for (let i = 0; i < MAX; i += 1) {
    const dir = i % 2 === 0 ? 1 : -1;
    peds.push({ dir, frac: rnd(), lat: dir * (1.5 + rnd() * 3.8), speed: 0.9 + rnd() * 0.9, offset: rnd() * Math.PI * 2, scale: 0.9 + rnd() * 0.22 });
    mesh.setColorAt(i, new THREE.Color(clothes[Math.floor(rnd() * clothes.length)]));
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
  const dummy = new THREE.Object3D();
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let prevActive = 0;
  function update(dt, state, time) {
    const active = Math.round(MAX * clamp(state.traffic * 1.15, 0, 1));
    for (let i = active; i < prevActive; i += 1) mesh.setMatrixAt(i, zero);
    for (let i = 0; i < active; i += 1) {
      const p = peds[i];
      p.frac = (p.frac + (p.speed * dt) / path.length) % 1;
      const u = p.dir > 0 ? p.frac : 1 - p.frac;
      path.sample(u, pos, tan);
      const px = pos.x + -tan.z * p.lat;
      const pz = pos.z + tan.x * p.lat;
      dummy.position.set(px, 0.3 + 0.45 + Math.abs(Math.sin(time * 6.5 + p.offset)) * 0.1, pz);
      dummy.rotation.set(0, Math.atan2(-tan.z * p.dir, tan.x * p.dir), 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    prevActive = active;
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { update };
}

/* ------------------------------------------------------------------ */
/* 船只                                                                */
/* ------------------------------------------------------------------ */

function makeWakeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, 34);
  ctx.lineTo(256, 58);
  ctx.lineTo(256, 70);
  ctx.lineTo(0, 94);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBoats(scene, data, lifeGlows) {
  const rnd = mulberry32(4210);
  const yangtze = data.rivers.find((r) => r.n === '长江');
  const qingyi = data.rivers.find((r) => r.n === '青弋江');
  if (!yangtze || !qingyi) return { update() {}, total: 0 };
  const yPath = makeRiverPath(yangtze);
  const qPath = makeRiverPath(qingyi);
  const lakeLoop = [];
  for (let i = 0; i < 64; i += 1) {
    const a = (i / 64) * Math.PI * 2;
    lakeLoop.push([1385 + Math.cos(a) * 56, 2420 + Math.sin(a) * 102]);
  }
  const lPath = makePolyPath(lakeLoop.map((p) => [p[0], p[1], 0.16]));

  const deckMat = std('#d4cec1', { roughness: 0.8 });
  const cabinMat = std('#efede6', { roughness: 0.65 });
  const roofDark = std('#3c4854', { roughness: 0.7, flatShading: true });
  const steelMat = std('#4f5c68', { roughness: 0.45, metalness: 0.5 });
  const hullMats = ['#7a3f33', '#34485e', '#4a5a4a', '#875829'].map((c) => std(c, { roughness: 0.72 }));
  const containerMats = ['#c8553d', '#2f6f9f', '#d7a23a', '#3f7f6a', '#8a8f96', '#e3e0d5', '#a54b62'].map((c) => std(c, { roughness: 0.72 }));
  const boatWin = glow('#3a2c20', '#ffc36a', 0.25, { roughness: 0.5 });
  lifeGlows.add(boatWin, { base: 0.06, gain: 2.5, key: 'lights' });
  const navRed = glow('#ff3b2f', '#ff2f24', 1.5, { roughness: 0.4 });
  const navGreen = glow('#55ff98', '#3cff7f', 1.5, { roughness: 0.4 });
  lifeGlows.add(navRed, { base: 0.3, gain: 2.4, key: 'lights' });
  lifeGlows.add(navGreen, { base: 0.3, gain: 2.4, key: 'lights' });
  const lanternMat = glow('#ff4b30', '#ff3a22', 1.5, { roughness: 0.45 });
  lifeGlows.add(lanternMat, { base: 0.25, gain: 2.3, key: 'lights' });
  const wakeTex = makeWakeTexture();

  function addWake(group, len, width) {
    const mat = new THREE.MeshBasicMaterial({ map: wakeTex, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const wake = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    wake.rotation.x = -Math.PI / 2;
    wake.rotation.z = Math.PI / 2;
    wake.scale.set(width, len * 1.25, 1);
    wake.position.set(-len * 0.72, 0.04, 0);
    wake.renderOrder = 3;
    group.add(wake);
  }

  function makeCargoShip(hullMat, length) {
    const g = new THREE.Group();
    const width = 13;
    const bow = add(g, new THREE.ConeGeometry(width * 0.48, 13, 4), hullMat, length / 2 + 6, 2.6, 0, 0, 0, -Math.PI / 2);
    bow.scale.set(1, 1, 0.78);
    box(g, length, 5, width, hullMat, 0, 2.3, 0);
    const sx = -length / 2 + 8;
    box(g, 9, 7.6, 11, cabinMat, sx, 8.6, 0);
    box(g, 6.4, 3.2, 9.2, cabinMat, sx, 14.0, 0);
    cyl(g, 1.1, 1.3, 4.2, 8, hullMat, sx - 2, 17.6, 0);
    box(g, 7.4, 0.95, 11.15, boatWin, sx, 10.0, 0);
    box(g, 5.3, 0.8, 9.3, boatWin, sx, 14.3, 0);
    cyl(g, 0.14, 0.18, 6.0, 5, steelMat, sx, 21.5, 0);
    sphere(g, 0.5, navRed, sx, 24.3, 0, 8).castShadow = false;
    const slots = Math.max(3, Math.floor((length - 26) / 9.2));
    for (let i = 0; i < slots; i += 1) {
      for (let c = 0; c < 2; c += 1) {
        const layers = 1 + Math.floor(rnd() * 3);
        for (let l = 0; l < layers; l += 1) {
          const mat = containerMats[Math.floor(rnd() * containerMats.length)];
          box(g, 8.4, 2.65, 4.6, mat, -length / 2 + 20 + i * 9.1, 6.1 + l * 2.7, c === 0 ? -3.1 : 3.1);
        }
      }
    }
    sphere(g, 0.55, boatWin, length / 2 - 5, 7.2, 0, 8).castShadow = false;
    sphere(g, 0.5, boatWin, -length / 2 + 18, 7.2, 0, 8).castShadow = false;
    sphere(g, 0.6, navRed, sx + 1, 12.2, 5.8, 8).castShadow = false;
    sphere(g, 0.6, navGreen, sx + 1, 12.2, -5.8, 8).castShadow = false;
    addWake(g, length, width * 1.7);
    return g;
  }

  function makeCruiseShip(hullMat, length) {
    const g = new THREE.Group();
    const width = 10.5;
    box(g, length, 4.6, width, hullMat, 0, 2.1, 0);
    const bow = add(g, new THREE.ConeGeometry(width * 0.5, 11, 4), hullMat, length / 2 + 5, 2.3, 0, 0, 0, -Math.PI / 2);
    bow.scale.set(1, 1, 0.72);
    box(g, length - 10, 3.1, width - 2.0, cabinMat, -2, 6.6, 0);
    box(g, length - 20, 2.9, width - 3.2, cabinMat, -4, 9.7, 0);
    box(g, length - 28, 0.4, width - 4.4, deckMat, -4, 11.3, 0);
    box(g, length - 11, 0.95, width - 1.8, boatWin, -2, 6.9, 0);
    box(g, length - 21, 0.9, width - 3.0, boatWin, -4, 10.0, 0);
    cyl(g, 1.15, 1.35, 4.6, 8, std('#c2463a', { roughness: 0.55 }), -length / 2 + 10, 13.5, 0);
    cyl(g, 0.12, 0.16, 5.0, 5, steelMat, -length / 2 + 10, 17.6, 0);
    sphere(g, 0.5, navRed, -length / 2 + 10, 20.2, 0, 8).castShadow = false;
    sphere(g, 0.55, navRed, -length / 2 + 8, 8.0, 4.9, 8).castShadow = false;
    sphere(g, 0.55, navGreen, -length / 2 + 8, 8.0, -4.9, 8).castShadow = false;
    sphere(g, 0.5, boatWin, length / 2 - 6, 6.0, 0, 8).castShadow = false;
    addWake(g, length, width * 1.7);
    return g;
  }

  function makeHuafang() {
    const g = new THREE.Group();
    const hullMat = std('#6a3b2b', { roughness: 0.72 });
    box(g, 15.5, 2.3, 4.7, hullMat, 0, 1.1, 0);
    add(g, new THREE.ConeGeometry(2.2, 4.2, 4), hullMat, 8.9, 1.55, 0, 0, 0, -Math.PI / 2).scale.set(1, 1, 0.95);
    add(g, new THREE.ConeGeometry(2.2, 3.4, 4), hullMat, -8.8, 1.55, 0, 0, 0, Math.PI / 2).scale.set(1, 1, 0.95);
    box(g, 9.2, 2.5, 3.9, std('#8e3c2c', { roughness: 0.7 }), -0.4, 3.4, 0);
    box(g, 8.4, 1.1, 4.0, boatWin, -0.4, 3.6, 0);
    for (const sx of [-4.4, -1.5, 1.4, 4.2]) for (const sz of [-2.05, 2.05]) cyl(g, 0.15, 0.17, 3.1, 6, std('#5a2a20', { roughness: 0.7 }), sx, 3.9, sz);
    add(g, new THREE.CylinderGeometry(1.4, 3.2, 1.25, 4, 1, false), roofDark, -0.4, 5.9, 0, 0, Math.PI / 4, 0).scale.set(1.45, 1, 1.0);
    for (const sx of [-6.6, 6.3]) sphere(g, 0.55, lanternMat, sx, 3.35, 0, 8).castShadow = false;
    sphere(g, 0.45, boatWin, 0, 6.9, 0, 8).castShadow = false;
    addWake(g, 14, 7);
    return g;
  }

  function makePedalBoat(color) {
    const g = new THREE.Group();
    box(g, 4.2, 0.8, 2.0, std('#f0ede4', { roughness: 0.6 }), 0, 0.5, 0);
    box(g, 2.2, 0.6, 1.5, std('#37546c', { roughness: 0.6 }), -0.4, 1.15, 0);
    const canopy = add(g, new THREE.SphereGeometry(1.15, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), std(color, { roughness: 0.55 }), -0.4, 1.35, 0);
    canopy.scale.set(1.75, 1.45, 1.0);
    sphere(g, 0.22, boatWin, 1.5, 1.35, 0, 6).castShadow = false;
    addWake(g, 4, 3.0);
    return g;
  }

  const boats = [];
  function register(group, cfg) {
    scene.add(group);
    boats.push({ group, phase: rnd() * Math.PI * 2, slot: 0, ...cfg });
  }

  // 长江货轮与游轮：24 艘，全部限制在真实江面半宽之内
  for (let i = 0; i < 24; i += 1) {
    const cruise = i % 5 === 0;
    const hullMat = hullMats[i % hullMats.length];
    const group = cruise ? makeCruiseShip(std('#f1efe8', { roughness: 0.55 }), 46) : makeCargoShip(hullMat, 62 + Math.floor(rnd() * 28));
    const laneFrac = (i % 2 === 0 ? 1 : -1) * (0.08 + rnd() * 0.34);
    register(group, {
      path: yPath,
      dir: i % 2 === 0 ? 1 : -1,
      frac: (i + 0.2 + rnd() * 0.6) / 24,
      speed: cruise ? 9 + rnd() * 3 : 5.5 + rnd() * 3.5,
      laneFrac,
      kind: cruise ? 'cruise' : 'cargo',
      y: 0.22,
    });
  }
  // 青弋江画舫：8 艘
  for (let i = 0; i < 8; i += 1) {
    register(makeHuafang(), {
      path: qPath,
      dir: i % 2 === 0 ? 1 : -1,
      frac: (i + 0.15 + rnd() * 0.7) / 8,
      speed: 2.8 + rnd() * 1.8,
      laneFrac: (i % 2 === 0 ? 1 : -1) * (0.2 + rnd() * 0.22),
      kind: 'huafang',
      y: 0.2,
    });
  }
  // 镜湖脚踏船：4 艘
  const pedalColors = ['#f08aa8', '#f2c14e', '#66b9e8', '#8fd08a'];
  for (let i = 0; i < 4; i += 1) {
    register(makePedalBoat(pedalColors[i]), {
      path: lPath,
      dir: i % 2 === 0 ? 1 : -1,
      frac: (i + rnd() * 0.8) / 4,
      speed: 1.3 + rnd() * 0.5,
      laneFrac: 0,
      kind: 'pedal',
      y: 0.2,
    });
  }
  for (let i = boats.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [boats[i], boats[j]] = [boats[j], boats[i]];
  }
  boats.forEach((b, i) => {
    b.slot = i;
  });
  const total = boats.length;
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const rp = { x: 0, z: 0, half: 20, tx: 1, tz: 0 };

  function update(env, dt, state, time, camDist = 0) {
    const farHidden = camDist > 13000;
    const active = farHidden ? 0 : Math.round(total * clamp(state.boats, 0, 1));
    for (const b of boats) {
      if (b.slot >= active) {
        b.group.visible = false;
        continue;
      }
      b.group.visible = true;
      b.frac = (b.frac + (dt * b.speed) / b.path.length) % 1;
      const u = b.dir > 0 ? b.frac : 1 - b.frac;
      if (b.kind === 'pedal') {
        b.path.sample(u, pos, tan);
        b.group.position.set(pos.x, b.y + Math.sin(time * 1.4 + b.phase) * 0.1, pos.z);
        b.group.rotation.set(0, Math.atan2(-tan.z * b.dir, tan.x * b.dir), 0);
      } else {
        b.path.sample(u, rp);
        const lat = b.laneFrac * Math.max(8, rp.half - 9);
        const px = rp.x + -rp.tz * lat;
        const pz = rp.z + rp.tx * lat;
        b.group.position.set(px, b.y + Math.sin(time * 1.4 + b.phase) * 0.1, pz);
        b.group.rotation.set(0, Math.atan2(-rp.tz * b.dir, rp.tx * b.dir), Math.sin(time * 1.1 + b.phase) * 0.012);
      }
    }
  }
  return { update, total };
}

/* ------------------------------------------------------------------ */
/* 单轨与高铁                                                          */
/* ------------------------------------------------------------------ */

function makeTrainMetrics(route) {
  const pts = route.pts;
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = cum[cum.length - 1];
  const tunnelRanges = [];
  let st = null;
  for (let i = 0; i < route.tunnels.length; i += 1) {
    if (route.tunnels[i] && st === null) st = cum[i];
    if (!route.tunnels[i] && st !== null) {
      tunnelRanges.push([st, cum[i]]);
      st = null;
    }
  }
  if (st !== null) tunnelRanges.push([st, L]);
  const yAt = (s) => {
    if (!tunnelRanges.length) return 13.4;
    for (const [a, b] of tunnelRanges) {
      if (s >= a && s <= b) {
        if (s < a + 82) return 13.4 + (-4.5 - 13.4) * smoothstep(0, 82, s - a);
        if (s > b - 82) return -4.5 + (13.4 + 4.5) * smoothstep(0, 82, s - (b - 82));
        return -4.5;
      }
      if (s < a && s > a - 82) return 13.4 + (-4.5 - 13.4) * smoothstep(0, 82, s - (a - 82));
      if (s > b && s < b + 82) return -4.5 + (13.4 + 4.5) * smoothstep(0, 82, s - b);
    }
    return 13.4;
  };
  const sampleAt = (s, out = {}) => {
    const sc = clamp(s, 0, L);
    let lo = 0;
    let hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= sc) lo = mid;
      else hi = mid;
    }
    const a = pts[lo];
    const b = pts[hi];
    const segL = cum[hi] - cum[lo] || 1;
    const f = clamp((sc - cum[lo]) / segL, 0, 1);
    out.x = a[0] + (b[0] - a[0]) * f;
    out.z = a[1] + (b[1] - a[1]) * f;
    out.tx = (b[0] - a[0]) / segL;
    out.tz = (b[1] - a[1]) / segL;
    out.y = yAt(sc);
    return out;
  };
  return { pts, cum, L, tunnelRanges, yAt, sampleAt };
}
function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function createTrains(scene, data, lifeGlows) {
  const bodyMat = std('#f1f2ef', { roughness: 0.5, metalness: 0.15 });
  const blueMat = std('#2f7fbe', { roughness: 0.45, metalness: 0.2 });
  const stripeGlow = glow('#6fd0ff', '#58c6ff', 0.2, { roughness: 0.4 });
  lifeGlows.add(stripeGlow, { base: 0.08, gain: 1.65, key: 'lights' });
  const glassMat = glow('#223343', '#ffcb7a', 0.25, { roughness: 0.2, metalness: 0.5 });
  lifeGlows.add(glassMat, { base: 0.06, gain: 1.9, key: 'lights' });
  const darkSkirt = std('#39434d', { roughness: 0.6 });
  const headMat = glow('#fff4d8', '#ffe7b5', 1.6);
  lifeGlows.add(headMat, { base: 0.4, gain: 2.4, key: 'lights' });
  const redMat = glow('#ff3a2e', '#ff2a20', 1.6);
  lifeGlows.add(redMat, { base: 0.3, gain: 2.2, key: 'lights' });
  const trains = [];

  // 单轨：1/2 号线，按站点与隧道段运行
  data.monorails.forEach((mo, mi) => {
    const M = makeTrainMetrics(mo);
    const nTrains = mo.id === 'line1' ? 8 : 6;
    for (let t = 0; t < nTrains; t += 1) {
      const dir = t % 2 === 0 ? 1 : -1;
      const baseLen = 12.4;
      const spacing = 13.8;
      const cars = [];
      for (let i = 0; i < 4; i += 1) {
        const car = new THREE.Group();
        box(car, baseLen, 2.65, 2.7, bodyMat, 0, 0, 0);
        box(car, baseLen + 0.12, 0.5, 2.76, stripeGlow, 0, -0.92, 0);
        box(car, baseLen - 1.2, 0.82, 2.76, glassMat, 0, 0.25, 0);
        box(car, 8.2, 0.32, 1.7, bodyMat, 0, 1.46, 0);
        box(car, 11.6, 0.42, 1.7, darkSkirt, 0, -1.44, 0);
        if (i === 0) {
          sphere(car, 0.3, headMat, baseLen / 2 + 0.05, -0.15, 0.78, 8).castShadow = false;
          sphere(car, 0.3, headMat, baseLen / 2 + 0.05, -0.15, -0.78, 8).castShadow = false;
        }
        if (i === 3) {
          sphere(car, 0.28, redMat, -baseLen / 2 - 0.05, -0.15, 0.78, 8).castShadow = false;
          sphere(car, 0.28, redMat, -baseLen / 2 - 0.05, -0.15, -0.78, 8).castShadow = false;
        }
        scene.add(car);
        cars.push(car);
      }
      trains.push({ type: 'mono', M, dir, u: (t / nTrains + 0.11 * mi) % 1, speed: 15 + (t % 3), spacing, cars, baseLen });
    }
  });

  // 高铁：合杭高速线 / 宁安客专线；每线 4 列，8 节编组
  const hsrRoutes = data.railRoutes.filter((r) => /合杭高速线|宁安客专线/.test(r.n));
  const hsrPaths = [];
  hsrRoutes.forEach((route, ri) => {
    const path = smoothPolyPath(route.p, 30);
    if (path.length < 1500) return;
    hsrPaths.push({ route, path });
    // 找到芜湖站南侧股道上的位置，让首列车固定停靠，保证站景中始终有高铁
    let nearStationU = 0;
    let nearStationD = Infinity;
    {
      const p = new THREE.Vector3();
      const t = new THREE.Vector3();
      for (let i = 0; i <= 600; i += 1) {
        path.sample(i / 600, p, t);
        const d = Math.hypot(p.x - 3040, p.z - 640);
        if (d < nearStationD) {
          nearStationD = d;
          nearStationU = i / 600;
        }
      }
    }
    for (let t = 0; t < 4; t += 1) {
      const dir = t % 2 === 0 ? 1 : -1;
      const carLen = 24;
      const spacing = 26.4;
      const cars = [];
      for (let i = 0; i < 8; i += 1) {
        const car = new THREE.Group();
        box(car, carLen, 3.25, 3.2, bodyMat, 0, 0, 0);
        box(car, carLen + 0.15, 0.56, 3.26, blueMat, 0, -0.95, 0);
        box(car, carLen - 1.4, 0.82, 3.25, glassMat, 0, 0.22, 0);
        box(car, carLen - 5, 0.3, 2.2, bodyMat, 0, 1.78, 0);
        box(car, carLen - 1.2, 0.5, 2.8, darkSkirt, 0, -1.78, 0);
        // 受电弓
        const pant = new THREE.Group();
        box(pant, 0.14, 2.4, 0.14, darkSkirt, -1.8, 2.9, 0);
        box(pant, 4.2, 0.12, 0.12, darkSkirt, -1.8, 4.15, 0);
        car.add(pant);
        if (i === 0) {
          const noseGeo = new THREE.ConeGeometry(1.66, 6.2, 12);
          noseGeo.rotateZ(-Math.PI / 2);
          noseGeo.translate(carLen / 2 + 3.0, 0, 0);
          car.add(new THREE.Mesh(noseGeo, bodyMat));
          box(car, 0.2, 0.42, 1.8, glassMat, carLen / 2 + 1.8, 0.45, 0);
          sphere(car, 0.34, headMat, carLen / 2 + 5.3, -0.4, 0.74, 8).castShadow = false;
          sphere(car, 0.34, headMat, carLen / 2 + 5.3, -0.4, -0.74, 8).castShadow = false;
        }
        if (i === 7) {
          const noseGeo = new THREE.ConeGeometry(1.66, 6.2, 12);
          noseGeo.rotateZ(Math.PI / 2);
          noseGeo.translate(-carLen / 2 - 3.0, 0, 0);
          car.add(new THREE.Mesh(noseGeo, bodyMat));
          sphere(car, 0.3, redMat, -carLen / 2 - 5.3, -0.4, 0.74, 8).castShadow = false;
          sphere(car, 0.3, redMat, -carLen / 2 - 5.3, -0.4, -0.74, 8).castShadow = false;
        }
        scene.add(car);
        cars.push(car);
      }
      const hsrU0 = t === 0 ? nearStationU : (ri === 0 ? [0.06, 0.56, 0.31, 0.81] : [0.16, 0.66, 0.41, 0.91])[t];
      trains.push({ type: 'hsr', path, dir, u: hsrU0, speed: t === 0 ? 0 : 48 + ri * 8 + (t % 2) * 4, spacing, cars, baseLen: carLen });
    }
  });


  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const tmp = {};
  function update(env, dt, time, camDist = 0) {
    const farHidden = camDist > 15000;
    if (farHidden) {
      for (const train of trains) for (const car of train.cars) car.visible = false;
      return;
    }
    for (const train of trains) {
      train.u = (((train.u + (train.dir * dt * train.speed) / (train.type === 'mono' ? train.M.L : train.path.length)) % 1) + 1) % 1;
      for (let i = 0; i < train.cars.length; i += 1) {
        if (train.type === 'mono') {
          const sOffset = (train.dir * i * train.spacing) / train.M.L;
          const u = (((train.u - sOffset) % 1) + 1) % 1;
          const s = u * train.M.L;
          const f = train.M.sampleAt(s, tmp);
          const car = train.cars[i];
          if (f.y < 0.2) {
            car.visible = false;
            continue;
          }
          car.visible = true;
          const fx = f.tx * train.dir;
          const fz = f.tz * train.dir;
          car.position.set(f.x, f.y + 1.45 + Math.sin(time * 2.2 + i) * 0.02, f.z);
          car.rotation.set(0, Math.atan2(-fz, fx), 0);
        } else {
          const u = (((train.u - (train.dir * i * train.spacing) / train.path.length) % 1) + 1) % 1;
          train.path.sample(u, pos, tan);
          const fx = tan.x * train.dir;
          const fz = tan.z * train.dir;
          const car = train.cars[i];
          car.visible = true;
          car.position.set(pos.x, 2.9 + Math.sin(time * 2.2 + i) * 0.02, pos.z);
          car.rotation.set(0, Math.atan2(-fz, fx), 0);
        }
      }
    }
  }
  return { update, count: trains.length, debug: { trains, hsrPaths } };
}

/* ------------------------------------------------------------------ */
/* 汇总                                                                */
/* ------------------------------------------------------------------ */

export function createLife(scene, data, landmarks) {
  const lifeGlows = new GlowSet();
  const traffic = createTraffic(scene, data, landmarks);
  const peds = createPedestrians(scene);
  const boats = createBoats(scene, data, lifeGlows);
  const trains = createTrains(scene, data, lifeGlows);

  function update(env, dt, state, time, camera, target) {
    const camDist = camera && target ? camera.position.distanceTo(target) : 0;
    lifeGlows.apply(env, time);
    traffic.update(env, dt, state, time, camDist);
    if (camDist < 9000) peds.update(dt, state, time);
    boats.update(env, dt, state, time, camDist);
    trains.update(env, dt, time, camDist);
  }

  return {
    update,
    stats: {
      vehicles: traffic.totalSlots,
      boats: boats.total,
      trains: trains.count,
    },
    debug: { traffic: traffic.debug, trains: trains.debug },
  };
}
