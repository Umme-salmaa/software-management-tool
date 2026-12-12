import { db } from '../db.ts';
import type { GlobalRole, ProjectRole } from '../security.ts';

export interface UserRecord {
  id: number;
  full_name: string;
  email: string;
  password_hash: string;
  role: GlobalRole;
  job_title: string;
  weekly_capacity_hours: number;
  is_active: number;
  created_at?: string;
}

export interface SafeUserRecord {
  id: number;
  full_name: string;
  email: string;
  role: GlobalRole;
  job_title: string;
  weekly_capacity_hours: number;
  is_active: number;
  created_at?: string;
}

export const AuthModel = {
  countAdmins(activeOnly = false): number {
    const sql = activeOnly
      ? `SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1`
      : `SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`;
    const row = db.prepare(sql).get() as { cnt: number };
    return row.cnt;
  },

  findUserByEmail(email: string): UserRecord | undefined {
    return db
      .prepare(
        `SELECT id, full_name, email, password_hash, role, job_title, weekly_capacity_hours, is_active
         FROM users WHERE email = ?`
      )
      .get(email) as UserRecord | undefined;
  },

  findSafeUserById(userId: number): SafeUserRecord | undefined {
    return db
      .prepare(
        `SELECT id, full_name, email, role, job_title, weekly_capacity_hours, is_active
         FROM users WHERE id = ?`
      )
      .get(userId) as SafeUserRecord | undefined;
  },

  createUser(params: {
    fullName: string;
    email: string;
    passwordHash: string;
    role: GlobalRole;
    jobTitle: string;
    weeklyCapacityHours?: number;
  }): number {
    const res = db
      .prepare(
        `INSERT INTO users (full_name, email, password_hash, role, job_title, weekly_capacity_hours, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        params.fullName,
        params.email,
        params.passwordHash,
        params.role,
        params.jobTitle,
        params.weeklyCapacityHours ?? 40
      );
    return Number(res.lastInsertRowid);
  },

  updateProfile(userId: number, fullName: string, jobTitle: string, capacity: number): void {
    db.prepare(
      `UPDATE users SET full_name = ?, job_title = ?, weekly_capacity_hours = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(fullName, jobTitle, capacity, userId);
  },

  updatePassword(userId: number, passwordHash: string): void {
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      passwordHash,
      userId
    );
  },

  getUserSkills(userId: number) {
    return db
      .prepare(
        `SELECT s.id, s.name, s.category, us.proficiency
         FROM user_skills us
         JOIN skills s ON s.id = us.skill_id
         WHERE us.user_id = ?
         ORDER BY s.name ASC`
      )
      .all(userId);
  },
};

