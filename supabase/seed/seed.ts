// Seeds employees (auth users + employees rows), reporting lines, the office and leave types.
// Re-running updates existing rows and never duplicates. Run on the PE's machine only:
//   cd supabase/seed && npm install && npm run seed
// Adding people later: `node --env-file=.env seed.ts employees.csv --people-only` touches only employees,
// leaving the office (the super-admin may have moved it in the app) and HR's leave-type edits alone.
// Uses the service-role key (bypasses RLS) — never ship it in the app or commit it.
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const ROLES = ['super_admin', 'admin', 'manager', 'employee'] as const;
// Design (10 Dec 2026): Casual, Sick and Earned share one 24-day "regular" pool (0007); per-type quota is
// unused for pooled types. Mental health: 2 a year, outside the pool, private (no reason stored).
const LEAVE_TYPES = [
  { name: 'Casual', yearly_quota: 24, pool: 'regular', is_private: false },
  { name: 'Sick', yearly_quota: 24, pool: 'regular', is_private: false },
  { name: 'Earned', yearly_quota: 24, pool: 'regular', is_private: false },
  { name: 'Mental health', yearly_quota: 2, pool: null, is_private: true },
];
// Starter badges (M4); HR can add more in the app. Inserted once by name; existing badges and HR's edits are left alone.
const STARTER_BADGES = [
  { name: 'Campaign Rocket', icon: 'rocket', description: 'Launched a client campaign or media plan ahead of schedule.' },
  { name: 'Data Wizard', icon: 'zap', description: 'Found an insight in data or AI output that changed a plan or saved budget.' },
  { name: 'Client Hero', icon: 'heart', description: 'Earned glowing client feedback or saved a tough account.' },
  { name: 'Big Idea', icon: 'lightbulb', description: 'A creative or product idea the team adopted.' },
  { name: 'Team Player', icon: 'users', description: 'Helped another team hit their deadline.' },
  { name: 'Deadline Crusher', icon: 'trophy', description: 'Delivered under pressure without dropping quality.' },
  { name: 'Star Performer', icon: 'star', description: 'A consistently great month or quarter.' },
  { name: 'Mentor', icon: 'users', description: 'Taught or onboarded teammates and interns.' },
  { name: 'Process Fixer', icon: 'zap', description: 'Automated or simplified a repetitive task.' },
  { name: 'Culture Champion', icon: 'heart', description: 'Organised events and kept team spirit up.' },
  { name: 'Rookie of the Month', icon: 'star', description: 'Best contribution from a newcomer or intern.' },
  { name: 'Customer Obsessed', icon: 'award', description: 'Went beyond the brief for a client.' },
];

type Row = {
  email: string; full_name: string; designation: string; department: string;
  manager_email: string; role: string; joined_on: string;
  gender?: string; // optional column; stored in employee_private (own + HR only), drives menstrual WFH
  birthday?: string; // optional column, MM-DD (no year); shown to colleagues on the day
};
const GENDERS = ['female', 'male', 'other'];

function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v || v.startsWith('<')) throw new Error(`Missing ${name} in supabase/seed/.env`);
  return v;
}

// shortcut: plain comma split, no quoted fields; use a CSV library if names ever contain commas.
function readCsv(path: string): Row[] {
  const [header, ...lines] = readFileSync(path, 'utf8').split(/\r?\n/).filter((l) => l.trim());
  const cols = header.split(',').map((c) => c.trim());
  return lines.map((line, i) => {
    const cells = line.split(',').map((c) => c.trim());
    if (cells.length !== cols.length) throw new Error(`Line ${i + 2}: expected ${cols.length} columns, got ${cells.length}`);
    const row = Object.fromEntries(cols.map((c, j) => [c, cells[j]])) as Row;
    row.email = row.email.toLowerCase();
    row.manager_email = row.manager_email.toLowerCase();
    if (row.gender !== undefined) row.gender = row.gender.toLowerCase();
    return row;
  });
}

