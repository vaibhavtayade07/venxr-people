import { router, Stack } from 'expo-router';
import { AlertTriangle, CalendarDays, ChevronRight, FileText, Laptop, Lock, Receipt, Search, ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Chip, Empty, ErrorText, Hero, IconTile, Loading, Screen, s as ui } from '../components/ui';
import { useMe } from '../lib/auth';
import { dateLabel } from '../lib/format';
import { useMyPolicyReads, usePolicies } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Policy, PolicyCategory } from '../lib/types';
import { colors, fonts, radius, space, tints } from '../theme';

type Row = Omit<Policy, 'body'>;
const CATS: { value: 'all' | PolicyCategory; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'time_off', label: 'Time off' }, { value: 'money', label: 'Money' }, { value: 'conduct', label: 'Conduct' },
];

// Icon by what the policy is about; falls back to a document.
function iconFor(p: Row): { icon: typeof FileText; tint: keyof typeof tints } {
  const t = p.title.toLowerCase();
  if (t.includes('home') || t.includes('wfh')) return { icon: Laptop, tint: 'info' };
  if (t.includes('holiday')) return { icon: CalendarDays, tint: 'rose' };
  if (t.includes('leave')) return { icon: CalendarDays, tint: 'leave' };
  if (p.category === 'money') return { icon: Receipt, tint: 'danger' };
  if (t.includes('privacy') || t.includes('data')) return { icon: Lock, tint: 'leave' };
  if (p.category === 'conduct') return { icon: ShieldCheck, tint: 'success' };
  return { icon: FileText, tint: 'neutral' };
}

// M6 policy centre (design "16 - Policy centre"): search, category chips, New/Read per person.
export default function Policies() {
  const me = useMe();
  const q = usePolicies();
  const reads = useMyPolicyReads();
  const [cat, setCat] = useState<'all' | PolicyCategory>('all');
  const [search, setSearch] = useState('');
  const rows = q.data ?? [];
  const readVersion = new Map((reads.data ?? []).map((r) => [r.slug, r.version]));
  const isNew = (p: Row) => (readVersion.get(p.slug) ?? 0) < p.version;
  const unread = rows.filter(isNew);
  const shown = rows.filter((p) => (cat === 'all' || p.category === cat) && p.title.toLowerCase().includes(search.trim().toLowerCase()));
  const groups = [
    { title: 'Time off', items: shown.filter((p) => p.category === 'time_off') },
    { title: 'Money and conduct', items: shown.filter((p) => p.category !== 'time_off') },
  ].filter((g) => g.items.length);

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => { q.refetch(); reads.refetch(); }}
      hero={<Hero underHeader eyebrow="HR documents" title="Policies" />}>
      <Stack.Screen options={{ title: '' }} />
      <View style={st.search}>
        <Search color={colors.muted} size={18} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search policies" placeholderTextColor={colors.placeholder}
          style={st.searchInput} accessibilityLabel="Search policies" />
      </View>

      <View style={st.chips} accessibilityRole="radiogroup">
        {CATS.map((c) => {
          const on = c.value === cat;
          const n = c.value === 'all' ? rows.length : rows.filter((p) => p.category === c.value).length;
          return (
            <Pressable key={c.value} onPress={() => setCat(c.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}
              style={[st.chip, on && st.chipOn]}>
              <Text style={[st.chipText, on && { color: colors.white }]}>{c.value === 'all' ? `All · ${n}` : c.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {(me.role === 'admin' || me.role === 'super_admin') && <Button label="Add policy" onPress={() => router.push('/policy-edit')} />}

      {unread.length > 0 && (
        <Pressable onPress={() => router.push(`/policy/${unread[0].slug}`)} accessibilityRole="button" style={st.banner}>
          <AlertTriangle color={tints.warning.fg} size={18} />
          <Text style={st.bannerText}>
            <Text style={{ fontFamily: fonts.strong }}>{unread.length} to read. </Text>
            {unread[0].title}{unread[0].version > 1 ? ` v${unread[0].version} changed on ${dateLabel(unread[0].effective_date)}.` : ' is new.'}
          </Text>
          <ChevronRight color={tints.warning.fg} size={18} />
        </Pressable>
      )}

      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
        !groups.length ? <Empty text={rows.length ? 'No policy matches.' : 'HR has not added any policies yet.'} /> :
        groups.map((g) => (
          <View key={g.title}>
            <Text style={st.group}>{g.title}</Text>
            <View style={[ui.card, { paddingVertical: 4 }]}>
              {g.items.map((p, i) => {
                const { icon, tint } = iconFor(p);
                return (
                  <Pressable key={p.slug} onPress={() => router.push(`/policy/${p.slug}`)} accessibilityRole="button"
                    style={({ pressed }) => [st.row, i === g.items.length - 1 && { borderBottomWidth: 0 }, pressed && { opacity: 0.6 }]}>
                    <IconTile icon={icon} tint={tint} size={40} />
                    <View style={{ flex: 1 }}>
                      <Text style={st.title}>{p.title}</Text>
                      <Text style={st.sub}>v{p.version} · effective {dateLabel(p.effective_date)} {p.effective_date.slice(0, 4)}</Text>
                    </View>
                    {isNew(p) ? <Chip label="New" tint="warning" /> : <Chip label="Read" tint="success" />}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
    </Screen>
  );
}

const st = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.white, borderRadius: radius.input, borderWidth: 1.5, borderColor: colors.periwinkle, paddingHorizontal: 14 },
  searchInput: { flex: 1, paddingVertical: 12, fontFamily: fonts.body, fontSize: 14, color: colors.graphite },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, marginBottom: 12 },
  chip: { borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { fontFamily: fonts.strong, fontSize: 13, color: colors.navy },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: tints.warning.bg, borderRadius: radius.tile, padding: 14, marginBottom: 4 },
  bannerText: { flex: 1, fontFamily: fonts.body, fontSize: 13, color: tints.warning.fg },
  group: { fontFamily: fonts.heading, fontSize: 16, color: colors.navy, marginTop: space.md, marginBottom: 10, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.divider },
  title: { fontFamily: fonts.subheading, fontSize: 14, color: colors.graphite },
  sub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
});
