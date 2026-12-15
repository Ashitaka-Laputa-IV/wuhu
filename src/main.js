import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { VIEWS, LANDMARK_BY_ID, WEATHER_PRESETS } from './config.js';
import { buildCity } from './city.js';
import { createLandmarks } from './landmarks/index.js';
import { createEnvironment } from './sky.js';
import { createLife } from './effects.js';
import { initUI } from './ui.js';
import { easeInOutCubic, clamp } from './utils.js';
import './style.css';

const loader = document.getElementById('loader');
const loaderFill = document.getElementById('loader-bar-fill');
const loaderStep = document.getElementById('loader-step');
const loaderSub = document.getElementById('loader-sub');

function setLoading(progress, text, sub) {
  loaderFill.style.width = `${progress}%`;
  if (text) loaderStep.textContent = `${text} · ${Math.round(progress)}%`;
  if (sub) loaderSub.textContent = sub;
}
const nextFrame = () =>
  new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(finish);
    window.setTimeout(finish, 90);
  });

const state = {
  hour: 18 + 10 / 60,
  weather: 'sunny',
  traffic: 0.55,
  boats: 0.55,
  lamps: 1.0,
  showLabels: true,
  autoTime: false,
  timeSpeed: 1,
  autoTour: false,
  bloom: true,
  activeView: 'overview',
};

function applyUrlParams() {
  const p = new URLSearchParams(window.location.search);
  if (p.has('time')) {
    const h = parseFloat(p.get('time'));
    if (Number.isFinite(h)) state.hour = clamp(h, 0, 23.99);
  }
  if (WEATHER_PRESETS.some((w) => w.id === p.get('weather'))) state.weather = p.get('weather');
  if (p.has('traffic')) state.traffic = clamp(parseFloat(p.get('traffic')) / 100, 0, 1) || 0;
  if (p.has('boats')) state.boats = clamp(parseFloat(p.get('boats')) / 100, 0, 1) || 0;
  if (p.has('lamps')) {
    const v = parseFloat(p.get('lamps'));
    if (Number.isFinite(v)) state.lamps = clamp(v / 100, 0, 1.5);
  }
  if (p.get('labels') === '0') state.showLabels = false;
  if (p.get('bloom') === '0') state.bloom = false;
  if (p.get('auto') === '1') state.autoTime = true;
  if (p.has('speed')) state.timeSpeed = clamp(parseFloat(p.get('speed')) || 1, 0.5, 4);
  return {
    view: p.get('view'),
    ui: p.get('ui'),
    tour: p.get('tour') === '1',
  };
}

