import { Router } from 'express';
import type { Response } from 'express';
import {
  type AuthedRequest,
  type GlobalRole,
  canAccessProject,
  canEditProjectContent,
  canManageProject,
  checkLoginRateLimit,
  clearLoginFailures,
  clearSessionCookie,
  escapeCsvCell,
  getLoginRateLimitKeys,
  hashPassword,
  logActivity,
  parsePositiveInt,
  recordLoginFailure,
  requireAuth,
  requireRole,
  setSessionCookie,
  signAuthToken,
  verifyPassword,
} from '../security.ts';
import {
  AnalyticsModel,
  AuthModel,
  IssueModel,
  MilestoneSprintModel,
  NotificationAndAuditModel,
  ProjectModel,
  SearchModel,
  TaskModel,
  TeamModel,
} from '../models/workspaceModel.ts';
import {
  computeDeadlineIQForProject,
  computeMilestoneProgress,
  computeProjectProgress,
  computeRebalanceSuggestions,
  computeSprintCapacity,
  computeSprintProgress,
  computeTeamWorkload,
  syncDeadlineNotificationsForUser,
} from '../services/engines.ts';
import {
  applyAiPlanTransactionally,
  generateProjectPlanWithAI,
  type GeneratedAIPlan,
} from '../services/aiPlanner.ts';

export const apiRouter = Router();

/* ============================================================================
 * 0. AUTHENTICATION & FIRST-RUN BOOTSTRAP
 * ========================================================================== */

apiRouter.get('/auth/status', (_req, res) => {
  res.json({
    needsBootstrap: AuthModel.countAdmins(true) === 0,
    hasProjects: ProjectModel.countProjects() > 0,
  });
});

apiRouter.post('/auth/bootstrap-admin', (req, res) => {
  if (AuthModel.countAdmins(false) > 0) {
    res.status(409).json({ error: 'Workspace administrator has already been initialized.' });
    return;
  }

  const { fullName, email, password, jobTitle } = req.body as {
    fullName?: string;
    email?: string;
    password?: string;
    jobTitle?: string;
  };

  if (!fullName || !fullName.trim() || !email || !email.trim() || !password || password.length < 8) {
    res.status(400).json({ error: 'Full name, valid email, and password (min 8 chars) are required.' });
    return;
  }

  const userId = AuthModel.createUser({
    fullName: fullName.trim(),
    email: email.trim().toLowerCase(),
    passwordHash: hashPassword(password),
    role: 'admin',
    jobTitle: (jobTitle || 'System Administrator').trim(),
  });

  logActivity(userId, null, 'admin_bootstrapped', 'user', userId, 'Initialized ProjectFlow administrator account.');

  const user = AuthModel.findSafeUserById(userId);
  const token = signAuthToken(userId, 'admin');
  setSessionCookie(req, res, token);
  res.status(201).json({ token, user });
});

apiRouter.post('/auth/register', (req, res) => {
  if (AuthModel.countAdmins(false) === 0) {
    res.status(400).json({ error: 'Administrator setup must be completed first.' });
    return;
  }

  const { fullName, email, password, jobTitle } = req.body as {
    fullName?: string;
    email?: string;
    password?: string;
    jobTitle?: string;
  };

  if (!fullName || !fullName.trim() || !email || !email.trim() || !password || password.length < 8) {
    res.status(400).json({ error: 'Full name, valid email, and password (min 8 chars) are required.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (AuthModel.findUserByEmail(normalizedEmail)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = AuthModel.createUser({
    fullName: fullName.trim(),
    email: normalizedEmail,
    passwordHash: hashPassword(password),
    role: 'member',
    jobTitle: (jobTitle || 'Team Member').trim(),
  });

  logActivity(userId, null, 'user_registered', 'user', userId, `Registered team member account: ${fullName.trim()}.`);

  const user = AuthModel.findSafeUserById(userId);
  const token = signAuthToken(userId, 'member');
  setSessionCookie(req, res, token);
  res.status(201).json({ token, user });
});

apiRouter.post('/auth/login', (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const rateKeys = getLoginRateLimitKeys(req, email);
  const rateState = checkLoginRateLimit(rateKeys);
  if (!rateState.allowed) {
    res.setHeader('Retry-After', String(rateState.retryAfterSec));
    res.status(429).json({
      error: `Too many failed login attempts. Please wait ${rateState.retryAfterSec}s before trying again.`,
    });
    return;
  }

  const userRow = AuthModel.findUserByEmail(email.trim().toLowerCase());
  if (!userRow || userRow.is_active !== 1 || !verifyPassword(password, userRow.password_hash)) {
    recordLoginFailure(rateKeys);
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  clearLoginFailures(rateKeys);
  const token = signAuthToken(userRow.id, userRow.role);
  const { password_hash: _ignored, ...safeUser } = userRow;
  setSessionCookie(req, res, token);
  res.json({ token, user: safeUser });
});

apiRouter.post('/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({
    user: req.user,
    skills: AuthModel.getUserSkills(req.user!.id),
  });
});

apiRouter.put('/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  const { fullName, jobTitle, weeklyCapacityHours, newPassword } = req.body as {
    fullName?: string;
    jobTitle?: string;
    weeklyCapacityHours?: number;
    newPassword?: string;
  };

  if (!fullName || !fullName.trim()) {
    res.status(400).json({ error: 'Full name is required.' });
    return;
  }

  const capacity = Math.max(5, Math.min(80, Number(weeklyCapacityHours || req.user!.weekly_capacity_hours)));
  AuthModel.updateProfile(req.user!.id, fullName.trim(), (jobTitle || req.user!.job_title).trim(), capacity);

  if (newPassword && newPassword.trim().length > 0) {
    if (newPassword.trim().length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    AuthModel.updatePassword(req.user!.id, hashPassword(newPassword.trim()));
  }

  res.json({ user: AuthModel.findSafeUserById(req.user!.id) });
});

/* ============================================================================
 * 1. UNIFIED DASHBOARD & NOTIFICATIONS
 * ========================================================================== */

apiRouter.get('/dashboard', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const projectIds = ProjectModel.getAccessibleProjectIds(user.id, user.role);

  syncDeadlineNotificationsForUser(user.id, projectIds);

  const projectsRaw = ProjectModel.listProjectsByIds(projectIds, true);
  const projectHealth = projectsRaw.map((p) => {
    const pid = Number(p.id);
    const progress = computeProjectProgress(pid);
    const health = computeDeadlineIQForProject(pid);
    return {
      ...p,
      progressPct: progress.progressPct,
      totalTasks: progress.totalTasks,
      doneTasks: progress.doneTasks,
      healthScore: health?.healthScore ?? 100,
      healthBand: health?.healthBand ?? 'Healthy',
      overdueCount: health?.overdueTasks.length ?? 0,
    };
  });

  const openAssignedTasks = TaskModel.listAssignedOpenTasksForUser(user.id, 8);
  const personalTasks = TaskModel.listPersonalTasksForUser(user.id, true);
  const upcomingMilestones = MilestoneSprintModel.listUpcomingMilestones(projectIds).map((m) => ({
    ...m,
    progressPct: computeMilestoneProgress(m.id).progressPct,
  }));
  const recentActivity = NotificationAndAuditModel.listRecentActivity(user.id, user.role, projectIds);
  const openIssues = IssueModel.countOpenIssues(projectIds);

  const totalOpenTasks = projectHealth.reduce((acc, p) => acc + (p.totalTasks - p.doneTasks), 0);
  const totalOverdueTasks = projectHealth.reduce((acc, p) => acc + p.overdueCount, 0);

  res.json({
    kpis: {
      activeProjects: projectHealth.filter((p) => p.status === 'active').length,
      openTasks: totalOpenTasks,
      overdueTasks: totalOverdueTasks,
      openIssues,
    },
    projectHealth,
    openAssignedTasks,
    personalTasks,
    upcomingMilestones,
    recentActivity,
  });
});

