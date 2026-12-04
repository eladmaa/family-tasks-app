import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';
import { PointTransaction, Profile, RewardItem, RewardRedemption } from '../types/database';

interface Props {
  profile: Profile;
}

const REDEMPTION_STATUS_LABELS: Record<RewardRedemption['status'], string> = {
  requested: 'ממתין לאישור הורה',
  approved: 'אושר ומומש',
  rejected: 'נדחה',
};

const TRANSACTION_REASON_LABELS: Record<PointTransaction['reason'], string> = {
  task_approved: 'אישור משימה',
  milestone_bonus: 'בונוס אבן דרך',
  reward_redeemed: 'מימוש פרס',
  manual_adjustment: 'התאמה ידנית',
};

export function ChildRewardsShopScreen({ profile }: Props) {
  const [balance, setBalance] = useState<number>(profile.points_balance);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [transactions, setTransactions] = useState<PointTransaction[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [requestingRewardId, setRequestingRewardId] = useState<string | null>(null);

  const loadShopData = useCallback(async () => {
    setRefreshing(true);

    const [profileRes, rewardsRes, redemptionsRes, txRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('points_balance')
        .eq('id', profile.id)
        .single(),
      supabase
        .from('rewards')
        .select('*')
        .eq('family_id', profile.family_id)
        .eq('is_active', true)
        .order('points_cost', { ascending: true }),
      supabase
        .from('reward_redemptions')
        .select('*')
        .eq('child_user_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('point_transactions')
        .select('*')
        .eq('user_id', profile.id)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    if (!profileRes.error && profileRes.data) {
      setBalance(profileRes.data.points_balance);
    }

    if (rewardsRes.error) {
      Alert.alert('שגיאה בטעינת הפרסים', rewardsRes.error.message);
    } else {
      setRewards((rewardsRes.data ?? []) as RewardItem[]);
    }

    if (redemptionsRes.error) {
      Alert.alert('שגיאה בטעינת בקשות המימוש', redemptionsRes.error.message);
    } else {
      setRedemptions((redemptionsRes.data ?? []) as RewardRedemption[]);
    }

    if (txRes.error) {
      Alert.alert('שגיאה בטעינת היסטוריית התנועות', txRes.error.message);
    } else {
      setTransactions((txRes.data ?? []) as PointTransaction[]);
    }

    setRefreshing(false);
  }, [profile.family_id, profile.id]);

  useEffect(() => {
    loadShopData();

    const channel = supabase
      .channel(`child-shop-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${profile.id}`,
        },
        () => {
          loadShopData();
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
          loadShopData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'reward_redemptions',
          filter: `child_user_id=eq.${profile.id}`,
        },
        () => {
          loadShopData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'point_transactions',
          filter: `user_id=eq.${profile.id}`,
        },
        () => {
          loadShopData();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadShopData, profile.family_id, profile.id]);

  async function handleRequestRedemption(reward: RewardItem) {
    if (requestingRewardId) return;

    if (balance < reward.points_cost) {
      Alert.alert(
        'אין מספיק נקודות',
        `חסרות לך ${reward.points_cost - balance} נקודות כדי לבקש את הפרס "${reward.title}".`
      );
      return;
    }

    setRequestingRewardId(reward.id);
    const { error } = await supabase.from('reward_redemptions').insert({
      family_id: profile.family_id,
      reward_id: reward.id,
      child_user_id: profile.id,
      points_spent: reward.points_cost,
      status: 'requested',
    });
    setRequestingRewardId(null);

    if (error) {
      Alert.alert('שגיאה בשליחת בקשת מימוש', error.message);
      return;
    }

    Alert.alert('הבקשה נשלחה', `בקשת המימוש עבור "${reward.title}" ממתינה לאישור הורה.`);
    loadShopData();
  }

  const rewardTitleById: Record<string, string> = {};
  for (const r of rewards) {
    rewardTitleById[r.id] = r.title;
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadShopData} />}
      >
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>יתרת הנקודות שלי</Text>
          <Text style={styles.balanceValue}>{balance} נקודות</Text>
        </View>

        <Text style={styles.sectionTitle}>חנות הפרסים</Text>
        {rewards.length === 0 ? (
          <Text style={styles.empty}>אין פרסים פעילים כרגע בחנות.</Text>
        ) : (
          rewards.map((reward) => {
            const missingPoints = Math.max(0, reward.points_cost - balance);
            const canAfford = balance >= reward.points_cost;
            const isSubmitting = requestingRewardId === reward.id;

            return (
              <View key={reward.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle}>{reward.title}</Text>
                  <Text style={styles.costBadge}>{reward.points_cost} נקודות</Text>
                </View>
                <Text style={styles.tierLabel}>
                  {reward.tier === 'big' ? 'פרס גדול' : 'פרס מהיר'}
                </Text>
                {reward.description ? (
                  <Text style={styles.description}>{reward.description}</Text>
                ) : null}
                <Text style={styles.progressText}>
                  {canAfford
                    ? 'יש לך מספיק נקודות למימוש הפרס'
                    : `חסרות לך עוד ${missingPoints} נקודות`}
                </Text>

                <TouchableOpacity
                  style={[
                    styles.requestBtn,
                    (!canAfford || isSubmitting) && styles.requestBtnDisabled,
                  ]}
                  onPress={() => handleRequestRedemption(reward)}
                  disabled={!canAfford || isSubmitting}
                >
                  {isSubmitting ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.btnText}>בקש מימוש</Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          })
        )}

        <Text style={styles.sectionTitle}>היסטוריית בקשות המימוש שלי</Text>
        {redemptions.length === 0 ? (
          <Text style={styles.empty}>עדיין לא שלחת בקשות למימוש פרסים.</Text>
        ) : (
          redemptions.map((item) => (
            <View key={item.id} style={styles.historyCard}>
              <Text style={styles.historyTitle}>
                {rewardTitleById[item.reward_id] ?? 'פרס'} ({item.points_spent} נקודות)
              </Text>
              <Text style={styles.historyMeta}>
                סטטוס: {REDEMPTION_STATUS_LABELS[item.status]}
              </Text>
            </View>
          ))
        )}

        <Text style={styles.sectionTitle}>היסטוריית תנועות נקודות</Text>
        {transactions.length === 0 ? (
          <Text style={styles.empty}>אין תנועות נקודות מתועדות עדיין.</Text>
        ) : (
          transactions.map((tx) => {
            const sign = tx.delta_points > 0 ? `+${tx.delta_points}` : `${tx.delta_points}`;

            return (
              <View key={tx.id} style={styles.txCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.txReason}>{TRANSACTION_REASON_LABELS[tx.reason]}</Text>
                  <Text
                    style={[
                      styles.txDelta,
                      tx.delta_points >= 0 ? styles.txPositive : styles.txNegative,
                    ]}
                  >
                    {sign}
                  </Text>
                </View>
                {tx.note ? <Text style={styles.txNote}>{tx.note}</Text> : null}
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
  balanceCard: {
    backgroundColor: '#1d4ed8',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    gap: 4,
  },
  balanceLabel: { color: '#dbeafe', fontSize: 14, fontWeight: '600' },
  balanceValue: { color: '#fff', fontSize: 28, fontWeight: '800' },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
    marginTop: 6,
    textAlign: 'right',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 14,
    gap: 6,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#111827', flex: 1, textAlign: 'right' },
  costBadge: {
    backgroundColor: '#eff6ff',
    color: '#1d4ed8',
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 13,
  },
  tierLabel: { fontSize: 12, fontWeight: '600', color: '#6b7280', textAlign: 'right' },
  description: { fontSize: 14, color: '#374151', textAlign: 'right' },
  progressText: { fontSize: 13, fontWeight: '600', color: '#047857', textAlign: 'right' },
  requestBtn: {
    marginTop: 6,
    backgroundColor: '#16a34a',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  requestBtnDisabled: { backgroundColor: '#9ca3af' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  historyCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  historyTitle: { fontSize: 15, fontWeight: '600', color: '#111827', textAlign: 'right' },
  historyMeta: { fontSize: 13, color: '#4b5563', textAlign: 'right' },
  txCard: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  txReason: { fontSize: 14, fontWeight: '700', color: '#111827', textAlign: 'right' },
  txDelta: { fontSize: 15, fontWeight: '800' },
  txPositive: { color: '#15803d' },
  txNegative: { color: '#b91c1c' },
  txNote: { fontSize: 12, color: '#6b7280', textAlign: 'right' },
  empty: { textAlign: 'center', color: '#6b7280', paddingVertical: 16, fontSize: 14 },
});
