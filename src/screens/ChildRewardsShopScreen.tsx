import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { supabase } from '../lib/supabase';
import { Profile, RewardItem, RewardRedemption } from '../types/database';

interface Props {
  profile: Profile;
}

export function ChildRewardsShopScreen({ profile }: Props) {
  const [currentProfile, setCurrentProfile] = useState<Profile>(profile);
  const [rewards, setRewards] = useState<RewardItem[]>([]);
  const [redemptions, setRedemptions] = useState<RewardRedemption[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [requestingId, setRequestingId] = useState<string | null>(null);

  useEffect(() => {
    setCurrentProfile(profile);
  }, [profile]);

  const rewardsById = useMemo(() => {
    const map: Record<string, RewardItem> = {};
    for (const r of rewards) {
      map[r.id] = r;
    }
    return map;
  }, [rewards]);

  const loadShopData = useCallback(async () => {
    setRefreshing(true);

    const [profileRes, rewardsRes, redemptionsRes] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', profile.id).single(),
      supabase
        .from('rewards')
        .select('*')
        .eq('family_id', profile.family_id)
        .eq('is_active', true)
        .order('points_cost', { ascending: true }),
      supabase
        .from('reward_redemptions')
        .select('*')
        .eq('family_id', profile.family_id)
        .eq('child_user_id', profile.id)
        .order('created_at', { ascending: false }),
    ]);

    if (!profileRes.error && profileRes.data) {
      setCurrentProfile(profileRes.data as Profile);
    }

    if (rewardsRes.error) {
      Alert.alert('שגיאה בטעינת פרסים', rewardsRes.error.message);
    } else {
      setRewards((rewardsRes.data ?? []) as RewardItem[]);
    }

    if (redemptionsRes.error) {
      Alert.alert('שגיאה בטעינת בקשות מימוש', redemptionsRes.error.message);
    } else {
      setRedemptions((redemptionsRes.data ?? []) as RewardRedemption[]);
    }

    setRefreshing(false);
  }, [profile.family_id, profile.id]);

  useEffect(() => {
    loadShopData();

    const channel = supabase
      .channel(`child-rewards-${profile.id}`)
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
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${profile.id}`,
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
    if (requestingId) return;

    if (currentProfile.points_balance < reward.points_cost) {
      const missing = reward.points_cost - currentProfile.points_balance;
      Alert.alert('חסרות נקודות', `חסרות לך ${missing} נקודות למימוש הפרס.`);
      return;
    }

    setRequestingId(reward.id);
    const { error } = await supabase.from('reward_redemptions').insert({
      family_id: currentProfile.family_id,
      reward_id: reward.id,
      child_user_id: currentProfile.id,
      points_spent: reward.points_cost,
      status: 'requested',
    });
    setRequestingId(null);

    if (error) {
      Alert.alert('שגיאה בשליחת בקשה', error.message);
      return;
    }

    Alert.alert('בקשת המימוש נשלחה', 'הבקשה ממתינה לאישור הורה.');
    loadShopData();
  }

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        data={rewards}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={loadShopData} />}
        ListHeaderComponent={
          <View style={styles.balanceCard}>
            <Text style={styles.title}>חנות פרסים</Text>
            <Text style={styles.balance}>היתרה שלך: {currentProfile.points_balance} נקודות</Text>
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>אין כרגע פרסים פעילים בקטלוג המשפחתי.</Text>
        }
        renderItem={({ item }) => {
          const canAfford = currentProfile.points_balance >= item.points_cost;
          const missingPoints = Math.max(0, item.points_cost - currentProfile.points_balance);
          const tierLabel = item.tier === 'quick' ? 'פרס מהיר' : 'פרס גדול';
          const isRequesting = requestingId === item.id;

          return (
            <View style={styles.rewardCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.rewardTitle}>{item.title}</Text>
                <Text style={styles.tierBadge}>{tierLabel}</Text>
              </View>
              {item.description ? (
                <Text style={styles.rewardDesc}>{item.description}</Text>
              ) : null}
              <Text style={styles.costText}>עלות: {item.points_cost} נקודות</Text>
              {!canAfford ? (
                <Text style={styles.missingText}>חסרות {missingPoints} נקודות</Text>
              ) : null}

              <TouchableOpacity
                style={[
                  styles.requestBtn,
                  (!canAfford || Boolean(requestingId)) && styles.requestBtnDisabled,
                ]}
                onPress={() => handleRequestRedemption(item)}
                disabled={!canAfford || Boolean(requestingId)}
              >
                {isRequesting ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.requestBtnText}>בקש מימוש</Text>
                )}
              </TouchableOpacity>
            </View>
          );
        }}
        ListFooterComponent={
          <View style={styles.historySection}>
            <Text style={styles.historyTitle}>בקשות המימוש שלי ({redemptions.length})</Text>
            {redemptions.length === 0 ? (
              <Text style={styles.emptySmall}>עדיין אין בקשות מימוש.</Text>
            ) : (
              redemptions.map((req) => {
                const rewardName = rewardsById[req.reward_id]?.title ?? 'פרס משפחתי';
                return (
                  <View key={req.id} style={styles.historyCard}>
                    <Text style={styles.historyItemTitle}>{rewardName}</Text>
                    <Text style={styles.meta}>
                      {req.points_spent} נקודות | סטטוס: {req.status}
                    </Text>
                  </View>
                );
              })
            )}
          </View>
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f7f9' },
  balanceCard: {
    backgroundColor: '#fff',
    margin: 16,
    marginBottom: 8,
    padding: 16,
    borderRadius: 14,
  },
  title: { fontSize: 20, fontWeight: '700', color: '#111827', textAlign: 'right' },
  balance: { fontSize: 16, fontWeight: '600', color: '#0f766e', marginTop: 6, textAlign: 'right' },
  empty: { fontSize: 14, color: '#6b7280', textAlign: 'center', marginTop: 24 },
  emptySmall: { fontSize: 13, color: '#6b7280', textAlign: 'right', marginTop: 6 },
  rewardCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 14,
    borderRadius: 12,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rewardTitle: { fontSize: 16, fontWeight: '700', color: '#111827', flex: 1, textAlign: 'right' },
  tierBadge: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1d4ed8',
    backgroundColor: '#eff6ff',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginRight: 8,
  },
  rewardDesc: { fontSize: 13, color: '#4b5563', marginTop: 4, textAlign: 'right' },
  costText: { fontSize: 14, fontWeight: '600', color: '#111827', marginTop: 8, textAlign: 'right' },
  missingText: { fontSize: 12, color: '#b45309', marginTop: 2, textAlign: 'right' },
  requestBtn: {
    backgroundColor: '#059669',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  requestBtnDisabled: { backgroundColor: '#9ca3af' },
  requestBtnText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  historySection: { margin: 16, marginTop: 8, marginBottom: 28 },
  historyTitle: { fontSize: 16, fontWeight: '700', color: '#111827', textAlign: 'right' },
  historyCard: {
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 10,
    marginTop: 8,
  },
  historyItemTitle: { fontSize: 14, fontWeight: '600', color: '#111827', textAlign: 'right' },
  meta: { fontSize: 12, color: '#6b7280', marginTop: 3, textAlign: 'right' },
});
