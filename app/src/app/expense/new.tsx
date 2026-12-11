import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Camera, ImagePlus, Info } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { DateField } from '../../components/DateField';
import { expenseRef, limitNote } from '../../components/ExpenseBits';
import { Body, Button, ErrorText, Field, Label, Loading, Screen, Segmented } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { addDays, inr, todayIst } from '../../lib/format';
import { type ReceiptPhoto, useCreateClaim, useEmployee, useExpenseCategories, useOpenAdvance, useRequestAdvance } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, space, tints } from '../../theme';

// New expense claim (design page 10), or an advance asked for up front (M5.7). The server re-checks category, amount,
// date and receipt ownership; a claim can go against the caller's open advance.
export default function NewExpense() {
  const me = useMe();
  const manager = useEmployee(me.manager_id);
  const cats = useExpenseCategories();
  const create = useCreateClaim();
  const request = useRequestAdvance();
  const openAdvance = useOpenAdvance();
  const today = todayIst();
  const [kind, setKind] = useState<'claim' | 'advance'>('claim');
  const [againstAdvance, setAgainstAdvance] = useState(false);
  const adv = openAdvance.data;
  const isAdvance = kind === 'advance';

  const [receipt, setReceipt] = useState<ReceiptPhoto | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [spentOn, setSpentOn] = useState(today);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!category && cats.data?.length) setCategory(cats.data[0].name);
  }, [cats.data, category]);

  const n = Number(amount.replace(/,/g, ''));
  const cat = cats.data?.find((c) => c.name === category);
  const note = limitNote(n, cat);

  async function pick(camera: boolean) {
    setError(null);
    const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return setError(camera ? 'Camera permission is needed to photograph the receipt.' : 'Photo access is needed to pick the receipt.');
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5 };
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    if (a.mimeType && !['image/jpeg', 'image/png'].includes(a.mimeType)) return setError('Please use a JPEG or PNG photo.');
    if (a.fileSize && a.fileSize > 5 * 1024 * 1024) return setError('Photo is over 5 MB. Please retake it.');
    setReceipt({ uri: a.uri, mimeType: a.mimeType });
  }

  async function submit() {
    setError(null);
    if (!category) return setError('Please choose a category.');
    if (!(n > 0)) return setError('Please enter the amount.');
    if (!description.trim()) return setError(isAdvance ? 'Please say what the advance is for.' : 'Please add a description.');
    try {
      const e = isAdvance
        ? await request.mutateAsync({ category, amount: n, description: description.trim() })
        : await create.mutateAsync({ category, amount: n, spentOn, description: description.trim(), receipt, advanceId: againstAdvance ? adv?.id : null });
      router.replace(`/expense/${e.id}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (cats.isLoading) return <Screen><Loading /></Screen>;
  if (cats.error || !cats.data?.length) {
    return <Screen><ErrorText>{cats.error ? `Could not load expense categories: ${errorMessage(cats.error)}` : 'No expense categories set up yet. Ask HR.'}</ErrorText></Screen>;
  }

  return (
    <Screen>
      <Segmented value={kind} onChange={setKind} options={[{ value: 'claim', label: 'Claim spent money' }, { value: 'advance', label: 'Ask for an advance' }]} />
      {isAdvance && adv && (
        <Body style={{ color: tints.warning.fg, marginBottom: space.sm }}>
          Your advance {expenseRef(adv)} is still open. Your manager settles it before you can ask for another.
        </Body>
      )}
      {!isAdvance && adv && (
        <View style={st.adv}>
          <Body style={{ flex: 1 }}>Paid from your advance {expenseRef(adv)} · {inr(adv.amount)}</Body>
          <Switch value={againstAdvance} onValueChange={setAgainstAdvance} trackColor={{ true: colors.navy }}
            accessibilityLabel={`Paid from your advance ${expenseRef(adv)}`} />
        </View>
      )}

      {!isAdvance && <Label>Receipt photo</Label>}
      {isAdvance ? null : receipt ? (
        <View style={st.receipt}>
          <Image source={{ uri: receipt.uri }} style={st.thumb} accessibilityLabel="Receipt photo" />
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={st.added}>Receipt added</Text>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Pressable onPress={() => pick(true)} accessibilityRole="button" hitSlop={8}><Text style={st.link}>Retake</Text></Pressable>
              <Pressable onPress={() => setReceipt(null)} accessibilityRole="button" hitSlop={8}><Text style={[st.link, { color: tints.danger.fg }]}>Remove</Text></Pressable>
            </View>
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: space.sm }}>
          <PickButton icon={Camera} label="Take photo" onPress={() => pick(true)} />
          <PickButton icon={ImagePlus} label="From gallery" onPress={() => pick(false)} />
        </View>
      )}

      <Label>Category</Label>
      <View style={st.grid}>
        {(cats.data ?? []).map((c) => {
          const on = c.name === category;
          return (
            <Pressable key={c.name} onPress={() => setCategory(c.name)} accessibilityRole="radio" accessibilityState={{ selected: on }}
              style={[st.option, on && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
              <Text style={[st.optTitle, on && { color: colors.white }]}>{c.name}</Text>
              <Text style={[st.optSub, on && { color: colors.white }]}>{c.limit_inr != null ? `Up to ${inr(c.limit_inr)}` : 'No set limit'}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Field label="Amount (₹)" value={amount} onChangeText={(v) => setAmount(v.replace(/[^0-9.,]/g, ''))} keyboardType="decimal-pad" placeholder="0" />
        </View>
        {!isAdvance && <DateField label="Date spent" value={spentOn} minimumDate={addDays(today, -90)} maximumDate={today} onChange={setSpentOn} />}
      </View>
      {note && !isAdvance && (
        <Body style={{ fontSize: 13, marginTop: -8, marginBottom: 12, color: note.over ? tints.warning.fg : tints.success.fg }}>
          {note.text}{note.over ? '. Your manager can still approve it.' : '.'}
        </Body>
      )}

      <Field label={isAdvance ? 'What is it for?' : 'Description'} value={description} onChangeText={setDescription} multiline maxLength={300}
        placeholder={isAdvance ? 'Client visit to Mumbai, 15–16 Dec: train and hotel' : 'Lunch with Nova Foods team, Q1 plan review'} />

      <View style={st.next}>
        <Text style={st.nextEyebrow}>WHAT HAPPENS NEXT</Text>
        <View style={st.steps}>
          <Step n={1} text={`${manager.data?.full_name.split(' ')[0] ?? 'HR'} approves`} />
          <Step n={2} text="They mark it paid" />
          <Step n={3} text={isAdvance ? 'Claim what you spend against it' : 'In your salary account'} />
        </View>
        {!receipt && !isAdvance && (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <Info color={tints.warning.fg} size={16} strokeWidth={2} style={{ marginTop: 2 }} />
            <Body style={{ flex: 1, fontSize: 12, color: tints.warning.fg }}>No receipt attached. Your manager will see that.</Body>
          </View>
        )}
      </View>

      <ErrorText>{error}</ErrorText>
      <Button
        label={isAdvance ? (n > 0 ? `Ask for advance · ${inr(n)}` : 'Ask for advance') : n > 0 ? `Submit claim · ${inr(n)}` : 'Submit claim'}
        onPress={submit} loading={create.isPending || request.isPending} disabled={isAdvance && Boolean(adv)} />
    </Screen>
  );
}

function PickButton({ icon: Icon, label, onPress }: { icon: typeof Camera; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [st.pick, pressed && { opacity: 0.7 }]}>
      <Icon color={colors.navy} size={24} strokeWidth={2} />
      <Text style={st.pickText}>{label}</Text>
    </Pressable>
  );
}

function Step({ n, text }: { n: number; text: string }) {
  return (
    <View style={st.step}>
      <View style={st.stepN}><Text style={st.stepNText}>{n}</Text></View>
      <Text style={st.stepText}>{text}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  adv: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm },
  pick: { flex: 1, alignItems: 'center', gap: 8, paddingVertical: 20, borderRadius: radius.input, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.periwinkle, backgroundColor: colors.white },
  pickText: { fontFamily: fonts.strong, fontSize: 13, color: colors.navy },
  receipt: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: radius.input, backgroundColor: tints.success.bg, marginBottom: space.sm },
  thumb: { width: 64, height: 80, borderRadius: 10, backgroundColor: colors.white },
  added: { fontFamily: fonts.strong, fontSize: 14, color: tints.success.fg },
  link: { fontFamily: fonts.strong, fontSize: 13, color: colors.link },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: space.sm },
  option: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.periwinkle, borderRadius: radius.input, padding: 14, gap: 2 },
  optTitle: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy },
  optSub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  next: { backgroundColor: colors.lavender, borderRadius: radius.card, padding: 16, gap: 10, marginBottom: 12 },
  nextEyebrow: { fontFamily: fonts.strong, fontSize: 12, letterSpacing: 1, color: colors.navy },
  steps: { flexDirection: 'row', gap: 8 },
  step: { flex: 1, gap: 6 },
  stepN: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  stepNText: { fontFamily: fonts.strong, fontSize: 12, color: colors.white },
  stepText: { fontFamily: fonts.body, fontSize: 12, color: colors.graphite },
});
