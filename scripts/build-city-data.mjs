import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(__dirname, '.cache-osm');
const EXTRA_DIR = path.join(__dirname, '.cache-osm-extra');
const OUT_FILE = path.join(__dirname, '..', 'public', 'data', 'city.json');

export const CENTER = { lon: 118.355, lat: 31.3525 };
// 与 fetch-osm.mjs 保持一致：覆盖轨道交通 1 号线、2 号线全线及沿线建成区
export const BBOX = { west: 118.3, south: 31.24, east: 118.496, north: 31.486 };
const M_PER_LON = 111320 * Math.cos((CENTER.lat * Math.PI) / 180);
const M_PER_LAT = 110540;

const proj = (lon, lat) => [(lon - CENTER.lon) * M_PER_LON, -(lat - CENTER.lat) * M_PER_LAT];
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const BOUNDS = (() => {
  const [x0] = proj(BBOX.west, CENTER.lat);
  const [x1] = proj(BBOX.east, CENTER.lat);
  const [, z0] = proj(CENTER.lon, BBOX.north);
  const [, z1] = proj(CENTER.lon, BBOX.south);
  return { minX: r1(x0), maxX: r1(x1), minZ: r1(z0), maxZ: r1(z1) };
})();

/* ------------------------------------------------------------------ */
/* 解析                                                                */
/* ------------------------------------------------------------------ */

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ['node', 'way', 'relation', 'nd', 'member', 'tag'].includes(name),
});
const toTags = (arr) => {
  const out = {};
  for (const t of arr || []) out[t['@_k']] = t['@_v'];
  return out;
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashString = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

/* ------------------------------------------------------------------ */
/* 几何工具                                                            */
/* ------------------------------------------------------------------ */

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
function ringArea(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return s / 2;
}
function ringCentroid(ring) {
  let a = 0;
  let x = 0;
  let z = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f;
    x += (ring[j][0] + ring[i][0]) * f;
    z += (ring[j][1] + ring[i][1]) * f;
  }
  if (Math.abs(a) < 1e-6) return ring.reduce((acc, p) => [acc[0] + p[0] / ring.length, acc[1] + p[1] / ring.length], [0, 0]);
  return [x / (3 * a), z / (3 * a)];
}
const bboxOf = (pts) => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
};
function pointInRing(x, z, ring) {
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
function pointInRings(x, z, ring, holes = []) {
  if (!pointInRing(x, z, ring)) return false;
  for (const h of holes) if (pointInRing(x, z, h)) return false;
  return true;
}
function clipSegment(a, b, B) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const checks = [
    [-dx, a[0] - B.minX],
    [dx, B.maxX - a[0]],
    [-dz, a[1] - B.minZ],
    [dz, B.maxZ - a[1]],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return [
    [a[0] + t0 * dx, a[1] + t0 * dz],
    [a[0] + t1 * dx, a[1] + t1 * dz],
  ];
}
function clipPolyline(pts, B) {
  const out = [];
  let cur = null;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const seg = clipSegment(pts[i], pts[i + 1], B);
    if (!seg) {
      if (cur) {
        out.push(cur);
        cur = null;
      }
      continue;
    }
    if (!cur) cur = [seg[0]];
    else if (dist(cur[cur.length - 1], seg[0]) > 0.75) {
      out.push(cur);
      cur = [seg[0]];
    }
    cur.push(seg[1]);
  }
  if (cur && cur.length >= 2) out.push(cur);
  return out.filter((l) => l.length >= 2);
}
function clipPolygonRect(ring, B) {
  const ix = (a, b, x) => [x, a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])];
  const iz = (a, b, z) => [a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), z];
  const edges = [
    [(p) => p[0] >= B.minX, (a, b) => ix(a, b, B.minX)],
    [(p) => p[0] <= B.maxX, (a, b) => ix(a, b, B.maxX)],
    [(p) => p[1] >= B.minZ, (a, b) => iz(a, b, B.minZ)],
    [(p) => p[1] <= B.maxZ, (a, b) => iz(a, b, B.maxZ)],
  ];
  let output = ring;
  for (const [inside, inter] of edges) {
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i += 1) {
      const a = input[i];
      const b = input[(i + 1) % input.length];
      const ia = inside(a);
      const ib = inside(b);
      if (ia && ib) output.push(b);
      else if (ia && !ib) output.push(inter(a, b));
      else if (!ia && ib) {
        output.push(inter(a, b));
        output.push(b);
      }
    }
    if (!output.length) return [];
  }
  return output;
}
function simplifyLine(pts, eps = 1.4) {
  if (pts.length <= 2) return pts;
  const sqTolerance = eps * eps;
  const first = 0;
  const last = pts.length - 1;
  const keep = new Uint8Array(pts.length);
  keep[first] = 1;
  keep[last] = 1;
  const sqDist = (p, a, b) => {
    let x = a[0];
    let y = a[1];
    let dx = b[0] - x;
    let dy = b[1] - y;
    if (dx !== 0 || dy !== 0) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
      if (t > 1) return (p[0] - b[0]) ** 2 + (p[1] - b[1]) ** 2;
      if (t > 0) {
        x += dx * t;
        y += dy * t;
      }
    }
    return (p[0] - x) ** 2 + (p[1] - y) ** 2;
  };
  const stack = [[first, last]];
  while (stack.length) {
    const [f, l] = stack.pop();
    let maxSq = 0;
    let idx = 0;
    for (let i = f + 1; i < l; i += 1) {
      const d = sqDist(pts[i], pts[f], pts[l]);
      if (d > maxSq) {
        maxSq = d;
        idx = i;
      }
    }
    if (maxSq > sqTolerance) {
      keep[idx] = 1;
      if (idx - f > 1) stack.push([f, idx]);
      if (l - idx > 1) stack.push([idx, l]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
function catmullRom(points, spacing = 60) {
  if (points.length < 2) return points.slice();
  const out = [];
  const p = [points[0], ...points, points[points.length - 1]];
  for (let i = 1; i < p.length - 2; i += 1) {
    const p0 = p[i - 1];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2];
    const steps = Math.max(1, Math.ceil(dist(p1, p2) / spacing));
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}
function ribbon(centerline, halfWidthFn, smooth = 50) {
  const line = catmullRom(centerline, smooth);
  const n = line.length;
  const left = [];
  const right = [];
  const halves = [];
  let acc = 0;
  const cum = [0];
  for (let i = 1; i < n; i += 1) {
    acc += dist(line[i - 1], line[i]);
    cum.push(acc);
  }
  for (let i = 0; i < n; i += 1) {
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(n - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const hw = typeof halfWidthFn === 'function' ? halfWidthFn({ x: line[i][0], z: line[i][1], t: cum[i], total: acc, index: i, n }) : halfWidthFn;
    halves.push(hw);
    left.push([line[i][0] + -tz * hw, line[i][1] + tx * hw]);
    right.push([line[i][0] - -tz * hw, line[i][1] - tx * hw]);
  }
  return { ring: left.concat(right.reverse()), centerline: line, halves };
}
function lineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) len += dist(pts[i - 1], pts[i]);
  return len;
}
function distToPolyline(x, z, pts) {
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
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

class SegHash {
  constructor(cell = 48) {
    this.cell = cell;
    this.map = new Map();
  }
  key(ix, iz) {
    return `${ix},${iz}`;
  }
  add(ax, az, bx, bz, r) {
    const c = this.cell;
    const minX = Math.floor((Math.min(ax, bx) - r) / c);
    const maxX = Math.floor((Math.max(ax, bx) + r) / c);
    const minZ = Math.floor((Math.min(az, bz) - r) / c);
    const maxZ = Math.floor((Math.max(az, bz) + r) / c);
    const seg = { ax, az, bx, bz, r };
    for (let ix = minX; ix <= maxX; ix += 1) {
      for (let iz = minZ; iz <= maxZ; iz += 1) {
        const k = this.key(ix, iz);
        if (!this.map.has(k)) this.map.set(k, []);
        this.map.get(k).push(seg);
      }
    }
  }
  addPolyline(pts, r) {
    for (let i = 0; i < pts.length - 1; i += 1) this.add(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], r);
  }
  near(x, z, extra = 0) {
    const c = this.cell;
    const cell = this.map.get(this.key(Math.floor(x / c), Math.floor(z / c)));
    if (!cell) return false;
    for (const s of cell) {
      if (segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.r + extra) return true;
    }
    return false;
  }
}

class CircleHash {
  constructor(cell = 120) {
    this.cell = cell;
    this.map = new Map();
  }
  add(x, z, r, payload) {
    const c = this.cell;
    for (let ix = Math.floor((x - r) / c); ix <= Math.floor((x + r) / c); ix += 1) {
      for (let iz = Math.floor((z - r) / c); iz <= Math.floor((z + r) / c); iz += 1) {
        const k = `${ix},${iz}`;
        if (!this.map.has(k)) this.map.set(k, []);
        this.map.get(k).push({ x, z, r, payload });
      }
    }
  }
  near(x, z, extra = 0) {
    const c = this.cell;
    const list = this.map.get(`${Math.floor(x / c)},${Math.floor(z / c)}`);
    if (!list) return null;
    for (const e of list) if (Math.hypot(x - e.x, z - e.z) < e.r + extra) return e;
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 读取 OSM                                                            */
/* ------------------------------------------------------------------ */

const nodes = new Map();
const ways = new Map();
const rels = new Map();
const files = (await readdir(CACHE_DIR)).filter((f) => f.endsWith('.osm')).sort();
for (const file of files) {
  const doc = parser.parse(await readFile(path.join(CACHE_DIR, file), 'utf8')).osm;
  for (const n of doc.node || []) nodes.set(n['@_id'], { lat: Number(n['@_lat']), lon: Number(n['@_lon']), tags: toTags(n.tag) });
  for (const w of doc.way || []) ways.set(w['@_id'], { nds: (w.nd || []).map((n) => n['@_ref']), tags: toTags(w.tag) });
  for (const r of doc.relation || []) rels.set(r['@_id'], { members: (r.member || []).map((m) => ({ type: m['@_type'], ref: m['@_ref'], role: m['@_role'] })), tags: toTags(r.tag) });
}
console.log(`OSM tiles: ${files.length}, nodes ${nodes.size}, ways ${ways.size}, relations ${rels.size}`);

const wayPoints = (way) => {
  if (!way) return [];
  const pts = [];
  for (const id of way.nds) {
    const n = nodes.get(id);
    if (!n) continue;
    const p = proj(n.lon, n.lat);
    if (!pts.length || dist(pts[pts.length - 1], p) > 0.05) pts.push(p);
  }
  return pts;
};
const isClosed = (way) => way && way.nds.length > 3 && way.nds[0] === way.nds[way.nds.length - 1];
function closedRing(way) {
  const pts = wayPoints(way);
  if (pts.length < 4) return [];
  if (dist(pts[0], pts[pts.length - 1]) < 0.6) pts.pop();
  return pts;
}

/* ------------------------------------------------------------------ */
/* 长江：OSM 多边形的真实江岸（含江心洲）                                */
/* ------------------------------------------------------------------ */

function loadExtraRelation(id) {
  return readFile(path.join(EXTRA_DIR, `rel_${id}.xml`), 'utf8').then((xml) => parser.parse(xml).osm);
}
function assembleRings(wayList, nodeMap) {
  const pool = wayList.filter((w) => w && w.nds && w.nds.length > 1).map((w) => ({ nds: w.nds.slice() }));
  const used = new Array(pool.length).fill(false);
  const rings = [];
  for (let i = 0; i < pool.length; i += 1) {
    if (used[i]) continue;
    used[i] = true;
    const ring = pool[i].nds.slice();
    let changed = true;
    while (ring[0] !== ring[ring.length - 1] && changed) {
      changed = false;
      for (let j = 0; j < pool.length; j += 1) {
        if (used[j]) continue;
        const w = pool[j].nds;
        const a = ring[0];
        const b = ring[ring.length - 1];
        if (b === w[0]) ring.push(...w.slice(1));
        else if (b === w[w.length - 1]) ring.push(...w.slice(0, -1).reverse());
        else if (a === w[w.length - 1]) ring.unshift(...w.slice(0, -1));
        else if (a === w[0]) ring.unshift(...w.slice(1).reverse());
        else continue;
        used[j] = true;
        changed = true;
      }
    }
    const pts = ring.map((id) => nodeMap.get(id)).filter(Boolean);
    const closed = ring[0] === ring[ring.length - 1];
    if (closed && pts.length >= 4) {
      if (dist(pts[0], pts[pts.length - 1]) < 0.5) pts.pop();
      rings.push(pts);
    } else if (!closed && pts.length > 8) {
      rings.push(pts);
    }
  }
  return rings;
}

const yangtzeDoc = await loadExtraRelation(28656);
const yNodes = new Map();
for (const n of yangtzeDoc.node || []) yNodes.set(n['@_id'], proj(Number(n['@_lon']), Number(n['@_lat'])));
const yWays = new Map();
for (const w of yangtzeDoc.way || []) yWays.set(w['@_id'], { nds: (w.nd || []).map((x) => x['@_ref']), tags: toTags(w.tag) });
const yRel = yangtzeDoc.relation[0];
const yOuterWays = (yRel.member || []).filter((m) => m['@_role'] === 'outer').map((m) => yWays.get(m['@_ref'])).filter(Boolean);
const yInnerWays = (yRel.member || []).filter((m) => m['@_role'] === 'inner').map((m) => yWays.get(m['@_ref'])).filter(Boolean);
const yangtzeOuter = assembleRings(yOuterWays, yNodes).sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
const yangtzeIslands = assembleRings(yInnerWays, yNodes).filter((r) => r.length >= 4);
console.log(`长江真实多边形: outer ${yangtzeOuter?.length} pts, islands ${yangtzeIslands.length}`);

function rowCrossings(ring, z) {
  const xs = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j];
    const b = ring[i];
    if (a[1] <= z && b[1] > z) xs.push(a[0] + ((z - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    else if (b[1] <= z && a[1] > z) xs.push(b[0] + ((z - b[1]) / (a[1] - b[1])) * (a[0] - b[0]));
  }
  xs.sort((p, q) => p - q);
  const spans = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.5) spans.push([xs[i], xs[i + 1]]);
  return spans;
}
function subtractSpans(base, cut) {
  let out = base;
  for (const [c0, c1] of cut) {
    const next = [];
    for (const [a, b] of out) {
      if (c1 <= a || c0 >= b) {
        next.push([a, b]);
        continue;
      }
      if (c0 > a + 0.2) next.push([a, c0]);
      if (c1 < b - 0.2) next.push([c1, b]);
    }
    out = next;
  }
  return out;
}
function yangtzeSpansAt(z, clipBounds = BOUNDS) {
  const base = rowCrossings(yangtzeOuter, z).map(([a, b]) => [Math.max(a, clipBounds.minX), Math.min(b, clipBounds.maxX)]).filter(([a, b]) => b - a > 1);
  if (!base.length) return [];
  const holes = [];
  for (const isl of yangtzeIslands) {
    for (const [a, b] of rowCrossings(isl, z)) holes.push([a, b]);
  }
  holes.sort((p, q) => p[0] - q[0]);
  return subtractSpans(base, holes);
}

// 用水平扫描带把长江裁成适应沙盘边界的多个连通水面，避免自交与越界
const yangtzePolys = [];
{
  const STEP = 24;
  const rows = [];
  const z0 = BOUNDS.minZ;
  const z1 = BOUNDS.maxZ;
  for (let z = z0; z < z1 - 0.1; z += STEP) {
    const ze = Math.min(z + STEP, z1);
    const spans = yangtzeSpansAt((z + ze) / 2);
    rows.push({ z0: z, z1: ze, spans });
  }
  // 合并相邻行的区间为连通块
  const parent = [];
  const items = [];
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };
  let prev = [];
  for (let ri = 0; ri < rows.length; ri += 1) {
    const cur = [];
    for (const sp of rows[ri].spans) {
      const id = items.length;
      items.push({ ri, sp });
      parent.push(id);
      cur.push({ id, sp });
      for (const p of prev) if (sp[0] < p.sp[1] - 1 && sp[1] > p.sp[0] + 1) union(id, p.id);
    }
    prev = cur;
  }
  const comps = new Map();
  items.forEach((it, id) => {
    const root = find(id);
    if (!comps.has(root)) comps.set(root, []);
    comps.get(root).push(it);
  });
  for (const list of comps.values()) {
    const byRow = new Map();
    for (const it of list) {
      if (!byRow.has(it.ri)) byRow.set(it.ri, []);
      byRow.get(it.ri).push(it.sp);
    }
    const ris = [...byRow.keys()].sort((a, b) => a - b);
    // 仅保留连续行组成的连通块
    const groups = [];
    let curGroup = [ris[0]];
    for (let i = 1; i < ris.length; i += 1) {
      if (ris[i] === ris[i - 1] + 1) curGroup.push(ris[i]);
      else {
        groups.push(curGroup);
        curGroup = [ris[i]];
      }
    }
    groups.push(curGroup);
    for (const group of groups) {
      const west = [];
      const east = [];
      for (const ri of group) {
        const spans = byRow.get(ri);
        const x0 = Math.min(...spans.map((s) => s[0]));
        const x1 = Math.max(...spans.map((s) => s[1]));
        west.push([x0, rows[ri].z0], [x0, rows[ri].z1]);
        east.push([x1, rows[ri].z1], [x1, rows[ri].z0]);
      }
      const ring = [...west, ...east];
      const area = Math.abs(ringArea(ring));
      if (area < 2500) continue;
      const bb = bboxOf(ring);
      const holes = [];
      for (const isl of yangtzeIslands) {
        const c = ringCentroid(isl);
        if (c[0] > bb.minX + 2 && c[0] < bb.maxX - 2 && c[1] > bb.minZ + 2 && c[1] < bb.maxZ - 2 && pointInRing(c[0], c[1], ring)) {
          const clipped = clipPolygonRect(isl, BOUNDS);
          if (clipped.length >= 3) holes.push(clipped.map((p) => [r1(p[0]), r1(p[1])]));
        }
      }
      yangtzePolys.push({ k: 'river', n: '长江', p: ring.map((p) => [r1(p[0]), r1(p[1])]), ...(holes.length ? { h: holes } : {}) });
    }
  }
  console.log(`长江水面: ${yangtzePolys.length} 个连通块, 顶点 ${yangtzePolys.reduce((s, w) => s + w.p.length, 0)}`);
}

/* ------------------------------------------------------------------ */
/* 青弋江与湖泊                                                        */
/* ------------------------------------------------------------------ */

const water = [...yangtzePolys];

// 青弋江：由 OSM 主河道中心线生成受控河面（仅用于无河岸多边形的河段）
let qingyiNav = null;
{
  const qDoc = await loadExtraRelation(12567213);
  const qNodes = new Map();
  for (const n of qDoc.node || []) qNodes.set(n['@_id'], proj(Number(n['@_lon']), Number(n['@_lat'])));
  const qWays = new Map();
  for (const w of qDoc.way || []) qWays.set(w['@_id'], { nds: (w.nd || []).map((x) => x['@_ref']) });
  const qRel = qDoc.relation[0];
  const members = (qRel.member || []).filter((m) => m['@_role'] === 'main_stream').map((m) => qWays.get(m['@_ref'])).filter(Boolean);
  const rings = assembleRings(members, qNodes);
  const main = rings.sort((a, b) => b.length - a.length)[0] || [];
  const clipped = clipPolyline(main, { minX: BOUNDS.minX - 400, maxX: BOUNDS.maxX + 300, minZ: BOUNDS.minZ - 200, maxZ: BOUNDS.maxZ + 200 });
  const line = clipped.sort((a, b) => b.length - a.length)[0] || [];
  // 靠近汇流口处略向南平移，避免中江塔塔基落在水里
  const shifted = line.filter((p) => p[0] > -1000).map(([x, z]) => {
    const shift = 24 * smoothstep(-250, 350, x) * (1 - smoothstep(900, 1900, x));
    return [x, z + shift];
  });
  const halfFn = ({ x }) => 36 + 11 * smoothstep(350, 1600, x);
  const i0 = shifted.findIndex((p) => p[0] >= BOUNDS.minX);
  let start = i0;
  while (start > 0 && shifted[start][0] > BOUNDS.minX - 80) start -= 1;
  const clippedLine = shifted.filter(([x]) => x > BOUNDS.minX - 80 && x < BOUNDS.maxX + 80);
  if (clippedLine.length >= 2) {
    const { ring, centerline, halves } = ribbon(clippedLine, halfFn, 30);
    const c = clipPolygonRect(ring, BOUNDS);
    if (c.length >= 3) water.push({ k: 'river', n: '青弋江', p: c.map((p) => [r1(p[0]), r1(p[1])]) });
    const navCenter = [];
    const navHalf = [];
    for (let i = 0; i < centerline.length; i += 1) {
      const [x, z] = centerline[i];
      if (x < BOUNDS.minX + 30 || x > BOUNDS.maxX - 30 || z < BOUNDS.minZ + 20 || z > BOUNDS.maxZ - 20) continue;
      navCenter.push([r1(x), r1(z)]);
      navHalf.push(r1(halves[i]));
    }
    qingyiNav = { n: '青弋江', center: navCenter, half: navHalf };
    console.log(`青弋江: centerline ${centerline.length} pts, nav ${navCenter.length}`);
  }
  void start;
}

// 湖泊（multipolygon 关系）
const WATER_REL_NAMES = { 5490663: '镜湖', 5490664: '镜湖', 13874529: '汀塘', 12098836: '汀棠湖', 20215733: '湖泊' };
for (const [id, rel] of rels) {
  const t = rel.tags;
  if (t.type !== 'multipolygon' || t.natural !== 'water') continue;
  if (id === '28656') continue;
  const outerWays = [];
  const innerWays = [];
  for (const m of rel.members) {
    if (m.type !== 'way') continue;
    const w = ways.get(m.ref);
    if (!w) continue;
    (m.role === 'inner' ? innerWays : outerWays).push(w);
  }
  const outerRings = assembleRings(outerWays, new Map([...nodes].filter(([nid]) => waysHasNode(outerWays, nid)).map(([nid, n]) => [nid, proj(n.lon, n.lat)])));
  if (!outerRings.length) continue;
  outerRings.sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)));
  const outer = outerRings[0];
  const c = ringCentroid(outer);
  if (c[0] < BOUNDS.minX || c[0] > BOUNDS.maxX || c[1] < BOUNDS.minZ || c[1] > BOUNDS.maxZ) continue;
  const clipped = clipPolygonRect(outer, BOUNDS);
  if (clipped.length < 3) continue;
  const holes = [];
  const innerMap = new Map([...nodes].filter(([nid]) => waysHasNode(innerWays, nid)).map(([nid, n]) => [nid, proj(n.lon, n.lat)]));
  for (const ring of assembleRings(innerWays, innerMap)) {
    const hc = ringCentroid(ring);
    if (hc[0] > BOUNDS.minX + 5 && hc[0] < BOUNDS.maxX - 5 && hc[1] > BOUNDS.minZ + 5 && hc[1] < BOUNDS.maxZ - 5) {
      const hcl = clipPolygonRect(ring, BOUNDS);
      if (hcl.length >= 3) holes.push(hcl.map((p) => [r1(p[0]), r1(p[1])]));
    }
  }
  const area = Math.abs(ringArea(clipped));
  if (area < 1500) continue;
  water.push({ k: area > 15000 ? 'lake' : 'pond', n: WATER_REL_NAMES[id] || t.name || '', p: clipped.map((p) => [r1(p[0]), r1(p[1])]), ...(holes.length ? { h: holes } : {}) });
}
function waysHasNode(wayList, nid) {
  for (const w of wayList) if (w.nds && w.nds.includes(nid)) return true;
  return false;
}

