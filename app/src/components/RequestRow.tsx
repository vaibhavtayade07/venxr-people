import { router } from 'expo-router';
import { CalendarDays, Laptop } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { dateLabel } from '../lib/format';
import type { Request } from '../lib/types';
import { colors, fonts } from '../theme';
import { IconTile, StatusChip } from './ui';

// One leave/WFH request in a list: tinted icon, what and when, status chip. `who` puts the requester first (approver lists).
export function RequestRow({ r, menstrual, last, who }: { r: Request; menstrual?: boolean; last?: boolean; who?: string }) {
  const what = menstrual ? 'Menstrual WFH' : r.kind === 'wfh' ? 'WFH' : `${r.leave_type?.name ?? ''} leave`;
  const days = Number(r.days);
  return (
    <Pressable onPress={() => router.push(`/request/${r.id}`)} accessibilityRole="button" style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <View style={[st.reqRow, last && { borderBottomWidth: 0 }]}>
        <IconTile icon={r.kind === 'wfh' ? Laptop : CalendarDays} tint={menstrual ? 'rose' : r.kind === 'wfh' ? 'info' : 'leave'} />
        <View style={{ flex: 1 }}>
          <Text style={st.reqTitle}>{who ?? what} · {dateLabel(r.start_date)}{r.end_date !== r.start_date ? ` – ${dateLabel(r.end_date)}` : ''}</Text>
          <Text style={st.reqSub}>{who ? what + ' · ' : ''}{days} day{days === 1 ? '' : 's'}{r.day_part !== 'full' ? ' · half day' : ''}</Text>
        </View>
        <StatusChip status={r.status} />
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.divider },
  reqTitle: { fontFamily: fonts.subheading, fontSize: 14, color: colors.graphite },
  reqSub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
});
