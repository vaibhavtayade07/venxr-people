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
// The Google module's native part is only in APK builds from versionCode 4 on. Loading it on an older
// 1.2.0 APK throws, so load it here and hide the Google button when it is missing (same JS for both via OTA).
type GoogleModule = typeof import('@react-native-google-signin/google-signin');
let google: GoogleModule | null = null;
try {
  google = require('@react-native-google-signin/google-signin') as GoogleModule;
} catch {
  google = null;
}
const GOOGLE_WEB_CLIENT_ID = google ? process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID : undefined;
if (google && GOOGLE_WEB_CLIENT_ID) google.GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, hostedDomain: 'venxr.tech' });

export default function Login() {
  const { blockedReason } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [useCode, setUseCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function validEmail(): string | null {
    const value = email.trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return value;
    setError('Enter your work email address.');
    return null;
  }

  async function signInWithPassword() {
    const value = validEmail();
    if (!value) return;
    if (!password) { setError('Enter your password.'); return; } // HR's temporary passwords are shorter than 8
    setBusy(true);
    setError(null);
    const { error: e } = await supabase.auth.signInWithPassword({ email: value, password });
    setBusy(false);
    if (e) setError(/invalid login credentials/i.test(e.message) ? 'Wrong email or password.' : errorMessage(e));
  }

  // Native Google sign-in gives an ID token; Supabase verifies it. The domain and employee check runs in
  // Postgres (0023); the email check here only gives a clearer message.
  async function signInWithGoogle() {
    if (!google) return;
    const { GoogleSignin, isErrorWithCode, statusCodes } = google;
    setError(null);
    try {
      await GoogleSignin.hasPlayServices();
      // Forget the last Google account so the picker opens and people choose which account to use.
      await GoogleSignin.signOut().catch(() => {});
      const res = await GoogleSignin.signIn();
      if (res.type !== 'success') return;
      if (!res.data.user.email.toLowerCase().endsWith('@venxr.tech')) {
        await GoogleSignin.signOut();
        setError('Use your @venxr.tech Google account.');
        return;
      }
      if (!res.data.idToken) throw new Error('Google did not return a sign-in token.');
      setBusy(true);
      const { error: e } = await supabase.auth.signInWithIdToken({ provider: 'google', token: res.data.idToken });
      setBusy(false);
      if (e) {
        await GoogleSignin.signOut();
        setError(/database error|signups not allowed|only for active/i.test(e.message) ? NOT_REGISTERED : errorMessage(e));
      }
    } catch (e) {
      setBusy(false);
      if (isErrorWithCode(e) && e.code === statusCodes.IN_PROGRESS) return;
      setError(errorMessage(e));
    }
  }

  async function sendCode() {
    const value = validEmail();
    if (!value) return;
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
            returnKeyType={useCode ? 'send' : 'next'}
            onSubmitEditing={useCode ? sendCode : undefined}
          />
          {!useCode && (
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoComplete="current-password"
              secureTextEntry
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={signInWithPassword}
            />
          )}
          <View style={st.hint}>
            <Lock color={colors.muted} size={14} strokeWidth={2} />
            <Body muted style={{ fontSize: 13 }}>Only emails registered by HR can sign in.</Body>
          </View>
          <ErrorText>{error ?? blockedReason}</ErrorText>
          <View style={{ height: space.sm }} />
          {useCode
            ? <Button label="Send code" onPress={sendCode} loading={busy} />
            : <Button label="Sign in" onPress={signInWithPassword} loading={busy} />}
          <View style={{ height: space.sm }} />
          <Button
            label={useCode ? 'Use my password instead' : 'Email me a code instead'}
            variant="secondary"
            onPress={() => { setError(null); setUseCode(!useCode); }}
          />
          {GOOGLE_WEB_CLIENT_ID && (
            <>
              <View style={{ height: space.sm }} />
              <Button label="Continue with Google" variant="secondary" onPress={signInWithGoogle} disabled={busy} />
            </>
          )}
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
