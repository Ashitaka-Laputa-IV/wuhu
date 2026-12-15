import * as THREE from 'three';
import { LANDMARKS, SPOTS } from '../config.js';
import {
  GlowSet,
  mulberry32,
  clamp,
  lerp,
  glowTexture,
  ribbonGeometry,
  buildPath,
  pointInPolygon,
  smoothstep,
} from '../utils.js';
import { MAT, add, box, cyl, cone, sphere, strut, hall, roofGeometry, signMesh, treeCluster, glowPoints, glow, std, lanternString } from './kit.js';
import { createBridge } from './bridges.js';
import { zheshanHeight, ZHESHAN, SHENSHAN, shenshanHeight } from '../city.js';

/* ------------------------------------------------------------------ */
/* 通用小工具                                                          */
/* ------------------------------------------------------------------ */

function fractionAtX(points, targetX) {
  const path = buildPath(points, { closed: false, smooth: true });
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i <= 500; i += 1) {
    const u = i / 500;
    path.sample(u, pos, tan);
    const d = Math.abs(pos.x - targetX);
    if (d < bestD) {
      bestD = d;
      best = u;
    }
  }
  return best;
}

function makeFountain({ x, z, baseY, radius = 11, jetCount = 12, count = 240, maxH = 30, size = 2.1, mode = 'jet', colorMode = 'cool', clock }) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const rnd = mulberry32(jetCount * 991 + count);
  const parts = [];
  for (let i = 0; i < count; i += 1) {
    const jet = i % jetCount;
    const a = (jet / jetCount) * Math.PI * 2 + (mode === 'ring' ? 0 : (rnd() - 0.5) * 0.12);
    const r0 = mode === 'ring' ? radius * (0.55 + rnd() * 0.45) : radius * (0.25 + rnd() * 0.6);
    parts.push({ jet, a, r0, phase: rnd(), speed: 0.45 + rnd() * 0.35, power: 0.55 + rnd() * 0.6, dr: (rnd() - 0.5) * 5, hue: rnd() });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size,
    map: glowTexture(),
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    sizeAttenuation: true,
    toneMapped: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const col = new THREE.Color();
  let localTime = 0;
  function tick(env, dt) {
    localTime += dt;
    const t = localTime;
    for (let i = 0; i < count; i += 1) {
      const p = parts[i];
      const life = (t * p.speed + p.phase) % 1;
      const arc = 4 * life * (1 - life);
      const h = maxH * p.power * arc;
      const out = p.r0 + life * (mode === 'ring' ? 2 + p.dr * 0.5 : 3.5 + p.dr);
      const px = x + Math.cos(p.a) * out;
      const pz = z + Math.sin(p.a) * out;
      positions[i * 3] = px;
      positions[i * 3 + 1] = baseY + h;
      positions[i * 3 + 2] = pz;
      if (colorMode === 'rainbow') {
        const hue = (p.hue * 0.35 + p.a / (Math.PI * 2) * 0.65 + t * 0.07) % 1;
        col.setHSL(hue, 0.85, 0.62);
        const fade = 0.55 + 0.45 * Math.sin(life * Math.PI);
        colors[i * 3] = col.r * fade;
        colors[i * 3 + 1] = col.g * fade;
        colors[i * 3 + 2] = col.b * fade;
      } else {
        col.setHSL(0.56 + p.hue * 0.06, 0.45, 0.72);
        const k = 0.55 + 0.45 * Math.sin(life * Math.PI);
        colors[i * 3] = col.r * k;
        colors[i * 3 + 1] = col.g * k;
        colors[i * 3 + 2] = col.b * k;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    mat.opacity = 0.32 + env.lights * 0.62;
  }
  void clock;
  return { points, tick };
}

/* ------------------------------------------------------------------ */
/* 中江塔                                                              */
/* ------------------------------------------------------------------ */

function buildZhongjiang(glows, hooks) {
  const [x, z] = SPOTS.zhongjiang;
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  const stone = std('#8f8c84', { roughness: 0.94 });
  const lightStone = MAT.lightStone();
  const darkStone = std('#5c5a56', { roughness: 0.95 });
  const brickGrey = std('#8d8b85', { roughness: 0.94 });
  const brickWarm = std('#96928a', { roughness: 0.94 });
  const brickRed = std('#8f5b49', { roughness: 0.9 });
  const tile = std('#333b45', { roughness: 0.72, metalness: 0.08, flatShading: true, side: THREE.DoubleSide });
  const tileDark = std('#262d36', { roughness: 0.75, flatShading: true, side: THREE.DoubleSide });
  const bronze = new THREE.MeshStandardMaterial({ color: '#9a8a68', metalness: 0.75, roughness: 0.42, emissive: '#7b5f2c', emissiveIntensity: 0.08 });
  glows.add(bronze, { base: 0.06, gain: 0.45, key: 'lights' });
  const nicheMat = glow('#2c2620', '#ffb65e', 0.2, { roughness: 0.6, side: THREE.DoubleSide });
  glows.add(nicheMat, { base: 0.03, gain: 1.8, key: 'lights' });

  // 圆形石材广场与八角台基
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(31, 56), std('#a7a196', { roughness: 0.95 }));
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = 0.2;
  plaza.receiveShadow = true;
  g.add(plaza);
  const ring = new THREE.Mesh(new THREE.RingGeometry(27.5, 30.5, 56), std('#8b857a', { roughness: 0.94 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.23;
  g.add(ring);
  cyl(g, 20.5, 22.4, 0.7, 8, darkStone, 0, 0.55, 0, Math.PI / 8);
  cyl(g, 17.6, 20.2, 2.4, 8, stone, 0, 2.1, 0, Math.PI / 8);
  cyl(g, 15.4, 17.2, 1.3, 8, lightStone, 0, 3.95, 0, Math.PI / 8);
  // 四面石阶
  for (const [sx, sz, ry] of [[0, 1, 0], [0, -1, 0], [1, 0, Math.PI / 2], [-1, 0, Math.PI / 2]]) {
    const steps = new THREE.Group();
    steps.position.set(sx * 20.6, 0.2, sz * 19.8);
    steps.rotation.y = ry;
    for (let k = 0; k < 5; k += 1) box(steps, 7.2, 0.5, 1.5 + k * 0.32, lightStone, 0, 0.25 + (4 - k) * 0.3, (k - 2) * 0.25, 0);
    g.add(steps);
  }

  // 五级八角楼阁式砖塔（青砖塔身、红砖叠涩、深色飞檐）
  const radii = [10.2, 9.2, 8.3, 7.4, 6.6];
  const bodyH = [8.0, 6.4, 5.7, 5.1, 4.5];
  let y = 4.55;
  for (let i = 0; i < 5; i += 1) {
    const r = radii[i];
    const bh = bodyH[i];
    const wallMat = i % 2 === 0 ? brickGrey : brickWarm;
    add(g, new THREE.CylinderGeometry(r * 0.93, r, bh, 8), wallMat, 0, y + bh / 2, 0, 0, Math.PI / 8, 0);
    // 红砖腰线与叠涩
    for (const frac of i === 0 ? [0.3, 0.66, 0.9] : [0.22, 0.82]) {
      add(g, new THREE.CylinderGeometry(r * (1.012 - (1 - frac) * 0.035), r * (1.018 - (1 - frac) * 0.035), 0.42, 8), brickRed, 0, y + bh * frac, 0, 0, Math.PI / 8, 0);
    }
    // 券窗（四面与斜角），底层以实墙为主
    const dirs = i === 0 ? [0, 2, 4, 6] : [0, 1, 2, 3, 4, 5, 6, 7];
    for (const k of dirs) {
      if (i === 0 && k % 2 === 1) continue;
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      const rr = r * (0.93 + 0.07 * (0.5 + 0.5 * (i / 4))) * 1.006;
      const win = box(g, k % 2 === 0 ? 2.2 : 1.5, bh * 0.26, 0.25, nicheMat, Math.cos(a) * rr, y + bh * 0.56, Math.sin(a) * rr, -a + Math.PI / 2);
      win.castShadow = false;
    }
    // 斗拱层（深色压顶 + 砖叠涩）
    add(g, new THREE.CylinderGeometry(r * 1.02, r * 1.04, 0.55, 8), brickRed, 0, y + bh - 0.25, 0, 0, Math.PI / 8, 0);
    add(g, new THREE.CylinderGeometry(r * 1.12, r * 1.0, 0.5, 8), brickGrey, 0, y + bh + 0.2, 0, 0, Math.PI / 8, 0);
    // 飞檐：下檐口 + 翘角 + 屋面
    const eaveBaseY = y + bh;
    add(g, new THREE.CylinderGeometry(r * 0.92, r * 1.34, 0.38, 8, 1, true), tileDark, 0, eaveBaseY + 0.42, 0, 0, Math.PI / 8, 0);
    add(g, new THREE.CylinderGeometry(r * 0.56, r * 1.4, 1.2, 8), tile, 0, eaveBaseY + 1.05, 0, 0, Math.PI / 8, 0);
    const tipR = r * 1.33;
    for (let k = 0; k < 8; k += 1) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      const tip = cone(g, 0.36 + i * 0.02, 2.0, 4, tileDark, Math.cos(a) * tipR, eaveBaseY + 1.08, Math.sin(a) * tipR);
      tip.rotation.z = -Math.cos(a) * 0.72;
      tip.rotation.x = Math.sin(a) * 0.72;
      tip.castShadow = false;
      // 檐角风铃
      const bell = sphere(g, 0.2, bronze, Math.cos(a) * tipR * 1.03, eaveBaseY + 0.36, Math.sin(a) * tipR * 1.03, 6);
      bell.castShadow = false;
    }
    y = eaveBaseY + 1.35;
  }
  // 攒尖顶与塔刹
  add(g, new THREE.CylinderGeometry(0.55, 7.9, 4.0, 8), tileDark, 0, y + 2.0, 0, 0, Math.PI / 8, 0);
  for (let k = 0; k < 8; k += 1) {
    const a = Math.PI / 8 + (k * Math.PI) / 4;
    const tip = cone(g, 0.4, 2.2, 4, tileDark, Math.cos(a) * 7.55, y + 0.92, Math.sin(a) * 7.55);
    tip.rotation.z = -Math.cos(a) * 0.72;
    tip.rotation.x = Math.sin(a) * 0.72;
  }
  const top = y + 4.0;
  cyl(g, 0.3, 0.42, 4.6, 8, bronze, 0, top + 1.8, 0);
  sphere(g, 1.0, bronze, 0, top + 2.0, 0, 14);
  add(g, new THREE.TorusGeometry(0.95, 0.16, 6, 18), bronze, 0, top + 3.0, 0, Math.PI / 2, 0, 0);
  sphere(g, 0.72, bronze, 0, top + 3.9, 0, 12);
  cone(g, 0.36, 3.8, 8, bronze, 0, top + 6.2, 0);

  // 塔基庭院灯与射灯
  const lampMat = glow('#ffe1ad', '#ffb257', 1.0, { roughness: 0.4 });
  glows.add(lampMat, { base: 0.15, gain: 2.6, key: 'lights' });
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    const lx = Math.cos(a) * 25.2;
    const lz = Math.sin(a) * 25.2;
    box(g, 1.1, 3.4, 1.1, stone, lx, 1.9, lz, -a);
    sphere(g, 0.55, lampMat, lx, 4.2, lz, 10);
  }
  const light = new THREE.PointLight('#ffb257', 0, 190, 2);
  light.position.set(0, 9, 0);
  g.add(light);
  hooks.push((env) => {
    light.intensity = env.lights * 900;
  });

  return { group: g, anchor: new THREE.Vector3(x, 52, z) };
}

function buildLinjiang(glows, hooks) {
  const b = createBridge({
    points: [[232, 2596], [246, 2623], [276, 2683], [296, 2721], [316, 2765], [331, 2814], [334, 2842], [345, 2932], [375, 3177]],
    width: 24,
    deckY: 5.8,
    rampLen: 110,
    towers: [
      {
        sFrac: 0.34,
        style: 'blade',
        height: 82,
        topSpread: 0.8,
        baseSpread: 8.5,
        lean: 0.032,
        legThick: 3.6,
        legDepth: 2.8,
        cableDs: [-110, -92, -75, -58, -42, -26, -12, 20, 36, 54, 72, 92, 112],
      },
    ],
    pierSpacing: 92,
    pierThickness: 1.3,
    deckColor: '#c3c4c0',
    towerColor: '#efeee8',
    cableColor: '#f2f3ef',
    cableRadius: 0.11,
    glowColor: '#ffcf8a',
    glowGain: 1.5,
    lampColor: [1.0, 0.8, 0.5],
    lampSize: 14,
    lampSpacing: 30,
    lampHeight: 7,
    glows,
    hooks,
    mainSpanOnly: true,
  });
  return { group: b.group, routePts: b.routePts, length: b.length, anchor: new THREE.Vector3(300, 84, 2860) };
}

function buildThirdBridge(glows, hooks) {
  const points = [[1186, -689], [962, -675], [725, -651], [522, -618], [317, -581], [34, -533], [-415, -408], [-1896, -228], [-2080, -214]];
  const sEast = fractionAtX(points, -946);
  const sWest = fractionAtX(points, -1534);
  const cableDs = [-150, -124, -100, -77, -56, -36, -18, 22, 42, 64, 88, 116, 148, 180];
  const b = createBridge({
    points,
    width: 34,
    deckY: 11.6,
    rampLen: 260,
    towers: [
      { sFrac: sEast, style: 'A', height: 128, topSpread: 6.2, baseSpread: 17.5, legThick: 5.0, legDepth: 4.4, cableDs },
      { sFrac: sWest, style: 'A', height: 128, topSpread: 6.2, baseSpread: 17.5, legThick: 5.0, legDepth: 4.4, cableDs },
    ],
    pierSpacing: 95,
    pierThickness: 2.0,
    deckColor: '#c9cdd0',
    towerColor: '#eef0f1',
    cableColor: '#f1f6fa',
    cableRadius: 0.16,
    glowColor: '#8fd9ff',
    glowGain: 1.9,
    lampColor: [0.74, 0.88, 1.0],
    lampSize: 16,
    lampSpacing: 40,
    lampHeight: 8,
    glows,
    hooks,
    mainSpanOnly: true,
    girderDepth: 6.4,
  });
  return { group: b.group, routePts: b.routePts, length: b.length, anchor: new THREE.Vector3(b.wp((sEast + sWest) / 2 * b.length, 0, 0).x, 146, b.wp((sEast + sWest) / 2 * b.length, 0, 0).z) };
}

function buildYangtzeBridge(glows, hooks) {
  const points = [[660, -3972], [322, -3936], [-600, -3892], [-1400, -3780], [-2040, -3672], [-3030, -3552], [-4385, -3428], [-4660, -3404]];
  const sEast = fractionAtX(points, -1830);
  const sWest = fractionAtX(points, -2260);
  const cableDs = [-176, -144, -114, -86, -60, -36, -16, 24, 46, 70, 96, 126, 160, 198];
  const b = createBridge({
    points,
    width: 27,
    deckY: 10.0,
    rampLen: 300,
    towers: [
      { sFrac: sEast, style: 'A', height: 96, topSpread: 4.8, baseSpread: 14.5, legThick: 4.4, legDepth: 3.8, cableDs },
      { sFrac: sWest, style: 'A', height: 96, topSpread: 4.8, baseSpread: 14.5, legThick: 4.4, legDepth: 3.8, cableDs },
    ],
    pierSpacing: 106,
    pierThickness: 1.9,
    deckColor: '#bcc0c1',
    towerColor: '#dedfd9',
    cableColor: '#e9eef1',
    cableRadius: 0.15,
    glowColor: '#ffd394',
    glowGain: 1.6,
    lampColor: [1.0, 0.8, 0.52],
    lampSize: 16,
    lampSpacing: 42,
    lampHeight: 8,
    glows,
    hooks,
    mainSpanOnly: true,
    girderDepth: 6.0,
  });
  const mid = b.wp((sEast + sWest) / 2 * b.length, 0, 0);
  return { group: b.group, routePts: b.routePts, length: b.length, anchor: new THREE.Vector3(mid.x, 118, mid.z) };
}

/* ------------------------------------------------------------------ */
/* 鸠兹广场                                                            */
/* ------------------------------------------------------------------ */

function buildJiuzi(glows, hooks) {
  const [x, z] = SPOTS.jiuzi;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const paved = std('#b6aa95', { roughness: 0.92 });
  const dark = std('#837d73', { roughness: 0.9 });
  const gold = new THREE.MeshStandardMaterial({ color: '#5e5038', metalness: 0.72, roughness: 0.38, emissive: '#3a2b12', emissiveIntensity: 0.08 });
  glows.add(gold, { base: 0.05, gain: 0.35, key: 'lights' });
  const goldDark = new THREE.MeshStandardMaterial({ color: '#3c3326', metalness: 0.65, roughness: 0.45 });

  // 广场铺装
  const disc = new THREE.Mesh(new THREE.CircleGeometry(74, 72), paved);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.22;
  disc.receiveShadow = true;
  g.add(disc);
  const ringSpecs = [[70, 74, '#8d867b', 0.26], [61, 64, '#a79c89', 0.27], [34, 37, '#988d7b', 0.28], [18.5, 21, '#9c907c', 0.28]];
  for (const [rIn, rOut, color, y] of ringSpecs) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(rIn, rOut, 72), std(color, { roughness: 0.9 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = y;
    g.add(ring);
  }
  // 放射线
  for (let k = 0; k < 16; k += 1) {
    const a = (k / 16) * Math.PI * 2;
    const bar = box(g, 52, 0.06, 0.9, dark, Math.cos(a) * 45, 0.26, Math.sin(a) * 45, -a);
    bar.castShadow = false;
  }

  // 水池
  cyl(g, 23.5, 25, 0.8, 48, std('#8f897e', { roughness: 0.85 }), 0, 0.45, 0);
  const water = new THREE.Mesh(new THREE.CircleGeometry(22, 48), new THREE.MeshStandardMaterial({ color: '#2a738b', roughness: 0.16, metalness: 0.25, emissive: '#12475d', emissiveIntensity: 0.2 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.9;
  g.add(water);
  add(g, new THREE.TorusGeometry(23, 0.65, 8, 56), MAT.lightStone(), 0, 0.95, 0, Math.PI / 2, 0, 0);

  // 基座与鎏金鸠兹鸟雕塑
  cyl(g, 5.6, 8.2, 4.4, 8, MAT.lightStone(), 0, 3.1, 0, Math.PI / 8);
  add(g, new THREE.TorusGeometry(5.5, 0.28, 8, 28), gold, 0, 5.35, 0, Math.PI / 2, 0, 0);
  const bird = new THREE.Group();
  bird.position.y = 5.4;
  // 躯干
  const body = add(bird, new THREE.ConeGeometry(3.4, 14, 10), gold, 0, 9.4, -0.4, -0.32, 0, 0);
  body.scale.z = 0.86;
  // 颈与头
  add(bird, new THREE.CylinderGeometry(1.25, 2.0, 6.2, 10), gold, 0, 17.2, 1.8, 0.28, 0, 0);
  sphere(bird, 2.25, gold, 0, 21.2, 3.0, 14);
  const beak = add(bird, new THREE.ConeGeometry(0.85, 4.6, 8), goldDark, 0, 21.6, 6.2, Math.PI / 2 - 0.12, 0, 0);
  beak.castShadow = true;
  // 冠羽
  for (const [dx, rz, h] of [[0, 0, 4.2], [-0.6, 0.35, 3.2], [0.6, -0.35, 3.2]]) {
    const feather = add(bird, new THREE.ConeGeometry(0.42, h, 6), goldDark, dx, 24.1, 1.4, -0.5, 0, rz);
    feather.castShadow = false;
  }
  // 尾羽
  for (const [dx, ry, rz, h] of [[0, 0, 0, 11], [-1.4, 0.18, 0.28, 9], [1.4, -0.18, -0.28, 9]]) {
    add(bird, new THREE.ConeGeometry(0.75, h, 6), goldDark, dx, 4.6, -4.2 + dx * 0.2, 2.75, ry, rz);
  }
  // 双翼（挤出成型的翼面）
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.quadraticCurveTo(5, 4.2, 13, 7.6);
  wingShape.quadraticCurveTo(20, 10.4, 27, 11.2);
  wingShape.quadraticCurveTo(22, 6.2, 15.5, 2.4);
  wingShape.quadraticCurveTo(9, -0.5, 4, -2.6);
  wingShape.quadraticCurveTo(1.6, -2.0, 0, -0.5);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.9, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 2 });
  wingGeo.translate(0, 0, -0.45);
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(wingGeo, gold);
    wing.position.set(side * 1.8, 14.2, 0.2);
    wing.scale.set(side * 0.56, 0.66, 1.0);
    wing.rotation.y = side * -0.42;
    wing.rotation.z = side * 0.2;
    wing.castShadow = true;
    bird.add(wing);
    // 第二层翼羽
    const wing2 = new THREE.Mesh(wingGeo, goldDark);
    wing2.position.set(side * 1.5, 11.4, 0.8);
    wing2.scale.set(side * 0.4, 0.46, 0.7);
    wing2.rotation.y = side * -0.34;
    wing2.rotation.z = side * 0.05;
    bird.add(wing2);
  }
  g.add(bird);

  // 弧形柱廊（广场东侧，对应实景中的弧形廊架）
  {
    const colMat = std('#b8b1a3', { roughness: 0.9 });
    const N = 13;
    let prev = null;
    for (let k = 0; k < N; k += 1) {
      const a = -0.95 + (k / (N - 1)) * 1.9;
      const px = Math.cos(a) * 66;
      const pz = Math.sin(a) * 66;
      cyl(g, 0.55, 0.68, 7.0, 10, colMat, px, 3.5 + 0.24, pz);
      box(g, 2.0, 0.6, 2.0, MAT.lightStone(), px, 0.55, pz);
      sphere(g, 0.42, glow('#ffe0a6', '#ffb65e', 0.6, { roughness: 0.4 }), px, 6.6, pz, 8).castShadow = false;
      if (prev) {
        const dx = px - prev[0];
        const dz = pz - prev[1];
        const len = Math.hypot(dx, dz) + 1.6;
        box(g, 1.3, 0.75, len, colMat, (px + prev[0]) / 2, 7.55, (pz + prev[1]) / 2, Math.atan2(dx, dz));
      }
      prev = [px, pz];
    }
  }

  // 喷泉（组内局部坐标）
  const fountain = makeFountain({ x: 0, z: 0, baseY: 0.95, radius: 13.5, jetCount: 14, count: 260, maxH: 30, size: 2.0, mode: 'ring', colorMode: 'cool' });
  g.add(fountain.points);

  // 广场灯环与树阵
  const ringPos = [];
  const ringCol = [];
  for (let k = 0; k < 28; k += 1) {
    const a = (k / 28) * Math.PI * 2;
    ringPos.push(Math.cos(a) * 65.5, 5.4, Math.sin(a) * 65.5);
    ringCol.push(1.0, 0.8, 0.52);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 5.2, 6), dark);
    pole.position.set(Math.cos(a) * 65.5, 2.8, Math.sin(a) * 65.5);
    g.add(pole);
  }
  const ringLights = glowPoints(ringPos, ringCol, { size: 15, opacity: 0 });
  g.add(ringLights);

  // 四周银杏与香樟
  const trees = [];
  const rnd = mulberry32(5521);
  for (let k = 0; k < 26; k += 1) {
    const a = (k / 26) * Math.PI * 2 + 0.1;
    if (Math.abs(Math.sin(a)) < 0.22 && Math.cos(a) > 0.7) continue; // 给东侧轨道留空
    const r = 82 + rnd() * 6;
    trees.push([Math.cos(a) * r, 0, Math.sin(a) * r]);
  }
  g.add(treeCluster(trees, { seed: 88, radius: [3.2, 4.6], trunk: [3.2, 4.6], palette: ['#c79a48', '#d3ad55', '#6b9a5e', '#7aa566'] }));

  // 射灯
  const spot = new THREE.PointLight('#ffe0b0', 0, 140, 2);
  spot.position.set(0, 26, 0);
  g.add(spot);
  const twinkle = glow('#f3cf7d', '#f2b94b', 1.0, { roughness: 0.4, metalness: 0.2 });
  glows.add(twinkle, { base: 0.15, gain: 2.2, key: 'lights' });
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    sphere(g, 0.5, twinkle, Math.cos(a) * 22, 1.4, Math.sin(a) * 22, 8);
  }

  hooks.push((env) => {
    ringLights.material.opacity = env.lights * 0.88;
    spot.intensity = env.lights * 1500;
  });
  return {
    group: g,
    anchor: new THREE.Vector3(x, 38, z),
    tick(env, dt) {
      fountain.tick(env, dt);
      ringLights.material.opacity = env.lights * 0.88;
    },
  };
}

