import { File } from 'expo-file-system';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FileText } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DateField } from '../components/DateField';
import { Body, Button, Card, ErrorText, Field, Hero, Label, Loading, Screen } from '../components/ui';
import { todayIst } from '../lib/format';
import { usePolicy, useSavePolicy } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Policy, PolicyCategory } from '../lib/types';
import { colors, fonts, radius, space } from '../theme';

const CATS: { value: PolicyCategory; label: string }[] = [
  { value: 'time_off', label: 'Time off' }, { value: 'money', label: 'Money' }, { value: 'conduct', label: 'Conduct' },
];
const MAX_PDF = 10 * 1024 * 1024; // the bucket's limit (0017)

// M6.1: HR adds a policy (no slug) or edits one: title, category, effective date, a PDF, and the text Pipo reads.
// A new PDF or new text publishes a new version, and everyone is asked to read it again.
export default function PolicyEdit() {
  const { slug } = useLocalSearchParams<{ slug?: string }>();
  const q = usePolicy(slug ?? '');
  if (slug && q.isLoading) return <Screen><Loading /></Screen>;
  if (slug && (q.error || !q.data)) return <Screen><ErrorText>{q.error ? errorMessage(q.error) : 'Policy not found'}</ErrorText></Screen>;
  return <Form initial={slug ? q.data ?? null : null} />;
}

function Form({ initial }: { initial: Policy | null }) {
  const save = useSavePolicy();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [category, setCategory] = useState<PolicyCategory>(initial?.category ?? 'conduct');
  const [effective, setEffective] = useState(initial?.effective_date ?? todayIst());
  const [body, setBody] = useState(initial?.body ?? '');
  const [pdf, setPdf] = useState<File | null>(null);
  const [error, setError] = useState('');

  const pick = async () => {
    try {
      const res = await File.pickFileAsync({ mimeTypes: 'application/pdf' });
      if (res.canceled) return;
      if (res.result.size > MAX_PDF) return setError('The PDF must be 10 MB or smaller.');
      setPdf(res.result);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const submit = () => {
    if (!title.trim() || !body.trim()) return setError('Add a title and the text Pipo should read.');
    setError('');
    save.mutate(
      { slug: initial?.slug ?? null, title, category, effective_date: effective, body, pdf_path: initial?.pdf_path ?? null, pdf },
      { onSuccess: (s) => router.replace(`/policy/${s}`), onError: (e) => setError(errorMessage(e)) },
    );
  };

  const pdfLabel = pdf ? pdf.name : initial?.pdf_path ? 'Current PDF attached' : 'No PDF yet';
  return (
    <Screen hero={<Hero underHeader eyebrow="HR documents" title={initial ? 'Edit policy' : 'Add policy'} />}>
      <Stack.Screen options={{ title: '' }} />
      <Card>
        <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Travel policy" />
        <Label>Category</Label>
        <View style={st.chips} accessibilityRole="radiogroup">
          {CATS.map((c) => {
            const on = c.value === category;
            return (
              <Pressable key={c.value} onPress={() => setCategory(c.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                style={[st.chip, on && st.chipOn]}>
                <Text style={[st.chipText, on && { color: colors.white }]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <DateField label="Effective from" value={effective} onChange={setEffective} />

        <Label>PDF</Label>
        <View style={st.pdf}>
          <FileText color={colors.navy} size={20} />
          <Text style={st.pdfName} numberOfLines={1}>{pdfLabel}</Text>
        </View>
        <Button label={initial?.pdf_path || pdf ? 'Replace PDF' : 'Choose PDF'} variant="secondary" onPress={pick} />

        <View style={{ height: space.sm }} />
        <Field label="Text Pipo reads" value={body} onChangeText={setBody} multiline
          placeholder="Paste the policy text or its key rules. Pipo answers questions from this text." />
        <Body muted>Saving a new PDF or new text publishes a new version. Everyone is asked to read it again.</Body>
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button label={initial ? 'Save policy' : 'Publish policy'} onPress={submit} loading={save.isPending} />
    </Screen>
  );
}

const st = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: space.sm },
  chip: { borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { fontFamily: fonts.strong, fontSize: 13, color: colors.navy },
  pdf: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  pdfName: { flex: 1, fontFamily: fonts.body, fontSize: 15, color: colors.graphite },
});
