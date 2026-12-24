// Runs the real index.html against the Firestore emulator (project demo-az). Never touches a real project.
import fs from 'node:fs';
import http from 'node:http';
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { step, finish } from './report.mjs';

let html = fs.readFileSync('index.html', 'utf8')
  .replaceAll('arbeitszeit-app-101d8', 'demo-az')
  .replace('var db=firebase.firestore();', "var db=firebase.firestore();db.useEmulator('127.0.0.1',8080);");
assert.ok(html.includes('useEmulator') && !html.includes('arbeitszeit-app-101d8'));

const env = await initializeTestEnvironment({ projectId: 'demo-az', firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync('firebase/sync-guard.rules', 'utf8').replace('allow read: if false;', 'allow read: if true;') } });
const cloud = () => { let d; return env.withSecurityRulesDisabled(async c => { d = (await getDoc(doc(c.firestore(), 'arbeitszeit/firma1'))).data(); }).then(() => d); };
const seedState = { APP_PIN: '9876', employees: [{ vn: 'Test', nl: 'Chef', rolle: 'Test', woche: 40, urlaub: 24, soll: 8, pin: '5555' }], entries: [], fotos: [],
  firma: { name: 'Testfirma' }, baustellen: [{ name: 'Testprojekt' }], timers: {}, protokolle: [],
  komponentenDB: { module: [], wr: [], speicher: [], zsk: [], material: [], wallbox: [], geschosse: [] }, arbeitsberichte: [], dokumente: [] };
await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'arbeitszeit/firma1'), seedState));

const today = new Date().toISOString().slice(0, 10);
const importFile = { recoveryMode: 'merge', employees: [{ vn: 'Anna', nl: 'Eins', rolle: 'Test' }], baustellen: [{ name: 'Importprojekt' }],
  entries: [{ ma: 0, dat: today, typ: 'arbeit', start: '08:00', end: '16:00', pause: 0, h: 8, ort: 'Importprojekt' }],
  arbeitsberichte: [{ id: 1, datum: today, baustelle: 'Importprojekt', mitarbeiterIds: [0], zeiten: [], status: 'entwurf' }] };

const browsers = { chromium: await chromium.launch(), webkit: await webkit.launch() };
const pageErrors = [];
const APP = 'http://localhost:5055/';
const server = http.createServer((q, res) => { if (q.url !== '/') { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); }).listen(5055);
async function device(engine, opts) {
  const context = await browsers[engine].newContext({ ...opts, acceptDownloads: true, serviceWorkers: 'block' });
  // Only non-loopback requests are intercepted: intercepting emulator traffic breaks its CORS preflight.
  await context.route(u => u.hostname !== '127.0.0.1' && u.hostname !== 'localhost', r => {
    const u = new URL(r.request().url());
    if (u.hostname === 'cdnjs.cloudflare.com' || (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/'))) return r.continue();
    return r.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'LÖSCHEN' : undefined));
  const log = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') log.push(m.text().slice(0, 120)); });
  await page.goto(APP);
  await page.waitForFunction(() => window.cloudSynced === true, null, { timeout: 30000 })
    .catch(async () => { throw new Error('no sync: ' + await page.evaluate(() => cloudConflict || String(window.firebaseReady)) + ' | ' + log.slice(0, 2).join(' | ').replace(/\n/g, ' ')); });
  return { context, page };
}
const count = p => p.evaluate(() => [employees.length, baustellen.length, entries.length, arbeitsberichte.length].join('/'));
async function importJson(page, data) {
  await page.setInputFiles('#importFile', { name: 'import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
  await page.click('text=Ausgewählte ergänzen');
  await page.waitForTimeout(2500);
}
async function download(page, script) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.evaluate(script)]);
  return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) };
}

