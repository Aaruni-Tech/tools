import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const root = new URL('../apps/teleprompter/', import.meta.url).pathname;
let cloud = { files: [
  { path: 'A/zulu.txt', text: 'First script.', number: 1, uploadedAt: 1, recorded: false },
  { path: 'Z/alpha.txt', text: 'Second script.', number: 2, uploadedAt: 2, recorded: false },
], settings: {} };
let resumeCloudSave;
let signalCloudSave;
const server = createServer(async (request, response) => {
  if (request.url === '/api/library') {
    response.setHeader('Content-Type', 'application/json');
    if (request.method === 'PUT') {
      let body = '';
      for await (const part of request) body += part;
      if (signalCloudSave) {
        const signal = signalCloudSave;
        signalCloudSave = undefined;
        await new Promise(resolve => { resumeCloudSave = resolve; signal(); });
      }
      cloud = JSON.parse(body);
      response.end(JSON.stringify({ saved: true }));
    } else response.end(JSON.stringify(cloud));
    return;
  }
  const path = join(root, request.url === '/' ? 'index.html' : decodeURIComponent(request.url).replace(/^\//, ''));
  try {
    const data = await readFile(path);
    const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.webmanifest') ? 'application/manifest+json' : path.endsWith('.png') ? 'image/png' : path.endsWith('.svg') ? 'image/svg+xml' : path.endsWith('.css') ? 'text/css' : 'text/html';
    response.writeHead(200, { 'Content-Type': type });
    response.end(data);
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ headless: true, args: ['--mute-audio'] });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(url);
  const manifest = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
  if (manifest.display !== 'standalone' || manifest.icons.length < 2) throw new Error('PWA manifest incomplete');
  await page.evaluate(async () => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.locator('#settings-button').click();
  if (!(await page.locator('#install-app').isVisible())) throw new Error('Install action missing');
  await page.locator('#close-settings').click();
  await page.locator('#files-button').click();
  const fileRows = page.locator('#tree .file-select');
  const sortAcceptsSpace = await page.locator('#file-sort').evaluate(select => {
    select.focus();
    return select.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }));
  });
  if (!sortAcceptsSpace) throw new Error('Playback intercepted the sort selector keyboard shortcut');
  await fileRows.nth(1).waitFor();
  for (const [sort, expected] of [['name', 'Z/alpha.txt'], ['number', 'A/zulu.txt'], ['newest', 'Z/alpha.txt']]) {
    await page.locator('#file-sort').selectOption(sort);
    if (await fileRows.first().getAttribute('data-path') !== expected) throw new Error('Queue did not sort across folders by '+sort);
  }
  const cloudSaveStarted = new Promise(resolve => { signalCloudSave = resolve; });
  await page.getByRole('button', { name: 'Actions for file alpha.txt' }).click();
  await page.getByRole('menuitem', { name: 'Mark recorded', exact: true }).click();
  await page.getByRole('heading', { name: 'Recorded (1)', exact: true }).waitFor({ timeout: 1800 });
  await cloudSaveStarted;
  resumeCloudSave?.();
  await page.waitForFunction(() => localStorage.getItem('teleprompter-cloud-dirty') === null);
  await page.getByRole('button', { name: 'Actions for file alpha.txt' }).click();
  await page.getByRole('menuitem', { name: 'Mark as to record', exact: true }).click();
  await page.getByRole('heading', { name: 'To record (2)', exact: true }).waitFor();
  await page.waitForFunction(() => localStorage.getItem('teleprompter-cloud-dirty') === null);
  await page.locator('#files-button').click();
  await page.locator('#file').setInputFiles({ name: 'offline-script.txt', mimeType: 'text/plain', buffer: Buffer.from('Offline reading works.') });
  await page.locator('#tree button[data-path="offline-script.txt"]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => localStorage.getItem('teleprompter-cloud-dirty') === null);
  if (cloud.files.find(file => file.path === 'offline-script.txt')?.path !== 'offline-script.txt') throw new Error('Online save failed');
  await context.setOffline(true);
  await page.reload();
  await page.locator('#files-button').click();
  await page.locator('#tree button[data-path="offline-script.txt"]').click();
  if (!(await page.locator('#script').textContent()).includes('Offline reading works.')) throw new Error('Offline library unavailable');
  await page.locator('#files-button').click();
  await page.getByRole('button', { name: 'Actions for file offline-script.txt' }).click();
  await page.getByRole('menuitem', { name: 'Edit text' }).click();
  await page.locator('#edit-text').fill('Edited while offline.');
  await page.locator('#edit-form button[type=submit]').click();
  await page.locator('#edit-dialog').waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('#files-button').click();
  await page.locator('#tree button[data-path="offline-script.txt"]').click();
  if (!(await page.locator('#script').textContent()).includes('Edited while offline.')) throw new Error('Offline edit was lost');
  await context.setOffline(false);
  await page.waitForFunction(() => localStorage.getItem('teleprompter-cloud-dirty') === null);
  if (cloud.files.find(file => file.path === 'offline-script.txt')?.text !== 'Edited while offline.') throw new Error('Offline edit did not sync');
  const scriptNumber = cloud.files.find(file => file.path === 'offline-script.txt')?.number;
  if (!Number.isSafeInteger(scriptNumber) || scriptNumber < 1) throw new Error('Script number did not sync');
  await page.locator('#files-button').click();
  await page.getByRole('button', { name: 'Actions for file offline-script.txt' }).click();
  await page.getByRole('menuitem', { name: 'Mark recorded', exact: true }).click();
  await page.getByRole('heading', { name: 'Recorded (1)', exact: true }).waitFor();
  await page.waitForFunction(() => localStorage.getItem('teleprompter-cloud-dirty') === null);
  if (cloud.files.find(file => file.path === 'offline-script.txt')?.recorded !== true) throw new Error('Recorded status did not sync');
  const secondContext = await browser.newContext();
  const secondPage = await secondContext.newPage();
  await secondPage.goto(url);
  await secondPage.locator('#files-button').click();
  await secondPage.getByRole('heading', { name: 'Recorded (1)', exact: true }).waitFor();
  await secondPage.getByRole('button', { name: new RegExp('^0*' + scriptNumber + ' · offline-script') }).waitFor();
  await secondContext.close();
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('Mobile overflow');
  console.log('PWA install metadata, offline launch, local editing, reconnect sync, and mobile layout passed');
  await context.close();
} finally {
  resumeCloudSave?.();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