apiRouter.get('/notifications', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ notifications: NotificationAndAuditModel.listNotifications(req.user!.id) });
});

apiRouter.patch('/notifications/read-all', requireAuth, (req: AuthedRequest, res: Response) => {
  const updated = NotificationAndAuditModel.markAllNotificationsRead(req.user!.id);
  res.json({ ok: true, updated });
});

apiRouter.patch('/notifications/:id/read', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  NotificationAndAuditModel.markNotificationRead(id, req.user!.id);
  res.json({ ok: true });
});

apiRouter.get('/search', requireAuth, (req: AuthedRequest, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    res.json({ projects: [], tasks: [], milestones: [], issues: [], personalTasks: [] });
    return;
  }
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const results = SearchModel.globalSearch({
    userId: req.user!.id,
    accessibleProjectIds: projectIds,
    query: q,
  });
  res.json(results);
});

apiRouter.get('/activity', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const rawProjectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const projectId = rawProjectId ? parsePositiveInt(rawProjectId) : null;
  if (rawProjectId && (!projectId || !canAccessProject(req.user!, projectId))) {
    res.status(403).json({ error: 'Access denied to this project activity log.' });
    return;
  }

  const entityType = typeof req.query.entityType === 'string' ? req.query.entityType.trim() : null;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : null;
  const limit = req.query.limit ? Math.max(1, Math.min(200, Number(req.query.limit) || 80)) : 80;

  const logs = NotificationAndAuditModel.listActivityExplorer({
    userId: req.user!.id,
    role: req.user!.role,
    accessibleProjectIds: projectIds,
    projectId,
    entityType,
    search,
    limit,
  });

  res.json({ logs });
});

/* ============================================================================
 * 2. TEAM MANAGEMENT & SKILLS
 * ========================================================================== */

apiRouter.get('/skills', requireAuth, (_req, res) => {
  res.json({ skills: TeamModel.listSkills() });
});

apiRouter.post('/skills', requireAuth, (req: AuthedRequest, res: Response) => {
  const { name, category } = req.body as { name?: string; category?: string };
  if (!name || !name.trim()) {
    res.status(400).json({ error: 'Skill name is required.' });
    return;
  }
  const cat = (category || 'Engineering').trim();
  const id = TeamModel.createSkill(name.trim(), cat);
  if (id === null) {
    res.status(409).json({ error: 'Skill already exists.' });
    return;
  }
  res.status(201).json({ id, name: name.trim(), category: cat });
});

apiRouter.get('/team', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = req.query.projectId ? Number(req.query.projectId) : undefined;
  if (projectId && !canAccessProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied to this project.' });
    return;
  }
  const workload = computeTeamWorkload(projectId);
  const allUsers = req.user!.role === 'admin' ? TeamModel.listAllUsers() : [];
  res.json({ workload, allUsers });
});

apiRouter.post('/team/members', requireAuth, requireRole('admin'), (req: AuthedRequest, res: Response) => {
  const { fullName, email, password, role, jobTitle, weeklyCapacityHours } = req.body as {
    fullName?: string;
    email?: string;
    password?: string;
    role?: GlobalRole;
    jobTitle?: string;
    weeklyCapacityHours?: number;
  };

  if (!fullName || !email || !password || password.length < 8) {
    res.status(400).json({ error: 'Full name, email, and initial password (min 8 chars) are required.' });
    return;
  }
  const validRole: GlobalRole = role === 'admin' || role === 'pm' || role === 'member' ? role : 'member';
  const normalizedEmail = email.trim().toLowerCase();
  if (AuthModel.findUserByEmail(normalizedEmail)) {
    res.status(409).json({ error: 'A user with this email already exists.' });
    return;
  }

  const cap = Math.max(5, Math.min(80, Number(weeklyCapacityHours || 40)));
  const newId = AuthModel.createUser({
    fullName: fullName.trim(),
    email: normalizedEmail,
    passwordHash: hashPassword(password),
    role: validRole,
    jobTitle: (jobTitle || 'Team Member').trim(),
    weeklyCapacityHours: cap,
  });

  logActivity(req.user!.id, null, 'user_created', 'user', newId, `Provisioned user ${fullName.trim()} (${validRole}).`);
  res.status(201).json({ id: newId });
});

apiRouter.put('/team/members/:id', requireAuth, requireRole('admin'), (req: AuthedRequest, res: Response) => {
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  const { role, jobTitle, weeklyCapacityHours, isActive, resetPassword } = req.body as {
    role?: GlobalRole;
    jobTitle?: string;
    weeklyCapacityHours?: number;
    isActive?: boolean;
    resetPassword?: string;
  };

  const target = AuthModel.findSafeUserById(targetId);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  if (targetId === req.user!.id && isActive === false) {
    res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
    return;
  }

  const validRole: GlobalRole = role === 'admin' || role === 'pm' || role === 'member' ? role : target.role;
  const cap = Math.max(5, Math.min(80, Number(weeklyCapacityHours || 40)));
  const activeFlag = isActive === undefined ? 1 : isActive ? 1 : 0;

  TeamModel.updateUserAdmin(targetId, validRole, jobTitle ? jobTitle.trim() : null, cap, activeFlag);

  if (resetPassword && resetPassword.trim().length > 0) {
    if (resetPassword.trim().length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters.' });
      return;
    }
    AuthModel.updatePassword(targetId, hashPassword(resetPassword.trim()));
  }

  logActivity(req.user!.id, null, 'user_updated', 'user', targetId, `Updated account settings for ${target.full_name}.`);
  res.json({ ok: true });
});