// 其它闭合水体（池塘、水池、水库）
const lakeList = [];
for (const [id, w] of ways) {
  const t = w.tags;
  if (!(t.natural === 'water' || (t.water && !t.building) || t.landuse === 'basin' || t.waterway === 'riverbank')) continue;
  if (!isClosed(w)) continue;
  const ring = closedRing(w);
  if (ring.length < 3) continue;
  const area = Math.abs(ringArea(ring));
  if (area < 180) continue;
  const c = ringCentroid(ring);
  if (c[0] < BOUNDS.minX + 15 || c[0] > BOUNDS.maxX - 15 || c[1] < BOUNDS.minZ + 15 || c[1] > BOUNDS.maxZ - 15) continue;
  const clipped = clipPolygonRect(ring, BOUNDS);
  if (clipped.length < 3) continue;
  const kind = t.landuse === 'basin' ? 'basin' : area > 15000 ? 'lake' : 'pond';
  const item = { k: kind, n: t.name || '', p: clipped.map((p) => [r1(p[0]), r1(p[1])]) };
  water.push(item);
  lakeList.push({ ring: clipped, holes: [], bbox: bboxOf(clipped), name: t.name || '' });
}
// 将 multipolygon 湖泊也加入快速检测列表
for (const w of water) {
  if (w.k !== 'lake' && w.k !== 'pond' && w.k !== 'basin') continue;
  if (lakeList.some((l) => l.ring === w.p)) continue;
  lakeList.push({ ring: w.p, holes: w.h || [], bbox: bboxOf(w.p), name: w.n || '' });
}
console.log(`水体: ${water.length} 片（含湖泊池塘）`);

