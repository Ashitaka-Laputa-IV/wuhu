import * as THREE from 'three';
import { makeSignTexture, mesh, std, glow, mulberry32, glowTexture } from '../utils.js';

export const MAT = {
  stone: () => std('#9e988d', { roughness: 0.92 }),
  lightStone: () => std('#c3bdaf', { roughness: 0.9 }),
  darkStone: () => std('#6c6a66', { roughness: 0.9 }),
  brickRed: () => std('#9c4c3a', { roughness: 0.86 }),
  templeWall: () => std('#b34a35', { roughness: 0.85 }),
  whiteWall: () => std('#e7e1d5', { roughness: 0.9 }),
  woodRed: () => std('#7c2d22', { roughness: 0.7 }),
  woodDark: () => std('#4a2a20', { roughness: 0.8 }),
  tile: () => std('#394553', { roughness: 0.72, metalness: 0.08, flatShading: true, side: THREE.DoubleSide }),
  tileDark: () => std('#2c3642', { roughness: 0.7, metalness: 0.1, flatShading: true, side: THREE.DoubleSide }),
  tileGold: () => std('#c8952c', { roughness: 0.5, metalness: 0.28, flatShading: true, side: THREE.DoubleSide }),
  tileGreen: () => std('#3d7263', { roughness: 0.6, metalness: 0.15, flatShading: true, side: THREE.DoubleSide }),
  concrete: () => std('#d3d4cf', { roughness: 0.86 }),
  concreteDark: () => std('#a7aaa9', { roughness: 0.9 }),
  steel: () => std('#5d6873', { roughness: 0.45, metalness: 0.55 }),
  white: () => std('#eef0f1', { roughness: 0.6 }),
  glass: () => std('#7b99ad', { roughness: 0.22, metalness: 0.45 }),
};

export function add(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = cast;
  m.receiveShadow = cast;
  parent.add(m);
  return m;
}

export function box(parent, w, h, d, mat, x = 0, y = 0, z = 0, ry = 0) {
  return add(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z, 0, ry, 0);
}

export function cyl(parent, rTop, rBottom, h, seg, mat, x = 0, y = 0, z = 0, ry = 0) {
  return add(parent, new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat, x, y, z, 0, ry, 0);
}

export function cone(parent, r, h, seg, mat, x = 0, y = 0, z = 0, ry = 0) {
  return add(parent, new THREE.ConeGeometry(r, h, seg), mat, x, y, z, 0, ry, 0);
}

export function sphere(parent, r, mat, x = 0, y = 0, z = 0, seg = 14) {
  return add(parent, new THREE.SphereGeometry(r, seg, Math.max(8, seg / 2)), mat, x, y, z);
}

/** 在中点 a→b 之间架设方柱（用于桥塔、斜撑、缆索等） */
export function strut(parent, a, b, thick, mat, depth = thick, round = false) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.01) return null;
  const geo = round ? new THREE.CylinderGeometry(thick / 2, thick / 2, len, 6) : new THREE.BoxGeometry(thick, len, depth);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = true;
  parent.add(m);
  return m;
}

/** 中式庑殿/歇山式屋面：檐口外挑、屋面上凹、正脊居中（沿 x 轴） */
export function roofGeometry(w, d, h, overhang = 2.2, { ridgeLen = null } = {}) {
  let W = w;
  let D = d;
  let rot = 0;
  if (d > w * 1.15) {
    // 让屋脊沿长边，建完后绕 Y 旋转 90°
    W = d;
    D = w;
    rot = Math.PI / 2;
  }
  const hw = W / 2 + overhang;
  const hd = D / 2 + overhang;
  const ridgeHalf = ridgeLen !== null ? ridgeLen / 2 : Math.max(W * 0.08, (W - D) * 0.34 + W * 0.07);
  const y1 = h * 0.26;
  const inset = 0.7;

  const r0 = {
    FL: [-hw, 0, hd],
    FR: [hw, 0, hd],
    BR: [hw, 0, -hd],
    BL: [-hw, 0, -hd],
  };
  const r1 = {
    FL: [-hw * inset, y1, hd * inset],
    FR: [hw * inset, y1, hd * inset],
    BR: [hw * inset, y1, -hd * inset],
    BL: [-hw * inset, y1, -hd * inset],
  };
  const L = [-ridgeHalf, h, 0];
  const R = [ridgeHalf, h, 0];

  const pos = [];
  const quad = (a, b, c, d2) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d2);
  };
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);

  // 前坡（z+）
  quad(r0.FL, r0.FR, r1.FR, r1.FL);
  quad(r1.FL, r1.FR, R, L);
  // 后坡（z-）
  quad(r0.BR, r0.BL, r1.BL, r1.BR);
  quad(r1.BR, r1.BL, L, R);
  // 左坡（x-）
  quad(r0.BL, r0.FL, r1.FL, r1.BL);
  tri(r1.BL, r1.FL, L);
  // 右坡（x+）
  quad(r0.FR, r0.BR, r1.BR, r1.FR);
  tri(r1.FR, r1.BR, R);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  if (rot) geo.rotateY(rot);
  return { geometry: geo, ridgeHalf, ridgeY: h };
}

