// Loads HR policies into the policies table for the policy bot (0012, ask-policy Edge Function).
// One .md or .txt file per policy in ./policies; the first "# " line is the title, else the file name.
//   cd supabase/seed && npm run policies
// The table is synced to the folder: a policy whose file is gone is deleted, so the bot never quotes a stale one.
import { readdirSync, readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Set ${name} in supabase/seed/.env`);
  return v;
}

const dir = new URL('./policies/', import.meta.url);
const rows = readdirSync(dir)
  .filter((f) => /\.(md|txt)$/i.test(f) && f.toLowerCase() !== 'readme.md')
  .map((f) => {
    const body = readFileSync(new URL(f, dir), 'utf8').trim();
    const slug = f.replace(/\.(md|txt)$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const title = body.match(/^#\s+(.+)$/m)?.[1].trim() ?? f.replace(/\.(md|txt)$/i, '');
    return { slug, title, body, updated_at: new Date().toISOString() };
  })
  .filter((r) => r.body);
if (!rows.length) throw new Error('No .md or .txt files in supabase/seed/policies/');

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const up = await db.from('policies').upsert(rows);
if (up.error) throw up.error;
const del = await db.from('policies').delete().not('slug', 'in', `(${rows.map((r) => `"${r.slug}"`).join(',')})`);
if (del.error) throw del.error;
console.log(`Loaded ${rows.length} policies: ${rows.map((r) => r.title).join(', ')}`);