/* ------------------------------------------------------------------ */
/* 镜湖                                                                */
/* ------------------------------------------------------------------ */

function buildJinghu(glows, hooks) {
  const g = new THREE.Group();
  const tile = MAT.tileDark();
  const wood = MAT.woodRed();
  const stone = MAT.lightStone();
  const glowBand = glow('#4a3624', '#ffbe64', 0.2, { roughness: 0.5, side: THREE.DoubleSide });
  glows.add(glowBand, { base: 0.05, gain: 2.6, key: 'lights' });
  const gold = new THREE.MeshStandardMaterial({ color: '#d8a63c', metalness: 0.85, roughness: 0.3, emissive: '#b88022', emissiveIntensity: 0.1 });
  glows.add(gold, { base: 0.08, gain: 0.55, key: 'lights' });

  function pavilion(px, pz, scale = 1) {
    const p = new THREE.Group();
    p.position.set(px, 0.3, pz);
    p.scale.setScalar(scale);
    add(p, new THREE.CylinderGeometry(9.5, 10.6, 1.3, 6), stone, 0, 0.65, 0, 0, Math.PI / 6, 0);
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2;
      cyl(p, 0.34, 0.4, 5.2, 8, wood, Math.cos(a) * 6.4, 3.9, Math.sin(a) * 6.4);
    }
    add(p, new THREE.CylinderGeometry(6.6, 6.9, 0.45, 6, 1, true), wood, 0, 5.6, 0, 0, Math.PI / 6, 0);
    add(p, new THREE.TorusGeometry(6.6, 0.2, 6, 24), wood, 0, 6.2, 0, Math.PI / 2, 0, 0);
    add(p, new THREE.CylinderGeometry(0.35, 11.6, 2.2, 6), tile, 0, 7.4, 0, 0, Math.PI / 6, 0);
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const tip = cone(p, 0.3, 1.4, 4, gold, Math.cos(a) * 10.8, 8.25, Math.sin(a) * 10.8);
      tip.rotation.z = -Math.cos(a) * 0.6;
      tip.rotation.x = Math.sin(a) * 0.6;
    }
    cyl(p, 2.6, 4.4, 1.6, 6, wood, 0, 8.9, 0, Math.PI / 6);
    add(p, new THREE.CylinderGeometry(0.25, 7.6, 2.0, 6), tile, 0, 10.4, 0, 0, Math.PI / 6, 0);
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const tip = cone(p, 0.25, 1.1, 4, gold, Math.cos(a) * 7.0, 11.15, Math.sin(a) * 7.0);
      tip.rotation.z = -Math.cos(a) * 0.6;
      tip.rotation.x = Math.sin(a) * 0.6;
    }
    sphere(p, 0.75, gold, 0, 12.1, 0, 12);
    cone(p, 0.3, 2.8, 6, gold, 0, 13.6, 0);
    add(p, new THREE.CylinderGeometry(6.3, 6.3, 1.5, 6, 1, true), glowBand, 0, 4.2, 0, 0, Math.PI / 6, 0);
    // 小岛草坡
    add(p, new THREE.CylinderGeometry(11.5, 13.5, 0.6, 24), std('#6f9864', { roughness: 1 }), 0, -0.1, 0);
    g.add(p);
  }
  pavilion(1478, 2227, 1.12);
  pavilion(1067, 2670, 0.74);

  // 音乐喷泉（东湖）
  const fountain = makeFountain({ x: 1310, z: 2465, baseY: 0.3, radius: 22, jetCount: 18, count: 420, maxH: 38, size: 1.7, mode: 'jet', colorMode: 'rainbow' });
  g.add(fountain.points);
  // 喷泉底环灯
  const baseLightMat = glow('#9fe6ff', '#52c8ff', 1.0, { roughness: 0.4 });
  glows.add(baseLightMat, { base: 0.12, gain: 2.4, key: 'lights' });
  for (let k = 0; k < 12; k += 1) {
    const a = (k / 12) * Math.PI * 2;
    sphere(g, 1.0, baseLightMat, 1310 + Math.cos(a) * 25, 0.9, 2465 + Math.sin(a) * 25, 8).castShadow = false;
  }

  // 环湖灯带与沿岸灯点
  const shorePos = [];
  const shoreCol = [];
  for (const lake of [{ x: 1363, z: 2415, rx: 238, rz: 184, n: 54 }, { x: 1057, z: 2480, rx: 212, rz: 224, n: 46 }]) {
    for (let k = 0; k < lake.n; k += 1) {
      const a = (k / lake.n) * Math.PI * 2;
      shorePos.push(lake.x + Math.cos(a) * lake.rx * 1.04, 4.0, lake.z + Math.sin(a) * lake.rz * 1.04);
      shoreCol.push(1.0, 0.78 + (k % 3) * 0.04, 0.5);
    }
  }
  const shoreLights = glowPoints(shorePos, shoreCol, { size: 17, opacity: 0 });
  g.add(shoreLights);

  // 荷叶
  {
    const rnd = mulberry32(909);
    const padGeo = new THREE.CircleGeometry(1, 10);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshStandardMaterial({ color: '#4f8a58', roughness: 0.8, side: THREE.DoubleSide });
    const pads = new THREE.InstancedMesh(padGeo, padMat, 140);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const flowerMat = new THREE.MeshStandardMaterial({ color: '#f3b3c4', roughness: 0.6, emissive: '#c36b86', emissiveIntensity: 0.08 });
    const flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), flowerMat, 22);
    let fi = 0;
    let pi = 0;
    let guard = 0;
    while (pi < 140 && guard < 1600) {
      guard += 1;
      const lake = rnd() < 0.6 ? { x: 1363, z: 2415, rx: 205, rz: 150 } : { x: 1057, z: 2480, rx: 180, rz: 190 };
      const a = rnd() * Math.PI * 2;
      const rr = 0.62 + rnd() * 0.38;
      const px = lake.x + Math.cos(a) * lake.rx * rr;
      const pz = lake.z + Math.sin(a) * lake.rz * rr;
      if (Math.hypot(px - 1478, pz - 2227) < 22 || Math.hypot(px - 1067, pz - 2670) < 20) continue;
      if (Math.hypot(px - 1310, pz - 2465) < 28) continue;
      const s = 1.2 + rnd() * 1.9;
      m4.compose(new THREE.Vector3(px, 0.24, pz), q, new THREE.Vector3(s, 1, s * (0.7 + rnd() * 0.4)));
      pads.setMatrixAt(pi, m4);
      if (rnd() < 0.16 && fi < 22) {
        m4.compose(new THREE.Vector3(px, 0.55, pz), q, new THREE.Vector3(0.45, 0.4, 0.45));
        flowers.setMatrixAt(fi, m4);
        fi += 1;
      }
      pi += 1;
    }
    pads.count = pi;
    flowers.count = fi;
    pads.instanceMatrix.needsUpdate = true;
    flowers.instanceMatrix.needsUpdate = true;
    g.add(pads, flowers);
  }

  // 画舫码头 / 水榭
  {
    const dock = new THREE.Group();
    dock.position.set(1560, 0.25, 2300);
    box(dock, 16, 0.8, 7, std('#b8a98e', { roughness: 0.85 }), 0, 0.4, 0);
    box(dock, 11, 4.2, 5.5, std('#7d3a2a', { roughness: 0.8 }), 0, 2.8, 0);
    const r = roofGeometry(12, 6.5, 2.6, 1.3);
    add(dock, r.geometry, tile, 0, 4.9, 0);
    add(dock, new THREE.CylinderGeometry(5.5, 5.5, 1.2, 4, 1, true), glowBand, 0, 2.9, 0, 0, Math.PI / 4, 0);
    g.add(dock);
    for (let k = 0; k < 6; k += 1) {
      cyl(dock, 0.18, 0.22, 3.4, 6, wood, -7 + k * 2.8, 1.9, 3.2);
    }
  }

  hooks.push((env) => {
    shoreLights.material.opacity = env.lights * 0.86;
  });
  return {
    group: g,
    anchor: new THREE.Vector3(1230, 16, 2450),
    tick(env, dt) {
      fountain.tick(env, dt);
      shoreLights.material.opacity = env.lights * 0.86;
    },
  };
}

