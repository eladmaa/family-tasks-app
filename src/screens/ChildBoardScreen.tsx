import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, RefreshControl, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../lib/supabase';
import { Profile, TaskItem } from '../types/database';

interface Props {
  profile: Profile;
}

export function ChildBoardScreen({ profile }: Props) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const fetchTasks = useCallback(async () => {
    setRefreshing(true);
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('family_id', profile.family_id)
      .order('updated_at', { ascending: false });

    if (error) {
      Alert.alert('שגיאה', error.message);
    } else {
      setTasks((data ?? []) as TaskItem[]);
    }
    setRefreshing(false);
  }, [profile.family_id]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  async function claimTask(taskId: string) {
    const { error } = await supabase
      .from('tasks')
      .update({
        assigned_to_user_id: profile.id,
        status: 'in_progress',
        updated_at: new Date().toISOString(),
      })
      .eq('id', taskId);

    if (error) {
      Alert.alert('לא ניתן לקחת משימה', error.message);
      return;
    }
    fetchTasks();
  }

  async function submitTaskWithPhoto(task: TaskItem) {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('נדרשת גישה למצלמה', 'אפשר הרשאת מצלמה כדי לצלם הוכחת ביצוע.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      quality: 0.7,
      allowsEditing: false,
    });

    if (result.canceled || !result.assets[0]) return;

    const asset = result.assets[0];
    const filePath = `${profile.family_id}/${profile.id}/${task.id}_${Date.now()}.jpg`;
    const response = await fetch(asset.uri);
    const arrayBuffer = await response.arrayBuffer();

    const { error: uploadError } = await supabase.storage
      .from('task-proofs')
      .upload(filePath, arrayBuffer, { contentType: 'image/jpeg' });

    if (uploadError) {
      Alert.alert('שגיאה בהעלאת תמונה', uploadError.message);
      return;
    }

    const { error: updateError } = await supabase
      .from('tasks')
      .update({
        assigned_to_user_id: profile.id,
        proof_image_url: filePath,
        status: 'submitted',
        updated_at: new Date().toISOString(),
      })
      .eq('id', task.id);

    if (updateError) {
      Alert.alert('שגיאה בשליחה לאישור', updateError.message);
      return;
    }

    Alert.alert('נשלח לאישור', 'התמונה נשלחה למנהלי הצוות.');
    fetchTasks();
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerCard}>
        <Text style={styles.greeting}>שלום, {profile.display_name}</Text>
        <Text style={styles.stats}>
          יתרה: {profile.points_balance} נק׳ | רצף: {profile.current_streak} ימים
        </Text>
      </View>

      <FlatList
        data={tasks}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={fetchTasks} />}
        renderItem={({ item }) => {
          const canClaim = item.assignment_type === 'open' && item.status === 'open';
          const isMine = item.assigned_to_user_id === profile.id;
          const canSubmit =
            isMine && ['open', 'in_progress', 'needs_revision'].includes(item.status);

          return (
            <View style={styles.taskCard}>
              <Text style={styles.taskTitle}>{item.title}</Text>
              <Text style={styles.meta}>
                ניקוד: {item.points_base} | סטטוס: {item.status}
              </Text>
              {item.parent_note ? (
                <Text style={styles.note}>הערת הורה: {item.parent_note}</Text>
              ) : null}

              <View style={styles.actions}>
                {canClaim ? (
                  <TouchableOpacity style={styles.btnPrimary} onPress={() => claimTask(item.id)}>
                    <Text style={styles.btnText}>שייך אליי</Text>
                  </TouchableOpacity>
                ) : null}

                {canSubmit ? (
                  <TouchableOpacity
                    style={styles.btnSecondary}
                    onPress={() => submitTaskWithPhoto(item)}
                  >
                    <Text style={styles.btnText}>צלם ושלח לאישור</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f7f9', padding: 16 },
  headerCard: { backgroundColor: '#fff', padding: 16, borderRadius: 12, marginBottom: 12 },
  greeting: { fontSize: 20, fontWeight: '700' },
  stats: { fontSize: 15, marginTop: 4, color: '#333' },
  taskCard: { backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10 },
  taskTitle: { fontSize: 17, fontWeight: '600' },
  meta: { fontSize: 13, color: '#666', marginTop: 4 },
  note: { fontSize: 13, color: '#b45309', marginTop: 6 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btnPrimary: { backgroundColor: '#2563eb', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  btnSecondary: { backgroundColor: '#059669', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '600' },
});