apiRouter.put('/team/members/:id/skills', requireAuth, (req: AuthedRequest, res: Response) => {
  const targetId = parsePositiveInt(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return;
  }
  if (req.user!.id !== targetId && req.user!.role !== 'admin' && req.user!.role !== 'pm') {
    res.status(403).json({ error: 'You can only update your own skills.' });
    return;
  }

  const { skills } = req.body as {
    skills?: { skillId: number; proficiency: 'beginner' | 'intermediate' | 'advanced' | 'expert' }[];
  };
  if (!Array.isArray(skills)) {
    res.status(400).json({ error: 'Skills array is required.' });
    return;
  }

  const validProficiencies = new Set(['beginner', 'intermediate', 'advanced', 'expert']);
  const sanitizedSkills: { skillId: number; proficiency: 'beginner' | 'intermediate' | 'advanced' | 'expert' }[] = [];
  for (const s of skills) {
    const sid = Number(s?.skillId);
    if (!Number.isSafeInteger(sid) || sid <= 0) {
      res.status(400).json({ error: 'Each skill item must have a valid positive skillId.' });
      return;
    }
    const prof = validProficiencies.has(String(s?.proficiency)) ? s.proficiency : 'intermediate';
    sanitizedSkills.push({ skillId: sid, proficiency: prof });
  }

  TeamModel.replaceUserSkills(targetId, sanitizedSkills);
  res.json({ ok: true });
});

/* ============================================================================
 * 3. PROJECT MANAGEMENT
 * ========================================================================== */

apiRouter.get('/projects', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const rows = ProjectModel.listProjectsByIds(projectIds, false);

  const projects = rows.map((p) => {
    const progress = computeProjectProgress(p.id);
    const health = computeDeadlineIQForProject(p.id);
    return {
      ...p,
      progress,
      healthScore: health?.healthScore ?? 100,
      healthBand: health?.healthBand ?? 'Healthy',
      members: ProjectModel.listProjectMembers(p.id),
      canManage: canManageProject(req.user!, p.id),
      canEdit: canEditProjectContent(req.user!, p.id),
    };
  });

  res.json({ projects });
});

apiRouter.post('/projects', requireAuth, requireRole('admin', 'pm'), (req: AuthedRequest, res: Response) => {
  const { code, name, description, status, startDate, endDate } = req.body as {
    code?: string;
    name?: string;
    description?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
  };

  if (!code || !code.trim() || !name || !name.trim() || !startDate || !endDate) {
    res.status(400).json({ error: 'Project code, name, start date, and end date are required.' });
    return;
  }
  if (endDate < startDate) {
    res.status(400).json({ error: 'End date must be on or after start date.' });
    return;
  }

  const normalizedCode = code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (ProjectModel.findByCode(normalizedCode)) {
    res.status(409).json({ error: 'Project code already exists.' });
    return;
  }

  const projectId = ProjectModel.createProjectWithOwner({
    code: normalizedCode,
    name: name.trim(),
    description: (description || '').trim(),
    status: status || 'planning',
    startDate,
    endDate,
    ownerId: req.user!.id,
  });

  logActivity(req.user!.id, projectId, 'project_created', 'project', projectId, `Created project ${normalizedCode}: ${name.trim()}`);
  res.status(201).json({ id: projectId });
});

apiRouter.put('/projects/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId || !canManageProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Manager permission required to update project.' });
    return;
  }

  const { name, description, status, startDate, endDate } = req.body as {
    name?: string;
    description?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
  };
  if (!name || !name.trim() || !startDate || !endDate) {
    res.status(400).json({ error: 'Name, start date, and end date are required.' });
    return;
  }
  if (endDate < startDate) {
    res.status(400).json({ error: 'End date must be on or after start date.' });
    return;
  }

  ProjectModel.updateProject(projectId, {
    name: name.trim(),
    description: (description || '').trim(),
    status: status || 'active',
    startDate,
    endDate,
  });

  logActivity(req.user!.id, projectId, 'project_updated', 'project', projectId, `Updated project ${name.trim()} (${status}).`);
  res.json({ ok: true });
});

apiRouter.post('/projects/:id/members', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId || !canManageProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Manager permission required to allocate members.' });
    return;
  }
  const { userId, projectRole, allocationPct } = req.body as {
    userId?: number;
    projectRole?: string;
    allocationPct?: number;
  };
  if (!userId) {
    res.status(400).json({ error: 'userId is required.' });
    return;
  }
  const alloc = Math.max(0, Math.min(100, Number(allocationPct ?? 100)));
  ProjectModel.upsertProjectMember(projectId, Number(userId), projectRole || 'developer', alloc);

  logActivity(req.user!.id, projectId, 'member_allocated', 'project', projectId, `Allocated user #${userId} as ${projectRole || 'developer'} (${alloc}%).`);
  res.json({ ok: true });
});

apiRouter.delete('/projects/:id/members/:userId', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(req.params.id);
  const targetUserId = parsePositiveInt(req.params.userId);
  if (!projectId || !targetUserId) {
    res.status(400).json({ error: 'Invalid project or user ID.' });
    return;
  }
  if (!canManageProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Manager permission required.' });
    return;
  }
  ProjectModel.removeProjectMember(projectId, targetUserId);
  res.json({ ok: true });
});

/* ============================================================================
 * 4. MILESTONES & SPRINTS
 * ========================================================================== */

apiRouter.get('/projects/:id/milestones', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId || !canAccessProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const milestones = MilestoneSprintModel.listMilestones(projectId).map((m) => ({
    ...m,
    progress: computeMilestoneProgress(m.id),
  }));
  res.json({ milestones });
});

apiRouter.post('/projects/:id/milestones', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId || !canManageProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Manager permission required to create milestones.' });
    return;
  }
  const { title, description, dueDate, status } = req.body as {
    title?: string;
    description?: string;
    dueDate?: string;
    status?: string;
  };
  if (!title || !dueDate) {
    res.status(400).json({ error: 'Title and due date are required.' });
    return;
  }
  const id = MilestoneSprintModel.createMilestone(
    projectId,
    title.trim(),
    (description || '').trim(),
    dueDate,
    status || 'planned'
  );
  logActivity(req.user!.id, projectId, 'milestone_created', 'milestone', id, `Created milestone "${title.trim()}" (due ${dueDate}).`);
  res.status(201).json({ id });
});

apiRouter.put('/milestones/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid milestone ID.' });
    return;
  }
  const existing = MilestoneSprintModel.findMilestoneProject(id);
  if (!existing) {
    res.status(404).json({ error: 'Milestone not found.' });
    return;
  }
  if (!canManageProject(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Manager permission required.' });
    return;
  }
  const { title, description, dueDate, status } = req.body as {
    title?: string;
    description?: string;
    dueDate?: string;
    status?: string;
  };
  if (!title || !title.trim()) {
    res.status(400).json({ error: 'Milestone title is required.' });
    return;
  }
  MilestoneSprintModel.updateMilestone(
    id,
    title.trim(),
    (description || '').trim(),
    dueDate ?? null,
    status || 'planned'
  );
  res.json({ ok: true });
});

apiRouter.delete('/milestones/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid milestone ID.' });
    return;
  }
  const existing = MilestoneSprintModel.findMilestoneProject(id);
  if (!existing) {
    res.status(404).json({ error: 'Milestone not found.' });
    return;
  }
  if (!canManageProject(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Manager permission required to delete milestones.' });
    return;
  }
  MilestoneSprintModel.deleteMilestone(id);
  logActivity(req.user!.id, existing.project_id, 'milestone_deleted', 'milestone', id, `Deleted milestone #${id}.`);
  res.json({ ok: true });
});

