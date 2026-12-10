import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { dateLabel } from '../lib/format';
import { colors, fonts } from '../theme';
import { s } from './ui';

// YYYY-MM-DD in, YYYY-MM-DD out. Dates are calendar days, so build them in local time.
const toDate = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(y, m - 1, d); };
const toYmd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function DateField({ label, value, onChange, minimumDate, maximumDate }: {
  label: string; value: string; onChange: (ymd: string) => void; minimumDate?: string; maximumDate?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flex: 1, marginBottom: 16 }}>
      <Text style={s.label}>{label}</Text>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${label}: ${dateLabel(value)}. Change`} style={s.input}>
        <Text style={{ fontFamily: fonts.body, fontSize: 16, color: colors.graphite }}>{dateLabel(value)}</Text>
      </Pressable>
      {open && (
        <DateTimePicker
          mode="date"
          value={toDate(value)}
          minimumDate={minimumDate ? toDate(minimumDate) : undefined}
          maximumDate={maximumDate ? toDate(maximumDate) : undefined}
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          onChange={(e, d) => {
            setOpen(false);
            if (e.type === 'set' && d) onChange(toYmd(d));
          }}
        />
      )}
    </View>
  );
}
