import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { PointTransaction, Profile, RewardItem, RewardTier } from '../types/database';

interface Props {
  profile: Profile;
}

const REASON_LABELS: Record<PointTransaction['reason'], string> = {
  task_approved: 'אישור משימה',
  milestone_bonus: 'בונוס אבן דרך',
  reward_redeemed: 'מימוש פרס',
  manual_adjustment: 'התאמה ידנית',
};

export function ParentFamilyScreen({ profile }: Props) {
  const [children, setChildren] = useState<Profile[]>([]);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [transactions, setTransactions] = useState<PointTransaction[]>([]);

  const [milestoneBonusInput, setMilestoneBonusInput] = useState('25');
  const [adjustmentInput, setAdjustmentInput] = useState('10');

  const [rewardTitle, setRewardTitle] = useState('');
  const [rewardDescription, setRewardDescription] = useState('');
  const [rewardCost, setRewardCost] = useState('100');
  const [rewardTier, setRewardTier] = useState<RewardTier>('quick');

  const [refreshing, setRefreshing] = useState(false);
  const [creatingReward, setCreatingReward] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setRefreshing(true);

    const [profilesRes, rewardsRes, txRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('*')
        .eq('family_id', profile.family_id)
        .eq('role', 'child')
        .order('display_name', { ascending: true }),
      supabase
        .from('rewards')
        .select('*')
        .eq('family_id', profile.family_id)
        .order('created_at', { ascending: false }),
      supabase
        .from('point_transactions')
        .select('*')
        .eq('family_id', profile.family_id)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    if (profilesRes.error) {
      Alert.alert('שגיאה בטעינת ילדים', profilesRes.error.message);
    } else {
      setChildren((profilesRes.data ?? []) as Profile[]);
    }

    if (rewardsRes.error) {
      Alert.alert('שגיאה בטעינת פרסים', rewardsRes.error.message);
    } else {
      setRewards((rewardsRes.data ?? []) as RewardItem[]);
    }

    if (txRes.error) {
      Alert.alert('שגיאה בטעינת תנועות', txRes.error.message);
    } else {
      setTransactions((txRes.data ?? []) as PointTransaction[]);
    }

    setRefreshing(false);
  }, [profile.family_id]);

  useEffect(() => {
    loadData();

    const channel = supabase
      .channel(`parent-family-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'profiles',
          filter: `family_id=eq.${profile.family_id}`,
        },
        () => {
          loadData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'rewards',
          filter: `family_id=eq.${profile.family_id}`,
        },
        () => {
          loadData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'point_transactions',
          filter: `family_id=eq.${profile.family_id}`,
        },
        () => {
          loadData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadData, profile.family_id, profile.id]);

  async function handleToggleStreakProtection(child: Profile) {
    if (busyKey) return;
    const nextProtected = !child.streak_protected;
    setBusyKey(`protect-${child.id}`);

    const { error } = await supabase
      .from('profiles')
      .update({ streak_protected: nextProtected })
      .eq('id', child.id)
      .eq('family_id', profile.family_id);

    setBusyKey(null);
    if (error) {
      Alert.alert('שגיאה בעדכון כפתור חופש', error.message);
      return;
    }
    loadData();
  }

  async function handleGrantMilestoneBonus(child: Profile) {
    if (busyKey) return;
    const bonus = Number.parseInt(milestoneBonusInput, 10);
    if (!Number.isFinite(bonus) || bonus <= 0) {
      Alert.alert('ניקוד לא תקין', 'יש להזין מספר חיובי לבונוס אבן דרך.');
      return;
    }

    setBusyKey(`milestone-${child.id}`);
    const { error } = await supabase.rpc('grant_child_points', {
      p_child_user_id: child.id,
      p_delta_points: bonus,
      p_reason: 'milestone_bonus',
      p_note: `בונוס אבן דרך (רצף נוכחי: ${child.current_streak})`,
    });
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה במתן בונוס אבן דרך', error.message);
      return;
    }
    loadData();
  }

  async function handleManualAdjustment(child: Profile) {
    if (busyKey) return;
    const delta = Number.parseInt(adjustmentInput, 10);
    if (!Number.isFinite(delta) || delta === 0) {
      Alert.alert('התאמה לא תקינה', 'יש להזין מספר שונה מ-0 (חיובי או שלילי).');
      return;
    }

    setBusyKey(`adjust-${child.id}`);
    const { error } = await supabase.rpc('grant_child_points', {
      p_child_user_id: child.id,
      p_delta_points: delta,
      p_reason: 'manual_adjustment',
      p_note: 'התאמה ידנית על ידי הורה',
    });
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה בהתאמת נקודות', error.message);
      return;
    }
    loadData();
  }

  async function handleCreateReward() {
    if (creatingReward) return;
    const cleanTitle = rewardTitle.trim();
    const cost = Number.parseInt(rewardCost, 10);

    if (!cleanTitle) {
      Alert.alert('חסרה כותרת', 'יש להזין שם לפרס.');
      return;
    }
    if (!Number.isFinite(cost) || cost <= 0) {
      Alert.alert('עלות לא תקינה', 'יש להזין עלות נקודות חיובית.');
      return;
    }

    setCreatingReward(true);
    const { error } = await supabase.from('rewards').insert({
      family_id: profile.family_id,
      title: cleanTitle,
      description: rewardDescription.trim() || null,
      tier: rewardTier,
      points_cost: cost,
      is_active: true,
    });
    setCreatingReward(false);

    if (error) {
      Alert.alert('שגיאה ביצירת פרס', error.message);
      return;
    }

    setRewardTitle('');
    setRewardDescription('');
    setRewardCost('100');
    setRewardTier('quick');
    loadData();
  }

  async function handleToggleRewardActive(reward: RewardItem) {
    if (busyKey) return;
    setBusyKey(`reward-toggle-${reward.id}`);
    const { error } = await supabase
      .from('rewards')
      .update({ is_active: !reward.is_active })
      .eq('id', reward.id)
      .eq('family_id', profile.family_id);
    setBusyKey(null);

    if (error) {
      Alert.alert('שגיאה בעדכון סטטוס פרס', error.message);
      return;
    }
    loadData();
  }

  async function handleDeleteReward(reward: RewardItem) {
    if (busyKey) return;
    Alert.alert('מחיקת פרס', `למחוק את הפרס "${reward.title}"?`, [
      { text: 'ביטול', style: 'cancel' },
      {
        text: 'מחק',
        style: 'destructive',
        onPress: async () => {
          setBusyKey(`reward-del-${reward.id}`);
          const { error } = await supabase
            .from('rewards')
            .delete()
            .eq('id', reward.id)
            .eq('family_id', profile.family_id);
          setBusyKey(null);

          if (error) {
            Alert.alert('שגיאה במחיקת פרס', error.message);
            return;
          }
          loadData();
        },
      },
    ]);
  }

  const childNamesById: Record<string, string> = {};
  for (const child of children) {
    childNamesById[child.id] = child.display_name;
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadData} />}
      >
        <Text style={styles.header}>ניהול משפחה, רצפים ופרסים</Text>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>רצפים והתאמות נקודות לילדים</Text>

          <View style={styles.inputsRow}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>בונוס אבן דרך</Text>
              <TextInput
                style={styles.input}
                value={milestoneBonusInput}
                onChangeText={setMilestoneBonusInput}
                keyboardType="number-pad"
                placeholder="25"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>התאמה ידנית (+/-)</Text>
              <TextInput
                style={styles.input}
                value={adjustmentInput}
                onChangeText={setAdjustmentInput}
                keyboardType="numbers-and-punctuation"
                placeholder="10"
              />
            </View>
          </View>

          {children.length === 0 ? (
            <Text style={styles.empty}>אין פרופילי ילדים במשפחה כרגע.</Text>
          ) : (
            children.map((child) => {
              const isBusy =
                busyKey === `protect-${child.id}` ||
                busyKey === `milestone-${child.id}` ||
                busyKey === `adjust-${child.id}`;

              return (
                <View key={child.id} style={styles.childCard}>
                  <View style={styles.childTopRow}>
                    <Text style={styles.childName}>{child.display_name}</Text>
                    <Text style={styles.balanceBadge}>{child.points_balance} נקודות</Text>
                  </View>

                  <Text style={styles.meta}>
                    רצף נוכחי: {child.current_streak} ימים | שיא רצף: {child.best_streak} ימים
                  </Text>
                  <Text style={styles.meta}>
                    הגנת רצף ("כפתור חופש"): {child.streak_protected ? 'פעילה' : 'כבויה'}
                  </Text>

                  <View style={styles.actionsRow}>
                    <TouchableOpacity
                      style={[
                        child.streak_protected ? styles.activeProtectBtn : styles.secondaryBtn,
                        isBusy && styles.btnDisabled,
                      ]}
                      onPress={() => handleToggleStreakProtection(child)}
                      disabled={isBusy}
                    >
                      <Text style={styles.btnText}>
                        {child.streak_protected ? 'בטל כפתור חופש' : 'הפעל כפתור חופש'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.milestoneBtn, isBusy && styles.btnDisabled]}
                      onPress={() => handleGrantMilestoneBonus(child)}
                      disabled={isBusy}
                    >
                      <Text style={styles.btnText}>תן בונוס אבן דרך</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.adjustBtn, isBusy && styles.btnDisabled]}
                      onPress={() => handleManualAdjustment(child)}
                      disabled={isBusy}
                    >
                      <Text style={styles.btnText}>התאם יתרה</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>ניהול קטלוג פרסים</Text>

          <Text style={styles.label}>שם הפרס</Text>
          <TextInput
            style={styles.input}
            value={rewardTitle}
            onChangeText={setRewardTitle}
            placeholder="למשל: 30 דקות משחק או בילוי משותף"
          />

          <Text style={styles.label}>תיאור קצר (אופציונלי)</Text>
          <TextInput
            style={styles.input}
            value={rewardDescription}
            onChangeText={setRewardDescription}
            placeholder="פרטים נוספים על הפרס"
          />

          <View style={styles.inputsRow}>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>עלות בנקודות</Text>
              <TextInput
                style={styles.input}
                value={rewardCost}
                onChangeText={setRewardCost}
                keyboardType="number-pad"
                placeholder="100"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.label}>סוג פרס</Text>
              <View style={styles.tierRow}>
                <TouchableOpacity
                  style={[styles.tierChip, rewardTier === 'quick' && styles.tierChipActive]}
                  onPress={() => setRewardTier('quick')}
                >
                  <Text style={[styles.tierText, rewardTier === 'quick' && styles.tierTextActive]}>
                    מהיר
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tierChip, rewardTier === 'big' && styles.tierChipActive]}
                  onPress={() => setRewardTier('big')}
                >
                  <Text style={[styles.tierText, rewardTier === 'big' && styles.tierTextActive]}>
                    גדול
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, creatingReward && styles.btnDisabled]}
            onPress={handleCreateReward}
            disabled={creatingReward}
          >
            {creatingReward ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={styles.btnText}>הוסף פרס לקטלוג</Text>
            )}
          </TouchableOpacity>

          {rewards.length === 0 ? (
            <Text style={styles.empty}>אין פרסים בקטלוג עדיין.</Text>
          ) : (
            rewards.map((reward) => {
              const isBusy =
                busyKey === `reward-toggle-${reward.id}` || busyKey === `reward-del-${reward.id}`;

              return (
                <View key={reward.id} style={styles.rewardRow}>
                  <View style={styles.rewardInfo}>
                    <Text style={styles.rewardTitle}>
                      {reward.title} ({reward.points_cost} נקודות)
                    </Text>
                    <Text style={styles.meta}>
                      {reward.tier === 'big' ? 'פרס גדול' : 'פרס מהיר'} |{' '}
                      {reward.is_active ? 'פעיל בחנות' : 'מושבת'}
                    </Text>
                    {reward.description ? (
                      <Text style={styles.meta}>{reward.description}</Text>
                    ) : null}
                  </View>

                  <View style={styles.rewardActions}>
                    <TouchableOpacity
                      style={[styles.toggleBtn, isBusy && styles.btnDisabled]}
                      onPress={() => handleToggleRewardActive(reward)}
                      disabled={isBusy}
                    >
                      <Text style={styles.btnText}>{reward.is_active ? 'השבת' : 'הפעל'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.deleteBtn, isBusy && styles.btnDisabled]}
                      onPress={() => handleDeleteReward(reward)}
                      disabled={isBusy}
                    >
                      <Text style={styles.btnText}>מחק</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>היסטוריית תנועות אחרונה</Text>
          {transactions.length === 0 ? (
            <Text style={styles.empty}>אין תנועות נקודות מתועדות עדיין.</Text>
          ) : (
            transactions.map((tx) => {
              const memberName = childNamesById[tx.user_id] ?? 'חבר משפחה';
              const sign = tx.delta_points > 0 ? `+${tx.delta_points}` : `${tx.delta_points}`;

              return (
                <View key={tx.id} style={styles.txRow}>
                  <Text style={styles.txMain}>
                    {memberName} • {REASON_LABELS[tx.reason]} ({sign})
                  </Text>
                  {tx.note ? <Text style={styles.txNote}>{tx.note}</Text> : null}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f7f9' },
  scrollContent: { padding: 16, gap: 14 },
  header: { fontSize: 20, fontWeight: '700', color: '#111827', textAlign: 'right' },
  sectionCard: { backgroundColor: '#fff', padding: 14, borderRadius: 12, gap: 10 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: '#111827', textAlign: 'right' },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', textAlign: 'right' },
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
  inputsRow: { flexDirection: 'row', gap: 10 },
  inputGroup: { flex: 1, gap: 6 },
  tierRow: { flexDirection: 'row', gap: 8 },
  tierChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#f3f4f6',
    alignItems: 'center',
  },
  tierChipActive: { backgroundColor: '#2563eb' },
  tierText: { fontSize: 13, fontWeight: '600', color: '#374151' },
  tierTextActive: { color: '#fff' },
  childCard: {
    borderWidth: 1,
    borderColor: '#e5e7eb',
    borderRadius: 10,
    padding: 12,
    gap: 6,
    backgroundColor: '#fcfcfd',
  },
  childTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  childName: { fontSize: 16, fontWeight: '700', color: '#111827' },
  balanceBadge: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1d4ed8',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  meta: { fontSize: 13, color: '#4b5563', textAlign: 'right' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  secondaryBtn: { backgroundColor: '#4b5563', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  activeProtectBtn: { backgroundColor: '#0d9488', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  milestoneBtn: { backgroundColor: '#7c3aed', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  adjustBtn: { backgroundColor: '#2563eb', paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  primaryBtn: { backgroundColor: '#16a34a', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, alignItems: 'center' },
  toggleBtn: { backgroundColor: '#4b5563', paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8 },
  deleteBtn: { backgroundColor: '#dc2626', paddingVertical: 7, paddingHorizontal: 10, borderRadius: 8 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  btnDisabled: { opacity: 0.6 },
  rewardRow: {
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    paddingTop: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  rewardInfo: { flex: 1, gap: 2 },
  rewardTitle: { fontSize: 15, fontWeight: '700', color: '#111827', textAlign: 'right' },
  rewardActions: { flexDirection: 'row', gap: 6 },
  txRow: { borderTopWidth: 1, borderTopColor: '#f3f4f6', paddingTop: 8, gap: 2 },
  txMain: { fontSize: 13, fontWeight: '600', color: '#1f2937', textAlign: 'right' },
  txNote: { fontSize: 12, color: '#6b7280', textAlign: 'right' },
  empty: { fontSize: 14, color: '#6b7280', textAlign: 'center', paddingVertical: 12 },
});
