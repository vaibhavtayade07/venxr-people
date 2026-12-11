import { router } from 'expo-router';
import { Receipt } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { dateLabel, inr } from '../lib/format';
import type { Expense, ExpenseCategory } from '../lib/types';
import { colors, fonts, tints } from '../theme';
import { IconTile, StatusChip } from './ui';

export const expenseRef = (e: Pick<Expense, 'ref'>) => `EXP-${e.ref}`;

// Soft category limit (0008): over-limit claims are allowed but flagged to the approver.
export function limitNote(amount: number, cat: ExpenseCategory | undefined): { text: string; over: boolean } | null {
  if (!cat || cat.limit_inr == null || !(amount > 0)) return null;
  const limit = Number(cat.limit_inr);
  return amount > limit
    ? { text: `${inr(amount - limit)} over the ${inr(limit)} ${cat.name.toLowerCase()} limit`, over: true }
    : { text: `Within the ${inr(limit)} ${cat.name.toLowerCase()} limit`, over: false };
}

// One-line status story under a claim (design page 11).
export function statusLine(e: Expense): string {
  switch (e.status) {
    case 'submitted': return `Submitted · with ${e.approver?.full_name ?? 'HR'}`;
    case 'approved': return `Approved${e.decider ? ` by ${e.decider.full_name}` : ''} · waiting to be paid`;
    case 'paid': return `Paid · ${e.paid_at ? dateLabel(e.paid_at.slice(0, 10)) : ''}`;
    case 'rejected': return `Rejected${e.decider ? ` by ${e.decider.full_name}` : ''}: "${e.reject_reason ?? ''}"`;
    default: return 'Withdrawn';
  }
}

export function ExpenseRow({ e, last, who }: { e: Expense; last?: boolean; who?: boolean }) {
  return (
    <Pressable onPress={() => router.push(`/expense/${e.id}`)} accessibilityRole="button" style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <View style={[st.row, last && { borderBottomWidth: 0 }]}>
        <IconTile icon={Receipt} tint={e.status === 'rejected' ? 'danger' : e.status === 'paid' ? 'success' : 'warning'} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={st.title} numberOfLines={1}>{who ? e.employee?.full_name : e.description}</Text>
          <Text style={st.sub}>{e.kind === 'advance' ? 'Advance · ' : ''}{e.category} · {dateLabel(e.spent_on)}</Text>
          <Text style={[st.sub, e.status === 'rejected' && { color: tints.danger.fg }]} numberOfLines={2}>{statusLine(e)}</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Text style={st.amount}>{inr(e.amount)}</Text>
          <StatusChip status={e.status} />
        </View>
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.divider },
  title: { fontFamily: fonts.subheading, fontSize: 14, color: colors.graphite },
  sub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  amount: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy },
});
