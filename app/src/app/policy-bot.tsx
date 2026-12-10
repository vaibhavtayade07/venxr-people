import { FunctionsHttpError } from '@supabase/supabase-js';
import { SendHorizontal } from 'lucide-react-native';
import { type ComponentRef, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { Empty, ErrorText, s } from '../components/ui';
import { errorMessage, supabase } from '../lib/supabase';
import { colors, radius, space } from '../theme';

type Turn = { role: 'user' | 'assistant'; content: string };
// Last turns sent: odd so it starts with a user turn; the server allows 12 at most (ask-policy).
const KEEP = 11;
const MAX_CHARS = 1500;

async function ask(history: Turn[]): Promise<string> {
  const { data, error } = await supabase.functions.invoke('ask-policy', { body: { messages: history.slice(-KEEP) } });
  if (error instanceof FunctionsHttpError) {
    const body = await error.context.json().catch(() => null);
    throw new Error(body?.error ?? 'The assistant is unavailable right now. Please try again.');
  }
  if (error) throw error;
  return data.answer;
}

// Policy bot: answers from HR's policy documents only (Edge Function ask-policy, table policies).
// Chat lives in memory; nothing is stored.
export default function PolicyBot() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  async function send() {
    const q = text.trim();
    if (!q || busy) return;
    const history: Turn[] = [...turns, { role: 'user', content: q }];
    setTurns(history);
    setText('');
    setError(null);
    setBusy(true);
    try {
      const answer = await ask(history);
      setTurns([...history, { role: 'assistant', content: answer }]);
    } catch (e) {
      // Drop the unanswered question so turns keep alternating; give the text back to retry.
      setTurns(turns);
      setText(q);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={100}>
      <ScrollView ref={scroll} contentContainerStyle={{ padding: space.sm, gap: space.xs }}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled">
        {!turns.length && <Empty text="Ask about leave, WFH or any company policy. Answers come from HR's policy documents." />}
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
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs, padding: space.sm, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.white }}>
        <TextInput value={text} onChangeText={setText} placeholder="Ask a policy question" placeholderTextColor={colors.placeholder}
          multiline maxLength={MAX_CHARS} accessibilityLabel="Policy question"
          style={[s.input, { flex: 1, maxHeight: 120, paddingVertical: 12 }]} />
        <Pressable onPress={send} disabled={busy || !text.trim()} accessibilityRole="button" accessibilityLabel="Send"
          style={{ width: 52, height: 52, borderRadius: radius.pill, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', opacity: busy || !text.trim() ? 0.4 : 1 }}>
          <SendHorizontal color={colors.white} size={22} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
