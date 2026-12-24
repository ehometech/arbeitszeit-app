import fs from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { step, finish } from './report.mjs';

const env = (file, id) => initializeTestEnvironment({ projectId: id, firestore: { host: '127.0.0.1', port: 8080, rules: fs.readFileSync(file, 'utf8') } });

const guard = await env('firebase/sync-guard.rules', 'demo-guard');
const base = { employees: [{ vn: 'T' }], entries: [{ ma: 0 }], baustellen: [{ name: 'P' }], arbeitsberichte: [], fotos: [], protokolle: [], dokumente: [] };
const seed = () => guard.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'arbeitszeit/firma1'), base));
const ref = doc(guard.unauthenticatedContext().firestore(), 'arbeitszeit/firma1');
const next = (rev, extra = {}) => ({ ...base, schemaVersion: 2, rev, ...extra });
await seed();
await step('guard: old app full overwrite is rejected', () => assertFails(setDoc(ref, { ...base, employees: [] })));
await step('guard: old app update without version is rejected', () => assertFails(updateDoc(ref, { entries: [{ ma: 9 }] })));
await step('guard: first versioned write is accepted', () => assertSucceeds(updateDoc(ref, next(1))));
await step('guard: second device with the same stale version is rejected', () => assertFails(updateDoc(ref, next(1, { entries: [{ ma: 1 }] }))));
await step('guard: emptying a filled list is rejected', () => assertFails(updateDoc(ref, next(2, { entries: [] }))));
await step('guard: draft-only update is accepted', () => assertSucceeds(updateDoc(ref, { berichtDraft: { a: 1 } })));
await step('guard: removing the single last record into the trash is accepted', () => assertSucceeds(updateDoc(ref, next(2, { baustellen: [], firma: { papierkorb: [{ id: 'x' }] } }))));
await step('guard: delete is rejected', () => assertFails(deleteDoc(ref)));

const t = await env('firebase/target.rules', 'demo-target');
await t.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  await setDoc(doc(db, 'companies/a/members/admin'), { role: 'admin' });
  await setDoc(doc(db, 'companies/a/members/u1'), { role: 'employee' });
  await setDoc(doc(db, 'companies/b/members/u9'), { role: 'admin' });
  await setDoc(doc(db, 'companies/a/entries/e1'), { uid: 'u1', version: 1 });
  await setDoc(doc(db, 'companies/a/entries/e2'), { uid: 'u2', version: 1 });
  await setDoc(doc(db, 'companies/a/employees/x2'), { uid: 'u2' });
});
const as = uid => (uid ? t.authenticatedContext(uid) : t.unauthenticatedContext()).firestore();
const e = (uid, id) => doc(as(uid), 'companies/a/entries/' + id);
await step('auth: signed-out read is rejected', () => assertFails(getDoc(e(null, 'e1'))));
await step('auth: employee reads own entry', () => assertSucceeds(getDoc(e('u1', 'e1'))));
await step('auth: employee cannot read a colleague entry', () => assertFails(getDoc(e('u1', 'e2'))));
await step('auth: employee cannot read colleague master data', () => assertFails(getDoc(doc(as('u1'), 'companies/a/employees/x2'))));
await step('auth: admin of another company is rejected', () => assertFails(getDoc(e('u9', 'e1'))));
await step('auth: stale version is rejected', () => assertFails(updateDoc(e('u1', 'e1'), { version: 1, note: 'x' })));
await step('auth: next version is accepted', () => assertSucceeds(updateDoc(e('u1', 'e1'), { version: 2, note: 'x' })));
await step('auth: hard delete is rejected even for admin', () => assertFails(deleteDoc(e('admin', 'e1'))));
await step('auth: audit log cannot be changed', async () => {
  await assertSucceeds(setDoc(doc(as('u1'), 'companies/a/auditLog/1'), { uid: 'u1' }));
  await assertFails(updateDoc(doc(as('admin'), 'companies/a/auditLog/1'), { uid: 'z' }));
});
const a = await env('firebase/auth-gate.rules', 'demo-gate');
await a.withSecurityRulesDisabled(async c => {
  await setDoc(doc(c.firestore(), 'arbeitszeit/firma1'), base);
  await setDoc(doc(c.firestore(), 'az_members/chef@test.de'), {});
});
const who = (email, verified = true) => doc(a.authenticatedContext('u-' + email, { email, email_verified: verified }).firestore(), 'arbeitszeit/firma1');
await step('login: signed out cannot read', () => assertFails(getDoc(doc(a.unauthenticatedContext().firestore(), 'arbeitszeit/firma1'))));
await step('login: unknown Google account cannot read or write', async () => { await assertFails(getDoc(who('x@test.de'))); await assertFails(updateDoc(who('x@test.de'), next(1))); });
await step('login: unverified address is rejected', () => assertFails(getDoc(who('chef@test.de', false))));
await step('login: member reads and writes a versioned change', async () => { await assertSucceeds(getDoc(who('chef@test.de'))); await assertSucceeds(updateDoc(who('chef@test.de'), next(1))); });
await step('login: write guard also binds members', () => assertFails(updateDoc(who('chef@test.de'), next(2, { entries: [] }))));
await step('login: nobody can add members from the app', () => assertFails(setDoc(doc(a.authenticatedContext('e', { email: 'x@test.de', email_verified: true }).firestore(), 'az_members/x@test.de'), {})));
finish('Security rules');
