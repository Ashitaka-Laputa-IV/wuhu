import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  mulberry32,
  hashString,
  smoothstep,
  clamp,
  lerp,
  pointInPolygon,
  ribbonGeometry,
  glowTexture,
  buildPath,
  makeSignTexture,
} from './utils.js';

/* ------------------------------------------------------------------ */
/* 赭山地形函数（城市绿地与地标共用）                                   */
/* ------------------------------------------------------------------ */

export const ZHESHAN = { x: 1510, z: 990, rx: 330, rz: 300, h: 58 };
export const SHENSHAN = { x: 4350, z: -120, rx: 260, rz: 310, h: 76 };

export function zheshanHeight(x, z) {
  const dx = (x - ZHESHAN.x) / ZHESHAN.rx;
  const dz = (z - ZHESHAN.z) / ZHESHAN.rz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= 1) return 0;
  const base = Math.pow(1 - d2, 1.55) * ZHESHAN.h;
  const ripple = 1 + 0.055 * Math.sin(x * 0.043 + 0.7) * Math.cos(z * 0.05 - 0.3) + 0.03 * Math.sin((x + z) * 0.08);
  return base * ripple;
}

export function shenshanHeight(x, z) {
  const dx = (x - SHENSHAN.x) / SHENSHAN.rx;
  const dz = (z - SHENSHAN.z) / SHENSHAN.rz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= 1) return 0;
  // 神山为双峰丘陵：主峰偏北，南侧有一处缓丘
  const main = Math.pow(1 - d2, 1.5) * SHENSHAN.h;
  const dx2 = (x - (SHENSHAN.x + 70)) / (SHENSHAN.rx * 0.55);
  const dz2 = (z - (SHENSHAN.z + 150)) / (SHENSHAN.rz * 0.42);
  const d22 = dx2 * dx2 + dz2 * dz2;
  const sub = d22 < 1 ? Math.pow(1 - d22, 1.5) * 22 : 0;
  const ripple = 1 + 0.06 * Math.sin(x * 0.04 + 1.1) * Math.cos(z * 0.047 - 0.4) + 0.035 * Math.sin((x - z) * 0.075);
  return Math.max(main, sub) * ripple;
}

export function terrainHeight(x, z) {
  return zheshanHeight(x, z) + shenshanHeight(x, z);
}

/* ------------------------------------------------------------------ */
/* 颜色与小工具                                                        */
/* ------------------------------------------------------------------ */

const COLORS = {
  landBase: '#8c9493',
  slab: '#0b131c',
  slabTop: '#243240',
  gold: '#c9a45c',
  zone: {
    residential: '#979d98',
    commercial: '#a6a195',
    industrial: '#869198',
    railway: '#848680',
    education: '#a59984',
    civic: '#9a978a',
    construction: '#98968d',
    military: '#899487',
  },
  green: {
    park: '#4f8a56',
    garden: '#5d9563',
    pitch: '#6f9c5f',
    forest: '#3b704a',
    grass: '#6d9e5e',
    meadow: '#7ca568',
    scrub: '#5f8758',
    theme_park: '#6f9674',
  },
  road: {
    arterial: ['#2c323a', 0.33],
    link: ['#353c44', 0.32],
    primary: ['#373e46', 0.315],
    secondary: ['#4a5158', 0.3],
    tertiary: ['#5e6367', 0.285],
    local: ['#7a7d7c', 0.265],
    service: ['#999a94', 0.255],
    pedestrian: ['#c9ad7c', 0.27],
    path: ['#8f8c77', 0.245],
  },
  building: {
    residential: ['#e8e2d6', '#d9d2c4', '#f0ebe2', '#d0c8ba', '#e0d8ca', '#ebe4d8', '#c9c1b3', '#f4efe6', '#dbcfbd', '#d3d5d3', '#e4d2c0'],
    commercial: ['#86a6bd', '#7397b0', '#9ab3c6', '#afc1cd', '#6789a4', '#c0c6c7', '#8da2b0', '#7b9ca2', '#b4c3d1', '#94aec4', '#a3b5c5'],
    civic: ['#d2c2aa', '#c6b49b', '#dccbb0', '#bfae94', '#d5c7b2', '#c9b89d'],
    industrial: ['#a8afb2', '#99a2a6', '#b8bbba', '#90999e', '#adb4b8'],
    village: ['#d4c9b6', '#ddd3c1', '#c9beac'],
    historic: ['#cbb194', '#d3ba9b', '#c0a588'],
  },
  roof: ['#56616b', '#626a72', '#4c5761', '#6e7479', '#59636c', '#656a6f', '#505a64'],
  roofByKind: {
    residential: ['#4f5a64', '#5d6670', '#47515b', '#6c7176', '#675f57', '#74695d', '#4c5b68', '#8a5c50', '#45607a', '#7a705f', '#5a6e6a'],
    commercial: ['#6f8597', '#627a8d', '#7d909f', '#576f83', '#8a99a5', '#72828f'],
    civic: ['#6a757e', '#7a7870', '#5f6b75', '#807c72'],
    industrial: ['#6b757c', '#788185', '#5f6971'],
    village: ['#5d5e5d', '#6b6660', '#565c61'],
    historic: ['#5f5b58', '#6c635b', '#565250'],
  },
};

const SKIP_ROAD_NAMES = /长江大桥|长江三桥|临江桥|引桥/;

function hexColor(hex) {
  return new THREE.Color(hex);
}

function signedArea2D(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    s += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  }
  return s / 2;
}

function flatPolygonGeometry(ring, holes, y) {
  const outer = ring.map((p) => new THREE.Vector2(p[0], -p[1]));
  if (signedArea2D(outer) < 0) outer.reverse();
  const shape = new THREE.Shape(outer);
  if (holes) {
    for (const h of holes) {
      const pts = h.map((p) => new THREE.Vector2(p[0], -p[1]));
      if (signedArea2D(pts) > 0) pts.reverse();
      shape.holes.push(new THREE.Path(pts));
    }
  }
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  geo.deleteAttribute('uv');
  return geo;
}

function addVertexColor(geo, color) {
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function lineLength(pts) {
  let len = 0;
  for (let i = 1; i < pts.length; i += 1) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return len;
}

/* ------------------------------------------------------------------ */
/* 柔光点材质：远看是城市灯海，近看有像素上限                           */
/* ------------------------------------------------------------------ */

const SOFT_POINT_VERT = /* glsl */ `
attribute float aSize;
attribute vec3 color;
uniform float uScale;
uniform float uMinPx;
uniform float uMaxPx;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = aSize * uScale / max(1.0, -mv.z);
  gl_PointSize = clamp(px, uMinPx, uMaxPx);
  vColor = color;
}
`;

const SOFT_POINT_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uOpacity;
varying vec3 vColor;
void main() {
  float a = texture2D(uMap, gl_PointCoord).a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vColor, a * uOpacity);
}
`;

function softPoints({ positions, colors, sizes, maxPx = 18, minPx = 1.6, uOpacity = 1 }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: glowTexture() },
      uScale: { value: 520 },
      uMinPx: { value: minPx },
      uMaxPx: { value: maxPx },
      uOpacity: { value: uOpacity },
    },
    vertexShader: SOFT_POINT_VERT,
    fragmentShader: SOFT_POINT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}

/* ------------------------------------------------------------------ */
/* 建筑合并几何体 + 夜景窗格着色器                                      */
/* ------------------------------------------------------------------ */

const BUILDING_VERT_HEAD = /* glsl */ `
attribute vec2 aWall;
attribute vec2 aFacadeUv;
attribute float aSeed;
attribute float aRoof;
varying vec2 vWall;
varying vec2 vFacadeUv;
varying float vSeed;
varying float vRoof;
varying float vDepth;
`;

const BUILDING_FRAG_HEAD = /* glsl */ `
uniform float uNight;
uniform float uTime;
varying vec2 vWall;
varying vec2 vFacadeUv;
varying float vSeed;
varying float vRoof;
varying float vDepth;
float bHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

