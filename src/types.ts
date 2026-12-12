export type GlobalRole = 'admin' | 'pm' | 'member';
export type ProjectRole = 'manager' | 'developer' | 'designer' | 'qa' | 'viewer';
export type TaskStatus = 'todo' | 'in_progress' | 'in_review' | 'done';
export type Priority = 'low' | 'medium' | 'high' | 'critical';

export type NavSection =
  | 'dashboard'
  | 'my-day'
  | 'projects'
  | 'kanban'
  | 'milestones'
  | 'devtrack'
  | 'team'
  | 'deadline-iq'
  | 'ai-planner'
  | 'analytics'
  | 'activity'
  | 'profile';

export interface AuthUser {
  id: number;
  full_name: string;
  email: string;
  role: GlobalRole;
  job_title: string;
  weekly_capacity_hours: number;
  is_active: number;
}

export interface UserSkill {
  id: number;
  name: string;
  category: string;
  proficiency: 'beginner' | 'intermediate' | 'advanced' | 'expert';
}

export interface ProjectMember {
  user_id: number;
  project_role: ProjectRole;
  allocation_pct: number;
  full_name: string;
  email: string;
  job_title: string;
}

export interface ProgressStats {
  totalTasks: number;
  doneTasks: number;
  inProgressTasks: number;
  inReviewTasks: number;
  todoTasks: number;
  progressPct: number;
  estimatedHours: number;
  actualHours: number;
}

export interface SprintCapacityStats {
  sprintWeeks: number;
  plannedHours: number;
  openHours: number;
  teamAvailableHours: number;
  capacityUtilizationPct: number;
  isOverCommitted: boolean;
}

export interface Project {
  id: number;
  code: string;
  name: string;
  description: string;
  status: 'planning' | 'active' | 'on_hold' | 'completed' | 'archived';
  start_date: string;
  end_date: string;
  owner_id: number;
  owner_name: string;
  progress: ProgressStats;
  healthScore: number;
  healthBand: 'Healthy' | 'At Risk' | 'Critical';
  members: ProjectMember[];
  canManage: boolean;
  canEdit: boolean;
}

export interface Milestone {
  id: number;
  project_id: number;
  title: string;
  description: string;
  due_date: string;
  status: 'planned' | 'in_progress' | 'completed';
  progress: ProgressStats;
}

export interface Sprint {
  id: number;
  project_id: number;
  name: string;
  goal: string;
  start_date: string;
  end_date: string;
  status: 'planned' | 'active' | 'completed';
  progress: ProgressStats;
  capacity?: SprintCapacityStats;
}

export interface TaskDepSummary {
  id: number;
  title: string;
  status: string;
  priority?: Priority;
  due_date?: string | null;
}

export interface TaskTimeLog {
  id: number;
  task_id: number;
  user_id: number;
  author_name: string;
  hours: number;
  note: string;
  logged_date: string;
  created_at: string;
}

export interface TaskItem {
  id: number;
  project_id: number | null;
  milestone_id: number | null;
  sprint_id: number | null;
  parent_task_id: number | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  assignee_id: number | null;
  assignee_name?: string | null;
  milestone_title?: string | null;
  sprint_name?: string | null;
  project_code?: string;
  project_name?: string;
  created_by: number;
  estimated_hours: number;
  actual_hours: number;
  due_date: string | null;
  is_personal: number;
  is_blocked: number;
  blocker_reason: string;
  version: number;
  dependencies?: TaskDepSummary[];
  dependents?: TaskDepSummary[];
}

export interface IssueItem {
  id: number;
  project_id: number;
  project_code: string;
  project_name: string;
  issue_type: 'bug' | 'feature';
  title: string;
  description: string;
  severity: Priority;
  status: 'open' | 'triaged' | 'in_progress' | 'resolved' | 'closed' | 'reopened';
  steps_to_reproduce: string;
  environment: string;
  expected_behavior: string;
  actual_behavior: string;
  reported_by: number;
  reporter_name: string;
  assigned_to: number | null;
  assignee_name: string | null;
  linked_task_id: number | null;
  linked_task_title: string | null;
  linked_task_status: string | null;
  verified_by: number | null;
  verifier_name: string | null;
  verified_at: string | null;
  created_at: string;
}

export interface WorkloadMember {
  userId: number;
  fullName: string;
  email: string;
  role: GlobalRole;
  jobTitle: string;
  weeklyCapacityHours: number;
  assignedOpenHours: number;
  openTaskCount: number;
  utilizationPct: number;
  band: 'Underloaded' | 'Optimal' | 'Overloaded';
  skills: UserSkill[];
}

export interface NotificationItem {
  id: number;
  user_id: number;
  project_id: number | null;
  project_code: string | null;
  category: 'deadline' | 'reminder' | 'assignment' | 'issue' | 'ai_plan';
  title: string;
  message: string;
  due_at: string | null;
  is_read: number;
  created_at: string;
}

export interface DependencyRisk {
  upstreamTaskId: number;
  upstreamTitle: string;
  upstreamStatus: string;
  upstreamDueDate: string | null;
  downstreamCount: number;
  downstreamTitles: string[];
}

export interface RebalanceSuggestion {
  projectId: number;
  projectCode: string;
  taskId: number;
  taskTitle: string;
  priority: string;
  estimatedHours: number;
  currentAssigneeId: number | null;
  currentAssigneeName: string | null;
  currentUtilizationPct: number | null;
  suggestedAssigneeId: number;
  suggestedAssigneeName: string;
  targetUtilizationPct: number;
  matchedSkills: string[];
  reason: string;
}

export interface DeadlineIQReport {
  projectId: number;
  projectCode: string;
  projectName: string;
  projectStatus: string;
  endDate: string;
  healthScore: number;
  healthBand: 'Healthy' | 'At Risk' | 'Critical';
  progressPct: number;
  overdueTasks: { id: number; title: string; dueDate: string; priority: string; assigneeName: string | null; daysOverdue: number }[];
  upcomingTasks: { id: number; title: string; dueDate: string; priority: string; assigneeName: string | null }[];
  blockedTasks: { id: number; title: string; blockerReason: string; assigneeName: string | null }[];
  unassignedUrgentTasks: { id: number; title: string; priority: string; dueDate: string | null }[];
  overdueMilestones: { id: number; title: string; dueDate: string; progressPct: number }[];
  criticalOpenIssues: { id: number; title: string; severity: string; status: string }[];
  dependencyRisks?: DependencyRisk[];
}

export interface ActivityLogItem {
  id: number;
  project_id: number | null;
  project_code: string | null;
  project_name: string | null;
  user_id: number;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  summary: string;
  created_at: string;
}

export interface GlobalSearchResults {
  projects: { id: number; code: string; name: string; status: string }[];
  tasks: { id: number; project_id: number; project_code: string; title: string; status: TaskStatus; priority: Priority; due_date: string | null }[];
  milestones: { id: number; project_id: number; project_code: string; title: string; due_date: string; status: string }[];
  issues: { id: number; project_id: number; project_code: string; issue_type: 'bug' | 'feature'; title: string; severity: Priority; status: string }[];
  personalTasks: { id: number; title: string; status: TaskStatus; priority: Priority; due_date: string | null }[];
}

export interface GeneratedAIPlan {
  summary: string;
  milestones: { title: string; description: string; dueDate: string }[];
  tasks: {
    title: string;
    description: string;
    priority: Priority;
    estimatedHours: number;
    suggestedAssigneeId: number | null;
    suggestedAssigneeName: string | null;
    dueDate: string;
    milestoneTitle: string;
    subtasks: { title: string; estimatedHours: number }[];
  }[];
}
