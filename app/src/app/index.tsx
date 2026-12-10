import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, space } from '../theme';

export default function Home() {
  return (
    <View style={styles.root}>
      <Text style={styles.title}>Venxr People</Text>
      <Text style={styles.body}>Attendance, leave and WFH in one place.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.md, backgroundColor: colors.bg },
  title: { fontFamily: fonts.heading, fontSize: 28, color: colors.navy, marginBottom: space.xs },
  body: { fontFamily: fonts.body, fontSize: 16, color: colors.graphite },
});
