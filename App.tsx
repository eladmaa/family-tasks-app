import React from 'react';
import { ActivityIndicator, I18nManager, SafeAreaView, StyleSheet, Text } from 'react-native';
import { useSessionProfile } from './src/hooks/useSessionProfile';
import { ChildNavigatorScreen } from './src/screens/ChildNavigatorScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { ParentNavigatorScreen } from './src/screens/ParentNavigatorScreen';

I18nManager.allowRTL(true);

export default function App() {
  const { profile, loading } = useSessionProfile();

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" />
        <Text style={styles.hint}>טוען פרופיל משפחתי...</Text>
      </SafeAreaView>
    );
  }

  if (!profile) {
    return <LoginScreen />;
  }

  return profile.role === 'parent' ? (
    <ParentNavigatorScreen profile={profile} />
  ) : (
    <ChildNavigatorScreen profile={profile} />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  hint: { fontSize: 15, color: '#555', textAlign: 'center', marginTop: 10 },
});
