import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const exe = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p => fs.existsSync(p));
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), headless: true,
  args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  for (const viewport of [{width: 1280, height: 800}, {width: 390, height: 844}]) {
    const page = await browser.newPage({ viewport });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.ROOM_URL || 'http://localhost:4190', {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => document.querySelector('#overview-feed-state')?.textContent.includes('live'), null, {timeout: 30000});
    await page.waitForFunction(() => document.querySelector('#video-state')?.textContent === 'Live', null, {timeout: 30000});
    await page.waitForFunction(() => document.querySelector('#trend-window')?.textContent.includes('observed'), null, {timeout: 15000});
    assert.match(await page.locator('#altitude-chart').getAttribute('aria-label'), /Altitude/);
    assert.ok(Number(await page.locator('#battery-track').getAttribute('aria-valuenow')) >= 0);
    assert.match(await page.locator('#overview-drone-count').innerText(), /\d+ tracked/);
    assert.match(await page.locator('#overview-people-count').innerText(), /\d+ in room/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Horizontal page overflow');
    fs.mkdirSync('tmp', {recursive: true});
    await page.screenshot({path: `tmp/forma-console-${viewport.width}.png`});
    await page.locator('#overview-people').click();
    assert.equal(await page.locator('#people-tab').getAttribute('aria-selected'), 'true');
    await page.locator('#overview-aircraft').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'drone-select');
    await page.locator('#overview-history').click();
    assert.equal(await page.locator('#history-view').isVisible(), true);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log('PASS desktop and mobile overview, live values, navigation and layout');
} finally { await browser.close(); }
