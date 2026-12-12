import { GoogleGenAI, Type } from '@google/genai';
import { db } from '../db.ts';
import { computeTeamWorkload } from './engines.ts';
import { logActivity } from '../security.ts';

export interface GeneratedSubtask {
  title: string;
  estimatedHours: number;
}

export interface GeneratedTask {
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  estimatedHours: number;
  suggestedAssigneeId: number | null;
  suggestedAssigneeName: string | null;
  dueDate: string;
  milestoneTitle: string;
  subtasks: GeneratedSubtask[];
}

export interface GeneratedMilestone {
  title: string;
  description: string;
  dueDate: string;
}

export interface GeneratedAIPlan {
  summary: string;
  milestones: GeneratedMilestone[];
  tasks: GeneratedTask[];
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateProjectPlanWithAI(params: {
  projectId: number;
  userId: number;
  promptText: string;
}): Promise<{ planId: number; plan: GeneratedAIPlan }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }

  const project = db
    .prepare(`SELECT id, code, name, description, start_date, end_date FROM projects WHERE id = ?`)
    .get(params.projectId) as
    | { id: number; code: string; name: string; description: string; start_date: string; end_date: string }
    | undefined;

  if (!project) {
    throw new Error('Project not found.');
  }

  const workload = computeTeamWorkload(params.projectId);
  const validMemberIds = new Set(workload.map((m) => m.userId));
  const memberNameMap = new Map(workload.map((m) => [m.userId, m.fullName]));

  const teamContext = workload.map((m) => ({
    userId: m.userId,
    name: m.fullName,
    jobTitle: m.jobTitle,
    weeklyCapacityHours: m.weeklyCapacityHours,
    currentAssignedOpenHours: m.assignedOpenHours,
    utilizationPct: m.utilizationPct,
    skills: m.skills.map((s) => `${s.name} (${s.proficiency})`),
  }));

  const systemInstruction = [
    'You are an experienced software technical project planner for ProjectFlow.',
    'Break the user project requirement into realistic milestones, actionable tasks, and 1-level subtasks.',
    'Recommend assignees strictly from the provided team list by matching required skills and avoiding overloaded members (>85% utilization).',
    'Schedule dueDate values (YYYY-MM-DD) within the project start_date and end_date window.',
    'Return valid JSON matching the exact schema.',
  ].join(' ');

  const userPrompt = JSON.stringify({
    project: {
      code: project.code,
      name: project.name,
      description: project.description,
      startDate: project.start_date,
      endDate: project.end_date,
    },
    teamMembers: teamContext,
    planningBrief: params.promptText,
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          milestones: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                dueDate: { type: Type.STRING },
              },
              required: ['title', 'description', 'dueDate'],
            },
          },
          tasks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                priority: { type: Type.STRING },
                estimatedHours: { type: Type.NUMBER },
                suggestedAssigneeId: { type: Type.INTEGER, nullable: true },
                dueDate: { type: Type.STRING },
                milestoneTitle: { type: Type.STRING },
                subtasks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      estimatedHours: { type: Type.NUMBER },
                    },
                    required: ['title', 'estimatedHours'],
                  },
                },
              },
              required: [
                'title',
                'description',
                'priority',
                'estimatedHours',
                'dueDate',
                'milestoneTitle',
                'subtasks',
              ],
            },
          },
        },
        required: ['summary', 'milestones', 'tasks'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('The AI model returned an empty response.');
  }

  let parsed: GeneratedAIPlan;
  try {
    parsed = JSON.parse(rawText) as GeneratedAIPlan;
  } catch {
    throw new Error('The AI model returned malformed JSON. Please retry.');
  }

  const allowedPriorities = new Set(['low', 'medium', 'high', 'critical']);
  const isoRegex = /^\d{4}-\d{2}-\d{2}$/;

  const sanitizedPlan: GeneratedAIPlan = {
    summary: String(parsed.summary || 'AI-generated project execution plan').slice(0, 500),
    milestones: Array.isArray(parsed.milestones)
      ? parsed.milestones.slice(0, 8).map((m) => ({
          title: String(m.title || 'Untitled Milestone').slice(0, 140),
          description: String(m.description || '').slice(0, 400),
          dueDate: isoRegex.test(String(m.dueDate || '')) ? String(m.dueDate) : project.end_date,
        }))
      : [],
    tasks: Array.isArray(parsed.tasks)
      ? parsed.tasks.slice(0, 20).map((t) => {
          const rawUid = typeof t.suggestedAssigneeId === 'number' ? t.suggestedAssigneeId : null;
          const verifiedUid = rawUid !== null && validMemberIds.has(rawUid) ? rawUid : null;
          const prio = allowedPriorities.has(String(t.priority))
            ? (String(t.priority) as GeneratedTask['priority'])
            : 'medium';
          return {
            title: String(t.title || 'Untitled Task').slice(0, 160),
            description: String(t.description || '').slice(0, 600),
            priority: prio,
            estimatedHours: Math.max(0.5, Math.min(80, Number(t.estimatedHours || 4))),
            suggestedAssigneeId: verifiedUid,
            suggestedAssigneeName: verifiedUid ? memberNameMap.get(verifiedUid) || null : null,
            dueDate: isoRegex.test(String(t.dueDate || '')) ? String(t.dueDate) : project.end_date,
            milestoneTitle: String(t.milestoneTitle || ''),
            subtasks: Array.isArray(t.subtasks)
              ? t.subtasks.slice(0, 6).map((st) => ({
                  title: String(st.title || 'Subtask').slice(0, 140),
                  estimatedHours: Math.max(0.5, Math.min(24, Number(st.estimatedHours || 2))),
                }))
              : [],
          };
        })
      : [],
  };

  const res = db
    .prepare(
      `INSERT INTO ai_plans (project_id, created_by, prompt_text, generated_json, status)
       VALUES (?, ?, ?, ?, 'draft')`
    )
    .run(params.projectId, params.userId, params.promptText, JSON.stringify(sanitizedPlan));

  const planId = Number(res.lastInsertRowid);
  logActivity(params.userId, params.projectId, 'ai_plan_generated', 'ai_plan', planId, `Generated AI Task Planner draft #${planId}`);

  return { planId, plan: sanitizedPlan };
}