export const TeamModel = {
  listSkills() {
    return db.prepare(`SELECT * FROM skills ORDER BY category ASC, name ASC`).all();
  },

  createSkill(name: string, category: string): number | null {
    const res = db
      .prepare(`INSERT OR IGNORE INTO skills (name, category) VALUES (?, ?)`)
      .run(name, category);
    return res.changes > 0 ? Number(res.lastInsertRowid) : null;
  },

  listAllUsers() {
    return db
      .prepare(
        `SELECT id, full_name, email, role, job_title, weekly_capacity_hours, is_active, created_at
         FROM users ORDER BY is_active DESC, full_name ASC`
      )
      .all();
  },

  updateUserAdmin(
    targetId: number,
    role: GlobalRole,
    jobTitle: string | null,
    capacity: number,
    activeFlag: number
  ): void {
    db.prepare(
      `UPDATE users
       SET role = ?, job_title = COALESCE(?, job_title), weekly_capacity_hours = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(role, jobTitle, capacity, activeFlag, targetId);
  },

  replaceUserSkills(
    userId: number,
    skills: { skillId: number; proficiency: 'beginner' | 'intermediate' | 'advanced' | 'expert' }[]
  ): void {
    db.exec('BEGIN');
    try {
      db.prepare(`DELETE FROM user_skills WHERE user_id = ?`).run(userId);
      const ins = db.prepare(
        `INSERT OR IGNORE INTO user_skills (user_id, skill_id, proficiency) VALUES (?, ?, ?)`
      );
      for (const s of skills) {
        ins.run(userId, Number(s.skillId), s.proficiency || 'intermediate');
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },
};

export const ProjectModel = {
  countProjects(): number {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM projects`).get() as { cnt: number };
    return row.cnt;
  },

  getAccessibleProjectIds(userId: number, role: GlobalRole): number[] {
    if (role === 'admin') {
      const rows = db.prepare(`SELECT id FROM projects`).all() as { id: number }[];
      return rows.map((r) => r.id);
    }
    const rows = db
      .prepare(
        `SELECT DISTINCT p.id
         FROM projects p
         LEFT JOIN project_members pm ON pm.project_id = p.id
         WHERE p.owner_id = ? OR pm.user_id = ?`
      )
      .all(userId, userId) as { id: number }[];
    return rows.map((r) => r.id);
  },

  listProjectsByIds(projectIds: number[], excludeArchived = false) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    const archivedClause = excludeArchived ? `AND p.status != 'archived'` : '';
    const orderClause = excludeArchived
      ? `ORDER BY p.updated_at DESC`
      : `ORDER BY p.status = 'archived' ASC, p.updated_at DESC`;
    return db
      .prepare(
        `SELECT p.*, u.full_name AS owner_name
         FROM projects p
         JOIN users u ON u.id = p.owner_id
         WHERE p.id IN (${ph}) ${archivedClause}
         ${orderClause}`
      )
      .all(...projectIds) as { id: number; status: string; [k: string]: unknown }[];
  },

  findByCode(code: string) {
    return db.prepare(`SELECT id FROM projects WHERE code = ?`).get(code);
  },

  createProjectWithOwner(params: {
    code: string;
    name: string;
    description: string;
    status: string;
    startDate: string;
    endDate: string;
    ownerId: number;
  }): number {
    const res = db
      .prepare(
        `INSERT INTO projects (code, name, description, status, start_date, end_date, owner_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.code,
        params.name,
        params.description,
        params.status,
        params.startDate,
        params.endDate,
        params.ownerId
      );
    const projectId = Number(res.lastInsertRowid);
    db.prepare(
      `INSERT OR IGNORE INTO project_members (project_id, user_id, project_role, allocation_pct)
       VALUES (?, ?, 'manager', 50)`
    ).run(projectId, params.ownerId);
    return projectId;
  },

  updateProject(
    projectId: number,
    params: { name: string; description: string; status: string; startDate: string; endDate: string }
  ): void {
    db.prepare(
      `UPDATE projects
       SET name = ?, description = ?, status = ?, start_date = ?, end_date = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(params.name, params.description, params.status, params.startDate, params.endDate, projectId);
  },

  listProjectMembers(projectId: number) {
    return db
      .prepare(
        `SELECT pm.user_id, pm.project_role, pm.allocation_pct, u.full_name, u.email, u.job_title
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.project_id = ?
         ORDER BY u.full_name ASC`
      )
      .all(projectId);
  },

  upsertProjectMember(
    projectId: number,
    userId: number,
    projectRole: ProjectRole | string,
    allocationPct: number
  ): void {
    db.prepare(
      `INSERT INTO project_members (project_id, user_id, project_role, allocation_pct)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(project_id, user_id) DO UPDATE SET project_role = excluded.project_role, allocation_pct = excluded.allocation_pct`
    ).run(projectId, userId, projectRole, allocationPct);
  },

  removeProjectMember(projectId: number, userId: number): void {
    db.prepare(`DELETE FROM project_members WHERE project_id = ? AND user_id = ?`).run(projectId, userId);
  },

  getMemberProjectRole(projectId: number, userId: number): string | null {
    const row = db
      .prepare(`SELECT project_role FROM project_members WHERE project_id = ? AND user_id = ?`)
      .get(projectId, userId) as { project_role: string } | undefined;
    return row?.project_role ?? null;
  },
};

export const MilestoneSprintModel = {
  listMilestones(projectId: number) {
    return db
      .prepare(`SELECT * FROM milestones WHERE project_id = ? ORDER BY due_date ASC`)
      .all(projectId) as { id: number; [k: string]: unknown }[];
  },

  listUpcomingMilestones(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT m.*, p.code AS project_code, p.name AS project_name
         FROM milestones m
         JOIN projects p ON p.id = m.project_id
         WHERE m.project_id IN (${ph}) AND m.status != 'completed'
         ORDER BY m.due_date ASC
         LIMIT 6`
      )
      .all(...projectIds) as { id: number; [k: string]: unknown }[];
  },

  findMilestoneProject(id: number) {
    return db.prepare(`SELECT project_id FROM milestones WHERE id = ?`).get(id) as
      | { project_id: number }
      | undefined;
  },

  createMilestone(projectId: number, title: string, description: string, dueDate: string, status: string): number {
    const r = db
      .prepare(`INSERT INTO milestones (project_id, title, description, due_date, status) VALUES (?, ?, ?, ?, ?)`)
      .run(projectId, title, description, dueDate, status);
    return Number(r.lastInsertRowid);
  },

  updateMilestone(id: number, title: string, description: string, dueDate: string | null, status: string): void {
    db.prepare(`UPDATE milestones SET title = ?, description = ?, due_date = ?, status = ? WHERE id = ?`).run(
      title,
      description,
      dueDate,
      status,
      id
    );
  },

  deleteMilestone(id: number): void {
    db.prepare(`DELETE FROM milestones WHERE id = ?`).run(id);
  },

  listSprints(projectId: number) {
    return db
      .prepare(`SELECT * FROM sprints WHERE project_id = ? ORDER BY start_date ASC`)
      .all(projectId) as { id: number; [k: string]: unknown }[];
  },

  findSprintProject(id: number) {
    return db.prepare(`SELECT project_id FROM sprints WHERE id = ?`).get(id) as
      | { project_id: number }
      | undefined;
  },

  createSprint(
    projectId: number,
    name: string,
    goal: string,
    startDate: string,
    endDate: string,
    status: string
  ): number {
    const r = db
      .prepare(`INSERT INTO sprints (project_id, name, goal, start_date, end_date, status) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(projectId, name, goal, startDate, endDate, status);
    return Number(r.lastInsertRowid);
  },

  updateSprint(
    id: number,
    name: string,
    goal: string,
    startDate: string | null,
    endDate: string | null,
    status: string
  ): void {
    db.prepare(`UPDATE sprints SET name = ?, goal = ?, start_date = ?, end_date = ?, status = ? WHERE id = ?`).run(
      name,
      goal,
      startDate,
      endDate,
      status,
      id
    );
  },

  deleteSprint(id: number): void {
    db.prepare(`DELETE FROM sprints WHERE id = ?`).run(id);
  },
};

