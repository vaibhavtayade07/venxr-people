import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Body, Button, ErrorText, Field } from '../components/ui';
import { useAuth } from '../lib/auth';
import { errorMessage, supabase } from '../lib/supabase';
import { colors, fonts, space } from '../theme';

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
    <SafeAreaView style={st.root}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={st.inner}>
        <View style={st.brand}>
          <Text style={st.logo}>Venxr People</Text>
          <Body muted>Attendance, leave and WFH in one place.</Body>
        </View>
        <Field
          label="Work email"
          value={email}
          onChangeText={setEmail}
          placeholder="you@venxr.com"
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          returnKeyType="send"
          onSubmitEditing={sendCode}
        />
        <ErrorText>{error ?? blockedReason}</ErrorText>
        <Button label="Send code" onPress={sendCode} loading={busy} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  inner: { flex: 1, justifyContent: 'center', padding: space.md },
  brand: { marginBottom: space.lg },
  logo: { fontFamily: fonts.heading, fontSize: 34, color: colors.navy, marginBottom: space.xs },
});
