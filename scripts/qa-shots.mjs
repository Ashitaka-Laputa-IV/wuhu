import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.QA_URL || 'http://127.0.0.1:5173/';
const OUT = path.join(process.cwd(), 'artifacts', 'shots');
await mkdir(OUT, { recursive: true });
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const headless = !process.argv.includes('--headed');

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless,
  args: process.env.QA_SWIFT
    ? ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--hide-scrollbars']
    : ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--disable-gpu-sandbox', '--hide-scrollbars'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

const wait = (ms) => page.waitForTimeout(ms);
async function load() {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__WUHU__ && window.__WUHU__.frames > 6, null, { timeout: 120000 });
  await wait(1900);
}
async function setEnv(env) {
  await page.evaluate((e) => {
    const w = window.__WUHU__;
    const s = w.state;
    if (e.hour !== undefined) s.hour = e.hour;
    if (e.weather) s.weather = e.weather;
    if (e.traffic !== undefined) s.traffic = e.traffic;
    if (e.boats !== undefined) s.boats = e.boats;
    if (e.lamps !== undefined) s.lamps = e.lamps;
    if (e.showLabels !== undefined) s.showLabels = e.showLabels;
    if (e.bloom !== undefined) s.bloom = e.bloom;
    s.autoTime = false;
    s.autoTour = false;
    w.ui.syncWeather();
    w.ui.syncTime(s.hour);
    w.ui.syncSliders();
    w.ui.syncToggles();
  }, env);
  await wait(env.weather ? 1500 : 650);
}
async function goView(id) {
  await page.evaluate((v) => window.__WUHU__.selectView(v), id);
  await wait(2200);
}
async function setCamera(pos, target) {
  await page.evaluate(({ pos, target }) => {
    const w = window.__WUHU__;
    w.state.autoTour = false;
    w.ui.hideInfo();
    w.ui.setActiveChip('overview');
    w.ui.setPanelOpen(false);
    w.ui.syncToggles();
    w.controls.dispatchEvent({ type: 'start' });
    w.camera.position.set(pos[0], pos[1], pos[2]);
    w.controls.target.set(target[0], target[1], target[2]);
    w.controls.update();
    if (w.camera.far < 130000) {
      w.camera.far = 130000;
      w.camera.updateProjectionMatrix();
    }
  }, { pos, target });
  await wait(700);
}
const shots = [];
async function shot(name) {
  if (only.length && !only.some((o) => name.includes(o))) return;
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file, timeout: 60000 });
  shots.push(name);
  console.log('shot', name);
}
async function stationCam(st, { height = 260, dist = 430, lateral = 170 } = {}) {
  // 视角从站点东南方看向站台与梁体
  await setCamera([st.x + dist * 0.45 + lateral, 150 + height, st.z + dist], [st.x, 14, st.z]);
}

