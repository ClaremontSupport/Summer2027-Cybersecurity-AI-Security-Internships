// Rebuilds README.md from infosecjobs.io's public list (https://infosecjobs.io/lists/<LIST>.json) once a day.
// No dependencies. State lives in data/jobs.json so a job that leaves the list is kept a few days, struck through
// and marked Closed, instead of vanishing. A failed or empty fetch changes nothing.
import { readFile, writeFile, rename } from 'node:fs/promises';

export const CLOSED_KEEP_DAYS = 5;
const DAY = 864e5;
const BASE = 'https://infosecjobs.io';
const JOB_URL = /^https:\/\/infosecjobs\.io\/jobs\/[a-z0-9-]{1,160}$/;
const SLUG = /^[a-z0-9-]{1,160}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Another season named in the title, with no summer: left off a summer list ("Spring 2027 Co-op").
const OTHER_SEASON = /\b(?:spring|fall|autumn|winter)\b/i;
const SUMMER = /\bsummer\b/i;

export const LISTS = Object.freeze({
  internships: {
    title: 'Summer 2027 Cybersecurity and AI Security Internships',
    intro:
      'Cybersecurity and AI security internships and co-ops for summer 2027, updated every day from [infosecjobs.io](https://infosecjobs.io/internships). Each link opens the job on infosecjobs.io with the employer’s own apply link. Newest first. A job that closes stays here struck through for a few days.',
    keep: j => !(OTHER_SEASON.test(j.title) && !SUMMER.test(j.title)),
    sibling: '[New Grad 2027 Cybersecurity and AI Security Jobs](https://github.com/infosecjobsio/New-Grad-2027-Cybersecurity-AI-Security)',
  },
  'new-grad': {
    title: 'New Grad 2027 Cybersecurity and AI Security Jobs',
    intro:
      'Cybersecurity and AI security jobs open to new grads and early career hires, updated every day from [infosecjobs.io](https://infosecjobs.io/entry-level/new-grad). Each link opens the job on infosecjobs.io with the employer’s own apply link. Newest first. A job that closes stays here struck through for a few days.',
    keep: () => true,
    sibling: '[Summer 2027 Cybersecurity and AI Security Internships](https://github.com/infosecjobsio/Summer2027-Cybersecurity-AI-Security-Internships)',
  },
});

/** Text safe inside a Markdown table cell: no markup, links, HTML or pipes survive. */
export function cell(v, max = 120) {
  const s = Array.from(String(v ?? '').normalize('NFKC').replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, max)
    .join('');
  return s.replace(/[\\`*_{}[\]()<>#+!|~^&@:]/g, c => `\\${c}`) || ' ';
}

/** The rows a fetched document gives, checked field by field; anything off is dropped. */
export function cleanRows(doc, keep = () => true) {
  const jobs = Array.isArray(doc?.jobs) ? doc.jobs.slice(0, 2000) : [];
  const out = [];
  for (const j of jobs) {
    if (!j || !SLUG.test(String(j.id)) || !JOB_URL.test(String(j.url)) || !j.url.endsWith(`/${j.id}`)) continue;
    if (typeof j.company !== 'string' || typeof j.title !== 'string' || !j.company.trim() || !j.title.trim()) continue;
    const row = { id: j.id, company: j.company, title: j.title, location: typeof j.location === 'string' ? j.location : '', url: j.url, posted: DATE.test(String(j.posted)) ? j.posted : null };
    if (keep(row)) out.push(row);
  }
  return out;
}

/** New state: open rows from today's list, rows that left it marked closed (kept CLOSED_KEEP_DAYS days). */
export function merge(prev, rows, today) {
  const open = new Map(rows.map(r => [r.id, r]));
  const out = rows.map(r => ({ ...r, closed: null }));
  for (const p of Array.isArray(prev) ? prev : []) {
    if (!p || open.has(p.id)) continue;
    const closed = p.closed && DATE.test(p.closed) ? p.closed : today;
    if (Date.parse(today) - Date.parse(closed) < CLOSED_KEEP_DAYS * DAY) out.push({ ...p, closed });
  }
  const t = r => (r.posted ? Date.parse(r.posted) : 0);
  return out.sort((a, b) => (Boolean(a.closed) - Boolean(b.closed)) || t(b) - t(a));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = d => (d && DATE.test(d) ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}` : ' ');

/**
 * A row's Apply link: the site's short job link (https://infosecjobs.io/j/<code>/gh), which adds the GitHub list
 * tags on the server, so no long tagged link shows anywhere. A job id without the six-character code keeps the
 * plain job page link.
 */
export function applyLink(r) {
  const code = /-([0-9a-f]{6})$/.exec(String(r?.id ?? ''))?.[1];
  return code ? `${BASE}/j/${code}/gh` : r.url;
}

/** The README: title, intro, the table. No totals anywhere. */
export function readme(list, state, today) {
  const L = LISTS[list];
  const lines = [
    `# ${L.title}`,
    '',
    L.intro,
    '',
    list === 'internships' ? `Looking for full-time jobs out of school? See ${L.sibling}.` : `Looking for internships? See ${L.sibling}.`,
    '',
    `Last updated ${day(today)}, ${today.slice(0, 4)}.`,
    '',
    '| Company | Job | Location | Apply | Date posted |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const r of state) {
    const job = r.closed ? `~~${cell(r.title, 200)}~~` : cell(r.title, 200);
    const apply = r.closed ? 'Closed' : `[Apply](${applyLink(r)})`;
    lines.push(`| ${cell(r.company)} | ${job} | ${cell(r.location)} | ${apply} | ${day(r.posted)} |`);
  }
  if (!state.length) lines.push('| No open jobs right now | | | | |');
  lines.push('', `Built from the public list at ${BASE}/lists/${list}.json.`, '');
  return lines.join('\n');
}

async function main() {
  const list = process.env.LIST;
  if (!Object.hasOwn(LISTS, list)) throw new Error('LIST must be internships or new-grad');
  const today = new Date().toISOString().slice(0, 10);
  const res = await fetch(`${BASE}/lists/${list}.json`, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`list fetch failed: ${res.status}`);
  const text = await res.text();
  if (text.length > 5e6) throw new Error('list too large');
  const rows = cleanRows(JSON.parse(text), LISTS[list].keep);
  let prev = [];
  try {
    prev = JSON.parse(await readFile('data/jobs.json', 'utf8'));
  } catch {}
  // An empty list after a full one is more likely a bad day upstream than every job closing at once.
  if (!rows.length && prev.filter(p => !p.closed).length > 5) return console.log('Empty list today; nothing changed.');
  const state = merge(prev, rows, today);
  await writeFile('data/jobs.json.tmp', `${JSON.stringify(state, null, 1)}\n`);
  await rename('data/jobs.json.tmp', 'data/jobs.json');
  await writeFile('README.md.tmp', readme(list, state, today));
  await rename('README.md.tmp', 'README.md');
  console.log('README rebuilt.');
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exitCode = 1; });
