import * as THREE from 'three';
import { buildPath, smoothstep, clamp, glowTexture, glow } from '../utils.js';
import { MAT, strut, add, glowPoints } from './kit.js';

function buildFlatStrip(frames, latCenter, stripWidth, yOff) {
  const positions = [];
  const indices = [];
  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i];
    const a = latCenter - stripWidth / 2;
    const b = latCenter + stripWidth / 2;
    const y = f.y + yOff;
    positions.push(f.x + f.lx * a, y, f.z + f.lz * a, f.x + f.lx * b, y, f.z + f.lz * b);
    if (i < frames.length - 1) {
      const k = i * 2;
      indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildSideWall(frames, lat, yBottom, yTop) {
  const positions = [];
  const indices = [];
  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i];
    const x = f.x + f.lx * lat;
    const z = f.z + f.lz * lat;
    positions.push(x, f.y + yBottom, z, x, f.y + yTop, z);
    if (i < frames.length - 1) {
      const k = i * 2;
      indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildDashedLine(frames, lat, yOff, { dash = 7, gap = 8, width = 0.34 } = {}) {
  const positions = [];
  const indices = [];
  let vert = 0;
  let cursor = 0;
  let cycle = 0;
  const period = dash + gap;
  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i];
    const b = frames[i + 1];
    const segLen = b.s - a.s;
    let s = 0;
    while (s < segLen) {
      const posInCycle = cycle % period;
      if (posInCycle < dash) {
        const step = Math.min(segLen - s, dash - posInCycle);
        const t0 = (a.s + s) / (b.s || 1);
        const t1 = (a.s + s + step) / (b.s || 1);
        // 用线性插值获得位置（s 为全局弧长，a.s/b.s 局部累计）
        const p0 = { x: a.x + (b.x - a.x) * s / segLen, z: a.z + (b.z - a.z) * s / segLen, y: a.y + (b.y - a.y) * s / segLen, lx: a.lx, lz: a.lz };
        const p1 = { x: a.x + (b.x - a.x) * (s + step) / segLen, z: a.z + (b.z - a.z) * (s + step) / segLen, y: a.y + (b.y - a.y) * (s + step) / segLen, lx: a.lx, lz: a.lz };
        const hw = width / 2;
        positions.push(
          p0.x + a.lx * (lat - hw), p0.y + yOff, p0.z + a.lz * (lat - hw),
          p0.x + a.lx * (lat + hw), p0.y + yOff, p0.z + a.lz * (lat + hw),
          p1.x + a.lx * (lat - hw), p1.y + yOff, p1.z + a.lz * (lat - hw),
          p1.x + a.lx * (lat + hw), p1.y + yOff, p1.z + a.lz * (lat + hw),
        );
        indices.push(vert, vert + 1, vert + 2, vert + 1, vert + 3, vert + 2);
        vert += 4;
        s += step;
        cycle += step;
        void t0;
        void t1;
      } else {
        const step = Math.min(segLen - s, period - posInCycle);
        s += step;
        cycle += step;
      }
    }
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 通用斜拉桥：沿平滑折线生成桥面、引桥、桥塔、斜拉索、桥墩与夜景灯带。
 * 返回可供车流使用的中心线采样点。
 */
export function createBridge({
  points,
  width = 26,
  deckY = 8,
  rampLen = 180,
  groundY = 0.55,
  towers = [],
  pierSpacing = 110,
  pierThickness = 1.5,
  deckColor = '#b9bcbd',
  asphaltColor = '#3d434a',
  towerColor = '#e4e4df',
  cableColor = '#eaf0f4',
  cableRadius = 0.13,
  glowColor = '#ffd18a',
  glowGain = 1.5,
  lampColor = [1.0, 0.8, 0.52],
  lampSize = 15,
  lampSpacing = 38,
  lampHeight = 8,
  glows,
  hooks,
  mainSpanOnly = true,
  girderDepth = 1.1,
}) {
  const group = new THREE.Group();
  const path = buildPath(points, { closed: false, smooth: true });
  const L = path.length;
  const baseY = Math.max(groundY, 0.16);

  const yAtS = (s) => {
    if (!rampLen) return deckY;
    const up = smoothstep(0, rampLen, s);
    const down = smoothstep(0, rampLen, L - s);
    return baseY + (deckY - baseY) * up * down;
  };

  const tmpPos = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  function frameAt(s, out = {}) {
    const u = clamp(s / L, 0, 1);
    path.sample(u, tmpPos, tmpTan);
    const hl = Math.hypot(tmpTan.x, tmpTan.z) || 1;
    const tx = tmpTan.x / hl;
    const tz = tmpTan.z / hl;
    out.x = tmpPos.x;
    out.z = tmpPos.z;
    out.tx = tx;
    out.tz = tz;
    out.lx = -tz;
    out.lz = tx;
    out.s = s;
    out.y = yAtS(s);
    return out;
  }
  function wp(s, lat, yOff = 0) {
    const f = frameAt(s, {});
    return new THREE.Vector3(f.x + f.lx * lat, f.y + yOff, f.z + f.lz * lat);
  }

  // 采样桥面
  const step = 7;
  const nSeg = Math.max(12, Math.ceil(L / step));
  const frames = [];
  for (let i = 0; i <= nSeg; i += 1) {
    const s = (i / nSeg) * L;
    frames.push(frameAt(s, {}));
  }

  const deckMat = new THREE.MeshStandardMaterial({ color: deckColor, roughness: 0.82, metalness: 0.05, side: THREE.DoubleSide });
  const girderMat = girderDepth > 2 ? new THREE.MeshStandardMaterial({ color: '#5c6874', roughness: 0.6, metalness: 0.35, side: THREE.DoubleSide }) : deckMat;
  const asphaltMat = new THREE.MeshStandardMaterial({ color: asphaltColor, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });
  const towerMat = new THREE.MeshStandardMaterial({ color: towerColor, roughness: 0.75, metalness: 0.08 });
  const cableMat = new THREE.MeshStandardMaterial({ color: cableColor, roughness: 0.35, metalness: 0.35 });
  const glowMat = glow(glowColor, glowColor, 0.4, { roughness: 0.4, metalness: 0.1 });
  if (glows) glows.add(glowMat, { base: 0.18, gain: glowGain, key: 'lights' });

  // 桥面结构、沥青行车道
  const deck = new THREE.Mesh(buildFlatStrip(frames, 0, width + 2.8, 0), deckMat);
  deck.receiveShadow = true;
  group.add(deck);
  const asphalt = new THREE.Mesh(buildFlatStrip(frames, 0, width - 0.8, 0.07), asphaltMat);
  asphalt.receiveShadow = true;
  group.add(asphalt);

  // 两侧边梁与发光轮廓
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(buildSideWall(frames, side * (width / 2 + 1.1), -girderDepth, 0.55), girderMat);
    wall.castShadow = true;
    group.add(wall);
    const strip = new THREE.Mesh(buildFlatStrip(frames, side * (width / 2 + 1.15), 0.55, 0.62), glowMat);
    group.add(strip);
    // 护栏
    const rail = new THREE.Mesh(buildSideWall(frames, side * (width / 2 + 1.05), 0.62, 1.45), deckMat);
    const lower = new THREE.Mesh(buildFlatStrip(frames, side * (width / 2 + 1.12), 0.5, -girderDepth + 0.06), glowMat);
    group.add(lower);
    rail.castShadow = false;
    group.add(rail);
  }

  // 车道线
  {
    const centerLine = new THREE.Mesh(buildFlatStrip(frames, 0, 0.42, 0.115), new THREE.MeshBasicMaterial({ color: '#e2cd92', transparent: true, opacity: 0.68, depthWrite: false, side: THREE.DoubleSide }));
    group.add(centerLine);
    const dashMat = new THREE.MeshBasicMaterial({ color: '#e8e6df', transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    for (const lat of [-width * 0.23, width * 0.23]) {
      const g = buildDashedLine(frames, lat, 0.12, { dash: 6.5, gap: 8.5, width: 0.3 });
      if (g) group.add(new THREE.Mesh(g, dashMat));
    }
  }

  // 桥塔
  const towerData = towers.map((cfg) => ({
    ...cfg,
    s: (cfg.sFrac ?? 0.5) * L,
    topSpread: cfg.topSpread ?? 1.2,
    baseSpread: cfg.baseSpread ?? width / 2 + 3.2,
    legThick: cfg.legThick ?? (width > 30 ? 4.4 : 3.2),
    legDepth: cfg.legDepth ?? (width > 30 ? 4.0 : 2.8),
  }));

  const beaconMat = glow('#ff3b2f', '#ff2f25', 1.5, { roughness: 0.4 });
  if (glows) glows.add(beaconMat, { base: 0.4, gain: 2.6, key: 'lights' });

  for (const t of towerData) {
    const style = t.style || 'A';
    let cableTopS = t.s;
    const H = t.height;
    const yDeck = yAtS(t.s);
    const topY = yDeck + H;
    const topSpread = t.topSpread;
    const baseSpread = t.baseSpread;
    const legT = t.legThick;
    const legD = t.legDepth;
    if (style === 'blade') {
      const leanS = (t.lean ?? 0.024) * L;
      const top = wp(t.s + leanS, 0, H);
      for (const side of [-1, 1]) {
        const bottom = wp(t.s, side * (t.baseSpread || 8), -6);
        const knot = wp(t.s + leanS * 0.35, side * 3.2, H * 0.58);
        strut(group, bottom, knot, t.legThick || 3.2, towerMat, t.legDepth || 2.6);
        strut(group, knot, top, (t.legThick || 3.2) * 0.62, towerMat, (t.legDepth || 2.6) * 0.7);
      }
      strut(group, wp(t.s + leanS * 0.32, -6.2, H * 0.56), wp(t.s + leanS * 0.32, 6.2, H * 0.56), 1.6, towerMat, 2.0);
      strut(group, wp(t.s + leanS, -1.4, H - 2.0), wp(t.s + leanS, 1.4, H - 2.0), 1.4, towerMat, 1.6);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), beaconMat);
      beacon.position.copy(wp(t.s + leanS, 0, H + 0.7));
      group.add(beacon);
      cableTopS = t.s + leanS;
    } else if (style === 'diamond') {
      const waistT = 0.57;
      const waistY = -6 + (H + 6) * waistT;
      const waistSpread = 1.0;
      for (const side of [-1, 1]) {
        const bottom = wp(t.s, side * baseSpread, -6);
        const waist = wp(t.s, side * waistSpread, waistY);
        const top = wp(t.s, side * topSpread, H);
        strut(group, bottom, waist, legT, towerMat, legD);
        strut(group, waist, top, legT * 0.85, towerMat, legD * 0.85);
        // 横梁：桥面处、腰部、顶部
        strut(group, wp(t.s, side * baseSpread * 0.86, 1.2), wp(t.s, -side * baseSpread * 0.86, 1.2), 1.6, towerMat, 2.0);
      }
      strut(group, wp(t.s, -waistSpread, waistY), wp(t.s, waistSpread, waistY), 2.0, towerMat, 2.6);
      strut(group, wp(t.s, -topSpread, H - 1.2), wp(t.s, topSpread, H - 1.2), 2.2, towerMat, 2.8);
      for (const side of [-1, 1]) {
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.75, 10, 8), beaconMat);
        beacon.position.copy(wp(t.s, side * topSpread, H + 0.4));
        group.add(beacon);
      }
    } else {
      // A 形 / 风帆形桥塔
      for (const side of [-1, 1]) {
        const bottom = wp(t.s, side * baseSpread, -6);
        const top = wp(t.s, side * topSpread, H);
        strut(group, bottom, top, legT, towerMat, legD);
      }
      const beamTs = [0.42, 0.78];
      for (const bt of beamTs) {
        const yb = -6 + (H + 6) * bt;
        const spread = THREE.MathUtils.lerp(baseSpread, topSpread, bt);
        strut(group, wp(t.s, -spread, yb), wp(t.s, spread, yb), bt > 0.7 ? 1.8 : 1.5, towerMat, legD * 0.6);
      }
      // 桥面处的门式横梁
      strut(group, wp(t.s, -baseSpread * 0.88, 0.4), wp(t.s, baseSpread * 0.88, 0.4), 1.8, towerMat, legD * 0.7);
      strut(group, wp(t.s, -topSpread, H - 0.8), wp(t.s, topSpread, H - 0.8), 2.0, towerMat, legD * 0.7);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 8), beaconMat);
      beacon.position.copy(wp(t.s, 0, H + 1.1));
      group.add(beacon);
      for (const side of [-1, 1]) {
        const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), beaconMat);
        b2.position.copy(wp(t.s, side * topSpread, H + 0.3));
        group.add(b2);
      }
    }
    // 斜拉索
    const cableDs = t.cableDs || [-170, -140, -112, -86, -62, -40, -20, 22, 46, 72, 100, 130, 164];
    for (const side of [-1, 1]) {
      const topAnchor = wp(cableTopS, side * topSpread * 0.94, H * 0.955);
      for (const ds of cableDs) {
        const anchorS = t.s + ds;
        if (anchorS < 8 || anchorS > L - 8) continue;
        if (towerData.some((o) => o !== t && Math.abs(anchorS - o.s) < 10)) continue;
        const anchor = wp(anchorS, side * (width / 2 - 0.7), 0.65);
        strut(group, topAnchor, anchor, cableRadius * 2, cableMat, cableRadius * 2, true);
      }
    }
  }

  // 桥墩
  const pierMat = new THREE.MeshStandardMaterial({ color: '#b4b6b4', roughness: 0.9 });
  const firstTowerS = towerData.length ? Math.min(...towerData.map((t) => t.s)) : null;
  const lastTowerS = towerData.length ? Math.max(...towerData.map((t) => t.s)) : null;
  for (let s = pierSpacing * 0.55; s < L - 10; s += pierSpacing) {
    const f = frameAt(s, {});
    if (f.y < 2.8) continue;
    if (towerData.some((t) => Math.abs(s - t.s) < 26)) continue;
    if (mainSpanOnly && firstTowerS !== null && s > firstTowerS - 30 && s < lastTowerS + 30) continue;
    const h = f.y - 0.5;
    for (const side of [-1, 1]) {
      const lat = side * width * 0.27;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(pierThickness, pierThickness * 1.25, h, 10), pierMat);
      col.position.set(f.x + f.lx * lat, h / 2, f.z + f.lz * lat);
      col.castShadow = true;
      group.add(col);
    }
    if (f.y > 5) {
      strut(group, wp(s, -width * 0.27, -1.6), wp(s, width * 0.27, -1.6), 1.4, pierMat, 1.5);
    }
  }
  void firstTowerS;
  void lastTowerS;

  // 桥面路灯
  const lampPos = [];
  const lampCol = [];
  const lampSizes = [];
  for (let s = 16; s < L - 16; s += lampSpacing) {
    const f = frameAt(s, {});
    for (const side of [-1, 1]) {
      const lat = side * (width / 2 + 1.05);
      lampPos.push(f.x + f.lx * lat, f.y + lampHeight, f.z + f.lz * lat);
      lampCol.push(lampColor[0], lampColor[1], lampColor[2]);
      lampSizes.push(lampSize + (Math.random() - 0.5) * 3);
    }
  }
  if (lampPos.length) {
    const pts = glowPoints(lampPos, lampCol, { size: lampSize, opacity: 0 });
    pts.material.sizeAttenuation = true;
    group.add(pts);
    hooks.push((env) => {
      pts.material.opacity = env.lights * 0.95;
    });
  }

  // 车流路径（每 9m 取一个中心线点）
  const routePts = [];
  const rStep = 9;
  const rN = Math.max(8, Math.ceil(L / rStep));
  for (let i = 0; i <= rN; i += 1) {
    const s = (i / rN) * L;
    const f = frameAt(s, {});
    routePts.push(new THREE.Vector3(f.x, f.y + 0.08, f.z));
  }

  return {
    group,
    length: L,
    routePts,
    frames,
    frameAt,
    wp,
    yAtS,
    yAtFraction: (u) => yAtS(clamp(u, 0, 1) * L),
  };
}

export { MAT, add };
