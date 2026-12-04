import React, { useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Profile } from '../types/database';
import { ChildBoardScreen } from './ChildBoardScreen';
import { ChildProposeTaskScreen } from './ChildProposeTaskScreen';
import { ChildRewardsShopScreen } from './ChildRewardsShopScreen';

interface Props {
  profile: Profile;
}

type ChildTab = 'board' | 'propose' | 'rewards';

export function ChildNavigatorScreen({ profile }: Props) {
  const [activeTab, setActiveTab] = useState<ChildTab>('board');

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        {activeTab === 'board' ? (
          <ChildBoardScreen profile={profile} />
        ) : activeTab === 'propose' ? (
          <ChildProposeTaskScreen profile={profile} />
        ) : (
          <ChildRewardsShopScreen profile={profile} />
        )}
      </View>

      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'board' && styles.tabBtnActive]}
          onPress={() => setActiveTab('board')}
        >
          <Text style={[styles.tabText, activeTab === 'board' && styles.tabTextActive]}>
            לוח משימות
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'propose' && styles.tabBtnActive]}
          onPress={() => setActiveTab('propose')}
        >
          <Text style={[styles.tabText, activeTab === 'propose' && styles.tabTextActive]}>
            יוזמה שלי
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'rewards' && styles.tabBtnActive]}
          onPress={() => setActiveTab('rewards')}
        >
          <Text style={[styles.tabText, activeTab === 'rewards' && styles.tabTextActive]}>
            חנות פרסים
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f7f9' },
  content: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
    padding: 8,
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
  },
  tabBtnActive: {
    backgroundColor: '#059669',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
  },
  tabTextActive: {
    color: '#fff',
  },
});
