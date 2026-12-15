import * as THREE from 'three';
import { TIME_PRESETS, VIEWS } from './config.js';
import { formatHour, periodOf, clamp } from './utils.js';

const WEATHER_READOUT = { sunny: 'CLEAR · 晴', cloudy: 'CLOUDY · 多云', rain: 'RAIN · 雨', mist: 'MIST · 雾' };
const WEATHER_CLOCK = { sunny: '晴 · 能见度良好', cloudy: '多云 · 云层渐厚', rain: '雨 · 路面湿滑', mist: '雾 · 江面薄雾' };
const WEATHER_NAME = { sunny: '晴', cloudy: '多云', rain: '雨', mist: '雾' };

const $ = (id) => document.getElementById(id);

export function initUI({ state, landmarks, meta, lifeStats, cityCounts, handlers }) {
  const app = $('app');
  const panel = $('panel');
  const panelToggle = $('panel-toggle');
  const panelClose = $('panel-close');
  const labelsRoot = $('labels');
  const dock = $('dock');
  const toastEl = $('toast');
  const infoCard = $('info-card');

  const clockTime = $('clock-time');
  const periodName = $('period-name');
  const periodSub = $('period-sub');
  const clockWeather = $('clock-weather');
  const timeRange = $('time-range');
  const presetButtons = [...document.querySelectorAll('.preset-btn')];
  const autoTimeBtn = $('auto-time');
  const speedButtons = [...document.querySelectorAll('#time-speed button')];
  const weatherButtons = [...document.querySelectorAll('.weather-btn')];
  const weatherReadout = $('weather-readout');
  const trafficRange = $('traffic-range');
  const boatsRange = $('boats-range');
  const lampsRange = $('lamps-range');
  const trafficVal = $('traffic-val');
  const boatsVal = $('boats-val');
  const lampsVal = $('lamps-val');
  const trafficCount = $('traffic-count');
  const boatsCount = $('boats-count');
  const lampsState = $('lamps-state');
  const toggleLabels = $('toggle-labels');
  const toggleTour = $('toggle-tour');
  const toggleBloom = $('toggle-bloom');
  const btnOverview = $('btn-overview');
  const statusText = $('status-text');

  let selectedId = null;
  let toastTimer = 0;

  /* ----------------------------- 面板开合 ----------------------------- */

  function setPanelOpen(open) {
    panel.classList.toggle('is-closed', !open);
    app.classList.toggle('panel-closed', !open);
    panelToggle.setAttribute('aria-expanded', String(open));
  }
  const initiallyOpen = window.innerWidth > 1080;
  setPanelOpen(initiallyOpen);
  panelToggle.addEventListener('click', () => setPanelOpen(true));
  panelClose.addEventListener('click', () => setPanelOpen(false));

  /* ----------------------------- 时间 ----------------------------- */

  function syncTime(hour) {
    state.hour = ((hour % 24) + 24) % 24;
    const text = formatHour(state.hour);
    if (clockTime.textContent !== text) clockTime.textContent = text;
    const period = periodOf(state.hour);
    if (periodName.textContent !== period.name) periodName.textContent = period.name;
    if (periodSub.textContent !== period.sub) periodSub.textContent = period.sub;
    timeRange.value = String(state.hour);
    timeRange.style.setProperty('--p', `${(state.hour / 24) * 100}%`);
    let activePreset = null;
    for (const p of TIME_PRESETS) {
      if (Math.abs(state.hour - p.hour) < 0.045) activePreset = p.id;
    }
    for (const btn of presetButtons) btn.classList.toggle('is-active', btn.dataset.preset === activePreset);
    statusText.textContent = `实时渲染 · ${period.name} · ${WEATHER_NAME[state.weather] || '晴'}`;
  }

  timeRange.addEventListener('input', () => {
    const h = parseFloat(timeRange.value);
    if (state.autoTime) {
      state.autoTime = false;
      syncToggles();
    }
    syncTime(h);
  });
  for (const btn of presetButtons) {
    btn.addEventListener('click', () => {
      const preset = TIME_PRESETS.find((p) => p.id === btn.dataset.preset);
      if (!preset) return;
      state.hour = preset.hour;
      state.autoTime = false;
      syncTime(state.hour);
      syncToggles();
      showToast(`${preset.label} · ${preset.time} · ${preset.hint}`);
    });
  }
  autoTimeBtn.addEventListener('click', () => {
    state.autoTime = !state.autoTime;
    syncToggles();
    showToast(state.autoTime ? `时光流转 ${state.timeSpeed}× · 一昼夜约 ${Math.round(24 / (0.22 * state.timeSpeed))} 秒` : '时光已静止');
  });
  for (const btn of speedButtons) {
    btn.addEventListener('click', () => {
      state.timeSpeed = parseFloat(btn.dataset.speed);
      syncToggles();
      if (state.autoTime) showToast(`时光流速 ${state.timeSpeed}×`);
    });
  }

  /* ----------------------------- 天气 ----------------------------- */

  function syncWeather() {
    for (const btn of weatherButtons) btn.classList.toggle('is-active', btn.dataset.weather === state.weather);
    weatherReadout.textContent = WEATHER_READOUT[state.weather] || WEATHER_READOUT.sunny;
    clockWeather.textContent = WEATHER_CLOCK[state.weather] || WEATHER_CLOCK.sunny;
    syncTime(state.hour);
  }
  for (const btn of weatherButtons) {
    btn.addEventListener('click', () => {
      state.weather = btn.dataset.weather;
      syncWeather();
      showToast(`天气切换 · ${WEATHER_CLOCK[state.weather]}`);
    });
  }

  /* ----------------------------- 滑块 ----------------------------- */

  function paintRange(el) {
    const min = Number(el.min);
    const max = Number(el.max);
    const p = ((Number(el.value) - min) / (max - min)) * 100;
    el.style.setProperty('--p', `${p}%`);
  }

  function syncSliders() {
    const t = Math.round(state.traffic * 100);
    const b = Math.round(state.boats * 100);
    const l = Math.round(state.lamps * 100);
    trafficRange.value = String(t);
    boatsRange.value = String(b);
    lampsRange.value = String(l);
    trafficVal.textContent = `${t}%`;
    boatsVal.textContent = `${b}%`;
    lampsVal.textContent = `${l}%`;
    const activeCars = Math.round((lifeStats.vehicles * t) / 100);
    const activeBoats = Math.round((lifeStats.boats * b) / 100);
    trafficCount.textContent = `${activeCars} / ${lifeStats.vehicles} 辆`;
    boatsCount.textContent = `${activeBoats} / ${lifeStats.boats} 艘`;
    lampsState.textContent = l === 0 ? '灯火关闭' : l > 105 ? '华灯璀璨' : '随天色亮起';
    paintRange(trafficRange);
    paintRange(boatsRange);
    paintRange(lampsRange);
  }
  trafficRange.addEventListener('input', () => {
    state.traffic = Number(trafficRange.value) / 100;
    syncSliders();
  });
  boatsRange.addEventListener('input', () => {
    state.boats = Number(boatsRange.value) / 100;
    syncSliders();
  });
  lampsRange.addEventListener('input', () => {
    state.lamps = Number(lampsRange.value) / 100;
    syncSliders();
  });

  /* ----------------------------- 开关 ----------------------------- */

  function syncToggles() {
    autoTimeBtn.setAttribute('aria-checked', String(state.autoTime));
    for (const btn of speedButtons) btn.classList.toggle('is-active', Number(btn.dataset.speed) === state.timeSpeed);
    toggleLabels.classList.toggle('is-active', state.showLabels);
    toggleLabels.setAttribute('aria-pressed', String(state.showLabels));
    toggleTour.classList.toggle('is-active', state.autoTour);
    toggleTour.setAttribute('aria-pressed', String(state.autoTour));
    toggleBloom.classList.toggle('is-active', state.bloom);
    toggleBloom.setAttribute('aria-pressed', String(state.bloom));
  }
  toggleLabels.addEventListener('click', () => {
    state.showLabels = !state.showLabels;
    syncToggles();
    showToast(state.showLabels ? '地标标注已开启' : '地标标注已隐藏');
  });
  toggleTour.addEventListener('click', () => {
    state.autoTour = !state.autoTour;
    syncToggles();
    showToast(state.autoTour ? '镜头巡游开启 · 约 10 秒一站' : '镜头巡游结束');
  });
  toggleBloom.addEventListener('click', () => {
    state.bloom = !state.bloom;
    syncToggles();
    showToast(state.bloom ? '电影泛光已开启' : '电影泛光已关闭');
  });
  btnOverview.addEventListener('click', () => {
    state.autoTour = false;
    syncToggles();
    handlers.onSelectView('overview');
  });

  /* ----------------------------- Dock 与标注 ----------------------------- */

  const dockChips = [];
  const labels = new Map();

  function makeDockChip(id, index, name) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'dock-chip';
    chip.dataset.view = id;
    const i = document.createElement('i');
    i.textContent = index;
    const span = document.createElement('span');
    span.textContent = name;
    chip.append(i, span);
    chip.addEventListener('click', () => handlers.onSelectView(id));
    dock.appendChild(chip);
    dockChips.push(chip);
  }
  makeDockChip('overview', '00', VIEWS.overview.name);
  makeDockChip('all', '01', VIEWS.all.name);
  landmarks.forEach((item, idx) => {
    makeDockChip(item.id, String(idx + 2).padStart(2, '0'), item.name);
    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'map-label';
    label.dataset.id = item.id;
    const dot = document.createElement('span');
    dot.className = 'dot';
    const txt = document.createElement('span');
    txt.textContent = item.name;
    label.append(dot, txt);
    label.addEventListener('click', () => handlers.onSelectView(item.id));
    labelsRoot.appendChild(label);
    labels.set(item.id, label);
  });

  function setActiveChip(id) {
    for (const chip of dockChips) {
      const active = chip.dataset.view === id;
      chip.classList.toggle('is-active', active);
      if (active) {
        const left = chip.offsetLeft - dock.clientWidth / 2 + chip.offsetWidth / 2;
        dock.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
      }
    }
    for (const [lid, label] of labels) label.classList.toggle('is-active', lid === id);
  }

  /* ----------------------------- 信息卡 ----------------------------- */

  function showInfo(item) {
    if (!item) return;
    selectedId = item.id;
    $('info-cat').textContent = item.category;
    $('info-en').textContent = item.en;
    $('info-name').textContent = item.name;
    $('info-tagline').textContent = item.tagline;
    $('info-desc').textContent = item.desc;
    const facts = $('info-facts');
    facts.replaceChildren();
    for (const [label, value] of item.facts || []) {
      const wrap = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      wrap.append(dt, dd);
      facts.appendChild(wrap);
    }
    infoCard.classList.remove('is-hidden');
    setActiveChip(item.id);
  }

  function hideInfo() {
    infoCard.classList.add('is-hidden');
    for (const label of labels.values()) label.classList.remove('is-active');
    selectedId = null;
  }
  $('info-close').addEventListener('click', () => handlers.onInfoClose());

  function activateView(id, { showInfo: shouldShow = true } = {}) {
    state.activeView = id;
    if (id === 'overview' || id === 'all') {
      hideInfo();
      setActiveChip(id);
      return;
    }
    const item = landmarks.find((l) => l.id === id);
    if (!item) return;
    if (shouldShow) showInfo(item);
    else setActiveChip(id);
  }

  /* ----------------------------- 标注投影 ----------------------------- */

  const tmp = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpTo = new THREE.Vector3();

  function updateLabels(camera, target) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.getWorldDirection(tmpFwd);
    const camDist = camera.position.distanceTo(target);
    const panelCover = !panel.classList.contains('is-closed') && w > 980 ? 410 : 0;
    const compact = w <= 700;
    const margin = compact ? 18 : 44;
    const fontPx = w <= 980 ? 11.5 : 12.5;
    const nearLimit = Math.max(1150, camDist * 1.5 + 420);

    for (const el of labels.values()) {
      el.classList.add('is-hidden');
      el.classList.remove('is-visible');
    }
    if (!state.showLabels) return;

    const candidates = [];
    for (const item of landmarks) {
      const el = labels.get(item.id);
      if (!el) continue;
      tmpTo.copy(item.anchor).sub(camera.position);
      const dist = tmpTo.length();
      if (tmpTo.dot(tmpFwd) <= 5 || dist > nearLimit) continue;
      tmp.copy(item.anchor).project(camera);
      let px = (tmp.x * 0.5 + 0.5) * w;
      const py = (-tmp.y * 0.5 + 0.5) * h;
      if (py < 70 || py > h - 92) continue;
      const chars = [...item.name];
      const textW = chars.reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? fontPx * 1.06 : fontPx * 0.6), 0) + 34;
      const safeHalf = textW / 2 + 10;
      if (px < safeHalf || px > w - safeHalf) continue;
      if (px < margin || px > w - margin) {
        if (!compact) continue;
        px = clamp(px, safeHalf, w - safeHalf);
      }
      if (panelCover && px + textW / 2 > w - panelCover) continue;
      candidates.push({ item, el, px, py, textW });
    }
    // 选中的地标优先，其余按列表顺序，做简单的矩形碰撞避让
    candidates.sort((a, b) => (b.item.id === selectedId) - (a.item.id === selectedId));
    const placed = [];
    for (const c of candidates) {
      const textW = c.textW;
      const rect = { x0: c.px - textW / 2 - 4, x1: c.px + textW / 2 + 4, y0: c.py - 48, y1: c.py - 8 };
      const clash = placed.some((r) => !(rect.x1 < r.x0 || rect.x0 > r.x1 || rect.y1 < r.y0 || rect.y0 > r.y1));
      if (clash) continue;
      placed.push(rect);
      c.el.style.transform = `translate3d(${c.px.toFixed(1)}px, ${c.py.toFixed(1)}px, 0) translate(-50%, -145%)`;
      c.el.classList.remove('is-hidden');
      c.el.classList.add('is-visible');
    }
  }

  /* ----------------------------- Toast ----------------------------- */

  function showToast(message, duration = 2300) {
    toastEl.textContent = message;
    toastEl.classList.add('is-show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('is-show'), duration);
  }

  /* ----------------------------- 键盘 ----------------------------- */

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (e.code === 'Space' && !['INPUT', 'BUTTON', 'TEXTAREA', 'SELECT'].includes(tag)) {
      e.preventDefault();
      autoTimeBtn.click();
    }
  });

  /* ----------------------------- 统计数字 ----------------------------- */

  if (meta.stats.trafficCorridors) $('traffic-desc').textContent = `沿 ${meta.stats.trafficCorridors} 条真实街道与三座大桥行驶`;
  $('stat-buildings').textContent = meta.stats.buildings.toLocaleString('en-US');
  $('stat-roads').textContent = meta.stats.roadPieces.toLocaleString('en-US');
  $('stat-trees').textContent = cityCounts.trees.toLocaleString('en-US');

  // 初始化
  timeRange.value = String(state.hour);
  syncWeather();
  syncSliders();
  syncToggles();
  setActiveChip('overview');

  return {
    syncTime,
    syncWeather,
    syncSliders,
    syncToggles,
    activateView,
    showInfo,
    hideInfo,
    setActiveChip,
    updateLabels,
    showToast,
    setPanelOpen,
    getSelectedId: () => selectedId,
    isPanelOpen: () => !panel.classList.contains('is-closed'),
  };
}