/* ------------------------------------------------------------------ */
/* 赭山 · 广济寺 · 赭塔                                                */
/* ------------------------------------------------------------------ */

function buildZheshan(glows, hooks) {
  const g = new THREE.Group();

  // 赭山山体
  {
    const segs = 48;
    const rings = 20;
    const positions = [];
    const colors = [];
    const indices = [];
    const low = new THREE.Color('#5c8754');
    const mid = new THREE.Color('#828f59');
    const high = new THREE.Color('#9e6f50');
    const col = new THREE.Color();
    for (let ri = 0; ri <= rings; ri += 1) {
      const rr = ri / rings;
      for (let si = 0; si <= segs; si += 1) {
        const a = (si / segs) * Math.PI * 2;
        const wobble = 1 + 0.05 * Math.sin(a * 5 + rr * 6) + 0.035 * Math.cos(a * 3 - rr * 4);
        const x = ZHESHAN.x + Math.cos(a) * rr * ZHESHAN.rx * wobble;
        const z = ZHESHAN.z + Math.sin(a) * rr * ZHESHAN.rz * wobble;
        const h = zheshanHeight(x, z);
        const y = 0.19 + h + (ri === rings ? -1.0 : 0);
        positions.push(x, y, z);
        const f = clamp(h / ZHESHAN.h, 0, 1);
        if (f < 0.45) col.copy(low).lerp(mid, f / 0.45);
        else col.copy(mid).lerp(high, (f - 0.45) / 0.55);
        col.multiplyScalar(0.9 + 0.18 * ((Math.sin(x * 0.11) * Math.cos(z * 0.13) + 1) / 2));
        colors.push(col.r, col.g, col.b);
      }
    }
    for (let ri = 0; ri < rings; ri += 1) {
      for (let si = 0; si < segs; si += 1) {
        const a = ri * (segs + 1) + si;
        const b = a + segs + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const hillMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const hill = new THREE.Mesh(geo, hillMat);
    // 山体不接收实时阴影：低角度日光下阴影贴图会在坡面产生条纹并在镜头移动时闪烁
    hill.receiveShadow = false;
    hill.castShadow = true;
    g.add(hill);
  }

  // 山间小亭
  {
    const pav = new THREE.Group();
    const hx = ZHESHAN.x + 95;
    const hz = ZHESHAN.z - 40;
    pav.position.set(hx, zheshanHeight(hx, hz) + 0.1, hz);
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      cyl(pav, 0.26, 0.3, 4.2, 6, MAT.woodRed(), Math.cos(a) * 3.2, 2.1, Math.sin(a) * 3.2);
    }
    add(pav, new THREE.CylinderGeometry(0.2, 5.8, 2.4, 4), MAT.tileDark(), 0, 5.5, 0, 0, Math.PI / 4, 0);
    sphere(pav, 0.35, std('#d6a640', { metalness: 0.8, roughness: 0.3 }), 0, 7.0, 0, 8);
    g.add(pav);
  }

  // 广济寺建筑群
  const temple = new THREE.Group();
  temple.position.set(1560, 0, 1445);
  g.add(temple);
  const wallMat = std('#b24b35', { roughness: 0.86 });
  const capMat = MAT.tileDark();
  const stone = MAT.lightStone();
  const darkStone = MAT.darkStone();
  box(temple, 106, 0.5, 132, std('#b8b2a4', { roughness: 0.95 }), 0, 0.15, 0);
  box(temple, 92, 0.9, 118, stone, 0, 0.45, 0);

  // 院墙
  const addWall = (w, d, x, z) => {
    box(temple, w, 4.4, d, wallMat, x, 2.7, z);
    box(temple, w + 0.8, 0.55, d + 0.8, capMat, x, 5.15, z);
  };
  addWall(1.6, 116, -45.5, 0);
  addWall(1.6, 116, 45.5, 0);
  addWall(91, 1.6, 0, -57.5);
  addWall(34, 1.6, -28.5, 57.5);
  addWall(34, 1.6, 28.5, 57.5);

  const s = 0.5; // 地坪高度
  const placeHall = (cfg, x, z, ry = 0) => {
    const h = hall(cfg);
    h.group.position.set(x, s, z);
    h.group.rotation.y = ry;
    temple.add(h.group);
    return h;
  };
  // 山门
  placeHall({ w: 26, d: 10, wallH: 6.2, roofH: 4.6, baseH: 1.0, overhang: 2.6, wallColor: '#a94b36', roofGold: true, columns: 4, baseColor: '#bdb6a7' }, 0, 53);
  const gateSign = signMesh('广济寺', { width: 10, height: 2.6, bg: '#2a1b14', fg: '#f4d488', border: '#d4a645', glows, base: 0.3, gain: 1.6, pixelW: 512, pixelH: 128 });
  gateSign.position.set(0, s + 8.7, 58.75);
  temple.add(gateSign);
  // 天王殿
  placeHall({ w: 34, d: 15, wallH: 7.0, roofH: 5.2, baseH: 1.3, overhang: 2.8, wallColor: '#b3523a', roofGold: true, columns: 6, baseColor: '#c2bbab' }, 0, 22);
  // 大雄宝殿
  const main = placeHall({ w: 46, d: 22, wallH: 10.0, roofH: 8.0, baseH: 2.4, overhang: 3.4, wallColor: '#b05038', roofGold: true, columns: 7, baseColor: '#c5bead' }, 0, -18);
  const mainSign = signMesh('大雄宝殿', { width: 11, height: 2.8, bg: '#261812', fg: '#f6d98f', border: '#d4a645', glows, base: 0.3, gain: 1.6, pixelW: 512, pixelH: 128 });
  mainSign.position.set(0, s + 2.4 + 10 + 0.9, -18 + 13.6);
  temple.add(mainSign);
  // 藏经楼（重檐）
  const rearLower = placeHall({ w: 32, d: 15, wallH: 8.0, roofH: 4.8, baseH: 1.5, overhang: 2.6, wallColor: '#ab4c37', roofGold: true, columns: 5, baseColor: '#c2bbab' }, 0, -47);
  const rearUpper = placeHall({ w: 23, d: 10, wallH: 4.8, roofH: 4.2, baseH: 0.4, overhang: 2.4, wallColor: '#b5553d', roofGold: true, columns: 4, baseColor: '#c2bbab' }, 0, -47);
  rearUpper.group.position.y = s + 1.5 + 8.0 + 3.6;
  // 东西配殿
  placeHall({ w: 26, d: 11, wallH: 5.6, roofH: 4.4, baseH: 1.0, overhang: 2.2, wallColor: '#ae4e38', roofGold: true, columns: 4, baseColor: '#bdb6a7' }, -32, 2, Math.PI / 2);
  placeHall({ w: 26, d: 11, wallH: 5.6, roofH: 4.4, baseH: 1.0, overhang: 2.2, wallColor: '#ae4e38', roofGold: true, columns: 4, baseColor: '#bdb6a7' }, 32, 2, -Math.PI / 2);
  // 香炉
  {
    const bronze = new THREE.MeshStandardMaterial({ color: '#7a5a30', metalness: 0.75, roughness: 0.4 });
    cyl(temple, 2.0, 2.5, 2.4, 16, bronze, 0, s + 3.0, 5);
    for (let k = 0; k < 3; k += 1) {
      const a = (k / 3) * Math.PI * 2;
      cyl(temple, 0.22, 0.3, 2.0, 6, bronze, Math.cos(a) * 1.6, s + 1.0, 5 + Math.sin(a) * 1.6);
    }
    sphere(temple, 1.55, glow('#ffb04d', '#ff7a22', 1.2, { roughness: 0.6 }), 0, s + 4.35, 5, 10).scale.y = 0.5;
    glows.add(temple.children[temple.children.length - 1].material, { base: 0.25, gain: 1.8, key: 'lights' });
  }
  // 灯笼
  lanternString(temple, [-20, -5.5], [20, -5.5], 9, { y: s + 10.2, sag: 1.3, radius: 0.5, glows });
  // 寺院古树
  const trees = [];
  const rnd = mulberry32(1401);
  for (let k = 0; k < 22; k += 1) {
    const side = rnd() < 0.5 ? -1 : 1;
    trees.push([side * (50 + rnd() * 12), 0, -50 + rnd() * 104]);
  }
  for (let k = 0; k < 10; k += 1) trees.push([-40 + rnd() * 80, 0, 66 + rnd() * 14]);
  g.add(treeCluster(trees, { seed: 31, radius: [3.0, 4.3], trunk: [2.6, 4.0], palette: ['#4f7d50', '#5c8c56', '#6a9b5f', '#c49445'] }));

  // 赭塔（北宋砖塔）
  {
    const pag = new THREE.Group();
    pag.position.set(1480, 0.2, 1448);
    const brick = std('#a86a51', { roughness: 0.9 });
    const brickDark = std('#8e5643', { roughness: 0.9 });
    const pagWin = glow('#3d2a1f', '#ffb35a', 0.2, { roughness: 0.5, side: THREE.DoubleSide });
    glows.add(pagWin, { base: 0.04, gain: 2.2, key: 'lights' });
    cyl(pag, 8.6, 10.2, 2.6, 6, MAT.stone(), 0, 1.3, 0, Math.PI / 6);
    cyl(pag, 7.6, 8.4, 1.2, 6, stone, 0, 3.1, 0, Math.PI / 6);
    let y = 3.6;
    const rr = [5.4, 4.95, 4.5, 4.05, 3.6];
    const bh = [4.7, 4.2, 3.8, 3.5, 3.2];
    for (let i = 0; i < 5; i += 1) {
      add(pag, new THREE.CylinderGeometry(rr[i] * 0.9, rr[i], bh[i], 6), brick, 0, y + bh[i] / 2, 0, 0, Math.PI / 6, 0);
      // 券窗灯带
      add(pag, new THREE.CylinderGeometry(rr[i] * 1.008, rr[i] * 1.008, bh[i] * 0.3, 6, 1, true), pagWin, 0, y + bh[i] * 0.54, 0, 0, Math.PI / 6, 0);
      // 叠涩出檐
      add(pag, new THREE.CylinderGeometry(rr[i] * 0.72, rr[i] * 1.34, 0.7, 6), brickDark, 0, y + bh[i] + 0.35, 0, 0, Math.PI / 6, 0);
      add(pag, new THREE.CylinderGeometry(rr[i] * 0.9, rr[i] * 1.05, 0.5, 6), brick, 0, y + bh[i] + 0.85, 0, 0, Math.PI / 6, 0);
      y += bh[i] + 0.85;
    }
    add(pag, new THREE.CylinderGeometry(0.5, 4.4, 2.8, 6), brickDark, 0, y + 1.4, 0, 0, Math.PI / 6, 0);
    const top = y + 2.8;
    cyl(pag, 0.25, 0.4, 3.6, 8, brickDark, 0, top + 1.8, 0);
    sphere(pag, 0.85, brickDark, 0, top + 1.2, 0, 10);
    sphere(pag, 0.55, brickDark, 0, top + 2.8, 0, 10);
    cone(pag, 0.3, 2.6, 8, brickDark, 0, top + 4.9, 0);
    g.add(pag);
  }

  const templeLight = new THREE.PointLight('#ffbf73', 0, 180, 2);
  templeLight.position.set(1560, 16, 1450);
  g.add(templeLight);
  hooks.push((env) => {
    templeLight.intensity = env.lights * 1000;
  });

  return {
    group: g,
    anchor: new THREE.Vector3(1525, 62, 1220),
    tick() {},
  };
}


/* ------------------------------------------------------------------ */
/* 中山路步行街                                                         */
/* ------------------------------------------------------------------ */

function buildZhongshan(glows, hooks) {
  const g = new THREE.Group();
  const points = SPOTS.zhongshan;
  const path = buildPath(points, { closed: false, smooth: true });
  const len = path.length;
  const rnd = mulberry32(2020);
  const wood = MAT.woodRed();
  const tile = MAT.tileDark();
  const stone = MAT.lightStone();
  const gold = std('#d6a640', { metalness: 0.82, roughness: 0.32, emissive: '#b47c20', emissiveIntensity: 0.1 });
  glows.add(gold, { base: 0.08, gain: 0.55, key: 'lights' });
  const gateLantern = glow('#ff4d31', '#ff3c22', 1.5, { roughness: 0.45 });
  glows.add(gateLantern, { base: 0.25, gain: 2.2, key: 'lights' });

  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const frameAt = (u) => {
    path.sample(clamp(u, 0, 1), pos, tan);
    const hl = Math.hypot(tan.x, tan.z) || 1;
    const tx = tan.x / hl;
    const tz = tan.z / hl;
    return { x: pos.x, z: pos.z, tx, tz, lx: -tz, lz: tx };
  };

  const gate = (u, text) => {
    const f = frameAt(u);
    const gg = new THREE.Group();
    gg.position.set(f.x, 0, f.z);
    gg.rotation.y = -Math.atan2(f.tz, f.tx);
    for (const side of [-1, 1]) {
      cyl(gg, 0.62, 0.78, 11.5, 10, wood, 0, 5.75, side * 9.2);
      box(gg, 1.8, 0.7, 1.8, stone, 0, 0.35, side * 9.2);
      cyl(gg, 0.3, 0.4, 2.2, 8, gold, 0, 12.8, side * 9.2);
    }
    box(gg, 1.5, 1.0, 22, wood, 0, 10.6, 0);
    box(gg, 1.1, 0.6, 20.5, wood, 0, 12.1, 0);
    const roof = roofGeometry(22, 4.4, 2.4, 1.2);
    add(gg, roof.geometry, tile, 0, 12.5, 0, 0, Math.PI / 2, 0);
    for (const side of [-1, 1]) {
      const plaque = signMesh(text, { width: 12.5, height: 2.2, bg: '#7e1e16', fg: '#ffe5a8', border: '#e5bb5d', glows, base: 0.35, gain: 1.5, pixelW: 640, pixelH: 128 });
      plaque.position.set(side * 0.9, 9.25, 0);
      plaque.rotation.y = side * Math.PI / 2;
      gg.add(plaque);
    }
    for (const side of [-1, 1]) {
      for (const zz of [-9.2, 9.2]) {
        const lantern = sphere(gg, 0.72, gateLantern, 0, 8.5, zz - Math.sign(zz) * 1.4, 10);
        lantern.scale.y = 1.25;
      }
    }
    g.add(gg);
  };
  gate(0.012, '中山路步行街');
  gate(0.988, '中山路步行街');

  const shopTexts = [
    ['耿福兴', '#8f1f18', '#ffe6ad'], ['四季春', '#1f4a3b', '#ffe6ad'], ['芜湖小吃', '#a53a17', '#fff0c2'], ['虾籽面', '#1c3557', '#ffe7a8'],
    ['老字号', '#7b1f3a', '#ffdca0'], ['茶楼', '#234d3a', '#f7e7b8'], ['金饰', '#8a5a13', '#fff4d2'], ['张恒春', '#5c2c1b', '#ffe2a2'],
    ['镜湖', '#1d4563', '#fff0c2'], ['江鲜馆', '#27554d', '#ffe6ad'], ['糖画', '#9b2a18', '#ffe9b5'], ['糕点', '#7a421c', '#ffedc2'],
    ['文创', '#3b2f63', '#ffe6ad'], ['咖啡馆', '#3d2a22', '#ffe2b0'], ['丝绸', '#7e2740', '#ffe9bd'], ['徽菜', '#8b2c1c', '#ffe6ad'],
    ['冰室', '#1e5570', '#fff0cb'], ['书店', '#2d3f5e', '#ffe6ad'],
  ];
  const signCount = 24;
  for (let i = 0; i < signCount; i += 1) {
    const u = 0.055 + (i / (signCount - 1)) * 0.89;
    const f = frameAt(u);
    const side = i % 2 === 0 ? 1 : -1;
    const [text, bg, fg] = shopTexts[i % shopTexts.length];
    const lat = side * (8.5 + rnd() * 1.4);
    const h = 6.2 + rnd() * 3.0;
    const y = 6.0 + rnd() * 3.2;
    const sign = signMesh(text, { width: 2.3, height: h, bg, fg, border: '#e8c36c', vertical: true, pixelW: 384, pixelH: 128, glows, base: 0.4, gain: 1.9, brightness: 1.0 + rnd() * 0.25 });
    const sx = f.x + f.lx * lat;
    const sz = f.z + f.lz * lat;
    sign.position.set(sx, y + h / 2, sz);
    sign.rotation.y = Math.atan2(f.tx, f.tz) + (rnd() < 0.4 ? side * 0.3 : 0);
    g.add(sign);
    const pole = box(g, 0.2, y + h / 2, 0.2, MAT.steel(), sx - f.lx * side * 1.1, (y + h / 2) / 2, sz - f.lz * side * 1.1);
    pole.castShadow = false;
  }
  const crossTexts = [['芜湖步行街', '#8f1f18', '#ffe6ad'], ['镜湖商圈', '#1c3557', '#ffe6ad'], ['江城夜市', '#6a1d3d', '#ffe2a6'], ['皖江味道', '#27554d', '#ffe6ad']];
  for (let i = 0; i < 4; i += 1) {
    const f = frameAt(0.16 + i * 0.22);
    const [text, bg, fg] = crossTexts[i];
    const sign = signMesh(text, { width: 13.5, height: 2.3, bg, fg, border: '#e8c36c', pixelW: 640, pixelH: 128, glows, base: 0.35, gain: 1.8 });
    sign.position.set(f.x, 10.3, f.z);
    sign.rotation.y = Math.atan2(f.tx, f.tz);
    g.add(sign);
    for (const side of [-1, 1]) {
      cyl(g, 0.16, 0.22, 11.4, 6, MAT.steel(), f.x + f.lx * 7.4 * side, 5.7, f.z + f.lz * 7.4 * side);
    }
  }
  for (let i = 0; i < 5; i += 1) {
    const f = frameAt(0.08 + i * 0.19);
    lanternString(g, [f.x + f.lx * 7.0, f.z + f.lz * 7.0], [f.x - f.lx * 7.0, f.z - f.lz * 7.0], 9, { y: 7.6, sag: 1.2, radius: 0.5, glows });
  }
  const lampPos = [];
  const lampCol = [];
  for (let i = 0; i < 26; i += 1) {
    const f = frameAt(0.04 + (i / 25) * 0.92);
    const side = i % 2 === 0 ? 1 : -1;
    const px = f.x + f.lx * 7.0 * side;
    const pz = f.z + f.lz * 7.0 * side;
    cyl(g, 0.16, 0.24, 5.4, 6, MAT.steel(), px, 2.7, pz);
    lampPos.push(px, 5.8, pz);
    lampCol.push(1.0, 0.82, 0.55);
  }
  const lamps = glowPoints(lampPos, lampCol, { size: 13, opacity: 0 });
  g.add(lamps);
  hooks.push((env) => {
    lamps.material.opacity = env.lights * 0.92;
  });
  const mid = frameAt(0.5);
  return {
    group: g,
    anchor: new THREE.Vector3(mid.x, 15, mid.z),
    tick() {},
  };
}

/* ------------------------------------------------------------------ */
/* 芜湖站                                                              */
/* ------------------------------------------------------------------ */

function buildStation(glows, hooks) {
  const g = new THREE.Group();
  g.position.set(2948, 0, 305);
  // 与 OSM 芜湖站房轮廓一致，长轴约 17° 斜向东南
  g.rotation.y = -0.30;

  const white = std('#eef0ee', { roughness: 0.52, metalness: 0.12 });
  const whiteDim = std('#dfe3e2', { roughness: 0.6, metalness: 0.1 });
  const stone = std('#a9a69b', { roughness: 0.93 });
  const stoneLight = std('#c0bcb0', { roughness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: '#34566c', emissive: '#26536f', emissiveIntensity: 0.22, roughness: 0.18, metalness: 0.55 });
  const lobbyGlass = new THREE.MeshStandardMaterial({ color: '#5d7d8f', emissive: '#ffc377', emissiveIntensity: 0.3, roughness: 0.2, metalness: 0.45 });
  glows.add(lobbyGlass, { base: 0.08, gain: 1.5, key: 'lights' });
  const redSign = new THREE.MeshStandardMaterial({ color: '#a51f18', emissive: '#c0251b', emissiveIntensity: 0.35, roughness: 0.5 });
  glows.add(redSign, { base: 0.1, gain: 0.9, key: 'lights' });

  // 站前铺装
  box(g, 325, 0.26, 150, stone, 0, 0.15, 108);
  for (const sx of [-1, 1]) box(g, 10, 0.32, 148, stoneLight, sx * 146, 0.18, 108);
  for (let k = 0; k < 6; k += 1) {
    box(g, 152, 0.3 + k * 0.02, 2.6, stoneLight, 0, 0.16 + (6 - k) * 0.24, 46 + k * 2.3);
  }

  // 站房台基与主体
  box(g, 312, 3.4, 58, stone, 0, 1.7, 0);
  box(g, 308, 31.5, 44, whiteDim, 0, 18.7, 0);

  // 中央椭圆玻璃幕墙（正面）
  const ellA = 63;
  const ellB = 11.8;
  const ellCY = 18.0;
  const glassBack = box(g, 132, 27, 0.8, glass, 0, 18.2, 22.45);
  glassBack.castShadow = false;
  // 玻璃上的竖向分格
  for (let k = -4; k <= 4; k += 1) {
    box(g, 0.35, 24, 0.5, whiteDim, k * 13.4, 18.1, 23.0);
  }
  for (let k = -2; k <= 2; k += 1) {
    box(g, 116, 0.3, 0.5, whiteDim, 0, 18.1 + k * 4.3, 23.05);
  }

  // 白色横向百叶带：在椭圆两侧断开，形成真实的“眼睛”开口
  for (let y = 4.6; y <= 33.2; y += 2.05) {
    const dy = y - ellCY;
    if (Math.abs(dy) < ellB) {
      const xh = ellA * Math.sqrt(1 - (dy / ellB) ** 2);
      const segLen = 150 - xh - 4;
      if (segLen > 1) {
        for (const side of [-1, 1]) {
          const m = box(g, segLen, 0.48, 0.55, white, side * (xh + 4 + segLen / 2), y, 23.2);
          m.castShadow = false;
        }
      }
    } else {
      const m = box(g, 300, 0.48, 0.55, white, 0, y, 23.2);
      m.castShadow = false;
    }
  }
  // 椭圆周边白色包边
  const ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.11, 96), white);
  ring.scale.set(ellA + 3.5, ellB + 3.5, 1);
  ring.position.set(0, ellCY, 23.6);
  g.add(ring);
  const ringInner = new THREE.Mesh(new THREE.RingGeometry(0.955, 1.0, 96), whiteDim);
  ringInner.scale.set(ellA + 3.5, ellB + 3.5, 1);
  ringInner.position.set(0, ellCY, 23.65);
  g.add(ringInner);

  // 底部候车大厅、入口与雨棚
  box(g, 280, 6.2, 8.2, lobbyGlass, 0, 6.0, 27.0);
  for (let x = -128; x <= 128; x += 25.6) box(g, 1.2, 6.2, 0.9, white, x, 6.0, 31.3);
  for (const x of [-66, -22, 22, 66]) {
    box(g, 20, 4.9, 0.8, glass, x, 4.6, 31.2);
    box(g, 8.4, 2.2, 0.5, redSign, x, 3.7, 31.65).castShadow = false;
  }
  box(g, 300, 0.9, 13, white, 0, 9.9, 29.5);
  box(g, 288, 0.3, 0.5, glow('#ffd18a', '#ffc06a', 0.4), 0, 9.45, 35.8).castShadow = false;

  // 屋盖与“芜湖站”红字
  box(g, 316, 1.5, 52, white, 0, 34.7, 0);
  box(g, 316, 0.45, 1.1, whiteDim, 0, 35.7, 25.2);
  const sign = signMesh('芜湖站', {
    width: 30,
    height: 6.2,
    bg: '#f0f0ed',
    fg: '#b01c16',
    border: '#f0f0ed',
    pixelW: 640,
    pixelH: 128,
    glows,
    base: 0.2,
    gain: 0.55,
    font: '700 92px "Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif',
  });
  sign.position.set(0, 39.2, 24.8);
  sign.rotation.x = -0.08;
  g.add(sign);
  // 侧面水平百叶
  for (let y = 4.8; y <= 33; y += 2.05) {
    for (const side of [-1, 1]) box(g, 0.5, 0.45, 42, white, side * 154.5, y, 0).castShadow = false;
  }
  for (const side of [-1, 1]) {
    box(g, 4, 30, 38, glass, side * 150, 18.4, -2).castShadow = false;
    box(g, 7, 1.0, 46, white, side * 152, 34.0, 0);
  }

  // 站前树阵、灯柱与栏杆
  const trees = [];
  const rnd = mulberry32(4477);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 11; i += 1) trees.push([side * (157 + (i % 2) * 8), 0.25, 42 + i * 10 + rnd() * 3]);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i += 1) trees.push([side * (70 + i * 18), 0.25, 176 + rnd() * 4]);
  }
  g.add(treeCluster(trees, { seed: 77, radius: [2.6, 3.4], trunk: [2.8, 3.8], palette: ['#5c8a55', '#6a9a5f', '#7ba567'] }));
  const lampPos = [];
  const lampCol = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i += 1) {
      const x = side * 138;
      const z = 48 + i * 14;
      lampPos.push(x, 8.6, z);
      lampCol.push(1.0, 0.82, 0.56);
      cyl(g, 0.16, 0.26, 8.0, 6, MAT.steel(), x, 4.0, z);
    }
  }
  for (let i = 0; i < 9; i += 1) {
    const x = -96 + i * 24;
    lampPos.push(x, 8.2, 180);
    lampCol.push(1.0, 0.84, 0.58);
    cyl(g, 0.16, 0.26, 8.0, 6, MAT.steel(), x, 4.0, 180);
  }
  const lamps = glowPoints(lampPos, lampCol, { size: 12, opacity: 0 });
  g.add(lamps);
  // 广场外侧栏杆
  for (const side of [-1, 1]) {
    for (let z = 38; z <= 184; z += 5) box(g, 0.16, 1.4, 0.16, MAT.steel(), side * 164, 0.9, z);
    box(g, 0.2, 0.16, 150, MAT.steel(), side * 164, 1.55, 110);
  }
  hooks.push((env) => {
    lamps.material.opacity = env.lights * 0.9;
  });

  return {
    group: g,
    anchor: new THREE.Vector3(2948, 50, 305),
    tick() {},
  };
}