function buildBuildingGeometry(buildings) {
  const positions = [];
  const normals = [];
  const colors = [];
  const wallAttrs = [];
  const facadeUvs = [];
  const seeds = [];
  const roofs = [];
  const indices = [];
  let vertexCount = 0;

  const pushVertex = (x, y, z, nx, ny, nz, r, g, b, wallU, wallV, fu, fv, seed, roof) => {
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    colors.push(r, g, b);
    wallAttrs.push(wallU, wallV);
    facadeUvs.push(fu, fv);
    seeds.push(seed);
    roofs.push(roof);
    return vertexCount++;
  };

  const pushQuad = (a0, b0, b1, a1, normal, color, wall, seed, roof) => {
    const i0 = pushVertex(a0[0], a0[1], a0[2], normal[0], normal[1], normal[2], color.r, color.g, color.b, wall[0], wall[1], 0, 0, seed, roof);
    const i1 = pushVertex(a1[0], a1[1], a1[2], normal[0], normal[1], normal[2], color.r, color.g, color.b, wall[0], wall[1], 0, 1, seed, roof);
    const i2 = pushVertex(b1[0], b1[1], b1[2], normal[0], normal[1], normal[2], color.r, color.g, color.b, wall[0], wall[1], 1, 1, seed, roof);
    const i3 = pushVertex(b0[0], b0[1], b0[2], normal[0], normal[1], normal[2], color.r, color.g, color.b, wall[0], wall[1], 1, 0, seed, roof);
    indices.push(i0, i1, i2, i0, i2, i3);
  };

  for (let bi = 0; bi < buildings.length; bi += 1) {
    const b = buildings[bi];
    const ring = b.p;
    const h = b.h;
    const rnd = mulberry32(hashString(`${bi}:${Math.round(b.p[0][0] * 10)}:${Math.round(b.p[0][1] * 10)}:${h}`));
    const palette = COLORS.building[b.k] || COLORS.building.residential;
    const baseColor = hexColor(palette[Math.floor(rnd() * palette.length)]);
    // 轻微明度变化
    baseColor.multiplyScalar(0.94 + rnd() * 0.12);
    const roofPalette = COLORS.roofByKind[b.k] || COLORS.roof;
    const roofColor = hexColor(roofPalette[Math.floor(rnd() * roofPalette.length)]).multiplyScalar(0.94 + rnd() * 0.12);
    const seed = rnd();

    let cx = 0;
    let cz = 0;
    for (const p of ring) {
      cx += p[0];
      cz += p[1];
    }
    cx /= ring.length;
    cz /= ring.length;

    // 墙面
    for (let i = 0; i < ring.length; i += 1) {
      let a = ring[i];
      const b2 = ring[(i + 1) % ring.length];
      let dx = b2[0] - a[0];
      let dz = b2[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.35) continue;
      let nx = dz / len;
      let nz = -dx / len;
      let bb = b2;
      const mx = (a[0] + bb[0]) / 2;
      const mz = (a[1] + bb[1]) / 2;
      if ((mx - cx) * nx + (mz - cz) * nz < 0) {
        const tmp = a;
        a = bb;
        bb = tmp;
        dx = -dx;
        dz = -dz;
        nx = -nx;
        nz = -nz;
      }
      const wallH = h;
      const shade = b.k === 'village' || b.k === 'residential' ? 0.94 : 1;
      const c = baseColor.clone().multiplyScalar(shade);
      pushQuad(
        [a[0], 0, a[1]],
        [bb[0], 0, bb[1]],
        [bb[0], wallH, bb[1]],
        [a[0], wallH, a[1]],
        [nx, 0, nz],
        c,
        [len, wallH],
        seed,
        0,
      );
    }

    // 屋面
    const contour = ring.map((p) => new THREE.Vector2(p[0], p[1]));
    let tris = [];
    try {
      tris = THREE.ShapeUtils.triangulateShape(contour, []);
    } catch {
      tris = [];
    }
    const roofBase = vertexCount;
    for (const p of ring) {
      pushVertex(p[0], h, p[1], 0, 1, 0, roofColor.r, roofColor.g, roofColor.b, 0, 0, 0, 0, seed, 1);
    }
    for (const [i0, i1, i2] of tris) {
      const A = ring[i0];
      const B = ring[i1];
      const C = ring[i2];
      const ny = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]);
      // 保证屋顶法线朝上
      if (ny > 0) indices.push(roofBase + i0, roofBase + i1, roofBase + i2);
      else indices.push(roofBase + i0, roofBase + i2, roofBase + i1);
    }

    // 高层建筑的屋顶机房与天线，丰富天际线
    if ((b.t || h > 48) && ring.length >= 4) {
      const size = clamp(Math.sqrt(Math.abs(signedArea2D(contour))) * 0.3, 6, 20);
      const roofH = 2.8 + rnd() * 4.5;
      const y0 = h + 0.12;
      const s = size / 2;
      const rc = [cx - s, cz - s];
      const corners = [
        [cx - s, cz - s],
        [cx + s, cz - s],
        [cx + s, cz + s],
        [cx - s, cz + s],
      ];
      const mechColor = roofColor.clone().multiplyScalar(0.82);
      const mechH = roofH;
      for (let i = 0; i < 4; i += 1) {
        const a = corners[i];
        const c2 = corners[(i + 1) % 4];
        let dx = c2[0] - a[0];
        let dz = c2[1] - a[1];
        const len = Math.hypot(dx, dz);
        const nx = dz / len;
        const nz = -dx / len;
        pushQuad(
          [a[0], y0, a[1]],
          [c2[0], y0, c2[1]],
          [c2[0], y0 + mechH, c2[1]],
          [a[0], y0 + mechH, a[1]],
          [nx, 0, nz],
          mechColor,
          [0, 0],
          seed,
          0.5,
        );
      }
      const topBase = vertexCount;
      for (const c2 of corners) pushVertex(c2[0], y0 + mechH, c2[1], 0, 1, 0, mechColor.r, mechColor.g, mechColor.b, 0, 0, 0, 0, seed, 1);
      indices.push(topBase, topBase + 2, topBase + 1, topBase, topBase + 3, topBase + 2);

      if (h > 88) {
        const spireH = 8 + rnd() * 16;
        const sw = 0.8;
        const sx = cx;
        const sz = cz;
        const dark = hexColor('#545b64');
        const yS = y0 + mechH;
        const pts = [
          [sx - sw, sz - sw],
          [sx + sw, sz - sw],
          [sx + sw, sz + sw],
          [sx - sw, sz + sw],
        ];
        for (let i = 0; i < 4; i += 1) {
          const a = pts[i];
          const c2 = pts[(i + 1) % 4];
          const dx = c2[0] - a[0];
          const dz = c2[1] - a[1];
          const len = Math.hypot(dx, dz);
          pushQuad(
            [a[0], yS, a[1]],
            [c2[0], yS, c2[1]],
            [c2[0], yS + spireH, c2[1]],
            [a[0], yS + spireH, a[1]],
            [dz / len, 0, -dx / len],
            dark,
            [0, 0],
            seed,
            0.5,
          );
        }
      }
      void rc;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aWall', new THREE.Float32BufferAttribute(wallAttrs, 2));
  geo.setAttribute('aFacadeUv', new THREE.Float32BufferAttribute(facadeUvs, 2));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setAttribute('aRoof', new THREE.Float32BufferAttribute(roofs, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function createBuildingMaterial(uniforms) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.87,
    metalness: 0.02,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BUILDING_VERT_HEAD}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWall = aWall;
        vFacadeUv = aFacadeUv;
        vSeed = aSeed;
        vRoof = aRoof;
        `,
      )
      .replace('#include <project_vertex>', `#include <project_vertex>\n        vDepth = -mvPosition.z;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${BUILDING_FRAG_HEAD}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float winMask = 0.0;
        float winLit = 0.0;
        vec3 winColor = vec3(1.0, 0.78, 0.5);
        if (vRoof < 0.5 && vWall.x > 0.5) {
          vec2 grid = max(vec2(1.0), floor(vWall / vec2(4.2, 3.5)));
          vec2 g = vFacadeUv * grid;
          vec2 id = floor(g);
          vec2 f = fract(g);
          float wx = smoothstep(0.28, 0.35, f.x) * (1.0 - smoothstep(0.65, 0.72, f.x));
          float wy = smoothstep(0.36, 0.43, f.y) * (1.0 - smoothstep(0.65, 0.72, f.y));
          winMask = wx * wy;
          // 远景降低窗格对比，避免细碎窗点在远距离产生闪烁与摩尔纹
          float farLod = 1.0 - smoothstep(5500.0, 15000.0, vDepth);
          winMask *= mix(0.025, 1.0, farLod);
          // 白天：窗玻璃
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.24 + vec3(0.07, 0.095, 0.13), winMask * 0.78);
          float h1 = bHash(id + floor(vSeed * 317.0));
          float h2 = bHash(id.yx * 1.37 + vSeed * 91.0);
          float buildingLit = step(0.22, fract(vSeed * 7.31));
          winLit = step(0.52, h1) * buildingLit;
          vec3 warmA = vec3(1.0, 0.48, 0.15);
          vec3 warmB = vec3(1.0, 0.68, 0.32);
          winColor = mix(warmA, warmB, h2);
          if (h2 > 0.93) winColor = vec3(0.62, 0.78, 1.0);
          winColor *= 0.58 + 0.48 * h2;
        }
        `,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += winColor * winLit * winMask * uNight * 1.5;
        `,
      );
  };
  mat.customProgramCacheKey = () => 'wuhu-buildings-v1';
  return mat;
}