/** 中式殿宇：台基 + 墙身 + 前廊立柱 + 屋面 + 正脊装饰 */
export function hall({
  w = 20,
  d = 12,
  wallH = 6,
  roofH = 4.5,
  baseH = 1.3,
  overhang = 2.4,
  wallColor = '#b9a78d',
  roofColor = '#37434f',
  roofGold = false,
  roofGreen = false,
  columns = 4,
  baseColor = '#b9b3a6',
  darkBase = false,
  openFront = false,
} = {}) {
  const g = new THREE.Group();
  const wallMat = std(wallColor, { roughness: 0.86 });
  const baseMat = std(baseColor, { roughness: 0.92 });
  const colMat = MAT.woodRed();
  const roofMat = roofGold ? MAT.tileGold() : roofGreen ? MAT.tileGreen() : MAT.tile();
  // 台基（两层）
  box(g, w + 5.2, baseH, d + 5.2, baseMat, 0, baseH / 2, 0);
  box(g, w + 3, baseH * 0.4, d + 3, darkBase ? MAT.darkStone() : MAT.lightStone(), 0, baseH + baseH * 0.2, 0);
  const y0 = baseH + baseH * 0.4;
  // 墙身
  box(g, w - 1.4, wallH, d - 1.4, wallMat, 0, y0 + wallH / 2, 0);
  // 前廊立柱
  const zFront = d / 2 + 0.55;
  for (let i = 0; i < columns; i += 1) {
    const t = columns === 1 ? 0.5 : i / (columns - 1);
    const x = THREE.MathUtils.lerp(-w / 2 + 1.2, w / 2 - 1.2, t);
    cyl(g, 0.32, 0.38, wallH + 0.2, 8, colMat, x, y0 + wallH / 2, zFront);
    if (!openFront) {
      cyl(g, 0.32, 0.38, wallH + 0.2, 8, colMat, x, y0 + wallH / 2, -zFront);
    }
  }
  // 额枋
  box(g, w + 0.4, 0.5, 0.5, colMat, 0, y0 + wallH - 0.25, zFront);
  box(g, w + 0.4, 0.5, 0.5, colMat, 0, y0 + wallH - 0.25, -zFront);
  // 门扇/格栅
  if (openFront) {
    const doorMat = std('#5a2a20', { roughness: 0.7 });
    box(g, w - 5, wallH * 0.72, 0.25, doorMat, 0, y0 + wallH * 0.38, zFront - 0.75);
  }
  // 屋面
  const roof = roofGeometry(w + 1.6, d + 1.6, roofH, overhang);
  const roofMesh = add(g, roof.geometry, roofMat, 0, y0 + wallH - 0.05, 0);
  // 正脊与鸱吻
  const ridgeMat = roofGold ? MAT.tileGold() : MAT.tileDark();
  const ridge = box(g, roof.ridgeHalf * 2 + 1.2, 0.55, 0.65, ridgeMat, 0, y0 + wallH - 0.05 + roof.ridgeY + 0.28, 0);
  ridge.castShadow = false;
  for (const s of [-1, 1]) {
    const tip = cone(g, 0.55, 1.3, 4, ridgeMat, s * (roof.ridgeHalf + 0.5), y0 + wallH - 0.05 + roof.ridgeY + 0.9, 0);
    tip.rotation.z = s * -0.25;
    tip.castShadow = false;
  }
  // 檐口金线
  if (roofGold) {
    const trim = std('#8f641c', { roughness: 0.5, metalness: 0.4 });
    box(g, w + 2.2 + overhang * 2, 0.18, 0.25, trim, 0, y0 + wallH + 0.08, d / 2 + 1.0 + overhang);
    box(g, w + 2.2 + overhang * 2, 0.18, 0.25, trim, 0, y0 + wallH + 0.08, -(d / 2 + 1.0 + overhang));
  }
  void roofMesh;
  return { group: g, totalHeight: y0 + wallH + roofH };
}

