import { router, type Href } from 'expo-router';
import { View } from 'react-native';

import { Body, Empty, ErrorText, Loading, Row, Screen } from '../components/ui';
import { useMarkRead, useNotifications } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { colors, fonts } from '../theme';

export default function Notifications() {
  const q = useNotifications();
  const markRead = useMarkRead();

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
        !q.data?.length ? <Empty text="No notifications yet." /> :
        q.data.map((n) => (
          <Row key={n.id} onPress={() => {
            if (!n.read_at) markRead.mutate(n.id);
            if (n.link) router.push(n.link as Href);
          }}>
            <View style={{ flex: 1 }}>
              <Body style={{ fontFamily: n.read_at ? fonts.body : fonts.button, color: colors.navy }}>{n.title}</Body>
              {n.body ? <Body muted>{n.body}</Body> : null}
            </View>
            {!n.read_at && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.coral }} accessibilityLabel="Unread" />}
          </Row>
        ))}
    </Screen>
  );
}
