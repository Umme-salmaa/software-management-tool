import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Flag, Pencil, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { Milestone, Project, Sprint } from '../types';

interface MilestonesViewProps {
  projects: Project[];
  selectedProjectId: number | null;
  onWorkspaceChanged: () => void;
  onGoToProjects: () => void;
  onOpenSprintBoard?: (projectId: number, sprintId: number) => void;
}

function toMs(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00Z`).getTime();
}

export const MilestonesView: React.FC<MilestonesViewProps> = ({
  projects,
  selectedProjectId,
  onWorkspaceChanged,
  onGoToProjects,
  onOpenSprintBoard,
}) => {
  const [localProjectId, setLocalProjectId] = useState<number | null>(
    selectedProjectId ?? projects[0]?.id ?? null
  );

  useEffect(() => {
    if (selectedProjectId !== null) {
      setLocalProjectId(selectedProjectId);
    } else if (projects.length > 0 && !projects.some((p) => p.id === localProjectId)) {
      setLocalProjectId(projects[0].id);
    }
  }, [selectedProjectId, projects, localProjectId]);

  const activeProject =
    projects.find((p) => p.id === (selectedProjectId ?? localProjectId)) || projects[0] || null;
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [mTitle, setMTitle] = useState('');
  const [mDue, setMDue] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [sName, setSName] = useState('');
  const [sStart, setSStart] = useState('');
  const [sEnd, setSEnd] = useState('');
  const [sGoal, setSGoal] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Edit modals
  const [editingMilestone, setEditingMilestone] = useState<Milestone | null>(null);
  const [editingSprint, setEditingSprint] = useState<Sprint | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingMilestone) setEditingMilestone(null);
        if (editingSprint) setEditingSprint(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingMilestone, editingSprint]);

  const load = useCallback(async () => {
    if (!activeProject) return;
    try {
      const [mRes, sRes] = await Promise.all([
        apiFetch<{ milestones: Milestone[] }>(`/api/projects/${activeProject.id}/milestones`),
        apiFetch<{ sprints: Sprint[] }>(`/api/projects/${activeProject.id}/sprints`),
      ]);
      setMilestones(mRes.milestones);
      setSprints(sRes.sprints);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load milestones and sprints.');
    }
  }, [activeProject]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    setError(null);
    try {
      await apiFetch(`/api/projects/${activeProject.id}/milestones`, {
        method: 'POST',
        body: JSON.stringify({ title: mTitle, dueDate: mDue, description: mDesc, status: 'planned' }),
      });
      setMTitle('');
      setMDue('');
      setMDesc('');
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create milestone.');
    }
  };

  const handleMilestoneStatus = async (m: Milestone, status: Milestone['status']) => {
    setError(null);
    try {
      await apiFetch(`/api/milestones/${m.id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: m.title, description: m.description, dueDate: m.due_date, status }),
      });
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update milestone status.');
    }
  };

  const handleSaveMilestoneEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMilestone) return;
    setError(null);
    try {
      await apiFetch(`/api/milestones/${editingMilestone.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editingMilestone.title,
          description: editingMilestone.description,
          dueDate: editingMilestone.due_date,
          status: editingMilestone.status,
        }),
      });
      setEditingMilestone(null);
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update milestone.');
    }
  };

  const handleDeleteMilestone = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/api/milestones/${id}`, { method: 'DELETE' });
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete milestone.');
    }
  };

  const handleAddSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject) return;
    if (sEnd < sStart) {
      setError('Sprint end date must be on or after start date.');
      return;
    }
    setError(null);
    try {
      await apiFetch(`/api/projects/${activeProject.id}/sprints`, {
        method: 'POST',
        body: JSON.stringify({ name: sName, goal: sGoal, startDate: sStart, endDate: sEnd, status: 'planned' }),
      });
      setSName('');
      setSStart('');
      setSEnd('');
      setSGoal('');
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create sprint.');
    }
  };

  const handleSprintStatus = async (s: Sprint, status: Sprint['status']) => {
    setError(null);
    try {
      await apiFetch(`/api/sprints/${s.id}`, {
        method: 'PUT',
        body: JSON.stringify({ name: s.name, goal: s.goal, startDate: s.start_date, endDate: s.end_date, status }),
      });
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update sprint status.');
    }
  };

  const handleSaveSprintEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSprint) return;
    if (editingSprint.end_date < editingSprint.start_date) {
      setError('Sprint end date must be on or after start date.');
      return;
    }
    setError(null);
    try {
      await apiFetch(`/api/sprints/${editingSprint.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editingSprint.name,
          goal: editingSprint.goal,
          startDate: editingSprint.start_date,
          endDate: editingSprint.end_date,
          status: editingSprint.status,
        }),
      });
      setEditingSprint(null);
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update sprint.');
    }
  };

  const handleDeleteSprint = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/api/sprints/${id}`, { method: 'DELETE' });
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete sprint.');
    }
  };

  if (!activeProject) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <p className="text-sm text-slate-600">
          Create your first project to define stage-gate milestones and sprints.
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

  // Chronological timeline bounds across project dates, sprints, and milestones
  const allDates = [
    activeProject.start_date,
    activeProject.end_date,
    ...sprints.flatMap((s) => [s.start_date, s.end_date]),
    ...milestones.map((m) => m.due_date),
  ].filter(Boolean);
  const minMs = Math.min(...allDates.map(toMs));
  const maxMs = Math.max(minMs + 86400000, ...allDates.map(toMs));
  const spanMs = maxMs - minMs;

  const pctFor = (dateStr: string) =>
    Math.max(0, Math.min(100, ((toMs(dateStr) - minMs) / spanMs) * 100));

  const minLabel = new Date(minMs).toISOString().slice(0, 10);
  const midLabel = new Date(minMs + spanMs / 2).toISOString().slice(0, 10);
  const maxLabel = new Date(maxMs).toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}

      {/* Chronological Project Timeline */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Chronological Schedule · {activeProject.code}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Project delivery window mapped across sprints and stage-gate milestones
            </p>
          </div>
          <div className="flex items-center gap-3">
            {selectedProjectId === null && projects.length > 1 && (
              <select
                value={activeProject.id}
                onChange={(e) => setLocalProjectId(Number(e.target.value))}
                aria-label="Schedule project selector"
                className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            )}
            <div className="text-xs font-mono text-slate-500 tabular-nums">
              {minLabel} to {maxLabel}
            </div>
          </div>
        </div>

        {sprints.length === 0 && milestones.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">
            Add a milestone or sprint below to populate the chronological timeline.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex justify-between text-[11px] font-mono text-slate-400 tabular-nums border-b border-slate-100 pb-1.5">
              <span>{minLabel}</span>
              <span>{midLabel}</span>
              <span>{maxLabel}</span>
            </div>

            {sprints.map((s) => {
              const leftPct = pctFor(s.start_date);
              const rightPct = pctFor(s.end_date);
              const widthPct = Math.max(4, rightPct - leftPct);
              return (
                <div key={`tl-s-${s.id}`} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 truncate">{s.name}</div>
                    <div className="font-mono text-slate-400 tabular-nums">
                      Sprint · {s.progress.progressPct}%
                    </div>
                  </div>
                  <div className="md:col-span-3 relative h-6 bg-slate-100 rounded-md overflow-hidden">
                    <div
                      className="absolute top-1 bottom-1 bg-indigo-100 border border-indigo-300 rounded flex items-center overflow-hidden"
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      title={`${s.name}: ${s.start_date} to ${s.end_date}`}
                    >
                      <div
                        className="h-full bg-indigo-600/80"
                        style={{ width: `${s.progress.progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}

            {milestones.map((m) => {
              const posPct = pctFor(m.due_date);
              return (
                <div key={`tl-m-${m.id}`} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-800 truncate">{m.title}</div>
                    <div className="font-mono text-slate-400 tabular-nums">
                      Milestone · {m.due_date}
                    </div>
                  </div>
                  <div className="md:col-span-3 relative h-6 bg-slate-50 border border-slate-100 rounded-md flex items-center">
                    <div
                      className="absolute -translate-x-1/2 flex items-center gap-1"
                      style={{ left: `${Math.max(4, Math.min(96, posPct))}%` }}
                      title={`${m.title} (${m.due_date})`}
                    >
                      <span
                        className={`w-3 h-3 rotate-45 block border ${
                          m.status === 'completed'
                            ? 'bg-emerald-600 border-emerald-700'
                            : 'bg-indigo-600 border-indigo-700'
                        }`}
                      />
                      <span className="font-mono text-[11px] text-slate-600 tabular-nums bg-white/90 px-1 rounded">
                        {m.progress.progressPct}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Milestones Timeline */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Flag className="w-4 h-4 text-indigo-600" /> Milestones · {activeProject.code}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Completion percentage derives automatically from linked tasks
            </p>
          </div>

          <div className="space-y-4">
            {milestones.length === 0 ? (
              <p className="text-sm text-slate-500">No milestones defined for this project.</p>
            ) : (
              milestones.map((m) => (
                <div key={m.id} className="p-4 border border-slate-200 rounded-lg space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{m.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Due <span className="font-mono tabular-nums">{m.due_date}</span> ·{' '}
                        <span className="tabular-nums">
                          {m.progress.doneTasks}/{m.progress.totalTasks} tasks ({m.progress.progressPct}%)
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeProject.canManage ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditingMilestone({ ...m })}
                            className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                            aria-label={`Edit ${m.title}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <select
                            value={m.status}
                            onChange={(e) => handleMilestoneStatus(m, e.target.value as Milestone['status'])}
                            className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
                          >
                            <option value="planned">Planned</option>
                            <option value="in_progress">In Progress</option>
                            <option value="completed">Completed</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleDeleteMilestone(m.id)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label={`Delete ${m.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-slate-600 capitalize">{m.status.replace('_', ' ')}</span>
                      )}
                    </div>
                  </div>
                  {m.description && <p className="text-xs text-slate-600">{m.description}</p>}
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full"
                      style={{ width: `${m.progress.progressPct}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          {activeProject.canManage && (
            <form onSubmit={handleAddMilestone} className="pt-4 border-t border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-700">Add Stage Gate Milestone</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={mTitle}
                  onChange={(e) => setMTitle(e.target.value)}
                  placeholder="Milestone title"
                  className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="date"
                  required
                  value={mDue}
                  onChange={(e) => setMDue(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <input
                type="text"
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
                placeholder="Deliverable criteria (optional)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Create Milestone
              </button>
            </form>
          )}
        </div>

        {/* Sprints Schedule */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" /> Sprints · {activeProject.code}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">Timeboxed execution cycles</p>
          </div>

          <div className="space-y-4">
            {sprints.length === 0 ? (
              <p className="text-sm text-slate-500">No sprints configured yet.</p>
            ) : (
              sprints.map((s) => (
                <div key={s.id} className="p-4 border border-slate-200 rounded-lg space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{s.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                        {s.start_date} to {s.end_date} · {s.progress.doneTasks}/{s.progress.totalTasks} tasks (
                        {s.progress.progressPct}%)
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeProject.canManage ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditingSprint({ ...s })}
                            className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                            aria-label={`Edit ${s.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <select
                            value={s.status}
                            onChange={(e) => handleSprintStatus(s, e.target.value as Sprint['status'])}
                            className="text-xs border border-slate-200 rounded px-2 py-1 bg-white"
                          >
                            <option value="planned">Planned</option>
                            <option value="active">Active</option>
                            <option value="completed">Completed</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleDeleteSprint(s.id)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label={`Delete ${s.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-slate-600 capitalize">{s.status}</span>
                      )}
                    </div>
                  </div>
                  {s.goal && <p className="text-xs text-slate-600">{s.goal}</p>}
                  {s.capacity && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-600">
                      <span>
                        Capacity: {s.capacity.plannedHours}h planned / {s.capacity.teamAvailableHours}h team (
                        {s.capacity.capacityUtilizationPct}%)
                      </span>
                      <div className="flex items-center gap-3">
                        {s.capacity.isOverCommitted && (
                          <span className="font-sans font-semibold text-red-700">Over-committed</span>
                        )}
                        {onOpenSprintBoard && (
                          <button
                            type="button"
                            onClick={() => onOpenSprintBoard(activeProject.id, s.id)}
                            className="font-sans font-medium text-indigo-600 hover:underline cursor-pointer"
                          >
                            Open Board
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full"
                      style={{ width: `${s.progress.progressPct}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          {activeProject.canManage && (
            <form onSubmit={handleAddSprint} className="pt-4 border-t border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-700">Create Sprint</div>
              <input
                type="text"
                required
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder="Sprint name (e.g., Sprint 1)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  required
                  value={sStart}
                  onChange={(e) => setSStart(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="date"
                  required
                  value={sEnd}
                  onChange={(e) => setSEnd(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <input
                type="text"
                value={sGoal}
                onChange={(e) => setSGoal(e.target.value)}
                placeholder="Sprint goal"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Create Sprint
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Edit Milestone Modal */}
      {editingMilestone && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">Edit Milestone</h3>
              <button
                onClick={() => setEditingMilestone(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveMilestoneEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editingMilestone.title}
                  onChange={(e) =>
                    setEditingMilestone({ ...editingMilestone, title: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    required
                    value={editingMilestone.due_date}
                    onChange={(e) =>
                      setEditingMilestone({ ...editingMilestone, due_date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={editingMilestone.status}
                    onChange={(e) =>
                      setEditingMilestone({
                        ...editingMilestone,
                        status: e.target.value as Milestone['status'],
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="planned">Planned</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Criteria</label>
                <textarea
                  rows={2}
                  value={editingMilestone.description}
                  onChange={(e) =>
                    setEditingMilestone({ ...editingMilestone, description: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMilestone(null)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Sprint Modal */}
      {editingSprint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">Edit Sprint</h3>
              <button
                onClick={() => setEditingSprint(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSprintEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sprint Name</label>
                <input
                  type="text"
                  required
                  value={editingSprint.name}
                  onChange={(e) => setEditingSprint({ ...editingSprint, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={editingSprint.start_date}
                    onChange={(e) =>
                      setEditingSprint({ ...editingSprint, start_date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    required
                    value={editingSprint.end_date}
                    onChange={(e) =>
                      setEditingSprint({ ...editingSprint, end_date: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sprint Goal</label>
                <input
                  type="text"
                  value={editingSprint.goal}
                  onChange={(e) => setEditingSprint({ ...editingSprint, goal: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingSprint(null)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