// EMAIL_DOMAIN may list several domains, comma-separated (e.g. "venxr.tech,gmail.com" while testing).
function validate(rows: Row[], domains: string[]) {
  const emails = new Set<string>();
  for (const r of rows) {
    if (!domains.some((d) => r.email.endsWith(`@${d}`))) throw new Error(`${r.email}: not on @${domains.join(' / @')}`);
    if (!r.full_name) throw new Error(`${r.email}: full_name is empty`);
    if (!ROLES.includes(r.role as (typeof ROLES)[number])) throw new Error(`${r.email}: bad role "${r.role}"`);
    if (r.joined_on && Number.isNaN(Date.parse(r.joined_on))) throw new Error(`${r.email}: bad joined_on`);
    if (r.birthday && !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(r.birthday)) throw new Error(`${r.email}: birthday must be MM-DD or empty`);
    if (r.gender && !GENDERS.includes(r.gender)) throw new Error(`${r.email}: gender must be ${GENDERS.join('/')} or empty`);
    if (emails.has(r.email)) throw new Error(`${r.email}: duplicate`);
    emails.add(r.email);
  }
  for (const r of rows) {
    if (r.manager_email && !emails.has(r.manager_email)) throw new Error(`${r.email}: manager ${r.manager_email} not in CSV`);
    if (r.manager_email === r.email) throw new Error(`${r.email}: is their own manager`);
  }
}

async function main() {
  const csvPath = process.argv[2] ?? 'employees.csv';
  const domains = env('EMAIL_DOMAIN').toLowerCase().split(',').map((d) => d.trim()).filter(Boolean);
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const rows = readCsv(csvPath);
  validate(rows, domains);
  console.log(`Read ${rows.length} employees from ${csvPath}`);

  // Existing auth users by email (paginated).
  const ids = new Map<string, string>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) if (u.email) ids.set(u.email.toLowerCase(), u.id);
    if (data.users.length < 1000) break;
  }

  // Pass 1: auth users + employees rows (no manager yet).
  for (const r of rows) {
    let id = ids.get(r.email);
    if (!id) {
      const { data, error } = await db.auth.admin.createUser({ email: r.email, email_confirm: true });
      if (error) throw new Error(`${r.email}: ${error.message}`);
      id = data.user.id;
      ids.set(r.email, id);
    }
    const { error } = await db.from('employees').upsert({
      id, email: r.email, full_name: r.full_name,
      designation: r.designation || null, department: r.department || null,
      role: r.role, joined_on: r.joined_on || null, is_active: true,
      ...(r.birthday !== undefined ? { birthday: r.birthday || null } : {}),
    });
    if (error) throw new Error(`${r.email}: ${error.message}`);
  }

  // Pass 2: reporting lines (the DB trigger rejects cycles).
  for (const r of rows) {
    const { error } = await db.from('employees')
      .update({ manager_id: r.manager_email ? ids.get(r.manager_email) : null })
      .eq('id', ids.get(r.email)!);
    if (error) throw new Error(`${r.email}: ${error.message}`);
  }

  // Pass 3: private gender, only when the CSV has a gender column (empty cell clears it).
  for (const r of rows) {
    if (r.gender === undefined) continue;
    const id = ids.get(r.email)!;
    const { error } = r.gender
      ? await db.from('employee_private').upsert({ employee_id: id, gender: r.gender })
      : await db.from('employee_private').delete().eq('employee_id', id);
    if (error) throw new Error(`${r.email}: ${error.message}`);
  }

  if (process.argv.includes('--people-only')) {
    console.log(`Done: ${rows.length} employees (people only).`);
    return;
  }
  const lat = Number(env('OFFICE_LAT'));
  const lng = Number(env('OFFICE_LNG'));
  const radius = Number(process.env.OFFICE_RADIUS_M ?? 150);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error('OFFICE_LAT / OFFICE_LNG must be numbers');
  const office = await db.from('offices')
    .upsert({ name: env('OFFICE_NAME'), lat, lng, radius_m: radius }, { onConflict: 'name' });
  if (office.error) throw office.error;

  const lt = await db.from('leave_types').upsert(LEAVE_TYPES, { onConflict: 'name' });
  if (lt.error) throw lt.error;

  const bd = await db.from('badges').upsert(STARTER_BADGES, { onConflict: 'name', ignoreDuplicates: true });
  if (bd.error) throw bd.error;

  const teams = new Set(rows.map((r) => r.department)).size;
  console.log(`Done: ${rows.length} employees across ${teams} departments, office "${env('OFFICE_NAME')}" (${lat}, ${lng}, ${radius} m), ${LEAVE_TYPES.length} leave types.`);
}

main().catch((e) => {
  console.error('Seed failed:', e.message ?? e);
  process.exit(1);
});