/** 文字招牌（夜间发光） */
export function signMesh(text, {
  width = 12,
  height = 3,
  bg = '#a5261c',
  fg = '#ffe9b5',
  border = '#e9bf66',
  vertical = false,
  pixelW = 512,
  pixelH = 128,
  base = 0.25,
  gain = 1.5,
  glows = null,
  brightness = 1.0,
  font = null,
} = {}) {
  const tex = makeSignTexture(text, { bg, fg, border, vertical, width: pixelW, height: pixelH, ...(font ? { font } : {}) });
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.4 * brightness,
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  if (glows) glows.add(mat, { base: base * brightness, gain: gain * brightness, key: 'lights' });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  return m;
}

/** 小树林（实例化的树干 + 树冠） */
export function treeCluster(positions, { palette = ['#5b8a54', '#6b9a5f', '#7ea867', '#4f7d50'], radius = [1.4, 2.2], trunk = [1.8, 2.8], seed = 1, coniferRatio = 0.15 } = {}) {
  const g = new THREE.Group();
  const rnd = mulberry32(seed);
  const items = [];
  for (const p of positions) {
    const x = Array.isArray(p) ? p[0] : p.x;
    const z = Array.isArray(p) ? p[2] ?? p[1] : p.z;
    const y = Array.isArray(p) ? p[1] ?? 0 : p.y ?? 0;
    const r = radius[0] + rnd() * (radius[1] - radius[0]);
    const th = trunk[0] + rnd() * (trunk[1] - trunk[0]);
    const color = new THREE.Color(palette[Math.floor(rnd() * palette.length)]).multiplyScalar(0.88 + rnd() * 0.22);
    items.push({ x, y, z, r, th, color, conifer: rnd() < coniferRatio });
  }
  if (!items.length) return g;
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.28, 1, 5);
  trunkGeo.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, std('#5b4737', { roughness: 0.95 }), items.length);
  const rounds = items.filter((i) => !i.conifer);
  const cones = items.filter((i) => i.conifer);
  const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  const roundMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), crownMat, Math.max(1, rounds.length));
  const coneMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), crownMat, Math.max(1, cones.length));
  roundMesh.count = rounds.length;
  coneMesh.count = cones.length;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  items.forEach((t, i) => {
    pos.set(t.x, t.y, t.z);
    scl.set(t.r * 0.8, t.th, t.r * 0.8);
    m4.compose(pos, q, scl);
    trunks.setMatrixAt(i, m4);
  });
  rounds.forEach((t, i) => {
    pos.set(t.x, t.y + t.th + t.r * 0.72, t.z);
    scl.set(t.r, t.r * 1.08, t.r);
    m4.compose(pos, q, scl);
    roundMesh.setMatrixAt(i, m4);
    roundMesh.setColorAt(i, t.color);
  });
  cones.forEach((t, i) => {
    const ch = t.r * 2.5;
    pos.set(t.x, t.y + t.th + ch * 0.45, t.z);
    scl.set(t.r * 0.85, ch, t.r * 0.85);
    m4.compose(pos, q, scl);
    coneMesh.setMatrixAt(i, m4);
    coneMesh.setColorAt(i, t.color);
  });
  trunks.instanceMatrix.needsUpdate = true;
  roundMesh.instanceMatrix.needsUpdate = true;
  coneMesh.instanceMatrix.needsUpdate = true;
  if (roundMesh.instanceColor) roundMesh.instanceColor.needsUpdate = true;
  if (coneMesh.instanceColor) coneMesh.instanceColor.needsUpdate = true;
  roundMesh.castShadow = true;
  coneMesh.castShadow = true;
  g.add(trunks, roundMesh, coneMesh);
  return g;
}

/** 发光点（灯串、喷泉、地灯等） */
export function glowPoints(positions, colors, { size = 10, opacity = 1, attenuation = false } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: attenuation ? size : Math.min(size, 4.2),
    map: glowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    sizeAttenuation: attenuation,
    toneMapped: false,
  });
  const p = new THREE.Points(geo, mat);
  p.frustumCulled = false;
  return p;
}

/** 悬挂灯笼串（返回点光和发光球材质） */
export function lanternString(parent, a, b, count, { y = 6, sag = 1.4, radius = 0.55, color = '#ff5a3c', glows = null } = {}) {
  const mat = glow(color, color, 1.6, { roughness: 0.45 });
  if (glows) glows.add(mat, { base: 0.25, gain: 2.4, key: 'lights' });
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const x = THREE.MathUtils.lerp(a[0], b[0], t);
    const z = THREE.MathUtils.lerp(a[1], b[1], t);
    const drop = Math.sin(t * Math.PI) * sag;
    const s = sphere(parent, radius, mat, x, y - drop, z, 10);
    s.scale.y = 1.25;
  }
  return mat;
}

export { mesh, std, glow };