export const TaskModel = {
  listProjectTasks(projectId: number) {
    return db
      .prepare(
        `SELECT t.*, u.full_name AS assignee_name, m.title AS milestone_title, s.name AS sprint_name
         FROM tasks t
         LEFT JOIN users u ON u.id = t.assignee_id
         LEFT JOIN milestones m ON m.id = t.milestone_id
         LEFT JOIN sprints s ON s.id = t.sprint_id
         WHERE t.is_personal = 0 AND t.project_id = ?
         ORDER BY t.parent_task_id IS NOT NULL ASC, t.due_date ASC, t.id DESC`
      )
      .all(projectId);
  },

  listAssignedOpenTasksForUser(userId: number, limit = 8) {
    return db
      .prepare(
        `SELECT t.*, p.code AS project_code, p.name AS project_name
         FROM tasks t
         JOIN projects p ON p.id = t.project_id
         WHERE t.is_personal = 0 AND t.assignee_id = ? AND t.status != 'done'
         ORDER BY CASE t.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, t.due_date ASC
         LIMIT ?`
      )
      .all(userId, limit);
  },

  listPersonalTasksForUser(userId: number, onlyOpen = false) {
    const openClause = onlyOpen ? `AND status != 'done'` : '';
    const orderClause = onlyOpen ? `ORDER BY due_date ASC LIMIT 6` : `ORDER BY status = 'done' ASC, due_date ASC, id DESC`;
    return db
      .prepare(
        `SELECT * FROM tasks
         WHERE is_personal = 1 AND created_by = ? ${openClause}
         ${orderClause}`
      )
      .all(userId);
  },

  findTaskById(taskId: number) {
    return db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId) as
      | {
          id: number;
          project_id: number | null;
          parent_task_id: number | null;
          title: string;
          status: string;
          is_personal: number;
          created_by: number;
          version: number;
        }
      | undefined;
  },

  createProjectTask(params: {
    projectId: number;
    milestoneId: number | null;
    sprintId: number | null;
    parentTaskId: number | null;
    title: string;
    description: string;
    status: string;
    priority: string;
    assigneeId: number | null;
    createdBy: number;
    estimatedHours: number;
    dueDate: string | null;
    isBlocked: number;
    blockerReason: string;
  }): number {
    const r = db
      .prepare(
        `INSERT INTO tasks (
          project_id, milestone_id, sprint_id, parent_task_id, title, description,
          status, priority, assignee_id, created_by, estimated_hours, due_date,
          is_personal, is_blocked, blocker_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .run(
        params.projectId,
        params.milestoneId,
        params.sprintId,
        params.parentTaskId,
        params.title,
        params.description,
        params.status,
        params.priority,
        params.assigneeId,
        params.createdBy,
        params.estimatedHours,
        params.dueDate,
        params.isBlocked,
        params.blockerReason
      );
    return Number(r.lastInsertRowid);
  },

  createPersonalTask(params: {
    userId: number;
    title: string;
    description: string;
    priority: string;
    estimatedHours: number;
    dueDate: string | null;
  }): number {
    const r = db
      .prepare(
        `INSERT INTO tasks (
          project_id, title, description, status, priority, assignee_id, created_by,
          estimated_hours, due_date, is_personal
        ) VALUES (NULL, ?, ?, 'todo', ?, ?, ?, ?, ?, 1)`
      )
      .run(
        params.title,
        params.description,
        params.priority,
        params.userId,
        params.userId,
        params.estimatedHours,
        params.dueDate
      );
    return Number(r.lastInsertRowid);
  },

  updateProjectTask(
    taskId: number,
    params: {
      title: string;
      description: string;
      status: string;
      priority: string;
      assigneeId: number | null;
      milestoneId: number | null;
      sprintId: number | null;
      estimatedHours: number;
      actualHours: number;
      dueDate: string | null;
      isBlocked: number;
      blockerReason: string;
    }
  ): void {
    db.prepare(
      `UPDATE tasks SET
         title = ?, description = ?, status = ?, priority = ?,
         assignee_id = ?, milestone_id = ?, sprint_id = ?,
         estimated_hours = ?, actual_hours = ?, due_date = ?,
         is_blocked = ?, blocker_reason = ?, version = version + 1, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      params.title,
      params.description,
      params.status,
      params.priority,
      params.assigneeId,
      params.milestoneId,
      params.sprintId,
      params.estimatedHours,
      params.actualHours,
      params.dueDate,
      params.isBlocked,
      params.blockerReason,
      taskId
    );
  },

  updateTaskStatus(taskId: number, status: string): void {
    db.prepare(`UPDATE tasks SET status = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?`).run(
      status,
      taskId
    );
  },

  deleteTask(taskId: number): void {
    db.prepare(`DELETE FROM tasks WHERE id = ?`).run(taskId);
  },

  listComments(taskId: number) {
    return db
      .prepare(
        `SELECT c.*, u.full_name AS author_name, u.job_title AS author_role
         FROM task_comments c
         JOIN users u ON u.id = c.user_id
         WHERE c.task_id = ?
         ORDER BY c.created_at ASC`
      )
      .all(taskId);
  },

  addComment(taskId: number, userId: number, body: string): number {
    const r = db
      .prepare(`INSERT INTO task_comments (task_id, user_id, body) VALUES (?, ?, ?)`)
      .run(taskId, userId, body);
    return Number(r.lastInsertRowid);
  },

  updateTaskAssignee(taskId: number, assigneeId: number | null): void {
    db.prepare(`UPDATE tasks SET assignee_id = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?`).run(
      assigneeId,
      taskId
    );
  },

  listProjectDependencies(projectId: number) {
    return db
      .prepare(
        `SELECT td.task_id, td.depends_on_task_id,
                dep.title AS dep_title, dep.status AS dep_status,
                tsk.title AS task_title, tsk.status AS task_status
         FROM task_dependencies td
         JOIN tasks tsk ON tsk.id = td.task_id
         JOIN tasks dep ON dep.id = td.depends_on_task_id
         WHERE tsk.project_id = ? AND dep.project_id = ?`
      )
      .all(projectId, projectId) as {
      task_id: number;
      depends_on_task_id: number;
      dep_title: string;
      dep_status: string;
      task_title: string;
      task_status: string;
    }[];
  },

  listDependenciesForTask(taskId: number) {
    const dependencies = db
      .prepare(
        `SELECT t.id, t.title, t.status, t.priority, t.due_date
         FROM task_dependencies td
         JOIN tasks t ON t.id = td.depends_on_task_id
         WHERE td.task_id = ?
         ORDER BY t.id ASC`
      )
      .all(taskId);
    const dependents = db
      .prepare(
        `SELECT t.id, t.title, t.status, t.priority, t.due_date
         FROM task_dependencies td
         JOIN tasks t ON t.id = td.task_id
         WHERE td.depends_on_task_id = ?
         ORDER BY t.id ASC`
      )
      .all(taskId);
    return { dependencies, dependents };
  },

  listIncompleteDependencies(taskId: number) {
    return db
      .prepare(
        `SELECT t.id, t.title, t.status
         FROM task_dependencies td
         JOIN tasks t ON t.id = td.depends_on_task_id
         WHERE td.task_id = ? AND t.status != 'done'
         ORDER BY t.id ASC`
      )
      .all(taskId) as { id: number; title: string; status: string }[];
  },

  wouldCreateDependencyCycle(taskId: number, dependsOnTaskId: number, projectId: number): boolean {
    if (taskId === dependsOnTaskId) return true;
    const rows = db
      .prepare(
        `SELECT td.task_id, td.depends_on_task_id
         FROM task_dependencies td
         JOIN tasks t ON t.id = td.task_id
         WHERE t.project_id = ?`
      )
      .all(projectId) as { task_id: number; depends_on_task_id: number }[];

    const adj = new Map<number, number[]>();
    for (const r of rows) {
      const list = adj.get(r.task_id) || [];
      list.push(r.depends_on_task_id);
      adj.set(r.task_id, list);
    }

    const visited = new Set<number>();
    const queue: number[] = [dependsOnTaskId];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr === taskId) return true;
      if (visited.has(curr)) continue;
      visited.add(curr);
      for (const next of adj.get(curr) || []) {
        if (!visited.has(next)) queue.push(next);
      }
    }
    return false;
  },

  addDependency(taskId: number, dependsOnTaskId: number, createdBy: number): void {
    db.prepare(
      `INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_task_id, created_by)
       VALUES (?, ?, ?)`
    ).run(taskId, dependsOnTaskId, createdBy);
  },

  removeDependency(taskId: number, dependsOnTaskId: number): number {
    const res = db
      .prepare(`DELETE FROM task_dependencies WHERE task_id = ? AND depends_on_task_id = ?`)
      .run(taskId, dependsOnTaskId);
    return Number(res.changes);
  },

  listTimeLogs(taskId: number) {
    return db
      .prepare(
        `SELECT tl.*, u.full_name AS author_name
         FROM task_time_logs tl
         JOIN users u ON u.id = tl.user_id
         WHERE tl.task_id = ?
         ORDER BY tl.logged_date DESC, tl.id DESC`
      )
      .all(taskId);
  },

  findTimeLog(logId: number, taskId: number) {
    return db
      .prepare(`SELECT id, task_id, user_id, hours FROM task_time_logs WHERE id = ? AND task_id = ?`)
      .get(logId, taskId) as { id: number; task_id: number; user_id: number; hours: number } | undefined;
  },

  addTimeLogTransactionally(params: {
    taskId: number;
    userId: number;
    hours: number;
    note: string;
    loggedDate: string;
  }): number {
    db.exec('BEGIN');
    try {
      const res = db
        .prepare(
          `INSERT INTO task_time_logs (task_id, user_id, hours, note, logged_date)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(params.taskId, params.userId, params.hours, params.note, params.loggedDate);
      db.prepare(
        `UPDATE tasks
         SET actual_hours = ROUND(actual_hours + ?, 2), version = version + 1, updated_at = datetime('now')
         WHERE id = ?`
      ).run(params.hours, params.taskId);
      db.exec('COMMIT');
      return Number(res.lastInsertRowid);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },

  deleteTimeLogTransactionally(logId: number, taskId: number, hours: number): void {
    db.exec('BEGIN');
    try {
      db.prepare(`DELETE FROM task_time_logs WHERE id = ? AND task_id = ?`).run(logId, taskId);
      db.prepare(
        `UPDATE tasks
         SET actual_hours = MAX(0, ROUND(actual_hours - ?, 2)), version = version + 1, updated_at = datetime('now')
         WHERE id = ?`
      ).run(hours, taskId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },
};

export const IssueModel = {
  countOpenIssues(projectIds: number[]): number {
    if (projectIds.length === 0) return 0;
    const ph = projectIds.map(() => '?').join(',');
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM issues
         WHERE project_id IN (${ph}) AND status NOT IN ('resolved', 'closed')`
      )
      .get(...projectIds) as { cnt: number };
    return row.cnt;
  },

  listIssues(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT i.*, p.code AS project_code, p.name AS project_name,
                rep.full_name AS reporter_name, asg.full_name AS assignee_name,
                ver.full_name AS verifier_name, t.title AS linked_task_title, t.status AS linked_task_status
         FROM issues i
         JOIN projects p ON p.id = i.project_id
         JOIN users rep ON rep.id = i.reported_by
         LEFT JOIN users asg ON asg.id = i.assigned_to
         LEFT JOIN users ver ON ver.id = i.verified_by
         LEFT JOIN tasks t ON t.id = i.linked_task_id
         WHERE i.project_id IN (${ph})
         ORDER BY CASE i.severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, i.created_at DESC`
      )
      .all(...projectIds);
  },

  findById(issueId: number) {
    return db.prepare(`SELECT * FROM issues WHERE id = ?`).get(issueId) as
      | {
          id: number;
          project_id: number;
          issue_type: string;
          title: string;
          description: string;
          severity: string;
          status: string;
          assigned_to: number | null;
          linked_task_id: number | null;
        }
      | undefined;
  },

  createIssue(params: {
    projectId: number;
    issueType: 'bug' | 'feature';
    title: string;
    description: string;
    severity: string;
    stepsToReproduce: string;
    environment: string;
    expectedBehavior: string;
    actualBehavior: string;
    reportedBy: number;
    assignedTo: number | null;
  }): number {
    const r = db
      .prepare(
        `INSERT INTO issues (
          project_id, issue_type, title, description, severity, status,
          steps_to_reproduce, environment, expected_behavior, actual_behavior,
          reported_by, assigned_to
        ) VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.projectId,
        params.issueType,
        params.title,
        params.description,
        params.severity,
        params.stepsToReproduce,
        params.environment,
        params.expectedBehavior,
        params.actualBehavior,
        params.reportedBy,
        params.assignedTo
      );
    return Number(r.lastInsertRowid);
  },

  updateIssue(
    issueId: number,
    params: {
      title: string | null;
      description: string | null;
      stepsToReproduce: string | null;
      expectedBehavior: string | null;
      actualBehavior: string | null;
      status: string | null;
      severity: string | null;
      assignedTo: number | null;
      verifiedBy: number | null;
      verifiedAt: string | null;
    }
  ): void {
    db.prepare(
      `UPDATE issues SET
         title = COALESCE(?, title),
         description = COALESCE(?, description),
         steps_to_reproduce = COALESCE(?, steps_to_reproduce),
         expected_behavior = COALESCE(?, expected_behavior),
         actual_behavior = COALESCE(?, actual_behavior),
         status = COALESCE(?, status),
         severity = COALESCE(?, severity),
         assigned_to = ?,
         verified_by = COALESCE(?, verified_by),
         verified_at = COALESCE(?, verified_at),
         updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      params.title,
      params.description,
      params.stepsToReproduce,
      params.expectedBehavior,
      params.actualBehavior,
      params.status,
      params.severity,
      params.assignedTo,
      params.verifiedBy,
      params.verifiedAt,
      issueId
    );
  },

  linkTaskTransactionally(params: {
    issueId: number;
    projectId: number;
    milestoneId: number | null;
    sprintId: number | null;
    title: string;
    description: string;
    priority: string;
    assigneeId: number | null;
    createdBy: number;
    estimatedHours: number;
    dueDate: string | null;
  }): number {
    db.exec('BEGIN');
    try {
      const tRes = db
        .prepare(
          `INSERT INTO tasks (
            project_id, milestone_id, sprint_id, title, description,
            status, priority, assignee_id, created_by, estimated_hours, due_date, is_personal
          ) VALUES (?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?, 0)`
        )
        .run(
          params.projectId,
          params.milestoneId,
          params.sprintId,
          params.title,
          params.description,
          params.priority,
          params.assigneeId,
          params.createdBy,
          params.estimatedHours,
          params.dueDate
        );
      const taskId = Number(tRes.lastInsertRowid);
      db.prepare(`UPDATE issues SET linked_task_id = ?, status = 'triaged', updated_at = datetime('now') WHERE id = ?`).run(
        taskId,
        params.issueId
      );
      db.exec('COMMIT');
      return taskId;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  },
};

export const NotificationAndAuditModel = {
  listNotifications(userId: number) {
    return db
      .prepare(
        `SELECT n.*, p.code AS project_code
         FROM notifications n
         LEFT JOIN projects p ON p.id = n.project_id
         WHERE n.user_id = ?
         ORDER BY n.is_read ASC, n.created_at DESC, n.id DESC
         LIMIT 30`
      )
      .all(userId);
  },

  listReminders(userId: number) {
    return db
      .prepare(
        `SELECT * FROM notifications
         WHERE user_id = ? AND category = 'reminder'
         ORDER BY is_read ASC, due_at ASC, id DESC`
      )
      .all(userId);
  },

  createReminder(userId: number, title: string, message: string, dueAt: string | null): number {
    const r = db
      .prepare(
        `INSERT INTO notifications (user_id, project_id, category, title, message, due_at)
         VALUES (?, NULL, 'reminder', ?, ?, ?)`
      )
      .run(userId, title, message, dueAt);
    return Number(r.lastInsertRowid);
  },

  markNotificationRead(id: number, userId: number): void {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(id, userId);
  },

  markAllNotificationsRead(userId: number): number {
    const res = db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0`).run(userId);
    return Number(res.changes);
  },

  listRecentActivity(userId: number, role: GlobalRole, projectIds: number[]) {
    if (role === 'admin') {
      return db
        .prepare(
          `SELECT a.*, u.full_name AS actor_name, p.code AS project_code
           FROM activity_logs a
           JOIN users u ON u.id = a.user_id
           LEFT JOIN projects p ON p.id = a.project_id
           ORDER BY a.created_at DESC, a.id DESC
           LIMIT 10`
        )
        .all();
    }
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT a.*, u.full_name AS actor_name, p.code AS project_code
         FROM activity_logs a
         JOIN users u ON u.id = a.user_id
         LEFT JOIN projects p ON p.id = a.project_id
         WHERE a.project_id IN (${ph}) OR a.user_id = ?
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT 10`
      )
      .all(...projectIds, userId);
  },

  listActivityExplorer(params: {
    userId: number;
    role: GlobalRole;
    accessibleProjectIds: number[];
    projectId?: number | null;
    entityType?: string | null;
    search?: string | null;
    limit?: number;
  }) {
    const conditions: string[] = [];
    const args: (string | number)[] = [];

    if (params.projectId) {
      conditions.push(`a.project_id = ?`);
      args.push(params.projectId);
    } else if (params.role !== 'admin') {
      if (params.accessibleProjectIds.length === 0) {
        conditions.push(`a.user_id = ?`);
        args.push(params.userId);
      } else {
        const ph = params.accessibleProjectIds.map(() => '?').join(',');
        conditions.push(`(a.project_id IN (${ph}) OR a.user_id = ?)`);
        args.push(...params.accessibleProjectIds, params.userId);
      }
    }

    if (params.entityType && params.entityType !== 'all') {
      conditions.push(`a.entity_type = ?`);
      args.push(params.entityType);
    }

    if (params.search && params.search.trim()) {
      const pattern = `%${params.search.trim()}%`;
      conditions.push(`(a.summary LIKE ? OR a.action LIKE ? OR u.full_name LIKE ?)`);
      args.push(pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const limit = Math.max(1, Math.min(200, params.limit ?? 80));

    return db
      .prepare(
        `SELECT a.*, u.full_name AS actor_name, p.code AS project_code, p.name AS project_name
         FROM activity_logs a
         JOIN users u ON u.id = a.user_id
         LEFT JOIN projects p ON p.id = a.project_id
         ${whereClause}
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT ?`
      )
      .all(...args, limit);
  },

  listAiPlans(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT ap.*, p.code AS project_code, p.name AS project_name, u.full_name AS author_name
         FROM ai_plans ap
         JOIN projects p ON p.id = ap.project_id
         JOIN users u ON u.id = ap.created_by
         WHERE ap.project_id IN (${ph})
         ORDER BY ap.created_at DESC, ap.id DESC
         LIMIT 20`
      )
      .all(...projectIds);
  },

  findAiPlanProject(planId: number) {
    return db.prepare(`SELECT project_id FROM ai_plans WHERE id = ?`).get(planId) as
      | { project_id: number }
      | undefined;
  },

  discardAiPlan(planId: number): void {
    db.prepare(`UPDATE ai_plans SET status = 'discarded' WHERE id = ? AND status = 'draft'`).run(planId);
  },
};

