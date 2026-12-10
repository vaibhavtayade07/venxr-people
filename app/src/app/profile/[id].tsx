import { useLocalSearchParams } from 'expo-router';

import { ProfileView } from '../../components/ProfileView';
import { ErrorText, Loading, Screen } from '../../components/ui';
import { useEmployee } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';

export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useEmployee(id);
  return (
    <Screen>
      {q.isLoading ? <Loading /> : q.error || !q.data ? <ErrorText>{errorMessage(q.error)}</ErrorText> : <ProfileView employee={q.data} />}
    </Screen>
  );
}
