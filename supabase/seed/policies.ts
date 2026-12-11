// Loads HR policies into the policies table (0012 policy bot, 0013 policy centre).
// One .md or .txt file per policy in ./policies; the first "# " line is the title, else the file name.
// Optional header at the very top of a file:
//   ---
//   category: time_off        (time_off | money | conduct)
//   effective: 2026-12-01
//   ---
//   cd supabase/seed && npm run policies
// A changed body becomes a new version (the database keeps the old one); without `effective:` it takes today's date.
// The table is synced to the folder: a policy whose file is gone is deleted, so the bot never quotes a stale one.
import { readdirSync, readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Set ${name} in supabase/seed/.env`);
  return v;
}

const CATEGORIES = ['time_off', 'money', 'conduct'];
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD in IST

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const existing = await db.from('policies').select('slug, body, category, effective_date');
if (existing.error) throw existing.error;
const old = new Map(existing.data.map((p) => [p.slug, p]));

const dir = new URL('./policies/', import.meta.url);
const rows = readdirSync(dir)
  .filter((f) => /\.(md|txt)$/i.test(f) && f.toLowerCase() !== 'readme.md')
  .map((f) => {
    const raw = readFileSync(new URL(f, dir), 'utf8').replace(/\r\n/g, '\n').trim();
    const head = raw.match(/^---\n([\s\S]*?)\n---\n/);
    const meta = Object.fromEntries((head?.[1] ?? '').split('\n').map((l) => l.split(':').map((x) => x.trim())).filter((kv) => kv.length === 2));
    const body = (head ? raw.slice(head[0].length) : raw).trim();
    const slug = f.replace(/\.(md|txt)$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const title = body.match(/^#\s+(.+)$/m)?.[1].trim() ?? f.replace(/\.(md|txt)$/i, '');
    const prev = old.get(slug);
    const category = meta.category ?? prev?.category ?? 'conduct';
    if (!CATEGORIES.includes(category)) throw new Error(`${f}: category must be ${CATEGORIES.join(' / ')}`);
    if (meta.effective && !/^\d{4}-\d{2}-\d{2}$/.test(meta.effective)) throw new Error(`${f}: effective must be YYYY-MM-DD`);
    const effective_date = meta.effective ?? (prev && prev.body === body ? prev.effective_date : today);
    return { slug, title, body, category, effective_date };
  })
  .filter((r) => r.body);
if (!rows.length) throw new Error('No .md or .txt files in supabase/seed/policies/');

const up = await db.from('policies').upsert(rows);
if (up.error) throw up.error;
const del = await db.from('policies').delete().not('slug', 'in', `(${rows.map((r) => `"${r.slug}"`).join(',')})`);
if (del.error) throw del.error;
console.log(`Loaded ${rows.length} policies: ${rows.map((r) => `${r.title} (${r.category})`).join(', ')}`);