export const AnalyticsModel = {
  getTaskStatusCounts(projectIds: number[]) {
    const taskStatus = { todo: 0, in_progress: 0, in_review: 0, done: 0 };
    if (projectIds.length === 0) return taskStatus;
    const ph = projectIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT status, COUNT(*) AS cnt FROM tasks
         WHERE is_personal = 0 AND project_id IN (${ph}) GROUP BY status`
      )
      .all(...projectIds) as { status: string; cnt: number }[];
    for (const r of rows) {
      if (r.status in taskStatus) taskStatus[r.status as keyof typeof taskStatus] = r.cnt;
    }
    return taskStatus;
  },

  getTaskPriorityCounts(projectIds: number[]) {
    const taskPriority = { low: 0, medium: 0, high: 0, critical: 0 };
    if (projectIds.length === 0) return taskPriority;
    const ph = projectIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT priority, COUNT(*) AS cnt FROM tasks
         WHERE is_personal = 0 AND project_id IN (${ph}) GROUP BY priority`
      )
      .all(...projectIds) as { priority: string; cnt: number }[];
    for (const r of rows) {
      if (r.priority in taskPriority) taskPriority[r.priority as keyof typeof taskPriority] = r.cnt;
    }
    return taskPriority;
  },

  getIssueSeverityCounts(projectIds: number[]) {
    const issueSeverity = { low: 0, medium: 0, high: 0, critical: 0 };
    if (projectIds.length === 0) return issueSeverity;
    const ph = projectIds.map(() => '?').join(',');
    const rows = db
      .prepare(
        `SELECT severity, COUNT(*) AS cnt FROM issues
         WHERE project_id IN (${ph}) AND status NOT IN ('closed') GROUP BY severity`
      )
      .all(...projectIds) as { severity: string; cnt: number }[];
    for (const r of rows) {
      if (r.severity in issueSeverity) issueSeverity[r.severity as keyof typeof issueSeverity] = r.cnt;
    }
    return issueSeverity;
  },

  getMilestonesSummary(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT m.id, m.title, p.code AS project_code
         FROM milestones m JOIN projects p ON p.id = m.project_id
         WHERE m.project_id IN (${ph})
         ORDER BY m.due_date ASC LIMIT 10`
      )
      .all(...projectIds) as { id: number; title: string; project_code: string }[];
  },

  getSprintsSummary(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT s.id, s.name, s.status, s.start_date, s.end_date, p.code AS project_code
         FROM sprints s JOIN projects p ON p.id = s.project_id
         WHERE s.project_id IN (${ph})
         ORDER BY s.start_date ASC LIMIT 12`
      )
      .all(...projectIds) as {
      id: number;
      name: string;
      status: string;
      start_date: string;
      end_date: string;
      project_code: string;
    }[];
  },

  getTasksForExport(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT t.id, p.code AS project_code, t.title, t.status, t.priority,
                u.full_name AS assignee_name, s.name AS sprint_name, m.title AS milestone_title,
                t.estimated_hours, t.actual_hours, t.due_date, t.is_blocked, t.blocker_reason
         FROM tasks t
         JOIN projects p ON p.id = t.project_id
         LEFT JOIN users u ON u.id = t.assignee_id
         LEFT JOIN sprints s ON s.id = t.sprint_id
         LEFT JOIN milestones m ON m.id = t.milestone_id
         WHERE t.is_personal = 0 AND t.project_id IN (${ph})
         ORDER BY p.code ASC, t.id DESC`
      )
      .all(...projectIds) as Record<string, string | number | null>[];
  },

  getIssuesForExport(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT i.id, p.code AS project_code, i.issue_type, i.title, i.severity, i.status,
                rep.full_name AS reporter_name, asg.full_name AS assignee_name,
                i.linked_task_id, i.created_at
         FROM issues i
         JOIN projects p ON p.id = i.project_id
         JOIN users rep ON rep.id = i.reported_by
         LEFT JOIN users asg ON asg.id = i.assigned_to
         WHERE i.project_id IN (${ph})
         ORDER BY p.code ASC, i.id DESC`
      )
      .all(...projectIds) as Record<string, string | number | null>[];
  },

  getSprintsForExport(projectIds: number[]) {
    if (projectIds.length === 0) return [];
    const ph = projectIds.map(() => '?').join(',');
    return db
      .prepare(
        `SELECT s.id, p.id AS project_id, p.code AS project_code, s.name, s.goal, s.status, s.start_date, s.end_date
         FROM sprints s
         JOIN projects p ON p.id = s.project_id
         WHERE s.project_id IN (${ph})
         ORDER BY p.code ASC, s.start_date ASC`
      )
      .all(...projectIds) as {
      id: number;
      project_id: number;
      project_code: string;
      name: string;
      goal: string;
      status: string;
      start_date: string;
      end_date: string;
    }[];
  },
};

