import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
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
import {
  Profile,
  TaskAssignmentType,
  TaskFrequency,
  TaskItem,
  TaskStatus,
} from '../types/database';

interface Props {
  profile: Profile;
}

const FREQUENCIES: { value: TaskFrequency; label: string }[] = [
  { value: 'once', label: 'חד-פעמית' },
  { value: 'daily', label: 'יומית' },
  { value: 'weekly', label: 'שבועית' },
];

export function ParentTasksScreen({ profile }: Props) {
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [children, setChildren] = useState<Profile[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  // מצב טופס יצירה / עריכה
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [pointsBase, setPointsBase] = useState('20');
  const [frequency, setFrequency] = useState<TaskFrequency>('once');
  const [assignmentType, setAssignmentType] = useState<TaskAssignmentType>('open');
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);

  const childrenById = React.useMemo(() => {
    const map: Record<string, Profile> = {};
    for (const child of children) {
      map[child.id] = child;
    }
    return map;
  }, [children]);

  const resetForm = useCallback(() => {
    setEditingTaskId(null);
    setTitle('');
    setDescription('');
    setPointsBase('20');
    setFrequency('once');
    setAssignmentType('open');
    setSelectedChildId(null);
  }, []);

  const loadChildren = useCallback(async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('family_id', profile.family_id)
      .eq('role', 'child')
      .order('display_name', { ascending: true });

    if (error) {
      Alert.alert('שגיאה בטעינת ילדים', error.message);
      return;
    }

    const list = (data ?? []) as Profile[];
    setChildren(list);
    if (list.length > 0 && !selectedChildId) {
      setSelectedChildId(list[0].id);
    }
  }, [profile.family_id, selectedChildId]);

  const loadTasks = useCallback(async () => {
    setRefreshing(true);
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('family_id', profile.family_id)
      .order('updated_at', { ascending: false });

    if (error) {
      Alert.alert('שגיאה בטעינת משימות', error.message);
    } else {
      setTasks((data ?? []) as TaskItem[]);
    }
    setRefreshing(false);
  }, [profile.family_id]);

  useEffect(() => {
    loadChildren();
    loadTasks();

    const channel = supabase
      .channel(`parent-tasks-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
          filter: `family_id=eq.${profile.family_id}`,
        },
        () => {
          loadTasks();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadChildren, loadTasks, profile.family_id, profile.id]);

  function startEditing(task: TaskItem) {
    setEditingTaskId(task.id);
    setTitle(task.title);
    setDescription(task.description ?? '');
    setPointsBase(String(task.points_base));
    setFrequency(task.frequency);
    setAssignmentType(task.assignment_type);
    setSelectedChildId(task.assigned_to_user_id ?? children[0]?.id ?? null);
  }

  function handleSelectAssignment(nextType: TaskAssignmentType) {
    setAssignmentType(nextType);
    if (nextType === 'assigned' && !selectedChildId && children.length > 0) {
      setSelectedChildId(children[0].id);
    }
  }

  async function handleSaveTask() {
    const trimmedTitle = title.trim();
    const parsedPoints = Number.parseInt(pointsBase, 10);

    if (!trimmedTitle) {
      Alert.alert('חסרה כותרת', 'יש להזין כותרת למשימה.');
      return;
    }

    if (Number.isNaN(parsedPoints) || parsedPoints < 0) {
      Alert.alert('ניקוד לא תקין', 'יש להזין מספר נקודות בסיס שלם שאינו שלילי.');
      return;
    }

    if (assignmentType === 'assigned' && !selectedChildId) {
      Alert.alert('נדרש שיוך לילד', 'יש לבחור ילד שאליו משויכת המשימה.');
      return;
    }

    const assignedChildId = assignmentType === 'assigned' ? selectedChildId : null;
    const nowIso = new Date().toISOString();

    setSaving(true);

    if (editingTaskId) {
      const existing = tasks.find((t) => t.id === editingTaskId);
      let nextStatus: TaskStatus = existing?.status ?? 'open';
      if (existing && ['open', 'in_progress'].includes(existing.status)) {
        nextStatus = assignmentType === 'assigned' ? 'in_progress' : 'open';
      }

      const { error } = await supabase
        .from('tasks')
        .update({
          title: trimmedTitle,
          description: description.trim() || null,
          points_base: parsedPoints,
          frequency,
          assignment_type: assignmentType,
          assigned_to_user_id: assignedChildId,
          status: nextStatus,
          updated_at: nowIso,
        })
        .eq('id', editingTaskId)
        .eq('family_id', profile.family_id);

      setSaving(false);

      if (error) {
        Alert.alert('שגיאה בעדכון משימה', error.message);
        return;
      }

      resetForm();
      loadTasks();
      return;
    }

    const { error } = await supabase.from('tasks').insert({
      family_id: profile.family_id,
      title: trimmedTitle,
      description: description.trim() || null,
      points_base: parsedPoints,
      bonus_points: 0,
      frequency,
      assignment_type: assignmentType,
      origin: 'parent',
      created_by_user_id: profile.id,
      assigned_to_user_id: assignedChildId,
      status: assignmentType === 'assigned' ? 'in_progress' : 'open',
      updated_at: nowIso,
    });

    setSaving(false);

    if (error) {
      Alert.alert('שגיאה ביצירת משימה', error.message);
      return;
    }

    resetForm();
    loadTasks();
  }

  function confirmDeleteTask(task: TaskItem) {
    Alert.alert('מחיקת משימה', `למחוק את "${task.title}"?`, [
      { text: 'ביטול', style: 'cancel' },
      {
        text: 'מחק',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase
            .from('tasks')
            .delete()
            .eq('id', task.id)
            .eq('family_id', profile.family_id);

          if (error) {
            Alert.alert('שגיאה במחיקה', error.message);
            return;
          }

          if (editingTaskId === task.id) {
            resetForm();
          }
          loadTasks();
        },
      },
    ]);
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <FlatList
          data={tasks}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                loadChildren();
                loadTasks();
              }}
            />
          }
          ListHeaderComponent={
            <View style={styles.formCard}>
              <View style={styles.formHeaderRow}>
                <Text style={styles.formTitle}>
                  {editingTaskId ? 'עריכת משימה' : 'יצירת משימה חדשה'}
                </Text>
                {editingTaskId ? (
                  <TouchableOpacity onPress={resetForm}>
                    <Text style={styles.cancelLink}>ביטול עריכה</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <Text style={styles.label}>כותרת משימה</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="למשל: סידור חדר או הוצאת זבל"
                placeholderTextColor="#9ca3af"
                editable={!saving}
              />

              <Text style={styles.label}>תיאור קצר (אופציונלי)</Text>
              <TextInput
                style={styles.input}
                value={description}
                onChangeText={setDescription}
                placeholder="פרטים נוספים או דגשים לביצוע"
                placeholderTextColor="#9ca3af"
                editable={!saving}
              />

              <Text style={styles.label}>ניקוד בסיס</Text>
              <TextInput
                style={styles.input}
                value={pointsBase}
                onChangeText={setPointsBase}
                placeholder="20"
                placeholderTextColor="#9ca3af"
                keyboardType="number-pad"
                editable={!saving}
              />

              <Text style={styles.label}>תדירות</Text>
              <View style={styles.chipsRow}>
                {FREQUENCIES.map((item) => {
                  const active = frequency === item.value;
                  return (
                    <TouchableOpacity
                      key={item.value}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => setFrequency(item.value)}
                      disabled={saving}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.label}>סוג שיוך</Text>
              <View style={styles.chipsRow}>
                <TouchableOpacity
                  style={[styles.chip, assignmentType === 'open' && styles.chipActive]}
                  onPress={() => handleSelectAssignment('open')}
                  disabled={saving}
                >
                  <Text
                    style={[
                      styles.chipText,
                      assignmentType === 'open' && styles.chipTextActive,
                    ]}
                  >
                    פתוחה לילדים
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.chip, assignmentType === 'assigned' && styles.chipActive]}
                  onPress={() => handleSelectAssignment('assigned')}
                  disabled={saving}
                >
                  <Text
                    style={[
                      styles.chipText,
                      assignmentType === 'assigned' && styles.chipTextActive,
                    ]}
                  >
                    משויכת לילד
                  </Text>
                </TouchableOpacity>
              </View>

              {assignmentType === 'assigned' ? (
                <View style={styles.childPickerBox}>
                  <Text style={styles.label}>בחר ילד</Text>
                  {children.length === 0 ? (
                    <Text style={styles.mutedText}>לא נמצאו פרופילים של ילדים במשפחה.</Text>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={styles.chipsRow}>
                        {children.map((child) => {
                          const active = selectedChildId === child.id;
                          return (
                            <TouchableOpacity
                              key={child.id}
                              style={[styles.childChip, active && styles.childChipActive]}
                              onPress={() => setSelectedChildId(child.id)}
                              disabled={saving}
                            >
                              <Text
                                style={[
                                  styles.childChipText,
                                  active && styles.childChipTextActive,
                                ]}
                              >
                                {child.display_name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </ScrollView>
                  )}
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.saveBtn, saving && styles.btnDisabled]}
                onPress={handleSaveTask}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.saveBtnText}>
                    {editingTaskId ? 'שמור שינויים' : 'צור משימה'}
                  </Text>
                )}
              </TouchableOpacity>

              <Text style={styles.listHeading}>משימות במשפחה ({tasks.length})</Text>
            </View>
          }
          renderItem={({ item }) => {
            const assignedChildName = item.assigned_to_user_id
              ? childrenById[item.assigned_to_user_id]?.display_name ?? 'ילד משויך'
              : 'פתוחה';
            const freqLabel =
              FREQUENCIES.find((f) => f.value === item.frequency)?.label ?? item.frequency;

            return (
              <View style={styles.taskCard}>
                <Text style={styles.taskTitle}>{item.title}</Text>
                {item.description ? (
                  <Text style={styles.taskDesc}>{item.description}</Text>
                ) : null}
                <Text style={styles.meta}>
                  ניקוד: {item.points_base} | תדירות: {freqLabel} | שיוך: {assignedChildName}
                </Text>
                <Text style={styles.meta}>סטטוס: {item.status}</Text>

                <View style={styles.cardActions}>
                  <TouchableOpacity style={styles.editBtn} onPress={() => startEditing(item)}>
                    <Text style={styles.actionText}>ערוך</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.deleteBtn}
                    onPress={() => confirmDeleteTask(item)}
                  >
                    <Text style={styles.actionText}>מחק</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          }}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, backgroundColor: '#f6f7f9' },
  formCard: {
    backgroundColor: '#fff',
    margin: 16,
    marginBottom: 8,
    padding: 16,
    borderRadius: 14,
    gap: 8,
  },
  formHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  formTitle: { fontSize: 19, fontWeight: '700', color: '#111827', textAlign: 'right' },
  cancelLink: { fontSize: 13, fontWeight: '600', color: '#dc2626' },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', textAlign: 'right', marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: '#111827',
    backgroundColor: '#f9fafb',
    textAlign: 'right',
  },
  chipsRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#f9fafb',
  },
  chipActive: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  chipText: { fontSize: 13, fontWeight: '600', color: '#374151' },
  chipTextActive: { color: '#fff' },
  childPickerBox: { marginTop: 4, gap: 6 },
  childChip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  childChipActive: { backgroundColor: '#0f766e', borderColor: '#0f766e' },
  childChipText: { fontSize: 13, fontWeight: '600', color: '#1e293b' },
  childChipTextActive: { color: '#fff' },
  mutedText: { fontSize: 13, color: '#6b7280', textAlign: 'right' },
  saveBtn: {
    backgroundColor: '#2563eb',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  saveBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  btnDisabled: { opacity: 0.6 },
  listHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'right',
    marginTop: 14,
  },
  taskCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 14,
    borderRadius: 12,
  },
  taskTitle: { fontSize: 16, fontWeight: '700', color: '#111827', textAlign: 'right' },
  taskDesc: { fontSize: 13, color: '#4b5563', marginTop: 4, textAlign: 'right' },
  meta: { fontSize: 12, color: '#6b7280', marginTop: 4, textAlign: 'right' },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  editBtn: {
    backgroundColor: '#1d4ed8',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  deleteBtn: {
    backgroundColor: '#dc2626',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  actionText: { color: '#fff', fontSize: 13, fontWeight: '600' },
});
