import { db } from '../db.ts';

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

export interface WorkloadMember {
  userId: number;
  fullName: string;
  email: string;
  role: string;
  jobTitle: string;
  weeklyCapacityHours: number;
  assignedOpenHours: number;
  openTaskCount: number;
  utilizationPct: number;
  band: 'Underloaded' | 'Optimal' | 'Overloaded';
  skills: { id: number; name: string; category: string; proficiency: string }[];
}

export interface ProjectHealthReport {
  projectId: number;
  projectCode: string;
  projectName: string;
  projectStatus: string;
  endDate: string;
  healthScore: number;
  healthBand: 'Healthy' | 'At Risk' | 'Critical';
  progressPct: number;
  overdueTasks: {
    id: number;
    title: string;
    dueDate: string;
    priority: string;
    assigneeName: string | null;
    daysOverdue: number;
  }[];
  upcomingTasks: {
    id: number;
    title: string;
    dueDate: string;
    priority: string;
    assigneeName: string | null;
  }[];
  blockedTasks: {
    id: number;
    title: string;
    blockerReason: string;
    assigneeName: string | null;
  }[];
  unassignedUrgentTasks: {
    id: number;
    title: string;
    priority: string;
    dueDate: string | null;
  }[];
  overdueMilestones: {
    id: number;
    title: string;
    dueDate: string;
    progressPct: number;
  }[];
  criticalOpenIssues: {
    id: number;
    title: string;
    severity: string;
    status: string;
  }[];
  dependencyRisks: {
    upstreamTaskId: number;
    upstreamTitle: string;
    upstreamStatus: string;
    upstreamDueDate: string | null;
    downstreamCount: number;
    downstreamTitles: string[];
  }[];
}

