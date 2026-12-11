import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ChevronRight, Network, Search } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Empty, ErrorText, Hero, Loading, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { initials } from '../lib/format';
import { useOrg, useSetManager } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { OrgPerson } from '../lib/types';
import { colors, fonts, radius, space } from '../theme';

// M7 org chart (PRD §10). Views: Everyone (the whole organisation as one tree; HR opens here), Drill-down
// (managers above, the focused person, direct reports below), Departments and Teams (by manager).
// Tapping a person opens their profile; the chart button beside them moves the Drill-down focus to them.
// HR can change the focused person's manager.
export default function OrgChart() {
  const params = useLocalSearchParams<{ id?: string }>();
  const me = useMe();
  const q = useOrg();
  const setManager = useSetManager();
  const [focusId, setFocusId] = useState(params.id ?? me.id);
  const [search, setSearch] = useState('');
  const [picking, setPicking] = useState(false);
  const isHr = me.role === 'admin' || me.role === 'super_admin';
  const [view, setView] = useState<'tree' | 'focus' | 'dept' | 'team'>(isHr && !params.id ? 'tree' : 'focus');

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.error) return <Screen><ErrorText>{errorMessage(q.error)}</ErrorText></Screen>;
  const people = q.data ?? [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const reportsOf = (id: string) => people.filter((p) => p.manager_id === id);
  const focus = byId.get(focusId) ?? byId.get(me.id) ?? people[0];
  if (!focus) return <Screen><Empty text="No one in the directory yet." /></Screen>;

  // Managers from the top down to the focused person's manager.
  const chain: OrgPerson[] = [];
  for (let m = byId.get(focus.manager_id ?? ''); m && !chain.includes(m); m = byId.get(m.manager_id ?? '')) chain.unshift(m);
  const reports = reportsOf(focus.id);

  // Everyone below the focused person cannot become their manager (the server refuses it too).
  const below = new Set<string>();
  const walk = (id: string) => reportsOf(id).forEach((r) => { if (!below.has(r.id)) { below.add(r.id); walk(r.id); } });
  walk(focus.id);
  const candidates = people.filter((p) => p.id !== focus.id && p.id !== focus.manager_id && !below.has(p.id));

  const term = search.trim().toLowerCase();
  const matches = term ? people.filter((p) => `${p.full_name} ${p.designation ?? ''} ${p.department ?? ''}`.toLowerCase().includes(term)) : [];
  const go = (id: string) => { setFocusId(id); setSearch(''); setPicking(false); setView('focus'); };
  const open = (id: string) => router.push(`/profile/${id}`);
  const row = (p: OrgPerson) => (
    <PersonRow key={p.id} p={p} reports={reportsOf(p.id).length} you={p.id === me.id} onPress={() => open(p.id)} onDrill={() => go(p.id)} />
  );
  const groups = (key: (p: OrgPerson) => string) => {
    const m = new Map<string, OrgPerson[]>();
    for (const p of people) m.set(key(p), [...(m.get(key(p)) ?? []), p]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  };
  const first = focus.full_name.split(' ')[0];

  const change = (managerId: string | null) => {
    const name = managerId ? byId.get(managerId)?.full_name : null;
    Alert.alert('Change manager', name ? `${focus.full_name} will report to ${name}.` : `${focus.full_name} will have no manager.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Change',
        onPress: () => setManager.mutate({ id: focus.id, managerId }, {
          onSuccess: () => setPicking(false),
          onError: (e) => Alert.alert('Could not change manager', errorMessage(e)),
        }),
      },
    ]);
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch} hero={<Hero underHeader eyebrow="Organisation" title="Org chart" />}>
      <Stack.Screen options={{ title: '' }} />
      <View style={st.search}>
        <Search color={colors.muted} size={18} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Search people" placeholderTextColor={colors.placeholder}
          style={st.searchInput} accessibilityLabel="Search people" />
      </View>

      {!term && (
        <View style={st.chips} accessibilityRole="radiogroup">
          {([['tree', `Everyone · ${people.length}`], ['focus', 'Drill-down'], ['dept', 'Departments'], ['team', 'Teams']] as const).map(([v, label]) => (
            <Pressable key={v} onPress={() => setView(v)} accessibilityRole="radio" accessibilityState={{ selected: view === v }}
              style={[st.chip, view === v && st.chipOn]}>
              <Text style={[st.chipText, view === v && { color: colors.white }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {term ? (
        <Card style={st.list}>
          {matches.length
            ? matches.map(row)
            : <Text style={st.muted}>No one matches “{search.trim()}”.</Text>}
        </Card>
      ) : view === 'tree' ? (
        <Tree people={people} reportsOf={reportsOf} row={row} />
      ) : view === 'dept' ? (
        groups((p) => p.department ?? 'No department').map(([dept, list]) => (
          <View key={dept}>
            <Text style={st.group}>{dept} · {list.length}</Text>
            <Card style={st.list}>{list.map(row)}</Card>
          </View>
        ))
      ) : view === 'team' ? (
        people.filter((m) => reportsOf(m.id).length).map((m) => (
          <View key={m.id}>
            <Text style={st.group}>{m.full_name}'s team · {reportsOf(m.id).length}</Text>
            <Card style={st.list}>{reportsOf(m.id).map(row)}</Card>
          </View>
        ))
      ) : (
        <>
          {chain.map((p) => (
            <View key={p.id}>
              <Card style={st.list}>{row(p)}</Card>
              <View style={st.line} />
            </View>
          ))}

          <Pressable onPress={() => open(focus.id)} accessibilityRole="button" style={st.focus} accessibilityLabel={`${focus.full_name}, ${focus.designation ?? ''}, ${reports.length} direct reports`}>
            <View style={st.bigAvatar}><Text style={st.bigAvatarText}>{initials(focus.full_name)}</Text></View>
            <Text style={st.focusName}>{focus.full_name}{focus.id === me.id ? ' (you)' : ''}</Text>
            <Text style={st.focusSub}>{[focus.designation, focus.department].filter(Boolean).join(' · ') || '—'}</Text>
            <Text style={st.focusSub}>
              {focus.manager_id ? '' : 'Top of the organisation · '}
              {reports.length === 1 ? '1 direct report' : `${reports.length} direct reports`}
            </Text>
          </Pressable>
          <View style={st.actions}>
            {isHr && (
              <Button label={picking ? 'Cancel' : 'Change manager'} variant="secondary" loading={setManager.isPending}
                onPress={() => setPicking(!picking)} />
            )}
          </View>

          {picking && (
            <>
              <Text style={st.group}>Pick {first}'s new manager</Text>
              <Card style={st.list}>
                {focus.manager_id && (
                  <Pressable onPress={() => change(null)} style={st.row} accessibilityRole="button">
                    <Text style={st.name}>No manager (top of the organisation)</Text>
                  </Pressable>
                )}
                {candidates.map((p) => <PersonRow key={p.id} p={p} onPress={() => change(p.id)} />)}
              </Card>
            </>
          )}

          {reports.length > 0 && (
            <>
              <View style={st.line} />
              <Text style={st.group}>Direct reports · {reports.length}</Text>
              <Card style={st.list}>
                {reports.map(row)}
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

// Whole organisation, top down, indented by level.
function Tree({ people, reportsOf, row }: {
  people: OrgPerson[]; reportsOf: (id: string) => OrgPerson[]; row: (p: OrgPerson) => React.ReactElement;
}) {
  const ids = new Set(people.map((p) => p.id));
  const rows: { p: OrgPerson; depth: number }[] = [];
  const seen = new Set<string>();
  const add = (p: OrgPerson, depth: number) => {
    if (seen.has(p.id)) return;
    seen.add(p.id);
    rows.push({ p, depth });
    reportsOf(p.id).forEach((r) => add(r, depth + 1));
  };
  people.filter((p) => !p.manager_id || !ids.has(p.manager_id)).forEach((p) => add(p, 0)); // tops, incl. anyone whose manager left
  return (
    <Card style={st.list}>
      {rows.map(({ p, depth }) => (
        <View key={p.id} style={depth ? [st.branch, { marginLeft: (depth - 1) * 18 + 19 }] : undefined}>
          {row(p)}
        </View>
      ))}
    </Card>
  );
}

// Tap the person: onPress (open profile, or pick as manager). The chart button: onDrill (move the focus).
function PersonRow({ p, reports, you, onPress, onDrill }: {
  p: OrgPerson; reports?: number; you?: boolean; onPress: () => void; onDrill?: () => void;
}) {
  const sub = [p.designation, p.department].filter(Boolean).join(' · ');
  return (
    <View style={st.row}>
      <Pressable onPress={onPress} style={({ pressed }) => [st.rowMain, pressed && { opacity: 0.7 }]} accessibilityRole="button"
        accessibilityLabel={`${p.full_name}${sub ? `, ${sub}` : ''}`}>
        <View style={st.avatar}><Text style={st.avatarText}>{initials(p.full_name)}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={st.name} numberOfLines={1}>{p.full_name}{you ? ' (you)' : ''}</Text>
          {sub ? <Text style={st.muted} numberOfLines={1}>{sub}</Text> : null}
        </View>
        {!onDrill && <ChevronRight color={colors.muted} size={18} />}
      </Pressable>
      {onDrill && (
        <Pressable onPress={onDrill} hitSlop={8} style={st.drill} accessibilityRole="button"
          accessibilityLabel={`Show ${p.full_name} in the chart${reports ? `, ${reports} reports` : ''}`}>
          {reports ? <Text style={st.count}>{reports}</Text> : null}
          <Network color={colors.navy} size={16} />
        </Pressable>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.white, borderRadius: radius.input, borderWidth: 1.5, borderColor: colors.periwinkle, paddingHorizontal: 14, marginBottom: space.md },
  searchInput: { flex: 1, paddingVertical: 12, fontFamily: fonts.body, fontSize: 14, color: colors.graphite },
  list: { paddingVertical: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: space.md },
  chip: { borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { fontFamily: fonts.strong, fontSize: 13, color: colors.navy },
  branch: { borderLeftWidth: 2, borderLeftColor: colors.periwinkle, paddingLeft: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  drill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.lavender },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.heading, fontSize: 14, color: colors.navy },
  name: { fontFamily: fonts.strong, fontSize: 15, color: colors.navy },
  muted: { fontFamily: fonts.body, fontSize: 13, color: colors.body2 },
  count: { fontFamily: fonts.subheading, fontSize: 12, color: colors.body2 },
  line: { width: 2, height: 18, backgroundColor: colors.periwinkle, alignSelf: 'center' },
  focus: { alignItems: 'center', gap: 4, backgroundColor: colors.white, borderRadius: radius.card, borderWidth: 2, borderColor: colors.navy, padding: space.md },
  bigAvatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  bigAvatarText: { fontFamily: fonts.heading, fontSize: 22, color: colors.white },
  focusName: { fontFamily: fonts.heading, fontSize: 18, color: colors.navy, textAlign: 'center' },
  focusSub: { fontFamily: fonts.body, fontSize: 13, color: colors.body2, textAlign: 'center' },
  actions: { gap: space.xs, marginTop: space.sm },
  group: { fontFamily: fonts.subheading, fontSize: 13, color: colors.body2, marginTop: space.md, marginBottom: space.xs },
});