export function applyAiPlanTransactionally(params: {
  planId: number;
  userId: number;
  editedPlan: GeneratedAIPlan;
  targetSprintId?: number | null;
}): { createdMilestones: number; createdTasks: number } {
  const existing = db
    .prepare(`SELECT id, project_id, status FROM ai_plans WHERE id = ?`)
    .get(params.planId) as { id: number; project_id: number; status: string } | undefined;

  if (!existing) {
    throw new Error('AI plan not found.');
  }
  if (existing.status === 'applied') {
    throw new Error('This AI plan has already been applied.');
  }

  const projectId = existing.project_id;
  let verifiedSprintId: number | null = null;
  if (params.targetSprintId) {
    const sprintRow = db
      .prepare(`SELECT id FROM sprints WHERE id = ? AND project_id = ?`)
      .get(Number(params.targetSprintId), projectId) as { id: number } | undefined;
    if (!sprintRow) {
      throw new Error('Selected sprint does not belong to this project.');
    }
    verifiedSprintId = sprintRow.id;
  }

  const projectMembers = db
    .prepare(`SELECT user_id FROM project_members WHERE project_id = ?`)
    .all(projectId) as { user_id: number }[];
  const memberIds = new Set(projectMembers.map((m) => m.user_id));

  db.exec('BEGIN');
  try {
    const milestoneIdByTitle = new Map<string, number>();
    const existingMilestones = db
      .prepare(`SELECT id, title FROM milestones WHERE project_id = ?`)
      .all(projectId) as { id: number; title: string }[];
    for (const m of existingMilestones) {
      milestoneIdByTitle.set(m.title.trim().toLowerCase(), m.id);
    }

    let createdMilestones = 0;
    const insertMilestone = db.prepare(
      `INSERT INTO milestones (project_id, title, description, due_date, status)
       VALUES (?, ?, ?, ?, 'planned')`
    );

    for (const m of params.editedPlan.milestones || []) {
      const key = m.title.trim().toLowerCase();
      if (!key || milestoneIdByTitle.has(key)) continue;
      const mRes = insertMilestone.run(projectId, m.title.trim(), m.description || '', m.dueDate);
      milestoneIdByTitle.set(key, Number(mRes.lastInsertRowid));
      createdMilestones++;
    }

    let createdTasks = 0;
    const insertTask = db.prepare(
      `INSERT INTO tasks (
        project_id, milestone_id, sprint_id, parent_task_id, title, description,
        status, priority, assignee_id, created_by, estimated_hours, due_date, is_personal
      ) VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?, ?, ?, 0)`
    );

    for (const t of params.editedPlan.tasks || []) {
      if (!t.title || !t.title.trim()) continue;
      const milestoneId = t.milestoneTitle
        ? milestoneIdByTitle.get(t.milestoneTitle.trim().toLowerCase()) ?? null
        : null;
      const assigneeId =
        t.suggestedAssigneeId && memberIds.has(Number(t.suggestedAssigneeId))
          ? Number(t.suggestedAssigneeId)
          : null;

      const tRes = insertTask.run(
        projectId,
        milestoneId,
        verifiedSprintId,
        null,
        t.title.trim(),
        t.description || '',
        t.priority || 'medium',
        assigneeId,
        params.userId,
        Math.max(0.5, Number(t.estimatedHours || 4)),
        t.dueDate || null
      );
      const parentTaskId = Number(tRes.lastInsertRowid);
      createdTasks++;

      for (const st of t.subtasks || []) {
        if (!st.title || !st.title.trim()) continue;
        insertTask.run(
          projectId,
          milestoneId,
          verifiedSprintId,
          parentTaskId,
          st.title.trim(),
          '',
          t.priority || 'medium',
          assigneeId,
          params.userId,
          Math.max(0.5, Number(st.estimatedHours || 2)),
          t.dueDate || null
        );
        createdTasks++;
      }
    }

    db.prepare(
      `UPDATE ai_plans
       SET generated_json = ?, status = 'applied', applied_at = datetime('now')
       WHERE id = ?`
    ).run(JSON.stringify(params.editedPlan), params.planId);

    logActivity(
      params.userId,
      projectId,
      'ai_plan_applied',
      'ai_plan',
      params.planId,
      `Applied AI Plan #${params.planId}: created ${createdMilestones} milestones and ${createdTasks} tasks.`
    );

    db.exec('COMMIT');
    return { createdMilestones, createdTasks };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