// 河流快速扫描表：长江 + 青弋江，每 25m 一行
const ROW_STEP = 25;
const riverTable = (() => {
  const n = Math.ceil((BOUNDS.maxZ - BOUNDS.minZ) / ROW_STEP);
  const rows = [];
  const qingyiPoly = water.find((w) => w.n === '青弋江');
  for (let i = 0; i < n; i += 1) {
    const z = BOUNDS.minZ + (i + 0.5) * ROW_STEP;
    let spans = yangtzeSpansAt(z);
    if (qingyiPoly) spans = spans.concat(rowCrossings(qingyiPoly.p, z).map(([a, b]) => [clamp(a, BOUNDS.minX, BOUNDS.maxX), clamp(b, BOUNDS.minX, BOUNDS.maxX)]).filter(([a, b]) => b - a > 0.5));
    spans.sort((a, b) => a[0] - b[0]);
    rows.push(spans);
  }
  return { z0: BOUNDS.minZ, step: ROW_STEP, rows };
})();

function inRiver(x, z, pad = 0) {
  if (z < BOUNDS.minZ - pad || z > BOUNDS.maxZ + pad || x < BOUNDS.minX - pad || x > BOUNDS.maxX + pad) return false;
  const i = clamp(Math.floor((z - riverTable.z0) / riverTable.step), 0, riverTable.rows.length - 1);
  const spans = riverTable.rows[i];
  for (const [a, b] of spans) if (x > a - pad && x < b + pad) return true;
  return false;
}
function inLake(x, z, pad = 0) {
  for (const l of lakeList) {
    if (x < l.bbox.minX - pad || x > l.bbox.maxX + pad || z < l.bbox.minZ - pad || z > l.bbox.maxZ + pad) continue;
    if (pointInRings(x, z, l.ring, l.holes)) return true;
    if (pad > 0) {
      const ring = l.ring;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        if (segDist(x, z, ring[j][0], ring[j][1], ring[i][0], ring[i][1]) < pad) return true;
      }
    }
  }
  return false;
}
function inAnyWater(x, z, pad = 0) {
  return inRiver(x, z, pad) || inLake(x, z, pad);
}

