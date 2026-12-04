import React from 'react';
import { ActivityIndicator, I18nManager, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { useSessionProfile } from './src/hooks/useSessionProfile';
import { ChildBoardScreen } from './src/screens/ChildBoardScreen';
import { ParentApprovalQueueScreen } from './src/screens/ParentApprovalQueueScreen';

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
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.title}>ניהול משימות משפחתי</Text>
        <Text style={styles.hint}>יש להתחבר לחשבון משפחתי כדי להמשיך.</Text>
      </SafeAreaView>
    );
  }

  return profile.role === 'parent' ? (
    <ParentApprovalQueueScreen profile={profile} />
  ) : (
    <ChildBoardScreen profile={profile} />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  title: { fontSize: 22, fontWeight: '700', marginBottom: 8 },
  hint: { fontSize: 15, color: '#555', textAlign: 'center' },
});
