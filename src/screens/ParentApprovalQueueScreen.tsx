import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { Profile, RewardItem, RewardRedemption, TaskItem } from '../types/database';

interface Props {
  profile: Profile;
}

export function ParentApprovalQueueScreen({ profile }: Props) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [rewardsById, setRewardsById] = useState<Record<string, RewardItem>>({});
  const [profilesById, setProfilesById] = useState<Record<string, Profile>>({});
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  const [bonusByTaskId, setBonusByTaskId] = useState<Record<string, string>>({});
  const [proposalPointsByTaskId, setProposalPointsByTaskId] = useState<Record<string, string>>({});
  const [noteByTaskId, setNoteByTaskId] = useState<Record<string, string>>({});

  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setRefreshing(true);

    const [tasksRes, redemptionsRes, rewardsRes, profilesRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('*')
        .eq('family_id', profile.family_id)
        .in('status', ['submitted', 'proposed_pending'])
        .order('updated_at', { ascending: false }),
      supabase
        .from('reward_redemptions')
        .select('*')
        .eq('family_id', profile.family_id)
        .eq('status', 'requested')
        .order('created_at', { ascending: false }),
      supabase.from('rewards').select('*').eq('family_id', profile.family_id),
      supabase.from('profiles').select('*').eq('family_id', profile.family_id),
    ]);

    const nextRewardsMap: Record<string, RewardItem> = {};
    for (const r of (rewardsRes.data ?? []) as RewardItem[]) {
      nextRewardsMap[r.id] = r;
    }
    setRewardsById(nextRewardsMap);

    const nextProfilesMap: Record<string, Profile> = {};
    for (const p of (profilesRes.data ?? []) as Profile[]) {
      nextProfilesMap[p.id] = p;
    }
    setProfilesById(nextProfilesMap);

    if (tasksRes.error) {
      Alert.alert('שגיאה בטעינת משימות לאישור', tasksRes.error.message);
    } else {
      const pendingTasks = (tasksRes.data ?? []) as TaskItem[];
      setTasks(pendingTasks);

      setProposalPointsByTaskId((prev) => {
        const next = { ...prev };
        for (const t of pendingTasks) {
          if (t.status === 'proposed_pending' && !next[t.id]) {
            next[t.id] = String(t.points_base);
          }
        }
        return next;
      });

      const nextUrls: Record<string, string> = {};
      for (const t of pendingTasks) {
        if (t.proof_image_url) {
          const { data } = await supabase.storage
            .from('task-proofs')
            .createSignedUrl(t.proof_image_url, 3600);
          if (data?.signedUrl) {
            nextUrls[t.id] = data.signedUrl;
          }
        }
      }
      setSignedUrls(nextUrls);
    }

    if (redemptionsRes.error) {
      Alert.alert('שגיאה בטעינת בקשות מימוש', redemptionsRes.error.message);
    } else {
      setRedemptions((redemptionsRes.data ?? []) as RewardRedemption[]);
    }

    setRefreshing(false);
  }, [profile.family_id]);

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

  async function handleApproveTask(task: TaskItem) {
    if (busyId) return;
    const rawBonus = bonusByTaskId[task.id]?.trim() ?? '0';
    const parsedBonus = Number.parseInt(rawBonus, 10);
    const extraBonus = Number.isFinite(parsedBonus) && parsedBonus > 0 ? parsedBonus : 0;
    const customNote = (noteByTaskId[task.id] ?? '').trim() || null;

    setBusyId(task.id);
    const { error } = await supabase.rpc('approve_task', {
      p_task_id: task.id,
      p_extra_bonus: extraBonus,
      p_parent_note: customNote,
    });
    setBusyId(null);

    if (error) {
      Alert.alert('שגיאה באישור המשימה', error.message);
      return;
    }

    setNoteByTaskId((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
    loadQueue();
  }

  async function handleRequestRevision(task: TaskItem) {
    if (busyId) return;
    const note = (noteByTaskId[task.id] ?? '').trim();
    if (!note) {
      Alert.alert('נדרשת הערת תיקון', 'יש להזין הערה ברורה לילד לפני החזרה לתיקון.');
      return;
    }

    setBusyId(task.id);
    const { error } = await supabase.rpc('request_task_revision', {
      p_task_id: task.id,
      p_parent_note: note,
    });
    setBusyId(null);

    if (error) {
      Alert.alert('שגיאה בהחזרה לתיקון', error.message);
      return;
    }

    setNoteByTaskId((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
    loadQueue();
  }

  async function handleRejectTask(task: TaskItem) {
    if (busyId) return;
    const note = (noteByTaskId[task.id] ?? '').trim() || null;

    setBusyId(task.id);
    const { error } = await supabase.rpc('reject_task', {
      p_task_id: task.id,
      p_parent_note: note,
    });
    setBusyId(null);

    if (error) {
      Alert.alert('שגיאה בדחיית המשימה', error.message);
      return;
    }

    setNoteByTaskId((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
    loadQueue();
  }

  async function handleApproveProposal(task: TaskItem) {
    if (busyId) return;
    const rawPoints = proposalPointsByTaskId[task.id] ?? String(task.points_base);
    const finalPoints = Number.parseInt(rawPoints, 10);
    if (!Number.isFinite(finalPoints) || finalPoints <= 0) {
      Alert.alert('ניקוד לא תקין', 'יש להזין מספר נקודות חיובי לאישור ההצעה.');
      return;
    }

    const childId = task.assigned_to_user_id ?? task.created_by_user_id;
    const customNote = (noteByTaskId[task.id] ?? '').trim() || null;

    setBusyId(task.id);
    const { error } = await supabase
      .from('tasks')
      .update({
        status: 'in_progress',
        points_base: finalPoints,
        assigned_to_user_id: childId,
        parent_note: customNote,
        updated_at: new Date().toISOString(),
      })
      .eq('id', task.id)
      .eq('family_id', profile.family_id);
    setBusyId(null);

    if (error) {
      Alert.alert('שגיאה באישור ההצעה', error.message);
      return;
    }

    setNoteByTaskId((prev) => {
      const next = { ...prev };
      delete next[task.id];
      return next;
    });
    loadQueue();
  }

  async function handleApproveRedemption(redemption: RewardRedemption) {
    if (busyId) return;
    setBusyId(redemption.id);
    const { error } = await supabase.rpc('approve_reward_redemption', {
      p_redemption_id: redemption.id,
    });
    setBusyId(null);

    if (error) {
      Alert.alert('שגיאה באישור מימוש הפרס', error.message);
      return;
    }
    loadQueue();
  }

  async function handleRejectRedemption(redemption: RewardRedemption) {
    if (busyId) return;
    setBusyId(redemption.id);
    const { error } = await supabase.rpc('reject_reward_redemption', {
      p_redemption_id: redemption.id,
    });
    setBusyId(null);

    if (error) {
      Alert.alert('שגיאה בדחיית בקשת המימוש', error.message);
      return;
    }
    loadQueue();
  }

  const submittedTasks = tasks.filter((t) => t.status === 'submitted');
  const proposedTasks = tasks.filter((t) => t.status === 'proposed_pending');

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadQueue} />}
      >
        <Text style={styles.header}>תור אישורים ({submittedTasks.length + proposedTasks.length + redemptions.length})</Text>

        <Text style={styles.sectionTitle}>הגשות משימה ממתינות ({submittedTasks.length})</Text>
        {submittedTasks.length === 0 ? (
          <Text style={styles.empty}>אין הגשות משימה ממתינות כרגע.</Text>
        ) : (
          submittedTasks.map((task) => {
            const childId = task.assigned_to_user_id ?? task.created_by_user_id;
            const childName = profilesById[childId]?.display_name ?? 'ילד';
            const isBusy = busyId === task.id;

            return (
              <View key={task.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle}>{task.title}</Text>
                  <Text style={styles.pointsBadge}>{task.points_base} נקודות</Text>
                </View>
                <Text style={styles.meta}>מגיש: {childName}</Text>
                {task.description ? <Text style={styles.meta}>{task.description}</Text> : null}

                {signedUrls[task.id] ? (
                  <Image source={{ uri: signedUrls[task.id] }} style={styles.proofImage} />
                ) : null}

                <Text style={styles.label}>בונוס איכות/זריזות אופציונלי</Text>
                <TextInput
                  style={styles.input}
                  value={bonusByTaskId[task.id] ?? ''}
                  onChangeText={(val) => setBonusByTaskId((prev) => ({ ...prev, [task.id]: val }))}
                  keyboardType="number-pad"
                  placeholder="0"
                />

                <Text style={styles.label}>הערה לילד (חובה בהחזרה לתיקון, אופציונלי באישור/דחייה)</Text>
                <TextInput
                  style={styles.input}
                  value={noteByTaskId[task.id] ?? ''}
                  onChangeText={(val) => setNoteByTaskId((prev) => ({ ...prev, [task.id]: val }))}
                  placeholder="למשל: נא לצלם גם את הרצפה בחדר"
                />

                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={[styles.approveBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleApproveTask(task)}
                    disabled={isBusy}
                  >
                    {isBusy ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.btnText}>אשר וזכה נקודות</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.revisionBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleRequestRevision(task)}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>החזר לתיקון</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.rejectBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleRejectTask(task)}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>דחה</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}

        <Text style={styles.sectionTitle}>הצעות משימה מילדים ({proposedTasks.length})</Text>
        {proposedTasks.length === 0 ? (
          <Text style={styles.empty}>אין הצעות משימה חדשות כרגע.</Text>
        ) : (
          proposedTasks.map((task) => {
            const childId = task.assigned_to_user_id ?? task.created_by_user_id;
            const childName = profilesById[childId]?.display_name ?? 'ילד';
            const isBusy = busyId === task.id;

            return (
              <View key={task.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle}>{task.title}</Text>
                  <Text style={styles.proposalBadge}>הצעה של {childName}</Text>
                </View>
                {task.description ? <Text style={styles.meta}>{task.description}</Text> : null}

                {signedUrls[task.id] ? (
                  <Image source={{ uri: signedUrls[task.id] }} style={styles.proofImage} />
                ) : null}

                <Text style={styles.label}>ניקוד סופי שייקבע למשימה</Text>
                <TextInput
                  style={styles.input}
                  value={proposalPointsByTaskId[task.id] ?? String(task.points_base)}
                  onChangeText={(val) =>
                    setProposalPointsByTaskId((prev) => ({ ...prev, [task.id]: val }))
                  }
                  keyboardType="number-pad"
                  placeholder={String(task.points_base)}
                />

                <Text style={styles.label}>הערה לילד (אופציונלי)</Text>
                <TextInput
                  style={styles.input}
                  value={noteByTaskId[task.id] ?? ''}
                  onChangeText={(val) => setNoteByTaskId((prev) => ({ ...prev, [task.id]: val }))}
                  placeholder="הערה או הנחיה לביצוע"
                />

                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={[styles.approveBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleApproveProposal(task)}
                    disabled={isBusy}
                  >
                    {isBusy ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.btnText}>אשר והפעל משימה</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.rejectBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleRejectTask(task)}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>דחה הצעה</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}

        <Text style={styles.sectionTitle}>בקשות למימוש פרסים ({redemptions.length})</Text>
        {redemptions.length === 0 ? (
          <Text style={styles.empty}>אין בקשות למימוש פרסים כרגע.</Text>
        ) : (
          redemptions.map((item) => {
            const childName = profilesById[item.child_user_id]?.display_name ?? 'ילד';
            const rewardTitle = rewardsById[item.reward_id]?.title ?? 'פרס';
            const isBusy = busyId === item.id;

            return (
              <View key={item.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle}>{rewardTitle}</Text>
                  <Text style={styles.pointsBadge}>{item.points_spent} נקודות</Text>
                </View>
                <Text style={styles.meta}>מבקש: {childName}</Text>

                <View style={styles.actionsRow}>
                  <TouchableOpacity
                    style={[styles.approveBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleApproveRedemption(item)}
                    disabled={isBusy}
                  >
                    {isBusy ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={styles.btnText}>אשר מימוש</Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.rejectBtn, isBusy && styles.btnDisabled]}
                    onPress={() => handleRejectRedemption(item)}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>דחה בקשה</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f7f9' },
  scrollContent: { padding: 16, gap: 12 },
  header: { fontSize: 20, fontWeight: '800', color: '#111827', textAlign: 'right' },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: '#111827', marginTop: 6, textAlign: 'right' },
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 14, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#111827', flex: 1, textAlign: 'right' },
  pointsBadge: {
    backgroundColor: '#eff6ff',
    color: '#1d4ed8',
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 12,
  },
  proposalBadge: {
    backgroundColor: '#fef3c7',
    color: '#92400e',
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 12,
  },
  meta: { fontSize: 13, color: '#4b5563', textAlign: 'right' },
  proofImage: { width: '100%', height: 180, borderRadius: 8, backgroundColor: '#e5e7eb' },
  label: { fontSize: 12, fontWeight: '600', color: '#374151', textAlign: 'right' },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    textAlign: 'right',
    backgroundColor: '#fafafa',
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  approveBtn: { backgroundColor: '#16a34a', paddingVertical: 9, paddingHorizontal: 12, borderRadius: 8 },
  revisionBtn: { backgroundColor: '#d97706', paddingVertical: 9, paddingHorizontal: 12, borderRadius: 8 },
  rejectBtn: { backgroundColor: '#dc2626', paddingVertical: 9, paddingHorizontal: 12, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  btnDisabled: { opacity: 0.6 },
  empty: { textAlign: 'center', color: '#6b7280', paddingVertical: 14, fontSize: 14 },
});