/* ------------------------------------------------------------------ */
/* 绿地与地块                                                          */
/* ------------------------------------------------------------------ */

const greens = [];
const zones = [];
const greenTestRings = [];
const GREEN_KEYS = {
  leisure: { park: 'park', garden: 'garden', pitch: 'pitch', sports_centre: 'park', nature_reserve: 'forest' },
  landuse: { forest: 'forest', grass: 'grass', meadow: 'meadow', recreation_ground: 'grass', cemetery: 'park', village_green: 'grass' },
  natural: { wood: 'forest', scrub: 'scrub', grassland: 'grass' },
};
const ZONE_KEYS = { residential: 'residential', commercial: 'commercial', retail: 'commercial', industrial: 'industrial', railway: 'railway', education: 'education', governmental: 'civic', construction: 'construction', military: 'military' };

for (const [id, w] of ways) {
  if (!isClosed(w)) continue;
  const t = w.tags;
  let kind = null;
  if (t.tourism === 'theme_park') kind = 'theme_park';
  if (!kind && t.leisure && GREEN_KEYS.leisure[t.leisure]) kind = GREEN_KEYS.leisure[t.leisure];
  if (!kind && t.landuse && GREEN_KEYS.landuse[t.landuse]) kind = GREEN_KEYS.landuse[t.landuse];
  if (!kind && t.natural && GREEN_KEYS.natural[t.natural]) kind = GREEN_KEYS.natural[t.natural];
  if (kind) {
    const ring = closedRing(w);
    if (ring.length < 3) continue;
    const area = Math.abs(ringArea(ring));
    if (area < 60) continue;
    const c = ringCentroid(ring);
    if (c[0] < BOUNDS.minX || c[0] > BOUNDS.maxX || c[1] < BOUNDS.minZ || c[1] > BOUNDS.maxZ) continue;
    const clipped = clipPolygonRect(ring, BOUNDS);
    if (clipped.length < 3) continue;
    greens.push({ k: kind, n: t.name || '', p: clipped.map((p) => [r1(p[0]), r1(p[1])]) });
    if (['park', 'garden', 'forest', 'theme_park', 'pitch'].includes(kind)) greenTestRings.push({ ring: clipped, bbox: bboxOf(clipped) });
    continue;
  }
  if (t.landuse && ZONE_KEYS[t.landuse]) {
    const ring = closedRing(w);
    if (ring.length < 3) continue;
    const area = Math.abs(ringArea(ring));
    if (area < 2500) continue;
    const c = ringCentroid(ring);
    if (c[0] < BOUNDS.minX || c[0] > BOUNDS.maxX || c[1] < BOUNDS.minZ || c[1] > BOUNDS.maxZ) continue;
    const clipped = clipPolygonRect(ring, BOUNDS);
    if (clipped.length < 3) continue;
    zones.push({ k: ZONE_KEYS[t.landuse], p: clipped.map((p) => [r1(p[0]), r1(p[1])]) });
  }
}
const greenHash = new CircleHash(160);
for (const g of greenTestRings) {
  const c = ringCentroid(g.ring);
  const dx = g.bbox.maxX - g.bbox.minX;
  const dz = g.bbox.maxZ - g.bbox.minZ;
  greenHash.add(c[0], c[1], Math.hypot(dx, dz) / 2 + 30, g);
}
function inGreen(x, z) {
  const c = 160;
  // 需要检查所有覆盖单元（绿色多边形可能较大多次注册）
  for (const g of greenTestRings) {
    if (x < g.bbox.minX || x > g.bbox.maxX || z < g.bbox.minZ || z > g.bbox.maxZ) continue;
    if (pointInRing(x, z, g.ring)) return true;
  }
  return false;
}
console.log(`绿地 ${greens.length} 片, 地块 ${zones.length} 片`);

/* ------------------------------------------------------------------ */
/* 道路、铁路与交通走廊                                                */
/* ------------------------------------------------------------------ */

const ROAD_CLASSES = {
  motorway: ['arterial', 16], motorway_link: ['link', 7], trunk: ['arterial', 18], trunk_link: ['link', 7.5],
  primary: ['primary', 15], primary_link: ['link', 7], secondary: ['secondary', 11], secondary_link: ['link', 6],
  tertiary: ['tertiary', 9], tertiary_link: ['link', 5.5], residential: ['local', 6.2], unclassified: ['local', 5.6],
  living_street: ['local', 5], service: ['service', 4.2], pedestrian: ['pedestrian', 8], footway: ['path', 2.1],
  path: ['path', 1.9], cycleway: ['path', 1.9], steps: ['path', 2.2],
};
const roads = [];
for (const [id, w] of ways) {
  const t = w.tags;
  const spec = ROAD_CLASSES[t.highway];
  if (!spec) continue;
  if (t.area === 'yes') continue;
  const pts = wayPoints(w);
  if (pts.length < 2) continue;
  for (const piece of clipPolyline(pts, BOUNDS)) {
    const simp = simplifyLine(piece, spec[0] === 'path' ? 2.2 : 1.2);
    if (simp.length < 2) continue;
    const bridge = t.bridge === 'yes' || t.bridge === 'viaduct' || t.bridge === 'boardwalk';
    const tunnel = t.tunnel === 'yes' || t.tunnel === 'building_passage';
    if (tunnel) continue;
    roads.push({ i: id, n: t.name || '', c: spec[0], w: spec[1] + (bridge && spec[1] > 5 ? 1.5 : 0), b: bridge ? 1 : 0, t: 0, l: Number(t.layer || 0), p: simp.map((p) => [r1(p[0]), r1(p[1])]) });
  }
}
console.log(`道路 ${roads.length} 段`);

const rails = [];
for (const [id, w] of ways) {
  const t = w.tags;
  if (!['rail', 'light_rail'].includes(t.railway)) continue;
  const pts = wayPoints(w);
  if (pts.length < 2) continue;
  for (const piece of clipPolyline(pts, BOUNDS)) {
    const simp = simplifyLine(piece, 2);
    if (simp.length < 2) continue;
    rails.push({ i: id, n: t.name || '', k: t.railway, b: t.bridge === 'yes' || t.bridge === 'viaduct' ? 1 : 0, p: simp.map((p) => [r1(p[0]), r1(p[1])]) });
  }
}
console.log(`铁路 ${rails.length} 段`);

function chainWays(wayList, tol = 90) {
  const list = wayList.filter((w) => w.pts.length >= 2).map((w) => ({ ...w, pts: w.pts.slice() }));
  if (!list.length) return [];
  list.sort((a, b) => lineLength(b.pts) - lineLength(a.pts));
  const candidate = list[0].pts.slice();
  const used = new Set([list[0].id]);
  let changed = true;
  while (changed) {
    changed = false;
    let best = null;
    for (const w of list) {
      if (used.has(w.id)) continue;
      const a = candidate[0];
      const b = candidate[candidate.length - 1];
      const s = w.pts[0];
      const e = w.pts[w.pts.length - 1];
      const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
      const options = [
        { kind: 'bs', dist: d(b, s) },
        { kind: 'be', dist: d(b, e) },
        { kind: 'ae', dist: d(a, e) },
        { kind: 'as', dist: d(a, s) },
      ].filter((o) => o.dist < tol);
      if (!options.length) continue;
      options.sort((x, y) => x.dist - y.dist);
      if (!best || options[0].dist < best.dist) best = { w, kind: options[0].kind, dist: options[0].dist };
    }
    if (best) {
      const w = best.w;
      if (best.kind === 'bs') candidate.push(...w.pts.slice(1));
      else if (best.kind === 'be') candidate.push(...w.pts.slice(0, -1).reverse());
      else if (best.kind === 'ae') candidate.unshift(...w.pts.slice(0, -1));
      else candidate.unshift(...w.pts.slice(1).reverse());
      used.add(w.id);
      changed = true;
    }
  }
  return candidate;
}
function buildNamedChains({ predicate, nameOf, minLength, tol }) {
  const groups = new Map();
  for (const [id, w] of ways) {
    if (!predicate(w)) continue;
    const name = nameOf(w);
    if (!name) continue;
    const pts = wayPoints(w);
    if (pts.length < 2) continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push({ id, pts });
  }
  const out = [];
  for (const [name, list] of groups) {
    const chain = chainWays(list, tol);
    const pieces = clipPolyline(chain, BOUNDS);
    let best = null;
    for (const piece of pieces) {
      const bits = simplifyLine(piece, 1.8).map((p) => [r1(p[0]), r1(p[1])]);
      const len = lineLength(bits);
      if (!best || len > best.len) best = { len, pts: bits };
    }
    if (best && best.len >= minLength) out.push({ n: name, len: best.len, p: best.pts });
  }
  return out.sort((a, b) => b.len - a.len);
}