function distToPolyline2(x, z, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l2 = dx * dx + dz * dz || 1;
    const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1);
    const d = Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t));
    if (d < best) best = d;
  }
  return best;
}

function buildAncient(glows, hooks) {
  const g = new THREE.Group();
  const townRing = [
    [2050, 2990], [2250, 2970], [2285, 3150], [2250, 3300], [2275, 3490],
    [2250, 3610], [2215, 3670], [2040, 3600], [2020, 3460], [2070, 3350],
    [2055, 3170], [2095, 3070],
  ];
  const mainLane = [[2150, 2996], [2140, 3160], [2168, 3320], [2192, 3478], [2212, 3638]];
  const crossLane = [[2072, 3328], [2140, 3322], [2168, 3320], [2252, 3308]];
  const stone = std('#928b7f', { roughness: 0.92 });
  const stoneDark = std('#7c756a', { roughness: 0.92 });
  const mortar = std('#a59d8f', { roughness: 0.93 });
  const tile = MAT.tileDark();
  const wood = MAT.woodRed();
  const gold = std('#d2a23e', { metalness: 0.8, roughness: 0.35, emissive: '#a97a20', emissiveIntensity: 0.08 });
  glows.add(gold, { base: 0.08, gain: 0.5, key: 'lights' });

  // 城内铺地
  const groundShape = new THREE.Shape(townRing.map((p) => new THREE.Vector2(p[0], -p[1])));
  const groundGeo = new THREE.ShapeGeometry(groundShape);
  groundGeo.rotateX(-Math.PI / 2);
  const townGround = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ color: '#a9a08f', roughness: 0.96 }));
  townGround.position.y = 0.2;
  townGround.receiveShadow = true;
  g.add(townGround);

  // 城墙
  const wallH = 8.6;
  const wallT = 5.2;
  const wallSegs = [
    [[2050, 2990], [2131, 2983]], [[2169, 2980], [2250, 2970]],
    [[2250, 2970], [2285, 3150]], [[2285, 3150], [2250, 3300]], [[2250, 3300], [2275, 3490]],
    [[2275, 3490], [2250, 3610]], [[2040, 3600], [2020, 3460]], [[2020, 3460], [2070, 3350]],
    [[2070, 3350], [2055, 3170]], [[2055, 3170], [2095, 3070]], [[2095, 3070], [2050, 2990]],
  ];
  const merlonPos = [];
  const wallMat = std('#8e8679', { roughness: 0.93 });
  const wallMid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  function addWallSegment(a, b, gapAtA = 0, gapAtB = 0) {
    let ax = a[0];
    let az = a[1];
    let bx = b[0];
    let bz = b[1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1) return;
    const ux = (bx - ax) / len;
    const uz = (bz - az) / len;
    ax += ux * gapAtA;
    az += uz * gapAtA;
    bx -= ux * gapAtB;
    bz -= uz * gapAtB;
    const l2 = Math.hypot(bx - ax, bz - az);
    if (l2 < 4) return;
    const ry = -Math.atan2(bz - az, bx - ax);
    box(g, l2, wallH, wallT, wallMat, (ax + bx) / 2, wallH / 2 + 0.2, (az + bz) / 2, ry);
    box(g, l2 + 0.6, 0.5, wallT + 1.0, stone, (ax + bx) / 2, wallH + 0.35, (az + bz) / 2, ry);
    // 垛口
    const step = 6.2;
    for (let d = 2.5; d < l2 - 1.5; d += step) {
      const px = ax + ux * d;
      const pz = az + uz * d;
      merlonPos.push([px, wallH + 1.25, pz, ry, Math.abs(uz) > 0.6 ? 1.1 : 2.6, Math.abs(uz) > 0.6 ? 2.6 : 1.1]);
    }
  }
  for (let i = 0; i < wallSegs.length; i += 1) {
    addWallSegment(wallSegs[i][0], wallSegs[i][1]);
  }
  if (merlonPos.length) {
    const mm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), stone, merlonPos.length);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    merlonPos.forEach(([x, y, z, ry, sx, sz], i) => {
      e.set(0, ry, 0);
      q.setFromEuler(e);
      m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, 1.1, sz));
      mm.setMatrixAt(i, m4);
    });
    mm.castShadow = true;
    g.add(mm);
  }

  // 北门（德盛门）与南门长虹门
  function gateHouse(pos, name, facing = 1, scale = 1) {
    const gg = new THREE.Group();
    gg.position.set(pos[0], 0.2, pos[1]);
    gg.scale.setScalar(scale);
    box(gg, 34, wallH + 3.5, 12, wallMat, 0, (wallH + 3.5) / 2, 0);
    // 门洞
    box(gg, 10.5, 8.5, 12.6, std('#211c1a', { roughness: 1 }), 0, 4.6, 0).castShadow = false;
    add(gg, new THREE.TorusGeometry(5.25, 0.6, 6, 20, Math.PI), stoneDark, 0, 8.85, 6.35, 0, 0, 0);
    add(gg, new THREE.TorusGeometry(5.25, 0.6, 6, 20, Math.PI), stoneDark, 0, 8.85, -6.35, 0, 0, 0);
    // 城台垛口
    for (let x = -15; x <= 15; x += 3.75) {
      box(gg, 2.2, 1.3, 1.0, stone, x, wallH + 3.5 + 1.25, 5.4);
      box(gg, 2.2, 1.3, 1.0, stone, x, wallH + 3.5 + 1.25, -5.4);
    }
    // 城楼
    const h = hall({ w: 24, d: 8.5, wallH: 5.6, roofH: 4.2, baseH: 0.7, overhang: 2.4, wallColor: '#a74b36', roofGold: false, roofGreen: false, columns: 5, baseColor: '#a59d8f' });
    h.group.position.set(0, wallH + 3.4, 0);
    h.group.rotation.y = facing > 0 ? 0 : Math.PI;
    gg.add(h.group);
    const plaque = signMesh(name, { width: 9.5, height: 2.3, bg: '#2a1a14', fg: '#f5d58b', border: '#d3a44a', glows, base: 0.32, gain: 1.6, pixelW: 512, pixelH: 128 });
    plaque.position.set(0, wallH + 3.4 + 6.6, facing > 0 ? 5.5 : -5.5);
    plaque.rotation.y = facing > 0 ? 0 : Math.PI;
    gg.add(plaque);
    const lantern = glow('#ff4a2f', '#ff3820', 1.5, { roughness: 0.45 });
    glows.add(lantern, { base: 0.22, gain: 2.2, key: 'lights' });
    for (const x of [-7.8, 7.8]) {
      const l = sphere(gg, 0.85, lantern, x, wallH + 3.4 + 4.3, facing > 0 ? 6.2 : -6.2, 10);
      l.scale.y = 1.25;
    }
    g.add(gg);
  }
  gateHouse([2215, 3660], '长虹门', 1, 1.0);
  gateHouse([2150, 2974], '德盛门', -1, 0.82);

  // 街巷铺装
  const laneMat = new THREE.MeshStandardMaterial({ color: '#c6b18b', roughness: 0.92, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(ribbonGeometry(mainLane, 9.5, 0.26), laneMat));
  g.add(new THREE.Mesh(ribbonGeometry(crossLane, 6.5, 0.25), laneMat));

  // 徽派民居模板
  const sharedWall = std('#e9e3d7', { roughness: 0.9 });
  const sharedBase = std('#9b9487', { roughness: 0.93 });
  const sharedDoor = std('#5b3124', { roughness: 0.8 });
  const sharedColumn = MAT.woodRed();
  const roofCache = new Map();
  function oldHouse(w, d, wallH, roofH) {
    const hg = new THREE.Group();
    box(hg, w + 2.2, 0.9, d + 2.2, sharedBase, 0, 0.45, 0);
    box(hg, w, wallH, d, sharedWall, 0, 0.9 + wallH / 2, 0);
    box(hg, w * 0.42, wallH * 0.62, 0.3, sharedDoor, 0, 0.9 + wallH * 0.31, d / 2 + 0.16);
    for (const sx of [-w * 0.34, w * 0.34]) {
      cyl(hg, 0.24, 0.3, wallH, 6, sharedColumn, sx, 0.9 + wallH / 2, d / 2 + 0.75);
    }
    box(hg, w + 1.2, 0.4, 0.5, sharedColumn, 0, 0.9 + wallH - 0.2, d / 2 + 0.65);
    const key = `${Math.round(w)}_${Math.round(d)}_${roofH.toFixed(1)}`;
    let rg = roofCache.get(key);
    if (!rg) {
      rg = roofGeometry(w + 1.4, d + 1.4, roofH, 1.5);
      roofCache.set(key, rg);
    }
    add(hg, rg.geometry, tile, 0, 0.9 + wallH - 0.05, 0);
    box(hg, rg.ridgeHalf * 2 + 0.8, 0.4, 0.5, MAT.tileDark(), 0, 0.9 + wallH - 0.05 + rg.ridgeY + 0.2, 0);
    // 马头墙
    for (const side of [-1, 1]) {
      box(hg, 0.8, wallH + roofH * 0.7 + 1.4, d + 1.2, sharedWall, side * (w / 2 + 0.2), 0.9 + (wallH + roofH * 0.7 + 1.4) / 2 - 0.2, 0);
      box(hg, 1.25, 0.4, d + 1.8, MAT.tileDark(), side * (w / 2 + 0.2), 0.9 + wallH + roofH * 0.7 + 1.25, 0);
      box(hg, 0.8, 2.4, d * 0.5, sharedWall, side * (w / 2 + 0.2), 0.9 + wallH + roofH * 0.7 + 2.2, 0);
      box(hg, 1.25, 0.4, d * 0.5 + 0.6, MAT.tileDark(), side * (w / 2 + 0.2), 0.9 + wallH + roofH * 0.7 + 3.5, 0);
    }
    return hg;
  }

  const rnd = mulberry32(9091);
  const placed = [];
  let houseCount = 0;
  for (let gz = 3020; gz <= 3590; gz += 36) {
    for (let gx = 2060; gx <= 2265; gx += 34) {
      const x = gx + (rnd() - 0.5) * 10;
      const z = gz + (rnd() - 0.5) * 9;
      if (!pointInPolygon(x, z, townRing)) continue;
      // 距城墙至少 22m
      let edgeDist = Infinity;
      for (let i = 0; i < townRing.length; i += 1) edgeDist = Math.min(edgeDist, distToPolyline2(x, z, [townRing[i], townRing[(i + 1) % townRing.length]]));
      if (edgeDist < 22) continue;
      if (distToPolyline2(x, z, mainLane) < 11) continue;
      if (distToPolyline2(x, z, crossLane) < 8) continue;
      if (Math.hypot(x - 2150, z - 2980) < 38 || Math.hypot(x - 2215, z - 3655) < 42) continue;
      if (rnd() < 0.12) continue;
      const w = 16.5 + rnd() * 6.5;
      const d = 10.5 + rnd() * 3.2;
      const h = 3.8 + rnd() * 1.2;
      const rh = 2.7 + rnd() * 0.9;
      const ry = rnd() < 0.26 ? Math.PI / 2 : 0;
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < 22)) continue;
      const house = oldHouse(w, d, h, rh);
      house.position.set(x, 0.2, z);
      house.rotation.y = ry;
      g.add(house);
      placed.push([x, z]);
      houseCount += 1;
      if (houseCount >= 46) break;
    }
    if (houseCount >= 46) break;
  }

  // 灯笼点与灯串
  const lampPos = [];
  const lampCol = [];
  for (let s = 8; s < 650; s += 15) {
    const pathLane = buildPath(mainLane, { closed: false, smooth: true });
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    pathLane.sample(s / pathLane.length, pos, tan);
    for (const side of [-1, 1]) {
      lampPos.push(pos.x - tan.z * 0 + side * 5.4 * (tan.z > 0 ? 1 : 1) * 0, 5.7, pos.z);
      lampCol.push(1.0, 0.38, 0.22);
    }
  }
  // 沿主街两侧重新布置灯笼
  lampPos.length = 0;
  lampCol.length = 0;
  for (const [x0, z0] of placed.slice(0, 18)) {
    const sx = x0 + 10;
    const sz = z0 - 4;
    lampPos.push(sx, 5.2, sz);
    lampCol.push(1.0, 0.4, 0.24);
  }
  const lanePts = ribbonCenterline(mainLane, 14);
  for (const p of lanePts) {
    lampPos.push(p.x + p.lx * 5.2, 5.4, p.z + p.lz * 5.2, p.x - p.lx * 5.2, 5.4, p.z - p.lz * 5.2);
    lampCol.push(1.0, 0.36, 0.2, 1.0, 0.36, 0.2);
  }
  const lanternLights = glowPoints(lampPos, lampCol, { size: 13, opacity: 0 });
  g.add(lanternLights);
  lanternString(g, [2090, 3300], [2170, 3290], 7, { y: 8.0, sag: 1.2, radius: 0.5, glows });
  lanternString(g, [2150, 3120], [2142, 3200], 5, { y: 8.0, sag: 1.0, radius: 0.48, glows });
  lanternString(g, [2172, 3370], [2188, 3460], 6, { y: 8.0, sag: 1.0, radius: 0.48, glows });

  // 庭院树
  const trees = [];
  for (let i = 0; i < 10; i += 1) {
    const a = rnd() * Math.PI * 2;
    const rr = 60 + rnd() * 140;
    const tx = 2150 + Math.cos(a) * rr * 0.6;
    const tz = 3330 + Math.sin(a) * rr;
    if (pointInPolygon(tx, tz, townRing) && distToPolyline2(tx, tz, mainLane) > 9 && distToPolyline2(tx, tz, crossLane) > 8) trees.push([tx, 0.2, tz]);
  }
  g.add(treeCluster(trees, { seed: 11, radius: [2.6, 3.6], trunk: [2.4, 3.6], palette: ['#5b8a55', '#6c9a5f', '#c29146'] }));

  hooks.push((env) => {
    lanternLights.material.opacity = env.lights * 0.92;
  });
  return {
    group: g,
    anchor: new THREE.Vector3(2160, 32, 3330),
    tick() {},
  };
}

