import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, Chip, ErrorText, Field, H2, Label, Loading, Screen } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { dateLabel } from '../../lib/format';
import {
  useActiveEmployees, useAppraisal, useCalibrate, useEmployeeBadges, useGoals, usePeerFeedback, useRequestPeer, useSubmitManagerReview,
  useSubmitSelfReview, useSubmitSkipReview,
} from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius } from '../../theme';
import { APPRAISAL_STATUS } from '../../components/appraisalStatus';
import type { BadgeAward } from '../../lib/types';

// Appraisal form (M8) with the person's agreed goals carried in (M9). The server checks who may write each part.
export default function AppraisalForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const q = useAppraisal(id);
  const a = q.data;
  const goals = useGoals(a?.employee_id ?? '');
  const badges = useEmployeeBadges(a?.employee_id ?? '');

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

      <BadgeEvidence awards={(badges.data ?? []).filter((b) => b.created_at.slice(0, 10) >= (a.cycle?.period_start ?? '') && b.created_at.slice(0, 10) <= (a.cycle?.period_end ?? ''))} />

      <SelfReview id={a.id} text={a.self_review} canWrite={mine && open && a.status === 'self_review'} />
      <ManagerReview id={a.id} text={a.manager_review} rating={a.rating} scale={a.cycle?.scale_max ?? 5}
        by={a.reviewer?.full_name} canWrite={!mine && open && a.status === 'manager_review'} waiting={a.status === 'self_review'} />
      {a.calibrated_rating != null && (
        <Card>
          <H2>Calibrated rating</H2>
          <Text style={st.rating}>{a.calibrated_rating} / {a.cycle?.scale_max}</Text>
          <Body muted style={{ fontSize: 13 }}>Manager's rating was {a.rating}. Reason: {a.calibration_note}</Body>
        </Card>
      )}
      {/* Skip-level: anyone above the direct manager, after the manager review (server re-checks). */}
      {(a.skip_review || (!mine && open && a.status === 'reviewed' && a.employee?.manager_id !== me.id && a.reviewed_by !== me.id)) && (
        <SkipReview id={a.id} text={a.skip_review} by={a.skipper?.full_name} canWrite={!a.skip_review} />
      )}
      {(me.role === 'admin' || me.role === 'super_admin') && !mine && open && a.status === 'reviewed' && (
        <Calibrate id={a.id} scale={a.cycle?.scale_max ?? 5} />
      )}
      <PeerFeedback appraisalId={a.id} employeeId={a.employee_id} mine={mine} open={open} />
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
          <RatingPicker scale={scale} value={pick} onChange={setPick} />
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

