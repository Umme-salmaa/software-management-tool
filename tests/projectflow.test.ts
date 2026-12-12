import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';

// Ensure tests NEVER touch workspace projectflow.db
process.env.PROJECTFLOW_DB_PATH = ':memory:';
process.env.SESSION_SECRET = 'test-secret-for-projectflow-verification';

let server: http.Server;
let baseUrl = '';

let computeProjectProgress: typeof import('../server/services/engines.ts').computeProjectProgress;
let computeMilestoneProgress: typeof import('../server/services/engines.ts').computeMilestoneProgress;
let computeTeamWorkload: typeof import('../server/services/engines.ts').computeTeamWorkload;
let computeDeadlineIQForProject: typeof import('../server/services/engines.ts').computeDeadlineIQForProject;

async function api<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; token?: string; cookie?: string; headers?: Record<string, string>; body?: unknown; rawBody?: string } = {}
): Promise<{ status: number; data: T; setCookie: string | null }> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.rawBody ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
  });
  const data = (await res.json()) as T;
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') };
}

before(async () => {
  const { createApp } = await import('../server.ts');
  const engines = await import('../server/services/engines.ts');
  computeProjectProgress = engines.computeProjectProgress;
  computeMilestoneProgress = engines.computeMilestoneProgress;
  computeTeamWorkload = engines.computeTeamWorkload;
  computeDeadlineIQForProject = engines.computeDeadlineIQForProject;

  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

describe('ProjectFlow Backend & Engine Verification', () => {
  let adminToken = '';
  let adminId = 0;
  let memberToken = '';
  let memberId = 0;
  let qaToken = '';
  let qaId = 0;
  let viewerToken = '';
  let viewerId = 0;

  let projectId = 0;
  let milestoneId = 0;
  let sprintId = 0;
  let parentTaskId = 0;
  let subtaskId = 0;
  let personalTaskId = 0;
  let bugId = 0;
  let convertBugId = 0;

  it('starts empty with needsBootstrap=true and rejects registration before admin setup', async () => {
    const statusRes = await api<{ needsBootstrap: boolean; hasProjects: boolean }>('/api/auth/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.needsBootstrap, true);
    assert.equal(statusRes.data.hasProjects, false);

    const earlyReg = await api<{ error: string }>('/api/auth/register', {
      method: 'POST',
      body: { fullName: 'Early User', email: 'early@test.local', password: 'password123' },
    });
    assert.equal(earlyReg.status, 400);

    const unauth = await api('/api/projects');
    assert.equal(unauth.status, 401);
  });

  it('bootstraps the first admin once, blocks second bootstrap, and handles login/register', async () => {
    const boot = await api<{ token: string; user: { id: number; role: string } }>('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: {
        fullName: 'Workspace Admin',
        email: 'admin@projectflow.test',
        password: 'AdminPassword123!',
        jobTitle: 'Engineering Lead',
      },
    });
    assert.equal(boot.status, 201);
    assert.equal(boot.data.user.role, 'admin');
    adminToken = boot.data.token;
    adminId = boot.data.user.id;

    const dupBoot = await api('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: { fullName: 'Second Admin', email: 'admin2@projectflow.test', password: 'AdminPassword123!' },
    });
    assert.equal(dupBoot.status, 409);

    const badLogin = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@projectflow.test', password: 'WrongPassword!' },
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@projectflow.test', password: 'AdminPassword123!' },
    });
    assert.equal(goodLogin.status, 200);
    assert.ok(goodLogin.data.token.length > 10);

    const reg = await api<{ token: string; user: { id: number; role: string } }>('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Dev Member',
        email: 'dev@projectflow.test',
        password: 'DevPassword123!',
        jobTitle: 'Backend Engineer',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.role, 'member');
    memberToken = reg.data.token;
    memberId = reg.data.user.id;
  });

  it('enforces project RBAC for creation, allocation, and viewer restrictions', async () => {
    const memberCreateProj = await api('/api/projects', {
      method: 'POST',
      token: memberToken,
      body: {
        code: 'NOP',
        name: 'Forbidden Project',
        startDate: '2026-01-01',
        endDate: '2026-06-01',
      },
    });
    assert.equal(memberCreateProj.status, 403);

    const createProj = await api<{ id: number }>('/api/projects', {
      method: 'POST',
      token: adminToken,
      body: {
        code: 'CORE',
        name: 'Core Platform',
        description: 'Main workspace platform',
        status: 'active',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
      },
    });
    assert.equal(createProj.status, 201);
    projectId = createProj.data.id;

    // Provision QA and Viewer users
    const qaCreate = await api<{ id: number }>('/api/team/members', {
      method: 'POST',
      token: adminToken,
      body: {
        fullName: 'QA Engineer',
        email: 'qa@projectflow.test',
        password: 'QaPassword123!',
        role: 'member',
        jobTitle: 'QA Lead',
        weeklyCapacityHours: 40,
      },
    });
    assert.equal(qaCreate.status, 201);
    qaId = qaCreate.data.id;

    const viewerCreate = await api<{ id: number }>('/api/team/members', {
      method: 'POST',
      token: adminToken,
      body: {
        fullName: 'Stakeholder Viewer',
        email: 'viewer@projectflow.test',
        password: 'ViewerPassword123!',
        role: 'member',
        jobTitle: 'Observer',
        weeklyCapacityHours: 40,
      },
    });
    assert.equal(viewerCreate.status, 201);
    viewerId = viewerCreate.data.id;

    qaToken = (
      await api<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: { email: 'qa@projectflow.test', password: 'QaPassword123!' },
      })
    ).data.token;

    viewerToken = (
      await api<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: { email: 'viewer@projectflow.test', password: 'ViewerPassword123!' },
      })
    ).data.token;

    // Allocate members
    for (const alloc of [
      { userId: memberId, projectRole: 'developer', allocationPct: 100 },
      { userId: qaId, projectRole: 'qa', allocationPct: 100 },
      { userId: viewerId, projectRole: 'viewer', allocationPct: 50 },
    ]) {
      const res = await api(`/api/projects/${projectId}/members`, {
        method: 'POST',
        token: adminToken,
        body: alloc,
      });
      assert.equal(res.status, 200);
    }

    // Viewer can read tasks, cannot create tasks or issues
    const viewerRead = await api(`/api/tasks?projectId=${projectId}`, { token: viewerToken });
    assert.equal(viewerRead.status, 200);

    const viewerWrite = await api('/api/tasks', {
      method: 'POST',
      token: viewerToken,
      body: { projectId, title: 'Blocked viewer task' },
    });
    assert.equal(viewerWrite.status, 403);

    const viewerIssue = await api('/api/issues', {
      method: 'POST',
      token: viewerToken,
      body: { projectId, title: 'Blocked viewer issue' },
    });
    assert.equal(viewerIssue.status, 403);
  });

  it('enforces 1-level subtask depth limit and optimistic concurrency on tasks', async () => {
    const msRes = await api<{ id: number }>(`/api/projects/${projectId}/milestones`, {
      method: 'POST',
      token: adminToken,
      body: { title: 'M1 Release', dueDate: '2026-01-01', status: 'in_progress' },
    });
    assert.equal(msRes.status, 201);
    milestoneId = msRes.data.id;

    const spRes = await api<{ id: number }>(`/api/projects/${projectId}/sprints`, {
      method: 'POST',
      token: adminToken,
      body: {
        name: 'Sprint 1',
        goal: 'Ship core auth & tasks',
        startDate: '2026-01-01',
        endDate: '2026-01-14',
        status: 'active',
      },
    });
    assert.equal(spRes.status, 201);
    sprintId = spRes.data.id;

    const parentRes = await api<{ id: number }>('/api/tasks', {
      method: 'POST',
      token: memberToken,
      body: {
        projectId,
        milestoneId,
        sprintId,
        title: 'Implement REST endpoints',
        priority: 'high',
        assigneeId: memberId,
        estimatedHours: 28,
        dueDate: '2026-01-10',
      },
    });
    assert.equal(parentRes.status, 201);
    parentTaskId = parentRes.data.id;

    const subRes = await api<{ id: number }>('/api/tasks', {
      method: 'POST',
      token: memberToken,
      body: {
        projectId,
        milestoneId,
        sprintId,
        parentTaskId,
        title: 'Write input validation',
        priority: 'medium',
        assigneeId: memberId,
        estimatedHours: 10,
        dueDate: '2026-01-11',
      },
    });
    assert.equal(subRes.status, 201);
    subtaskId = subRes.data.id;

    // 2nd-level subtask must be rejected with 400
    const deepSub = await api<{ error: string }>('/api/tasks', {
      method: 'POST',
      token: memberToken,
      body: {
        projectId,
        parentTaskId: subtaskId,
        title: 'Nested too deep',
      },
    });
    assert.equal(deepSub.status, 400);

    // Optimistic version check
    const staleUpdate = await api('/api/tasks/' + parentTaskId, {
      method: 'PUT',
      token: memberToken,
      body: {
        title: 'Implement REST endpoints',
        status: 'in_progress',
        priority: 'high',
        assigneeId: memberId,
        milestoneId,
        sprintId,
        estimatedHours: 28,
        actualHours: 4,
        version: 999,
      },
    });
    assert.equal(staleUpdate.status, 409);
  });

  it('isolates My Day personal tasks from other users and from project/workload metrics', async () => {
    const pTaskRes = await api<{ id: number }>('/api/personal-tasks', {
      method: 'POST',
      token: memberToken,
      body: {
        title: 'Private 1:1 prep notes',
        priority: 'high',
        estimatedHours: 25,
      },
    });
    assert.equal(pTaskRes.status, 201);
    personalTaskId = pTaskRes.data.id;

    // Admin must NOT see member's personal task or modify/delete it
    const adminMyDay = await api<{ personalTasks: { id: number }[] }>('/api/my-day', { token: adminToken });
    assert.equal(adminMyDay.status, 200);
    assert.equal(adminMyDay.data.personalTasks.some((t) => t.id === personalTaskId), false);

    const adminProjectTasks = await api<{ tasks: { id: number }[] }>(`/api/tasks?projectId=${projectId}`, {
      token: adminToken,
    });
    assert.equal(adminProjectTasks.data.tasks.some((t) => t.id === personalTaskId), false);

    const adminPatch = await api(`/api/tasks/${personalTaskId}/status`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'done' },
    });
    assert.equal(adminPatch.status, 403);

    const adminDelete = await api(`/api/tasks/${personalTaskId}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(adminDelete.status, 403);
  });

  it('computes progress, team workload bands, and Deadline IQ health deterministically', async () => {
    // Member currently has parentTask (28h, open) + subtask (10h, open) = 38h / 40h = 95% -> Overloaded
    // Personal task (25h) MUST be excluded from workload!
    let workload = computeTeamWorkload(projectId);
    const memberLoad1 = workload.find((w) => w.userId === memberId)!;
    assert.equal(memberLoad1.assignedOpenHours, 38);
    assert.equal(memberLoad1.utilizationPct, 95);
    assert.equal(memberLoad1.band, 'Overloaded');

    const qaLoad = workload.find((w) => w.userId === qaId)!;
    assert.equal(qaLoad.assignedOpenHours, 0);
    assert.equal(qaLoad.band, 'Underloaded');

    // Mark subtask (10h) done -> member has 28h / 40h = 70% -> Optimal
    const markDone = await api(`/api/tasks/${subtaskId}/status`, {
      method: 'PATCH',
      token: memberToken,
      body: { status: 'done' },
    });
    assert.equal(markDone.status, 200);

    workload = computeTeamWorkload(projectId);
    const memberLoad2 = workload.find((w) => w.userId === memberId)!;
    assert.equal(memberLoad2.assignedOpenHours, 28);
    assert.equal(memberLoad2.utilizationPct, 70);
    assert.equal(memberLoad2.band, 'Optimal');

    // Project & milestone progress: 1 of 2 tasks done -> 50%
    const projProg = computeProjectProgress(projectId);
    assert.equal(projProg.totalTasks, 2);
    assert.equal(projProg.doneTasks, 1);
    assert.equal(projProg.progressPct, 50);

    const msProg = computeMilestoneProgress(milestoneId);
    assert.equal(msProg.progressPct, 50);

    // Add blocked + unassigned critical task to verify Deadline IQ penalties
    await api('/api/tasks', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId,
        title: 'Critical unassigned blocker',
        priority: 'critical',
        isBlocked: true,
        blockerReason: 'Awaiting architecture sign-off',
        dueDate: '2026-01-05',
      },
    });

    const health = computeDeadlineIQForProject(projectId);
    assert.ok(health !== null);
    assert.ok(health.overdueTasks.length >= 2);
    assert.equal(health.blockedTasks.length, 1);
    assert.equal(health.unassignedUrgentTasks.length, 1);
    assert.equal(health.overdueMilestones.length, 1);
    // 100 - (2*14 overdue) - (1*10 blocked) - (1*8 unassigned) - (1*15 milestone) = 39 -> Critical
    assert.equal(health.healthScore, 39);
    assert.equal(health.healthBand, 'Critical');
  });

  it('enforces DevTrack QA closure gate and transactional issue-to-task conversion', async () => {
    const bug1 = await api<{ id: number }>('/api/issues', {
      method: 'POST',
      token: memberToken,
      body: {
        projectId,
        issueType: 'bug',
        title: 'Login redirect timeout on retry',
        severity: 'high',
        stepsToReproduce: '1. Submit login twice quickly',
      },
    });
    assert.equal(bug1.status, 201);
    bugId = bug1.data.id;

    // Developer cannot verify/close an issue
    const devClose = await api(`/api/issues/${bugId}`, {
      method: 'PUT',
      token: memberToken,
      body: { status: 'closed' },
    });
    assert.equal(devClose.status, 403);

    // QA can verify and close
    const qaClose = await api(`/api/issues/${bugId}`, {
      method: 'PUT',
      token: qaToken,
      body: { status: 'closed' },
    });
    assert.equal(qaClose.status, 200);

    // Feature/bug conversion to sprint task
    const bug2 = await api<{ id: number }>('/api/issues', {
      method: 'POST',
      token: memberToken,
      body: {
        projectId,
        issueType: 'feature',
        title: 'Export sprint metrics CSV',
        severity: 'medium',
      },
    });
    convertBugId = bug2.data.id;

    const convertRes = await api<{ taskId: number }>(`/api/issues/${convertBugId}/convert-to-task`, {
      method: 'POST',
      token: adminToken,
      body: { sprintId, milestoneId, assigneeId: memberId, estimatedHours: 6 },
    });
    assert.equal(convertRes.status, 201);
    assert.ok(convertRes.data.taskId > 0);

    const dupConvert = await api(`/api/issues/${convertBugId}/convert-to-task`, {
      method: 'POST',
      token: adminToken,
      body: {},
    });
    assert.equal(dupConvert.status, 409);

    // Ensure adminId used safely
    assert.ok(adminId > 0);
  });

  it('returns analytics summary, milestones, and sprint completion datasets', async () => {
    const res = await api<{
      summary: { totalTasks: number; doneTasks: number; openIssues: number; activeMembers: number };
      sprints: { label: string; progressPct: number; totalTasks: number }[];
      milestones: { label: string; progressPct: number }[];
    }>(`/api/analytics?projectId=${projectId}`, { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.data.summary.totalTasks, 4);
    assert.equal(res.data.summary.doneTasks, 1);
    assert.equal(res.data.sprints.length, 1);
    assert.equal(res.data.sprints[0].totalTasks, 3);
    assert.equal(res.data.milestones.length, 1);
  });

  it('returns clean JSON errors without stack traces on malformed payloads', async () => {
    const badJson = await api<{ error: string }>('/api/auth/login', {
      method: 'POST',
      rawBody: '{not-valid-json',
    });
    assert.equal(badJson.status, 400);
    assert.equal(typeof badJson.data.error, 'string');
    assert.equal(badJson.data.error.includes('at '), false);
  });

  it('persists session via HttpOnly cookie with CSRF verification, validates sprint dates, and supports bulk alert read + milestone/sprint delete', async () => {
    const loginRes = await api<{ user: { id: number } }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@projectflow.test', password: 'AdminPassword123!' },
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.setCookie && loginRes.setCookie.includes('pf_session='));
    assert.ok(loginRes.setCookie.includes('HttpOnly'));
    const cookiePair = loginRes.setCookie.split(';')[0];

    // Reload recovery via GET /api/auth/me using cookie only
    const meCookie = await api<{ user: { email: string } }>('/api/auth/me', { cookie: cookiePair });
    assert.equal(meCookie.status, 200);
    assert.equal(meCookie.data.user.email, 'admin@projectflow.test');

    // Cookie-authenticated mutation without CSRF header or Origin is rejected (403)
    const csrfBlocked = await api('/api/notifications/read-all', {
      method: 'PATCH',
      cookie: cookiePair,
    });
    assert.equal(csrfBlocked.status, 403);

    // Cookie-authenticated mutation with X-Requested-With: ProjectFlow succeeds
    await api('/api/deadline-iq/sync-alerts', {
      method: 'POST',
      cookie: cookiePair,
      headers: { 'X-Requested-With': 'ProjectFlow' },
    });
    const readAllRes = await api<{ ok: boolean }>('/api/notifications/read-all', {
      method: 'PATCH',
      cookie: cookiePair,
      headers: { 'X-Requested-With': 'ProjectFlow' },
    });
    assert.equal(readAllRes.status, 200);

    // Reversed sprint dates must be rejected with 400
    const badSprint = await api(`/api/projects/${projectId}/sprints`, {
      method: 'POST',
      token: adminToken,
      body: { name: 'Invalid Dates', startDate: '2026-05-10', endDate: '2026-05-01' },
    });
    assert.equal(badSprint.status, 400);

    // Create & delete temporary milestone and sprint (member denied, admin allowed)
    const tmpMs = await api<{ id: number }>(`/api/projects/${projectId}/milestones`, {
      method: 'POST',
      token: adminToken,
      body: { title: 'Temp Milestone', dueDate: '2026-06-01' },
    });
    assert.equal(tmpMs.status, 201);
    const devDelMs = await api(`/api/milestones/${tmpMs.data.id}`, { method: 'DELETE', token: memberToken });
    assert.equal(devDelMs.status, 403);
    const adminDelMs = await api(`/api/milestones/${tmpMs.data.id}`, { method: 'DELETE', token: adminToken });
    assert.equal(adminDelMs.status, 200);

    const tmpSp = await api<{ id: number }>(`/api/projects/${projectId}/sprints`, {
      method: 'POST',
      token: adminToken,
      body: { name: 'Temp Sprint', startDate: '2026-06-01', endDate: '2026-06-14' },
    });
    assert.equal(tmpSp.status, 201);
    const adminDelSp = await api(`/api/sprints/${tmpSp.data.id}`, { method: 'DELETE', token: adminToken });
    assert.equal(adminDelSp.status, 200);

    // Logout clears session cookie
    const logoutRes = await api('/api/auth/logout', { method: 'POST', cookie: cookiePair });
    assert.equal(logoutRes.status, 200);
    assert.ok(logoutRes.setCookie && logoutRes.setCookie.includes('Max-Age=0'));
  });

  it('enforces task dependency cycles, 409 completion guard with override, and DeadlineIQ cascade risks', async () => {
    const tARes = await api<{ id: number }>('/api/tasks', {
      method: 'POST',
      token: adminToken,
      body: { projectId, sprintId, title: 'Upstream Schema Migration', priority: 'high', estimatedHours: 4 },
    });
    assert.equal(tARes.status, 201);
    const taskA = tARes.data.id;

    const tBRes = await api<{ id: number }>('/api/tasks', {
      method: 'POST',
      token: adminToken,
      body: { projectId, sprintId, title: 'Downstream API Handler', priority: 'medium', estimatedHours: 6 },
    });
    assert.equal(tBRes.status, 201);
    const taskB = tBRes.data.id;

    // Task B depends on Task A
    const addDep = await api<{ dependencies: { id: number }[] }>(`/api/tasks/${taskB}/dependencies`, {
      method: 'POST',
      token: memberToken,
      body: { dependsOnTaskId: taskA },
    });
    assert.equal(addDep.status, 201);
    assert.equal(addDep.data.dependencies.some((d) => d.id === taskA), true);

    // Circular dependency (Task A depends on Task B) must be rejected with 400
    const cycleDep = await api<{ error: string }>(`/api/tasks/${taskA}/dependencies`, {
      method: 'POST',
      token: memberToken,
      body: { dependsOnTaskId: taskB },
    });
    assert.equal(cycleDep.status, 400);

    // Completing Task B while Task A is incomplete returns 409 with incompleteDependencies
    const blockedComplete = await api<{ incompleteDependencies: { id: number }[] }>(
      `/api/tasks/${taskB}/status`,
      {
        method: 'PATCH',
        token: memberToken,
        body: { status: 'done' },
      }
    );
    assert.equal(blockedComplete.status, 409);
    assert.equal(blockedComplete.data.incompleteDependencies.some((d) => d.id === taskA), true);

    // DeadlineIQ detects upstream dependency cascade risk while Task A is open
    const healthBefore = computeDeadlineIQForProject(projectId);
    assert.ok(healthBefore && (healthBefore.dependencyRisks?.length ?? 0) >= 1);
    assert.equal(
      healthBefore.dependencyRisks?.some((dr) => dr.upstreamTaskId === taskA && dr.downstreamCount >= 1),
      true
    );

    // Explicit force=true bypasses incomplete dependency block
    const forceComplete = await api(`/api/tasks/${taskB}/status`, {
      method: 'PATCH',
      token: memberToken,
      body: { status: 'done', force: true },
    });
    assert.equal(forceComplete.status, 200);

    // Remove dependency cleanup check
    const delDep = await api<{ dependencies: { id: number }[] }>(
      `/api/tasks/${taskB}/dependencies/${taskA}`,
      { method: 'DELETE', token: memberToken }
    );
    assert.equal(delDep.status, 200);
    assert.equal(delDep.data.dependencies.length, 0);
  });

  it('tracks atomic task time logs and sprint capacity telemetry', async () => {
    const log1 = await api<{ id: number }>(`/api/tasks/${parentTaskId}/time-logs`, {
      method: 'POST',
      token: memberToken,
      body: { hours: 2.5, note: 'Auth middleware work', loggedDate: '2026-01-08' },
    });
    assert.equal(log1.status, 201);

    const log2 = await api<{ id: number }>(`/api/tasks/${parentTaskId}/time-logs`, {
      method: 'POST',
      token: adminToken,
      body: { hours: 1.25, note: 'Code review', loggedDate: '2026-01-09' },
    });
    assert.equal(log2.status, 201);

    // Check task actual_hours == 3.75
    const tasksRes = await api<{ tasks: { id: number; actual_hours: number }[] }>(
      `/api/tasks?projectId=${projectId}`,
      { token: adminToken }
    );
    const parentTask = tasksRes.data.tasks.find((t) => t.id === parentTaskId)!;
    assert.equal(parentTask.actual_hours, 3.75);

    // Member cannot delete admin's time log (403)
    const forbiddenDel = await api(`/api/tasks/${parentTaskId}/time-logs/${log2.data.id}`, {
      method: 'DELETE',
      token: memberToken,
    });
    assert.equal(forbiddenDel.status, 403);

    // Admin deletes own 1.25h log -> actual_hours drops to 2.5
    const okDel = await api(`/api/tasks/${parentTaskId}/time-logs/${log2.data.id}`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(okDel.status, 200);

    const tasksAfterDel = await api<{ tasks: { id: number; actual_hours: number }[] }>(
      `/api/tasks?projectId=${projectId}`,
      { token: adminToken }
    );
    assert.equal(tasksAfterDel.data.tasks.find((t) => t.id === parentTaskId)!.actual_hours, 2.5);

    // Sprint endpoint includes capacity telemetry
    const sprintsRes = await api<{
      sprints: {
        id: number;
        capacity: { sprintWeeks: number; plannedHours: number; teamAvailableHours: number; capacityUtilizationPct: number };
      }[];
    }>(`/api/projects/${projectId}/sprints`, { token: adminToken });
    assert.equal(sprintsRes.status, 200);
    const s1 = sprintsRes.data.sprints.find((s) => s.id === sprintId)!;
    assert.ok(s1.capacity);
    assert.ok(s1.capacity.plannedHours > 0);
    assert.ok(s1.capacity.teamAvailableHours > 0);
  });

  it('generates DeadlineIQ rebalance suggestions, applies rebalance, and targets sprint in AI planner', async () => {
    // Give member another heavy task so utilization exceeds 85% and triggers rebalance suggestion to QA
    await api('/api/tasks', {
      method: 'POST',
      token: adminToken,
      body: {
        projectId,
        sprintId,
        title: 'Heavy Integration Suite',
        priority: 'high',
        assigneeId: memberId,
        estimatedHours: 16,
      },
    });

    const iqRes = await api<{
      rebalanceSuggestions: { projectId: number; taskId: number; suggestedAssigneeId: number }[];
    }>('/api/deadline-iq', { token: adminToken });
    assert.equal(iqRes.status, 200);
    assert.ok(iqRes.data.rebalanceSuggestions.length >= 1);

    const suggestion = iqRes.data.rebalanceSuggestions[0];
    // Member cannot apply rebalance (403)
    const devRebalance = await api('/api/deadline-iq/apply-rebalance', {
      method: 'POST',
      token: memberToken,
      body: { taskId: suggestion.taskId, assigneeId: suggestion.suggestedAssigneeId },
    });
    assert.equal(devRebalance.status, 403);

    // Admin applies rebalance -> 200
    const adminRebalance = await api('/api/deadline-iq/apply-rebalance', {
      method: 'POST',
      token: adminToken,
      body: { taskId: suggestion.taskId, assigneeId: suggestion.suggestedAssigneeId },
    });
    assert.equal(adminRebalance.status, 200);

    // AI Planner targetSprintId transactional apply via HTTP endpoint
    const { db } = await import('../server/db.ts');
    const draftRes = db
      .prepare(
        `INSERT INTO ai_plans (project_id, created_by, prompt_text, generated_json, status)
         VALUES (?, ?, ?, ?, 'draft')`
      )
      .run(
        projectId,
        adminId,
        'Create test sprint tasks',
        JSON.stringify({ summary: 'Test plan', milestones: [], tasks: [] })
      );
    const planId = Number(draftRes.lastInsertRowid);

    const applyRes = await api<{ ok: boolean; createdMilestones: number; createdTasks: number }>(
      `/api/ai-planner/plans/${planId}/apply`,
      {
        method: 'POST',
        token: adminToken,
        body: {
          targetSprintId: sprintId,
          editedPlan: {
            summary: 'Test plan',
            milestones: [{ title: 'AI M2', description: 'M2 gate', dueDate: '2026-04-01' }],
            tasks: [
              {
                title: 'AI Sprint-Targeted Task',
                description: 'Generated check',
                priority: 'medium',
                estimatedHours: 5,
                suggestedAssigneeId: qaId,
                suggestedAssigneeName: 'QA Engineer',
                dueDate: '2026-03-15',
                milestoneTitle: 'AI M2',
                subtasks: [{ title: 'AI Subtask 1', estimatedHours: 2 }],
              },
            ],
          },
        },
      }
    );
    assert.equal(applyRes.status, 200);
    assert.equal(applyRes.data.createdMilestones, 1);
    assert.equal(applyRes.data.createdTasks, 2);

    const checkTasks = await api<{ tasks: { title: string; sprint_id: number | null }[] }>(
      `/api/tasks?projectId=${projectId}`,
      { token: adminToken }
    );
    const aiParent = checkTasks.data.tasks.find((t) => t.title === 'AI Sprint-Targeted Task');
    const aiSub = checkTasks.data.tasks.find((t) => t.title === 'AI Subtask 1');
    assert.ok(aiParent && aiParent.sprint_id === sprintId);
    assert.ok(aiSub && aiSub.sprint_id === sprintId);
  });

  it('supports isolated global search, audit explorer, formula-safe CSV exports, and login rate limiting', async () => {
    // Global search finds project tasks, excludes other user's personal task
    const searchAdmin = await api<{
      projects: { code: string }[];
      tasks: { title: string }[];
      personalTasks: { id: number }[];
    }>('/api/search?q=Private%201:1', { token: adminToken });
    assert.equal(searchAdmin.status, 200);
    assert.equal(searchAdmin.data.personalTasks.some((p) => p.id === personalTaskId), false);

    const searchMember = await api<{ personalTasks: { id: number }[] }>('/api/search?q=Private%201:1', {
      token: memberToken,
    });
    assert.equal(searchMember.status, 200);
    assert.equal(searchMember.data.personalTasks.some((p) => p.id === personalTaskId), true);

    // Audit activity explorer filters cleanly
    const actRes = await api<{ logs: { action: string }[] }>(
      `/api/activity?projectId=${projectId}&entityType=task`,
      { token: adminToken }
    );
    assert.equal(actRes.status, 200);
    assert.ok(actRes.data.logs.length > 0);

    // Formula-injection neutralization in CSV export
    await api('/api/tasks', {
      method: 'POST',
      token: adminToken,
      body: { projectId, title: '=HYPERLINK("http://evil.example","Click")' },
    });
    const csvRes = await fetch(`${baseUrl}/api/analytics/export?type=tasks&projectId=${projectId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'));
    const csvText = await csvRes.text();
    assert.equal(csvText.includes('"\'=HYPERLINK('), true);

    const badExport = await api('/api/analytics/export?type=unknown', { token: adminToken });
    assert.equal(badExport.status, 400);

    // Login brute-force rate limit (8 failures -> 9th returns 429 + Retry-After)
    for (let i = 0; i < 8; i++) {
      const attempt = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'ratelimit@projectflow.test', password: 'WrongPassword!' },
      });
      assert.equal(attempt.status, 401);
    }
    const throttled = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ratelimit@projectflow.test', password: 'WrongPassword!' }),
    });
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get('retry-after')) >= 1);

    // Unrelated valid account still succeeds on a different email key
    const adminStillOk = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@projectflow.test', password: 'AdminPassword123!' },
    });
    assert.equal(adminStillOk.status, 200);
  });
});