function ribbonCenterline(points, spacing) {
  const path = buildPath(points, { closed: false, smooth: true });
  const out = [];
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const n = Math.max(2, Math.floor(path.length / spacing));
  for (let i = 1; i < n; i += 1) {
    path.sample(i / n, pos, tan);
    const hl = Math.hypot(tan.x, tan.z) || 1;
    out.push({ x: pos.x, z: pos.z, lx: -tan.z / hl, lz: tan.x / hl });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 方特欢乐世界                                                         */
/* ------------------------------------------------------------------ */

function buildFantawild(glows, hooks) {
  const g = new THREE.Group();
  const cream = std('#f3e7e1', { roughness: 0.8 });
  const pink = std('#e9a9bd', { roughness: 0.78 });
  const blueRoof = std('#3f7fd0', { roughness: 0.5, flatShading: true });
  const blueDeep = std('#2f5fae', { roughness: 0.5, flatShading: true });
  const gold = std('#e3b14d', { metalness: 0.8, roughness: 0.32, emissive: '#a87a22', emissiveIntensity: 0.1 });
  glows.add(gold, { base: 0.08, gain: 0.6, key: 'lights' });
  const winMat = glow('#4a3322', '#ffc069', 0.2, { roughness: 0.5 });
  glows.add(winMat, { base: 0.06, gain: 2.4, key: 'lights' });
  const whiteSteel = std('#e5e9ec', { roughness: 0.5, metalness: 0.35 });
  const rnd = mulberry32(6688);

  /* ---------------- 童话城堡 ---------------- */
  const castle = new THREE.Group();
  castle.position.set(1420, 0, -2750);
  castle.scale.setScalar(1.5);
  box(castle, 30, 1.2, 24, MAT.lightStone(), 0, 0.6, 0);
  box(castle, 30, 9, 20, cream, 0, 5.6, 0);
  box(castle, 31, 1.0, 21, pink, 0, 10.4, 0);
  // 城垛
  for (let x = -14; x <= 14; x += 3.5) {
    box(castle, 1.9, 1.6, 1.2, cream, x, 11.7, 9.7);
    box(castle, 1.9, 1.6, 1.2, cream, x, 11.7, -9.7);
  }
  // 大门
  box(castle, 6.4, 7.6, 0.8, std('#3d2a2a', { roughness: 0.7 }), 0, 4.8, 10.2);
  add(castle, new THREE.TorusGeometry(3.2, 0.5, 6, 18, Math.PI), pink, 0, 8.6, 10.3, 0, 0, 0);
  const winFront = [-10, -5.5, 5.5, 10];
  for (const x of winFront) {
    box(castle, 1.6, 2.2, 0.3, winMat, x, 7.0, 10.15);
    box(castle, 1.6, 2.2, 0.3, winMat, x, 7.0, -10.15);
  }
  // 四角塔
  for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const tx = sx * 13;
    const tz = sz * 8.6;
    cyl(castle, 3.7, 4.1, 19, 12, cream, tx, 10, tz);
    cyl(castle, 4.5, 4.5, 1.2, 12, pink, tx, 19.7, tz);
    add(castle, new THREE.ConeGeometry(5.0, 8.6, 12), blueRoof, tx, 24.6, tz);
    sphere(castle, 0.55, gold, tx, 29.1, tz, 8);
    cyl(castle, 0.12, 0.14, 2.6, 5, gold, tx, 30.2, tz);
    box(castle, 1.3, 3.2, 0.3, winMat, tx, 14, tz + sz * 3.9);
  }
  // 主楼与尖顶
  box(castle, 15, 24, 15, cream, 0, 12.6, -1);
  box(castle, 16, 1.1, 16, pink, 0, 15.5, -1);
  box(castle, 16.5, 1.0, 16.5, pink, 0, 24.8, -1);
  add(castle, new THREE.ConeGeometry(10.4, 14, 8), blueRoof, 0, 32.4, -1, 0, Math.PI / 8, 0);
  add(castle, new THREE.ConeGeometry(7.6, 10.5, 8), blueDeep, 0, 30.4, -1, 0, Math.PI / 8, 0);
  cyl(castle, 0.16, 0.2, 7.5, 6, gold, 0, 42.4, -1);
  sphere(castle, 0.75, gold, 0, 46.3, -1, 10);
  // 旗帜
  add(castle, new THREE.PlaneGeometry(5.4, 3.1), new THREE.MeshBasicMaterial({ color: '#e6424b', side: THREE.DoubleSide }), 2.9, 44.8, -1, 0, 0, 0);
  for (const x of [-4.4, 0, 4.4]) {
    box(castle, 1.8, 3.2, 0.3, winMat, x, 20.5, 6.6);
    box(castle, 1.8, 3.2, 0.3, winMat, x, 19.0, -8.6);
  }
  box(castle, 3.6, 4.6, 0.3, winMat, 0, 10.6, 10.2);
  g.add(castle);

  /* ---------------- 摩天轮 ---------------- */
  const wheelRoot = new THREE.Group();
  wheelRoot.position.set(1550, 0, -3180);
  wheelRoot.rotation.y = -0.55;
  const hubY = 48;
  const R = 40;
  strut(wheelRoot, new THREE.Vector3(-17, 0, 0), new THREE.Vector3(0, hubY, 0), 2.0, whiteSteel, 2.0);
  strut(wheelRoot, new THREE.Vector3(17, 0, 0), new THREE.Vector3(0, hubY, 0), 2.0, whiteSteel, 2.0);
  strut(wheelRoot, new THREE.Vector3(-10, 17, 0), new THREE.Vector3(10, 17, 0), 1.2, whiteSteel, 1.2);
  box(wheelRoot, 44, 1.2, 14, MAT.lightStone(), 0, 0.6, 0);
  const hub = add(wheelRoot, new THREE.CylinderGeometry(3.4, 3.4, 5.2, 16), whiteSteel, 0, hubY, 0, Math.PI / 2, 0, 0);
  void hub;
  const wheel = new THREE.Group();
  wheel.position.set(0, hubY, 0);
  wheelRoot.add(wheel);
  add(wheel, new THREE.TorusGeometry(R, 1.0, 8, 72), whiteSteel, 0, 0, 0);
  add(wheel, new THREE.TorusGeometry(R - 3.6, 0.4, 6, 64), whiteSteel, 0, 0, 0);
  add(wheel, new THREE.TorusGeometry(R * 0.5, 0.35, 6, 48), whiteSteel, 0, 0, 0);
  sphere(wheel, 2.8, whiteSteel, 0, 0, 1.4, 12);
  const gondolaMats = ['#e35d6a', '#f2b143', '#4fb5d8', '#7fcf74', '#b678d8', '#f08d54'].map((c) => std(c, { roughness: 0.55 }));
  const ledCols = ['#ff6b9d', '#5fe0ff', '#ffd166', '#b58cff'];
  const ledMats = ledCols.map((c) => {
    const m = glow(c, c, 1.2, { roughness: 0.4 });
    glows.add(m, { base: 0.3, gain: 2.6, key: 'lights' });
    return m;
  });
  const spokes = 16;
  for (let i = 0; i < spokes; i += 1) {
    const a = (i / spokes) * Math.PI * 2;
    const rimP = new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0);
    strut(wheel, new THREE.Vector3(0, 0, 0), rimP, 0.55, whiteSteel, 0.55, true);
    strut(wheel, new THREE.Vector3(Math.cos(a) * (R - 3.6), Math.sin(a) * (R - 3.6), 0), new THREE.Vector3(Math.cos(a + Math.PI / spokes) * (R - 3.6), Math.sin(a + Math.PI / spokes) * (R - 3.6), 0), 0.32, whiteSteel, 0.32, true);
  }
  const gondolas = [];
  const gondolaCount = 12;
  for (let i = 0; i < gondolaCount; i += 1) {
    const a = (i / gondolaCount) * Math.PI * 2;
    const gp = new THREE.Group();
    gp.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
    const cabin = new THREE.Group();
    cyl(cabin, 2.5, 2.9, 3.8, 10, gondolaMats[i % gondolaMats.length], 0, -2.6, 0);
    cyl(cabin, 3.0, 3.0, 0.45, 10, whiteSteel, 0, -0.45, 0);
    add(cabin, new THREE.CylinderGeometry(2.55, 2.55, 1.15, 10, 1, true), winMat, 0, -2.2, 0);
    add(cabin, new THREE.TorusGeometry(2.75, 0.16, 5, 16), whiteSteel, 0, -4.5, 0, Math.PI / 2, 0, 0);
    gp.add(cabin);
    wheel.add(gp);
    gondolas.push({ cabin, baseAngle: a });
    if (i % 2 === 0) {
      const led = sphere(wheel, 0.85, ledMats[i % ledMats.length], Math.cos(a + Math.PI / gondolaCount) * R, Math.sin(a + Math.PI / gondolaCount) * R, 1.2, 8);
      led.castShadow = false;
    }
  }
  g.add(wheelRoot);
  // 摩天轮顶部灯带
  {
    const pos = [];
    const col = [];
    const c = new THREE.Color();
    for (let i = 0; i < 40; i += 1) {
      const a = (i / 40) * Math.PI * 2;
      pos.push(Math.cos(a) * R, hubY + Math.sin(a) * R, 0);
      c.set(ledCols[i % ledCols.length]);
      col.push(c.r, c.g, c.b);
    }
    const pts = glowPoints(pos, col, { size: 11, opacity: 0 });
    pts.material.sizeAttenuation = true;
    wheelRoot.add(pts);
    hooks.push((env) => {
      pts.material.opacity = env.lights * 0.95;
    });
  }

  /* ---------------- 过山车 ---------------- */
  const coasterPts = [];
  const ccx = 1358;
  const ccz = -3040;
  const crx = 86;
  const crz = 90;
  for (let i = 0; i < 120; i += 1) {
    const th = (i / 120) * Math.PI * 2;
    const x = ccx + Math.cos(th) * crx * (1 + 0.12 * Math.sin(3 * th + 0.4));
    const z = ccz + Math.sin(th) * crz * (1 + 0.08 * Math.cos(2 * th));
    const h = 5 + 25 * Math.pow(0.5 + 0.5 * Math.sin(th * 2 + 0.5), 1.7) + 8 * (0.5 + 0.5 * Math.sin(th * 3.0 + 1.2));
    coasterPts.push(new THREE.Vector3(x, h, z));
  }
  const coasterCurve = new THREE.CatmullRomCurve3(coasterPts, true, 'centripetal', 0.5);
  const coasterLen = coasterCurve.getLength();
  const coasterMat = std('#d9353f', { roughness: 0.45, metalness: 0.2 });
  const track = new THREE.Mesh(new THREE.TubeGeometry(coasterCurve, 260, 0.62, 6, true), coasterMat);
  track.castShadow = true;
  g.add(track);
  // 支撑立柱
  for (let i = 0; i < 26; i += 1) {
    const p = coasterCurve.getPointAt(i / 26);
    if (p.y < 4.5) continue;
    cyl(g, 0.34, 0.42, p.y - 0.4, 6, whiteSteel, p.x, (p.y - 0.4) / 2, p.z);
  }
  // 过山车列车
  const coasterTrain = new THREE.Group();
  const carMats = ['#f04c5a', '#ffb347', '#4cc3e8', '#8fd76b', '#c98be6'];
  const coasterCars = [];
  for (let i = 0; i < 5; i += 1) {
    const car = new THREE.Group();
    box(car, 7.5, 1.7, 2.6, std(carMats[i], { roughness: 0.4, metalness: 0.15 }), 0, 0.8, 0);
    box(car, 3.6, 0.2, 2.0, std('#2c2f36', { roughness: 0.6 }), -0.8, 1.8, 0);
    const gl = sphere(car, 0.42, winMat, 2.8, 1.9, 0, 6);
    gl.castShadow = false;
    coasterTrain.add(car);
    coasterCars.push(car);
  }
  g.add(coasterTrain);
  // 入口大门
  {
    const gate = new THREE.Group();
    gate.position.set(1400, 0, -2570);
    for (const sx of [-11, 11]) {
      cyl(gate, 1.1, 1.4, 13, 8, std('#f2b24a', { roughness: 0.55 }), sx, 6.5, 0);
      cone(gate, 2.3, 3.8, 8, blueRoof, sx, 15.0, 0);
      sphere(gate, 0.55, gold, sx, 17.2, 0, 8);
    }
    box(gate, 30, 1.4, 2.2, std('#e35d6a', { roughness: 0.55 }), 0, 11.2, 0);
    const arch = signMesh('方特欢乐世界', { width: 24, height: 4.2, bg: '#22427e', fg: '#ffe493', border: '#ffd166', pixelW: 768, pixelH: 128, glows, base: 0.35, gain: 1.8, brightness: 1.1 });
    arch.position.set(0, 11.4, 0.8);
    gate.add(arch);
    for (let k = 0; k < 7; k += 1) {
      const a = Math.PI * (k / 6);
      sphere(gate, 0.55, ledMats[k % ledMats.length], Math.cos(a) * 11, 13.2, 1.2, 8).castShadow = false;
    }
    g.add(gate);
  }
  // 乐园树阵与彩灯
  const trees = [];
  for (let i = 0; i < 46; i += 1) {
    const x = 1260 + rnd() * 400;
    const z = -3340 + rnd() * 600;
    if (Math.hypot(x - 1410, z + 2720) < 32) continue;
    if (Math.hypot(x - 1550, z + 3180) < 26) continue;
    if (Math.hypot((x - ccx) / (crx + 14), (z - ccz) / (crz + 14)) < 1) continue;
    if (x > 1680) continue;
    trees.push([x, 0, z]);
  }
  g.add(treeCluster(trees, { seed: 303, radius: [2.8, 4.2], trunk: [2.4, 3.8], palette: ['#5c8b55', '#6c9c61', '#82ad6a', '#e0a2b7'] }));

  let wheelAngle = 0;
  let trainU = 0;
  const tmpP = new THREE.Vector3();
  const tmpT = new THREE.Vector3();
  const prevP = new THREE.Vector3();
  return {
    group: g,
    anchor: new THREE.Vector3(1550, 96, -3180),
    tick(env, dt) {
      wheelAngle -= dt * 0.16;
      wheel.rotation.z = wheelAngle;
      for (const gd of gondolas) gd.cabin.rotation.z = -wheelAngle;
      trainU = (trainU + dt * 15 / coasterLen) % 1;
      coasterCurve.getPointAt(trainU, tmpP);
      coasterCurve.getTangentAt(trainU, tmpT);
      const yaw = -Math.atan2(tmpT.z, tmpT.x);
      const pitch = Math.asin(clamp(tmpT.y, -1, 1));
      for (let i = 0; i < coasterCars.length; i += 1) {
        const u = (trainU - i * 8.2 / coasterLen + 1) % 1;
        coasterCurve.getPointAt(u, tmpP);
        coasterCurve.getTangentAt(u, tmpT);
        coasterCars[i].position.set(tmpP.x, tmpP.y + 0.95, tmpP.z);
        coasterCars[i].rotation.set(0, 0, pitch);
        coasterCars[i].rotation.y = -Math.atan2(tmpT.z, tmpT.x);
        coasterCars[i].rotation.z = Math.asin(clamp(tmpT.y, -1, 1));
        void prevP;
        void yaw;
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* 滨江公园 · 老芜湖海关                                                */
/* ------------------------------------------------------------------ */

function buildBinjiang(glows, hooks) {
  const g = new THREE.Group();
  const cx = -325;
  const cz = 1623;
  const brick = std('#9b4c3b', { roughness: 0.88 });
  const brickDark = std('#7e3a2c', { roughness: 0.9 });
  const trim = std('#e3d9c4', { roughness: 0.82 });
  const stone = MAT.lightStone();
  const roofMat = MAT.tileDark();
  const winMat = glow('#3a2a20', '#ffc06a', 0.2, { roughness: 0.5 });
  glows.add(winMat, { base: 0.04, gain: 2.3, key: 'lights' });
  const clockMat = glow('#f2ead8', '#ffe4ad', 0.12, { roughness: 0.45 });
  glows.add(clockMat, { base: 0.12, gain: 0.95, key: 'lights' });
  const gold = std('#d8a640', { metalness: 0.82, roughness: 0.3, emissive: '#a87a22', emissiveIntensity: 0.1 });
  glows.add(gold, { base: 0.06, gain: 0.5, key: 'lights' });

  const b = new THREE.Group();
  b.position.set(cx, 0, cz);
  box(b, 36, 1.0, 40, stone, 0, 0.5, 0);
  box(b, 27, 15, 31, brick, 0, 9.0, 0);
  // 红砖水平线脚
  for (const y of [3.2, 16.4]) box(b, 28.2, 0.55, 32.2, trim, 0, y, 0);
  for (const sx of [-13.2, 13.2]) for (const sz of [-15.3, 15.3]) box(b, 1.6, 15.6, 1.6, trim, sx, 9.0, sz);
  const roof = roofGeometry(28, 32, 4.0, 0.9);
  add(b, roof.geometry, roofMat, 0, 17.1, 0);
  // 老虎窗
  for (const z of [-8, -1, 6]) {
    box(b, 3.0, 2.4, 2.2, brickDark, 0, 19.6, z);
    add(b, new THREE.ConeGeometry(2.2, 1.8, 4), roofMat, 0, 21.7, z, 0, Math.PI / 4, 0);
  }
  // 钟楼（前侧偏右，面向长江）
  const tx = 0;
  const tz = 10.2;
  box(b, 8.4, 27, 8.4, brick, tx, 14.5, tz);
  for (const y of [9.0, 18.0, 28.1]) box(b, 9.6, 0.7, 9.6, trim, tx, y, tz);
  // 钟面
  const faceGeo = new THREE.CircleGeometry(2.15, 28);
  const rimGeo = new THREE.TorusGeometry(2.25, 0.24, 8, 28);
  const handH = new THREE.BoxGeometry(0.28, 1.45, 0.12);
  const handM = new THREE.BoxGeometry(0.2, 2.0, 0.12);
  const handMat = std('#2b2622');
  const clockFaces = [
    { x: tx, y: 25.6, z: tz + 4.25, ry: 0 },
    { x: tx, y: 25.6, z: tz - 4.25, ry: Math.PI },
    { x: tx + 4.25, y: 25.6, z: tz, ry: Math.PI / 2 },
    { x: tx - 4.25, y: 25.6, z: tz, ry: -Math.PI / 2 },
  ];
  for (const f of clockFaces) {
    const face = new THREE.Mesh(faceGeo, clockMat);
    face.position.set(f.x, f.y, f.z);
    face.rotation.y = f.ry;
    b.add(face);
    const rim = new THREE.Mesh(rimGeo, gold);
    rim.position.set(f.x, f.y, f.z);
    rim.rotation.y = f.ry;
    b.add(rim);
    const hh = new THREE.Mesh(handH, handMat);
    const hm = new THREE.Mesh(handM, handMat);
    const nx = Math.sin(f.ry);
    const nz = Math.cos(f.ry);
    hh.position.set(f.x + nx * 0.08 + Math.cos(f.ry) * 0.35, f.y + 0.45, f.z + nz * 0.08 - Math.sin(f.ry) * 0.35);
    hh.rotation.set(0, f.ry, -0.78);
    hm.position.set(f.x + nx * 0.08 - Math.cos(f.ry) * 0.55, f.y + 0.15, f.z + nz * 0.08 + Math.sin(f.ry) * 0.55);
    hm.rotation.set(0, f.ry, 1.15);
    b.add(hh, hm);
  }
  // 钟楼顶部：开放钟亭 + 四坡尖顶
  box(b, 6.2, 4.6, 6.2, std('#dbcbb0', { roughness: 0.85 }), tx, 31.4, tz);
  for (const [ox, oz, w, d] of [[0, 3.2, 2.4, 0.35], [0, -3.2, 2.4, 0.35], [3.2, 0, 0.35, 2.4], [-3.2, 0, 0.35, 2.4]]) {
    box(b, w, 3.0, d, std('#3b2c22'), tx + ox, 31.4, tz + oz);
  }
  box(b, 7.2, 0.6, 7.2, trim, tx, 34.0, tz);
  add(b, new THREE.CylinderGeometry(0.12, 5.6, 5.6, 4), roofMat, tx, 37.0, tz, 0, Math.PI / 4, 0);
  cyl(b, 0.12, 0.16, 3.4, 6, gold, tx, 41.0, tz);
  sphere(b, 0.42, gold, tx, 42.9, tz, 10);
  // 主楼窗
  for (const sx of [-9.2, -3.4, 3.4, 9.2]) {
    for (const y of [7.0, 11.4]) {
      box(b, 1.9, 2.7, 0.25, winMat, sx, y, 15.6);
      box(b, 1.9, 2.7, 0.25, winMat, sx, y, -15.6);
    }
  }
  for (const sz of [-9, -2, 5, 11]) {
    for (const y of [7.0, 11.4]) {
      box(b, 0.25, 2.7, 1.9, winMat, 13.6, y, sz);
      box(b, 0.25, 2.7, 1.9, winMat, -13.6, y, sz);
    }
  }
  // 入口门廊与台阶
  for (const sx of [-5.2, -1.75, 1.75, 5.2]) cyl(b, 0.42, 0.5, 6.4, 8, trim, sx, 4.2, 16.6);
  box(b, 13, 0.9, 4.5, trim, 0, 7.6, 17.0);
  box(b, 4.4, 6.0, 0.4, std('#4a2b1f'), 0, 4.0, 15.8);
  for (let k = 0; k < 4; k += 1) box(b, 15 + k * 1.8, 0.28, 1.2, stone, 0, 0.14 + (3 - k) * 0.28, 19.6 + k * 1.1);
  // 院落围墙与树
  g.add(b);
  // 滨江步道
  const walk = [[-280, 1370], [-256, 1510], [-236, 1660], [-208, 1810], [-176, 1950], [-146, 2080]];
  g.add(new THREE.Mesh(ribbonGeometry(walk, 8.5, 0.23), new THREE.MeshStandardMaterial({ color: '#cdbf9e', roughness: 0.92, side: THREE.DoubleSide })));
  const path = buildPath(walk, { closed: false, smooth: true });
  const pos = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const lampPos = [];
  const lampCol = [];
  const treePts = [];
  const rnd = mulberry32(1801);
  const nPts = 14;
  for (let i = 0; i <= nPts; i += 1) {
    path.sample(i / nPts, pos, tan);
    const hl = Math.hypot(tan.x, tan.z) || 1;
    const lx = -tan.z / hl;
    const lz = tan.x / hl;
    const inward = lx > 0 ? 1 : -1; // 更靠内陆的一侧
    lampPos.push(pos.x + lx * 5.0 * inward, 6.4, pos.z + lz * 5.0 * inward);
    lampCol.push(1.0, 0.8, 0.52);
    cyl(g, 0.16, 0.24, 6.0, 6, MAT.steel(), pos.x + lx * 5.0 * inward, 3.0 + 0.2, pos.z + lz * 5.0 * inward);
    if (i < nPts) {
      const nx = pos.x + (tan.x / hl) * (path.length / nPts) * 0.5 + lx * 14 * inward;
      const nz = pos.z + (tan.z / hl) * (path.length / nPts) * 0.5 + lz * 14 * inward;
      treePts.push([nx + (rnd() - 0.5) * 6, 0.2, nz + (rnd() - 0.5) * 6]);
    }
  }
  // 公园内侧成片乔木
  for (let i = 0; i < 26; i += 1) {
    const wx = -300 + rnd() * 200;
    const wz = 1420 + rnd() * 600;
    if (Math.hypot(wx - cx, wz - cz) < 28) continue;
    if (Math.hypot(wx - 1040, wz - 2035) < 100) continue;
    treePts.push([wx, 0.2, wz]);
  }
  g.add(treeCluster(treePts, { seed: 1802, radius: [3.0, 4.4], trunk: [2.8, 4.2], palette: ['#557f52', '#628f59', '#719d62', '#c9984a'] }));
  const lamps = glowPoints(lampPos, lampCol, { size: 15, opacity: 0 });
  g.add(lamps);
  // 江岸栏杆
  const railGeo = ribbonGeometry(walk.map(([x, z]) => [x + 5.2, z]), 0.35, 1.25);
  g.add(new THREE.Mesh(railGeo, std('#7d807f', { roughness: 0.5, metalness: 0.4 })));
  hooks.push((env) => {
    lamps.material.opacity = env.lights * 0.9;
  });

  return {
    group: g,
    anchor: new THREE.Vector3(cx, 44, cz),
    tick() {},
  };
}

/* ------------------------------------------------------------------ */
/* 芜湖天主堂                                                          */
/* ------------------------------------------------------------------ */

function buildChurch(glows, hooks) {
  const g = new THREE.Group();
  g.position.set(214, 0, 2348);
  const brick = std('#9e4e3c', { roughness: 0.88 });
  const brickDark = std('#7e3b2d', { roughness: 0.9 });
  const trim = std('#e8decb', { roughness: 0.85 });
  const slate = MAT.tileDark();
  const gold = std('#d8a640', { metalness: 0.82, roughness: 0.3, emissive: '#a87a22', emissiveIntensity: 0.1 });
  glows.add(gold, { base: 0.06, gain: 0.55, key: 'lights' });
  const winMat = glow('#4b6b8c', '#ffc16c', 0.18, { roughness: 0.3, metalness: 0.3 });
  glows.add(winMat, { base: 0.06, gain: 2.0, key: 'lights' });
  const roseMat = glow('#5e82a8', '#ffc16c', 0.22, { roughness: 0.35, metalness: 0.25, side: THREE.DoubleSide });
  glows.add(roseMat, { base: 0.08, gain: 2.2, key: 'lights' });

  box(g, 42, 0.7, 54, MAT.lightStone(), 0, 0.35, 4);
  // 中殿
  box(g, 19, 13.5, 31, brick, 0, 7.45, 0);
  box(g, 20.4, 0.6, 32.4, trim, 0, 14.0, 0);
  const roof = roofGeometry(20.6, 32, 6.8, 0.7);
  add(g, roof.geometry, slate, 0, 14.2, 0);
  // 扶壁
  for (const sx of [-10.0, 10.0]) {
    for (let z = -12; z <= 12; z += 6) {
      box(g, 1.1, 11.5, 1.5, brickDark, sx, 6.4, z);
      add(g, new THREE.ConeGeometry(0.95, 1.8, 4), brickDark, sx, 13.3, z, 0, Math.PI / 4, 0);
    }
  }
  // 侧窗
  for (let z = -10; z <= 10; z += 5) {
    for (const sx of [-9.65, 9.65]) {
      add(g, new THREE.PlaneGeometry(1.5, 5.0), winMat, sx, 8.2, z, 0, sx > 0 ? Math.PI / 2 : -Math.PI / 2, 0, false);
    }
  }
  // 双塔立面（面向南 +z）
  for (const sx of [-8.6, 8.6]) {
    box(g, 6.8, 24, 6.8, brick, sx, 12.7, 16.5);
    for (const y of [8.0, 24.6]) box(g, 7.6, 0.65, 7.6, trim, sx, y, 16.5);
    // 钟楼开口
    for (const [ox, oz, w, d] of [[0, 3.45, 2.2, 0.25], [0, -3.45, 2.2, 0.25], [3.45, 0, 0.25, 2.2], [-3.45, 0, 0.25, 2.2]]) {
      box(g, w, 4.2, d, std('#3a2a24'), sx + ox, 20.2, 16.5 + oz);
    }
    // 尖顶
    add(g, new THREE.ConeGeometry(4.6, 9.0, 8), slate, sx, 29.8, 16.5, 0, Math.PI / 8, 0);
    box(g, 0.34, 4.0, 0.34, gold, sx, 36.6, 16.5);
    box(g, 2.0, 0.34, 0.34, gold, sx, 37.1, 16.5);
  }
  // 立面山墙
  box(g, 11.2, 17.5, 2.2, brick, 0, 9.2, 15.9);
  add(g, new THREE.ConeGeometry(8.2, 4.8, 4), brickDark, 0, 20.3, 15.9, 0, Math.PI / 4, 0);
  // 玫瑰窗
  const rose = new THREE.Mesh(new THREE.CircleGeometry(2.7, 28), roseMat);
  rose.position.set(0, 16.2, 17.15);
  g.add(rose);
  add(g, new THREE.TorusGeometry(2.8, 0.28, 8, 28), trim, 0, 16.2, 17.2, 0, 0, 0, false);
  add(g, new THREE.TorusGeometry(1.2, 0.16, 6, 20), trim, 0, 16.2, 17.25, 0, 0, 0, false);
  // 大门与台阶
  box(g, 4.8, 7.2, 0.5, std('#4b2a1e', { roughness: 0.75 }), 0, 4.2, 17.15);
  add(g, new THREE.TorusGeometry(2.4, 0.34, 6, 20, Math.PI), trim, 0, 7.8, 17.35, 0, 0, 0, false);
  for (let k = 0; k < 4; k += 1) box(g, 13 + k * 2, 0.3, 1.3, MAT.lightStone(), 0, 0.15 + (3 - k) * 0.3, 22.0 + k * 1.2);
  // 院内树
  const trees = [[-15, 0.2, 23], [15, 0.2, 23], [-17, 0.2, 6], [17, 0.2, 2], [-14, 0.2, -12], [14, 0.2, -13]];
  g.add(treeCluster(trees, { seed: 66, radius: [2.2, 3.2], trunk: [2.6, 3.6], palette: ['#5c8a56', '#6c9b60', '#4f7d50'] }));
  const lampPos = [];
  const lampCol = [];
  for (const sx of [-5.4, 5.4]) {
    for (const z of [20.5, 25.5]) {
      cyl(g, 0.14, 0.22, 4.8, 6, MAT.steel(), sx, 2.4, z);
      lampPos.push(sx, 5.2, z);
      lampCol.push(1.0, 0.82, 0.56);
    }
  }
  const lamps = glowPoints(lampPos, lampCol, { size: 11, opacity: 0 });
  g.add(lamps);
  hooks.push((env) => {
    lamps.material.opacity = env.lights * 0.9;
  });
  return {
    group: g,
    anchor: new THREE.Vector3(214, 39, 2348),
    tick() {},
  };
}

/* ------------------------------------------------------------------ */
/* 芜湖奥体中心                                                        */
/* ------------------------------------------------------------------ */

function buildStadium(glows, hooks) {
  const g = new THREE.Group();
  const cx = 2000;
  const cz = 4630;
  const rx = 152;
  const rz = 118;
  const white = std('#eef0f1', { roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
  const shadowMat = std('#8a95a2', { roughness: 0.85, side: THREE.DoubleSide });
  const glowRim = glow('#e8f4ff', '#a9dcff', 0.35, { roughness: 0.4 });
  glows.add(glowRim, { base: 0.12, gain: 2.0, key: 'lights' });

  // 场地
  box(g, 420, 0.5, 360, std('#a9a495', { roughness: 0.94 }), cx, 0.2, cz);
  const pitch = new THREE.Mesh(new THREE.CircleGeometry(1, 56), std('#5f9959', { roughness: 0.95 }));
  pitch.rotation.x = -Math.PI / 2;
  pitch.scale.set(rx * 0.56, rz * 0.52, 1);
  pitch.position.set(cx, 0.75, cz);
  g.add(pitch);
  const track = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.94, 72), std('#c1624b', { roughness: 0.9, side: THREE.DoubleSide }));
  track.rotation.x = -Math.PI / 2;
  track.scale.set(rx, rz, 1);
  track.position.set(cx, 0.7, cz);
  g.add(track);
  // 看台
  const stands = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 1.03, 15, 64, 1, true), shadowMat);
  stands.scale.set(rx, 1, rz);
  stands.position.set(cx, 8.6, cz);
  g.add(stands);
  // 外立面
  const facade = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.14, 19, 64, 1, true), white);
  facade.scale.set(rx, 1, rz);
  facade.position.set(cx, 9.7, cz);
  facade.castShadow = true;
  g.add(facade);
  // 环形屋盖
  const roof = new THREE.Mesh(new THREE.RingGeometry(0.62, 1.11, 72), white);
  roof.rotation.x = -Math.PI / 2;
  roof.scale.set(rx, rz, 1);
  roof.position.set(cx, 21.8, cz);
  roof.castShadow = true;
  g.add(roof);
  // 屋盖内缘灯带
  const rimGeo = new THREE.TorusGeometry(0.635, 0.014, 8, 96);
  const rim = new THREE.Mesh(rimGeo, glowRim);
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(rx, rz, 1);
  rim.position.set(cx, 21.6, cz);
  rim.castShadow = false;
  g.add(rim);
  const rim2 = rim.clone();
  rim2.scale.set(rx * 1.095, rz * 1.095, 1);
  rim2.position.y = 21.3;
  g.add(rim2);
  // 立面竖向肋
  for (let k = 0; k < 36; k += 1) {
    const a = (k / 36) * Math.PI * 2;
    const x = cx + Math.cos(a) * rx * 1.11;
    const z = cz + Math.sin(a) * rz * 1.11;
    box(g, 2.2, 19, 1.8, std('#dfe3e6', { roughness: 0.6 }), x, 9.7, z, -a + Math.PI / 2);
  }
  // 四座灯塔
  const lampPos = [];
  const lampCol = [];
  const pylonMat = std('#cfd4d8', { roughness: 0.6, metalness: 0.3 });
  for (let k = 0; k < 4; k += 1) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const x = cx + Math.cos(a) * rx * 1.0;
    const z = cz + Math.sin(a) * rz * 1.0;
    cyl(g, 0.55, 0.95, 46, 8, pylonMat, x, 23, z);
    const panel = box(g, 13, 4.2, 1.0, glowRim, x - Math.cos(a) * 2.2, 46.5, z - Math.sin(a) * 2.2, -a + Math.PI / 2);
    panel.castShadow = false;
    lampPos.push(x, 48.8, z);
    lampCol.push(0.86, 0.93, 1.0);
  }
  const lamps = glowPoints(lampPos, lampCol, { size: 34, opacity: 0 });
  g.add(lamps);
  hooks.push((env) => {
    lamps.material.opacity = env.lights * 0.95;
  });
  return {
    group: g,
    anchor: new THREE.Vector3(cx, 52, cz),
    tick() {},
  };
}