apiRouter.get('/projects/:id/sprints', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId || !canAccessProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const sprints = MilestoneSprintModel.listSprints(projectId).map((s) => ({
    ...s,
    progress: computeSprintProgress(s.id),
    capacity: computeSprintCapacity(projectId, s.id, String(s.start_date), String(s.end_date)),
  }));
  res.json({ sprints });
});

apiRouter.post('/projects/:id/sprints', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(req.params.id);
  if (!projectId || !canManageProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Manager permission required.' });
    return;
  }
  const { name, goal, startDate, endDate, status } = req.body as {
    name?: string;
    goal?: string;
    startDate?: string;
    endDate?: string;
    status?: string;
  };
  if (!name || !name.trim() || !startDate || !endDate) {
    res.status(400).json({ error: 'Sprint name, start date, and end date are required.' });
    return;
  }
  if (endDate < startDate) {
    res.status(400).json({ error: 'Sprint end date must be on or after start date.' });
    return;
  }
  const id = MilestoneSprintModel.createSprint(
    projectId,
    name.trim(),
    (goal || '').trim(),
    startDate,
    endDate,
    status || 'planned'
  );
  logActivity(req.user!.id, projectId, 'sprint_created', 'sprint', id, `Created sprint "${name.trim()}".`);
  res.status(201).json({ id });
});

apiRouter.put('/sprints/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid sprint ID.' });
    return;
  }
  const existing = MilestoneSprintModel.findSprintProject(id);
  if (!existing) {
    res.status(404).json({ error: 'Sprint not found.' });
    return;
  }
  if (!canManageProject(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Manager permission required.' });
    return;
  }
  const { name, goal, startDate, endDate, status } = req.body as {
    name?: string;
    goal?: string;
    startDate?: string;
    endDate?: string;
    status?: string;
  };
  if (!name || !name.trim()) {
    res.status(400).json({ error: 'Sprint name is required.' });
    return;
  }
  if (startDate && endDate && endDate < startDate) {
    res.status(400).json({ error: 'Sprint end date must be on or after start date.' });
    return;
  }
  MilestoneSprintModel.updateSprint(
    id,
    name.trim(),
    (goal || '').trim(),
    startDate ?? null,
    endDate ?? null,
    status || 'planned'
  );
  res.json({ ok: true });
});

apiRouter.delete('/sprints/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const id = parsePositiveInt(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid sprint ID.' });
    return;
  }
  const existing = MilestoneSprintModel.findSprintProject(id);
  if (!existing) {
    res.status(404).json({ error: 'Sprint not found.' });
    return;
  }
  if (!canManageProject(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Manager permission required to delete sprints.' });
    return;
  }
  MilestoneSprintModel.deleteSprint(id);
  logActivity(req.user!.id, existing.project_id, 'sprint_deleted', 'sprint', id, `Deleted sprint #${id}.`);
  res.json({ ok: true });
});

/* ============================================================================
 * 5. TASKS, SUBTASKS, KANBAN & COMMENTS
 * ========================================================================== */

apiRouter.get('/tasks', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectId = parsePositiveInt(typeof req.query.projectId === 'string' ? req.query.projectId : undefined);
  if (!projectId || !canAccessProject(req.user!, projectId)) {
    res.status(403).json({ error: 'Access denied or missing projectId.' });
    return;
  }
  const rawTasks = TaskModel.listProjectTasks(projectId) as { id: number; [k: string]: unknown }[];
  const depEdges = TaskModel.listProjectDependencies(projectId);

  const depsByTask = new Map<number, { id: number; title: string; status: string }[]>();
  const dependentsByTask = new Map<number, { id: number; title: string; status: string }[]>();

  for (const edge of depEdges) {
    const depArr = depsByTask.get(edge.task_id) || [];
    depArr.push({ id: edge.depends_on_task_id, title: edge.dep_title, status: edge.dep_status });
    depsByTask.set(edge.task_id, depArr);

    const revArr = dependentsByTask.get(edge.depends_on_task_id) || [];
    revArr.push({ id: edge.task_id, title: edge.task_title, status: edge.task_status });
    dependentsByTask.set(edge.depends_on_task_id, revArr);
  }

  const tasks = rawTasks.map((t) => ({
    ...t,
    dependencies: depsByTask.get(t.id) || [],
    dependents: dependentsByTask.get(t.id) || [],
  }));

  res.json({ tasks });
});

apiRouter.post('/tasks', requireAuth, (req: AuthedRequest, res: Response) => {
  const {
    projectId,
    milestoneId,
    sprintId,
    parentTaskId,
    title,
    description,
    status,
    priority,
    assigneeId,
    estimatedHours,
    dueDate,
    isBlocked,
    blockerReason,
  } = req.body as {
    projectId?: number;
    milestoneId?: number | null;
    sprintId?: number | null;
    parentTaskId?: number | null;
    title?: string;
    description?: string;
    status?: string;
    priority?: string;
    assigneeId?: number | null;
    estimatedHours?: number;
    dueDate?: string | null;
    isBlocked?: boolean;
    blockerReason?: string;
  };

  if (!projectId || !canEditProjectContent(req.user!, Number(projectId))) {
    res.status(403).json({ error: 'Project edit access required.' });
    return;
  }
  if (!title || !title.trim()) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }

  if (parentTaskId) {
    const parent = TaskModel.findTaskById(Number(parentTaskId));
    if (!parent || parent.is_personal === 1 || parent.project_id !== Number(projectId)) {
      res.status(400).json({ error: 'Invalid parent task for this project.' });
      return;
    }
    if (parent.parent_task_id !== null) {
      res.status(400).json({ error: 'Subtasks can only be nested 1 level deep.' });
      return;
    }
  }

  const id = TaskModel.createProjectTask({
    projectId: Number(projectId),
    milestoneId: milestoneId ? Number(milestoneId) : null,
    sprintId: sprintId ? Number(sprintId) : null,
    parentTaskId: parentTaskId ? Number(parentTaskId) : null,
    title: title.trim(),
    description: (description || '').trim(),
    status: status || 'todo',
    priority: priority || 'medium',
    assigneeId: assigneeId ? Number(assigneeId) : null,
    createdBy: req.user!.id,
    estimatedHours: Math.max(0, Number(estimatedHours ?? 4)),
    dueDate: dueDate || null,
    isBlocked: isBlocked ? 1 : 0,
    blockerReason: (blockerReason || '').trim(),
  });

  logActivity(req.user!.id, Number(projectId), 'task_created', 'task', id, `Created task "${title.trim()}".`);
  res.status(201).json({ id });
});

