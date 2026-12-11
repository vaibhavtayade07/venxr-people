import { Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Empty, ErrorText, Hero, Loading, Screen } from '../components/ui';
import { dateLabel, timeIst } from '../lib/format';
import { type AuditEntry, useAuditLog, useDirectory } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { colors, fonts, space } from '../theme';

const TABLE: Record<string, string> = {
  employees: 'person', employee_private: 'private details', offices: 'office', leave_types: 'leave type',
  leave_pools: 'leave pool', holidays: 'holiday', policies: 'policy', badges: 'badge', expense_categories: 'expense category',
  appraisal_cycles: 'appraisal cycle', requests: 'request', expenses: 'expense', regularisations: 'attendance fix',
  badge_awards: 'badge nomination',
};
const VERB = { insert: 'added', update: 'changed', delete: 'removed' } as const;
const HIDDEN = new Set(['updated_at', 'decided_at', 'decided_by', 'created_at']);
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 10);

// M0.6: the latest 200 changes HR and managers made (0018 audit_log; RLS: HR only).
export default function AuditLog() {
  const q = useAuditLog();
  const people = useDirectory();
  const names = new Map((people.data ?? []).map((p) => [p.id, p.full_name]));
  const show = (v: unknown) => (v == null || v === '' ? '—' : typeof v === 'string' ? names.get(v) ?? v : JSON.stringify(v));

  const line = (e: AuditEntry) => {
    const c = e.changes as Record<string, unknown>;
    const name = e.action === 'update'
      ? (e.table_name === 'employees' || e.table_name === 'employee_private') && e.row_id ? names.get(e.row_id) : undefined
      : (c.full_name ?? c.name ?? c.title) as string | undefined;
    return `${e.actor?.full_name ?? 'System'} ${VERB[e.action]} ${TABLE[e.table_name] ?? e.table_name}${name ? ` · ${name}` : ''}`;
  };
  const diffs = (e: AuditEntry) => e.action !== 'update' ? [] :
    Object.entries(e.changes as Record<string, { from: unknown; to: unknown }>).filter(([k]) => !HIDDEN.has(k))
      .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${show(v.from)} → ${show(v.to)}`);

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()} hero={<Hero underHeader eyebrow="HR" title="Audit log" />}>
      <Stack.Screen options={{ title: '' }} />
      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> : !q.data?.length ? <Empty text="No changes recorded yet." /> : (
        <Card>
          {q.data.map((e, i) => (
            <View key={e.id} style={[st.item, i > 0 && st.border]}>
              <Text style={st.what}>{line(e)}</Text>
              {diffs(e).map((d) => <Text key={d} style={st.diff} numberOfLines={2}>{d}</Text>)}
              <Text style={st.when}>{dateLabel(istDay(e.at))} · {timeIst(e.at)}</Text>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  item: { paddingVertical: space.sm, gap: 2 },
  border: { borderTopWidth: 1, borderTopColor: colors.divider },
  what: { fontFamily: fonts.strong, fontSize: 15, color: colors.navy },
  diff: { fontFamily: fonts.body, fontSize: 13, color: colors.body2 },
  when: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
});
