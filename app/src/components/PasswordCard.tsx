import { FunctionsHttpError } from '@supabase/supabase-js';
import { useState } from 'react';
import { Alert } from 'react-native';

import { errorMessage, supabase } from '../lib/supabase';
import { Body, Button, Card, ErrorText, Field, H2 } from './ui';

const MIN_LENGTH = 8;

// Super admin sets someone's password (Edge Function admin-set-password checks the role server-side),
// or a person changes their own (employeeId omitted).
export function PasswordCard({ employeeId }: { employeeId?: string }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = employeeId ? 'Set password' : 'Change password';

  async function save() {
    if (password.length < MIN_LENGTH) { setError(`Password must be at least ${MIN_LENGTH} characters.`); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    setError(null);
    try {
      if (employeeId) {
        const { error: e } = await supabase.functions.invoke('admin-set-password', { body: { employeeId, password } });
        if (e instanceof FunctionsHttpError) throw new Error((await e.context.json().catch(() => null))?.error ?? 'Could not set the password.');
        if (e) throw e;
      } else {
        const { error: e } = await supabase.auth.updateUser({ password });
        if (e) throw e;
      }
      setOpen(false); setPassword(''); setConfirm('');
      Alert.alert(employeeId ? 'Password set' : 'Password changed');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open) return <Button label={title} variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <Card style={{ marginTop: 16 }}>
      <H2>{title}</H2>
      <Body muted style={{ fontSize: 13, marginBottom: 8 }}>At least {MIN_LENGTH} characters.</Body>
      <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" />
      <Field label="Confirm password" value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" autoComplete="new-password" onSubmitEditing={save} />
      <ErrorText>{error}</ErrorText>
      <Button label="Save" onPress={save} loading={busy} />
      <Button label="Cancel" variant="secondary" onPress={() => { setOpen(false); setError(null); }} />
    </Card>
  );
}
