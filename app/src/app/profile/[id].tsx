import { useLocalSearchParams } from 'expo-router';

import { ProfileHero, ProfileView } from '../../components/ProfileView';
import { ErrorText, Loading, Screen } from '../../components/ui';
import { useEmployee } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';

export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useEmployee(id);
  if (q.isLoading || q.error || !q.data) {
    return <Screen>{q.isLoading ? <Loading /> : <ErrorText>{errorMessage(q.error)}</ErrorText>}</Screen>;
  }
  return (
    <Screen hero={<ProfileHero employee={q.data} underHeader />}>
      <ProfileView employee={q.data} />
    </Screen>
  );
}
