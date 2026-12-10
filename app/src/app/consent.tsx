import * as Location from 'expo-location';
import { router } from 'expo-router';
import { Check, Clock, Database, Laptop, Lock, MapPin } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, H2, IconTile, Screen } from '../components/ui';
import { openSettings } from '../lib/geo';
import { useAcceptConsent } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { colors, fonts, space, tints } from '../theme';

// Location consent v1 (PRD M1-2, §14). Changing this text means a new consent version.
const SECTIONS = [
  { icon: Clock, tint: 'info', h: 'What we collect', b: 'Your GPS coordinates, only at the moment you tap Check in or Check out. Nothing in the background.' },
  { icon: Laptop, tint: 'success', h: 'Why', b: 'To confirm you are at the Venxr office when you check in (or at home on an approved WFH day).' },
  { icon: Lock, tint: 'leave', h: 'Who can see it', b: 'You, your managers in your reporting line, and HR.' },
  { icon: Database, tint: 'neutral', h: 'How long we keep it', b: 'As part of your attendance record while you work at Venxr, stored in India (Mumbai region).' },
] as const;

export default function Consent() {
  const accept = useAcceptConsent();
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function agree() {
    setError(null);
    try {
      await accept.mutateAsync();
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setDeclined(true);
        return;
      }
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (declined) {
    return (
      <Screen>
        <Card>
          <H2>Location is needed to check in</H2>
          <Body>Venxr People checks your location only when you tap Check in or Check out. You can allow it any time in Settings.</Body>
          <View style={{ height: space.sm, }} />
          <Button label="Open settings" onPress={openSettings} />
          <View style={{ height: space.xs }} />
          <Button label="Not now" variant="secondary" onPress={() => router.back()} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={st.art} accessible={false}>
        <View style={st.ring}>
          <View style={st.pin}><MapPin color={colors.white} size={28} strokeWidth={2} /></View>
        </View>
        <View style={st.check}><Check color={tints.success.fg} size={18} strokeWidth={2.5} /></View>
      </View>
      <Text style={st.title} accessibilityRole="header">Allow location at check-in</Text>
      <Body muted style={st.sub}>Venxr People checks you are inside the office boundary before you check in.</Body>
      {SECTIONS.map((x) => (
        <Card key={x.h} style={st.item}>
          <IconTile icon={x.icon} tint={x.tint} />
          <View style={{ flex: 1 }}>
            <Body style={{ fontFamily: fonts.strong, color: colors.navy }}>{x.h}</Body>
            <Body>{x.b}</Body>
          </View>
        </Card>
      ))}
      <ErrorText>{error}</ErrorText>
      <View style={{ height: space.xs }} />
      <Button label="I agree, allow at check-in" onPress={agree} loading={accept.isPending} />
      <View style={{ height: 12 }} />
      <Button label="Not now" variant="secondary" onPress={() => setDeclined(true)} />
    </Screen>
  );
}

const st = StyleSheet.create({
  art: { alignSelf: 'center', width: 200, height: 200, borderRadius: 100, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center', marginTop: space.sm },
  ring: { width: 146, height: 146, borderRadius: 73, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.muted, alignItems: 'center', justifyContent: 'center' },
  pin: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  check: { position: 'absolute', top: 20, right: 6, width: 34, height: 34, borderRadius: 17, backgroundColor: tints.success.bg, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 36, color: colors.navy, textAlign: 'center', marginTop: space.md },
  sub: { textAlign: 'center', marginTop: space.xs, marginBottom: space.md, fontSize: 15 },
  item: { flexDirection: 'row', gap: 14, alignItems: 'flex-start', borderWidth: 0 },
});