function RatingPicker({ scale, value, onChange }: { scale: number; value: number | null; onChange: (n: number) => void }) {
  return (
    <View style={st.scale}>
      {Array.from({ length: scale }, (_, i) => i + 1).map((n) => (
        <Pressable key={n} onPress={() => onChange(n)} accessibilityRole="radio" accessibilityState={{ selected: value === n }}
          style={[st.dot, value === n && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
          <Text style={[st.dotText, value === n && { color: colors.white }]}>{n}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function SkipReview({ id, text, by, canWrite }: { id: string; text: string | null; by?: string; canWrite: boolean }) {
  const save = useSubmitSkipReview();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <H2>Skip-level note</H2>
      {canWrite ? (
        <>
          <Field label="Your view as their manager's manager" value={draft} onChangeText={setDraft} multiline maxLength={2000} />
          <ErrorText>{error}</ErrorText>
          <Button label="Add skip-level note" loading={save.isPending} onPress={() => {
            setError(null);
            if (!draft.trim()) return setError('Please write your note.');
            save.mutate({ id, text: draft.trim() }, { onError: (e) => setError(errorMessage(e)) });
          }} />
        </>
      ) : (
        <>
          <Body>{text}</Body>
          {by ? <Body muted style={{ fontSize: 12, marginTop: 6 }}>— {by}</Body> : null}
        </>
      )}
    </Card>
  );
}

// HR calibration: adjust a reviewed rating with a reason; the manager's rating is kept.
function Calibrate({ id, scale }: { id: string; scale: number }) {
  const save = useCalibrate();
  const [pick, setPick] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <H2>Calibrate (HR)</H2>
      <RatingPicker scale={scale} value={pick} onChange={setPick} />
      <Field label="Reason" value={note} onChangeText={setNote} multiline maxLength={300} placeholder="In line with similar roles across teams" />
      <ErrorText>{error}</ErrorText>
      <Button label="Save calibrated rating" variant="secondary" loading={save.isPending} onPress={() => {
        setError(null);
        if (!pick) return setError('Please choose a rating.');
        if (!note.trim()) return setError('Please add a reason.');
        save.mutate({ id, rating: pick, note: note.trim() }, { onError: (e) => setError(errorMessage(e)) });
      }} />
    </Card>
  );
}

// 360° feedback: the person or their manager line asks colleagues; the person reads it without names.
function PeerFeedback({ appraisalId, employeeId, mine, open }: { appraisalId: string; employeeId: string; mine: boolean; open: boolean }) {
  const q = usePeerFeedback(appraisalId);
  const people = useActiveEmployees();
  const ask = useRequestPeer();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rows = q.data ?? [];
  const given = rows.filter((r) => r.status === 'given');
  if (q.error) return null;   // not allowed to see it
  return (
    <Card>
      <H2>360° feedback</H2>
      <Body muted style={{ fontSize: 13 }}>{given.length} of {rows.length} colleague{rows.length === 1 ? '' : 's'} replied{mine ? ' · shown without names' : ''}</Body>
      {given.map((r) => (
        <View key={r.id} style={st.peer}>
          <Body>{r.text}</Body>
          {r.peer_name ? <Body muted style={{ fontSize: 12 }}>— {r.peer_name}</Body> : null}
        </View>
      ))}
      {!mine && rows.filter((r) => r.status === 'pending').map((r) => (
        <Body key={r.id} muted style={{ fontSize: 12 }}>Waiting: {r.peer_name}</Body>
      ))}
      <ErrorText>{error}</ErrorText>
      {open && (picking ? (
        (people.data ?? []).filter((p) => p.id !== employeeId).map((p) => (
          <Pressable key={p.id} style={st.pickRow} accessibilityRole="button" onPress={() => {
            setError(null);
            ask.mutate({ appraisalId, peerId: p.id }, { onError: (e) => setError(errorMessage(e)), onSuccess: () => setPicking(false) });
          }}>
            <Body>{p.full_name}</Body><Body muted style={{ fontSize: 12 }}>{p.department ?? ''}</Body>
          </Pressable>
        ))
      ) : (
        <View style={{ marginTop: 10 }}><Button label="Ask a colleague" variant="secondary" onPress={() => setPicking(true)} /></View>
      ))}
    </Card>
  );
}

const st = StyleSheet.create({
  peer: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.divider },
  pickRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  link: { fontFamily: fonts.strong, fontSize: 13, color: colors.link },
  goal: { flexDirection: 'row', gap: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.divider },
  scale: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  dot: { width: 40, height: 40, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.periwinkle, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  dotText: { fontFamily: fonts.strong, fontSize: 15, color: colors.navy },
  rating: { fontFamily: fonts.display, fontSize: 28, color: colors.navy },
});

// M4.6: badges received during the cycle's period, as evidence for the review.
function BadgeEvidence({ awards }: { awards: BadgeAward[] }) {
  return (
    <Card>
      <H2>Badges in this period</H2>
      {!awards.length ? <Body muted>No badges received in this period.</Body> : awards.map((b) => (
        <View key={b.id} style={{ paddingVertical: 6 }}>
          <Body style={{ fontFamily: fonts.strong, color: colors.navy }}>{b.badge?.name} · {dateLabel(b.created_at.slice(0, 10))}</Body>
          <Body muted>“{b.citation}”</Body>
        </View>
      ))}
    </Card>
  );
}