apiRouter.put('/tasks/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const existing = TaskModel.findTaskById(taskId);
  if (!existing || existing.is_personal === 1 || !existing.project_id) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (!canEditProjectContent(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Edit permission required.' });
    return;
  }

  const {
    title,
    description,
    status,
    priority,
    assigneeId,
    milestoneId,
    sprintId,
    estimatedHours,
    actualHours,
    dueDate,
    isBlocked,
    blockerReason,
    version,
    force,
  } = req.body as {
    title?: string;
    description?: string;
    status?: string;
    priority?: string;
    assigneeId?: number | null;
    milestoneId?: number | null;
    sprintId?: number | null;
    estimatedHours?: number;
    actualHours?: number;
    dueDate?: string | null;
    isBlocked?: boolean;
    blockerReason?: string;
    version?: number;
    force?: boolean;
  };

  if (!title || !title.trim()) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }

  if (version !== undefined && Number(version) !== existing.version) {
    res.status(409).json({ error: 'Task was modified by another team member. Refresh and try again.' });
    return;
  }

  const nextStatus = status || 'todo';
  if (nextStatus === 'done' && existing.status !== 'done' && force !== true) {
    const incompleteDependencies = TaskModel.listIncompleteDependencies(taskId);
    if (incompleteDependencies.length > 0) {
      res.status(409).json({
        error: 'This task cannot be completed until its blocking dependencies are marked Done.',
        incompleteDependencies,
      });
      return;
    }
  }

  TaskModel.updateProjectTask(taskId, {
    title: title.trim(),
    description: (description || '').trim(),
    status: nextStatus,
    priority: priority || 'medium',
    assigneeId: assigneeId ? Number(assigneeId) : null,
    milestoneId: milestoneId ? Number(milestoneId) : null,
    sprintId: sprintId ? Number(sprintId) : null,
    estimatedHours: Math.max(0, Number(estimatedHours ?? 4)),
    actualHours: Math.max(0, Number(actualHours ?? 0)),
    dueDate: dueDate || null,
    isBlocked: isBlocked ? 1 : 0,
    blockerReason: (blockerReason || '').trim(),
  });

  logActivity(req.user!.id, existing.project_id, 'task_updated', 'task', taskId, `Updated task "${title.trim()}" (${nextStatus}).`);
  res.json({ ok: true });
});

apiRouter.patch('/tasks/:id/status', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const existing = TaskModel.findTaskById(taskId);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (existing.is_personal === 1) {
    if (existing.created_by !== req.user!.id) {
      res.status(403).json({ error: 'Access denied to private personal task.' });
      return;
    }
  } else if (!existing.project_id || !canEditProjectContent(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Edit permission required.' });
    return;
  }

  const { status, force } = req.body as { status?: string; force?: boolean };
  if (!status || !['todo', 'in_progress', 'in_review', 'done'].includes(status)) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }

  if (existing.is_personal === 0 && status === 'done' && existing.status !== 'done' && force !== true) {
    const incompleteDependencies = TaskModel.listIncompleteDependencies(taskId);
    if (incompleteDependencies.length > 0) {
      res.status(409).json({
        error: 'This task has incomplete blocking dependencies.',
        incompleteDependencies,
      });
      return;
    }
  }

  TaskModel.updateTaskStatus(taskId, status);

  if (existing.is_personal === 0 && existing.project_id) {
    logActivity(req.user!.id, existing.project_id, 'task_status_changed', 'task', taskId, `Moved "${existing.title}" to ${status}.`);
  }
  res.json({ ok: true });
});

apiRouter.delete('/tasks/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const existing = TaskModel.findTaskById(taskId);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (existing.is_personal === 1) {
    if (existing.created_by !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
  } else if (!existing.project_id || !canManageProject(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Manager permission required to delete project tasks.' });
    return;
  }

  TaskModel.deleteTask(taskId);
  if (existing.is_personal === 0 && existing.project_id) {
    logActivity(req.user!.id, existing.project_id, 'task_deleted', 'task', taskId, `Deleted task "${existing.title}".`);
  }
  res.json({ ok: true });
});

apiRouter.get('/tasks/:id/comments', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (task.is_personal === 1 || !task.project_id || !canAccessProject(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  res.json({ comments: TaskModel.listComments(taskId) });
});

apiRouter.post('/tasks/:id/comments', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task || task.is_personal === 1 || !task.project_id || !canEditProjectContent(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Cannot comment on this task.' });
    return;
  }
  const { body } = req.body as { body?: string };
  if (!body || !body.trim()) {
    res.status(400).json({ error: 'Comment text is required.' });
    return;
  }
  const id = TaskModel.addComment(taskId, req.user!.id, body.trim());
  res.status(201).json({ id });
});

apiRouter.get('/tasks/:id/dependencies', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task || task.is_personal === 1 || !task.project_id || !canAccessProject(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  res.json(TaskModel.listDependenciesForTask(taskId));
});

apiRouter.post('/tasks/:id/dependencies', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task || task.is_personal === 1 || !task.project_id || !canEditProjectContent(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Edit permission required.' });
    return;
  }

  const { dependsOnTaskId } = req.body as { dependsOnTaskId?: number };
  const depId = Number(dependsOnTaskId);
  if (!Number.isSafeInteger(depId) || depId <= 0) {
    res.status(400).json({ error: 'Valid dependsOnTaskId is required.' });
    return;
  }

  const depTask = TaskModel.findTaskById(depId);
  if (!depTask || depTask.is_personal === 1 || depTask.project_id !== task.project_id) {
    res.status(400).json({ error: 'Blocking task must belong to the same project.' });
    return;
  }

  if (TaskModel.wouldCreateDependencyCycle(taskId, depId, task.project_id)) {
    res.status(400).json({ error: 'Cannot add dependency: it would create a circular dependency chain.' });
    return;
  }

  TaskModel.addDependency(taskId, depId, req.user!.id);
  logActivity(
    req.user!.id,
    task.project_id,
    'task_dependency_added',
    'task',
    taskId,
    `Marked "${task.title}" as blocked by "${depTask.title}".`
  );
  res.status(201).json(TaskModel.listDependenciesForTask(taskId));
});

apiRouter.delete('/tasks/:id/dependencies/:depId', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  const depId = parsePositiveInt(req.params.depId);
  if (!taskId || !depId) {
    res.status(400).json({ error: 'Invalid task or dependency ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task || task.is_personal === 1 || !task.project_id || !canEditProjectContent(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Edit permission required.' });
    return;
  }
  TaskModel.removeDependency(taskId, depId);
  logActivity(
    req.user!.id,
    task.project_id,
    'task_dependency_removed',
    'task',
    taskId,
    `Removed blocking dependency #${depId} from "${task.title}".`
  );
  res.json(TaskModel.listDependenciesForTask(taskId));
});

apiRouter.get('/tasks/:id/time-logs', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task || task.is_personal === 1 || !task.project_id || !canAccessProject(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  res.json({ logs: TaskModel.listTimeLogs(taskId) });
});

