// Super admin sets a person's sign-in password (from their profile in the app).
// The caller's JWT is checked, then their role is read from employees; only an active super_admin may proceed.
// The service-role key is provided by Supabase to Edge Functions; it never reaches the app.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MIN_LENGTH = 8;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await admin.auth.getUser(jwt);
  if (!auth.user) return json({ error: 'Please sign in again.' }, 401);

  const { data: caller } = await admin.from('employees').select('role, is_active').eq('id', auth.user.id).maybeSingle();
  if (!caller?.is_active || caller.role !== 'super_admin') {
    return json({ error: 'Only the super admin can set passwords.' }, 403);
  }

  const { employeeId, password } = await req.json().catch(() => ({}));
  if (typeof employeeId !== 'string' || typeof password !== 'string') return json({ error: 'Bad request.' }, 400);
  if (password.length < MIN_LENGTH) return json({ error: `Password must be at least ${MIN_LENGTH} characters.` }, 400);
  if (password.length > 72) return json({ error: 'Password must be at most 72 characters.' }, 400);

  const { data: target } = await admin.from('employees').select('id, email').eq('id', employeeId).maybeSingle();
  if (!target) return json({ error: 'No such employee.' }, 404);

  // employees.id references auth.users, so the auth user always exists; create it only as a fallback.
  const { error } = await admin.auth.admin.updateUserById(target.id, { password });
  if (error && /not found/i.test(error.message)) {
    const created = await admin.auth.admin.createUser({ id: target.id, email: target.email, password, email_confirm: true });
    if (created.error) return json({ error: created.error.message }, 500);
  } else if (error) {
    return json({ error: error.message }, 500);
  }
  return json({ ok: true });
});
