// Policy bot: answers employee questions from the HR policies table (0012) using Claude.
// The whole policy set goes in the prompt (small enough; no RAG) and is prompt-cached.
// Secrets: ANTHROPIC_API_KEY via `supabase secrets set`; never in the app.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') });

const MAX_TURNS = 12; // shortcut: history trimmed client-side and capped here, no per-user rate limit; add one if cost grows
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

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  // The user's own session: RLS decides what they can read (policies_select needs an employee row).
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
  const policyText = policies.map((p) => `<policy title="${p.title}">\n${p.body}\n</policy>`).join('\n\n');

  try {
    const res = await anthropic.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      output_config: { effort: 'low' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [
        { type: 'text', text: RULES },
        // Stable prefix (rules + policies sorted by slug) so repeat questions read from cache.
        { type: 'text', text: `<policies>\n${policyText}\n</policies>`, cache_control: { type: 'ephemeral', ttl: '1h' } },
      ],
      messages: messages.map((t) => ({ role: t.role, content: t.content.trim() })),
    });
    if (res.stop_reason === 'refusal') return json({ answer: "I can't help with that one. Please ask HR." });
    const answer = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
    return json({ answer: answer || 'Sorry, I could not answer that. Please try rephrasing.' });
  } catch (e) {
    console.error('ask-policy', e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e);
    const busy = e instanceof Anthropic.RateLimitError || (e instanceof Anthropic.APIError && e.status === 529);
    return json({ error: busy ? 'The assistant is busy. Please try again in a minute.' : 'The assistant is unavailable right now. Please try again.' }, 502);
  }
});
