import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, Chip, ErrorText, Field, H2, Label, Loading, Screen } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { dateLabel } from '../../lib/format';
import { useAppraisal, useGoals, useSubmitManagerReview, useSubmitSelfReview } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius } from '../../theme';
import { APPRAISAL_STATUS } from '../../components/appraisalStatus';

// Appraisal form (M8) with the person's agreed goals carried in (M9). The server checks who may write each part.
export default function AppraisalForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const q = useAppraisal(id);
  const a = q.data;
  const goals = useGoals(a?.employee_id ?? '');

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.error || !a) return <Screen><ErrorText>{q.error ? errorMessage(q.error) : 'Appraisal not found'}</ErrorText></Screen>;
  const mine = a.employee_id === me.id;
  const open = a.cycle?.status === 'open';
  const agreed = (goals.data ?? []).filter((g) => g.status === 'agreed');
  const w = agreed.reduce((s, g) => s + g.weight, 0);
  const weighted = w ? Math.round(agreed.reduce((s, g) => s + g.weight * g.progress_pct, 0) / w) : null;
  const s = APPRAISAL_STATUS[a.status];

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => { q.refetch(); goals.refetch(); }}>
      <Stack.Screen options={{ title: mine ? 'My appraisal' : a.employee?.full_name ?? 'Appraisal' }} />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <H2>{a.cycle?.name}</H2>
          <Chip label={s.label} tint={s.tint} />
        </View>
        <Body muted>{dateLabel(a.cycle?.period_start ?? '')} – {dateLabel(a.cycle?.period_end ?? '')} · rating 1–{a.cycle?.scale_max}</Body>
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <H2>Goals</H2>
          <Pressable onPress={() => router.push(mine ? '/goals' : { pathname: '/goals', params: { employee: a.employee_id } })} hitSlop={8}>
            <Text style={st.link}>Open goals</Text>
          </Pressable>
        </View>
        {!agreed.length ? <Body muted>No agreed goals.</Body> : agreed.map((g) => (
          <View key={g.id} style={st.goal}>
            <Body style={{ flex: 1 }}>{g.title}</Body>
            <Body muted>{g.weight}% · {g.progress_pct}% done</Body>
          </View>
        ))}
        {weighted != null && <Body style={{ fontFamily: fonts.strong, marginTop: 8 }}>Weighted progress: {weighted}%</Body>}
      </Card>

      <SelfReview id={a.id} text={a.self_review} canWrite={mine && open && a.status === 'self_review'} />
      <ManagerReview id={a.id} text={a.manager_review} rating={a.rating} scale={a.cycle?.scale_max ?? 5}
        by={a.reviewer?.full_name} canWrite={!mine && open && a.status === 'manager_review'} waiting={a.status === 'self_review'} />
    </Screen>
  );
}

function SelfReview({ id, text, canWrite }: { id: string; text: string | null; canWrite: boolean }) {
  const save = useSubmitSelfReview();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <H2>Self-review</H2>
      {canWrite ? (
        <>
          <Field label="What went well, what to improve" value={draft} onChangeText={setDraft} multiline maxLength={2000} />
          <ErrorText>{error}</ErrorText>
          <Button label="Send to my manager" loading={save.isPending} onPress={() => {
            setError(null);
            if (!draft.trim()) return setError('Please write your self-review.');
            save.mutate({ id, text: draft.trim() }, { onError: (e) => setError(errorMessage(e)) });
          }} />
        </>
      ) : <Body muted={!text}>{text ?? 'Not written yet.'}</Body>}
    </Card>
  );
}

function ManagerReview({ id, text, rating, scale, by, canWrite, waiting }: {
  id: string; text: string | null; rating: number | null; scale: number; by?: string; canWrite: boolean; waiting: boolean;
}) {
  const save = useSubmitManagerReview();
  const [draft, setDraft] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <H2>Manager review</H2>
      {canWrite ? (
        <>
          <Label>Rating</Label>
          <View style={st.scale}>
            {Array.from({ length: scale }, (_, i) => i + 1).map((n) => (
              <Pressable key={n} onPress={() => setPick(n)} accessibilityRole="radio" accessibilityState={{ selected: pick === n }}
                style={[st.dot, pick === n && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
                <Text style={[st.dotText, pick === n && { color: colors.white }]}>{n}</Text>
              </Pressable>
            ))}
          </View>
          <Field label="Review" value={draft} onChangeText={setDraft} multiline maxLength={2000} />
          <ErrorText>{error}</ErrorText>
          <Button label="Submit review" loading={save.isPending} onPress={() => {
            setError(null);
            if (!pick) return setError('Please choose a rating.');
            if (!draft.trim()) return setError('Please write your review.');
            save.mutate({ id, text: draft.trim(), rating: pick }, { onError: (e) => setError(errorMessage(e)) });
          }} />
        </>
      ) : text ? (
        <>
          <Text style={st.rating}>{rating} / {scale}</Text>
          <Body>{text}</Body>
          {by ? <Body muted style={{ fontSize: 12, marginTop: 6 }}>— {by}</Body> : null}
        </>
      ) : <Body muted>{waiting ? 'Waits for the self-review first.' : 'Not reviewed yet.'}</Body>}
    </Card>
  );
}

const st = StyleSheet.create({
  link: { fontFamily: fonts.strong, fontSize: 13, color: colors.link },
  goal: { flexDirection: 'row', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.divider },
  scale: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  dot: { width: 40, height: 40, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.periwinkle, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  dotText: { fontFamily: fonts.strong, fontSize: 15, color: colors.navy },
  rating: { fontFamily: fonts.display, fontSize: 28, color: colors.navy },
});
