import * as THREE from 'three';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function formatHour(hour) {
  const total = Math.floor((((hour % 24) + 24) % 24) * 60 + 0.001);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function periodOf(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h < 4.8) return { name: '深夜', sub: '星垂平野' };
  if (h < 6.6) return { name: '清晨', sub: '江雾初散' };
  if (h < 11.4) return { name: '上午', sub: '晴光满城' };
  if (h < 14.3) return { name: '正午', sub: '大江流日' };
  if (h < 16.8) return { name: '午后', sub: '斜阳漫城' };
  if (h < 19.2) return { name: '黄昏', sub: '华灯初上' };
  return { name: '夜晚', sub: '万家灯火' };
}

/* ----------------------------- Textures ----------------------------- */

export function makeGlowTexture(size = 128, inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.25, mid);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeCloudTexture(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rnd = mulberry32(7);
  const blobs = 18;
  for (let i = 0; i < blobs; i += 1) {
    const bx = size * (0.25 + rnd() * 0.5);
    const by = size * (0.38 + rnd() * 0.26);
    const r = size * (0.10 + rnd() * 0.14);
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, r);
    g.addColorStop(0, 'rgba(255,255,255,0.42)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function makeSignTexture(text, {
  bg = '#b3261e',
  fg = '#ffe9b0',
  border = '#f0c66b',
  vertical = false,
  width = 256,
  height = 96,
  font = '700 52px "STKaiti","KaiTi","Kaiti SC","Microsoft YaHei",serif',
} = {}) {
  const c = document.createElement('canvas');
  c.width = vertical ? height : width;
  c.height = vertical ? width : height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = border;
  ctx.lineWidth = Math.max(4, Math.min(c.width, c.height) * 0.06);
  ctx.strokeRect(ctx.lineWidth, ctx.lineWidth, c.width - ctx.lineWidth * 2, c.height - ctx.lineWidth * 2);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (vertical) {
    const chars = [...text];
    const step = (c.height - 28) / chars.length;
    ctx.font = `700 ${Math.min(step * 0.86, c.width * 0.64)}px "STKaiti","KaiTi","Kaiti SC","Microsoft YaHei",serif`;
    chars.forEach((ch, i) => ctx.fillText(ch, c.width / 2, 14 + step * (i + 0.5)));
  } else {
    const size = Math.min(c.height * 0.58, (c.width - 28) / Math.max(1, [...text].length) * 1.02);
    ctx.font = `700 ${size}px "STKaiti","KaiTi","Kaiti SC","Microsoft YaHei",serif`;
    ctx.fillText(text, c.width / 2, c.height / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function makeLabelTexture(text, { bg = 'rgba(18,24,36,0.92)', fg = '#f4e6c8', accent = '#d7a84c', width = 512, height = 160 } = {}) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  roundRect(ctx, 6, 6, width - 12, height - 12, 22);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  roundRect(ctx, 8, 8, width - 16, height - 16, 20);
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 76px "STKaiti","KaiTi","Kaiti SC","Microsoft YaHei",serif';
  ctx.fillText(text, width / 2, height / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ----------------------------- Materials ---------------------------- */

const glowCache = { tex: null };
export function glowTexture() {
  if (!glowCache.tex) glowCache.tex = makeGlowTexture(128);
  return glowCache.tex;
}

export function nightGlowPoints({ positions, colors, size = 10, opacity = 1, texture = null, blending = THREE.AdditiveBlending } = {}) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors) geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size,
    map: texture || glowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
    blending,
    vertexColors: Boolean(colors),
    sizeAttenuation: true,
    toneMapped: false,
  });
  return new THREE.Points(geo, mat);
}

/** 一组会随夜晚/灯光总开关联动的自发光材质 */
export class GlowSet {
  constructor() {
    this.items = [];
  }

  add(material, { base = 0.02, gain = 1, key = 'lamp', flicker = 0 } = {}) {
    this.items.push({ material, base, gain, key, flicker, phase: Math.random() * 10 });
    return material;
  }