export const SearchModel = {
  globalSearch(params: { userId: number; accessibleProjectIds: number[]; query: string }) {
    const trimmed = params.query.trim();
    const like = `%${trimmed}%`;
    const numericId = /^#?\d+$/.test(trimmed) ? Number(trimmed.replace('#', '')) : null;

    const projects =
      params.accessibleProjectIds.length === 0
        ? []
        : db
            .prepare(
              `SELECT id, code, name, status
               FROM projects
               WHERE id IN (${params.accessibleProjectIds.map(() => '?').join(',')})
                 AND (code LIKE ? OR name LIKE ? OR description LIKE ?)
               ORDER BY updated_at DESC LIMIT 6`
            )
            .all(...params.accessibleProjectIds, like, like, like);

    const tasks =
      params.accessibleProjectIds.length === 0
        ? []
        : db
            .prepare(
              `SELECT t.id, t.project_id, p.code AS project_code, t.title, t.status, t.priority, t.due_date
               FROM tasks t
               JOIN projects p ON p.id = t.project_id
               WHERE t.is_personal = 0
                 AND t.project_id IN (${params.accessibleProjectIds.map(() => '?').join(',')})
                 AND (t.title LIKE ? OR t.description LIKE ? ${numericId !== null ? 'OR t.id = ?' : ''})
               ORDER BY t.updated_at DESC LIMIT 8`
            )
            .all(
              ...params.accessibleProjectIds,
              like,
              like,
              ...(numericId !== null ? [numericId] : [])
            );

    const milestones =
      params.accessibleProjectIds.length === 0
        ? []
        : db
            .prepare(
              `SELECT m.id, m.project_id, p.code AS project_code, m.title, m.due_date, m.status
               FROM milestones m
               JOIN projects p ON p.id = m.project_id
               WHERE m.project_id IN (${params.accessibleProjectIds.map(() => '?').join(',')})
                 AND (m.title LIKE ? OR m.description LIKE ?)
               ORDER BY m.due_date ASC LIMIT 6`
            )
            .all(...params.accessibleProjectIds, like, like);

    const issues =
      params.accessibleProjectIds.length === 0
        ? []
        : db
            .prepare(
              `SELECT i.id, i.project_id, p.code AS project_code, i.issue_type, i.title, i.severity, i.status
               FROM issues i
               JOIN projects p ON p.id = i.project_id
               WHERE i.project_id IN (${params.accessibleProjectIds.map(() => '?').join(',')})
                 AND (i.title LIKE ? OR i.description LIKE ? ${numericId !== null ? 'OR i.id = ?' : ''})
               ORDER BY i.created_at DESC LIMIT 6`
            )
            .all(
              ...params.accessibleProjectIds,
              like,
              like,
              ...(numericId !== null ? [numericId] : [])
            );

    const personalTasks = db
      .prepare(
        `SELECT id, title, status, priority, due_date
         FROM tasks
         WHERE is_personal = 1 AND created_by = ? AND (title LIKE ? OR description LIKE ?)
         ORDER BY id DESC LIMIT 5`
      )
      .all(params.userId, like, like);

    return { projects, tasks, milestones, issues, personalTasks };
  },
};