export interface SprintCapacityStats {
  sprintWeeks: number;
  plannedHours: number;
  openHours: number;
  teamAvailableHours: number;
  capacityUtilizationPct: number;
  isOverCommitted: boolean;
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

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function diffDays(dateA: string, dateB: string): number {
  const msA = new Date(`${dateA}T00:00:00Z`).getTime();
  const msB = new Date(`${dateB}T00:00:00Z`).getTime();
  return Math.round((msA - msB) / (1000 * 60 * 60 * 24));
}

export function computeTaskProgressForWhere(whereSql: string, params: (string | number)[]): ProgressStats {
  const row = db
    .prepare(
      `SELECT
         COUNT(*) AS totalTasks,
         SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS doneTasks,
         SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS inProgressTasks,
         SUM(CASE WHEN status = 'in_review' THEN 1 ELSE 0 END) AS inReviewTasks,
         SUM(CASE WHEN status = 'todo' THEN 1 ELSE 0 END) AS todoTasks,
         COALESCE(SUM(estimated_hours), 0) AS estimatedHours,
         COALESCE(SUM(actual_hours), 0) AS actualHours
       FROM tasks
       WHERE is_personal = 0 AND ${whereSql}`
    )
    .get(...params) as {
    totalTasks: number;
    doneTasks: number | null;
    inProgressTasks: number | null;
    inReviewTasks: number | null;
    todoTasks: number | null;
    estimatedHours: number;
    actualHours: number;
  };

  const total = row.totalTasks || 0;
  const done = row.doneTasks || 0;
  return {
    totalTasks: total,
    doneTasks: done,
    inProgressTasks: row.inProgressTasks || 0,
    inReviewTasks: row.inReviewTasks || 0,
    todoTasks: row.todoTasks || 0,
    progressPct: total > 0 ? Math.round((done / total) * 100) : 0,
    estimatedHours: Number(row.estimatedHours || 0),
    actualHours: Number(row.actualHours || 0),
  };
}

export function computeProjectProgress(projectId: number): ProgressStats {
  return computeTaskProgressForWhere('project_id = ?', [projectId]);
}

export function computeMilestoneProgress(milestoneId: number): ProgressStats {
  return computeTaskProgressForWhere('milestone_id = ?', [milestoneId]);
}

export function computeSprintProgress(sprintId: number): ProgressStats {
  return computeTaskProgressForWhere('sprint_id = ?', [sprintId]);
}

export function computeSprintCapacity(
  projectId: number,
  sprintId: number,
  startDate: string,
  endDate: string
): SprintCapacityStats {
  const prog = computeSprintProgress(sprintId);
  const sprintDays = Math.max(1, diffDays(endDate, startDate) + 1);
  const sprintWeeks = Math.max(0.5, Number((sprintDays / 7).toFixed(2)));

  const members = db
    .prepare(
      `SELECT u.weekly_capacity_hours, pm.allocation_pct
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ? AND u.is_active = 1 AND pm.project_role != 'viewer'`
    )
    .all(projectId) as { weekly_capacity_hours: number; allocation_pct: number }[];

  const weeklyAllocated = members.reduce(
    (sum, m) => sum + m.weekly_capacity_hours * (m.allocation_pct / 100),
    0
  );
  const teamAvailableHours = Number((weeklyAllocated * sprintWeeks).toFixed(1));

  const openRow = db
    .prepare(
      `SELECT COALESCE(SUM(estimated_hours), 0) AS openHours
       FROM tasks
       WHERE is_personal = 0 AND sprint_id = ? AND status != 'done'`
    )
    .get(sprintId) as { openHours: number };

  const plannedHours = Number(prog.estimatedHours.toFixed(1));
  const openHours = Number((openRow.openHours || 0).toFixed(1));
  const capacityUtilizationPct =
    teamAvailableHours > 0 ? Math.round((plannedHours / teamAvailableHours) * 100) : plannedHours > 0 ? 100 : 0;

  return {
    sprintWeeks,
    plannedHours,
    openHours,
    teamAvailableHours,
    capacityUtilizationPct,
    isOverCommitted: teamAvailableHours > 0 && plannedHours > teamAvailableHours,
  };
}

export function computeTeamWorkload(projectId?: number): WorkloadMember[] {
  const users = projectId
    ? (db
        .prepare(
          `SELECT u.id, u.full_name, u.email, u.role, u.job_title, u.weekly_capacity_hours
           FROM users u
           JOIN project_members pm ON pm.user_id = u.id
           WHERE u.is_active = 1 AND pm.project_id = ?
           ORDER BY u.full_name ASC`
        )
        .all(projectId) as {
        id: number;
        full_name: string;
        email: string;
        role: string;
        job_title: string;
        weekly_capacity_hours: number;
      }[])
    : (db
        .prepare(
          `SELECT id, full_name, email, role, job_title, weekly_capacity_hours
           FROM users
           WHERE is_active = 1
           ORDER BY full_name ASC`
        )
        .all() as {
        id: number;
        full_name: string;
        email: string;
        role: string;
        job_title: string;
        weekly_capacity_hours: number;
      }[]);

  const skillRows = db
    .prepare(
      `SELECT us.user_id, s.id, s.name, s.category, us.proficiency
       FROM user_skills us
       JOIN skills s ON s.id = us.skill_id
       ORDER BY s.name ASC`
    )
    .all() as {
    user_id: number;
    id: number;
    name: string;
    category: string;
    proficiency: string;
  }[];

  const skillsByUser = new Map<number, { id: number; name: string; category: string; proficiency: string }[]>();
  for (const row of skillRows) {
    const arr = skillsByUser.get(row.user_id) || [];
    arr.push({ id: row.id, name: row.name, category: row.category, proficiency: row.proficiency });
    skillsByUser.set(row.user_id, arr);
  }

  return users.map((u) => {
    const loadRow = projectId
      ? (db
          .prepare(
            `SELECT COALESCE(SUM(estimated_hours), 0) AS hours, COUNT(*) AS cnt
             FROM tasks
             WHERE is_personal = 0 AND project_id = ? AND assignee_id = ? AND status != 'done'`
          )
          .get(projectId, u.id) as { hours: number; cnt: number })
      : (db
          .prepare(
            `SELECT COALESCE(SUM(estimated_hours), 0) AS hours, COUNT(*) AS cnt
             FROM tasks
             WHERE is_personal = 0 AND assignee_id = ? AND status != 'done'`
          )
          .get(u.id) as { hours: number; cnt: number });

    const assignedOpenHours = Number((loadRow.hours || 0).toFixed(1));
    const capacity = u.weekly_capacity_hours > 0 ? u.weekly_capacity_hours : 40;
    const utilizationPct = Math.round((assignedOpenHours / capacity) * 100);
    let band: 'Underloaded' | 'Optimal' | 'Overloaded' = 'Optimal';
    if (utilizationPct < 60) band = 'Underloaded';
    else if (utilizationPct > 85) band = 'Overloaded';

    return {
      userId: u.id,
      fullName: u.full_name,
      email: u.email,
      role: u.role,
      jobTitle: u.job_title,
      weeklyCapacityHours: capacity,
      assignedOpenHours,
      openTaskCount: loadRow.cnt || 0,
      utilizationPct,
      band,
      skills: skillsByUser.get(u.id) || [],
    };
  });
}

export function computeDeadlineIQForProject(projectId: number): ProjectHealthReport | null {
  const project = db
    .prepare(`SELECT id, code, name, status, end_date FROM projects WHERE id = ?`)
    .get(projectId) as { id: number; code: string; name: string; status: string; end_date: string } | undefined;

  if (!project) return null;

  const today = todayIso();
  const plus2Days = addDaysIso(2);
  const progress = computeProjectProgress(projectId);

  const overdueTasksRaw = db
    .prepare(
      `SELECT t.id, t.title, t.due_date, t.priority, u.full_name AS assignee_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.is_personal = 0 AND t.project_id = ? AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < ?
       ORDER BY t.due_date ASC`
    )
    .all(projectId, today) as {
    id: number;
    title: string;
    due_date: string;
    priority: string;
    assignee_name: string | null;
  }[];

  const overdueTasks = overdueTasksRaw.map((t) => ({
    id: t.id,
    title: t.title,
    dueDate: t.due_date,
    priority: t.priority,
    assigneeName: t.assignee_name,
    daysOverdue: Math.max(1, diffDays(today, t.due_date)),
  }));

  const upcomingTasksRaw = db
    .prepare(
      `SELECT t.id, t.title, t.due_date, t.priority, u.full_name AS assignee_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.is_personal = 0 AND t.project_id = ? AND t.status != 'done'
         AND t.due_date IS NOT NULL AND t.due_date >= ? AND t.due_date <= ?
       ORDER BY t.due_date ASC`
    )
    .all(projectId, today, plus2Days) as {
    id: number;
    title: string;
    due_date: string;
    priority: string;
    assignee_name: string | null;
  }[];

  const upcomingTasks = upcomingTasksRaw.map((t) => ({
    id: t.id,
    title: t.title,
    dueDate: t.due_date,
    priority: t.priority,
    assigneeName: t.assignee_name,
  }));

  const blockedTasksRaw = db
    .prepare(
      `SELECT t.id, t.title, t.blocker_reason, u.full_name AS assignee_name
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.is_personal = 0 AND t.project_id = ? AND t.status != 'done' AND t.is_blocked = 1`
    )
    .all(projectId) as { id: number; title: string; blocker_reason: string; assignee_name: string | null }[];

  const blockedTasks = blockedTasksRaw.map((t) => ({
    id: t.id,
    title: t.title,
    blockerReason: t.blocker_reason || 'Blocker flagged without note',
    assigneeName: t.assignee_name,
  }));

  const unassignedUrgentTasksRaw = db
    .prepare(
      `SELECT id, title, priority, due_date
       FROM tasks
       WHERE is_personal = 0 AND project_id = ? AND status != 'done'
         AND assignee_id IS NULL AND priority IN ('high', 'critical')`
    )
    .all(projectId) as { id: number; title: string; priority: string; due_date: string | null }[];

  const unassignedUrgentTasks = unassignedUrgentTasksRaw.map((t) => ({
    id: t.id,
    title: t.title,
    priority: t.priority,
    dueDate: t.due_date,
  }));

  const milestonesRaw = db
    .prepare(
      `SELECT id, title, due_date, status
       FROM milestones
       WHERE project_id = ? AND status != 'completed' AND due_date < ?`
    )
    .all(projectId, today) as { id: number; title: string; due_date: string; status: string }[];

  const overdueMilestones = milestonesRaw.map((m) => ({
    id: m.id,
    title: m.title,
    dueDate: m.due_date,
    progressPct: computeMilestoneProgress(m.id).progressPct,
  }));

  const criticalIssuesRaw = db
    .prepare(
      `SELECT id, title, severity, status
       FROM issues
       WHERE project_id = ? AND severity IN ('critical', 'high') AND status NOT IN ('resolved', 'closed')`
    )
    .all(projectId) as { id: number; title: string; severity: string; status: string }[];

  const depRows = db
    .prepare(
      `SELECT up.id AS upstreamTaskId, up.title AS upstreamTitle, up.status AS upstreamStatus,
              up.due_date AS upstreamDueDate, up.is_blocked AS upstreamBlocked,
              dn.title AS downstreamTitle
       FROM task_dependencies td
       JOIN tasks up ON up.id = td.depends_on_task_id
       JOIN tasks dn ON dn.id = td.task_id
       WHERE up.project_id = ? AND dn.project_id = ?
         AND up.status != 'done' AND dn.status != 'done'`
    )
    .all(projectId, projectId) as {
    upstreamTaskId: number;
    upstreamTitle: string;
    upstreamStatus: string;
    upstreamDueDate: string | null;
    upstreamBlocked: number;
    downstreamTitle: string;
  }[];

  const depMap = new Map<
    number,
    {
      upstreamTaskId: number;
      upstreamTitle: string;
      upstreamStatus: string;
      upstreamDueDate: string | null;
      isElevatedRisk: boolean;
      downstreamTitles: string[];
    }
  >();
  for (const row of depRows) {
    const existing = depMap.get(row.upstreamTaskId);
    const elevated = Boolean(row.upstreamBlocked === 1 || (row.upstreamDueDate && row.upstreamDueDate < today));
    if (existing) {
      existing.downstreamTitles.push(row.downstreamTitle);
    } else {
      depMap.set(row.upstreamTaskId, {
        upstreamTaskId: row.upstreamTaskId,
        upstreamTitle: row.upstreamTitle,
        upstreamStatus: row.upstreamStatus,
        upstreamDueDate: row.upstreamDueDate,
        isElevatedRisk: elevated,
        downstreamTitles: [row.downstreamTitle],
      });
    }
  }

  const dependencyRisks = Array.from(depMap.values())
    .sort((a, b) => b.downstreamTitles.length - a.downstreamTitles.length)
    .map((d) => ({
      upstreamTaskId: d.upstreamTaskId,
      upstreamTitle: d.upstreamTitle,
      upstreamStatus: d.upstreamStatus,
      upstreamDueDate: d.upstreamDueDate,
      downstreamCount: d.downstreamTitles.length,
      downstreamTitles: d.downstreamTitles,
    }));

  const elevatedDependencyChains = Array.from(depMap.values()).filter((d) => d.isElevatedRisk).length;

  // Deterministic 0–100 Health Score
  let score = 100;
  score -= overdueTasks.length * 14;
  score -= upcomingTasks.length * 4;
  score -= blockedTasks.length * 10;
  score -= unassignedUrgentTasks.length * 8;
  score -= overdueMilestones.length * 15;
  score -= criticalIssuesRaw.filter((i) => i.severity === 'critical').length * 12;
  score -= criticalIssuesRaw.filter((i) => i.severity === 'high').length * 6;
  score -= Math.min(15, elevatedDependencyChains * 5);
  score = Math.max(0, Math.min(100, score));

  let healthBand: 'Healthy' | 'At Risk' | 'Critical' = 'Healthy';
  if (score < 50) healthBand = 'Critical';
  else if (score < 75) healthBand = 'At Risk';

  return {
    projectId: project.id,
    projectCode: project.code,
    projectName: project.name,
    projectStatus: project.status,
    endDate: project.end_date,
    healthScore: score,
    healthBand,
    progressPct: progress.progressPct,
    overdueTasks,
    upcomingTasks,
    blockedTasks,
    unassignedUrgentTasks,
    overdueMilestones,
    criticalOpenIssues: criticalIssuesRaw,
    dependencyRisks,
  };
}

export function computeRebalanceSuggestions(projectIds: number[]): RebalanceSuggestion[] {
  if (projectIds.length === 0) return [];
  const suggestions: RebalanceSuggestion[] = [];

  for (const projectId of projectIds) {
    const project = db
      .prepare(`SELECT id, code, status FROM projects WHERE id = ?`)
      .get(projectId) as { id: number; code: string; status: string } | undefined;
    if (!project || project.status === 'archived' || project.status === 'completed') continue;

    const projectWorkload = computeTeamWorkload(projectId);
    const nonViewerIds = new Set(
      (
        db
          .prepare(`SELECT user_id FROM project_members WHERE project_id = ? AND project_role != 'viewer'`)
          .all(projectId) as { user_id: number }[]
      ).map((r) => r.user_id)
    );

    const eligibleMembers = projectWorkload.filter((m) => nonViewerIds.has(m.userId));
    if (eligibleMembers.length < 2) continue;

    const loadByUser = new Map<number, WorkloadMember>(eligibleMembers.map((m) => [m.userId, { ...m }]));

    const candidateTasks = db
      .prepare(
        `SELECT id, title, description, priority, estimated_hours, assignee_id
         FROM tasks
         WHERE is_personal = 0 AND project_id = ? AND status != 'done'
         ORDER BY CASE priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
                  estimated_hours DESC`
      )
      .all(projectId) as {
      id: number;
      title: string;
      description: string;
      priority: string;
      estimated_hours: number;
      assignee_id: number | null;
    }[];

    for (const task of candidateTasks) {
      if (suggestions.length >= 12) break;
      const currentMember = task.assignee_id ? loadByUser.get(task.assignee_id) || null : null;
      const isUrgentUnassigned =
        task.assignee_id === null && (task.priority === 'critical' || task.priority === 'high');
      const isFromOverloaded = currentMember !== null && currentMember.utilizationPct > 85;

      if (!isUrgentUnassigned && !isFromOverloaded) continue;

      const taskText = `${task.title} ${task.description}`.toLowerCase();
      let bestCandidate: {
        member: WorkloadMember;
        matchedSkills: string[];
        projectedPct: number;
        score: number;
      } | null = null;

      for (const candidate of loadByUser.values()) {
        if (candidate.userId === task.assignee_id) continue;
        const projectedHours = candidate.assignedOpenHours + task.estimated_hours;
        const projectedPct = Math.round((projectedHours / candidate.weeklyCapacityHours) * 100);
        if (projectedPct > 95) continue;

        const matchedSkills = candidate.skills
          .filter((s) => taskText.includes(s.name.toLowerCase()))
          .map((s) => s.name);

        const skillBonus = matchedSkills.length * 30;
        const candidateScore = skillBonus + (100 - projectedPct);
        if (!bestCandidate || candidateScore > bestCandidate.score) {
          bestCandidate = { member: candidate, matchedSkills, projectedPct, score: candidateScore };
        }
      }

      if (!bestCandidate) continue;

      const reasonParts: string[] = [];
      if (isUrgentUnassigned) {
        reasonParts.push(`Unassigned ${task.priority}-priority task`);
      } else if (currentMember) {
        reasonParts.push(`${currentMember.fullName} is at ${currentMember.utilizationPct}% load`);
      }
      if (bestCandidate.matchedSkills.length > 0) {
        reasonParts.push(`matches skills (${bestCandidate.matchedSkills.join(', ')})`);
      } else {
        reasonParts.push(`${bestCandidate.member.fullName} has available capacity (${bestCandidate.member.utilizationPct}%)`);
      }

      suggestions.push({
        projectId: project.id,
        projectCode: project.code,
        taskId: task.id,
        taskTitle: task.title,
        priority: task.priority,
        estimatedHours: task.estimated_hours,
        currentAssigneeId: currentMember ? currentMember.userId : null,
        currentAssigneeName: currentMember ? currentMember.fullName : null,
        currentUtilizationPct: currentMember ? currentMember.utilizationPct : null,
        suggestedAssigneeId: bestCandidate.member.userId,
        suggestedAssigneeName: bestCandidate.member.fullName,
        targetUtilizationPct: bestCandidate.projectedPct,
        matchedSkills: bestCandidate.matchedSkills,
        reason: reasonParts.join(' · '),
      });

      // Reflect simulated move so subsequent suggestions don't overload the same teammate
      if (currentMember) {
        currentMember.assignedOpenHours = Math.max(0, currentMember.assignedOpenHours - task.estimated_hours);
        currentMember.utilizationPct = Math.round(
          (currentMember.assignedOpenHours / currentMember.weeklyCapacityHours) * 100
        );
      }
      bestCandidate.member.assignedOpenHours += task.estimated_hours;
      bestCandidate.member.utilizationPct = bestCandidate.projectedPct;
    }
  }

  return suggestions;
}

export function syncDeadlineNotificationsForUser(userId: number, accessibleProjectIds: number[]): number {
  if (accessibleProjectIds.length === 0) return 0;
  const today = todayIso();
  const plus2Days = addDaysIso(2);
  let inserted = 0;

  const placeholders = accessibleProjectIds.map(() => '?').join(',');
  const urgentTasks = db
    .prepare(
      `SELECT t.id, t.project_id, t.title, t.due_date, p.code
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       WHERE t.is_personal = 0 AND t.project_id IN (${placeholders})
         AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date <= ?
         AND (t.assignee_id = ? OR ? IN (SELECT owner_id FROM projects WHERE id = t.project_id))`
    )
    .all(...accessibleProjectIds, plus2Days, userId, userId) as {
    id: number;
    project_id: number;
    title: string;
    due_date: string;
    code: string;
  }[];

  const insertNotif = db.prepare(
    `INSERT OR IGNORE INTO notifications (user_id, project_id, category, dedup_key, title, message, due_at)
     VALUES (?, ?, 'deadline', ?, ?, ?, ?)`
  );

  for (const t of urgentTasks) {
    const isOverdue = t.due_date < today;
    const dedupKey = `task_${t.id}_${isOverdue ? 'overdue' : 'due_soon'}_${t.due_date}`;
    const title = isOverdue ? `Overdue task in ${t.code}` : `Upcoming deadline in ${t.code}`;
    const message = `"${t.title}" ${isOverdue ? 'was due on' : 'is due on'} ${t.due_date}.`;
    const res = insertNotif.run(userId, t.project_id, dedupKey, title, message, t.due_date);
    if (res.changes > 0) inserted++;
  }

  return inserted;
}