  apply(env, time = 0) {
    for (const item of this.items) {
      const v = env[item.key] ?? 0;
      let f = 1;
      if (item.flicker) f = 1 + Math.sin(time * 7 + item.phase) * 0.06 * item.flicker + Math.sin(time * 13.7 + item.phase * 2.1) * 0.04 * item.flicker;
      item.material.emissiveIntensity = (item.base + item.gain * v) * f;
    }
  }
}

export function std(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0.04, ...opts });
}

export function glow(color, emissive = color, intensity = 1.2, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: intensity,
    roughness: 0.55,
    metalness: 0.1,
    ...opts,
  });
}

export function metal(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.85, ...opts });
}

export function mesh(geometry, material, x = 0, y = 0, z = 0, { cast = true, receive = false } = {}) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

export function setShadows(root, cast = true, receive = true) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return root;
}

/** 2D 点在多边形内（x,z 平面） */
export function pointInPolygon(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const zi = ring[i][1];
    const xj = ring[j][0];
    const zj = ring[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** 沿折线生成等宽条带（x,z 平面），返回 BufferGeometry（y 恒定） */
export function ribbonGeometry(points, width, y = 0, { closed = false } = {}) {
  const n = points.length;
  if (n < 2) return new THREE.BufferGeometry();
  const positions = [];
  const uvs = [];
  const indices = [];
  const hw = width / 2;
  let dist = 0;
  for (let i = 0; i < n; i += 1) {
    const prev = points[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const cur = points[i];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    let nx = -tz;
    let nz = tx;
    // miter correction
    let scale = 1;
    if (!closed && i > 0 && i < n - 1) {
      const ax = cur[0] - prev[0];
      const az = cur[1] - prev[1];
      const la = Math.hypot(ax, az) || 1;
      const bx = next[0] - cur[0];
      const bz = next[1] - cur[1];
      const lb = Math.hypot(bx, bz) || 1;
      const dot = Math.max(-0.9, Math.min(0.9, (ax * bx + az * bz) / (la * lb)));
      scale = Math.min(2.2, 1 / Math.max(0.45, Math.sqrt((1 + dot) / 2)));
    }
    if (i > 0) dist += Math.hypot(cur[0] - points[i - 1][0], cur[1] - points[i - 1][1]);
    positions.push(cur[0] + nx * hw * scale, y, cur[1] + nz * hw * scale);
    positions.push(cur[0] - nx * hw * scale, y, cur[1] - nz * hw * scale);
    uvs.push(0, dist / Math.max(1, width), 1, dist / Math.max(1, width));
    if (i < n - 1) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 折线重采样为等距点 */
export function resamplePath(points, spacing = 10, closed = false) {
  const src = closed ? [...points, points[0]] : points;
  const out = [];
  let carry = 0;
  for (let i = 0; i < src.length - 1; i += 1) {
    const a = src[i];
    const b = src[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-4) continue;
    let d = carry;
    while (d < len) {
      const t = d / len;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      d += spacing;
    }
    carry = d - len;
  }
  if (!closed) out.push(src[src.length - 1].slice(0, 2));
  return out;
}

/** 由 [x,z] 折线构造沿路径采样的 Curve（附带缓存）；返回总长度 */
export function buildPath(points, { closed = false, smooth = true } = {}) {
  const pts = points.map((p) => {
    if (p.isVector3) return p.clone();
    if (p.length >= 3) return new THREE.Vector3(p[0], p[1], p[2]);
    return new THREE.Vector3(p[0], 0, p[1]);
  });
  let curve;
  if (smooth && pts.length > 3) {
    curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)), closed, 'centripetal', 0.5);
  } else {
    curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal', 0.5);
  }
  const length = closed ? curve.getLength() : curve.getLength();
  return {
    curve,
    length,
    closed,
    sample(u, outPos = new THREE.Vector3(), outTan = new THREE.Vector3()) {
      const t = closed ? ((u % 1) + 1) % 1 : clamp(u, 0, 1);
      curve.getPointAt(t, outPos);
      curve.getTangentAt(t, outTan);
      return outPos;
    },
  };
}

export function disposeObject(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        for (const k of Object.keys(m)) {
          if (m[k] && m[k].isTexture) m[k].dispose();
        }
        m.dispose();
      }
    }
  });
}
