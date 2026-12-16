import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLink, cell, cleanRows, merge, readme, LISTS, CLOSED_KEEP_DAYS } from '../scripts/update.mjs';

const row = (id, posted, extra = {}) => ({ id, company: `Co ${id}`, title: `Security Intern ${id}`, location: 'Remote', url: `https://infosecjobs.io/jobs/${id}`, posted, ...extra });

test('cells carry no markup, links, HTML or pipes', () => {
  assert.equal(cell('[x](https://evil.test) | <img src=x> **b**'), '\\[x\\]\\(https\\://evil.test\\) \\| \\<img src=x\\> \\*\\*b\\*\\*');
  assert.equal(cell('a\u200bb\nc'), 'a b c');
});

test('rows with an off-site or mismatched link, a bad id or a missing name are dropped', () => {
  const doc = { jobs: [row('ok-1', '2026-12-01'), row('x', null, { url: 'https://evil.test/jobs/x' }), row('y', null, { url: 'https://infosecjobs.io/jobs/z' }), row('BAD', null), row('n', null, { company: ' ' })] };
  assert.deepEqual(cleanRows(doc).map(r => r.id), ['ok-1']);
});

test('summer list drops another season unless summer is named', () => {
  const keep = LISTS.internships.keep;
  assert.equal(keep({ title: 'Spring 2027 Security Co-op' }), false);
  assert.equal(keep({ title: 'Summer or Fall 2027 Security Intern' }), true);
  assert.equal(keep({ title: 'Security Intern' }), true);
});

test('a job that leaves is struck through, kept a few days, then dropped', () => {
  const s1 = merge([], [row('a', '2026-12-01'), row('b', '2026-12-02')], '2026-12-05');
  assert.deepEqual(s1.map(r => r.id), ['b', 'a']);
  const s2 = merge(s1, [row('b', '2026-12-02')], '2026-12-06');
  assert.equal(s2.find(r => r.id === 'a').closed, '2026-12-06');
  assert.equal(s2.at(-1).id, 'a');
  const late = new Date(Date.parse('2026-12-06') + CLOSED_KEEP_DAYS * 864e5).toISOString().slice(0, 10);
  assert.equal(merge(s2, [row('b', '2026-12-02')], late).some(r => r.id === 'a'), false);
});

test('README has the table, a closed mark, and no totals or em dashes', () => {
  const md = readme('internships', merge([row('a', '2026-12-01', { closed: '2026-12-04' })], [row('b', '2026-12-02')], '2026-12-05'), '2026-12-05');
  assert.match(md, /^# Summer 2027 Cybersecurity and AI Security Internships$/m);
  assert.match(md, /\| Company \| Job \| Location \| Apply \| Date posted \|/);
  assert.match(md, /~~Security Intern a~~ .* \| Closed \|/);
  assert.doesNotMatch(md, /—/);
  assert.doesNotMatch(md, /\b\d+ (?:jobs|internships|openings|roles|listings)\b/i);
  for (const L of Object.values(LISTS)) assert.doesNotMatch(L.title, /,/);
});

test('apply links are the short GitHub list links, never long tagged ones', () => {
  assert.equal(applyLink({ id: 'soc-intern-at-acme-2c1abf', url: 'https://infosecjobs.io/jobs/soc-intern-at-acme-2c1abf' }), 'https://infosecjobs.io/j/2c1abf/gh');
  assert.equal(applyLink({ id: 'no-code-here', url: 'https://infosecjobs.io/jobs/no-code-here' }), 'https://infosecjobs.io/jobs/no-code-here');
});
