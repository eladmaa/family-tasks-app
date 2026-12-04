import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../lib/supabase';
import { Profile, TaskItem } from '../types/database';

interface Props {
  profile: Profile;
}

export function ChildBoardScreen({ profile }: Props) {
  const [currentProfile, setCurrentProfile] = useState<Profile>(profile);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    setCurrentProfile(profile);
  }, [profile]);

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

  const fetchProfile = useCallback(async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', profile.id)
      .single();

    if (!error && data) {
      setCurrentProfile(data as Profile);
    }
  }, [profile.id]);

  useEffect(() => {
    fetchTasks();
    fetchProfile();

    const channel = supabase
      .channel(`child-board-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
          filter: `family_id=eq.${profile.family_id}`,
        },
        () => {
          fetchTasks();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${profile.id}`,
        },
        () => {
          fetchProfile();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchProfile, fetchTasks, profile.family_id, profile.id]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSigningOut(false);
      Alert.alert('התנתקות נכשלה', error.message);
    }
  }

  async function claimTask(taskId: string) {
    const { error } = await supabase
      .from('tasks')
      .update({
        assigned_to_user_id: currentProfile.id,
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
    const filePath = `${currentProfile.family_id}/${currentProfile.id}/${task.id}_${Date.now()}.jpg`;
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
        assigned_to_user_id: currentProfile.id,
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
        <View style={styles.headerTop}>
          <View>
            <Text style={styles.greeting}>שלום, {currentProfile.display_name}</Text>
            <Text style={styles.stats}>
              יתרה: {currentProfile.points_balance} נק׳ | רצף: {currentProfile.current_streak} ימים
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.signOutBtn, signingOut && styles.btnDisabled]}
            onPress={handleSignOut}
            disabled={signingOut}
          >
            {signingOut ? (
              <ActivityIndicator size="small" color="#374151" />
            ) : (
              <Text style={styles.signOutText}>התנתק</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={tasks}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              fetchTasks();
              fetchProfile();
            }}
          />
        }
        renderItem={({ item }) => {
          const canClaim = item.assignment_type === 'open' && item.status === 'open';
          const isMine = item.assigned_to_user_id === currentProfile.id;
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
  headerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  greeting: { fontSize: 20, fontWeight: '700', textAlign: 'right' },
  stats: { fontSize: 15, marginTop: 4, color: '#333', textAlign: 'right' },
  signOutBtn: {
    backgroundColor: '#f3f4f6',
    borderWidth: 1,
    borderColor: '#d1d5db',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  signOutText: { color: '#374151', fontWeight: '600', fontSize: 13 },
  btnDisabled: { opacity: 0.6 },
  taskCard: { backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10 },
  taskTitle: { fontSize: 17, fontWeight: '600', textAlign: 'right' },
  meta: { fontSize: 13, color: '#666', marginTop: 4, textAlign: 'right' },
  note: { fontSize: 13, color: '#b45309', marginTop: 6, textAlign: 'right' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btnPrimary: { backgroundColor: '#2563eb', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  btnSecondary: { backgroundColor: '#059669', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '600' },
});
