import * as THREE from 'three';
import { clamp, lerp, smoothstep, makeCloudTexture, mulberry32 } from './utils.js';

const SKY_STOPS = [
  [0.0, '#040816', '#101a34'],
  [4.6, '#060d1e', '#1b2442'],
  [5.5, '#1b2d55', '#a96c70'],
  [6.2, '#3c5f93', '#ffb47f'],
  [7.6, '#3b7cbd', '#c7dfee'],
  [10.5, '#3277c0', '#bcd9ee'],
  [13.0, '#2d74c0', '#b7d6ee'],
  [15.8, '#3c7dbb', '#d3e1e8'],
  [17.2, '#5a73b3', '#ffbb85'],
  [17.9, '#4c63a6', '#ffa475'],
  [18.6, '#243468', '#9a637f'],
  [19.6, '#081126', '#1a2444'],
  [24.0, '#040816', '#101a34'],
].map(([h, z, hz]) => [h, new THREE.Color(z), new THREE.Color(hz)]);

const SUNSET = new THREE.Color('#ff9a5c');
const SUN_DAY = new THREE.Color('#fff2db');
const SUN_LOW = new THREE.Color('#ffd4a8');
const MOON_LIGHT = new THREE.Color('#8ea8ff');
const HEMI_GROUND_DAY = new THREE.Color('#55564f');
const HEMI_GROUND_NIGHT = new THREE.Color('#111827');
const HEMI_DAY = new THREE.Color('#bccce4');
const HEMI_GOLDEN = new THREE.Color('#e3d6c8');
const HEMI_NIGHT = new THREE.Color('#2a3a66');

function sampleSky(hour) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < SKY_STOPS.length - 2 && h > SKY_STOPS[i + 1][0]) i += 1;
  const [h0, z0, hz0] = SKY_STOPS[i];
  const [h1, z1, hz1] = SKY_STOPS[i + 1];
  const t = clamp((h - h0) / (h1 - h0), 0, 1);
  return { zenith: z0.clone().lerp(z1, t), horizon: hz0.clone().lerp(hz1, t) };
}

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uFogColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uMoonDir;
uniform float uSunVis;
uniform float uMoon;
uniform float uTime;
varying vec3 vDir;

float hash12(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float t = pow(clamp(h, 0.0, 1.0), 0.4);
  vec3 col = mix(uHorizon, uZenith, t);
  // 地平线以下沉入深蓝虚空，让沙盘像悬浮在夜色之上
  col = mix(col, vec3(0.016, 0.032, 0.066) + uZenith * 0.1, smoothstep(0.0, -0.2, h));

  vec3 sd = normalize(uSunDir);
  float sdot = max(dot(d, sd), 0.0);
  float sunUp = smoothstep(-0.10, 0.02, uSunDir.y) * uSunVis;
  // 宽域晨昏辉光：朝向日落方位的天空更暖
  float horizonBand = exp(-abs(h) * 6.5);
  float az = dot(normalize(vec3(d.x, 0.0, d.z) + vec3(1e-5)), normalize(vec3(sd.x, 0.0, sd.z) + vec3(1e-5)));
  col += uSunColor * pow(max(az, 0.0), 2.2) * horizonBand * 0.3 * sunUp * (1.0 - t * 0.55);
  col += uSunColor * pow(sdot, 2.5) * horizonBand * 0.4 * sunUp;
  col += uSunColor * pow(sdot, 18.0) * 0.30 * sunUp;
  // 日轮与光晕
  float disc = smoothstep(0.99955, 0.99982, sdot);
  col += uSunColor * (disc * 5.0 + pow(sdot, 260.0) * 1.1 + pow(sdot, 22.0) * 0.16) * sunUp;

  // 月亮
  float mdot = max(dot(d, normalize(uMoonDir)), 0.0);
  float moonDisc = smoothstep(0.99935, 0.99965, mdot);
  vec3 moonCol = vec3(0.86, 0.91, 1.0);
  col += moonCol * (moonDisc * 2.6 + pow(mdot, 180.0) * 0.35) * uMoon;

  // 轻微抖动，避免渐变色带
  float n = hash12(gl_FragCoord.xy + uTime);
  col += (n - 0.5) * 0.006;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

const STAR_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uOpacity;
uniform float uPixelRatio;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // 永远位于最远平面
  float tw = 0.62 + 0.38 * sin(uTime * (0.9 + aPhase * 0.6) + aPhase * 40.0);
  gl_PointSize = aSize * uPixelRatio * (0.75 + tw * 0.4);
  vAlpha = uOpacity * tw;
}
`;

const STAR_FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  float a = smoothstep(0.55, 0.0, d);
  gl_FragColor = vec4(vec3(0.82, 0.88, 1.0) * 1.6, a * vAlpha);
}
`;

