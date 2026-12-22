import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const exe = [process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(p => fs.existsSync(p));
const browser = await chromium.launch({...(exe ? {executablePath:exe} : {}), headless:true,
  args:['--autoplay-policy=no-user-gesture-required']});
try {
  for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
    const page = await browser.newPage({viewport});
    const errors = []; page.on('pageerror',e => errors.push(e.message));
    await page.goto(process.env.ROOM_URL || 'http://localhost:4190',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => document.querySelector('#overview-feed-state')?.textContent.includes('live'),null,{timeout:30000});
    await page.locator('.layer-menu summary').click();
    await page.locator('[data-layer="person"]').uncheck();
    assert.equal(await page.locator('#map-points .person').first().isVisible(),false);
    await page.locator('[data-layer="person"]').check();
    await page.locator('.layer-menu summary').click();
    await page.locator('#map-follow').click();
    assert.equal(await page.locator('#map-follow').getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#map-follow-status').isVisible(),true);
    await page.locator('#map-reset').click();
    assert.equal(await page.locator('#map-follow').getAttribute('aria-pressed'),'false');
    await page.locator('#map-focus').click();
    assert.equal(await page.locator('#map-dialog').isVisible(),true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#map-dialog').open);
    await page.waitForFunction(() => !!document.querySelector('.workspace .map-panel'));
    assert.equal(await page.locator('.workspace .map-panel').count(),1);
    await page.locator('#map-viewport').focus(); await page.keyboard.press('+'); await page.keyboard.press('ArrowLeft');
    const section = page.locator(`[data-section="comms"]:visible`);
    await section.click();
    assert.equal(await section.getAttribute('aria-current'),'location');
    await page.locator('.nav [data-view="history"]').click();
    await page.locator('#history-type').selectOption('message');
    await page.locator('#history-latest').click();
    await page.locator('#source-details').click();
    assert.equal(await page.locator('#dialog').isVisible(),true);
    await page.locator('#dialog-close').click();
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS map layers, follow, expand, keyboard, section navigation, history and source details');
} finally { await browser.close(); }