apiRouter.post('/tasks/:id/time-logs', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  if (!taskId) {
    res.status(400).json({ error: 'Invalid task ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task || task.is_personal === 1 || !task.project_id || !canEditProjectContent(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Edit permission required to log work.' });
    return;
  }

  const { hours, note, loggedDate } = req.body as {
    hours?: number;
    note?: string;
    loggedDate?: string;
  };
  const numericHours = Number(hours);
  if (!Number.isFinite(numericHours) || numericHours <= 0 || numericHours > 24) {
    res.status(400).json({ error: 'Logged hours must be greater than 0 and at most 24.' });
    return;
  }
  const roundedHours = Number(numericHours.toFixed(2));
  const cleanDate =
    loggedDate && /^\d{4}-\d{2}-\d{2}$/.test(loggedDate)
      ? loggedDate
      : new Date().toISOString().slice(0, 10);

  const id = TaskModel.addTimeLogTransactionally({
    taskId,
    userId: req.user!.id,
    hours: roundedHours,
    note: (note || '').trim().slice(0, 300),
    loggedDate: cleanDate,
  });

  logActivity(
    req.user!.id,
    task.project_id,
    'time_logged',
    'task',
    taskId,
    `Logged ${roundedHours}h on "${task.title}"${note ? `: ${note.trim().slice(0, 80)}` : '.'}`
  );
  res.status(201).json({ id });
});

apiRouter.delete('/tasks/:id/time-logs/:logId', requireAuth, (req: AuthedRequest, res: Response) => {
  const taskId = parsePositiveInt(req.params.id);
  const logId = parsePositiveInt(req.params.logId);
  if (!taskId || !logId) {
    res.status(400).json({ error: 'Invalid task or time log ID.' });
    return;
  }
  const task = TaskModel.findTaskById(taskId);
  if (!task || task.is_personal === 1 || !task.project_id) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const logEntry = TaskModel.findTimeLog(logId, taskId);
  if (!logEntry) {
    res.status(404).json({ error: 'Time log entry not found.' });
    return;
  }
  if (logEntry.user_id !== req.user!.id && !canManageProject(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Only the author or project manager can delete this time log.' });
    return;
  }

  TaskModel.deleteTimeLogTransactionally(logId, taskId, logEntry.hours);
  logActivity(
    req.user!.id,
    task.project_id,
    'time_log_deleted',
    'task',
    taskId,
    `Removed ${logEntry.hours}h time log from "${task.title}".`
  );
  res.json({ ok: true });
});

/* ============================================================================
 * 6. PERSONAL PRODUCTIVITY ("MY DAY" - STRICTLY PRIVATE)
 * ========================================================================== */

apiRouter.get('/my-day', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.user!.id;
  res.json({
    assignedProjectTasks: TaskModel.listAssignedOpenTasksForUser(userId, 50),
    personalTasks: TaskModel.listPersonalTasksForUser(userId, false),
    reminders: NotificationAndAuditModel.listReminders(userId),
  });
});

apiRouter.post('/personal-tasks', requireAuth, (req: AuthedRequest, res: Response) => {
  const { title, description, priority, dueDate, estimatedHours } = req.body as {
    title?: string;
    description?: string;
    priority?: string;
    dueDate?: string | null;
    estimatedHours?: number;
  };
  if (!title || !title.trim()) {
    res.status(400).json({ error: 'Personal task title is required.' });
    return;
  }
  const id = TaskModel.createPersonalTask({
    userId: req.user!.id,
    title: title.trim(),
    description: (description || '').trim(),
    priority: priority || 'medium',
    estimatedHours: Math.max(0.5, Number(estimatedHours ?? 1)),
    dueDate: dueDate || null,
  });
  res.status(201).json({ id });
});

apiRouter.post('/reminders', requireAuth, (req: AuthedRequest, res: Response) => {
  const { title, message, dueAt } = req.body as { title?: string; message?: string; dueAt?: string };
  if (!title || !title.trim()) {
    res.status(400).json({ error: 'Reminder title is required.' });
    return;
  }
  const id = NotificationAndAuditModel.createReminder(
    req.user!.id,
    title.trim(),
    (message || title).trim(),
    dueAt || null
  );
  res.status(201).json({ id });
});

/* ============================================================================
 * 7. DEVTRACK (BUG & FEATURE ISSUE TRACKER)
 * ========================================================================== */

apiRouter.get('/issues', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const rawFilterPid = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const filterPid = rawFilterPid ? parsePositiveInt(rawFilterPid) : null;
  if (rawFilterPid && (!filterPid || !projectIds.includes(filterPid))) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const targetIds = filterPid ? [filterPid] : projectIds;
  res.json({ issues: IssueModel.listIssues(targetIds) });
});

apiRouter.post('/issues', requireAuth, (req: AuthedRequest, res: Response) => {
  const {
    projectId,
    issueType,
    title,
    description,
    severity,
    stepsToReproduce,
    environment,
    expectedBehavior,
    actualBehavior,
    assignedTo,
  } = req.body as {
    projectId?: number;
    issueType?: 'bug' | 'feature';
    title?: string;
    description?: string;
    severity?: 'low' | 'medium' | 'high' | 'critical';
    stepsToReproduce?: string;
    environment?: string;
    expectedBehavior?: string;
    actualBehavior?: string;
    assignedTo?: number | null;
  };

  if (!projectId || !canEditProjectContent(req.user!, Number(projectId))) {
    res.status(403).json({ error: 'Project access required to report an issue.' });
    return;
  }
  if (!title || !title.trim()) {
    res.status(400).json({ error: 'Issue title is required.' });
    return;
  }

  const id = IssueModel.createIssue({
    projectId: Number(projectId),
    issueType: issueType === 'feature' ? 'feature' : 'bug',
    title: title.trim(),
    description: (description || '').trim(),
    severity: severity || 'medium',
    stepsToReproduce: (stepsToReproduce || '').trim(),
    environment: (environment || '').trim(),
    expectedBehavior: (expectedBehavior || '').trim(),
    actualBehavior: (actualBehavior || '').trim(),
    reportedBy: req.user!.id,
    assignedTo: assignedTo ? Number(assignedTo) : null,
  });

  logActivity(req.user!.id, Number(projectId), 'issue_reported', 'issue', id, `Logged ${issueType || 'bug'}: "${title.trim()}".`);
  res.status(201).json({ id });
});

