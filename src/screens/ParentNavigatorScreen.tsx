import React, { useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Profile } from '../types/database';
import { ParentApprovalQueueScreen } from './ParentApprovalQueueScreen';
import { ParentFamilyScreen } from './ParentFamilyScreen';
import { ParentTasksScreen } from './ParentTasksScreen';

interface Props {
  profile: Profile;
}

type ParentTab = 'queue' | 'tasks' | 'family';

export function ParentNavigatorScreen({ profile }: Props) {
  const [activeTab, setActiveTab] = useState<ParentTab>('queue');

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        {activeTab === 'queue' ? (
          <ParentApprovalQueueScreen profile={profile} />
        ) : activeTab === 'tasks' ? (
          <ParentTasksScreen profile={profile} />
        ) : (
          <ParentFamilyScreen profile={profile} />
        )}
      </View>

      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'queue' && styles.tabBtnActive]}
          onPress={() => setActiveTab('queue')}
        >
          <Text style={[styles.tabText, activeTab === 'queue' && styles.tabTextActive]}>
            תור אישורים
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'tasks' && styles.tabBtnActive]}
          onPress={() => setActiveTab('tasks')}
        >
          <Text style={[styles.tabText, activeTab === 'tasks' && styles.tabTextActive]}>
            ניהול משימות
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'family' && styles.tabBtnActive]}
          onPress={() => setActiveTab('family')}
        >
          <Text style={[styles.tabText, activeTab === 'family' && styles.tabTextActive]}>
            משפחה ופרסים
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
    backgroundColor: '#1d4ed8',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
  },
  tabTextActive: {
    color: '#fff',
  },
});