async function boot() {
  setLoading(6, '载入城市地理数据', '正在展卷，铺开十里江城的山水与街巷');
  await nextFrame();

  const dataUrl = `${import.meta.env.BASE_URL}data/city.json`;
  let data;
  try {
    const res = await fetch(dataUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    setLoading(20, '解析 OSM 路网与建筑');
    data = await res.json();
  } catch (error) {
    loaderStep.textContent = `城市数据加载失败：${error.message}`;
    loaderSub.textContent = '请通过 npm run dev 或 npm run preview 启动本地服务后访问';
    throw error;
  }
  setLoading(34, '构建三维场景');
  await nextFrame();

  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
  const isCoarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const dprCap = isCoarse ? 1.5 : 2;
  const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  renderer.setPixelRatio(dpr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const computeFov = (aspect) => (aspect >= 1.45 ? 38 : clamp(38 * Math.pow(1.45 / aspect, 0.42), 38, 56));
  const camera = new THREE.PerspectiveCamera(computeFov(window.innerWidth / window.innerHeight), window.innerWidth / window.innerHeight, 30, 130000);
  const overview = VIEWS.overview.camera;
  camera.position.fromArray(overview.position);
  camera.lookAt(new THREE.Vector3().fromArray(overview.target));

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.fromArray(overview.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.065;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.9;
  controls.panSpeed = 0.9;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;
  controls.minDistance = 55;
  controls.maxDistance = 56000;
  controls.maxPolarAngle = Math.PI * 0.487;
  controls.update();

  // 后期合成：MSAA + 泛光 + 色调映射输出
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: isCoarse ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(dpr);
  composer.setSize(window.innerWidth, window.innerHeight);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.3, 0.56, 0.8);
  const outputPass = new OutputPass();
  const fxaaPass = new ShaderPass(FXAAShader);
  fxaaPass.material.uniforms.resolution.value.set(1 / (window.innerWidth * dpr), 1 / (window.innerHeight * dpr));
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  composer.addPass(fxaaPass);

  setLoading(46, '铺开江与城');
  await nextFrame();
  const envSystem = createEnvironment({
    scene,
    renderer,
    camera,
    controls,
    composer,
    bloomPass,
    bounds: data.meta.bounds,
    lowPower: isCoarse,
  });
  await nextFrame();
  setLoading(56, '铺开江与城');
  const city = buildCity(scene, data);
  await nextFrame();
  setLoading(68, '点亮江城地标');
  const landmarks = createLandmarks(scene, data);
  await nextFrame();
  setLoading(80, '唤醒车流与舟船');
  const life = createLife(scene, data, landmarks);
  await nextFrame();
  setLoading(90, '校准晨昏与天气');
  await nextFrame();

  uiRef = null;

  const bootParams = applyUrlParams();

  const ui = initUI({
    state,
    landmarks: landmarks.items,
    meta: data.meta,
    lifeStats: life.stats,
    cityCounts: city.counts,
    handlers: {
      onSelectView: (id) => selectView(id),
      onInfoClose: () => {
        ui.hideInfo();
      },
    },
  });
  uiRef = ui;
  ui.syncWeather();
  ui.syncTime(state.hour);
  ui.syncSliders();
  ui.syncToggles();
  if (bootParams.ui === '0') ui.setPanelOpen(false);
  if (bootParams.tour) {
    state.autoTour = true;
    ui.syncToggles();
  }

  /* ----------------------------- 相机视角与动画 ----------------------------- */

  const tween = { active: false, t: 0, duration: 1.8, fromPos: new THREE.Vector3(), fromTarget: new THREE.Vector3(), toPos: new THREE.Vector3(), toTarget: new THREE.Vector3(), arc: 0 };
  const tour = { prev: false, index: -1, timer: 0 };

  function viewTarget(id) {
    if (id === 'all') {
      const b = data.meta.bounds;
      const w = b.maxX - b.minX;
      const d = b.maxZ - b.minZ;
      const span = Math.max(w, d);
      const target = new THREE.Vector3((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
      const pos = target.clone().add(new THREE.Vector3(w * 0.34, span * 1.08, span * 0.98));
      return { pos, target };
    }
    if (id === 'overview') {
      const v = VIEWS.overview;
      return { pos: new THREE.Vector3().fromArray(v.camera.position), target: new THREE.Vector3().fromArray(v.camera.target) };
    }
    const item = LANDMARK_BY_ID[id];
    if (!item) return null;
    const focus = new THREE.Vector3(item.x, item.focusY ?? 10, item.z);
    const off = item.camera?.targetOffset || [0, 0, 0];
    const co = item.camera?.offset || [300, 260, 480];
    const target = focus.clone().add(new THREE.Vector3(off[0], off[1], off[2]));
    const pos = focus.clone().add(new THREE.Vector3(co[0], co[1], co[2]));
    return { pos, target };
  }

  function startTween(toPos, toTarget, duration, fromPos = null, fromTarget = null, arc = null) {
    tween.active = true;
    tween.t = 0;
    tween.duration = duration;
    tween.fromPos.copy(fromPos || camera.position);
    tween.fromTarget.copy(fromTarget || controls.target);
    tween.toPos.copy(toPos);
    tween.toTarget.copy(toTarget);
    const dist = tween.fromPos.distanceTo(tween.toPos);
    tween.arc = arc !== null ? arc : Math.min(1400, dist * 0.14);
  }

  function selectView(id) {
    if (state.autoTour) {
      state.autoTour = false;
      ui.syncToggles();
    }
    if (id === 'overview' || id === 'all') {
      const dest = viewTarget(id);
      startTween(dest.pos, dest.target, 2.1);
      ui.activateView(id);
      return;
    }
    const dest = viewTarget(id);
    if (!dest) return;
    startTween(dest.pos, dest.target, 2.0);
    ui.activateView(id, { showInfo: true });
  }

  controls.addEventListener('start', () => {
    if (tween.active) tween.active = false;
    if (state.autoTour) {
      state.autoTour = false;
      ui.syncToggles();
      ui.showToast('已切换为手动视角');
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.autoTour) {
        state.autoTour = false;
        ui.syncToggles();
      }
    }
  });

  /* ----------------------------- 尺寸 ----------------------------- */

  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, dprCap);
    camera.aspect = w / h;
    camera.fov = computeFov(w / h);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    fxaaPass.material.uniforms.resolution.value.set(1 / (w * ratio), 1 / (h * ratio));
    envSystem.resize(w, h, ratio);
    city.resize();
  }
  window.addEventListener('resize', onResize);
  onResize();

  /* ----------------------------- 主循环 ----------------------------- */

  const clock = new THREE.Clock();
  let elapsed = 0;
  let frames = 0;
  let booted = false;

  window.__WUHU__ = {
    state,
    scene,
    camera,
    controls,
    renderer,
    composer,
    env: envSystem,
    city,
    landmarks,
    life,
    ui,
    data,
    selectView,
    viewTarget,
    frames: 0,
  };

  // 初始视角：若 URL 指定了地标则直接切入，否则从高空缓缓落位
  const startDest = bootParams.view && (bootParams.view === 'overview' || bootParams.view === 'all' || LANDMARK_BY_ID[bootParams.view]) ? bootParams.view : null;
  if (startDest && startDest !== 'overview') {
    const dest = viewTarget(startDest);
    camera.position.copy(dest.pos);
    controls.target.copy(dest.target);
    controls.update();
    ui.activateView(startDest, { showInfo: true });
  } else if (bootParams.view === 'overview') {
    camera.position.fromArray(overview.position);
    controls.target.fromArray(overview.target);
    controls.update();
  } else {
    const dest = viewTarget('overview');
    const startPos = dest.pos.clone().multiplyScalar(1.16).add(new THREE.Vector3(0, 520, 0));
    camera.position.copy(startPos);
    controls.target.copy(dest.target);
    controls.update();
    startTween(dest.pos, dest.target, 3.6, startPos, dest.target.clone(), 0);
  }

  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.06);
    elapsed += dt;

    // 时光流转
    if (state.autoTime) {
      state.hour = (state.hour + dt * 0.22 * state.timeSpeed) % 24;
      ui.syncTime(state.hour);
    }

    // 镜头巡游
    if (state.autoTour !== tour.prev) {
      tour.prev = state.autoTour;
      if (state.autoTour) {
        if (ui.isPanelOpen() && window.innerWidth <= 980) ui.setPanelOpen(false);
        tour.index = Math.max(-1, landmarks.items.findIndex((l) => l.id === state.activeView));
        tour.timer = 0.1;
      }
    }
    if (state.autoTour) {
      tour.timer -= dt;
      if (tour.timer <= 0 && !tween.active) {
        tour.index = (tour.index + 1) % landmarks.items.length;
        const item = landmarks.items[tour.index];
        const dest = viewTarget(item.id);
        if (dest) {
          startTween(dest.pos, dest.target, 2.8);
          ui.activateView(item.id, { showInfo: true });
          tour.timer = 11.2;
        }
      } else if (tween.active) {
        tour.timer = Math.max(tour.timer, 0.05);
      }
    }

    const env = envSystem.update(dt, state);

    if (tween.active) {
      tween.t += dt;
      const k = clamp(tween.t / tween.duration, 0, 1);
      const e = easeInOutCubic(k);
      camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
      if (tween.arc) camera.position.y += Math.sin(e * Math.PI) * tween.arc;
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, e);
      camera.lookAt(controls.target);
      if (k >= 1) {
        tween.active = false;
        controls.enabled = true;
        controls.update();
      }
    } else {
      controls.update();
    }

    city.update(env, dt, camera, controls.target);
    landmarks.update(env, dt, elapsed);
    life.update(env, dt, state, elapsed, camera, controls.target);
    ui.updateLabels(camera, controls.target);

    composer.render();
    frames += 1;
    window.__WUHU__.frames = frames;

    if (!booted && frames >= 3) {
      booted = true;
      setLoading(100, '江城已入画');
      loader.classList.add('is-done');
      window.setTimeout(() => {
        loader.style.display = 'none';
      }, 1500);
    }
  }

  frame();
}

let uiRef = null;
boot().catch((error) => {
  console.error('[WUHU] 初始化失败', error);
  if (loaderStep) loaderStep.textContent = `初始化失败：${error.message || error}`;
  if (loaderSub) loaderSub.textContent = '请确认浏览器支持 WebGL2，并通过本地服务访问页面';
});