/* ------------------------------------------------------------------ */
/* 主构建函数                                                          */
/* ------------------------------------------------------------------ */

export function buildCity(scene, data) {
  const B = data.meta.bounds;
  const width = B.maxX - B.minX;
  const depth = B.maxZ - B.minZ;
  const centerX = (B.minX + B.maxX) / 2;
  const centerZ = (B.minZ + B.maxZ) / 2;
  const world = new THREE.Group();
  world.name = 'city';
  scene.add(world);

  const waterPolys = data.water.map((w) => ({ ring: w.p, holes: w.h || [], minX: Math.min(...w.p.map((p) => p[0])), maxX: Math.max(...w.p.map((p) => p[0])), minZ: Math.min(...w.p.map((p) => p[1])), maxZ: Math.max(...w.p.map((p) => p[1])) }));
  const inWater = (x, z) => {
    for (const w of waterPolys) {
      if (x < w.minX || x > w.maxX || z < w.minZ || z > w.maxZ) continue;
      if (pointInPolygon(x, z, w.ring) && !w.holes.some((h) => pointInPolygon(x, z, h))) return true;
    }
    return false;
  };

  /* ---------------- 沙盘底座 ---------------- */
  const slabMat = new THREE.MeshStandardMaterial({ color: COLORS.slab, roughness: 0.72, metalness: 0.25 });
  const slabTopMat = new THREE.MeshStandardMaterial({ color: COLORS.slabTop, roughness: 0.8, metalness: 0.2 });
  const upperSlab = new THREE.Mesh(new THREE.BoxGeometry(width + 150, 96, depth + 150), [slabMat, slabMat, slabTopMat, slabMat, slabMat, slabMat]);
  upperSlab.position.set(centerX, -48.1, centerZ);
  upperSlab.receiveShadow = true;
  world.add(upperSlab);
  const lowerSlab = new THREE.Mesh(new THREE.BoxGeometry(width + 720, 28, depth + 720), slabMat);
  lowerSlab.position.set(centerX, -130, centerZ);
  world.add(lowerSlab);
  const lowerPlate = new THREE.Mesh(new THREE.BoxGeometry(width + 1100, 8, depth + 1100), slabTopMat);
  lowerPlate.position.set(centerX, -148, centerZ);
  world.add(lowerPlate);

  // 金色边框嵌线
  const goldMat = new THREE.MeshStandardMaterial({ color: COLORS.gold, roughness: 0.35, metalness: 0.85, emissive: '#c8973f', emissiveIntensity: 0.12 });
  const frameY = 0.7;
  const frameH = 1.4;
  const frameW = 4.5;
  const frameParts = [
    [width + 100, frameH, frameW, centerX, frameY, B.minZ - 36],
    [width + 100, frameH, frameW, centerX, frameY, B.maxZ + 36],
    [frameW, frameH, depth + 100, B.minX - 36, frameY, centerZ],
    [frameW, frameH, depth + 100, B.maxX + 36, frameY, centerZ],
  ];
  for (const [w2, h2, d2, x, y, z] of frameParts) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w2, h2, d2), goldMat);
    bar.position.set(x, y, z);
    world.add(bar);
  }

  /* ---------------- 地面 ---------------- */
  const groundMat = new THREE.MeshStandardMaterial({ color: COLORS.landBase, roughness: 0.96, metalness: 0.0 });
  const groundGeo = new THREE.PlaneGeometry(width, depth);
  groundGeo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(centerX, 0, centerZ);
  ground.receiveShadow = true;
  world.add(ground);

  // 地块底色
  {
    const geos = [];
    for (const z of data.zones) {
      const g = flatPolygonGeometry(z.p, null, 0.045 + Math.random() * 0.002);
      addVertexColor(g, hexColor(COLORS.zone[z.k] || COLORS.landBase).multiplyScalar(0.96 + Math.random() * 0.07));
      geos.push(g);
    }
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      const zoneMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0 }));
      zoneMesh.receiveShadow = true;
      world.add(zoneMesh);
    }
  }

  // 江北田野肌理（OSM 在该区域仅有稀疏村落数据，用低饱和色块补全大地景观）
  {
    const rnd = mulberry32(3021);
    const fieldCols = ['#84937c', '#919a7e', '#9d9a81', '#7c8e7a', '#a7a089', '#899479', '#ada48c', '#6f8a78'];
    const geos = [];
    const centers = [];
    let made = 0;
    let tries = 0;
    while (made < 250 && tries < 2600) {
      tries += 1;
      const w = 220 + rnd() * 360;
      const d = 140 + rnd() * 230;
      const cx = B.minX + 150 + rnd() * (-2000 - (B.minX + 150) - 180);
      if (cx + w * 0.65 > -1880) continue;
      const cz = B.minZ + 200 + rnd() * (depth - 400);
      const ang = (rnd() - 0.5) * 0.32;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([u, v]) => [cx + u * ca - v * sa, cz + u * sa + v * ca]);
      if (corners.some(([x, z]) => inWater(x, z)) || inWater(cx, cz)) continue;
      if (centers.some(([ox, oz, ow, od]) => Math.abs(ox - cx) < (ow + w) * 0.43 && Math.abs(oz - cz) < (od + d) * 0.43)) continue;
      centers.push([cx, cz, w, d]);
      const base = hexColor(fieldCols[Math.floor(rnd() * fieldCols.length)]).multiplyScalar(0.93 + rnd() * 0.12);
      const y = 0.085 + rnd() * 0.006;
      const pos = [];
      for (const [x, z] of corners) pos.push(x, y, z);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute([base.r, base.g, base.b, base.r, base.g, base.b, base.r, base.g, base.b, base.r, base.g, base.b], 3));
      geo.setIndex([0, 2, 1, 0, 3, 2]);
      geos.push(geo);
      made += 1;
    }
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      const fieldMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98, metalness: 0 }));
      fieldMesh.receiveShadow = true;
      world.add(fieldMesh);
    }
  }

  // 绿地
  {
    const geos = [];
    const rnd = mulberry32(8181);
    const greenLift = { theme_park: 0.07, pitch: 0.09, park: 0.116, grass: 0.122, meadow: 0.128, cemetery: 0.131, village_green: 0.125, garden: 0.129, forest: 0.134, scrub: 0.137 };
    for (let gi = 0; gi < data.greens.length; gi += 1) {
      const g = data.greens[gi];
      // 同类/不同类绿地可能重叠，按类型与序号错开高度避免共面 z-fighting（仍低于水面 0.165）
      const y = (greenLift[g.k] ?? 0.12) + (gi % 19) * 0.00042;
      const geo = flatPolygonGeometry(g.p, null, y);
      const base = hexColor(COLORS.green[g.k] || COLORS.green.park);
      base.multiplyScalar(0.93 + rnd() * 0.12);
      addVertexColor(geo, base);
      geos.push(geo);
    }
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      const greenMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }));
      greenMesh.receiveShadow = true;
      world.add(greenMesh);
    }
  }

  /* ---------------- 水体 ---------------- */
  const waterUniforms = {
    uTime: { value: 0 },
    uDeep: { value: new THREE.Color('#16485f') },
    uShallow: { value: new THREE.Color('#3c8da0') },
    uSkyCol: { value: new THREE.Color('#bcd9ee') },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
    uSunColor: { value: new THREE.Color('#fff2db') },
    uCamPos: { value: new THREE.Vector3() },
    uNight: { value: 0 },
    uGlint: { value: 1 },
  };
  const waterMat = new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsLib.fog, ...waterUniforms },
    fog: true,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      #include <fog_pars_vertex>
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vec4 mvPosition = viewMatrix * worldPos;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uSkyCol;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uCamPos;
      uniform float uNight;
      uniform float uGlint;
      varying vec3 vWorldPos;
      #include <fog_pars_fragment>
      float wHash(vec2 p) {
        p = fract(p * vec2(123.34, 345.45));
        p += dot(p, p + 34.345);
        return fract(p.x * p.y);
      }
      float wNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        vec2 p = vWorldPos.xz;
        float t = uTime;
        // 两层缓慢流动的噪声模拟水纹，再叠加细波高光
        float n1 = wNoise(p * 0.0155 + vec2(t * 0.055, -t * 0.034));
        float n2 = wNoise(p * 0.047 + vec2(-t * 0.09, t * 0.06));
        float n3 = wNoise(p * 0.13 + vec2(t * 0.15, t * 0.11));
        float ripple = sin(p.x * 0.034 + p.y * 0.021 + n1 * 7.0 + t * 0.7);
        float ripple2 = sin(p.x * 0.061 - p.y * 0.048 + n2 * 5.0 - t * 0.95);
        float waveMix = n1 * 0.5 + n2 * 0.3 + n3 * 0.2;
        vec3 N = normalize(vec3(
          (n2 - 0.5) * 0.42 + ripple * 0.05 + ripple2 * 0.035,
          1.0,
          (n1 - 0.5) * 0.36 - ripple2 * 0.045 + ripple * 0.03
        ));
        vec3 V = normalize(uCamPos - vWorldPos);
        float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
        float tone = smoothstep(0.3, 0.8, waveMix);
        vec3 col = mix(uDeep, uShallow, tone * 0.52 + 0.06);
        col = mix(col, uSkyCol, clamp(fres * 0.34, 0.0, 0.36));
        vec3 H = normalize(V + normalize(uSunDir));
        float ndh = max(dot(N, H), 0.0);
        float spec = pow(ndh, 150.0) * 2.4 + pow(ndh, 20.0) * 0.08;
        col += uSunColor * spec * uGlint;
        // 零散细碎波光
        float streak = smoothstep(0.9, 0.985, ripple2 * 0.5 + 0.5) * smoothstep(0.35, 0.85, n3);
        col += vec3(0.52, 0.74, 0.82) * streak * 0.055 * (1.0 - uNight * 0.65);
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
  });
  {
    const geos = [];
    for (const w of data.water) {
      geos.push(flatPolygonGeometry(w.p, w.h, 0.165));
    }
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      const waterMesh = new THREE.Mesh(merged, waterMat);
      waterMesh.renderOrder = 1;
      world.add(waterMesh);
    }
  }

  /* ---------------- 远景城市灯光 ---------------- */
  // 远距时建筑窗户与路灯会被淡出，用一张静态灯光贴图替代，避免细几何闪烁。
  let farLights = null;
  {
    const cw = 1024;
    const ch = 1536;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    const tx = (x) => ((x - B.minX) / width) * cw;
    const tz = (z) => ((z - B.minZ) / depth) * ch;
    const rnd = mulberry32(70707);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const urbanAt = (x, z) => Math.exp(-Math.hypot(x - 1150, z - 1800) / 5200);
    for (const rd of data.roads) {
      if (!rd.p || rd.p.length < 2) continue;
      const mid = rd.p[Math.floor(rd.p.length / 2)];
      const u = urbanAt(mid[0], mid[1]);
      const a = 0.035 + u * 0.10;
      if (a < 0.045) continue;
      ctx.strokeStyle = `rgba(255,178,96,${a.toFixed(3)})`;
      ctx.lineWidth = 0.6 + u * 0.5;
      ctx.beginPath();
      for (let i = 0; i < rd.p.length; i += 1) {
        const px = tx(rd.p[i][0]);
        const pz = tz(rd.p[i][1]);
        if (i === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      }
      ctx.stroke();
    }
    for (const b of data.buildings) {
      const cx = b.p.reduce((s, p) => s + p[0], 0) / b.p.length;
      const cz = b.p.reduce((s, p) => s + p[1], 0) / b.p.length;
      const u = urbanAt(cx, cz);
      const tall = clamp((b.h - 8) / 90, 0, 1);
      const a = (0.16 + tall * 0.62) * (0.35 + u * 0.65);
      const r = 0.7 + tall * 1.6;
      ctx.fillStyle = `rgba(255,${Math.round(190 + tall * 40)},${Math.round(110 + tall * 30)},${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(tx(cx), tz(cz), r + rnd() * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    const geo = new THREE.PlaneGeometry(width, depth);
    farLights = new THREE.Mesh(geo, mat);
    farLights.rotation.x = -Math.PI / 2;
    farLights.position.set(centerX, 0.92, centerZ);
    farLights.renderOrder = 2;
    farLights.visible = false;
    world.add(farLights);
  }

  /* ---------------- 道路 ---------------- */
  const roadPositions = [];
  const roadNormals = [];
  const roadColors = [];
  const roadIndices = [];
  let roadVerts = 0;
  const dashPositions = [];
  const dashNormals = [];
  const dashIndices = [];
  let dashVerts = 0;
  const lampPositions = [];
  const lampColors = [];
  const lampSizes = [];
  const roadRnd = mulberry32(555);

  const pushStrip = (pts, width, y, color, { dashes = false } = {}) => {
    const n = pts.length;
    if (n < 2) return;
    const hw = width / 2;
    const base = roadVerts;
    let dist = 0;
    for (let i = 0; i < n; i += 1) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(n - 1, i + 1)];
      const cur = pts[i];
      let tx = next[0] - prev[0];
      let tz = next[1] - prev[1];
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl;
      tz /= tl;
      let nx = -tz;
      let nz = tx;
      // miter
      let scale = 1;
      if (i > 0 && i < n - 1) {
        const ax = cur[0] - prev[0];
        const az = cur[1] - prev[1];
        const bx = next[0] - cur[0];
        const bz = next[1] - cur[1];
        const la = Math.hypot(ax, az) || 1;
        const lb = Math.hypot(bx, bz) || 1;
        const dot = Math.max(-0.85, Math.min(0.85, (ax * bx + az * bz) / (la * lb)));
        scale = Math.min(2.0, 1 / Math.max(0.5, Math.sqrt((1 + dot) / 2)));
      }
      if (i > 0) dist += Math.hypot(cur[0] - pts[i - 1][0], cur[1] - pts[i - 1][1]);
      roadPositions.push(cur[0] + nx * hw * scale, y, cur[1] + nz * hw * scale);
      roadPositions.push(cur[0] - nx * hw * scale, y, cur[1] - nz * hw * scale);
      roadNormals.push(0, 1, 0, 0, 1, 0);
      roadColors.push(color.r, color.g, color.b, color.r, color.g, color.b);
      roadVerts += 2;
      if (i < n - 1) {
        const a = base + i * 2;
        roadIndices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    if (dashes) pushDashes(pts, y + 0.035);
  };

  function pushDashes(pts, y) {
    const dashLen = 7.5;
    const gap = 8.5;
    let carry = 0;
    let cursor = 0; // position in dash cycle
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      let s = 0;
      while (s < len) {
        const cyclePos = (cursor + s) % (dashLen + gap);
        if (cyclePos < dashLen) {
          const remainDash = dashLen - cyclePos;
          const segLen = Math.min(len - s, remainDash);
          const p0x = a[0] + ux * s;
          const p0z = a[1] + uz * s;
          const p1x = a[0] + ux * (s + segLen);
          const p1z = a[1] + uz * (s + segLen);
          const hw = 0.42;
          const base = dashVerts;
          dashPositions.push(p0x + nx * hw, y, p0z + nz * hw, p0x - nx * hw, y, p0z - nz * hw, p1x + nx * hw, y, p1z + nz * hw, p1x - nx * hw, y, p1z - nz * hw);
          dashNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
          dashIndices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
          dashVerts += 4;
          s += segLen;
        } else {
          const remainGap = dashLen + gap - cyclePos;
          s += Math.min(len - s, remainGap);
        }
      }
      cursor = (cursor + len) % (dashLen + gap);
      carry = cursor;
      void carry;
    }
  }

  const lampOnMajor = new Set(['arterial', 'primary', 'secondary', 'tertiary']);
  for (const rd of data.roads) {
    if (rd.t) continue;
    if (rd.n && SKIP_ROAD_NAMES.test(rd.n)) continue;
    const spec = COLORS.road[rd.c] || COLORS.road.local;
    const color = hexColor(spec[0]).multiplyScalar(0.93 + roadRnd() * 0.12);
    let y = spec[1];
    if (rd.b) y = 1.35; // 一般小桥略微抬高
    const w = clamp(rd.w, 1.8, 30);
    const dashed = ['arterial', 'primary', 'secondary', 'tertiary'].includes(rd.c) && w >= 8;
    pushStrip(rd.p, w, y, color, { dashes: dashed });

    // 沿主干道布置路灯
    if (lampOnMajor.has(rd.c)) {
      const spacing = rd.c === 'arterial' || rd.c === 'primary' ? 46 : rd.c === 'secondary' ? 54 : 62;
      let next = roadRnd() * spacing;
      let acc = 0;
      const off = w / 2 + 2.4;
      for (let i = 0; i < rd.p.length - 1; i += 1) {
        const a = rd.p[i];
        const b = rd.p[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.5) continue;
        const ux = dx / len;
        const uz = dz / len;
        const nx = -uz;
        const nz = ux;
        while (next < acc + len) {
          const t = (next - acc) / len;
          const px = a[0] + dx * t;
          const pz = a[1] + dz * t;
          for (const s of [-1, 1]) {
            const lx = px + nx * off * s;
            const lz = pz + nz * off * s;
            if (lx < B.minX + 5 || lx > B.maxX - 5 || lz < B.minZ + 5 || lz > B.maxZ - 5) continue;
            lampPositions.push(lx, rd.b ? 8.5 : 9.2, lz);
            const warm = roadRnd();
            lampColors.push(1.0, 0.7 + warm * 0.12, 0.36 + warm * 0.14);
            lampSizes.push(9 + roadRnd() * 5);
          }
          next += spacing * (0.85 + roadRnd() * 0.3);
        }
        acc += len;
      }
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
  roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roadNormals, 3));
  roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(roadColors, 3));
  roadGeo.setIndex(roadIndices);
  const roadMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.0 });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  world.add(roadMesh);

  // 远视角使用的简化主干路网（隐藏细支路、车道线与移动车辆，避免摩尔纹与频闪）
  const farRoadGeos = [];
  for (const rd of data.roads) {
    if (!['arterial', 'primary', 'secondary'].includes(rd.c) || rd.b) continue;
    farRoadGeos.push(ribbonGeometry(rd.p, Math.max(rd.w, 8), 0.27));
  }
  let farRoadMesh = null;
  if (farRoadGeos.length) {
    const farMat = new THREE.MeshStandardMaterial({ color: '#3b424a', roughness: 0.95, metalness: 0 });
    farRoadMesh = new THREE.Mesh(mergeGeometries(farRoadGeos, false), farMat);
    for (const g of farRoadGeos) g.dispose();
    farRoadMesh.receiveShadow = true;
    farRoadMesh.visible = false;
    world.add(farRoadMesh);
  }

  let dashMat = null;
  let dashMesh = null;
  if (dashVerts > 0) {
    const dashGeo = new THREE.BufferGeometry();
    dashGeo.setAttribute('position', new THREE.Float32BufferAttribute(dashPositions, 3));
    dashGeo.setAttribute('normal', new THREE.Float32BufferAttribute(dashNormals, 3));
    dashGeo.setIndex(dashIndices);
    dashMat = new THREE.MeshBasicMaterial({ color: '#e6d8b8', transparent: true, opacity: 0.36, depthWrite: false });
    dashMesh = new THREE.Mesh(dashGeo, dashMat);
    dashMesh.renderOrder = 2;
    world.add(dashMesh);
  }

  // 路灯点光
  const lampPoints = softPoints({ positions: lampPositions, colors: lampColors, sizes: lampSizes, maxPx: 10, minPx: 1.2, uOpacity: 0 });
  world.add(lampPoints);

  /* ---------------- 铁路与轨道 ---------------- */
  let railMesh = null;
  {
    const geos = [];
    for (const rail of data.rails) {
      if (rail.k === 'monorail') continue;
      const y = rail.b ? 1.5 : 0.25;
      const g = ribbonGeometry(rail.p, 2.6, y);
      geos.push(g);
    }
    if (geos.length) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      railMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: '#31343a', roughness: 0.78, metalness: 0.15 }));
      railMesh.receiveShadow = true;
      world.add(railMesh);
    }
  }

  // 轨道交通高架与地面段（仅绘制地上部分；2 号线芜湖站段为地下隧道，绘制隧道口与地面站厅）
  const monorailGlow = new THREE.MeshStandardMaterial({ color: '#8fdcff', emissive: '#58c8ff', emissiveIntensity: 0.5, roughness: 0.4 });
  const MONO_LEVEL = 13.4;
  const MONO_UNDER = -4.5;
  const MONO_RAMP = 82;

  function makeMonoMetrics(mo) {
    const pts = mo.pts;
    const cum = [0];
    for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[cum.length - 1];
    const tunnelRanges = [];
    let st = null;
    for (let i = 0; i < mo.tunnels.length; i += 1) {
      if (mo.tunnels[i] && st === null) st = cum[i];
      if (!mo.tunnels[i] && st !== null) {
        tunnelRanges.push([st, cum[i]]);
        st = null;
      }
    }
    if (st !== null) tunnelRanges.push([st, L]);
    const yAt = (s) => {
      if (!tunnelRanges.length) return MONO_LEVEL;
      for (const [a, b] of tunnelRanges) {
        if (s >= a && s <= b) {
          if (s < a + MONO_RAMP) return lerp(MONO_LEVEL, MONO_UNDER, smoothstep(0, MONO_RAMP, s - a));
          if (s > b - MONO_RAMP) return lerp(MONO_UNDER, MONO_LEVEL, smoothstep(0, MONO_RAMP, s - (b - MONO_RAMP)));
          return MONO_UNDER;
        }
        if (s < a && s > a - MONO_RAMP) return lerp(MONO_LEVEL, MONO_UNDER, smoothstep(0, MONO_RAMP, s - (a - MONO_RAMP)));
        if (s > b && s < b + MONO_RAMP) return lerp(MONO_UNDER, MONO_LEVEL, smoothstep(0, MONO_RAMP, s - b));
      }
      return MONO_LEVEL;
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
  const monoMetrics = data.monorails.map((mo) => makeMonoMetrics(mo));

  function stripWithY(samples, latCenter, width, yAdd) {
    const positions = [];
    const indices = [];
    for (let i = 0; i < samples.length; i += 1) {
      const f = samples[i];
      const nx = -f.tz;
      const nz = f.tx;
      const a = latCenter - width / 2;
      const b = latCenter + width / 2;
      positions.push(f.x + nx * a, f.y + yAdd, f.z + nz * a, f.x + nx * b, f.y + yAdd, f.z + nz * b);
      if (i < samples.length - 1) {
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

  {
    const beamGeos = [];
    const stripGeos = [];
    const pierList = [];
    const stationMat = new THREE.MeshStandardMaterial({ color: '#e3e7ea', roughness: 0.55, metalness: 0.2 });
    const stationGlass = new THREE.MeshStandardMaterial({ color: '#5d7f97', emissive: '#ffd08a', emissiveIntensity: 0.25, roughness: 0.25, metalness: 0.4 });
    const concrete = new THREE.MeshStandardMaterial({ color: '#9aa0a5', roughness: 0.88 });
    const rnd = mulberry32(2468);
    data.monorails.forEach((mo, mi) => {
      const M = monoMetrics[mi];
      const n = Math.max(2, Math.ceil(M.L / 7));
      const samples = [];
      for (let i = 0; i <= n; i += 1) samples.push(M.sampleAt((i / n) * M.L));
      // 仅地面以上的梁体分段
      let segStart = -1;
      const pushBeamPiece = (from, to) => {
        if (to - from < 1) return;
        const sub = samples.slice(from, to + 1);
        beamGeos.push(stripWithY(sub, 0, 1.9, 0.0));
        stripGeos.push(stripWithY(sub, 0, 0.36, 1.08));
        stripGeos.push(stripWithY(sub, -0.97, 0.16, 0.25));
        stripGeos.push(stripWithY(sub, 0.97, 0.16, 0.25));
      };
      for (let i = 0; i < n; i += 1) {
        const above = samples[i].y > 0.2 || samples[i + 1].y > 0.2;
        if (above && segStart < 0) segStart = i;
        if ((!above || i === n - 1) && segStart >= 0) {
          pushBeamPiece(segStart, i === n - 1 && above ? n : i - 1);
          segStart = -1;
        }
      }
      // 桥墩（仅高架段且不落水）
      const pierSpacing = mo.id === 'line2' ? 46 : 52;
      for (let s = pierSpacing * 0.55; s < M.L - 10; s += pierSpacing) {
        const f = M.sampleAt(s);
        if (f.y < MONO_LEVEL - 0.3) continue;
        if (f.x < B.minX + 25 || f.x > B.maxX - 25 || f.z < B.minZ + 25 || f.z > B.maxZ - 25) continue;
        if (inWater(f.x, f.z)) continue;
        pierList.push([f.x, f.z, 0.95 + rnd() * 0.3, f.tx, f.tz]);
      }
      // 隧道洞口：地下段两端设置门式洞口与暗色洞内
      for (const [a, b] of M.tunnelRanges) {
        for (const sPortal of [Math.max(0, a - MONO_RAMP), Math.min(M.L, b + MONO_RAMP)]) {
          const f = M.sampleAt(sPortal);
          const pg = new THREE.Group();
          pg.position.set(f.x, 0, f.z);
          pg.rotation.y = -Math.atan2(f.tz, f.tx);
          for (const side of [-1, 1]) {
            const wall = new THREE.Mesh(new THREE.BoxGeometry(11, 8.5, 4.4), concrete);
            wall.position.set(0, 4.0, side * 6.4);
            pg.add(wall);
          }
          const lintel = new THREE.Mesh(new THREE.BoxGeometry(11, 2.6, 17.5), concrete);
          lintel.position.set(0, 8.6, 0);
          pg.add(lintel);
          world.add(pg);
        }
      }
      // 车站
      for (const st of mo.stations) {
        const f = M.sampleAt(st.s);
        const yaw = -Math.atan2(f.tz, f.tx);
        const signTex = makeSignTexture(st.n, { bg: '#12335c', fg: '#f5f1e6', border: '#8fc7ef', width: 512, height: 128 });
        if (st.underground) {
          const g = new THREE.Group();
          g.position.set(f.x, 0, f.z);
          g.rotation.y = yaw;
          const base = new THREE.Mesh(new THREE.BoxGeometry(40, 0.5, 22), new THREE.MeshStandardMaterial({ color: '#b7b2a5', roughness: 0.9 }));
          base.position.y = 0.3;
          g.add(base);
          const hall = new THREE.Mesh(new THREE.BoxGeometry(30, 7.2, 13), stationGlass);
          hall.position.y = 4.3;
          g.add(hall);
          const roof = new THREE.Mesh(new THREE.BoxGeometry(35, 0.7, 17), stationMat);
          roof.position.y = 8.3;
          g.add(roof);
          const band = new THREE.Mesh(new THREE.BoxGeometry(35.2, 0.42, 0.5), monorailGlow);
          band.position.set(0, 8.0, 8.55);
          g.add(band);
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(15, 3.6), new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: '#ffffff', emissiveIntensity: 0.55, roughness: 0.6, side: THREE.DoubleSide }));
          sign.position.set(0, 5.6, 6.8);
          g.add(sign);
          const subSign = new THREE.Mesh(new THREE.PlaneGeometry(19, 1.1), new THREE.MeshStandardMaterial({ color: '#2b5f95', emissive: '#5aa7e8', emissiveIntensity: 0.35 }));
          subSign.position.set(0, 3.5, 6.6);
          g.add(subSign);
          world.add(g);
          continue;
        }
        const y0 = f.y;
        const g = new THREE.Group();
        g.position.set(f.x, 0, f.z);
        g.rotation.y = yaw;
        const deckMat = new THREE.MeshStandardMaterial({ color: '#dfe3e6', roughness: 0.55, metalness: 0.18 });
        for (const side of [-1, 1]) {
          const deck = new THREE.Mesh(new THREE.BoxGeometry(30, 0.42, 2.7), deckMat);
          deck.position.set(0, y0 + 1.15, side * 2.95);
          g.add(deck);
          const glass = new THREE.Mesh(new THREE.BoxGeometry(29, 1.25, 0.14), stationGlass);
          glass.position.set(0, y0 + 2.05, side * 4.22);
          g.add(glass);
          const led = new THREE.Mesh(new THREE.BoxGeometry(30, 0.16, 0.2), monorailGlow);
          led.position.set(0, y0 + 1.42, side * 4.32);
          g.add(led);
        }
        const roof = new THREE.Mesh(new THREE.BoxGeometry(33, 0.45, 11.2), deckMat);
        roof.position.set(0, y0 + 5.25, 0);
        g.add(roof);
        const roofEdge = new THREE.Mesh(new THREE.BoxGeometry(33.2, 0.3, 0.35), monorailGlow);
        roofEdge.position.set(0, y0 + 5.0, 5.62);
        g.add(roofEdge);
        for (const cx of [-13.5, -4.5, 4.5, 13.5]) {
          for (const side of [-1, 1]) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.62, y0 + 5.1, 0.62), deckMat);
            col.position.set(cx, (y0 + 5.1) / 2, side * 4.75);
            col.castShadow = true;
            g.add(col);
          }
        }
        // 站台楼梯（东端下至地面）
        const stairLen = 17;
        const stair = new THREE.Mesh(new THREE.BoxGeometry(stairLen, 0.35, 2.2), deckMat);
        const ang = Math.atan2(y0 + 1.2, stairLen);
        stair.position.set(15.2 + (stairLen / 2) * Math.cos(ang), (y0 + 1.2) / 2 + 0.2, 2.95);
        stair.rotation.z = -ang;
        g.add(stair);
        for (const side of [-1, 1]) {
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(11, 2.75), new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: '#ffffff', emissiveIntensity: 0.5, roughness: 0.6, side: THREE.DoubleSide }));
          sign.position.set(0, y0 + 3.6, side * 5.02);
          if (side < 0) sign.rotation.y = Math.PI;
          g.add(sign);
        }
        world.add(g);
      }
    });
    if (beamGeos.length) {
      const merged = mergeGeometries(beamGeos, false);
      for (const g of beamGeos) g.dispose();
      const beamMesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color: '#c8ced3', roughness: 0.6, metalness: 0.12, side: THREE.DoubleSide }));
      beamMesh.castShadow = true;
      beamMesh.receiveShadow = true;
      world.add(beamMesh);
      const stripMerged = mergeGeometries(stripGeos, false);
      for (const g of stripGeos) g.dispose();
      world.add(new THREE.Mesh(stripMerged, monorailGlow));
    }
    if (pierList.length) {
      const pierGeo = new THREE.BoxGeometry(1.9, MONO_LEVEL - 0.4, 1.9);
      const pierMesh = new THREE.InstancedMesh(pierGeo, new THREE.MeshStandardMaterial({ color: '#b7bdc2', roughness: 0.82 }), pierList.length);
      const capGeo = new THREE.BoxGeometry(2.6, 1.0, 5.6);
      const capMesh = new THREE.InstancedMesh(capGeo, new THREE.MeshStandardMaterial({ color: '#aeb4b9', roughness: 0.82 }), pierList.length);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      const dir = new THREE.Vector3();
      pierList.forEach(([x, z, sc, tx, tz], i) => {
        m4.makeScale(sc, 1, sc);
        m4.setPosition(x, (MONO_LEVEL - 0.4) / 2, z);
        pierMesh.setMatrixAt(i, m4);
        dir.set(tx, 0, tz).normalize();
        q.setFromUnitVectors(up, dir);
        m4.compose(new THREE.Vector3(x, MONO_LEVEL - 0.62, z), q, new THREE.Vector3(1, 1, 1));
        capMesh.setMatrixAt(i, m4);
      });
      pierMesh.castShadow = true;
      pierMesh.receiveShadow = true;
      capMesh.castShadow = true;
      world.add(pierMesh, capMesh);
    }
  }

  /* ---------------- 建筑 ---------------- */
  const buildingUniforms = { uNight: { value: 0 }, uTime: { value: 0 } };
  const buildingMat = createBuildingMaterial(buildingUniforms);
  const buildingGeo = buildBuildingGeometry(data.buildings);
  const buildingMesh = new THREE.Mesh(buildingGeo, buildingMat);
  buildingMesh.castShadow = true;
  buildingMesh.receiveShadow = true;
  world.add(buildingMesh);

  /* ---------------- 树木 ---------------- */
  const treeCounts = { round: 0, conifer: 0 };
  const treeMeshes = [];
  {
    const rnd = mulberry32(7642);
    const trees = []; // {x,z,y,r,trunkH,type,color}
    const MAX_TREES = 3800;
    const greenInfos = data.greens
      .filter((g) => ['park', 'garden', 'forest', 'scrub', 'theme_park'].includes(g.k))
      .map((g) => {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        let area = 0;
        for (let i = 0, j = g.p.length - 1; i < g.p.length; j = i++) {
          minX = Math.min(minX, g.p[i][0]);
          maxX = Math.max(maxX, g.p[i][0]);
          minZ = Math.min(minZ, g.p[i][1]);
          maxZ = Math.max(maxZ, g.p[i][1]);
          area += g.p[j][0] * g.p[i][1] - g.p[i][0] * g.p[j][1];
        }
        return { g, minX, maxX, minZ, maxZ, area: Math.abs(area) / 2 };
      });

    const addTree = (x, z, kindBias = 0) => {
      if (trees.length >= MAX_TREES) return;
      if (x < B.minX + 20 || x > B.maxX - 20 || z < B.minZ + 20 || z > B.maxZ - 20) return;
      if (inWater(x, z)) return;
      const y = terrainHeight(x, z);
      const r = 2.4 + rnd() * 2.6;
      const nearLake = Math.hypot(x - 1240, z - 2460) < 620;
      let color;
      const pick = rnd();
      if (nearLake && pick < 0.18) color = '#e3a2b2';
      else if (pick < 0.08) color = '#c29a52';
      else color = ['#4f7d4e', '#5b8c54', '#699a5d', '#78a566', '#89aa5c', '#557f52'][Math.floor(rnd() * 6)];
      const type = rnd() < 0.2 + kindBias ? 'conifer' : 'round';
      trees.push({ x, z, y, r, trunkH: 2.2 + rnd() * 2.2, type, color: hexColor(color).multiplyScalar(0.88 + rnd() * 0.24) });
    };

    greenInfos.sort((a, b) => {
      const ca = [(a.minX + a.maxX) / 2, (a.minZ + a.maxZ) / 2];
      const cb = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
      const score = (info) => Math.log(info.area + 1000) * 2 - Math.hypot((info.minX + info.maxX) / 2 - 1150, (info.minZ + info.maxZ) / 2 - 2300) / 900;
      return score(b) - score(a);
    });

    // 赭山、神山两座山体优先密植
    for (let i = 0; i < 260; i += 1) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * 0.86;
      const x = ZHESHAN.x + Math.cos(a) * rr * ZHESHAN.rx;
      const z = ZHESHAN.z + Math.sin(a) * rr * ZHESHAN.rz;
      if (Math.hypot(x - 1560, z - 1445) < 135) continue;
      addTree(x, z, 0.3);
    }
    for (let i = 0; i < 520; i += 1) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * 0.9;
      const x = SHENSHAN.x + Math.cos(a) * rr * SHENSHAN.rx;
      const z = SHENSHAN.z + Math.sin(a) * rr * SHENSHAN.rz;
      if (inWater(x, z)) continue;
      if (Math.hypot(x - (SHENSHAN.x + 12), z - (SHENSHAN.z - 18)) < 92) continue;
      addTree(x, z, 0.25);
    }

    for (const info of greenInfos) {
      if (trees.length >= MAX_TREES - 300) break;
      const density = info.g.k === 'forest' ? 300 : info.g.k === 'SCRUB' ? 420 : info.g.k === 'scrub' ? 420 : info.g.k === 'theme_park' ? 2600 : info.g.k === 'garden' ? 520 : 620;
      const count = clamp(Math.round(info.area / density), 2, info.g.k === 'theme_park' ? 26 : 150);
      let placed = 0;
      let tries = 0;
      while (placed < count && tries < count * 6) {
        tries += 1;
        const x = info.minX + rnd() * (info.maxX - info.minX);
        const z = info.minZ + rnd() * (info.maxZ - info.minZ);
        if (!pointInPolygon(x, z, info.g.p)) continue;
        addTree(x, z, info.g.k === 'forest' ? 0.28 : 0);
        placed += 1;
      }
    }


    // 镜湖沿岸垂柳
    for (const lake of [{ x: 1363, z: 2415, rx: 235, rz: 180 }, { x: 1057, z: 2480, rx: 210, rz: 220 }]) {
      for (let i = 0; i < 70; i += 1) {
        const a = (i / 70) * Math.PI * 2 + rnd() * 0.08;
        const k = 1.12 + rnd() * 0.22;
        const x = lake.x + Math.cos(a) * lake.rx * k;
        const z = lake.z + Math.sin(a) * lake.rz * k;
        if (Math.hypot(x - 1040, z - 2035) < 95) continue; // 鸠兹广场
        if (inWater(x, z)) continue;
        // 不在道路上
        let onRoad = false;
        for (const rd of data.roads) {
          if (rd.c !== 'local' && rd.c !== 'path' && rd.c !== 'service' && rd.c !== 'pedestrian') continue;
          for (let j = 0; j < rd.p.length - 1; j += 1) {
            const p = rd.p[j];
            const q = rd.p[j + 1];
            const dx = q[0] - p[0];
            const dz = q[1] - p[1];
            const l2 = dx * dx + dz * dz || 1;
            const t = clamp(((x - p[0]) * dx + (z - p[1]) * dz) / l2, 0, 1);
            if (Math.hypot(x - (p[0] + dx * t), z - (p[1] + dz * t)) < rd.w / 2 + 2.5) {
              onRoad = true;
              break;
            }
          }
          if (onRoad) break;
        }
        if (onRoad) continue;
        const y = terrainHeight(x, z);
        trees.push({ x, z, y, r: 2.2 + rnd() * 1.8, trunkH: 2.6 + rnd() * 2, type: 'round', color: hexColor(rnd() < 0.5 ? '#7ba66a' : '#93b377').multiplyScalar(0.9 + rnd() * 0.2) });
      }
    }

    // 行道树
    for (const rd of data.roads) {
      if (trees.length >= MAX_TREES) break;
      if (!['primary', 'secondary', 'tertiary'].includes(rd.c) || rd.b || rd.t) continue;
      if (rd.n && SKIP_ROAD_NAMES.test(rd.n)) continue;
      const spacing = 30;
      let next = rnd() * spacing;
      let acc = 0;
      const off = rd.w / 2 + 3.8;
      for (let i = 0; i < rd.p.length - 1; i += 1) {
        const a = rd.p[i];
        const b = rd.p[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 0.5) continue;
        const ux = dx / len;
        const uz = dz / len;
        const nx = -uz;
        const nz = ux;
        while (next < acc + len) {
          const t = (next - acc) / len;
          const px = a[0] + dx * t;
          const pz = a[1] + dz * t;
          for (const s of [-1, 1]) {
            if (rnd() < 0.35) continue;
            const x = px + nx * off * s;
            const z = pz + nz * off * s;
            if (x < B.minX + 60 || x > B.maxX - 60 || z < B.minZ + 60 || z > B.maxZ - 60) continue;
            if (inWater(x, z)) continue;
            if (Math.hypot(x - 1520, z - 1140) < 380) continue; // 赭山公园内已密植
            addTree(x, z, 0);
          }
          next += spacing * (0.8 + rnd() * 0.5);
        }
        acc += len;
      }
    }

    const rounds = trees.filter((t) => t.type === 'round');
    const conifers = trees.filter((t) => t.type === 'conifer');
    treeCounts.round = rounds.length;
    treeCounts.conifer = conifers.length;

    // 树干
    if (trees.length) {
      const trunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 1, 5);
      trunkGeo.translate(0, 0.5, 0);
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#5a4636', roughness: 0.95 });
      const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
      // 圆冠
      const roundGeo = new THREE.IcosahedronGeometry(1, 1);
      const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, flatShading: true });
      const roundMesh = new THREE.InstancedMesh(roundGeo, crownMat, Math.max(1, rounds.length));
      // 锥冠
      const coneGeo = new THREE.ConeGeometry(1, 1, 6);
      const coneMesh = new THREE.InstancedMesh(coneGeo, crownMat, Math.max(1, conifers.length));
      coneMesh.count = conifers.length;
      roundMesh.count = rounds.length;
      roundMesh.castShadow = true;
      roundMesh.receiveShadow = true;
      coneMesh.castShadow = true;
      coneMesh.receiveShadow = true;

      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const pos = new THREE.Vector3();
      const scl = new THREE.Vector3();
      let ti = 0;
      let ri = 0;
      let ci = 0;
      for (const t of trees) {
        const trunkH = t.trunkH;
        const heightScale = 1 + t.y * 0.006;
        pos.set(t.x, t.y, t.z);
        scl.set(t.r * 0.85, trunkH * heightScale, t.r * 0.85);
        m4.compose(pos, q, scl);
        trunkMesh.setMatrixAt(ti, m4);
        ti += 1;
        if (t.type === 'round') {
          const cr = t.r * (0.9 + (ri % 5) * 0.055);
          pos.set(t.x, t.y + trunkH * heightScale + cr * 0.78, t.z);
          scl.set(cr, cr * 1.12, cr);
          m4.compose(pos, q, scl);
          roundMesh.setMatrixAt(ri, m4);
          roundMesh.setColorAt(ri, t.color);
          ri += 1;
        } else {
          const cr = t.r * 0.9;
          const ch = t.r * 2.5;
          pos.set(t.x, t.y + trunkH * heightScale + ch * 0.46, t.z);
          scl.set(cr, ch, cr);
          m4.compose(pos, q, scl);
          coneMesh.setMatrixAt(ci, m4);
          coneMesh.setColorAt(ci, t.color);
          ci += 1;
        }
      }
      trunkMesh.instanceMatrix.needsUpdate = true;
      roundMesh.instanceMatrix.needsUpdate = true;
      coneMesh.instanceMatrix.needsUpdate = true;
      if (roundMesh.instanceColor) roundMesh.instanceColor.needsUpdate = true;
      if (coneMesh.instanceColor) coneMesh.instanceColor.needsUpdate = true;
      world.add(trunkMesh, roundMesh, coneMesh);
      treeMeshes.push(trunkMesh, roundMesh, coneMesh);
    }
  }

  /* ---------------- 每帧更新 ---------------- */
  let elapsed = 0;
  const baseGround = hexColor(COLORS.landBase);
  const wetGround = hexColor('#7e8488');
  const tmpColor = new THREE.Color();
  const deepDay = hexColor('#0d3a52');
  const deepNight = hexColor('#03111d');
  const shallowDay = hexColor('#236f86');
  const shallowNight = hexColor('#0a2d41');

  function resize() {
    const scale = (window.innerHeight * Math.min(window.devicePixelRatio || 1, 2)) / 2;
    lampPoints.material.uniforms.uScale.value = scale;
  }
  resize();

  function update(env, dt, camera, target) {
    elapsed += dt;
    const camDist = target ? camera.position.distanceTo(target) : 0;
    waterUniforms.uTime.value = elapsed;
    waterUniforms.uCamPos.value.copy(camera.position);
    waterUniforms.uNight.value = env.night;
    waterUniforms.uDeep.value.copy(deepDay).lerp(deepNight, env.night);
    waterUniforms.uShallow.value.copy(shallowDay).lerp(shallowNight, env.night);
    waterUniforms.uSkyCol.value.copy(env.skyHorizon).lerp(env.skyZenith, 0.35);
    waterUniforms.uGlint.value = lerp(1.0, 0.32, env.night) * (1 - env.rain * 0.45);
    if (env.day > 0.08) {
      waterUniforms.uSunDir.value.copy(env.sunDir);
      waterUniforms.uSunColor.value.copy(env.sunColor || tmpColor.set('#fff1d6'));
    } else {
      waterUniforms.uSunDir.value.copy(env.moonDir);
      waterUniforms.uSunColor.value.set('#6f86c8').multiplyScalar(0.8);
    }

    buildingUniforms.uNight.value = env.windows;
    buildingUniforms.uTime.value = elapsed;

    // 雨天地面变湿
    const wet = env.wet;
    groundMat.color.copy(baseGround).lerp(wetGround, wet * 0.72);
    groundMat.roughness = lerp(0.96, 0.55, wet);
    roadMat.color.setRGB(1, 1, 1).lerp(tmpColor.set('#8f969d'), wet * 0.7);
    roadMat.roughness = lerp(0.9, 0.34, wet);
    roadMat.metalness = wet * 0.12;
    if (dashMat) dashMat.opacity = lerp(0.36, 0.22, wet);
    slabMat.roughness = lerp(0.72, 0.45, wet);
    slabMat.color.set(COLORS.slab).lerp(tmpColor.set('#16222e'), wet * 0.6);

    lampPoints.material.uniforms.uOpacity.value = env.lights * lerp(0.36, 0.95, env.night) * (1 - smoothstep(9500, 26000, camDist) * 0.82);
    lampPoints.visible = camDist < 9500;
    if (dashMesh) dashMesh.visible = camDist < 5600;
    const nearDetail = camDist < 9000;
    if (railMesh) railMesh.visible = nearDetail;
    for (const m of treeMeshes) m.visible = camDist < 10000;
    if (farRoadMesh) {
      farRoadMesh.visible = !nearDetail;
      roadMesh.visible = nearDetail;
    }
    lampPoints.material.uniforms.uScale.value = (window.innerHeight * Math.min(window.devicePixelRatio || 1, 2)) / 2;
    monorailGlow.emissiveIntensity = 0.25 + env.lights * 2.2;
    goldMat.emissiveIntensity = 0.1 + env.lights * 0.5;
    if (farLights) {
      const far = smoothstep(4600, 9200, camDist);
      farLights.material.opacity = far * clamp(env.lights * 0.92 + env.night * 0.06, 0, 1);
      farLights.visible = far > 0.01;
    }
  }

  return {
    world,
    update,
    resize,
    zheshanHeight,
    counts: {
      trees: treeCounts.round + treeCounts.conifer,
      buildings: data.buildings.length,
      osmBuildings: data.buildings.filter((b) => b.s).length,
    },
  };
}
