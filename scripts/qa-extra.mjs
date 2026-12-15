import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.QA_URL || 'http://127.0.0.1:5173/';
const OUT = path.join(process.cwd(), 'artifacts', 'diag');
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--disable-gpu-sandbox', '--hide-scrollbars'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

const wait = (ms) => page.waitForTimeout(ms);
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 90000 });
await page.waitForFunction(() => window.__WUHU__ && window.__WUHU__.frames > 6, null, { timeout: 120000 });
await wait(1500);

async function env(e) {
  await page.evaluate((v) => {
    const w = window.__WUHU__;
    Object.assign(w.state, v);
    w.state.autoTime = false;
    w.state.autoTour = false;
    if (v.hour !== undefined) w.ui.syncTime(v.hour);
    w.ui.syncWeather();
    w.ui.syncSliders();
    w.ui.syncToggles();
  }, e);
  await wait(900);
}
async function cam(pos, target, { hidePanel = true } = {}) {
  await page.evaluate(({ pos, target, hidePanel }) => {
    const w = window.__WUHU__;
    w.ui.hideInfo();
    w.ui.setActiveChip('overview');
    if (hidePanel) w.ui.setPanelOpen(false);
    w.controls.dispatchEvent({ type: 'start' });
    w.camera.position.set(...pos);
    w.controls.target.set(...target);
    w.controls.update();
    if (w.camera.far < 130000) { w.camera.far = 130000; w.camera.updateProjectionMatrix(); }
  }, { pos, target, hidePanel });
  await wait(800);
}
async function shot(name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), timeout: 60000 });
  console.log('shot', name);
}

// 车流诊断：找一条中心城区较长走廊，沿路低空拍摄
const routeInfo = await page.evaluate(() => {
  const dbg = window.__WUHU__.life.debug.traffic;
  const out = [];
  for (const r of dbg.routes) {
    const p = r.path.points[Math.floor(r.path.points.length / 2)];
    if (Math.hypot(p.x - 1200, p.z - 1800) < 2200) out.push({ x: p.x, z: p.z, len: Math.round(r.path.length), lane: r.lane });
  }
  out.sort((a, b) => b.len - a.len);
  return out.slice(0, 6);
});
console.log('routes', JSON.stringify(routeInfo));
if (routeInfo.length) {
  const r = routeInfo[0];
  await env({ hour: 16.5, weather: 'sunny' });
  await cam([r.x + 60, 22, r.z + 95], [r.x, 4, r.z]);
  await shot('d01_traffic_low');
  await cam([r.x + 15, 55, r.z + 35], [r.x, 2, r.z]);
  await shot('d02_traffic_top');
}

// 镜湖俯视
await env({ hour: 15, weather: 'sunny' });
await cam([1363, 430, 3150], [1330, 0, 2400]);
await shot('d03_jinghu_top');
// 神山近景白天
await cam([4350 + 420, 150, -120 + 520], [4350, 40, -120]);
await shot('d04_shenshan_close');
await env({ hour: 21 });
await shot('d05_shenshan_close_night');
// 芜湖站站场平视
await cam([3050, 60, 700], [3040, 12, 480]);
await shot('d06_station_tracks');
// 广视角夜景 + 关泛光
await cam([4300, 9500, 15500], [2500, 0, -800]);
await env({ hour: 21, bloom: false });
await shot('d07_wide_night_nobloom');
await env({ hour: 21, bloom: true });
await shot('d08_wide_night_bloom');
// 中心城区夜间街道
await env({ hour: 21, weather: 'sunny' });
await cam([1500, 60, 2700], [900, 3, 2050]);
await shot('d09_core_night_low');

// 2 号线隧道口（地面段 → 地下段）
await env({ hour: 15, weather: 'sunny' });
await cam([3300, 62, 905], [3495, 8, 790]);
await shot('d10_line2_portal');
await cam([3520, 95, 1000], [3490, 8, 780]);
await shot('d10b_line2_portal2');
// 中江塔 + 临江桥
await cam([470, 120, 3010], [300, 12, 2800]);
await shot('d10c_zhongjiang_bridge');
// 芜湖站地下列车段与站房
await page.evaluate(() => window.__WUHU__.selectView('station'));
await wait(2200);
await shot('d11_station_view');
// 长江船只
await cam([-3100, 130, -2350], [-3600, 0, -2600]);
await shot('d12_yangtze_boats');
await env({ hour: 21 });
await shot('d13_yangtze_boats_night');

await writeFile(path.join(OUT, 'report.json'), JSON.stringify({ routes: routeInfo, errors }, null, 2));
console.log('errors', errors.length, errors.slice(0, 5));
await browser.close();
