import { FunctionsHttpError } from '@supabase/supabase-js';
import { SendHorizontal } from 'lucide-react-native';
import { useQuery } from '@tanstack/react-query';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { PipoMark } from '../components/Pipo';
import { ErrorText, s } from '../components/ui';
import { useMe } from '../lib/auth';
import { errorMessage, supabase } from '../lib/supabase';
import { colors, radius, space } from '../theme';

type Turn = { role: 'user' | 'assistant'; content: string };
// Last turns sent: odd so it starts with a user turn; the server allows 12 at most (ask-policy).
const KEEP = 11;
const MAX_CHARS = 1500;
const LIMIT = 5; // shown only; the server enforces policy_question_limit() (0014)

class LimitError extends Error {}

async function ask(history: Turn[]): Promise<{ answer: string; remaining: number }> {
  const { data, error } = await supabase.functions.invoke('ask-policy', { body: { messages: history.slice(-KEEP) } });
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    const msg = body?.error ?? 'The assistant is unavailable right now. Please try again.';
    throw error.context.status === 429 && body?.remaining === 0 ? new LimitError(msg) : new Error(msg);
  }
  if (error) throw error;
  return data;
}

// Keyboard height while it is open. Android draws edge-to-edge (the window no longer shrinks for the keyboard),
// so the chat box is lifted by this much on both platforms.
function useKeyboardHeight() {
  const [h, setH] = useState(0);
  useEffect(() => {
    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(show, (e) => setH(e.endCoordinates.height));
    const b = Keyboard.addListener(hide, () => setH(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  return h;
}

// Questions used in the last hour (RLS: own rows), for the "left this hour" line before the first answer.
function useQuestionsLeft() {
  const me = useMe();
  return useQuery({
    queryKey: ['policy_questions', me.id],
    queryFn: async () => {
      const since = new Date(Date.now() - 3600_000).toISOString();
      const { count, error } = await supabase.from('policy_questions').select('id', { count: 'exact', head: true })
        .eq('employee_id', me.id).gt('asked_at', since);
      if (error) throw error;
      return Math.max(0, LIMIT - (count ?? 0));
    },
  });
}

// Policy bot: answers from HR's policy documents only (Edge Function ask-policy, table policies).
// Chat lives in memory; nothing is stored.
export default function PolicyBot() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const used = useQuestionsLeft();
  const keyboard = useKeyboardHeight();
  useEffect(() => { if (keyboard) scroll.current?.scrollToEnd({ animated: true }); }, [keyboard]);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => { if (used.data != null && left == null) setLeft(used.data); }, [used.data, left]);

  async function send() {
    const q = text.trim();
    if (!q || busy) return;
    const history: Turn[] = [...turns, { role: 'user', content: q }];
    setTurns(history);
    setText('');
    setError(null);
    setBusy(true);
    try {
      const { answer, remaining } = await ask(history);
      setTurns([...history, { role: 'assistant', content: answer }]);
      setLeft(remaining);
    } catch (e) {
      if (e instanceof LimitError) setLeft(0);
      // Drop the unanswered question so turns keep alternating; give the text back to retry.
      setTurns(turns);
      setText(q);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[s.screen, { paddingBottom: keyboard }]}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space.sm, gap: space.xs }}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled">
        {!turns.length && (
          <View style={{ alignItems: 'center', gap: space.xs, paddingVertical: space.lg }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' }}>
              <PipoMark size={40} />
            </View>
            <Text style={[s.h2, { marginBottom: 0 }]}>Hi, I'm Pipo</Text>
            <Text style={[s.body, s.muted, { textAlign: 'center' }]}>
              Ask me about leave, WFH or any company policy. I answer from HR's policy documents.
            </Text>
          </View>
        )}
        {turns.map((t, i) => {
          const me = t.role === 'user';
          return (
            <View key={i} style={{
              alignSelf: me ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: 12, borderRadius: radius.tile,
              backgroundColor: me ? colors.navy : colors.white, borderWidth: me ? 0 : 1, borderColor: colors.line,
            }}>
              <Text style={[s.body, me && { color: colors.white }]} selectable>{t.content}</Text>
            </View>
          );
        })}
        {busy && <ActivityIndicator color={colors.navy} style={{ alignSelf: 'flex-start', margin: space.xs }} />}
        <ErrorText>{error}</ErrorText>
      </ScrollView>
      {left != null && (
        <Text style={[s.body, s.muted, { fontSize: 12, textAlign: 'center', paddingTop: 6, backgroundColor: colors.white }]}>
          {left} of {LIMIT} questions left this hour
        </Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs, padding: space.sm, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.white }}>
        <TextInput value={text} onChangeText={setText} placeholder="Ask a policy question" placeholderTextColor={colors.placeholder}
          multiline maxLength={MAX_CHARS} accessibilityLabel="Policy question"
          style={[s.input, { flex: 1, maxHeight: 120, paddingVertical: 12 }]} />
        <Pressable onPress={send} disabled={busy || !text.trim()} accessibilityRole="button" accessibilityLabel="Send"
          style={{ width: 52, height: 52, borderRadius: radius.pill, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', opacity: busy || !text.trim() ? 0.4 : 1 }}>
          <SendHorizontal color={colors.white} size={22} />
        </Pressable>
      </View>
    </View>
  );
}