apiRouter.put('/issues/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const issueId = parsePositiveInt(req.params.id);
  if (!issueId) {
    res.status(400).json({ error: 'Invalid issue ID.' });
    return;
  }
  const existing = IssueModel.findById(issueId);
  if (!existing) {
    res.status(404).json({ error: 'Issue not found.' });
    return;
  }
  if (!canEditProjectContent(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Edit permission required.' });
    return;
  }

  const { status, severity, assignedTo, title, description, stepsToReproduce, expectedBehavior, actualBehavior } = req.body as {
    status?: string;
    severity?: string;
    assignedTo?: number | null;
    title?: string;
    description?: string;
    stepsToReproduce?: string;
    expectedBehavior?: string;
    actualBehavior?: string;
  };

  let verifiedBy: number | null = null;
  let verifiedAt: string | null = null;
  if (status === 'closed') {
    const canVerify =
      canManageProject(req.user!, existing.project_id) ||
      ProjectModel.getMemberProjectRole(existing.project_id, req.user!.id) === 'qa';
    if (!canVerify) {
      res.status(403).json({ error: 'Only QA, Project Manager, or Admin can verify and close an issue.' });
      return;
    }
    verifiedBy = req.user!.id;
    verifiedAt = new Date().toISOString();
  }

  IssueModel.updateIssue(issueId, {
    title: title ? title.trim() : null,
    description: description !== undefined ? description.trim() : null,
    stepsToReproduce: stepsToReproduce !== undefined ? stepsToReproduce.trim() : null,
    expectedBehavior: expectedBehavior !== undefined ? expectedBehavior.trim() : null,
    actualBehavior: actualBehavior !== undefined ? actualBehavior.trim() : null,
    status: status || null,
    severity: severity || null,
    assignedTo: assignedTo !== undefined ? (assignedTo ? Number(assignedTo) : null) : null,
    verifiedBy,
    verifiedAt,
  });

  logActivity(req.user!.id, existing.project_id, 'issue_updated', 'issue', issueId, `Updated issue "${existing.title}" (${status || existing.status}).`);
  res.json({ ok: true });
});

apiRouter.post('/issues/:id/convert-to-task', requireAuth, (req: AuthedRequest, res: Response) => {
  const issueId = parsePositiveInt(req.params.id);
  if (!issueId) {
    res.status(400).json({ error: 'Invalid issue ID.' });
    return;
  }
  const issue = IssueModel.findById(issueId);
  if (!issue) {
    res.status(404).json({ error: 'Issue not found.' });
    return;
  }
  if (!canManageProject(req.user!, issue.project_id)) {
    res.status(403).json({ error: 'Manager permission required to convert issues to sprint tasks.' });
    return;
  }
  if (issue.linked_task_id) {
    res.status(409).json({ error: 'Issue is already linked to a task.', taskId: issue.linked_task_id });
    return;
  }

  const { sprintId, milestoneId, assigneeId, dueDate, estimatedHours } = req.body as {
    sprintId?: number | null;
    milestoneId?: number | null;
    assigneeId?: number | null;
    dueDate?: string | null;
    estimatedHours?: number;
  };

  const taskId = IssueModel.linkTaskTransactionally({
    issueId,
    projectId: issue.project_id,
    milestoneId: milestoneId ? Number(milestoneId) : null,
    sprintId: sprintId ? Number(sprintId) : null,
    title: `[${issue.issue_type.toUpperCase()}] ${issue.title}`,
    description: issue.description,
    priority: issue.severity,
    assigneeId: assigneeId ? Number(assigneeId) : issue.assigned_to,
    createdBy: req.user!.id,
    estimatedHours: Math.max(1, Number(estimatedHours ?? 6)),
    dueDate: dueDate || null,
  });

  logActivity(req.user!.id, issue.project_id, 'issue_converted', 'issue', issueId, `Converted DevTrack issue #${issueId} into Task #${taskId}.`);
  res.status(201).json({ taskId });
});

/* ============================================================================
 * 8. DEADLINE IQ RISK ENGINE
 * ========================================================================== */

apiRouter.get('/deadline-iq', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const reports = projectIds
    .map((pid) => computeDeadlineIQForProject(pid))
    .filter((r): r is NonNullable<typeof r> => r !== null);
  const rebalanceSuggestions = computeRebalanceSuggestions(projectIds);
  res.json({ reports, rebalanceSuggestions });
});

apiRouter.post('/deadline-iq/sync-alerts', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const created = syncDeadlineNotificationsForUser(req.user!.id, projectIds);
  res.json({ created });
});

apiRouter.post('/deadline-iq/apply-rebalance', requireAuth, (req: AuthedRequest, res: Response) => {
  const { taskId, assigneeId } = req.body as { taskId?: number; assigneeId?: number };
  const tid = Number(taskId);
  const uid = Number(assigneeId);
  if (!Number.isSafeInteger(tid) || tid <= 0 || !Number.isSafeInteger(uid) || uid <= 0) {
    res.status(400).json({ error: 'Valid taskId and assigneeId are required.' });
    return;
  }

  const task = TaskModel.findTaskById(tid);
  if (!task || task.is_personal === 1 || !task.project_id) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  if (!canManageProject(req.user!, task.project_id)) {
    res.status(403).json({ error: 'Project Manager or Admin permission required to rebalance assignments.' });
    return;
  }

  const projectRole = ProjectModel.getMemberProjectRole(task.project_id, uid);
  if (!projectRole || projectRole === 'viewer') {
    res.status(400).json({ error: 'Target assignee must be an active contributor on this project.' });
    return;
  }

  const targetUser = AuthModel.findSafeUserById(uid);
  if (!targetUser || targetUser.is_active !== 1) {
    res.status(400).json({ error: 'Target assignee account is inactive.' });
    return;
  }

  TaskModel.updateTaskAssignee(tid, uid);
  logActivity(
    req.user!.id,
    task.project_id,
    'workload_rebalanced',
    'task',
    tid,
    `Rebalanced task "${task.title}" to ${targetUser.full_name} via DeadlineIQ.`
  );
  res.json({ ok: true });
});

/* ============================================================================
 * 9. AI TASK PLANNER (GEMINI + STAGING)
 * ========================================================================== */

apiRouter.get('/ai-planner/plans', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  res.json({ plans: NotificationAndAuditModel.listAiPlans(projectIds) });
});

apiRouter.post('/ai-planner/generate', requireAuth, async (req: AuthedRequest, res: Response) => {
  const { projectId, promptText } = req.body as { projectId?: number; promptText?: string };
  if (!projectId || !canManageProject(req.user!, Number(projectId))) {
    res.status(403).json({ error: 'Project Manager or Admin permission required to generate AI plans.' });
    return;
  }
  if (!promptText || promptText.trim().length < 12) {
    res.status(400).json({ error: 'Please provide a descriptive project brief (at least 12 characters).' });
    return;
  }

  try {
    const result = await generateProjectPlanWithAI({
      projectId: Number(projectId),
      userId: req.user!.id,
      promptText: promptText.trim(),
    });
    res.status(201).json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate AI plan.';
    res.status(502).json({ error: message });
  }
});