const trafficRoutes = buildNamedChains({
  predicate: (w) => {
    const t = w.tags;
    if (!['trunk', 'primary', 'secondary', 'tertiary'].includes(t.highway)) return false;
    if (t.bridge === 'yes' || t.bridge === 'viaduct' || t.tunnel === 'yes') return false;
    if (!t.name || /大桥|三桥|临江桥|引桥|高架|高速|轨道|立交/.test(t.name)) return false;
    return true;
  },
  nameOf: (w) => w.tags.name,
  minLength: 420,
  tol: 4,
}).slice(0, 120);
const trafficClassWidth = { trunk: 18, primary: 15, secondary: 11, tertiary: 9 };
for (const route of trafficRoutes) {
  let width = 11;
  for (const [, w] of ways) {
    if (w.tags.name === route.n && trafficClassWidth[w.tags.highway]) width = Math.max(width, trafficClassWidth[w.tags.highway]);
  }
  route.w = width;
  route.len = Math.round(route.len);
}
console.log(`车流走廊 ${trafficRoutes.length} 条: ${trafficRoutes.slice(0, 8).map((r) => `${r.n}(${r.len}m)`).join(', ')}`);

const railRoutes = buildNamedChains({
  predicate: (w) => w.tags.railway === 'rail' && ['合杭高速线', '宁安客专线', '宁芜线', '淮南线'].includes(w.tags.name),
  nameOf: (w) => w.tags.name,
  minLength: 1500,
  tol: 16,
}).filter((r) => r.len < 38000).slice(0, 4);
for (const r of railRoutes) r.len = Math.round(r.len);
console.log(`铁路走廊: ${railRoutes.map((r) => `${r.n}(${r.len}m)`).join(', ')}`);

/* ------------------------------------------------------------------ */
/* 轨道交通 1、2 号线（来自 OSM route 关系，含地下段与全部站点）           */
/* ------------------------------------------------------------------ */

function buildMonorail(relIds, name) {
  let rel = null;
  let travelWays = [];
  for (const rid of relIds) {
    const r = rels.get(rid);
    if (!r) continue;
    const ws = [];
    for (const m of r.members) {
      if (m.type !== 'way') continue;
      const w = ways.get(m.ref);
      if (w && w.tags.railway === 'monorail') ws.push({ id: m.ref, w });
    }
    if (ws.length && (!rel || ws.length > travelWays.length)) {
      rel = r;
      travelWays = ws;
    }
  }
  if (!rel) {
    console.warn(`未找到 ${name} 的 route 关系`);
    return null;
  }
  // 按成员顺序拼接（必要时反转路径）
  const chain = [];
  const used = new Set();
  let totalTunnel = 0;
  function appendWay(entry) {
    const { id, w } = entry;
    const nds = w.nds.slice();
    const tunnel = w.tags.tunnel === 'yes' || Number(w.tags.layer) < 0;
    if (!chain.length) {
      chain.push(...nds.map((nid) => ({ nid, tunnel })));
      chain[chain.length - 1].endFlag = true;
      used.add(id);
      return true;
    }
    const last = chain[chain.length - 1].nid;
    const first = nds[0];
    const end = nds[nds.length - 1];
    if (last === first) chain.push(...nds.slice(1).map((nid) => ({ nid, tunnel })));
    else if (last === end) chain.push(...nds.slice(0, -1).reverse().map((nid) => ({ nid, tunnel })));
    else return false;
    if (tunnel) totalTunnel += 1;
    used.add(id);
    return true;
  }
  for (const entry of travelWays) if (!used.has(entry.id)) appendWay(entry);
  // 补齐未接入的 monorail 成员（按最近端点）
  let guard = 0;
  while (used.size < travelWays.length && guard < 40) {
    guard += 1;
    const last = chain[chain.length - 1].nid;
    let best = null;
    let bestD = 30;
    for (const entry of travelWays) {
      if (used.has(entry.id)) continue;
      const nds = entry.w.nds;
      const d0 = nodes.has(last) && nodes.has(nds[0]) ? dist(proj(nodes.get(last).lon, nodes.get(last).lat), proj(nodes.get(nds[0]).lon, nodes.get(nds[0]).lat)) : Infinity;
      const d1 = nodes.has(last) && nodes.has(nds[nds.length - 1]) ? dist(proj(nodes.get(last).lon, nodes.get(last).lat), proj(nodes.get(nds[nds.length - 1]).lon, nodes.get(nds[nds.length - 1]).lat)) : Infinity;
      const d = Math.min(d0, d1);
      if (d < bestD) {
        bestD = d;
        best = { entry, reversed: d1 < d0 };
      }
    }
    if (!best) break;
    const nds = best.entry.w.nds.slice();
    if (best.reversed) nds.reverse();
    const tunnel = best.entry.w.tags.tunnel === 'yes' || Number(best.entry.w.tags.layer) < 0;
    // 端点不完全相等时直接连接
    if (chain[chain.length - 1].nid === nds[0]) chain.push(...nds.slice(1).map((nid) => ({ nid, tunnel })));
    else chain.push(...nds.map((nid) => ({ nid, tunnel })));
    used.add(best.entry.id);
  }
  // 节点 → 坐标，并标记每段是否地下
  const leafletNodes = [];
  for (const it of chain) {
    const n = nodes.get(it.nid);
    if (!n) continue;
    const p = proj(n.lon, n.lat);
    if (leafletNodes.length && dist(leafletNodes[leafletNodes.length - 1].p, p) < 0.5) {
      leafletNodes[leafletNodes.length - 1].tunnel = leafletNodes[leafletNodes.length - 1].tunnel && it.tunnel;
      continue;
    }
    leafletNodes.push({ p, tunnel: it.tunnel });
  }
  // tunnels[i] 表示从 pts[i] 到 pts[i+1] 是否位于地下
  const pts = [];
  const tunnels = [];
  for (let i = 0; i < leafletNodes.length; i += 1) {
    const cur = leafletNodes[i];
    if (pts.length && dist(pts[pts.length - 1], cur.p) < 0.2) continue;
    pts.push([r1(cur.p[0]), r1(cur.p[1])]);
    if (pts.length > 1) tunnels.push(leafletNodes[i].tunnel);
  }
  // 累计弧长
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  // 沿线站点：扫描所有 monorail station 节点并投影
  const stations = [];
  for (const [nid, n] of nodes) {
    const t = n.tags;
    const isStationNode = t.station === 'monorail' && (t.railway === 'station' || t.public_transport === 'station');
    const isStopNode = t.monorail === 'yes' && t.railway === 'stop' && t.name;
    if (!isStationNode && !isStopNode) continue;
    const p = proj(n.lon, n.lat);
    if (p[0] < BOUNDS.minX || p[0] > BOUNDS.maxX || p[1] < BOUNDS.minZ || p[1] > BOUNDS.maxZ) continue;
    if (t.network && !t.network.includes(name.replace('芜湖轨道交通', ''))) continue;
    let bestD = Infinity;
    let bestS = 0;
    let bestPoint = null;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const l2 = dx * dx + dz * dz || 1;
      const tt = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2, 0, 1);
      const d = Math.hypot(p[0] - (a[0] + dx * tt), p[1] - (a[1] + dz * tt));
      if (d < bestD) {
        bestD = d;
        bestS = cum[i] + tt * (cum[i + 1] - cum[i]);
        bestPoint = [a[0] + dx * tt, a[1] + dz * tt];
        bestPoint.seg = i;
      }
    }
    if (bestD > 45 || !bestPoint) continue;
    const seg = bestPoint.seg ?? 0;
    const underground = Boolean(tunnels[Math.min(seg, tunnels.length - 1)]);
    stations.push({ n: t.name || '', x: r1(bestPoint[0]), z: r1(bestPoint[1]), s: Math.round(bestS), underground, off: Math.round(bestD) });
  }
  // 同名站点去重（保留离线路最近的一个）
  const byName = new Map();
  for (const st of stations) {
    const prev = byName.get(st.n);
    if (!prev || st.off < prev.off) byName.set(st.n, st);
  }
  const stList = [...byName.values()].sort((a, b) => a.s - b.s).map(({ n, x, z, s, underground }) => ({ n, x, z, s, underground }));
  console.log(`${name}: ${pts.length} pts, ${(total / 1000).toFixed(1)} km, 地下段 ${tunnels.filter(Boolean).length}/${tunnels.length}, 站点 ${stList.length} (地下 ${stList.filter((s) => s.underground).length})`);
  return { id: name.includes('1号线') ? 'line1' : 'line2', name, pts, tunnels, stations: stList, length: Math.round(total) };
}

const monorails = [];
const line1 = buildMonorail(['13401846', '13401847', '13401848'], '芜湖轨道交通1号线');
const line2 = buildMonorail(['13601036', '13601037', '13601038'], '芜湖轨道交通2号线');
if (line1) monorails.push(line1);
if (line2) monorails.push(line2);
if (monorails.length < 2) throw new Error('轨道交通线路构建失败');

