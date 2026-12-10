import { router } from 'expo-router';
import { Lock } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { AuthHero } from '../components/AuthHero';
import { Body, Button, ErrorText, Field } from '../components/ui';
import { useAuth } from '../lib/auth';
import { errorMessage, supabase } from '../lib/supabase';
import { colors, space } from '../theme';

const NOT_REGISTERED = 'This email is not registered with Venxr People. Contact HR.';

export default function Login() {
  const { blockedReason } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendCode() {
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError('Enter your work email address.');
      return;
    }
    setBusy(true);
    setError(null);
    // shouldCreateUser: false — only seeded employees can sign in (sign-ups are also disabled server-side).
    const { error: e } = await supabase.auth.signInWithOtp({ email: value, options: { shouldCreateUser: false } });
    setBusy(false);
    if (e) {
      const notFound = /signups not allowed|user not found|not allowed for otp/i.test(e.message);
      setError(notFound ? NOT_REGISTERED : errorMessage(e));
      return;
    }
    router.push({ pathname: '/verify', params: { email: value } });
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={st.root}>
      <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <AuthHero title="Attendance, leave and more — in" highlight="one place." />
        <View style={st.form}>
          <Field
            label="Work email"
            value={email}
            onChangeText={setEmail}
            placeholder="you@venxr.tech"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={sendCode}
          />
          <View style={st.hint}>
            <Lock color={colors.muted} size={14} strokeWidth={2} />
            <Body muted style={{ fontSize: 13 }}>Only emails registered by HR can sign in.</Body>
          </View>
          <ErrorText>{error ?? blockedReason}</ErrorText>
          <View style={{ height: space.sm }} />
          <Button label="Send code" onPress={sendCode} loading={busy} />
        </View>
        <Body muted style={st.footer}>Trouble signing in? Contact your HR team.</Body>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  form: { paddingHorizontal: space.md, paddingTop: 30 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -8 },
  footer: { marginTop: 'auto', paddingVertical: 28, textAlign: 'center', fontSize: 13 },
});