apiRouter.post('/ai-planner/plans/:id/apply', requireAuth, (req: AuthedRequest, res: Response) => {
  const planId = parsePositiveInt(req.params.id);
  if (!planId) {
    res.status(400).json({ error: 'Invalid AI plan ID.' });
    return;
  }
  const existing = NotificationAndAuditModel.findAiPlanProject(planId);
  if (!existing) {
    res.status(404).json({ error: 'AI plan not found.' });
    return;
  }
  if (!canManageProject(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Project Manager permission required to apply AI plan.' });
    return;
  }

  const { editedPlan, targetSprintId } = req.body as {
    editedPlan?: GeneratedAIPlan;
    targetSprintId?: number | null;
  };
  if (!editedPlan || !Array.isArray(editedPlan.tasks)) {
    res.status(400).json({ error: 'Valid editedPlan object is required.' });
    return;
  }

  try {
    const summary = applyAiPlanTransactionally({
      planId,
      userId: req.user!.id,
      editedPlan,
      targetSprintId: targetSprintId ? Number(targetSprintId) : null,
    });
    res.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to apply plan.';
    res.status(400).json({ error: message });
  }
});

apiRouter.delete('/ai-planner/plans/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const planId = parsePositiveInt(req.params.id);
  if (!planId) {
    res.status(400).json({ error: 'Invalid AI plan ID.' });
    return;
  }
  const existing = NotificationAndAuditModel.findAiPlanProject(planId);
  if (!existing || !canManageProject(req.user!, existing.project_id)) {
    res.status(403).json({ error: 'Permission denied.' });
    return;
  }
  NotificationAndAuditModel.discardAiPlan(planId);
  res.json({ ok: true });
});

/* ============================================================================
 * 10. REPORTS & ANALYTICS (READ-ONLY CHART.JS DATASETS & CSV EXPORTS)
 * ========================================================================== */

apiRouter.get('/analytics', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const rawFilterPid = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const filterPid = rawFilterPid ? parsePositiveInt(rawFilterPid) : null;
  if (rawFilterPid && (!filterPid || !projectIds.includes(filterPid))) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const targetIds = filterPid ? [filterPid] : projectIds;

  const milestones = AnalyticsModel.getMilestonesSummary(targetIds).map((m) => ({
    label: `${m.project_code}: ${m.title}`,
    progressPct: computeMilestoneProgress(m.id).progressPct,
  }));

  const sprints = AnalyticsModel.getSprintsSummary(targetIds).map((s) => {
    const prog = computeSprintProgress(s.id);
    return {
      label: `${s.project_code}: ${s.name}`,
      status: s.status,
      progressPct: prog.progressPct,
      doneTasks: prog.doneTasks,
      totalTasks: prog.totalTasks,
    };
  });

  const taskStatus = AnalyticsModel.getTaskStatusCounts(targetIds);
  const totalTasks = taskStatus.todo + taskStatus.in_progress + taskStatus.in_review + taskStatus.done;
  const openIssues = IssueModel.countOpenIssues(targetIds);
  const workload = computeTeamWorkload(filterPid || undefined);

  res.json({
    summary: {
      totalTasks,
      doneTasks: taskStatus.done,
      completionPct: totalTasks > 0 ? Math.round((taskStatus.done / totalTasks) * 100) : 0,
      openIssues,
      activeMembers: workload.length,
    },
    taskStatus,
    taskPriority: AnalyticsModel.getTaskPriorityCounts(targetIds),
    issueSeverity: AnalyticsModel.getIssueSeverityCounts(targetIds),
    milestones,
    sprints,
    workload: workload.map((w) => ({
      name: w.fullName,
      assignedHours: w.assignedOpenHours,
      capacityHours: w.weeklyCapacityHours,
      utilizationPct: w.utilizationPct,
    })),
  });
});

apiRouter.get('/analytics/export', requireAuth, (req: AuthedRequest, res: Response) => {
  const projectIds = ProjectModel.getAccessibleProjectIds(req.user!.id, req.user!.role);
  const rawFilterPid = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  const filterPid = rawFilterPid ? parsePositiveInt(rawFilterPid) : null;
  if (rawFilterPid && (!filterPid || !projectIds.includes(filterPid))) {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const targetIds = filterPid ? [filterPid] : projectIds;
  const exportType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : 'tasks';

  let headers: string[] = [];
  let rows: (string | number | null)[][] = [];

  if (exportType === 'tasks') {
    headers = [
      'Task ID',
      'Project',
      'Title',
      'Status',
      'Priority',
      'Assignee',
      'Sprint',
      'Milestone',
      'Estimated Hours',
      'Actual Hours',
      'Due Date',
      'Blocked',
      'Blocker Reason',
    ];
    rows = AnalyticsModel.getTasksForExport(targetIds).map((r) => [
      r.id,
      r.project_code,
      r.title,
      r.status,
      r.priority,
      r.assignee_name || 'Unassigned',
      r.sprint_name || 'Backlog',
      r.milestone_title || '',
      r.estimated_hours,
      r.actual_hours,
      r.due_date || '',
      Number(r.is_blocked) === 1 ? 'Yes' : 'No',
      r.blocker_reason || '',
    ]);
  } else if (exportType === 'issues') {
    headers = [
      'Issue ID',
      'Project',
      'Type',
      'Title',
      'Severity',
      'Status',
      'Reporter',
      'Assignee',
      'Linked Task ID',
      'Created At',
    ];
    rows = AnalyticsModel.getIssuesForExport(targetIds).map((r) => [
      r.id,
      r.project_code,
      r.issue_type,
      r.title,
      r.severity,
      r.status,
      r.reporter_name,
      r.assignee_name || 'Unassigned',
      r.linked_task_id || '',
      r.created_at,
    ]);
  } else if (exportType === 'sprints') {
    headers = [
      'Sprint ID',
      'Project',
      'Sprint Name',
      'Status',
      'Start Date',
      'End Date',
      'Total Tasks',
      'Done Tasks',
      'Progress %',
      'Planned Hours',
      'Team Capacity Hours',
      'Capacity %',
    ];
    rows = AnalyticsModel.getSprintsForExport(targetIds).map((s) => {
      const prog = computeSprintProgress(s.id);
      const cap = computeSprintCapacity(s.project_id, s.id, s.start_date, s.end_date);
      return [
        s.id,
        s.project_code,
        s.name,
        s.status,
        s.start_date,
        s.end_date,
        prog.totalTasks,
        prog.doneTasks,
        prog.progressPct,
        cap.plannedHours,
        cap.teamAvailableHours,
        cap.capacityUtilizationPct,
      ];
    });
  } else if (exportType === 'workload') {
    headers = [
      'User ID',
      'Full Name',
      'Email',
      'Role',
      'Job Title',
      'Weekly Capacity (h)',
      'Assigned Open Hours',
      'Open Tasks',
      'Utilization %',
      'Band',
    ];
    rows = computeTeamWorkload(filterPid || undefined).map((w) => [
      w.userId,
      w.fullName,
      w.email,
      w.role,
      w.jobTitle,
      w.weeklyCapacityHours,
      w.assignedOpenHours,
      w.openTaskCount,
      w.utilizationPct,
      w.band,
    ]);
  } else {
    res.status(400).json({ error: 'Invalid export type. Use tasks, issues, sprints, or workload.' });
    return;
  }

  const csvLines = [headers, ...rows].map((line) => line.map((cell) => escapeCsvCell(cell)).join(','));
  const csvBody = csvLines.join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="projectflow-${exportType}.csv"`);
  res.send(csvBody);
});
