import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Body, Button, Card, ErrorText, H2, Screen } from '../components/ui';
import { openSettings } from '../lib/geo';
import { useAcceptConsent } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { space } from '../theme';

// Location consent v1 (PRD M1-2, §14). Changing this text means a new consent version.
const SECTIONS = [
  { h: 'What we collect', b: 'Your GPS coordinates, only at the moment you tap Check in or Check out. Nothing in the background.' },
  { h: 'Why', b: 'To confirm you are at the Venxr office when you check in (or at home on an approved WFH day).' },
  { h: 'Who can see it', b: 'You, your managers in your reporting line, and HR.' },
  { h: 'How long we keep it', b: 'As part of your attendance record while you work at Venxr, stored in India (Mumbai region).' },
];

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
      {SECTIONS.map((x) => (
        <Card key={x.h}>
          <H2>{x.h}</H2>
          <Body>{x.b}</Body>
        </Card>
      ))}
      <ErrorText>{error}</ErrorText>
      <Button label="I agree" onPress={agree} loading={accept.isPending} />
      <View style={{ height: space.xs }} />
      <Button label="Not now" variant="secondary" onPress={() => setDeclined(true)} />
    </Screen>
  );
}
