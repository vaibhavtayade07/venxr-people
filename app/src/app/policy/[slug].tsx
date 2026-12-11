import { router, Stack, useLocalSearchParams } from 'expo-router';
import { CheckCircle2, History, MessageCircleQuestion } from 'lucide-react-native';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { PolicyText } from '../../components/PolicyText';
import { Body, Button, Card, Chip, ErrorText, Hero, Loading, Screen } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { dateLabel } from '../../lib/format';
import { policyPdfUrl, useDirectory, useMarkPolicyRead, useMyPolicyReads, usePolicy, usePolicyReaders, usePolicyVersions } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, space, tints } from '../../theme';

const CAT = { time_off: 'Time off', money: 'Money', conduct: 'Conduct' } as const;
const fullDate = (d: string) => `${dateLabel(d)} ${d.slice(0, 4)}`;

// M6 policy reader (design "17 - Policy reader"). "I have read this policy" records the current version (M6.4);
// a new version asks again. HR sees who has and has not confirmed the current version.
export default function PolicyReader() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const me = useMe();
  const isHr = me.role === 'admin' || me.role === 'super_admin';
  const q = usePolicy(slug);
  const versions = usePolicyVersions(slug);
  const reads = useMyPolicyReads();
  const markRead = useMarkPolicyRead();
  const p = q.data;
  const readVersion = reads.data?.find((r) => r.slug === slug)?.version ?? 0;

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.error || !p) return <Screen><ErrorText>{q.error ? errorMessage(q.error) : 'Policy not found'}</ErrorText></Screen>;

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => { q.refetch(); versions.refetch(); }}
      hero={<Hero underHeader eyebrow={`${CAT[p.category]} · v${p.version}`} title={p.title} />}>
      <Stack.Screen options={{ title: '' }} />
      <View style={st.chips}>
        <Chip label={`Effective ${fullDate(p.effective_date)}`} tint="info" />
        {p.version > 1 && <Chip label="Updated" tint="warning" />}
      </View>

      {p.pdf_path && (
        <Button label="Open PDF" variant="secondary"
          onPress={() => policyPdfUrl(p.pdf_path!).then(Linking.openURL).catch((e) => Alert.alert('Could not open the PDF', errorMessage(e)))} />
      )}
      <Card><PolicyText body={p.body} /></Card>

      {readVersion >= p.version ? (
        <View style={st.done} accessible accessibilityLabel={`You confirmed reading version ${p.version}`}>
          <CheckCircle2 color={tints.success.fg} size={18} />
          <Text style={st.doneText}>You confirmed reading v{p.version}</Text>
        </View>
      ) : (
        <Button label="I have read this policy" onPress={() => markRead.mutate(p.slug)} loading={markRead.isPending} />
      )}
      {isHr && <Readers slug={p.slug} version={p.version} />}
      {isHr && <Button label="Edit policy" variant="secondary" onPress={() => router.push({ pathname: '/policy-edit', params: { slug: p.slug } })} />}

      <Pressable onPress={() => router.push('/policy-bot')} accessibilityRole="button" style={st.ask}>
        <MessageCircleQuestion color={colors.link} size={18} />
        <Text style={st.askText}>Ask Pipo about this policy</Text>
      </Pressable>

      <Card>
        <View style={st.histHead}>
          <History color={colors.navy} size={18} />
          <Text style={st.histTitle}>Version history</Text>
        </View>
        {(versions.data ?? []).map((v, i, all) => (
          <View key={v.version} style={[st.histRow, i === all.length - 1 && { borderBottomWidth: 0 }]}>
            <Text style={st.histV}>v{v.version}{v.version === p.version ? ' · current' : ''}</Text>
            <Text style={[st.histD, v.version === p.version && { fontFamily: fonts.strong, color: colors.navy }]}>{fullDate(v.effective_date)}</Text>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

// HR: confirmations of the current version, and who is still missing.
function Readers({ slug, version }: { slug: string; version: number }) {
  const readers = usePolicyReaders(slug, true);
  const people = useDirectory();
  if (!readers.data || !people.data) return null;
  const done = new Set(readers.data.filter((r) => r.version >= version).map((r) => r.employee_id));
  const missing = people.data.filter((e) => !done.has(e.id));
  return (
    <Card>
      <Text style={st.histTitle}>Read by {people.data.length - missing.length} of {people.data.length} · v{version}</Text>
      <Body muted>{missing.length ? `Not yet: ${missing.map((e) => e.full_name).join(', ')}` : 'Everyone has confirmed this version.'}</Body>
    </Card>
  );
}

const st = StyleSheet.create({
  done: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center', paddingVertical: space.sm },
  doneText: { fontFamily: fonts.strong, fontSize: 14, color: tints.success.fg },
  chips: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: space.sm, paddingHorizontal: 4 },
  askText: { fontFamily: fonts.strong, fontSize: 14, color: colors.link },
  histHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  histTitle: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy },
  histRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  histV: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  histD: { fontFamily: fonts.body, fontSize: 13, color: colors.body2 },
});
