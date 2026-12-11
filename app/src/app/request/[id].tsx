import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, H2, Loading, Row, Screen, StatusChip } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { rangeLabel, todayIst } from '../../lib/format';
import { useBalances, useCancelRequest, useDecideRequest, useEmployee, useMyMenstrualIds, useRequest } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, space, tints } from '../../theme';

const PART = { full: 'Full day', first_half: 'First half', second_half: 'Second half' } as const;

export default function RequestDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const q = useRequest(id);
  const decide = useDecideRequest();
  const cancel = useCancelRequest();
  const menstrualIds = useMyMenstrualIds();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.error || !q.data) return <Screen><ErrorText>{q.error ? errorMessage(q.error) : 'Request not found'}</ErrorText></Screen>;

  const r = q.data;
  const mine = r.employee_id === me.id;
  // Cosmetic: the server re-checks reporting chain / admin and blocks self-approval.
  const canDecide = !mine && r.status === 'pending';
  const canCancel = mine && (r.status === 'pending' || (r.status === 'approved' && r.start_date > todayIst()));

  async function onDecide(approve: boolean) {
    setError(null);
    if (!approve && !note.trim()) return setError('Please add a comment when rejecting.');
    try {
      await decide.mutateAsync({ id: r.id, approve, note: note.trim() });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function onCancel() {
    Alert.alert('Cancel this request?', r.status === 'approved' && r.kind === 'leave' ? 'Your leave balance will be restored.' : undefined, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: () => cancel.mutate(r.id, { onError: (e) => setError(errorMessage(e)) }) },
    ]);
  }

  const what = menstrualIds.data?.has(r.id) ? 'Menstrual WFH' : r.kind === 'wfh' ? 'Work from home' : `${r.leave_type?.name ?? ''} leave`;

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.xs }}>
          <H2>{what}</H2>
          <StatusChip status={r.status} />
        </View>
        {!mine && (
          <Row onPress={() => router.push(`/profile/${r.employee_id}`)}>
            <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{r.employee?.full_name}</Body>
            <Body muted>{r.employee?.department ?? ''}</Body>
          </Row>
        )}
        <Row><Body muted>Dates</Body><Body>{rangeLabel(r.start_date, r.end_date)}</Body></Row>
        <Row><Body muted>Days</Body><Body>{String(Number(r.days))}{r.day_part !== 'full' ? ` (${PART[r.day_part]})` : ''}</Body></Row>
        <View style={{ paddingVertical: 12 }}>
          <Body muted>Reason</Body>
          <Body>{r.reason}</Body>
        </View>
        {r.first_approved_by && r.status === 'pending' && <FirstApproval id={r.first_approved_by} />}
        {r.decision_note ? (
          <View style={{ paddingVertical: 12 }}>
            <Body muted>Manager's note</Body>
            <Body>{r.decision_note}</Body>
          </View>
        ) : null}
      </Card>

      {canDecide && r.kind === 'leave' && <RequesterBalance employeeId={r.employee_id} leaveTypeId={r.leave_type_id!} />}

      {canDecide && (
        <Card>
          <H2>Your decision</H2>
          <Field label="Comment (required to reject)" value={note} onChangeText={setNote} multiline maxLength={500} />
          <ErrorText>{error}</ErrorText>
          <View style={{ gap: space.xs }}>
            <Button label="Approve" onPress={() => onDecide(true)} loading={decide.isPending && decide.variables?.approve} disabled={decide.isPending} />
            <Button label="Reject" variant="secondary" color={tints.danger.fg} onPress={() => onDecide(false)}
              loading={decide.isPending && !decide.variables?.approve} disabled={decide.isPending} />
          </View>
        </Card>
      )}

      {canCancel && (
        <>
          <ErrorText>{error}</ErrorText>
          <Button label="Cancel request" variant="secondary" color={tints.danger.fg} onPress={onCancel} loading={cancel.isPending} />
        </>
      )}
      {!canDecide && !canCancel && error ? <ErrorText>{error}</ErrorText> : null}
      {r.status !== 'pending' && !mine && <Button label="Back" variant="secondary" onPress={() => router.back()} />}
    </Screen>
  );
}

function RequesterBalance({ employeeId, leaveTypeId }: { employeeId: string; leaveTypeId: string }) {
  const b = useBalances(employeeId);
  const row = b.data?.bucketOf(leaveTypeId);
  if (!row) return null;
  return (
    <Card>
      <H2>Their {row.name} balance</H2>
      <Body>{row.available} available of {row.quota} (used {row.used}, pending {row.pending})</Body>
    </Card>
  );
}

// M2.6 (0022): long leave approved once, waiting for the next level.
function FirstApproval({ id }: { id: string }) {
  const who = useEmployee(id);
  return (
    <Row>
      <Body muted>First approval</Body>
      <Body>{who.data?.full_name ?? '…'} · 1 more needed</Body>
    </Row>
  );
}
