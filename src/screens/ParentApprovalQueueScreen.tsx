import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, RefreshControl, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';
import { Profile, TaskItem } from '../types/database';

interface Props {
  profile: Profile;
}

export function ParentApprovalQueueScreen({ profile }: Props) {
  const [submittedTasks, setSubmittedTasks] = useState<TaskItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadQueue = useCallback(async () => {
    setRefreshing(true);
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('family_id', profile.family_id)
      .eq('status', 'submitted')
      .order('updated_at', { ascending: true });

    if (error) {
      Alert.alert('שגיאה', error.message);
    } else {
      setSubmittedTasks((data ?? []) as TaskItem[]);
    }
    setRefreshing(false);
  }, [profile.family_id]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  async function handleApprove(taskId: string) {
    const { error } = await supabase.rpc('approve_task', {
      p_task_id: taskId,
      p_extra_bonus: 0,
      p_parent_note: 'אושר',
    });

    if (error) {
      Alert.alert('שגיאה באישור', error.message);
      return;
    }
    loadQueue();
  }

  async function handleRevision(taskId: string) {
    const { error } = await supabase.rpc('request_task_revision', {
      p_task_id: taskId,
      p_parent_note: 'נא לצלם שוב לאחר השלמת הפרטים האחרונים',
    });

    if (error) {
      Alert.alert('שגיאה בהחזרה לתיקון', error.message);
      return;
    }
    loadQueue();
  }

  return (
    <SafeAreaView style={styles.container}>
      <Text style={styles.header}>תור אישורים — {profile.display_name}</Text>

      <FlatList
        data={submittedTasks}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadQueue} />}
        ListEmptyComponent={<Text style={styles.empty}>אין משימות שממתינות לאישור כרגע.</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.meta}>ניקוד בסיס: {item.points_base}</Text>
            {item.proof_image_url ? (
              <Text style={styles.path}>קובץ הוכחה: {item.proof_image_url}</Text>
            ) : null}

            <View style={styles.actions}>
              <TouchableOpacity style={styles.approveBtn} onPress={() => handleApprove(item.id)}>
                <Text style={styles.btnText}>אשר וזכה נקודות</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.revisionBtn} onPress={() => handleRevision(item.id)}>
                <Text style={styles.btnText}>החזר לתיקון</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f7f9', padding: 16 },
  header: { fontSize: 20, fontWeight: '700', marginBottom: 12 },
  empty: { fontSize: 15, color: '#666', textAlign: 'center', marginTop: 32 },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10 },
  title: { fontSize: 17, fontWeight: '600' },
  meta: { fontSize: 13, color: '#555', marginTop: 4 },
  path: { fontSize: 12, color: '#475569', marginTop: 4 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  approveBtn: { backgroundColor: '#16a34a', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  revisionBtn: { backgroundColor: '#d97706', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '600' },
});
