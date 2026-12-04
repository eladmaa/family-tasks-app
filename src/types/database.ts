export type UserRole = 'parent' | 'child';
export type TaskFrequency = 'once' | 'daily' | 'weekly';
export type TaskAssignmentType = 'open' | 'assigned';
export type TaskOrigin = 'parent' | 'child_proposed';
export type TaskStatus =
  | 'proposed_pending'
  | 'open'
  | 'in_progress'
  | 'submitted'
  | 'needs_revision'
  | 'approved'
  | 'rejected';

export type RewardTier = 'quick' | 'big';
export type RedemptionStatus = 'requested' | 'approved' | 'rejected';

export interface Profile {
  id: string;
  family_id: string;
  display_name: string;
  role: UserRole;
  avatar_url: string | null;
  points_balance: number;
  current_streak: number;
  streak_shield_active: boolean;
}

export interface TaskItem {
  id: string;
  family_id: string;
  title: string;
  description: string | null;
  points_base: number;
  bonus_points: number;
  frequency: TaskFrequency;
  assignment_type: TaskAssignmentType;
  origin: TaskOrigin;
  created_by_user_id: string;
  assigned_to_user_id: string | null;
  status: TaskStatus;
  proof_image_url: string | null;
  parent_note: string | null;
  due_date: string | null;
  updated_at: string;
}

export interface RewardItem {
  id: string;
  family_id: string;
  title: string;
  description: string | null;
  points_cost: number;
  tier: RewardTier;
  is_active: boolean;
}

export interface RewardRedemption {
  id: string;
  family_id: string;
  reward_id: string;
  child_user_id: string;
  points_spent: number;
  status: RedemptionStatus;
  created_at: string;
}