function buildShenshan(glows, hooks) {
  const g = new THREE.Group();
  const C = SHENSHAN;

  // 神山双峰山体
  {
    const segs = 56;
    const rings = 22;
    const positions = [];
    const colors = [];
    const indices = [];
    const low = new THREE.Color('#4c7b52');
    const mid = new THREE.Color('#63855a');
    const high = new THREE.Color('#7b8a5c');
    const col = new THREE.Color();
    for (let ri = 0; ri <= rings; ri += 1) {
      const rr = ri / rings;
      for (let si = 0; si <= segs; si += 1) {
        const a = (si / segs) * Math.PI * 2;
        const wobble = 1 + 0.055 * Math.sin(a * 4 + rr * 5 + 0.6) + 0.035 * Math.cos(a * 3 - rr * 4);
        const x = C.x + Math.cos(a) * rr * C.rx * wobble;
        const z = C.z + Math.sin(a) * rr * C.rz * wobble;
        const h = shenshanHeight(x, z);
        const y = 0.19 + h + (ri === rings ? -1.0 : 0);
        positions.push(x, y, z);
        const f = clamp(h / 72, 0, 1);
        if (f < 0.62) col.copy(low).lerp(mid, f / 0.62);
        else col.copy(mid).lerp(high, (f - 0.62) / 0.38);
        col.multiplyScalar(0.9 + 0.18 * ((Math.sin(x * 0.09) * Math.cos(z * 0.11) + 1) / 2));
        colors.push(col.r, col.g, col.b);
      }
    }
    for (let ri = 0; ri < rings; ri += 1) {
      for (let si = 0; si < segs; si += 1) {
        const a = ri * (segs + 1) + si;
        const b = a + segs + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const hillMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    const hill = new THREE.Mesh(geo, hillMat);
    // 山体不接收实时阴影：低角度日光下阴影贴图会在坡面产生条纹并在镜头移动时闪烁
    hill.receiveShadow = false;
    hill.castShadow = true;
    g.add(hill);
  }

  const tile = MAT.tileDark();
  const wood = MAT.woodRed();
  const stone = MAT.lightStone();
  const gold = std('#c9a45c', { metalness: 0.6, roughness: 0.4, emissive: '#8a6428', emissiveIntensity: 0.08 });
  const winMat = glow('#3c2e20', '#ffbd68', 0.2, { roughness: 0.5, side: THREE.DoubleSide });
  glows.add(winMat, { base: 0.04, gain: 1.8, key: 'lights' });

  function pavilion(px, pz, scale, withDeck = true) {
    const p = new THREE.Group();
    const hy = shenshanHeight(px, pz);
    p.position.set(px, Math.max(0.3, hy - 0.5), pz);
    p.scale.setScalar(scale);
    if (withDeck) {
      add(p, new THREE.CylinderGeometry(13, 14, 1.2, 8), stone, 0, 0.2, 0, 0, Math.PI / 8, 0);
      for (let k = 0; k < 8; k += 1) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        box(p, 0.28, 2.4, 0.28, stone, Math.cos(a) * 12.4, 1.9, Math.sin(a) * 12.4, -a);
        cyl(p, 0.35, 0.42, 0.8, 8, wood, Math.cos(a) * 12.4, 3.4, Math.sin(a) * 12.4);
      }
    }
    add(p, new THREE.CylinderGeometry(7.2, 8.2, 1.1, 6), stone, 0, 0.9, 0, 0, Math.PI / 6, 0);
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2;
      cyl(p, 0.3, 0.36, 5.4, 8, wood, Math.cos(a) * 5.4, 4.2, Math.sin(a) * 5.4);
    }
    add(p, new THREE.CylinderGeometry(5.4, 5.4, 1.1, 6, 1, true), winMat, 0, 4.3, 0, 0, Math.PI / 6, 0);
    add(p, new THREE.TorusGeometry(5.6, 0.18, 6, 24), wood, 0, 6.3, 0, Math.PI / 2, 0, 0);
    add(p, new THREE.CylinderGeometry(0.35, 10.2, 2.1, 6), tile, 0, 7.5, 0, 0, Math.PI / 6, 0);
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const tip = cone(p, 0.28, 1.3, 4, gold, Math.cos(a) * 9.5, 8.35, Math.sin(a) * 9.5);
      tip.rotation.z = -Math.cos(a) * 0.65;
      tip.rotation.x = Math.sin(a) * 0.65;
      tip.castShadow = false;
    }
    cyl(p, 2.0, 3.4, 1.3, 6, wood, 0, 9.2, 0, Math.PI / 6);
    add(p, new THREE.CylinderGeometry(0.22, 6.4, 1.9, 6), tile, 0, 10.8, 0, 0, Math.PI / 6, 0);
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
      const tip = cone(p, 0.24, 1.0, 4, gold, Math.cos(a) * 5.9, 11.55, Math.sin(a) * 5.9);
      tip.rotation.z = -Math.cos(a) * 0.65;
      tip.rotation.x = Math.sin(a) * 0.65;
      tip.castShadow = false;
    }
    sphere(p, 0.65, gold, 0, 12.5, 0, 10);
    cone(p, 0.26, 2.4, 6, gold, 0, 13.8, 0);
    g.add(p);
    return p;
  }
  pavilion(C.x + 20, C.z - 10, 1.05, true);
  pavilion(C.x + 150, C.z + 190, 0.62, false);

  // 神山阁：三重檐观景楼，强化山体轮廓
  {
    const t = new THREE.Group();
    const px = C.x + 12;
    const pz = C.z - 18;
    t.position.set(px, Math.max(0.3, shenshanHeight(px, pz) - 0.8), pz);
    t.scale.setScalar(1.85);
    add(t, new THREE.CylinderGeometry(11, 12.5, 1.4, 8), stone, 0, 0.3, 0, 0, Math.PI / 8, 0);
    add(t, new THREE.CylinderGeometry(9.6, 10.4, 0.6, 8), tile, 0, 1.2, 0, 0, Math.PI / 8, 0);
    for (const [i, r, bh, by] of [[0, 7.4, 4.9, 1.6], [1, 5.6, 4.1, 7.0], [2, 3.9, 3.4, 11.9]]) {
      add(t, new THREE.CylinderGeometry(r * 0.92, r, bh, 8), std(i % 2 ? '#8e4635' : '#9b4f3b', { roughness: 0.82 }), 0, by + bh / 2, 0, 0, Math.PI / 8, 0);
      for (let k = 0; k < 8; k += 1) {
        const a = Math.PI / 8 + (k * Math.PI) / 4;
        cyl(t, 0.24, 0.3, bh + 0.25, 8, wood, Math.cos(a) * r * 1.02, by + bh / 2, Math.sin(a) * r * 1.02);
      }
      add(t, new THREE.CylinderGeometry(r * 0.985, r * 0.985, bh * 0.24, 8, 1, true), winMat, 0, by + bh * 0.55, 0, 0, Math.PI / 8, 0);
      // 平座栏杆
      add(t, new THREE.TorusGeometry(r * 1.16, 0.14, 5, 24), wood, 0, by + bh + 0.25, 0, Math.PI / 2, 0, 0);
      for (let k = 0; k < 8; k += 1) {
        const a = Math.PI / 8 + (k * Math.PI) / 4;
        box(t, 0.14, 1.1, 0.14, wood, Math.cos(a) * r * 1.13, by + bh + 0.85, Math.sin(a) * r * 1.13, -a);
      }
      // 深色飞檐
      add(t, new THREE.CylinderGeometry(r * 0.55, r * 1.42, 1.25, 8), tile, 0, by + bh + 1.1, 0, 0, Math.PI / 8, 0);
      for (let k = 0; k < 8; k += 1) {
        const a = Math.PI / 8 + (k * Math.PI) / 4;
        const tip = cone(t, 0.3, 1.7, 4, tile, Math.cos(a) * r * 1.34, by + bh + 1.75, Math.sin(a) * r * 1.34);
        tip.rotation.z = -Math.cos(a) * 0.7;
        tip.rotation.x = Math.sin(a) * 0.7;
        tip.castShadow = false;
      }
    }
    const topY = 11.9 + 3.4 + 2.3;
    cyl(t, 0.28, 0.38, 3.8, 8, gold, 0, topY + 1.6, 0);
    sphere(t, 0.85, gold, 0, topY + 1.9, 0, 12);
    sphere(t, 0.58, gold, 0, topY + 3.3, 0, 10);
    cone(t, 0.3, 3.2, 8, gold, 0, topY + 5.2, 0);
    // 檐下灯笼
    for (const [a, y] of [[0.5, 8.8], [2.4, 8.8], [4.2, 8.8], [1.4, 14.5], [3.9, 14.5]]) {
      sphere(t, 0.34, winMat, Math.cos(a) * 5.9, y, Math.sin(a) * 5.9, 8).castShadow = false;
    }
    g.add(t);
    const flood = new THREE.PointLight('#ffcf8f', 0, 170, 1.4);
    flood.position.set(px, shenshanHeight(px, pz) + 14, pz);
    g.add(flood);
    hooks.push((env) => {
      flood.intensity = env.lights * 110;
    });
  }


  // 南入口景石与公园标识
  {
    const gate = new THREE.Group();
    gate.position.set(C.x + 40, 0.3, C.z + 470);
    gate.rotation.y = -0.25;
    const slab = box(gate, 3.2, 2.6, 11, std('#7d7a72', { roughness: 0.9 }), 0, 2.2, 0);
    slab.rotation.z = 0.05;
    const sign = signMesh('神山公园', { width: 11, height: 2.7, bg: '#5f5a50', fg: '#f3e6c5', border: '#5f5a50', pixelW: 512, pixelH: 128, glows, base: 0.25, gain: 1.1, font: '700 82px "STKaiti","KaiTi","Microsoft YaHei",serif' });
    sign.position.set(1.75, 2.5, 0);
    sign.rotation.y = Math.PI / 2;
    gate.add(sign);
    const sign2 = sign.clone();
    sign2.position.x = -1.75;
    sign2.rotation.y = -Math.PI / 2;
    gate.add(sign2);
    g.add(gate);
  }

  // 山道灯与山顶轮廓灯
  const lampPos = [];
  const lampCol = [];
  for (let i = 0; i < 18; i += 1) {
    const t = i / 17;
    const a = Math.PI * 0.15 + t * Math.PI * 0.85;
    const rr = 0.72 - t * 0.52;
    const x = C.x + Math.cos(a) * rr * C.rx;
    const z = C.z + Math.sin(a) * rr * C.rz;
    lampPos.push(x, shenshanHeight(x, z) + 4.2, z);
    lampCol.push(1.0, 0.8, 0.54);
    box(g, 0.38, 3.4, 0.38, MAT.steel(), x, shenshanHeight(x, z) + 1.9, z).castShadow = false;
  }
  // 山腰与山顶的环形园路灯
  for (const [rr, n, hgt] of [[0.66, 16, 4.4], [0.3, 8, 5.2]]) {
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * Math.PI * 2 + 0.2;
      const x = C.x + Math.cos(a) * rr * C.rx;
      const z = C.z + Math.sin(a) * rr * C.rz;
      const gy = shenshanHeight(x, z);
      lampPos.push(x, gy + hgt + 0.8, z);
      lampCol.push(1.0, 0.82, 0.56);
      box(g, 0.34, hgt, 0.34, MAT.steel(), x, gy + hgt / 2 + 0.2, z).castShadow = false;
      sphere(g, 0.42, winMat, x, gy + hgt + 0.7, z, 8).castShadow = false;
    }
  }

  const lamps = glowPoints(lampPos, lampCol, { size: 12, opacity: 0 });
  g.add(lamps);
  hooks.push((env) => {
    lamps.material.opacity = env.lights * 0.88;
  });

  return {
    group: g,
    anchor: new THREE.Vector3(C.x, 132, C.z),
    tick() {},
  };
}