// 用于建筑补全的车站聚落
const stationCluster = new CircleHash(200);
for (const mo of monorails) for (const st of mo.stations) stationCluster.add(st.x, st.z, st.underground ? 220 : 460, st);

// 为远离主路网的轨道站补一条站前接驳路，使沿线站点与城市路网连通
{
  const access = [];
  for (const mo of monorails) {
    for (const st of mo.stations) {
      if (st.underground) continue;
      let best = null;
      for (const rd of roads) {
        if (rd.c === 'path' || rd.c === 'pedestrian' || rd.c === 'service' || rd.b) continue;
        for (let i = 0; i < rd.p.length - 1; i += 1) {
          const a = rd.p[i];
          const b = rd.p[i + 1];
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          const l2 = dx * dx + dz * dz || 1;
          const tt = clamp(((st.x - a[0]) * dx + (st.z - a[1]) * dz) / l2, 0, 1);
          const qx = a[0] + dx * tt;
          const qz = a[1] + dz * tt;
          const d = Math.hypot(st.x - qx, st.z - qz);
          if (d < 700 && (!best || d < best.d)) best = { d, x: qx, z: qz, hw: rd.w / 2 };
        }
      }
      if (!best || best.d < 26) continue;
      const mx = (st.x + best.x) / 2 + (best.z - st.z) * 0.12;
      const mz = (st.z + best.z) / 2 - (best.x - st.x) * 0.12;
      access.push({ i: 'station_access', n: '站前路', c: 'local', w: 5.6, b: 0, t: 0, l: 0, p: [[r1(st.x), r1(st.z)], [r1(mx), r1(mz)], [r1(best.x), r1(best.z)]] });
    }
  }
  roads.push(...access);
  console.log(`站前接驳路 ${access.length} 条`);
}


/* ------------------------------------------------------------------ */
/* 建筑：OSM 轮廓 + 受约束的程序化补全                                  */
/* ------------------------------------------------------------------ */

const SKIP_ROAD_NAMES = /长江大桥|长江三桥|临江桥|引桥/;
const HANDCRAFTED_SKIP = new Set(['中江塔', '广济寺塔', '芜湖天主堂', '神父楼', '老芜湖海关旧址', '芜湖圣母院旧址', '主教公署旧址', '英国驻芜湖领事官邸旧址', '洋员帮办楼旧址', '总税务司公所旧址', '大官山天主教修士楼旧址', '竟成新楼', '金鹰皇冠假日酒店']);
const coreCenter = [1150, 2300];
const coreDist = (x, z) => Math.hypot(x - coreCenter[0], z - coreCenter[1]);

const ancientTownRing = (() => {
  const w = ways.get('1015398399');
  return w ? closedRing(w) : [];
})();
const pedestrianStreet = (() => {
  const w = ways.get('422791722');
  return w ? wayPoints(w) : [];
})();
const shenshanCenter = [4350, -120];

// 手工地标与特殊片区的避让圆
const EXCLUSIONS = [
  { x: 276, z: 2815, r: 62, name: '中江塔' },
  { x: 1500, z: 1445, r: 110, name: '广济寺' },
  { x: 1040, z: 2035, r: 112, name: '鸠兹广场' },
  { x: 2948, z: 305, r: 250, name: '芜湖站' },
  { x: 1670, z: -3000, r: 500, name: '方特' },
  { x: 214, z: 2348, r: 64, name: '天主堂' },
  { x: -325, z: 1623, r: 58, name: '老海关' },
  { x: 2000, z: 4630, r: 250, name: '奥体' },
  { x: 540, z: 2110, r: 58, name: '领事署' },
  { x: 650, z: 2125, r: 46, name: '洋员楼' },
  { x: 530, z: 2260, r: 46, name: '税务司' },
  { x: -90, z: 1195, r: 58, name: '圣母院' },
  { x: 750, z: 1420, r: 82, name: '金鹰' },
  { x: 1478, z: 2227, r: 105, name: '镜湖东岛' },
  { x: 1067, z: 2670, r: 68, name: '镜湖西岛' },
  { x: shenshanCenter[0], z: shenshanCenter[1], r: 360, name: '神山' },
];
function isExcluded(x, z, extra = 0) {
  for (const e of EXCLUSIONS) if (Math.hypot(x - e.x, z - e.z) < e.r + extra) return true;
  if (pedestrianStreet.length && distToPolyline(x, z, pedestrianStreet) < 24 + extra) return true;
  if (ancientTownRing.length && pointInRing(x, z, ancientTownRing)) return true;
  return false;
}

// 空间哈希：道路、铁路、单轨净空
const roadHash = new SegHash(48);
for (const rd of roads) {
  if (rd.c === 'path' || rd.c === 'pedestrian' || rd.c === 'service') continue;
  for (let i = 0; i < rd.p.length - 1; i += 1) roadHash.add(rd.p[i][0], rd.p[i][1], rd.p[i + 1][0], rd.p[i + 1][1], rd.w / 2 + 3.2);
}
const railHash = new SegHash(64);
for (const rail of rails) railHash.addPolyline(rail.p, 2.2);
const monoHash = new SegHash(64);
for (const mo of monorails) {
  for (let i = 0; i < mo.pts.length - 1; i += 1) {
    if (mo.tunnels[i]) continue;
    monoHash.add(mo.pts[i][0], mo.pts[i][1], mo.pts[i + 1][0], mo.pts[i + 1][1], 5.5);
  }
}
// 地铁/隧道段地面也留出出入口净空
for (const mo of monorails) {
  for (let i = 0; i < mo.pts.length - 1; i += 1) {
    if (!mo.tunnels[i]) continue;
    const a = mo.pts[i];
    const b = mo.pts[i + 1];
    if (inRiver((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 30)) continue;
  }
}

const buildings = [];
const existing = [];
const CELL = 44;
const buildGrid = new Map();
function gridAdd(item, radius) {
  const c = CELL;
  for (let ix = Math.floor((item.x - radius) / c); ix <= Math.floor((item.x + radius) / c); ix += 1) {
    for (let iz = Math.floor((item.z - radius) / c); iz <= Math.floor((item.z + radius) / c); iz += 1) {
      const k = `${ix},${iz}`;
      if (!buildGrid.has(k)) buildGrid.set(k, []);
      buildGrid.get(k).push(item);
    }
  }
}
function collides(x, z, radius) {
  const c = CELL;
  const cell = buildGrid.get(`${Math.floor(x / c)},${Math.floor(z / c)}`);
  if (!cell) return false;
  for (const e of cell) if (Math.hypot(x - e.x, z - e.z) < radius + e.r) return true;
  return false;
}

const TYPE_KIND = (type) => {
  if (['commercial', 'retail', 'office', 'hotel', 'mixed'].includes(type)) return 'commercial';
  if (['industrial', 'warehouse', 'hangar', 'factory', 'garage'].includes(type)) return 'industrial';
  if (['house', 'bungalow', 'roof', 'hut', 'shed', 'farm', 'barn'].includes(type)) return 'village';
  if (['train_station', 'transportation', 'civic', 'public', 'government'].includes(type)) return 'civic';
  if (['school', 'university', 'college', 'hospital', 'kindergarten', 'dormitory'].includes(type)) return 'civic';
  if (['church', 'temple', 'mosque', 'historic'].includes(type)) return 'historic';
  return 'residential';
};
const HEIGHT_OVERRIDES = { 苏宁广场: 142, 华亿商厦: 96, 凯德广场: 84, 八佰伴: 90, 鸿汇城: 82, 银泰城: 106, 金玺商业广场: 74, 伟星时代金融中心: 128, 安徽师范大学主教学楼: 30 };

function guessFloors(type, x, z, area, rand) {
  const dc = coreDist(x, z);
  const st = stationCluster.near(x, z, 0);
  const nearStation = st ? Math.hypot(x - st.x, z - st.z) : Infinity;
  const inCore = dc < 950;
  const commercial = ['commercial', 'retail', 'hotel', 'office', 'mixed'].includes(type);
  if (commercial) {
    if (inCore) return 8 + Math.floor(rand() * 17);
    if (dc < 2300 || nearStation < 260) return 5 + Math.floor(rand() * 11);
    return 3 + Math.floor(rand() * 6);
  }
  if (['house', 'bungalow', 'garage', 'roof', 'hut', 'shed', 'farm'].includes(type)) return 1 + Math.floor(rand() * 2);
  if (['industrial', 'warehouse', 'hangar', 'factory'].includes(type)) return area > 2200 ? 1 : 2 + Math.floor(rand() * 3);
  if (['university', 'college', 'school', 'hospital', 'civic', 'dormitory'].includes(type)) return 3 + Math.floor(rand() * 6);
  if (inCore) return 6 + Math.floor(rand() * 11);
  if (dc < 2000) return 5 + Math.floor(rand() * 9);
  if (dc < 3600 || nearStation < 300) return 4 + Math.floor(rand() * 7);
  return 3 + Math.floor(rand() * 5);
}

const osmLands = [];
for (const [id, w] of ways) {
  const t = w.tags;
  if (!t.building || !isClosed(w)) continue;
  const ring = closedRing(w);
  if (ring.length < 3) continue;
  const area = Math.abs(ringArea(ring));
  if (area < 18) continue;
  const c = ringCentroid(ring);
  if (c[0] < BOUNDS.minX + 12 || c[0] > BOUNDS.maxX - 12 || c[1] < BOUNDS.minZ + 12 || c[1] > BOUNDS.maxZ - 12) continue;
  if (t.name && HANDCRAFTED_SKIP.has(t.name)) continue;
  const type = t.building === 'yes' ? 'residential' : t.building;
  if (['train_station', 'transportation', 'roof', 'platform'].includes(type)) continue;
  if (inAnyWater(c[0], c[1], 2)) continue;
  if (isExcluded(c[0], c[1], 0)) continue;
  if (monoHash.near(c[0], c[1], 1) || railHash.near(c[0], c[1], -0.5)) continue;
  const bb = bboxOf(ring);
  if (bb.maxX - bb.minX > 320 || bb.maxZ - bb.minZ > 300) continue;
  const kind = TYPE_KIND(type);
  const rand = mulberry32(hashString(id));
  let height = 0;
  if (t.height) height = parseFloat(String(t.height).replace(/[^\d.]/g, '')) || 0;
  if (!height && (t['building:levels'] || t.levels)) height = (parseFloat(t['building:levels'] || t.levels) || 0) * 3.4;
  if (t.name && HEIGHT_OVERRIDES[t.name]) height = HEIGHT_OVERRIDES[t.name];
  let floors = height ? height / 3.4 : guessFloors(type, c[0], c[1], area, rand);
  if (ancientTownRing.length && distToPolyline(c[0], c[1], ancientTownRing) < 80) floors = Math.min(floors, 3);
  height = height || Math.min(165, Math.max(6, floors * 3.4 + 1.2));
  const item = { n: t.name || '', k: kind, t: floors > 12 || height > 46 ? 1 : 0, h: r1(height), p: ring.map((p) => [r1(p[0]), r1(p[1])]), x: c[0], z: c[1], src: 'osm' };
  osmLands.push(item);
  const e = { x: c[0], z: c[1], r: Math.hypot(bb.maxX - bb.minX, bb.maxZ - bb.minZ) * 0.5 + 2, ring };
  existing.push(e);
  gridAdd(e, e.r);
}
console.log(`OSM 建筑 ${osmLands.length} 栋`);

// 程序化补全：沿街布置，严格避让水面、绿地、轨道、桥隧、地标与既有建筑
const IMPLICIT_ROADS = roads.filter((rd) => !rd.b && !rd.t && ['arterial', 'primary', 'secondary', 'tertiary', 'local'].includes(rd.c) && rd.w >= 5.4);
const rand = mulberry32(20261215);
let infillCount = 0;
const MAX_INFILL = 11500;
const INFILL_KINDS = [];

function inAnyParkOrGreen(x, z) {
  return inGreen(x, z);
}
function canPlaceBuilding(x, z, along, deep, angle) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const pts = [[0, 0]];
  for (const [u, v] of [[-along / 2, -deep / 2], [along / 2, -deep / 2], [along / 2, deep / 2], [-along / 2, deep / 2]]) pts.push([x + u * ca - v * sa, z + u * sa + v * ca]);
  for (const [px, pz] of pts) {
    if (px < BOUNDS.minX + 45 || px > BOUNDS.maxX - 45 || pz < BOUNDS.minZ + 45 || pz > BOUNDS.maxZ - 45) return false;
    if (inRiver(px, pz, 14)) return false;
    if (inLake(px, pz, 10)) return false;
    if (isExcluded(px, pz, 7)) return false;
    if (roadHash.near(px, pz, 0.6)) return false;
    if (railHash.near(px, pz, 4.5)) return false;
    if (monoHash.near(px, pz, 4.5)) return false;
    const st = stationCluster.near(px, pz, 0);
    if (st && Math.hypot(px - st.x, pz - st.z) < (st.payload.underground ? 26 : 30)) return false;
  }
  if (inAnyParkOrGreen(x, z)) return false;
  for (const [px, pz] of pts.slice(1)) if (inGreen(px, pz)) return false;
  const radius = Math.hypot(along, deep) * 0.5;
  if (collides(x, z, radius)) return false;
  return true;
}

