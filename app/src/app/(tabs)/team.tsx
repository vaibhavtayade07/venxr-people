import { router } from 'expo-router';
import { View } from 'react-native';

import { Body, Button, Card, Empty, ErrorText, H2, Loading, Row, Screen, StatusChip } from '../../components/ui';
import { dateLabel, rangeLabel, timeIst, todayIst } from '../../lib/format';
import { usePendingApprovals, useTeamAttendance, useTeamUpcoming } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts } from '../../theme';

export default function Team() {
  const approvals = usePendingApprovals();
  const today = useTeamAttendance(todayIst());
  const upcoming = useTeamUpcoming();

  const refresh = () => { approvals.refetch(); today.refetch(); upcoming.refetch(); };
  const upcomingDecided = (upcoming.data ?? []).filter((r) => r.status === 'approved');

  return (
    <Screen title="Team" refreshing={approvals.isRefetching || today.isRefetching} onRefresh={refresh}>
      <Card>
        <H2>Approvals{approvals.data?.length ? ` (${approvals.data.length})` : ''}</H2>
        {approvals.isLoading ? <Loading /> : approvals.error ? <ErrorText>{errorMessage(approvals.error)}</ErrorText> :
          !approvals.data?.length ? <Empty text="Nothing waiting for you." /> :
          approvals.data.map((r) => (
            <Row key={r.id} onPress={() => router.push(`/request/${r.id}`)}>
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{r.employee?.full_name}</Body>
                <Body muted>{r.kind === 'wfh' ? 'WFH' : `${r.leave_type?.name} leave`} · {rangeLabel(r.start_date, r.end_date)} · {Number(r.days)}d</Body>
              </View>
              <StatusChip status="pending" />
            </Row>
          ))}
      </Card>

      <Card>
        <H2>Today</H2>
        {today.isLoading ? <Loading /> : today.error ? <ErrorText>{errorMessage(today.error)}</ErrorText> :
          !today.data?.length ? <Empty text="No one reports to you yet." /> :
          today.data.map((p) => (
            <Row key={p.employee_id} onPress={() => router.push(`/profile/${p.employee_id}`)}>
              <View style={{ flex: 1 }}>
                <Body style={{ color: colors.navy }}>{p.full_name}</Body>
                <Body muted>{p.check_in_at ? `In ${timeIst(p.check_in_at)}${p.check_out_at ? ` · Out ${timeIst(p.check_out_at)}` : ''}` : p.department ?? ''}</Body>
              </View>
              <StatusChip status={p.status} />
            </Row>
          ))}
        <View style={{ height: 12 }} />
        <Button label="Attendance by day & CSV" variant="secondary" onPress={() => router.push('/team/attendance')} />
      </Card>

      <Card>
        <H2>Upcoming leave & WFH</H2>
        {upcoming.isLoading ? <Loading /> : upcoming.error ? <ErrorText>{errorMessage(upcoming.error)}</ErrorText> :
          !upcomingDecided.length ? <Empty text="No approved leave or WFH coming up." /> :
          upcomingDecided.map((r) => (
            <Row key={r.id} onPress={() => router.push(`/request/${r.id}`)}>
              <View style={{ flex: 1 }}>
                <Body style={{ color: colors.navy }}>{r.employee?.full_name}</Body>
                <Body muted>{r.kind === 'wfh' ? 'WFH' : `${r.leave_type?.name} leave`}</Body>
              </View>
              <Body muted>{r.start_date === r.end_date ? dateLabel(r.start_date) : rangeLabel(r.start_date, r.end_date)}</Body>
            </Row>
          ))}
      </Card>
    </Screen>
  );
}
