import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { View } from 'react-native';

import { DateField } from '../../components/DateField';
import { Body, Button, Card, Empty, ErrorText, Loading, Row, Screen, StatusChip } from '../../components/ui';
import { hmm, timeIst, todayIst } from '../../lib/format';
import { useTeamAttendance } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import type { TeamRow } from '../../lib/types';
import { colors } from '../../theme';

// Quote every cell so names with commas or quotes stay intact.
const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

function toCsv(day: string, rows: TeamRow[]): string {
  const header = ['date', 'name', 'email', 'department', 'mode', 'check_in', 'check_out', 'minutes', 'auto_closed'];
  const lines = rows.map((r) => [
    day, r.full_name, r.email, r.department, r.mode ?? r.status,
    r.check_in_at ? timeIst(r.check_in_at) : '', r.check_out_at ? timeIst(r.check_out_at) : '',
    r.minutes ?? '', r.auto_closed,
  ].map(cell).join(','));
  return [header.join(','), ...lines].join('\n');
}

export default function TeamAttendance() {
  const [day, setDay] = useState(todayIst());
  const q = useTeamAttendance(day);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  async function exportCsv() {
    if (!q.data) return;
    setError(null);
    setSharing(true);
    try {
      const file = new File(Paths.cache, `venxr-attendance-${day}.csv`);
      file.create({ overwrite: true });
      await file.write(toCsv(day, q.data));
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Export attendance' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSharing(false);
    }
  }

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Card>
        <DateField label="Day" value={day} onChange={setDay} />
        <Button label="Export CSV" variant="secondary" onPress={exportCsv} loading={sharing} disabled={!q.data?.length} />
        <ErrorText>{error}</ErrorText>
      </Card>
      <Card>
        {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
          !q.data?.length ? <Empty text="No team members." /> :
          q.data.map((p) => (
            <Row key={p.employee_id}>
              <View style={{ flex: 1 }}>
                <Body style={{ color: colors.navy }}>{p.full_name}</Body>
                <Body muted>
                  {p.check_in_at ? `${timeIst(p.check_in_at)} – ${p.check_out_at ? timeIst(p.check_out_at) : 'now'} · ${hmm(p.minutes ?? 0)}` : p.department ?? ''}
                  {p.auto_closed ? ' · missed punch' : ''}
                </Body>
              </View>
              <StatusChip status={p.status} />
            </Row>
          ))}
      </Card>
    </Screen>
  );
}