function urbanFactor(x, z) {
  const dc = coreDist(x, z);
  let f = dc < 800 ? 1.0 : dc < 1700 ? 0.82 : dc < 2800 ? 0.6 : 0.36;
  const st = stationCluster.near(x, z, 40);
  if (st) {
    const ds = Math.hypot(x - st.x, z - st.z);
    const boost = st.payload.underground ? 0.62 : ds < 170 ? 0.68 : 0.5;
    f = Math.max(f, boost * (0.72 + 0.28 * smoothstep(650, 80, ds)));
  }
  // 江北（长江以西）以村镇为主
  if (x < -1700) f *= 0.3;
  // 远郊快速衰减
  if (dc > 5200 && !st) f *= 0.55;
  return clamp(f, 0.06, 1);
}

function addInfill(x, z, angle, along, deep, kind, floors) {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const corners = [[-along / 2, -deep / 2], [along / 2, -deep / 2], [along / 2, deep / 2], [-along / 2, deep / 2]].map(([u, v]) => [r1(x + u * ca - v * sa), r1(z + u * sa + v * ca)]);
  const item = { n: '', k: kind, t: floors > 12 ? 1 : 0, h: r1(Math.max(6, floors * 3.4 + 1.2)), p: corners, x, z, src: 'infill' };
  buildings.push(item);
  const rad = Math.hypot(along, deep) * 0.5 + 1.8;
  const e = { x, z, r: rad };
  gridAdd(e, rad);
  infillCount += 1;
  INFILL_KINDS.push(kind);
}
for (const b of osmLands) buildings.push(b);

const roadClassSpacing = { arterial: 66, primary: 64, secondary: 70, tertiary: 76, local: 90 };
for (const rd of IMPLICIT_ROADS) {
  if (infillCount >= MAX_INFILL) break;
  const pts = rd.p;
  let traveled = 0;
  const spacing = roadClassSpacing[rd.c] || 80;
  let nextSample = rand() * spacing * 0.7;
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (infillCount >= MAX_INFILL) break;
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 1) continue;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const nx = -Math.sin(angle);
    const nz = Math.cos(angle);
    while (nextSample < traveled + segLen) {
      const tt = (nextSample - traveled) / segLen;
      const px = a[0] + (b[0] - a[0]) * tt;
      const pz = a[1] + (b[1] - a[1]) * tt;
      for (const side of [-1, 1]) {
        const f = urbanFactor(px, pz);
        const prob = f * (rd.c === 'local' ? 0.78 : 0.95);
        if (rand() > prob) continue;
        const width = rd.w;
        const offset = width / 2 + 14 + rand() * 11;
        const along = 15 + rand() * 16;
        const deep = 10.5 + rand() * 8;
        const bx = px + nx * side * offset;
        const bz = pz + nz * side * offset;
        if (!canPlaceBuilding(bx, bz, along, deep, angle)) continue;

        const dc = coreDist(bx, bz);
        const st = stationCluster.near(bx, bz, 90);
        const dSt = st ? Math.hypot(bx - st.x, bz - st.z) : Infinity;
        const core = dc < 1000;
        const nearStation = dSt < 260;
        let kind = 'residential';
        let floors;
        if (rand() < (core ? 0.34 : nearStation ? 0.28 : 0.12) && rd.c !== 'local') {
          kind = 'commercial';
          floors = core ? 7 + Math.floor(rand() * 12) : nearStation ? 5 + Math.floor(rand() * 8) : 4 + Math.floor(rand() * 6);
        } else {
          floors = core ? 5 + Math.floor(rand() * 8) : nearStation ? 4 + Math.floor(rand() * 7) : dc < 2800 ? 4 + Math.floor(rand() * 5) : 3 + Math.floor(rand() * 4);
        }
        // 少量高层塔楼：仅核心区、车站商圈与滨江/政务中心
        const towerZone = core || nearStation || (bx > 280 && bx < 1300 && bz > 1100 && bz < 2700);
        if (towerZone && rd.c !== 'local' && along > 19 && deep > 13 && rand() < (core ? 0.12 : 0.07)) {
          kind = 'commercial';
          floors = 19 + Math.floor(rand() * 18);
        }
        if (floors > 9 && kind === 'residential' && rd.c === 'local') floors = Math.min(floors, 9);
        addInfill(bx, bz, angle, along, deep, kind, floors);
        if (infillCount >= MAX_INFILL) break;

        // 第二排住宅（更矮、更疏）
        if (rand() < 0.3) {
          const off2 = offset + deep + 13 + rand() * 12;
          const bx2 = px + nx * side * off2;
          const bz2 = pz + nz * side * off2;
          const along2 = 19 + rand() * 18;
          const deep2 = 12 + rand() * 7;
          if (canPlaceBuilding(bx2, bz2, along2, deep2, angle)) {
            const f2 = urbanFactor(bx2, bz2);
            if (rand() < f2 * 0.9) {
              const rf = coreDist(bx2, bz2) < 2200 || (stationCluster.near(bx2, bz2, 40) && Math.hypot(bx2 - stationCluster.near(bx2, bz2, 40).x, bz2 - stationCluster.near(bx2, bz2, 40).z) < 350);
              addInfill(bx2, bz2, angle, along2, deep2, rand() < 0.15 ? 'commercial' : 'residential', rf ? 4 + Math.floor(rand() * 7) : 3 + Math.floor(rand() * 4));
            }
          }
        }
      }
      nextSample += spacing * (0.72 + rand() * 0.62);
    }
    traveled += segLen;
  }
}

