import React, { useCallback, useEffect, useState } from 'react';
import { Check, Eye, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { GeneratedAIPlan, Priority, Project, Sprint } from '../types';

interface StoredPlan {
  id: number;
  project_id: number;
  project_code: string;
  project_name: string;
  author_name: string;
  prompt_text: string;
  generated_json: string;
  status: 'draft' | 'applied' | 'discarded';
  created_at: string;
}

interface AIPlannerViewProps {
  projects: Project[];
  selectedProjectId: number | null;
  onWorkspaceChanged: () => void;
  onGoToProjects: () => void;
}

export const AIPlannerView: React.FC<AIPlannerViewProps> = ({
  projects,
  selectedProjectId,
  onWorkspaceChanged,
  onGoToProjects,
}) => {
  const manageableProjects = projects.filter((p) => p.canManage);
  const [projectId, setProjectId] = useState<number>(
    selectedProjectId && manageableProjects.some((p) => p.id === selectedProjectId)
      ? selectedProjectId
      : manageableProjects[0]?.id || 0
  );
  const [promptText, setPromptText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [activePlanId, setActivePlanId] = useState<number | null>(null);
  const [draftPlan, setDraftPlan] = useState<GeneratedAIPlan | null>(null);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [targetSprintId, setTargetSprintId] = useState<string>('');
  const [history, setHistory] = useState<StoredPlan[]>([]);
  const [inspectPlan, setInspectPlan] = useState<{ meta: StoredPlan; parsed: GeneratedAIPlan } | null>(
    null
  );

  const loadHistory = useCallback(async () => {
    try {
      const res = await apiFetch<{ plans: StoredPlan[] }>('/api/ai-planner/plans');
      setHistory(res.plans);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI plan history.');
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (selectedProjectId && projects.some((p) => p.id === selectedProjectId && p.canManage)) {
      setProjectId(selectedProjectId);
    }
  }, [selectedProjectId, projects]);

  const activeProject = manageableProjects.find((p) => p.id === projectId) || manageableProjects[0];

  useEffect(() => {
    if (!activeProject) return;
    let mounted = true;
    apiFetch<{ sprints: Sprint[] }>(`/api/projects/${activeProject.id}/sprints`)
      .then((res) => {
        if (!mounted) return;
        setSprints(res.sprints);
        const activeSprint = res.sprints.find((s) => s.status === 'active');
        setTargetSprintId(activeSprint ? String(activeSprint.id) : '');
      })
      .catch(() => {
        if (mounted) {
          setSprints([]);
          setTargetSprintId('');
        }
      });
    return () => {
      mounted = false;
    };
  }, [activeProject]);

  useEffect(() => {
    if (!inspectPlan) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectPlan(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectPlan]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setError(null);
    setSuccessMsg(null);
    setGenerating(true);
    try {
      const res = await apiFetch<{ planId: number; plan: GeneratedAIPlan }>('/api/ai-planner/generate', {
        method: 'POST',
        body: JSON.stringify({ projectId: activeProject.id, promptText }),
      });
      setActivePlanId(res.planId);
      setDraftPlan(res.plan);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate AI plan.');
    } finally {
      setGenerating(false);
    }
  };

  const handleApply = async () => {
    if (!activePlanId || !draftPlan) return;
    setApplying(true);
    setError(null);
    try {
      const res = await apiFetch<{ createdMilestones: number; createdTasks: number }>(
        `/api/ai-planner/plans/${activePlanId}/apply`,
        {
          method: 'POST',
          body: JSON.stringify({
            editedPlan: draftPlan,
            targetSprintId: targetSprintId ? Number(targetSprintId) : null,
          }),
        }
      );
      setSuccessMsg(
        `Applied Plan #${activePlanId}: created ${res.createdMilestones} milestone(s) and ${res.createdTasks} task(s)/subtask(s).`
      );
      setActivePlanId(null);
      setDraftPlan(null);
      setPromptText('');
      await loadHistory();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply plan.');
    } finally {
      setApplying(false);
    }
  };

  const handleDiscard = async () => {
    if (!activePlanId) return;
    setError(null);
    try {
      await apiFetch(`/api/ai-planner/plans/${activePlanId}`, { method: 'DELETE' });
      setActivePlanId(null);
      setDraftPlan(null);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to discard draft.');
    }
  };

  const updateMilestoneField = (idx: number, key: 'title' | 'dueDate', value: string) => {
    if (!draftPlan) return;
    const next = [...draftPlan.milestones];
    next[idx] = { ...next[idx], [key]: value };
    setDraftPlan({ ...draftPlan, milestones: next });
  };

  const removeMilestoneRow = (idx: number) => {
    if (!draftPlan) return;
    setDraftPlan({
      ...draftPlan,
      milestones: draftPlan.milestones.filter((_, i) => i !== idx),
    });
  };

  const updateTaskField = <K extends keyof GeneratedAIPlan['tasks'][number]>(
    idx: number,
    key: K,
    value: GeneratedAIPlan['tasks'][number][K]
  ) => {
    if (!draftPlan) return;
    const nextTasks = [...draftPlan.tasks];
    nextTasks[idx] = { ...nextTasks[idx], [key]: value };
    setDraftPlan({ ...draftPlan, tasks: nextTasks });
  };

  const updateSubtaskTitle = (taskIdx: number, subIdx: number, title: string) => {
    if (!draftPlan) return;
    const nextTasks = [...draftPlan.tasks];
    const nextSubs = [...nextTasks[taskIdx].subtasks];
    nextSubs[subIdx] = { ...nextSubs[subIdx], title };
    nextTasks[taskIdx] = { ...nextTasks[taskIdx], subtasks: nextSubs };
    setDraftPlan({ ...draftPlan, tasks: nextTasks });
  };

  const removeTaskRow = (idx: number) => {
    if (!draftPlan) return;
    setDraftPlan({
      ...draftPlan,
      tasks: draftPlan.tasks.filter((_, i) => i !== idx),
    });
  };

  const addCustomTaskRow = () => {
    if (!draftPlan || !activeProject) return;
    setDraftPlan({
      ...draftPlan,
      tasks: [
        ...draftPlan.tasks,
        {
          title: 'New Custom Task',
          description: '',
          priority: 'medium',
          estimatedHours: 4,
          suggestedAssigneeId: null,
          suggestedAssigneeName: null,
          dueDate: activeProject.end_date,
          milestoneTitle: draftPlan.milestones[0]?.title || '',
          subtasks: [],
        },
      ],
    });
  };

  const addCustomSubtaskRow = (taskIdx: number) => {
    if (!draftPlan) return;
    const nextTasks = [...draftPlan.tasks];
    const current = nextTasks[taskIdx];
    nextTasks[taskIdx] = {
      ...current,
      subtasks: [...current.subtasks, { title: 'New Subtask', estimatedHours: 2 }],
    };
    setDraftPlan({ ...draftPlan, tasks: nextTasks });
  };

  const parsePlanJson = (raw: string): GeneratedAIPlan | null => {
    try {
      return JSON.parse(raw) as GeneratedAIPlan;
    } catch {
      setError('Stored AI plan payload could not be parsed.');
      return null;
    }
  };

  if (projects.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <p className="text-sm text-slate-600">
          Create your first project to generate structured AI task breakdowns and schedules.
        </p>
        <button
          onClick={onGoToProjects}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
        >
          Go to Projects
        </button>
      </div>
    );
  }

  if (manageableProjects.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
        Project Manager or Admin permission on a project is required to run the AI Task Planner.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Prompt Input Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600" /> Generate Structured Project Plan
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Converts natural-language briefs into milestones, tasks, subtasks, and skill/workload-aware assignee recommendations for review before commit.
          </p>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
        )}
        {successMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800">
            {successMsg}
          </div>
        )}

        <form onSubmit={handleGenerate} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Target Project</label>
              <select
                value={activeProject?.id || ''}
                onChange={(e) => setProjectId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {manageableProjects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Feature / Milestone Requirement Brief
              </label>
              <textarea
                rows={3}
                required
                minLength={12}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder="Describe the feature scope, deliverables, and testing milestones..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={generating}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {generating ? 'Generating Staging Plan...' : 'Generate Plan Preview'}
            </button>
          </div>
        </form>
      </div>

      {/* Editable Staging Preview */}
      {draftPlan && activePlanId && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Staging Draft #{activePlanId} (Editable Before Apply)
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">{draftPlan.summary}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={targetSprintId}
                onChange={(e) => setTargetSprintId(e.target.value)}
                aria-label="Target sprint for applied tasks"
                className="text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-700"
              >
                <option value="">Backlog (No Sprint)</option>
                {sprints.map((s) => (
                  <option key={s.id} value={s.id}>
                    Sprint: {s.name} ({s.status})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleDiscard}
                className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Discard Draft
              </button>
              <button
                type="button"
                disabled={applying}
                onClick={handleApply}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                {applying ? 'Applying...' : 'Apply Plan to Project'}
              </button>
            </div>
          </div>

          {draftPlan.milestones.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Proposed Milestones ({draftPlan.milestones.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {draftPlan.milestones.map((m, i) => (
                  <div key={i} className="p-3 border border-slate-200 rounded-lg text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={m.title}
                        onChange={(e) => updateMilestoneField(i, 'title', e.target.value)}
                        className="flex-1 px-2 py-1 font-semibold text-slate-900 border border-slate-200 rounded"
                      />
                      <button
                        type="button"
                        onClick={() => removeMilestoneRow(i)}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove proposed milestone"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="date"
                      value={m.dueDate}
                      onChange={(e) => updateMilestoneField(i, 'dueDate', e.target.value)}
                      className="w-full px-2 py-1 font-mono text-slate-600 border border-slate-200 rounded"
                    />
                    <p className="text-slate-600">{m.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-3">Task &amp; 1-Level Subtasks</th>
                  <th className="py-2.5 px-3">Priority</th>
                  <th className="py-2.5 px-3">Assignee</th>
                  <th className="py-2.5 px-3">Hours</th>
                  <th className="py-2.5 px-3">Due Date</th>
                  <th className="py-2.5 px-3 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {draftPlan.tasks.map((t, idx) => (
                  <tr key={idx}>
                    <td className="py-3 px-3 min-w-[260px]">
                      <input
                        type="text"
                        value={t.title}
                        onChange={(e) => updateTaskField(idx, 'title', e.target.value)}
                        className="w-full px-2 py-1 text-sm font-medium border border-slate-200 rounded"
                      />
                      {t.subtasks.length > 0 && (
                        <div className="mt-2 space-y-1 pl-3 border-l border-slate-200">
                          {t.subtasks.map((s, sIdx) => (
                            <div key={sIdx} className="flex items-center gap-2 text-xs">
                              <input
                                type="text"
                                value={s.title}
                                onChange={(e) => updateSubtaskTitle(idx, sIdx, e.target.value)}
                                className="flex-1 px-2 py-0.5 border border-slate-200 rounded text-slate-700"
                              />
                              <span className="font-mono text-slate-400 tabular-nums shrink-0">
                                {s.estimatedHours}h
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => addCustomSubtaskRow(idx)}
                        className="mt-1.5 text-[11px] font-medium text-indigo-600 hover:underline cursor-pointer"
                      >
                        + Add Subtask
                      </button>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={t.priority}
                        onChange={(e) => updateTaskField(idx, 'priority', e.target.value as Priority)}
                        className="text-xs border border-slate-200 rounded px-2 py-1.5"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <select
                        value={t.suggestedAssigneeId ?? ''}
                        onChange={(e) =>
                          updateTaskField(
                            idx,
                            'suggestedAssigneeId',
                            e.target.value ? Number(e.target.value) : null
                          )
                        }
                        className="text-xs border border-slate-200 rounded px-2 py-1.5"
                      >
                        <option value="">Unassigned</option>
                        {activeProject?.members.map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.full_name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 w-20">
                      <input
                        type="number"
                        min={0.5}
                        step={0.5}
                        value={t.estimatedHours}
                        onChange={(e) => updateTaskField(idx, 'estimatedHours', Number(e.target.value))}
                        className="w-16 text-xs border border-slate-200 rounded px-2 py-1.5 tabular-nums"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="date"
                        value={t.dueDate}
                        onChange={(e) => updateTaskField(idx, 'dueDate', e.target.value)}
                        className="text-xs border border-slate-200 rounded px-2 py-1.5 font-mono"
                      />
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => removeTaskRow(idx)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pt-3">
              <button
                type="button"
                onClick={addCustomTaskRow}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Custom Task Row
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Staging History */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <h3 className="text-base font-semibold text-slate-900 mb-3">AI Plan Audit History</h3>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No AI plans generated yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-sm">
            {history.map((h) => (
              <div key={h.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">
                    <span className="font-mono text-indigo-600 mr-2">{h.project_code}</span>
                    {h.prompt_text}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    By {h.author_name} · <span className="capitalize">{h.status}</span> ·{' '}
                    <span className="font-mono tabular-nums">{h.created_at.slice(0, 16)}</span>
                  </div>
                </div>
                {h.status === 'draft' ? (
                  <button
                    onClick={() => {
                      const parsed = parsePlanJson(h.generated_json);
                      if (parsed) {
                        setActivePlanId(h.id);
                        setDraftPlan(parsed);
                      }
                    }}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    Resume Draft
                  </button>
                ) : (
                  <button
                    onClick={() => {
                      const parsed = parsePlanJson(h.generated_json);
                      if (parsed) {
                        setInspectPlan({ meta: h, parsed });
                      }
                    }}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" /> Inspect
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Read-only Applied/Discarded Plan Modal */}
      {inspectPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500 font-mono">
                  {inspectPlan.meta.project_code} · Plan #{inspectPlan.meta.id} · {inspectPlan.meta.status}
                </div>
                <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                  {inspectPlan.parsed.summary}
                </h3>
              </div>
              <button
                onClick={() => setInspectPlan(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {inspectPlan.parsed.tasks.map((t, i) => (
                <div key={i} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-900">{t.title}</div>
                    <div className="text-slate-500">
                      {t.priority} · {t.suggestedAssigneeName || 'Unassigned'} · {t.subtasks.length} subtasks
                    </div>
                  </div>
                  <div className="font-mono text-slate-600 tabular-nums shrink-0">
                    {t.estimatedHours}h · {t.dueDate}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
