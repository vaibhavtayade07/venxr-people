// Policy bot: answers employee questions from the HR policies table (0012) using OpenAI.
// The whole policy set goes in the prompt (small enough; no RAG). It is the stable start of the prompt,
// so OpenAI's automatic prompt caching makes repeat questions cheaper.
// Each person may ask policy_question_limit() questions per hour, and the company policy_question_total_limit()
// in all (0014), counted in Postgres.
// Secrets (Supabase dashboard → Edge Functions → Secrets): OPENAI_API_KEY, optional OPENAI_MODEL. Never in the app.
import { createClient } from 'npm:@supabase/supabase-js@2';

const MODEL = Deno.env.get('OPENAI_MODEL') || 'gpt-4.1-mini';
const MAX_TURNS = 12; // history trimmed client-side and capped here
const MAX_CHARS = 1500;

const RULES = `You are the Venxr People HR policy assistant for Venxr employees.
Answer only from the company policies below. Quote or name the policy and section you used.
If the policies do not cover the question, say so plainly and suggest asking HR. Never guess numbers, dates or entitlements.
You cannot see anyone's leave balance, attendance or requests; for those, point to the Requests or Home tab in the app.
Keep answers short and plain: a few sentences or a short list. No markdown headings.`;

type Turn = { role: 'user' | 'assistant'; content: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function valid(m: unknown): m is Turn[] {
  return Array.isArray(m) && m.length > 0 && m.length <= MAX_TURNS && m.length % 2 === 1 &&
    m.every((t, i) => t && typeof t.content === 'string' && t.content.trim().length > 0 &&
      t.content.length <= MAX_CHARS && t.role === (i % 2 === 0 ? 'user' : 'assistant'));
}

const timeIst = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  // The user's own session: RLS and the limit function act as that person.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: auth } = await db.auth.getUser();
  if (!auth.user) return json({ error: 'Please sign in again.' }, 401);

  const { messages } = await req.json().catch(() => ({}));
  if (!valid(messages)) return json({ error: `Questions must be under ${MAX_CHARS} characters.` }, 400);

  const { data: policies, error } = await db.from('policies').select('title, body').order('slug');
  if (error) return json({ error: 'Could not load the policies. Please try again.' }, 500);
  if (!policies.length) return json({ error: 'No policies have been added yet. Please ask HR.' }, 503);

  const take = await db.rpc('take_policy_question')
    .single<{ allowed: boolean; question_id: number; remaining: number; retry_at: string | null; reason: 'hourly' | 'total' | null }>();
  if (take.error) return json({ error: 'Could not check your question limit. Please try again.' }, 500);
  if (!take.data.allowed) {
    return json({
      error: take.data.reason === 'total'
        ? 'The policy chat has used all its questions for now. Please read the Policies page or ask HR.'
        : `You've used your questions for this hour. You can ask again at ${timeIst(take.data.retry_at!)}.`,
      remaining: 0,
    }, 429);
  }

  const policyText = policies.map((p) => `<policy title="${p.title}">\n${p.body}\n</policy>`).join('\n\n');
  const giveBack = () => db.rpc('return_policy_question', { p_id: take.data.question_id });

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${Deno.env.get('OPENAI_API_KEY')}` },
      body: JSON.stringify({
        model: MODEL,
        max_completion_tokens: 800,
        messages: [
          { role: 'system', content: `${RULES}\n\n<policies>\n${policyText}\n</policies>` },
          ...messages.map((t) => ({ role: t.role, content: t.content.trim() })),
        ],
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      console.error('ask-policy openai', res.status, body?.error?.code, body?.error?.message);
      await giveBack();
      const noCredit = body?.error?.code === 'insufficient_quota';
      return json({
        error: noCredit ? 'The assistant has run out of credit. Please tell HR.'
          : res.status === 429 ? 'The assistant is busy. Please try again in a minute.'
          : 'The assistant is unavailable right now. Please try again.',
      }, 502);
    }
    const data = await res.json();
    const answer = String(data.choices?.[0]?.message?.content ?? '').trim();
    return json({ answer: answer || 'Sorry, I could not answer that. Please try rephrasing.', remaining: take.data.remaining });
  } catch (e) {
    console.error('ask-policy', e);
    await giveBack();
    return json({ error: 'The assistant is unavailable right now. Please try again.' }, 502);
  }
});
