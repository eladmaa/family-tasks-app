import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../lib/supabase';
import { Profile, TaskItem } from '../types/database';

interface Props {
  profile: Profile;
}

export function ChildProposeTaskScreen({ profile }: Props) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [suggestedPoints, setSuggestedPoints] = useState('20');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [proposals, setProposals] = useState<TaskItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadProposals = useCallback(async () => {
    setRefreshing(true);
    const { data, error } = await supabase
      .from('tasks')
      .select('*')
      .eq('family_id', profile.family_id)
      .eq('origin', 'child_proposed')
      .eq('created_by_user_id', profile.id)
      .order('updated_at', { ascending: false });

    if (error) {
      Alert.alert('שגיאה בטעינת הצעות', error.message);
    } else {
      setProposals((data ?? []) as TaskItem[]);
    }
    setRefreshing(false);
  }, [profile.family_id, profile.id]);

  useEffect(() => {
    loadProposals();

    const channel = supabase
      .channel(`child-proposals-${profile.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
          filter: `created_by_user_id=eq.${profile.id}`,
        },
        () => {
          loadProposals();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadProposals, profile.id]);

  async function pickFromCamera() {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('נדרשת הרשאת מצלמה', 'אפשר גישה למצלמה כדי לצרף תמונה.');
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      quality: 0.7,
      allowsEditing: false,
    });

    if (!result.canceled && result.assets[0]) {
      setImageUri(result.assets[0].uri);
    }
  }

  async function pickFromLibrary() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('נדרשת הרשאת גלריה', 'אפשר גישה לגלריה כדי לבחור תמונה.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      allowsEditing: false,
    });

    if (!result.canceled && result.assets[0]) {
      setImageUri(result.assets[0].uri);
    }
  }

  async function handleProposeTask() {
    const trimmedTitle = title.trim();
    const parsedPoints = Number.parseInt(suggestedPoints, 10);

    if (!trimmedTitle) {
      Alert.alert('חסרה כותרת', 'יש להזין כותרת להצעת המשימה.');
      return;
    }

    if (Number.isNaN(parsedPoints) || parsedPoints < 0) {
      Alert.alert('ניקוד לא תקין', 'יש להזין הצעה לניקוד (מספר שלם שאינו שלילי).');
      return;
    }

    setSubmitting(true);
    let uploadedProofPath: string | null = null;

    if (imageUri) {
      const filePath = `${profile.family_id}/${profile.id}/proposal_${Date.now()}.jpg`;
      const response = await fetch(imageUri);
      const arrayBuffer = await response.arrayBuffer();

      const { error: uploadError } = await supabase.storage
        .from('task-proofs')
        .upload(filePath, arrayBuffer, { contentType: 'image/jpeg' });

      if (uploadError) {
        setSubmitting(false);
        Alert.alert('שגיאה בהעלאת תמונה', uploadError.message);
        return;
      }
      uploadedProofPath = filePath;
    }

    const { error } = await supabase.from('tasks').insert({
      family_id: profile.family_id,
      title: trimmedTitle,
      description: description.trim() || null,
      points_base: parsedPoints,
      bonus_points: 0,
      frequency: 'once',
      assignment_type: 'assigned',
      origin: 'child_proposed',
      created_by_user_id: profile.id,
      assigned_to_user_id: profile.id,
      status: 'proposed_pending',
      proof_image_url: uploadedProofPath,
      updated_at: new Date().toISOString(),
    });

    setSubmitting(false);

    if (error) {
      Alert.alert('שגיאה בשליחת ההצעה', error.message);
      return;
    }

    setTitle('');
    setDescription('');
    setSuggestedPoints('20');
    setImageUri(null);
    Alert.alert('ההצעה נשלחה', 'המשימה ממתינה לאישור הורה.');
    loadProposals();
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <FlatList
          data={proposals}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={loadProposals} />
          }
          ListHeaderComponent={
            <View style={styles.formCard}>
              <Text style={styles.heading}>יוזמה שלי — הצעת משימה</Text>
              <Text style={styles.subtitle}>
                הצע משימה להורים ואשר את הניקוד לפני שמתחילים.
              </Text>

              <Text style={styles.label}>כותרת המשימה</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="למשל: ארגון ארון ספרים או אימון ריצה"
                placeholderTextColor="#9ca3af"
                editable={!submitting}
              />

              <Text style={styles.label}>תיאור קצר (אופציונלי)</Text>
              <TextInput
                style={styles.input}
                value={description}
                onChangeText={setDescription}
                placeholder="מה תעשה ומה יכלול הביצוע?"
                placeholderTextColor="#9ca3af"
                editable={!submitting}
              />

              <Text style={styles.label}>הצעה לניקוד</Text>
              <TextInput
                style={styles.input}
                value={suggestedPoints}
                onChangeText={setSuggestedPoints}
                placeholder="20"
                placeholderTextColor="#9ca3af"
                keyboardType="number-pad"
                editable={!submitting}
              />

              <Text style={styles.label}>תמונה אופציונלית (התחלה או יעד)</Text>
              <View style={styles.photoButtonsRow}>
                <TouchableOpacity
                  style={styles.photoBtn}
                  onPress={pickFromCamera}
                  disabled={submitting}
                >
                  <Text style={styles.photoBtnText}>צלם תמונה</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.photoBtn}
                  onPress={pickFromLibrary}
                  disabled={submitting}
                >
                  <Text style={styles.photoBtnText}>בחר מגלריה</Text>
                </TouchableOpacity>
              </View>

              {imageUri ? (
                <View style={styles.previewBox}>
                  <Image source={{ uri: imageUri }} style={styles.previewImage} resizeMode="cover" />
                  <TouchableOpacity onPress={() => setImageUri(null)} disabled={submitting}>
                    <Text style={styles.removePhotoText}>הסר תמונה</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.submitBtn, submitting && styles.disabled]}
                onPress={handleProposeTask}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.submitBtnText}>שלח הצעה לאישור</Text>
                )}
              </TouchableOpacity>

              <Text style={styles.listTitle}>ההצעות שלי ({proposals.length})</Text>
            </View>
          }
          ListEmptyComponent={
            <Text style={styles.empty}>עדיין לא שלחת הצעות למשימות.</Text>
          }
          renderItem={({ item }) => (
            <View style={styles.proposalCard}>
              <Text style={styles.proposalTitle}>{item.title}</Text>
              {item.description ? (
                <Text style={styles.proposalDesc}>{item.description}</Text>
              ) : null}
              <Text style={styles.meta}>
                ניקוד מוצע: {item.points_base} | סטטוס: {item.status}
              </Text>
              {item.parent_note ? (
                <Text style={styles.note}>הערת הורה: {item.parent_note}</Text>
              ) : null}
            </View>
          )}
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
  heading: { fontSize: 20, fontWeight: '700', color: '#111827', textAlign: 'right' },
  subtitle: { fontSize: 13, color: '#4b5563', textAlign: 'right', marginBottom: 4 },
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
  photoButtonsRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  photoBtn: {
    flex: 1,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#93c5fd',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  photoBtnText: { color: '#1d4ed8', fontWeight: '600', fontSize: 13 },
  previewBox: { marginTop: 8, gap: 6 },
  previewImage: { width: '100%', height: 180, borderRadius: 10, backgroundColor: '#e5e7eb' },
  removePhotoText: { color: '#dc2626', fontSize: 13, fontWeight: '600', textAlign: 'right' },
  submitBtn: {
    backgroundColor: '#2563eb',
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  submitBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  listTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'right',
    marginTop: 14,
  },
  empty: { fontSize: 14, color: '#6b7280', textAlign: 'center', marginTop: 20 },
  proposalCard: {
    backgroundColor: '#fff',
    marginHorizontal: 16,
    marginBottom: 10,
    padding: 14,
    borderRadius: 12,
  },
  proposalTitle: { fontSize: 16, fontWeight: '700', color: '#111827', textAlign: 'right' },
  proposalDesc: { fontSize: 13, color: '#4b5563', marginTop: 4, textAlign: 'right' },
  meta: { fontSize: 12, color: '#6b7280', marginTop: 6, textAlign: 'right' },
  note: { fontSize: 13, color: '#b45309', marginTop: 6, textAlign: 'right' },
});