try {
  await load();
  const meta = await page.evaluate(() => {
    const w = window.__WUHU__;
    return { stats: w.data.meta.stats, lines: w.data.meta.lines, stations: w.data.monorails.map((m) => ({ id: m.id, name: m.name, stations: m.stations })), counts: w.city.counts };
  });
  const line1 = meta.stations.find((m) => m.id === 'line1');
  const line2 = meta.stations.find((m) => m.id === 'line2');
  const stByName = (line, name) => line.stations.find((s) => s.n === name) || line.stations[0];

  // 1-5 核心全景 + 天气/时辰
  await shot('01_core_dusk');
  await setEnv({ hour: 21 });
  await shot('02_core_night');
  await setEnv({ hour: 18.6, weather: 'rain' });
  await shot('03_core_rain');
  await setEnv({ hour: 7.2, weather: 'mist' });
  await shot('04_core_mist');
  await setEnv({ hour: 12.5, weather: 'sunny' });
  await shot('05_core_noon');

  // 6-7 全域与夜景全域
  await setEnv({ hour: 18.17, weather: 'sunny' });
  await goView('all');
  await shot('06_all_dusk');
  await setEnv({ hour: 21 });
  await shot('07_all_night');

  // 8-26 地标逐一巡检（黄昏）
  await setEnv({ hour: 18.17 });
  const landmarks = ['zhongjiang', 'linjiang', 'yangtze-bridge', 'third-bridge', 'jiuzi', 'jinghu', 'zheshan', 'shenshan', 'zhongshan', 'station', 'ancient', 'fantawild', 'binjiang', 'stadium', 'church'];
  for (let i = 0; i < landmarks.length; i += 1) {
    const id = landmarks[i];
    await goView(id);
    await shot(`${String(8 + i).padStart(2, '0')}_${id.replace('-', '_')}`);
  }
  await goView('zhongjiang');
  await setEnv({ hour: 21 });
  await shot('23_zhongjiang_night');
  await goView('jiuzi');
  await shot('24_jiuzi_night');
  await goView('shenshan');
  await shot('25_shenshan_night');
  await goView('station');
  await shot('26_station_night');
  await setEnv({ hour: 18.17 });

  // 27-30 轨道 1 号线北/中/南段与 2 号线东段
  const stNorth = stByName(line1, '保顺路');
  await stationCam(stNorth, { height: 240, dist: 400 });
  await shot('27_line1_north');
  const stMid = stByName(line1, '鞍山路');
  await stationCam(stMid, { height: 200, dist: 360 });
  await shot('28_line1_mid');
  const stSouth = stByName(line1, '白马山');
  await stationCam(stSouth, { height: 220, dist: 380 });
  await shot('29_line1_south');
  const stEast = stByName(line2, '政务中心');
  await stationCam(stEast, { height: 200, dist: 380 });
  await shot('30_line2_east');
  const stTerm = stByName(line2, '万春湖路');
  await stationCam(stTerm, { height: 210, dist: 380 });
  await shot('30b_line2_terminus');
  const stShen = stByName(line2, '神山公园');
  await stationCam(stShen, { height: 190, dist: 350 });
  await shot('30c_line2_shenshan_station');

  // 31 地下段隧道口与地面站厅（芜湖站）
  const stUnder = line2.stations.find((s) => s.underground) || stByName(line2, '芜湖火车站');
  await setCamera([stUnder.x + 230, 190, stUnder.z + 380], [stUnder.x + 20, 8, stUnder.z]);
  await shot('31_line2_underground');

  // 32 神山公园山体与 2 号线高架
  const stSs = stByName(line2, '神山公园');
  await setCamera([4980, 330, 880], [4390, 24, -230]);
  await shot('32_line2_shenshan');

  // 33 芜湖站片区高位视角（检查站场、轻轨、建筑干扰）
  await setCamera([2948 + 620, 560, 305 + 880], [2948, 10, 300]);
  await shot('33_station_high');

  // 34 滨江公园与老海关高位视角（检查是否仍在水中）
  await setCamera([-120, 430, 2150], [-330, 8, 1620]);
  await shot('34_customs_check');

  // 35 临江桥—中江塔—青弋江口高位视角（检查船只是否在江面）
  await setCamera([760, 520, 3020], [120, 6, 2790]);
  await shot('35_confluence_check');

  // 36 1/2 号线站点近景（检查站台是否贴合梁体）
  const stJz = stByName(line1, '鸠兹广场');
  await setCamera([stJz.x + 110, 54, stJz.z + 190], [stJz.x, 15, stJz.z]);
  await shot('36_station_closeup');

  // 37 全域清晨（核对大面积山体/水系/线路）
  await setEnv({ hour: 8.0 });
  await goView('all');
  await shot('37_all_morning');

  // 40-41 广视角频闪与夜间整体检查
  await setEnv({ hour: 15.13, weather: 'sunny' });
  await setCamera([4300, 9500, 15500], [2500, 0, -800]);
  await shot('40_wide_afternoon');
  await setEnv({ hour: 21 });
  await shot('41_wide_night');

  // 42-46 路面车流、屋顶、船只与 2 号线隧道口检查
  await setEnv({ hour: 16.4, weather: 'sunny' });
  await setCamera([1431, 40, -261], [1371, 2, -356]);
  await shot('42_road_traffic');
  await setCamera([1386, 55, -321], [1371, 2, -356]);
  await shot('43_road_traffic_top');
  await setCamera([1600, 260, 2700], [900, 30, 1980]);
  await shot('44_rooftop_check');
  await setCamera([-3100, 130, -2350], [-3600, 0, -2600]);
  await shot('45_yangtze_boats');
  await setCamera([3230, 110, 980], [3495, 4, 850]);
  await shot('46_line2_portal');
  // 47-48 神山公园高位视角（复现用户反馈的闪烁机位，检查草地/山体 z-fighting 与阴影条纹）
  await setEnv({ hour: 18.17, weather: 'sunny' });
  await setCamera([4350, 620, 980], [4380, 10, -60]);
  await shot('47_shenshan_high');
  await setEnv({ hour: 21 });
  await shot('48_shenshan_high_night');

  // 38-39 移动端
  await setEnv({ hour: 18.17 });
  await page.setViewportSize({ width: 390, height: 844 });
  await wait(1200);
  await goView('overview');
  await shot('38_mobile_core');
  await page.evaluate(() => window.__WUHU__.ui.setPanelOpen(true));
  await wait(1600);
  await shot('39_mobile_panel');
  await page.evaluate(() => window.__WUHU__.ui.setPanelOpen(false));
  await page.setViewportSize({ width: 1440, height: 900 });
  await wait(900);

  const fps = await page.evaluate(async () => {
    let n = 0;
    const t0 = performance.now();
    await new Promise((res) => {
      const tick = () => {
        n += 1;
        if (performance.now() - t0 > 2000) res();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return (n / ((performance.now() - t0) / 1000)).toFixed(1);
  });
  await writeFile(path.join(OUT, 'report.json'), JSON.stringify({ meta, shots, errors, fps, finishedAt: new Date().toISOString() }, null, 2));
  console.log('DONE shots', shots.length, 'errors', errors.length, 'fps', fps);
  if (errors.length) console.log(errors.slice(0, 12).join('\n'));
} catch (e) {
  console.error('QA FAILED', e);
  await writeFile(path.join(OUT, 'report.json'), JSON.stringify({ meta: null, shots, errors, failure: String(e) }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
