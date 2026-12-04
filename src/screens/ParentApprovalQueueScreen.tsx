import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { Profile, RewardItem, RewardRedemption, TaskItem } from '../types/database';

interface Props {
  profile: Profile;
}

type QueueEntry =
  | { kind: 'task'; task: TaskItem }
  | { kind: 'redemption'; redemption: RewardRedemption };

export function ParentApprovalQueueScreen({ profile }: Props) {
  const [queueTasks, setQueueTasks] = useState<TaskItem[]>([]);
  const [pendingRedemptions, setPendingRedemptions] = useState<RewardRedemption[]>([]);
  const [membersById, setMembersById] = useState<Record<string, Profile>>({});
  const [rewardsById, setRewardsById] = useState<Record<string, RewardItem>>({});
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const hydrateSignedUrls = useCallback(async (tasks: TaskItem[]) => {
    const entries = await Promise.all(
      tasks
        .filter((t) => Boolean(t.proof_image_url))
        .map(async (t) => {
          const path = t.proof_image_url as string;
          const { data, error } = await supabase.storage
            .from('task-proofs')
            .createSignedUrl(path, 3600);
          if (error || !data?.signedUrl) {
            return null;
          }
          return [t.id, data.signedUrl] as const;
        })
    );

    const nextMap: Record<string, string> = {};
    for (const entry of entries) {
      if (entry) {
        nextMap[entry[0]] = entry[1];
      }
    }
    setSignedUrls(nextMap);
  }, []);

  const loadQueue = useCallback(async () => {
    setRefreshing(true);

    const [tasksRes, redemptionsRes, profilesRes, rewardsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('*')
        .eq('family_id', profile.family_id)
        .in('status', ['submitted', 'proposed_pending'])
        .order('updated_at', { ascending: true }),
      supabase
        .from('reward_redemptions')
        .select('*')
        .eq('family_id', profile.family_id)
        .eq('status', 'requested')
        .order('created_at', { ascending: true }),
      supabase
        .from('profiles')
        .select('*')
        .eq('family_id', profile.family_id),
      supabase
        .from('rewards')
        .select('*')
        .eq('family_id', profile.family_id),
    ]);

    if (!profilesRes.error && profilesRes.data) {
      const mMap: Record<string, Profile> = {};
      for (const m of profilesRes.data as Profile[]) {
        mMap[m.id] = m;
      }
      setMembersById(mMap);
    }

    if (!rewardsRes.error && rewardsRes.data) {
      const rMap: Record<string, RewardItem> = {};
      for (const r of rewardsRes.data as RewardItem[]) {
        rMap[r.id] = r;
      }
      setRewardsById(rMap);
    }

    if (tasksRes.error) {
      Alert.alert('שגיאה בטעינת משימות', tasksRes.error.message);
    } else {
      const items = (tasksRes.data ?? []) as TaskItem[];
      setQueueTasks(items);
      await hydrateSignedUrls(items);
    }

    if (redemptionsRes.error) {
      Alert.alert('שגיאה בטעינת בקשות מימוש', redemptionsRes.error.message);
    } else {
      setPendingRedemptions((redemptionsRes.data ?? []) as RewardRedemption[]);
    }

    setRefreshing(false);
  }, [hydrateSignedUrls, profile.family_id]);

  useEffect(() => {
    loadQueue();

    const channel = supabase
      .channel(`parent-queue-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
          filter: `family_id=eq.${profile.family_id}`,
        },
        () => {
          loadQueue();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'reward_redemptions',
          filter: `family_id=eq.${profile.family_id}`,
        },
        () => {
          loadQueue();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadQueue, profile.family_id, profile.id]);

  const entries: QueueEntry[] = useMemo(() => {
    const taskEntries: QueueEntry[] = queueTasks.map((task) => ({ kind: 'task', task }));
    const redemptionEntries: QueueEntry[] = pendingRedemptions.map((redemption) => ({
      kind: 'redemption',
      redemption,
    }));
    return [...taskEntries, ...redemptionEntries];
  }, [pendingRedemptions, queueTasks]);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    const { error } = await supabase.auth.signOut();
    if (error) {
      setSigningOut(false);
      Alert.alert('התנתקות נכשלה', error.message);
    }
  }

  async function handleApproveTask(taskId: string) {
    if (busyKey) return;
    setBusyKey(`task-${taskId}`);
    const { error } = await supabase.rpc('approve_task', {
      p_task_id: taskId,
      p_extra_bonus: 0,
      p_parent_note: 'אושר',
    });
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה באישור', error.message);
      return;
    }
    loadQueue();
  }

  async function handleApproveProposal(task: TaskItem) {
    if (busyKey) return;
    setBusyKey(`proposal-${task.id}`);
    const { error } = await supabase
      .from('tasks')
      .update({
        status: 'in_progress',
        assigned_to_user_id: task.assigned_to_user_id ?? task.created_by_user_id,
        parent_note: 'ההצעה אושרה לביצוע',
        updated_at: new Date().toISOString(),
      })
      .eq('id', task.id)
      .eq('family_id', profile.family_id);
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה באישור הצעה', error.message);
      return;
    }
    loadQueue();
  }

  async function handleRevision(taskId: string) {
    if (busyKey) return;
    setBusyKey(`rev-${taskId}`);
    const { error } = await supabase.rpc('request_task_revision', {
      p_task_id: taskId,
      p_parent_note: 'נא לצלם שוב לאחר השלמת הפרטים האחרונים',
    });
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה בהחזרה לתיקון', error.message);
      return;
    }
    loadQueue();
  }

  async function handleRejectTask(taskId: string, note: string) {
    if (busyKey) return;
    setBusyKey(`rej-task-${taskId}`);
    const { error } = await supabase.rpc('reject_task', {
      p_task_id: taskId,
      p_parent_note: note,
    });
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה בדחיית משימה', error.message);
      return;
    }
    loadQueue();
  }

  async function handleApproveRedemption(redemptionId: string) {
    if (busyKey) return;
    setBusyKey(`red-app-${redemptionId}`);
    const { error } = await supabase.rpc('approve_reward_redemption', {
      p_redemption_id: redemptionId,
    });
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה באישור מימוש', error.message);
      return;
    }
    loadQueue();
  }

  async function handleRejectRedemption(redemptionId: string) {
    if (busyKey) return;
    setBusyKey(`red-rej-${redemptionId}`);
    const { error } = await supabase.rpc('reject_reward_redemption', {
      p_redemption_id: redemptionId,
    });
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה בדחיית מימוש', error.message);
      return;
    }
    loadQueue();
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.header}>תור אישורים — {profile.display_name}</Text>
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

      <FlatList
        data={entries}
        keyExtractor={(item) =>
          item.kind === 'task' ? `task-${item.task.id}` : `redemption-${item.redemption.id}`
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadQueue} />}
        ListEmptyComponent={
          <Text style={styles.empty}>אין פריטים שממתינים לאישור או טיפול כרגע.</Text>
        }
        renderItem={({ item }) => {
          if (item.kind === 'redemption') {
            const { redemption } = item;
            const childName = membersById[redemption.child_user_id]?.display_name ?? 'ילד';
            const rewardTitle = rewardsById[redemption.reward_id]?.title ?? 'פרס משפחתי';
            const isBusy =
              busyKey === `red-app-${redemption.id}` || busyKey === `red-rej-${redemption.id}`;

            return (
              <View style={styles.card}>
                <Text style={styles.badgeRedemption}>בקשת מימוש פרס</Text>
                <Text style={styles.title}>{rewardTitle}</Text>
                <Text style={styles.meta}>
                  ילד: {childName} | עלות: {redemption.points_spent} נקודות
                </Text>

                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[styles.approveBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleApproveRedemption(redemption.id)}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>אשר מימוש</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.rejectBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleRejectRedemption(redemption.id)}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>דחה בקשה</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }

          const { task } = item;
          const imageUri = signedUrls[task.id];
          const isProposal = task.status === 'proposed_pending';
          const childName =
            membersById[task.assigned_to_user_id ?? task.created_by_user_id]?.display_name ??
            'ילד';
          const isBusy =
            busyKey === `task-${task.id}` ||
            busyKey === `proposal-${task.id}` ||
            busyKey === `rev-${task.id}` ||
            busyKey === `rej-task-${task.id}`;

          return (
            <View style={styles.card}>
              <Text style={isProposal ? styles.badgeProposal : styles.badgeSubmitted}>
                {isProposal ? 'הצעת משימה מילד' : 'הגשת משימה לאישור'}
              </Text>
              <Text style={styles.title}>{task.title}</Text>
              {task.description ? (
                <Text style={styles.desc}>{task.description}</Text>
              ) : null}
              <Text style={styles.meta}>
                ילד: {childName} | ניקוד: {task.points_base}
              </Text>

              {imageUri ? (
                <Image source={{ uri: imageUri }} style={styles.proofImage} resizeMode="cover" />
              ) : task.proof_image_url ? (
                <Text style={styles.path}>טוען תמונת הוכחה...</Text>
              ) : null}

              <View style={styles.actions}>
                {isProposal ? (
                  <TouchableOpacity
                    style={[styles.approveBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleApproveProposal(task)}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>אשר הצעה</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <TouchableOpacity
                      style={[styles.approveBtn, isBusy && styles.btnDisabled]}
                      onPress={() => handleApproveTask(task.id)}
                      disabled={isBusy}
                    >
                      <Text style={styles.btnText}>אשר וזכה נקודות</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.revisionBtn, isBusy && styles.btnDisabled]}
                      onPress={() => handleRevision(task.id)}
                      disabled={isBusy}
                    >
                      <Text style={styles.btnText}>החזר לתיקון</Text>
                    </TouchableOpacity>
                  </>
                )}

                <TouchableOpacity
                  style={[styles.rejectBtn, isBusy && styles.btnDisabled]}
                  onPress={() =>
                    handleRejectTask(
                      task.id,
                      isProposal ? 'ההצעה נדחתה' : 'המשימה נדחתה'
                    )
                  }
                  disabled={isBusy}
                >
                  <Text style={styles.btnText}>דחה</Text>
                </TouchableOpacity>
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
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  header: { fontSize: 20, fontWeight: '700', flex: 1, textAlign: 'right', marginLeft: 8 },
  signOutBtn: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1d5db',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  signOutText: { color: '#374151', fontWeight: '600', fontSize: 13 },
  btnDisabled: { opacity: 0.6 },
  empty: { fontSize: 15, color: '#666', textAlign: 'center', marginTop: 32 },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 12, marginBottom: 10 },
  badgeSubmitted: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '700',
    color: '#1d4ed8',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 6,
  },
  badgeProposal: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '700',
    color: '#0f766e',
    backgroundColor: '#f0fdfa',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 6,
  },
  badgeRedemption: {
    alignSelf: 'flex-start',
    fontSize: 12,
    fontWeight: '700',
    color: '#7c3aed',
    backgroundColor: '#f5f3ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 6,
  },
  title: { fontSize: 17, fontWeight: '700', color: '#111827', textAlign: 'right' },
  desc: { fontSize: 13, color: '#4b5563', marginTop: 4, textAlign: 'right' },
  meta: { fontSize: 13, color: '#555', marginTop: 4, textAlign: 'right' },
  path: { fontSize: 12, color: '#475569', marginTop: 8, textAlign: 'right' },
  proofImage: { width: '100%', height: 220, borderRadius: 10, marginTop: 10, backgroundColor: '#e5e7eb' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  approveBtn: { backgroundColor: '#16a34a', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  revisionBtn: { backgroundColor: '#d97706', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  rejectBtn: { backgroundColor: '#dc2626', paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
});
