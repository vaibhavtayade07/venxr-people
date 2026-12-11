import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { AuthHero } from '../components/AuthHero';
import { Body, Button, ErrorText, Field } from '../components/ui';
import { useAuth } from '../lib/auth';
import { errorMessage, supabase } from '../lib/supabase';
import { colors, space } from '../theme';

const MIN_LENGTH = 8;
const TEMPORARY = '123456';

// Shown instead of the app while employees.must_change_password is set (0024): the person signed in
// with a temporary password from HR and must pick their own. Postgres clears the flag when the password
// really changes; refreshMe() then reads it and the root layout opens the app.
export default function SetPassword() {
  const { me, signOut, refreshMe } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (password.length < MIN_LENGTH) { setError(`Password must be at least ${MIN_LENGTH} characters.`); return; }
    if (password === TEMPORARY || /^(\d)\1+$|^0?123456789?$/.test(password)) { setError('Pick a password that is harder to guess.'); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    setError(null);
    try {
      const { error: e } = await supabase.auth.updateUser({ password });
      if (e) throw e;
      await refreshMe();
    } catch (e) {
      setError(/should be different/i.test(errorMessage(e)) ? 'Pick a password different from the temporary one.' : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={st.root}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <AuthHero title="Set your own" highlight="password." />
        <View style={st.form}>
          <Body muted style={{ marginBottom: space.sm }}>
            {me?.full_name ? `Hi ${me.full_name.split(' ')[0]}, you` : 'You'} signed in with a temporary password. Choose your own to continue. At least {MIN_LENGTH} characters.
          </Body>
          <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" />
          <Field label="Confirm password" value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={save} />
          <ErrorText>{error}</ErrorText>
          <View style={{ height: space.sm }} />
          <Button label="Save and continue" onPress={save} loading={busy} />
          <View style={{ height: space.sm }} />
          <Button label="Sign out" variant="secondary" onPress={signOut} disabled={busy} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  form: { padding: space.md },
});
