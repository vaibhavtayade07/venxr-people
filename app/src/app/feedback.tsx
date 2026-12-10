import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, Chip, Empty, ErrorText, Field, H2, Loading, Screen, Section, Segmented, s as ui } from '../components/ui';
import { useMe } from '../lib/auth';
import { dateLabel } from '../lib/format';
import { useActiveEmployees, useFeedback, useGiveFeedback } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Feedback } from '../lib/types';
import { colors, fonts } from '../theme';

// Continuous feedback (M9 stretch): praise or a suggestion to any colleague, any time.
// RLS: giver, receiver, the receiver's manager line, HR.
export default function FeedbackScreen() {
  const me = useMe();
  const q = useFeedback();
  const [tab, setTab] = useState<'got' | 'gave' | 'team'>('got');
  const rows = q.data ?? [];
  const lists = {
    got: rows.filter((f) => f.to_id === me.id),
    gave: rows.filter((f) => f.from_id === me.id),
    team: rows.filter((f) => f.to_id !== me.id && f.from_id !== me.id),
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Give />
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'got', label: `Received · ${lists.got.length}` }, { value: 'gave', label: `Given · ${lists.gave.length}` },
        ...(lists.team.length ? [{ value: 'team' as const, label: `Team · ${lists.team.length}` }] : []),
      ]} />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
          !lists[tab].length ? <Empty text="Nothing here yet." /> :
          lists[tab].map((f, i) => <Item key={f.id} f={f} tab={tab} last={i === lists[tab].length - 1} />)}
      </View>
    </Screen>
  );
}

function Item({ f, tab, last }: { f: Feedback; tab: 'got' | 'gave' | 'team'; last: boolean }) {
  const line = tab === 'got' ? `From ${f.giver?.full_name}` : tab === 'gave' ? `To ${f.receiver?.full_name}` : `${f.giver?.full_name} → ${f.receiver?.full_name}`;
  return (
    <View style={[st.item, last && { borderBottomWidth: 0 }]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Chip label={f.kind === 'praise' ? 'Praise' : 'Suggestion'} tint={f.kind === 'praise' ? 'success' : 'info'} />
        <Text style={st.date}>{dateLabel(f.created_at.slice(0, 10))}</Text>
      </View>
      <Body>{f.text}</Body>
      <Body muted style={{ fontSize: 12 }}>{line}</Body>
    </View>
  );
}

function Give() {
  const me = useMe();
  const people = useActiveEmployees();
  const give = useGiveFeedback();
  const [search, setSearch] = useState('');
  const [to, setTo] = useState<{ id: string; name: string } | null>(null);
  const [kind, setKind] = useState<'praise' | 'suggestion'>('praise');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const matches = search.trim()
    ? (people.data ?? []).filter((p) => p.id !== me.id && p.full_name.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 5)
    : [];

  return (
    <Card>
      <H2>Give feedback</H2>
      {to ? (
        <View style={st.to}>
          <Body>To <Text style={{ fontFamily: fonts.strong }}>{to.name}</Text></Body>
          <Pressable onPress={() => setTo(null)} hitSlop={8} accessibilityRole="button"><Text style={st.link}>Change</Text></Pressable>
        </View>
      ) : (
        <>
          <Field label="Colleague" value={search} onChangeText={setSearch} placeholder="Type a name" />
          {matches.map((p) => (
            <Pressable key={p.id} style={st.match} accessibilityRole="button" onPress={() => { setTo({ id: p.id, name: p.full_name }); setSearch(''); }}>
              <Body>{p.full_name}</Body><Body muted style={{ fontSize: 12 }}>{p.department ?? ''}</Body>
            </Pressable>
          ))}
        </>
      )}
      <Segmented value={kind} onChange={setKind} options={[{ value: 'praise', label: 'Praise' }, { value: 'suggestion', label: 'Suggestion' }]} />
      <Field label="Feedback" value={text} onChangeText={(v) => { setText(v); setSent(false); }} multiline maxLength={1000}
        placeholder={kind === 'praise' ? 'What they did and why it mattered' : 'One thing that would help'} />
      <ErrorText>{error}</ErrorText>
      <Button label={sent ? 'Sent' : 'Send'} disabled={sent} loading={give.isPending} onPress={() => {
        setError(null);
        if (!to) return setError('Please pick a colleague.');
        if (!text.trim()) return setError('Please write your feedback.');
        give.mutate({ to: to.id, kind, text: text.trim() }, {
          onError: (e) => setError(errorMessage(e)), onSuccess: () => { setText(''); setSent(true); },
        });
      }} />
      <Body muted style={{ fontSize: 12, marginTop: 8 }}>They and their manager see it, with your name.</Body>
    </Card>
  );
}

const st = StyleSheet.create({
  item: { gap: 6, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.divider },
  date: { fontFamily: fonts.body, fontSize: 11, color: colors.grey },
  to: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  link: { fontFamily: fonts.strong, fontSize: 13, color: colors.link },
  match: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
});