/* ------------------------------------------------------------------ */
/* 聚合                                                                */
/* ------------------------------------------------------------------ */

export function createLandmarks(scene) {
  const glows = new GlowSet();
  const hooks = [];
  const ticks = [];
  const root = new THREE.Group();
  root.name = 'landmarks';
  scene.add(root);

  const builders = {
    zhongjiang: () => buildZhongjiang(glows, hooks),
    linjiang: () => buildLinjiang(glows, hooks),
    'yangtze-bridge': () => buildYangtzeBridge(glows, hooks),
    'third-bridge': () => buildThirdBridge(glows, hooks),
    jiuzi: () => buildJiuzi(glows, hooks),
    jinghu: () => buildJinghu(glows, hooks),
    zheshan: () => buildZheshan(glows, hooks),
    shenshan: () => buildShenshan(glows, hooks),
    zhongshan: () => buildZhongshan(glows, hooks),
    station: () => buildStation(glows, hooks),
    ancient: () => buildAncient(glows, hooks),
    fantawild: () => buildFantawild(glows, hooks),
    binjiang: () => buildBinjiang(glows, hooks),
    stadium: () => buildStadium(glows, hooks),
    church: () => buildChurch(glows, hooks),
  };

  const items = [];
  const bridges = {};
  for (const meta of LANDMARKS) {
    const builder = builders[meta.id];
    if (!builder) continue;
    const res = builder();
    if (!res) continue;
    root.add(res.group);
    const anchor = res.anchor || new THREE.Vector3(meta.x, meta.anchorY ?? 20, meta.z);
    if (res.tick) ticks.push(res.tick);
    if (res.routePts) bridges[meta.id] = { routePts: res.routePts, length: res.length, name: meta.name };
    items.push({ ...meta, anchor, group: res.group });
  }

  function update(env, dt, elapsed) {
    glows.apply(env, elapsed);
    for (const h of hooks) h(env, elapsed);
    for (const t of ticks) t(env, dt, elapsed);
  }

  return { items, bridges, update, root };
}
