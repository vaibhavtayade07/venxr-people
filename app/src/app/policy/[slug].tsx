import { router, Stack, useLocalSearchParams } from 'expo-router';
import { History, MessageCircleQuestion } from 'lucide-react-native';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PolicyText } from '../../components/PolicyText';
import { Card, Chip, ErrorText, Hero, Loading, Screen } from '../../components/ui';
import { dateLabel } from '../../lib/format';
import { useMarkPolicyRead, usePolicy, usePolicyVersions } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, space } from '../../theme';

const CAT = { time_off: 'Time off', money: 'Money', conduct: 'Conduct' } as const;
const fullDate = (d: string) => `${dateLabel(d)} ${d.slice(0, 4)}`;

// M6 policy reader (design "17 - Policy reader"). Opening it marks the current version read.
export default function PolicyReader() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const q = usePolicy(slug);
  const versions = usePolicyVersions(slug);
  const markRead = useMarkPolicyRead();
  const p = q.data;

  useEffect(() => {
    if (p) markRead.mutate(p.slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per loaded version
  }, [p?.slug, p?.version]);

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

      <Card><PolicyText body={p.body} /></Card>

      <Pressable onPress={() => router.push('/policy-bot')} accessibilityRole="button" style={st.ask}>
        <MessageCircleQuestion color={colors.link} size={18} />
        <Text style={st.askText}>Ask a question about this policy</Text>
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

const st = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: space.sm, paddingHorizontal: 4 },
  askText: { fontFamily: fonts.strong, fontSize: 14, color: colors.link },
  histHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  histTitle: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy },
  histRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  histV: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  histD: { fontFamily: fonts.body, fontSize: 13, color: colors.body2 },
});
