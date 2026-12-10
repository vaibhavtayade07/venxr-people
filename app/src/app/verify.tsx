import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AuthHero } from '../components/AuthHero';
import { Body, Button, ErrorText, Field } from '../components/ui';
import { errorMessage, supabase } from '../lib/supabase';
import { colors, fonts, space } from '../theme';

const RESEND_AFTER_S = 60;

export default function Verify() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(RESEND_AFTER_S);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function verify(value = code) {
    if (!/^\d{6}$/.test(value)) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.verifyOtp({ email, token: value, type: 'email' });
    setBusy(false);
    // On success the auth gate swaps to the signed-in screens.
    if (e) setError(/expired|invalid/i.test(e.message) ? 'That code is wrong or expired. Try again or resend.' : errorMessage(e));
  }

  async function resend() {
    setError(null);
    const { error: e } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (e) setError(errorMessage(e));
    else setWait(RESEND_AFTER_S);
  }

  // Signed-out "/" can land here first (tabs are guarded); without an email there is nothing to verify.
  if (!email) return <Redirect href="/sign-in" />;

  return (
    <ScrollView style={st.root} contentContainerStyle={{ paddingBottom: space.xl }} keyboardShouldPersistTaps="handled">
      <AuthHero title="Check your" highlight="email." features={false} />
      <View style={st.inner}>
        <Body muted>We sent a 6-digit code to <Body style={{ fontFamily: fonts.strong, color: colors.navy }}>{email}</Body>.</Body>
        <View style={{ height: space.md }} />
        <Field
          label="Code"
          value={code}
          onChangeText={(t) => {
            const digits = t.replace(/\D/g, '').slice(0, 6);
            setCode(digits);
            if (digits.length === 6) verify(digits);
          }}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
          placeholder="123456"
          autoFocus
        />
        <ErrorText>{error}</ErrorText>
        <Button label="Sign in" onPress={() => verify()} loading={busy} />
        <View style={{ height: space.sm }} />
        <Button
          label={wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
          variant="secondary"
          onPress={resend}
          disabled={wait > 0}
        />
        <View style={{ height: space.sm }} />
        <Button label="Use a different email" variant="secondary" onPress={() => router.replace('/sign-in')} />
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: { paddingHorizontal: space.md, paddingTop: 30 },
});
