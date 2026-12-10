import { useState } from 'react';
import { Alert, View } from 'react-native';

import { DateField } from '../components/DateField';
import { Body, Button, Card, Empty, ErrorText, Field, H2, Loading, Row, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { dateLabel, isoDow, todayIst } from '../lib/format';
import { useHolidays, useSaveHoliday } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { tints } from '../theme';

// Company holidays: not counted as leave or WFH days (0007 working_days). Everyone reads; HR edits (RLS holidays_write).
export default function Holidays() {
  const me = useMe();
  const isHr = me.role === 'admin' || me.role === 'super_admin';
  const q = useHolidays();
  const save = useSaveHoliday();
  const [day, setDay] = useState(todayIst());
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setError(null);
    if (!name.trim()) return setError('Please add a name.');
    if (isoDow(day) > 5) return setError('That day is a weekend already.');
    try {
      await save.mutateAsync({ day, name: name.trim() });
      setName('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  function remove(d: string, n: string) {
    Alert.alert(`Remove ${n}?`, 'Requests already made keep their day count.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => save.mutate({ day: d, name: n, remove: true }, { onError: (e) => setError(errorMessage(e)) }) },
    ]);
  }

  const rows = q.data ?? [];
  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      {isHr && (
        <Card>
          <H2>Add a holiday</H2>
          <DateField label="Date" value={day} onChange={setDay} />
          <Field label="Name" value={name} onChangeText={setName} maxLength={60} placeholder="Christmas" />
          <ErrorText>{error}</ErrorText>
          <Button label="Add holiday" onPress={add} loading={save.isPending} />
        </Card>
      )}
      <Card>
        <H2>{todayIst().slice(0, 4)} holidays</H2>
        {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
          !rows.length ? <Empty text="No company holidays added yet." /> :
          rows.map((h, i) => (
            <Row key={h.day} style={i === rows.length - 1 ? { borderBottomWidth: 0 } : undefined}
              onPress={isHr ? () => remove(h.day, h.name) : undefined}>
              <Body style={h.day < todayIst() ? { opacity: 0.5 } : undefined}>{h.name}</Body>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Body muted>{dateLabel(h.day)}</Body>
                {isHr && <Body style={{ color: tints.danger.fg }}>Remove</Body>}
              </View>
            </Row>
          ))}
      </Card>
    </Screen>
  );
}
