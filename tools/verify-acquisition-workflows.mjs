import {chromium} from 'file:///E:/Code/morelord-gaming-web/node_modules/playwright/index.mjs';
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises';
const stamp = new Date().toISOString().slice(0, 10);
const url = process.env.FOUNDRY_TEST_URL || 'http://127.0.0.1:31400';
const status = await (await fetch(`${url}/api/status`)).json();
if (status.world !== 'dev1') throw Error('Dev1 must be loaded. No world switching is permitted.');
await mkdir('tmp', {recursive: true});
await mkdir('test/in-game-reports', {recursive: true});
const profile = await mkdtemp('tmp/acquisition-browser-');
const context = await chromium.launchPersistentContext(profile, {headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', viewport: {width: 1400, height: 1000}});
try {
  const page = context.pages()[0];
  await page.goto(`${url}/join`);
  await page.locator('[name=userId]').selectOption({label: 'Chuck'});
  await page.locator('button[name=join]').click();
  await page.waitForFunction(() => globalThis.game?.ready && globalThis.MorelordCore?.socket?.ready && game.modules.get('morelord-craftworks')?.api?.requestDeleriumSearch, null, {timeout: 60000});
  await page.exposeFunction('saveAcquisitionCapture', async (id, label) => {
    await page.locator(`#${id}`).screenshot({path: `test/in-game-reports/${stamp}-acquisition-${label}.png`});
  });
  await page.evaluate(() => {globalThis.captureAcquisition = (app, label) => globalThis.saveAcquisitionCapture(app.id, label);});
  const report = await page.evaluate(async () => {
    if (game.world.id !== 'dev1') throw Error('Dev1 required.');
    const {runChecks} = await import('/modules/morelord-core/scripts/testing/in-game.js');
    const {acquisitionWorkflowsCheck} = await import('/modules/morelord-craftworks/scripts/testing/acquisition-workflows.mjs');
    const results = await runChecks([acquisitionWorkflowsCheck]);
    return {world: game.world.id, foundry: game.version, system: game.system.version, results, ok: results.every(row => row.status === 'pass')};
  });
  await writeFile(`test/in-game-reports/${stamp}-acquisition-workflows.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  if (!report.ok) process.exitCode = 1;
} finally { await context.close(); }
