import { Stack, useLocalSearchParams } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { expenseRef, limitNote } from '../../components/ExpenseBits';
import { Body, Button, Card, ErrorText, H2, Loading, Row, Screen, StatusChip } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { dateLabel, inr, longDateLabel, timeIst } from '../../lib/format';
import { useExpense, useExpenseCategories, useReceiptUrl, useWithdrawClaim } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, tints } from '../../theme';

const day = (iso: string | null) => (iso ? dateLabel(iso.slice(0, 10)) : '');

// Claim detail (design page 12): progress, details, receipt, withdraw while it waits.
export default function ExpenseDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const q = useExpense(id);
  const cats = useExpenseCategories();
  const withdraw = useWithdrawClaim();
  const [showReceipt, setShowReceipt] = useState(false);
  const receipt = useReceiptUrl(showReceipt ? q.data?.receipt_path ?? null : null);
  const [error, setError] = useState<string | null>(null);

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.error || !q.data) return <Screen><ErrorText>{q.error ? errorMessage(q.error) : 'Claim not found'}</ErrorText></Screen>;
  const e = q.data;
  const mine = e.employee_id === me.id;
  const note = limitNote(Number(e.amount), cats.data?.find((c) => c.name === e.category));

  const steps = [
    { label: 'Submitted', sub: `${day(e.created_at)}, ${timeIst(e.created_at)} · ${e.receipt_path ? 'receipt attached' : 'no receipt'}`, done: true },
    e.status === 'rejected'
      ? { label: `Rejected${e.decider ? ` by ${e.decider.full_name}` : ''}`, sub: e.reject_reason ?? '', done: true, bad: true }
      : e.status === 'withdrawn'
        ? { label: 'Withdrawn', sub: 'You withdrew this claim', done: true, bad: true }
        : {
          label: 'Approved by manager',
          sub: e.decided_at ? `${e.decider?.full_name ?? ''} · ${day(e.decided_at)}` : `With ${e.approver?.full_name ?? 'HR'} since ${day(e.created_at)}`,
          done: Boolean(e.decided_at),
        },
    ...(e.status === 'rejected' || e.status === 'withdrawn' ? [] : [{
      label: 'Paid by Finance', sub: e.paid_at ? `Paid to your salary account · ${day(e.paid_at)}` : 'Paid to your salary account in the next run',
      done: e.status === 'paid',
    }]),
  ];

  function onWithdraw() {
    Alert.alert('Withdraw this claim?', 'You can submit a new one later.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Withdraw', style: 'destructive', onPress: () => withdraw.mutate(e.id, { onError: (x) => setError(errorMessage(x)) }) },
    ]);
  }

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Stack.Screen options={{ title: `Claim ${expenseRef(e)}` }} />
      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1 }}>
            {!mine && <Body muted>{e.employee?.full_name}</Body>}
            <H2>{e.description}</H2>
          </View>
          <StatusChip status={e.status} />
        </View>
        <Text style={st.amount}>{inr(e.amount)}</Text>
      </Card>

      <Card>
        <H2>Status</H2>
        {steps.map((s, i) => (
          <View key={s.label} style={st.step}>
            <View style={{ alignItems: 'center' }}>
              <View style={[st.dot, s.done && { backgroundColor: 'bad' in s && s.bad ? tints.danger.fg : colors.emerald, borderColor: 'transparent' }]}>
                {s.done && <Check color={colors.white} size={12} strokeWidth={3} />}
              </View>
              {i < steps.length - 1 && <View style={st.rail} />}
            </View>
            <View style={{ flex: 1, paddingBottom: 14 }}>
              <Text style={[st.stepLabel, !s.done && { color: colors.muted }]}>{s.label}</Text>
              <Body muted style={{ fontSize: 12 }}>{s.sub}</Body>
            </View>
          </View>
        ))}
      </Card>

      <Card>
        <H2>Details</H2>
        <Row><Body muted>Category</Body><Body>{e.category}</Body></Row>
        <Row><Body muted>Date spent</Body><Body>{longDateLabel(e.spent_on)}</Body></Row>
        {note && (
          <Row><Body muted>Policy limit</Body><Body style={{ color: note.over ? tints.warning.fg : tints.success.fg }}>{note.over ? 'Over limit' : 'Within limit'}</Body></Row>
        )}
        <Row style={{ borderBottomWidth: 0 }}>
          <Body muted>Receipt</Body>
          {e.receipt_path ? (
            <Pressable onPress={() => setShowReceipt((v) => !v)} accessibilityRole="button" hitSlop={8}>
              <Text style={st.link}>{showReceipt ? 'Hide' : 'View'}</Text>
            </Pressable>
          ) : <Body style={{ color: tints.warning.fg }}>Not attached</Body>}
        </Row>
        {showReceipt && (receipt.isLoading ? <Loading /> : receipt.error ? <ErrorText>{errorMessage(receipt.error)}</ErrorText> : receipt.data ? (
          <Image source={{ uri: receipt.data }} style={st.receipt} resizeMode="contain" accessibilityLabel="Receipt photo" />
        ) : null)}
      </Card>

      <ErrorText>{error}</ErrorText>
      {mine && e.status === 'submitted' && (
        <Button label="Withdraw" variant="secondary" color={tints.danger.fg} onPress={onWithdraw} loading={withdraw.isPending} />
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  amount: { fontFamily: fonts.display, fontSize: 32, color: colors.navy, marginTop: 6 },
  step: { flexDirection: 'row', gap: 12 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.periwinkle, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white },
  rail: { flex: 1, width: 2, backgroundColor: colors.periwinkle, marginVertical: 2 },
  stepLabel: { fontFamily: fonts.strong, fontSize: 14, color: colors.graphite },
  link: { fontFamily: fonts.strong, fontSize: 14, color: colors.link },
  receipt: { width: '100%', height: 360, borderRadius: radius.input, backgroundColor: colors.bg, marginTop: 8 },
});