// 轨道站点周边建筑聚落：保证 1、2 号线每一站都有可见的建成区（外围站点加密）
{
  const stationList = [];
  for (const mo of monorails) for (const st of mo.stations) stationList.push({ ...st, line: mo.id });
  stationList.sort((a, b) => coreDist(b.x, b.z) - coreDist(a.x, a.z));
  for (const st of stationList) {
    if (infillCount >= MAX_INFILL) break;
    const isCore = coreDist(st.x, st.z) < 1600;
    const target = st.underground ? 22 : isCore ? 26 : 92;
    const gridAngle = (hashString(`${st.line}:${st.n}`) % 1000) / 1000 * 0.6 - 0.3;
    const ca = Math.cos(gridAngle);
    const sa = Math.sin(gridAngle);
    const spacing = st.underground ? 40 : 35;
    const cells = [];
    for (let gx = -9; gx <= 9; gx += 1) {
      for (let gz = -9; gz <= 9; gz += 1) {
        const u = gx * spacing;
        const v = gz * spacing;
        const rad = Math.hypot(u, v);
        if (rad < 44 || rad > 345) continue;
        cells.push({ u, v, rad });
      }
    }
    const r = mulberry32(hashString(`cluster:${st.line}:${st.n}`));
    for (let i = cells.length - 1; i > 0; i -= 1) {
      const j = Math.floor(r() * (i + 1));
      [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    let placed = 0;
    for (const cell of cells) {
      if (placed >= target) break;
      const x = st.x + cell.u * ca - cell.v * sa + (r() - 0.5) * 7;
      const z = st.z + cell.u * sa + cell.v * ca + (r() - 0.5) * 7;
      if (r() < 0.18) continue;
      const along = 19 + r() * 10;
      const deep = 11.5 + r() * 4.5;
      if (!canPlaceBuilding(x, z, along, deep, gridAngle)) continue;
      let kind = 'residential';
      let floors;
      if (cell.rad < 140) {
        if (r() < 0.55) {
          kind = 'commercial';
          floors = 8 + Math.floor(r() * 9);
        } else {
          floors = 7 + Math.floor(r() * 7);
        }
      } else {
        kind = r() < 0.16 ? 'commercial' : 'residential';
        floors = 5 + Math.floor(r() * 7);
      }
      if (cell.rad < 190 && r() < 0.14) {
        kind = 'commercial';
        floors = 16 + Math.floor(r() * 11);
      }
      addInfill(x, z, gridAngle, along, deep, kind, floors);
      placed += 1;
    }
  }
}

console.log(`建筑合计 ${buildings.length} 栋（OSM ${osmLands.length} + 补全 ${infillCount}）`);

/* ------------------------------------------------------------------ */
/* 打包与写出                                                          */
/* ------------------------------------------------------------------ */

const buildingsFinal = buildings.filter((b) => !water.some((w) => pointInRings(b.x, b.z, w.p, w.h || [])));
const osmFinal = buildingsFinal.filter((b) => b.src === 'osm').length;
const packedBuildings = buildingsFinal.map((b) => {
  const out = { k: b.k, h: b.h, p: b.p };
  if (b.n) out.n = b.n;
  if (b.t) out.t = 1;
  if (b.src && b.src !== 'infill') out.s = 1;
  return out;
});
const roundRing = (ring) => ring.map((p) => [r1(p[0]), r1(p[1])]);
const yangtzeNav = yangtzePolys.length
  ? (() => {
      const polys = water.filter((w) => w.n === '长江');
      const spansAt = (z) => {
        let spans = [];
        for (const w of polys) {
          let sp = rowCrossings(w.p, z);
          for (const h of w.h || []) sp = subtractSpans(sp, rowCrossings(h, z));
          spans.push(...sp);
        }
        spans.sort((a, b) => a[0] - b[0]);
        return spans;
      };
      const rows = [];
      let prevX = null;
      let prevSpan = null;
      for (let z = BOUNDS.minZ + 60; z <= BOUNDS.maxZ - 60; z += 50) {
        const spans = spansAt(z).filter(([a, b]) => b - a >= 180 && b > BOUNDS.minX + 80 && a < BOUNDS.maxX - 80);
        if (!spans.length) {
          prevX = null;
          prevSpan = null;
          continue;
        }
        let pick = null;
        let bestScore = Infinity;
        for (const sp of spans) {
          const mid = (sp[0] + sp[1]) / 2;
          const width = sp[1] - sp[0];
          const score = prevX === null
            ? -width + Math.abs(mid + 1500) * 0.4
            : Math.abs(mid - prevX) + (prevSpan ? (Math.abs(sp[0] - prevSpan[0]) + Math.abs(sp[1] - prevSpan[1])) * 0.5 : 0) - width * 0.25;
          if (score < bestScore) {
            bestScore = score;
            pick = sp;
          }
        }
        const cx = clamp((pick[0] + pick[1]) / 2, pick[0] + 20, pick[1] - 20);
        const h = Math.min(cx - pick[0], pick[1] - cx);
        rows.push({ z, x0: pick[0], x1: pick[1], cx, raw: cx, half: h });
        prevX = cx;
        prevSpan = pick;
      }
      for (let i = 0; i < rows.length; i += 1) {
        let sum = rows[i].raw;
        let cnt = 1;
        for (const j of [i - 1, i + 1]) {
          const o = rows[j];
          if (o && o.x1 > rows[i].x0 + 40 && o.x0 < rows[i].x1 - 40) {
            sum += o.raw;
            cnt += 1;
          }
        }
        rows[i].cx = clamp(sum / cnt, rows[i].x0 + 30, rows[i].x1 - 30);
      }
      const out = { n: '长江', center: [], half: [] };
      const inYangtze = (x, z) => polys.some((w) => pointInRings(x, z, w.p, w.h || []));
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const prev = rows[Math.max(0, i - 1)];
        const next = rows[Math.min(rows.length - 1, i + 1)];
        let tx = next.cx - prev.cx;
        let tz = next.z - prev.z;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl;
        tz /= tl;
        const lx = -tz;
        const lz = tx;
        let h = Math.min(row.cx - row.x0, row.x1 - row.cx);
        // 逐级收缩航道半宽，保证 ±0.62 倍半宽处的采样点均落在真实水面内
        while (h >= 40 && !(inYangtze(row.cx + lx * 0.62 * h, row.z + lz * 0.62 * h) && inYangtze(row.cx - lx * 0.62 * h, row.z - lz * 0.62 * h))) h *= 0.84;
        if (h < 40) continue;
        out.center.push([r1(row.cx), r1(row.z)]);
        out.half.push(r1(h));
      }
      return out;
    })()
  : null;
const rivers = [yangtzeNav, qingyiNav].filter(Boolean);

const stats = {
  buildings: packedBuildings.length,
  osmBuildings: osmFinal,
  infillBuildings: buildingsFinal.length - osmFinal,
  roadPieces: roads.length,
  waterBodies: water.length,
  greens: greens.length,
  railPieces: rails.length,
  monorailLines: monorails.length,
  monorailStations: monorails.reduce((s, m) => s + m.stations.length, 0),
  trafficCorridors: trafficRoutes.length,
  railCorridors: railRoutes.length,
};

const data = {
  meta: {
    center: CENTER,
    bbox: BBOX,
    bounds: BOUNDS,
    generatedAt: new Date().toISOString(),
    attribution: '© OpenStreetMap contributors (ODbL 1.0)',
    stats,
    lines: monorails.map((m) => ({ id: m.id, name: m.name, length: m.length, stations: m.stations.length })),
  },
  water: water.map((w) => ({ ...w, p: roundRing(w.p), ...(w.h ? { h: w.h.map(roundRing) } : {}) })),
  greens: greens.map((g) => ({ ...g, p: roundRing(g.p) })),
  zones: zones.map((z) => ({ ...z, p: roundRing(z.p) })),
  roads,
  rails,
  rivers,
  trafficRoutes,
  railRoutes,
  monorails,
  buildings: packedBuildings,
};

await mkdir(path.dirname(OUT_FILE), { recursive: true });
await writeFile(OUT_FILE, JSON.stringify(data));
const size = (await readFile(OUT_FILE)).length;
console.log('stats:', JSON.stringify(stats));
console.log('lines:', JSON.stringify(data.meta.lines));
for (const m of monorails) console.log(m.name, 'stations:', m.stations.map((s) => `${s.n}${s.underground ? '(地下)' : ''}`).join(' / '));
console.log(`wrote ${OUT_FILE} (${(size / 1024 / 1024).toFixed(2)} MB)`);