const CLOUD_VERT = /* glsl */ `
attribute float aSize;
attribute float aSeed;
uniform float uTime;
uniform float uScale;
uniform float uWindSpeed;
uniform float uSpan;
varying float vSeed;
void main() {
  vec3 p = position;
  p.x = mod(p.x + uTime * uWindSpeed * (0.6 + aSeed * 0.8) + uSpan * 0.5, uSpan) - uSpan * 0.5;
  p.z += sin(uTime * 0.035 + aSeed * 12.0) * 26.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * (uScale / max(80.0, -mv.z)), 900.0);
  vSeed = aSeed;
}
`;

const CLOUD_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uTint;
uniform vec3 uShade;
uniform float uOpacity;
varying float vSeed;
void main() {
  vec4 tex = texture2D(uMap, gl_PointCoord);
  float a = tex.a * uOpacity * (0.72 + 0.28 * vSeed);
  if (a < 0.004) discard;
  vec3 col = mix(uShade, uTint, smoothstep(0.15, 1.0, tex.a));
  gl_FragColor = vec4(col, a);
}
`;

const WEATHER_TARGET = {
  sunny: { sunny: 1, cloudy: 0, rain: 0, mist: 0 },
  cloudy: { sunny: 0, cloudy: 1, rain: 0, mist: 0 },
  rain: { sunny: 0, cloudy: 0.3, rain: 1, mist: 0 },
  mist: { sunny: 0, cloudy: 0.25, rain: 0, mist: 1 },
};

export function createEnvironment({ scene, renderer, camera, controls, composer, bloomPass, bounds, lowPower = false }) {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  const spanX = bounds.maxX - bounds.minX;
  const spanZ = bounds.maxZ - bounds.minZ;
  const sceneSpan = Math.max(spanX, spanZ);
  const cloudSpan = Math.max(spanX, spanZ) * 1.16;

  scene.fog = new THREE.FogExp2(0x9ab4cc, 0.000055);

  /* ---------------- Sky dome ---------------- */
  const skyUniforms = {
    uZenith: { value: new THREE.Color('#2d74c0') },
    uHorizon: { value: new THREE.Color('#b7d6ee') },
    uFogColor: { value: new THREE.Color('#b7d6ee') },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff2db') },
    uMoonDir: { value: new THREE.Vector3(-0.35, 0.62, 0.58).normalize() },
    uSunVis: { value: 1 },
    uMoon: { value: 0 },
    uTime: { value: 0 },
  };
  const skyGeo = new THREE.SphereGeometry(64000, 48, 24);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -100;
  scene.add(skyDome);

  /* ---------------- Stars ---------------- */
  const starRnd = mulberry32(424242);
  const STAR_COUNT = 1500;
  const starPositions = new Float32Array(STAR_COUNT * 3);
  const starSizes = new Float32Array(STAR_COUNT);
  const starPhases = new Float32Array(STAR_COUNT);
  for (let i = 0; i < STAR_COUNT; i += 1) {
    const az = starRnd() * Math.PI * 2;
    const alt = Math.asin(0.04 + starRnd() * 0.96);
    const r = 56000;
    starPositions[i * 3] = Math.cos(alt) * Math.cos(az) * r;
    starPositions[i * 3 + 1] = Math.sin(alt) * r;
    starPositions[i * 3 + 2] = Math.cos(alt) * Math.sin(az) * r;
    starSizes[i] = 1.2 + Math.pow(starRnd(), 2.5) * 2.8;
    starPhases[i] = starRnd();
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhases, 1));
  const starUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
  };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starUniforms,
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = -90;
  scene.add(stars);

  /* ---------------- Clouds ---------------- */
  const CLOUD_COUNT = 64;
  const cloudRnd = mulberry32(990011);
  const cloudPositions = new Float32Array(CLOUD_COUNT * 3);
  const cloudSizes = new Float32Array(CLOUD_COUNT);
  const cloudSeeds = new Float32Array(CLOUD_COUNT);
  for (let i = 0; i < CLOUD_COUNT; i += 1) {
    cloudPositions[i * 3] = (cloudRnd() - 0.5) * cloudSpan;
    cloudPositions[i * 3 + 1] = 1150 + cloudRnd() * 1350;
    cloudPositions[i * 3 + 2] = (cloudRnd() - 0.5) * cloudSpan;
    cloudSizes[i] = 950 + cloudRnd() * 1250;
    cloudSeeds[i] = cloudRnd();
  }
  const cloudGeo = new THREE.BufferGeometry();
  cloudGeo.setAttribute('position', new THREE.BufferAttribute(cloudPositions, 3));
  cloudGeo.setAttribute('aSize', new THREE.BufferAttribute(cloudSizes, 1));
  cloudGeo.setAttribute('aSeed', new THREE.BufferAttribute(cloudSeeds, 1));
  const cloudUniforms = {
    uMap: { value: makeCloudTexture(256) },
    uTime: { value: 0 },
    uScale: { value: 540 },
    uWindSpeed: { value: 11 },
    uSpan: { value: cloudSpan },
    uTint: { value: new THREE.Color('#ffffff') },
    uShade: { value: new THREE.Color('#c4cfdd') },
    uOpacity: { value: 0.3 },
  };
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: CLOUD_VERT,
    fragmentShader: CLOUD_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    fog: false,
  });
  const clouds = new THREE.Points(cloudGeo, cloudMat);
  clouds.frustumCulled = false;
  clouds.renderOrder = 5;
  scene.add(clouds);

  /* ---------------- Lights ---------------- */
  const hemi = new THREE.HemisphereLight(0xbfd9f2, 0x5e5446, 1.0);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0x9aa7c7, 0.18);
  scene.add(ambient);
  const keyLight = new THREE.DirectionalLight(0xfff2db, 3.0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(lowPower ? 1024 : 4096, lowPower ? 1024 : 4096);
  keyLight.shadow.camera.near = 100;
  keyLight.shadow.camera.far = 34000;
  keyLight.shadow.camera.left = -6200;
  keyLight.shadow.camera.right = 6200;
  keyLight.shadow.camera.top = 6200;
  keyLight.shadow.camera.bottom = -6200;
  keyLight.shadow.bias = -0.0002;
  keyLight.shadow.normalBias = 5.5;
  keyLight.shadow.radius = 2;
  scene.add(keyLight);
  scene.add(keyLight.target);
  keyLight.target.position.set(centerX, 0, centerZ);

  // 城市上空的暖色补光（夜晚给建筑背光面一点城市反射光）
  const cityGlow = new THREE.PointLight(0xffb56b, 0, 26000, 1.2);
  cityGlow.position.set(centerX, 2600, centerZ);
  scene.add(cityGlow);

  /* ---------------- Rain ---------------- */
  const RAIN_COUNT = 2600;
  const rainRnd = mulberry32(31337);
  const rainPos = new Float32Array(RAIN_COUNT * 2 * 3);
  const rainVel = new Float32Array(RAIN_COUNT);
  const RAIN_BOX = clamp(sceneSpan * 0.46, 3200, 13000);
  const RAIN_TOP = clamp(sceneSpan * 0.095, 1150, 2500);
  for (let i = 0; i < RAIN_COUNT; i += 1) {
    const x = (rainRnd() - 0.5) * RAIN_BOX;
    const y = rainRnd() * RAIN_TOP;
    const z = (rainRnd() - 0.5) * RAIN_BOX;
    const len = 10 + rainRnd() * 16;
    rainPos[i * 6] = x;
    rainPos[i * 6 + 1] = y;
    rainPos[i * 6 + 2] = z;
    rainPos[i * 6 + 3] = x - len * 0.11;
    rainPos[i * 6 + 4] = y - len;
    rainPos[i * 6 + 5] = z - len * 0.05;
    rainVel[i] = 700 + rainRnd() * 420;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xaec7e2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.NormalBlending,
    fog: false,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  rain.visible = false;
  rain.renderOrder = 20;
  scene.add(rain);

  /* ---------------- State ---------------- */
  const weights = { sunny: 1, cloudy: 0, rain: 0, mist: 0 };
  const env = {
    hour: 17.8,
    sunDir: new THREE.Vector3(0, 1, 0),
    moonDir: new THREE.Vector3(-0.35, 0.62, 0.58).normalize(),
    sunHeight: 1,
    day: 1,
    night: 0,
    golden: 0,
    lights: 0,
    windows: 0,
    lampLevel: 1,
    cloudCover: 0.1,
    rain: 0,
    mist: 0,
    wet: 0,
    weights,
  };
  let displayWidth = window.innerWidth;
  let displayHeight = window.innerHeight;
  let pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

  const tmpA = new THREE.Color();
  const tmpB = new THREE.Color();
  const fogTarget = new THREE.Color();

  function resize(width, height, dpr) {
    displayWidth = width;
    displayHeight = height;
    pixelRatio = dpr;
    cloudUniforms.uScale.value = (height * dpr) * 0.5 * 1.25;
    starUniforms.uPixelRatio.value = dpr;
  }

  let elapsed = 0;

  function update(dt, state) {
    elapsed += dt;
    env.hour = state.hour;
    env.lampLevel = state.lamps;

    // 天气权重平滑过渡
    const target = WEATHER_TARGET[state.weather] || WEATHER_TARGET.sunny;
    const rate = 1 - Math.exp(-dt * 2.4);
    for (const k of Object.keys(weights)) weights[k] += (target[k] - weights[k]) * rate;
    const wSunny = weights.sunny;
    const wCloudy = weights.cloudy;
    const wRain = weights.rain;
    const wMist = weights.mist;

    // 太阳方位
    const phase = (state.hour - 6.0) / 12.6; // 6:00 日出，18:36 日落
    const sp = Math.sin(phase * Math.PI);
    const sunDir = env.sunDir.set(Math.cos(phase * Math.PI), sp * 0.92 + 0.07, sp * 0.42 + 0.16).normalize();
    const sunH = sunDir.y;
    env.sunHeight = sunH;

    const day = smoothstep(-0.06, 0.22, sunH);
    const night = smoothstep(0.16, -0.06, sunH);
    const golden = Math.exp(-Math.pow((sunH - 0.16) / 0.2, 2));
    env.day = day;
    env.night = night;
    env.golden = golden;
    env.lights = smoothstep(0.4, 0.05, sunH) * state.lamps;
    env.windows = smoothstep(0.38, 0.035, sunH) * state.lamps;
    env.rain = wRain;
    env.mist = wMist;
    env.cloudCover = clamp(wSunny * 0.16 + wCloudy * 0.7 + wRain * 0.94 + wMist * 0.5, 0, 1);
    env.wet = clamp(wRain + wMist * 0.18, 0, 1);

    // 相机距离分层：核心全景（约 8km）与全域沙盘（约 40km）需要不同的补光与去雾策略
    const camDist = controls ? camera.position.distanceTo(controls.target) : 0;
    const farView = smoothstep(14000, 32000, camDist);
    const overview = smoothstep(4000, 9000, camDist) * (1 - farView);

    // 天空色
    const sky = sampleSky(state.hour);
    const lightDay = lerp(0.35, 1, day);
    // 阴雨雾天的灰度混合
    const overcast = clamp(wCloudy * 0.62 + wRain * 0.8 + wMist * 0.68, 0, 1);
    tmpA.set('#6f8094').multiplyScalar(lightDay);
    tmpB.set('#b3c0cc').multiplyScalar(lightDay);
    sky.zenith.lerp(tmpA, overcast);
    sky.horizon.lerp(tmpB, overcast);
    // 雨夜更沉
    if (wRain > 0.01) {
      sky.zenith.multiplyScalar(1 - 0.22 * wRain * night);
      sky.horizon.multiplyScalar(1 - 0.26 * wRain * night);
    }
    env.skyZenith = sky.zenith;
    env.skyHorizon = sky.horizon;

    // 雾
    fogTarget.copy(sky.horizon).lerp(tmpB, 0.2);
    if (wMist > 0.01) fogTarget.lerp(tmpB, 0.35 * wMist);
    scene.fog.color.copy(fogTarget);
    const fogDensity = 0.000042 * (9200 / sceneSpan) * (wSunny + wCloudy * 1.45 + wRain * 2.0 + wMist * 2.4) * (1 - farView * 0.86);
    scene.fog.density = lerp(scene.fog.density, fogDensity, 1 - Math.exp(-dt * 2.2));

    // 天空 uniforms
    skyUniforms.uZenith.value.copy(sky.zenith);
    skyUniforms.uHorizon.value.copy(sky.horizon);
    skyUniforms.uFogColor.value.copy(fogTarget);
    skyUniforms.uSunDir.value.copy(sunDir);
    skyUniforms.uSunColor.value.copy(SUN_LOW).lerp(SUN_DAY, smoothstep(0.04, 0.42, sunH));
    skyUniforms.uSunVis.value = clamp(1 - (wCloudy * 0.45 + wRain * 0.82 + wMist * 0.55), 0.08, 1);
    skyUniforms.uMoon.value = night * clamp(1 - wRain * 0.85 - wCloudy * 0.55 - wMist * 0.7, 0, 1);
    skyUniforms.uTime.value = elapsed;
    skyDome.position.copy(camera.position);

    // 星星
    starUniforms.uTime.value = elapsed;
    starUniforms.uOpacity.value = env.night * clamp(1 - env.cloudCover * 0.95, 0, 1) * 0.95;
    stars.position.copy(camera.position);

    // 云
    cloudUniforms.uTime.value = elapsed;
    cloudUniforms.uOpacity.value = clamp(env.cloudCover * (0.62 + 0.14 * (1 - night)), 0, 0.92);
    tmpA.copy(sky.zenith).lerp(sky.horizon, 0.55);
    cloudUniforms.uTint.value.copy(tmpA).lerp(tmpB, 0.25 + 0.35 * (1 - day));
    cloudUniforms.uTint.value.lerp(SUNSET, golden * 0.3 * (1 - overcast));
    cloudUniforms.uTint.value.multiplyScalar(lerp(0.38, 1.15, day));
    cloudUniforms.uShade.value.copy(cloudUniforms.uTint.value).multiplyScalar(lerp(0.32, 0.68, day));
    cloudUniforms.uShade.value.lerp(sky.horizon, 0.25 * night);
    cloudUniforms.uWindSpeed.value = 6 + wCloudy * 3 + wRain * 8 + wMist * 1;

    // 主光：太阳 / 月亮
    const sunScale = clamp(1 - (wCloudy * 0.38 + wRain * 0.72 + wMist * 0.55), 0.05, 1);
    const sunPower = 2.3 * smoothstep(0.0, 0.22, sunH) * sunScale;
    const moonPower = 0.34 * night * clamp(1 - wRain * 0.6 - wCloudy * 0.4, 0.1, 1);
    const useMoon = sunH < 0.035;
    const source = useMoon ? env.moonDir : sunDir;
    keyLight.position.set(centerX + source.x * 14000, Math.max(1600, source.y * 14000), centerZ + source.z * 14000);
    keyLight.target.position.set(centerX, 0, centerZ);
    keyLight.target.updateMatrixWorld();
    keyLight.intensity = sunPower + moonPower;
    keyLight.castShadow = camDist < 11000;
    if (useMoon) keyLight.color.copy(MOON_LIGHT);
    else keyLight.color.copy(SUN_LOW).lerp(SUN_DAY, smoothstep(0.02, 0.45, sunH));

    hemi.color.copy(HEMI_DAY).lerp(HEMI_GOLDEN, golden * 0.35 * (1 - night)).lerp(HEMI_NIGHT, night);
    if (wCloudy + wRain + wMist > 0.02) hemi.color.lerp(tmpB.set('#aeb8c4').multiplyScalar(lerp(0.36, 1, day)), clamp((wCloudy + wRain + wMist) * 0.55, 0, 0.7));
    hemi.groundColor.copy(HEMI_GROUND_NIGHT).lerp(HEMI_GROUND_DAY, day);
    hemi.intensity = (lerp(0.52, 1.0, day) * (1 + wCloudy * 0.1 - wRain * 0.06 - wMist * 0.02) + night * 0.13) * (1 + farView * 0.28 + overview * night * 0.32);
    ambient.intensity = (lerp(0.22, 0.16, day) + night * 0.2 + wRain * 0.08) * (1 + farView * 0.32 + overview * night * 0.42);
    ambient.color.set(useMoon ? '#6e7fbf' : '#b9c6de');
    cityGlow.intensity = env.lights * (900 + overview * night * 4200 + farView * night * 2600);
    cityGlow.color.set('#ffb066');

    // 曝光与后期
    renderer.toneMappingExposure = (lerp(0.95, 1.34, night) + golden * 0.02) * (1 + farView * 0.34) * (1 + overview * night * 0.16) * (1 - farView * wMist * 0.18);
    env.exposure = renderer.toneMappingExposure;
    const bloomStrength = (0.03 + 0.56 * env.lights + golden * 0.03) * (1 + wRain * 0.2 + wMist * 0.05) * (1 + overview * night * 1.15 + farView * 0.95) * (1 - farView * wMist * 0.55);
    if (bloomPass) {
      bloomPass.strength = state.bloom ? lerp(bloomPass.strength, bloomStrength, 1 - Math.exp(-dt * 3.5)) : 0;
      bloomPass.threshold = 0.86;
      bloomPass.radius = 0.46;
    }

    // 雨滴
    if (env.rain > 0.015) {
      rain.visible = true;
      rainMat.opacity = env.rain * lerp(0.46, 0.24, day);
      const move = Math.min(dt, 0.05);
      for (let i = 0; i < RAIN_COUNT; i += 1) {
        const idx = i * 6;
        const v = rainVel[i];
        const fall = v * move;
        const drift = v * 0.1 * move;
        rainPos[idx] -= drift;
        rainPos[idx + 1] -= fall;
        rainPos[idx + 2] -= drift * 0.45;
        rainPos[idx + 3] -= drift;
        rainPos[idx + 4] -= fall;
        rainPos[idx + 5] -= drift * 0.45;
        if (rainPos[idx + 1] < 0) {
          const x = (rainRnd() - 0.5) * RAIN_BOX;
          const z = (rainRnd() - 0.5) * RAIN_BOX;
          const y = RAIN_TOP * (0.55 + rainRnd() * 0.45);
          const len = 10 + rainRnd() * 16;
          rainPos[idx] = x;
          rainPos[idx + 1] = y;
          rainPos[idx + 2] = z;
          rainPos[idx + 3] = x - len * 0.11;
          rainPos[idx + 4] = y - len;
          rainPos[idx + 5] = z - len * 0.05;
        }
      }
      rainGeo.attributes.position.needsUpdate = true;
      if (controls) {
        rain.position.set(controls.target.x, 40, controls.target.z);
      }
    } else {
      rain.visible = false;
    }

    // 点大小随视口变化（在 resize 里会更新，这里保证首帧正确）
    void displayWidth;
    void displayHeight;
    void pixelRatio;

    return env;
  }

  return {
    update,
    resize,
    env,
    keyLight,
    hemi,
    ambient,
    skyDome,
    stars,
    rain,
    rimLight: null,
  };
}
