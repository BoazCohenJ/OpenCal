// Takes the README and store screenshots from the web build, with the promo's demo data and clock.
//   node shots.js [baseUrl]
// Writes docs/screenshots/*.png (1170×2532) and metadata/android/en-US/images/phoneScreenshots/1-6.png (585×1266).
const path = require('path');
const puppeteer = require('puppeteer-core');
const { demoData } = require('./demo-data');
const { NOW, TIME_ZONE, shiftClock } = require('./clock');

const BASE = process.argv[2] ?? 'http://localhost:8082';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Clicks the last visible element with this label or text. */
const click = async (page, text) => {
  const found = await page.evaluate((t) => {
    const all = [...document.querySelectorAll('div, [aria-label]')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width && r.bottom > 0 && r.top < innerHeight && (el.getAttribute('aria-label') === t || el.textContent === t);
    });
    const el = all.pop();
    el?.click();
    return !!el;
  }, text);
  if (!found) throw new Error(`not found: ${text}`);
  await sleep(900);
};

// In the order the store shows them.
const SHOTS = [
  { name: 'month', steps: ['Month'] },
  { name: 'week', steps: ['Week'] },
  { name: 'day', steps: ['Day'] },
  { name: 'schedule', steps: ['Schedule'] },
  { name: 'event-editor', steps: ['Schedule', 'Design review', 'Edit'] },
  { name: 'month-dark', scheme: 'dark', steps: ['Month'] },
];

async function shoot(browser, { name, scheme = 'light', steps }, index) {
  for (const [scale, file] of [
    [3, path.join(ROOT, 'docs', 'screenshots', `${name}.png`)],
    [1.5, path.join(ROOT, 'metadata', 'android', 'en-US', 'images', 'phoneScreenshots', `${index + 1}.png`)],
  ]) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: scale, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
    await page.emulateTimezone(TIME_ZONE);
    await page.evaluateOnNewDocument(shiftClock, NOW - Date.now());
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.evaluate(({ cals, events, templates }) => {
      localStorage.setItem('calendar-app.calendars', JSON.stringify(cals));
      localStorage.setItem('calendar-app.events', JSON.stringify(events));
      localStorage.setItem('calendar-app.templates', JSON.stringify(templates));
      localStorage.setItem('calendar-app.settings', JSON.stringify({ themeMode: 'system' }));
    }, demoData(NOW));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => document.body.innerText.includes('Schedule'), { timeout: 60000 });
    await sleep(800);
    for (const step of steps) await click(page, step);
    await page.screenshot({ path: file });
    await context.close();
  }
  console.log('shot', name);
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: EDGE, headless: true, args: ['--hide-scrollbars'] });
  try {
    await Promise.all(SHOTS.map((shot, i) => shoot(browser, shot, i)));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