let pc, iphone, android, backup;
await step('PC connects, loading does not write', async () => { pc = await device('chromium', { viewport: { width: 1280, height: 800 } }); assert.equal((await cloud()).rev, undefined); });
await step('import is stored in the cloud', async () => {
  await importJson(pc.page, importFile);
  const d = await cloud(); assert.deepEqual([d.employees.length, d.entries.length, d.rev], [2, 1, 1]);
});
await step('second import adds nothing', async () => { await importJson(pc.page, importFile); assert.equal(await count(pc.page), '2/2/1/1'); });
await step('PIN login works (employer)', async () => {
  await pc.page.evaluate(() => { loginTarget = { type: 'ag' }; pinBuffer = '9876'; checkLogin(); });
  assert.equal(await pc.page.evaluate(() => isAG()), true);
});
await step('iPhone (WebKit) receives the data without writing', async () => {
  iphone = await device('webkit', devices['iPhone 13']); assert.equal(await count(iphone.page), '2/2/1/1'); assert.equal((await cloud()).rev, 1);
});
await step('change on iPhone reaches the PC', async () => {
  await iphone.page.evaluate(async t => { entries.unshift({ ma: 0, dat: t, typ: 'arbeit', start: '07:00', end: '09:00', pause: 0, h: 2 }); await saveData(); }, today);
  await pc.page.waitForFunction(() => entries.length === 2, null, { timeout: 15000 });
});
await step('simultaneous edits never silently overwrite', async () => {
  android = await device('chromium', devices['Pixel 7']);
  await Promise.all([pc, android].map((d, i) => d.page.evaluate(async ([t, i]) => { entries.unshift({ ma: 0, dat: t, typ: 'arbeit', start: '1' + i + ':00', end: '1' + i + ':30', pause: 0, h: 0.5 }); return saveData(); }, [today, i])));
  await pc.page.waitForTimeout(3000);
  const saved = (await cloud()).entries.length;
  const blocked = await Promise.all([pc, android].map(d => d.page.evaluate(() => !!cloudConflict)));
  assert.ok(saved === 4 || (saved === 3 && blocked.some(Boolean)), `cloud=${saved} blocked=${blocked}`);
  return saved === 4 ? 'both saved' : 'one rejected, local copy kept';
});
await step('fresh session: delete goes to trash and can be restored', async () => {
  const d = await device('chromium', { viewport: { width: 1280, height: 800 } });
  await d.page.evaluate(() => { loginTarget = { type: 'ag' }; pinBuffer = '9876'; checkLogin(); });
  const before = await d.page.evaluate(() => entries.length);
  await d.page.evaluate(() => deleteEntry(0)); await d.page.waitForTimeout(2500);
  assert.equal((await cloud()).entries.length, before - 1);
  await d.page.evaluate(() => restoreTrash(firma.papierkorb[0].id)); await d.page.waitForTimeout(2500);
  assert.equal((await cloud()).entries.length, before);
  pc = d;
});
await step('deleting the only photo still syncs', async () => {
  await pc.page.evaluate(async () => { fotos.push({ url: 'https://example.invalid/t.jpg' }); await saveData(); }); await pc.page.waitForTimeout(2500);
  assert.equal((await cloud()).fotos.length, 1);
  await pc.page.evaluate(async () => { toTrash({ fotos: [fotos[0]] }, 'Testfoto'); fotos.splice(0, 1); await saveData(); }); await pc.page.waitForTimeout(2500);
  assert.equal((await cloud()).fotos.length, 0); assert.equal(await pc.page.evaluate(() => cloudConflict), '');
});
await step('full JSON export', async () => {
  const f = await download(pc.page, () => exportBackup()); backup = JSON.parse(f.data);
  const d = await cloud();
  for (const k of ['employees', 'entries', 'baustellen', 'arbeitsberichte', 'fotos', 'protokolle', 'dokumente']) assert.equal(backup[k].length, d[k].length, k);
});
await step('re-importing the export creates no duplicates', async () => { const c = await count(pc.page); await importJson(pc.page, { ...backup, recoveryMode: 'merge' }); assert.equal(await count(pc.page), c); });
await step('PDF export', async () => { const f = await download(pc.page, () => exportPDF()); assert.equal(f.data.subarray(0, 4).toString(), '%PDF'); return f.data.length + ' bytes'; });
await step('CSV export', async () => { const f = await download(pc.page, () => exportCSV()); assert.ok(f.data.toString().includes(';')); return f.data.length + ' bytes'; });
await step('Excel export (parts list)', async () => {
  const f = await download(pc.page, t => { protokolle.push({ id: 7, baustelle: 'Testprojekt', datum: new Date().toISOString().slice(0, 10), kunde: {}, material: [{ menge: 2, einheit: 'm', bez: 'Testkabel' }] }); stuecklisteXLSX(protokolle.length - 1); });
  assert.equal(f.data.subarray(0, 2).toString(), 'PK'); return f.name;
});
await step('device that never saw the data cannot empty the cloud', async () => {
  const before = (await cloud()).entries.length;
  await pc.page.evaluate(async () => { entries = []; employees = []; await saveData(); }); await pc.page.waitForTimeout(1500);
  assert.equal((await cloud()).entries.length, before);
});
await step('with login switched on: gate, unknown account blocked, member sees data', async () => {
  await env.cleanup();
  const gate = await initializeTestEnvironment({ projectId: 'demo-az', firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync('firebase/auth-gate.rules', 'utf8') } });
  await gate.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'az_members/chef@test.de'), {}));
  html = html.replace('var AUTH_REQUIRED=false;', 'var AUTH_REQUIRED=true;').replace("db.useEmulator('127.0.0.1',8080);", "db.useEmulator('127.0.0.1',8080);firebase.auth().useEmulator('http://127.0.0.1:9099');");
  const context = await browsers.chromium.newContext({ serviceWorkers: 'block' });
  await context.route(u => u.hostname !== '127.0.0.1' && u.hostname !== 'localhost', r => {
    const u = new URL(r.request().url());
    return u.hostname === 'cdnjs.cloudflare.com' || (u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/')) ? r.continue() : r.abort();
  });
  const page = await context.newPage(); page.on('pageerror', err => pageErrors.push(err.message));
  await page.goto(APP);
  await page.waitForSelector('#authGate', { state: 'visible', timeout: 30000 });
  const login = email => page.evaluate(e => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: e, email: e, email_verified: true }))).then(() => true), email);
  await login('x@test.de');
  await page.waitForSelector('text=nicht freigeschaltet', { timeout: 30000 });
  assert.equal(await page.evaluate(() => window.cloudSynced), false);
  await page.evaluate(() => firebase.auth().signOut());
  await login('chef@test.de');
  await page.waitForFunction(() => window.cloudSynced === true, null, { timeout: 30000 });
  await page.waitForSelector('#authGate', { state: 'hidden' });
});
await step('no script errors', async () => assert.deepEqual(pageErrors, []));
await Promise.all(Object.values(browsers).map(b => b.close()));
server.close();
finish('App against emulator');
