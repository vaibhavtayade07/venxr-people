import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, H2, Loading, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { todayIst } from '../lib/format';
import { useEmployee, useOneOnOnes, useReports, useSaveOneOnOne } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { colors, fonts, radius } from '../theme';

const shift = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// Monthly 1:1 check-ins (M9 stretch). Each side keeps its own notes; both can read both. ?employee=<id> for a report.
export default function CheckIns() {
  const me = useMe();
  const params = useLocalSearchParams<{ employee?: string }>();
  const who = params.employee ?? me.id;
  const mine = who === me.id;
  const person = useEmployee(mine ? null : who);
  const reports = useReports(me.id);
  const q = useOneOnOnes(who);
  const save = useSaveOneOnOne();
  const thisMonth = todayIst().slice(0, 7);
  const [ym, setYm] = useState(thisMonth);
  const row = q.data?.find((r) => r.month.slice(0, 7) === ym);
  const myText = (mine ? row?.employee_notes : row?.manager_notes) ?? '';
  const theirText = mine ? row?.manager_notes : row?.employee_notes;
  const [draft, setDraft] = useState(myText);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => { setDraft(myText); setSaved(false); }, [myText, ym]);

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Stack.Screen options={{ title: mine ? '1:1 check-ins' : `1:1 · ${person.data?.full_name ?? ''}` }} />
      {mine && !!reports.data?.length && (
        <View style={st.team}>
          <Text style={st.teamLabel}>My team:</Text>
          {reports.data.map((r) => (
            <Pressable key={r.id} style={st.chip} accessibilityRole="button"
              onPress={() => router.push({ pathname: '/checkins', params: { employee: r.id } })}>
              <Text style={st.chipText}>{r.full_name.split(' ')[0]}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <View style={st.month}>
        <Pressable onPress={() => setYm(shift(ym, -1))} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={10}>
          <ChevronLeft color={colors.navy} size={24} />
        </Pressable>
        <Text style={st.monthText}>{monthName(ym)}</Text>
        <Pressable onPress={() => setYm(shift(ym, 1))} disabled={ym >= thisMonth} accessibilityRole="button" accessibilityLabel="Next month"
          hitSlop={10} style={ym >= thisMonth && { opacity: 0.3 }}>
          <ChevronRight color={colors.navy} size={24} />
        </Pressable>
      </View>

      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> : (
        <>
          <Card>
            <H2>{mine ? "Manager's notes" : 'Their notes'}</H2>
            <Body muted={!theirText}>{theirText || 'Nothing written for this month.'}</Body>
          </Card>
          <Card>
            <H2>{mine ? 'My notes' : 'My notes as manager'}</H2>
            <Field label="Wins, blockers, next steps" value={draft} onChangeText={(v) => { setDraft(v); setSaved(false); }} multiline maxLength={3000} />
            <ErrorText>{error}</ErrorText>
            <Button label={saved ? 'Saved' : 'Save notes'} loading={save.isPending} disabled={saved} onPress={() => {
              setError(null);
              if (!draft.trim()) return setError('Please write your notes.');
              save.mutate({ employeeId: who, month: `${ym}-01`, notes: draft.trim() },
                { onError: (e) => setError(errorMessage(e)), onSuccess: () => setSaved(true) });
            }} />
          </Card>
        </>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  team: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 },
  teamLabel: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  chip: { backgroundColor: colors.lavender, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontFamily: fonts.strong, fontSize: 13, color: colors.navy },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  monthText: { fontFamily: fonts.heading, fontSize: 18, color: colors.navy },
});
