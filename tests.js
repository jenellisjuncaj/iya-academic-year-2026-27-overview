'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const O = require('./overview.js');
let count = 0;
function test(name, fn) { fn(); count++; console.log('PASS ' + name); }
const source = (sections, credits = {}) => ({ dashboardData: { sections, currentSnapshot: 'test' }, sectionCredits: credits });
const row = (section, enrolled, capacity, extra = {}) => ({ section, course: 'ACAD 100 Example', enrolled, capacity, ...extra });
const term = { code: 20263 };
const course = (number, enrolled = 1, section = number) => ({ prefix: 'ACAD', number, title: 'Example', section, enrolled, capacity: 20 });

test('Cross-list context excluded and section deduplicated', () => {
  const r = O.normalize(source([row('1', 10, 20), row('1', 10, 20), row('1', 10, 20, { metrics: false })], { '1': 4 }), term);
  assert.equal(r.totals.enrollment, 10); assert.equal(r.totals.sections, 1); assert.equal(r.totals.sch, 40); assert.equal(r.excluded.length, 2);
});
test('Conflicting duplicate rejected', () => assert.throws(() => O.normalize(source([row('1', 10, 20), row('1', 11, 20)]), term), /Conflicting/));
test('Unknown enrollment is not zero; zero enrollment is valid', () => {
  const r = O.normalize(source([row('1', null, 20), row('2', 0, 20), row('3', undefined, 20)]), term);
  assert.equal(r.rows.length, 1); assert.equal(r.totals.enrollment, 0); assert.equal(r.totals.available, 20);
});
test('Cancelled, contextual, zero-capacity and outside-scope excluded', () => {
  const r = O.normalize(source([row('1', 2, 10, { note: 'Cancelled' }), row('2', 0, 0), row('3', 2, 10, { metrics: false }), row('4', 2, 10, { course: 'COMM 100 External' })]), term);
  assert.equal(r.rows.length, 0);
});
test('Fixed units and known zero count; unknown units remain omitted', () => {
  const r = O.normalize(source([row('1', 2, 10), row('2', 3, 10), row('3', 5, 10)], { '1': 4, '2': 0 }), term);
  assert.equal(r.totals.sch, 8); assert.equal(r.totals.omittedSections, 1); assert.equal(r.totals.omittedEnrollment, 5);
});
test('Annual identifiers retain same section number in different terms', () => {
  const fall = O.normalize(source([row('1', 2, 10)]), term), spring = O.normalize(source([row('1', 3, 30)]), { code: 20271 });
  assert.notEqual(fall.rows[0].id, spring.rows[0].id);
  const annual = O.combine({ fall, spring }); assert.equal(annual.sections, 2); assert.equal(annual.enrollment / annual.capacity, .125);
});
test('Missing semester blocks annual totals', () => assert.equal(O.combine({ fall: { rows: [] } }), null));
test('Course union separates absent semester from reported zero', () => {
  const r = O.courses({ fall: { rows: [course('100', 0)] } }); assert.equal(r[0].fall.enrollment, 0); assert.equal(r[0].spring, null);
});
// 475A/475B is an approved exception. Unrelated letter suffixes still stay distinct.
test('Unrelated letter suffixes stay distinct', () => assert.equal(O.courses({ fall: { rows: [course('475C'), course('475D')] } }).length, 2));
test('Senior Capstone combines Fall 475A and Spring 475B without changing source data', () => {
  const terms = { fall: { rows: [course('475A', 53)] }, spring: { rows: [course('475B', 50)] } };
  const before = JSON.stringify(terms), result = O.courses(terms);
  assert.equal(result.length, 1); assert.equal(result[0].number, '475A / 475B'); assert.match(result[0].title, /Senior Capstone/);
  assert.equal(result[0].fall.enrollment, 53); assert.equal(result[0].spring.enrollment, 50);
  assert.equal(result[0].fall.sections, 1); assert.equal(result[0].spring.sections, 1); assert.equal(JSON.stringify(terms), before);
});
test('ACAD 490 and 490x remain combined', () => {
  const result = O.courses({ fall: { rows: [course('490x', 12)] }, spring: { rows: [course('490', 2)] } });
  assert.equal(result.length, 1); assert.equal(result[0].number, '490'); assert.equal(result[0].fall.enrollment, 12); assert.equal(result[0].spring.enrollment, 2);
});
test('Overcapacity has zero available seats', () => {
  const r = O.normalize(source([row('1', 12, 10)]), term); assert.equal(r.totals.available, 0); assert.equal(r.totals.enrollment / r.totals.capacity, 1.2);
});
test('Unavailable, unverified, failed, stale and current dates distinguishable', () => {
  const now = Date.parse('2026-11-19T20:00:00Z');
  assert.equal(O.freshness(null, now).state, 'error'); assert.equal(O.freshness({ rows: [] }, now).state, 'warning');
  assert.equal(O.freshness({ rows: [], error: 'failed' }, now).state, 'error');
  assert.equal(O.freshness({ rows: [], snapshotAt: '2026-11-16T20:00:00Z' }, now).state, 'warning');
  assert.equal(O.freshness({ rows: [], snapshotAt: '2026-11-19T19:00:00Z' }, now).state, 'ok');
});
test('IDSN 599 has five topic rows and separate HTI section details', () => {
  const make = section => ({ prefix: 'IDSN', number: '599', title: 'Special Topics', section, enrolled: 2, capacity: 10 });
  const terms = { fall: { rows: ['34153', '34154'].map(make) }, spring: { rows: ['34090', '34102', '34150', '34152', '34153', '34154', '34155'].map(make) } };
  const before = JSON.stringify(terms), result = O.courses(terms);
  assert.equal(result.length, 5); assert.equal(result.reduce((n, c) => n + (c.fall?.sections || 0) + (c.spring?.sections || 0), 0), 9);
  assert.equal(result.reduce((n, c) => n + (c.fall?.enrollment || 0) + (c.spring?.enrollment || 0), 0), 18);
  const hti = result.find(c => c.title === 'HTI Lab Supervised Research');
  assert.deepEqual(hti.sectionDetails.map(r => r.section).sort(), ['34154', '34155']); assert.ok(hti.sectionDetails.every(r => !r.partner));
  const product = result.find(c => c.title.startsWith('Product Management'));
  assert.equal(product.fall.sections, 2); assert.equal(product.spring.sections, 1); assert.equal(product.sectionDetails.find(r => r.term === 'spring').partner, '');
  assert.equal(JSON.stringify(terms), before);
});
test('Unmapped IDSN 599 sections remain separate', () => {
  const rows = ['99901', '99902'].map(section => ({ prefix: 'IDSN', number: '599', title: 'Special Topics', section, enrolled: 0, capacity: 10 }));
  assert.equal(O.courses({ spring: { rows } }).length, 2);
});
const cache = JSON.parse(fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8'));
for (const [key, t] of Object.entries(cache.terms)) if (t.rows) test(key + ' cached totals and source reconciliation are consistent', () => {
  const actual = O.totals(t.rows);
  for (const metric of Object.keys(actual)) assert.equal(actual[metric], t.totals[metric]);
  const differences = ['enrollment', 'capacity', 'available', 'sections', 'sch'].filter(metric => Math.abs(actual[metric] - t.reference[metric]) > .000001);
  assert.deepEqual(differences, t.mismatches); assert.equal(new Set(t.rows.map(r => r.id)).size, t.rows.length);
});
const { refresh, snapshotDate } = require('./scripts/refresh-data.js');
test('Pacific source dates retain source timestamps', () => {
  assert.equal(snapshotDate('November 18, 2026 - 4:24 PM PT (PST) update'), '2026-11-19T00:24:00.000Z');
  assert.equal(snapshotDate('11/19/2026, 11:31:34 AM PST'), '2026-11-19T19:31:34.000Z'); assert.equal(snapshotDate('unknown'), null);
});
(async () => {
  const sources = { fall: { label: 'Fall', repo: 'fall' }, spring: { label: 'Spring', repo: 'spring' } };
  const failed = await refresh(cache, sources, async () => { throw Error('outage'); });
  for (const key of ['fall', 'spring']) { assert.equal(failed.terms[key].totals.enrollment, cache.terms[key].totals.enrollment); assert.ok(failed.terms[key].error); }
  console.log('PASS failed refresh retains saved snapshots'); count++;
  const partial = await refresh({ terms: {} }, sources, async s => { if (s.repo === 'fall') throw Error('missing'); return cache.terms.spring; });
  assert.equal(O.combine(partial.terms), null); assert.ok(partial.terms.spring.rows);
  console.log('PASS missing source blocks annual totals and preserves available semester'); count++;
  console.log(count + ' tests passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
