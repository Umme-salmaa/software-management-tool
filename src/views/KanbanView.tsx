import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  LayoutGrid,
  Link2,
  List,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api';
import type {
  Milestone,
  Priority,
  Project,
  Sprint,
  TaskDepSummary,
  TaskItem,
  TaskStatus,
  TaskTimeLog,
} from '../types';

interface KanbanViewProps {
  projects: Project[];
  selectedProjectId: number | null;
  onWorkspaceChanged: () => void;
  onGoToProjects: () => void;
  focusTaskId?: number | null;
  onConsumeFocusTask?: () => void;
  initialSprintFilter?: number | null;
  onConsumeSprintFilter?: () => void;
}

const COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'in_review', label: 'In Review' },
  { id: 'done', label: 'Done' },
];

export const KanbanView: React.FC<KanbanViewProps> = ({
  projects,
  selectedProjectId,
  onWorkspaceChanged,
  onGoToProjects,
  focusTaskId,
  onConsumeFocusTask,
  initialSprintFilter,
  onConsumeSprintFilter,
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

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [loading, setLoading] = useState(false);
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [sprintFilter, setSprintFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);

  // 409 dependency completion override prompt
  const [dependencyPrompt, setDependencyPrompt] = useState<{
    taskId: number;
    nextStatus: TaskStatus;
    blockers: { id: number; title: string; status: string }[];
    fromModal: boolean;
  } | null>(null);

  // Task Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<Priority>('medium');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [milestoneId, setMilestoneId] = useState<string>('');
  const [sprintId, setSprintId] = useState<string>('');
  const [parentTaskId, setParentTaskId] = useState<string>('');
  const [estimatedHours, setEstimatedHours] = useState<number>(4);
  const [actualHours, setActualHours] = useState<number>(0);
  const [dueDate, setDueDate] = useState<string>('');
  const [isBlocked, setIsBlocked] = useState(false);
  const [blockerReason, setBlockerReason] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Comments, Subtasks, Dependencies & Time Logs inside modal
  const [comments, setComments] = useState<
    { id: number; author_name: string; body: string; created_at: string }[]
  >([]);
  const [newComment, setNewComment] = useState('');
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [modalDeps, setModalDeps] = useState<{
    dependencies: TaskDepSummary[];
    dependents: TaskDepSummary[];
  }>({ dependencies: [], dependents: [] });
  const [selectedDepTaskId, setSelectedDepTaskId] = useState<string>('');
  const [timeLogs, setTimeLogs] = useState<TaskTimeLog[]>([]);
  const [logHours, setLogHours] = useState<number>(1);
  const [logDate, setLogDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [logNote, setLogNote] = useState<string>('');

  const loadBoardData = useCallback(async () => {
    if (!activeProject) return;
    setLoading(true);
    setBoardError(null);
    try {
      const [tRes, mRes, sRes] = await Promise.all([
        apiFetch<{ tasks: TaskItem[] }>(`/api/tasks?projectId=${activeProject.id}`),
        apiFetch<{ milestones: Milestone[] }>(`/api/projects/${activeProject.id}/milestones`),
        apiFetch<{ sprints: Sprint[] }>(`/api/projects/${activeProject.id}/sprints`),
      ]);
      setTasks(tRes.tasks);
      setMilestones(mRes.milestones);
      setSprints(sRes.sprints);
    } catch (err) {
      setBoardError(err instanceof Error ? err.message : 'Failed to load board tasks.');
    } finally {
      setLoading(false);
    }
  }, [activeProject]);

  useEffect(() => {
    loadBoardData();
  }, [loadBoardData]);

  useEffect(() => {
    if (initialSprintFilter) {
      setSprintFilter(String(initialSprintFilter));
      onConsumeSprintFilter?.();
    }
  }, [initialSprintFilter, onConsumeSprintFilter]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const openCreateModal = (defaultStatus: TaskStatus = 'todo') => {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setStatus(defaultStatus);
    setPriority('medium');
    setAssigneeId('');
    setMilestoneId('');
    setSprintId(sprints.find((s) => s.status === 'active')?.id.toString() || '');
    setParentTaskId('');
    setEstimatedHours(4);
    setActualHours(0);
    setDueDate('');
    setIsBlocked(false);
    setBlockerReason('');
    setComments([]);
    setModalDeps({ dependencies: [], dependents: [] });
    setSelectedDepTaskId('');
    setTimeLogs([]);
    setLogHours(1);
    setLogDate(new Date().toISOString().slice(0, 10));
    setLogNote('');
    setDependencyPrompt(null);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = useCallback(async (task: TaskItem) => {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description);
    setStatus(task.status);
    setPriority(task.priority);
    setAssigneeId(task.assignee_id ? String(task.assignee_id) : '');
    setMilestoneId(task.milestone_id ? String(task.milestone_id) : '');
    setSprintId(task.sprint_id ? String(task.sprint_id) : '');
    setParentTaskId(task.parent_task_id ? String(task.parent_task_id) : '');
    setEstimatedHours(task.estimated_hours);
    setActualHours(task.actual_hours);
    setDueDate(task.due_date || '');
    setIsBlocked(task.is_blocked === 1);
    setBlockerReason(task.blocker_reason || '');
    setSelectedDepTaskId('');
    setLogHours(1);
    setLogDate(new Date().toISOString().slice(0, 10));
    setLogNote('');
    setDependencyPrompt(null);
    setFormError(null);
    setModalOpen(true);

    try {
      const [cRes, dRes, tlRes] = await Promise.all([
        apiFetch<{ comments: { id: number; author_name: string; body: string; created_at: string }[] }>(
          `/api/tasks/${task.id}/comments`
        ),
        apiFetch<{ dependencies: TaskDepSummary[]; dependents: TaskDepSummary[] }>(
          `/api/tasks/${task.id}/dependencies`
        ),
        apiFetch<{ logs: TaskTimeLog[] }>(`/api/tasks/${task.id}/time-logs`),
      ]);
      setComments(cRes.comments);
      setModalDeps(dRes);
      setTimeLogs(tlRes.logs);
    } catch {
      setComments([]);
      setModalDeps({ dependencies: [], dependents: [] });
      setTimeLogs([]);
    }
  }, []);

  useEffect(() => {
    if (!focusTaskId || tasks.length === 0) return;
    const found = tasks.find((t) => t.id === focusTaskId);
    if (found) {
      openEditModal(found);
      onConsumeFocusTask?.();
    }
  }, [focusTaskId, tasks, openEditModal, onConsumeFocusTask]);

  const submitSaveTask = async (forceComplete = false) => {
    if (!activeProject) return;
    setFormError(null);
    setDependencyPrompt(null);
    try {
      if (editingTask) {
        await apiFetch(`/api/tasks/${editingTask.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title,
            description,
            status,
            priority,
            assigneeId: assigneeId ? Number(assigneeId) : null,
            milestoneId: milestoneId ? Number(milestoneId) : null,
            sprintId: sprintId ? Number(sprintId) : null,
            estimatedHours,
            actualHours,
            dueDate: dueDate || null,
            isBlocked,
            blockerReason,
            version: editingTask.version,
            force: forceComplete,
          }),
        });
      } else {
        await apiFetch('/api/tasks', {
          method: 'POST',
          body: JSON.stringify({
            projectId: activeProject.id,
            title,
            description,
            status,
            priority,
            assigneeId: assigneeId ? Number(assigneeId) : null,
            milestoneId: milestoneId ? Number(milestoneId) : null,
            sprintId: sprintId ? Number(sprintId) : null,
            parentTaskId: parentTaskId ? Number(parentTaskId) : null,
            estimatedHours,
            dueDate: dueDate || null,
            isBlocked,
            blockerReason,
          }),
        });
        if (sprintFilter !== 'all') {
          const matchesSprint =
            (sprintFilter === 'none' && !sprintId) || sprintFilter === sprintId;
          if (!matchesSprint) setSprintFilter('all');
        }
      }
      setModalOpen(false);
      await loadBoardData();
      onWorkspaceChanged();
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 409 &&
        Array.isArray(err.data.incompleteDependencies) &&
        editingTask
      ) {
        setDependencyPrompt({
          taskId: editingTask.id,
          nextStatus: status,
          blockers: err.data.incompleteDependencies as { id: number; title: string; status: string }[],
          fromModal: true,
        });
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Could not save task.');
    }
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitSaveTask(false);
  };

  const handleStatusChange = async (taskId: number, newStatus: TaskStatus, forceComplete = false) => {
    setBoardError(null);
    setDependencyPrompt(null);
    try {
      await apiFetch(`/api/tasks/${taskId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus, force: forceComplete }),
      });
      await loadBoardData();
      onWorkspaceChanged();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && Array.isArray(err.data.incompleteDependencies)) {
        setDependencyPrompt({
          taskId,
          nextStatus: newStatus,
          blockers: err.data.incompleteDependencies as { id: number; title: string; status: string }[],
          fromModal: false,
        });
        return;
      }
      setBoardError(err instanceof Error ? err.message : 'Could not update task status.');
    }
  };

  const handleDeleteTask = async (taskId: number) => {
    try {
      await apiFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
      setModalOpen(false);
      await loadBoardData();
      onWorkspaceChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to delete task.');
    }
  };

  const handleAddComment = async () => {
    if (!editingTask || !newComment.trim()) return;
    setFormError(null);
    try {
      await apiFetch(`/api/tasks/${editingTask.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: newComment.trim() }),
      });
      setNewComment('');
      const cRes = await apiFetch<{
        comments: { id: number; author_name: string; body: string; created_at: string }[];
      }>(`/api/tasks/${editingTask.id}/comments`);
      setComments(cRes.comments);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not post comment.');
    }
  };

  const handleQuickAddSubtask = async () => {
    if (!editingTask || !activeProject || !newSubtaskTitle.trim()) return;
    try {
      await apiFetch('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          projectId: activeProject.id,
          parentTaskId: editingTask.id,
          milestoneId: editingTask.milestone_id,
          sprintId: editingTask.sprint_id,
          title: newSubtaskTitle.trim(),
          priority: editingTask.priority,
          assigneeId: editingTask.assignee_id,
          estimatedHours: 2,
          dueDate: editingTask.due_date,
        }),
      });
      setNewSubtaskTitle('');
      await loadBoardData();
      onWorkspaceChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create subtask.');
    }
  };

  const handleAddDependency = async () => {
    if (!editingTask || !selectedDepTaskId) return;
    setFormError(null);
    try {
      const res = await apiFetch<{ dependencies: TaskDepSummary[]; dependents: TaskDepSummary[] }>(
        `/api/tasks/${editingTask.id}/dependencies`,
        {
          method: 'POST',
          body: JSON.stringify({ dependsOnTaskId: Number(selectedDepTaskId) }),
        }
      );
      setModalDeps(res);
      setSelectedDepTaskId('');
      await loadBoardData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not link dependency.');
    }
  };

  const handleRemoveDependency = async (depId: number) => {
    if (!editingTask) return;
    setFormError(null);
    try {
      const res = await apiFetch<{ dependencies: TaskDepSummary[]; dependents: TaskDepSummary[] }>(
        `/api/tasks/${editingTask.id}/dependencies/${depId}`,
        { method: 'DELETE' }
      );
      setModalDeps(res);
      await loadBoardData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not remove dependency.');
    }
  };

  const handleLogTime = async () => {
    if (!editingTask || !logHours || logHours <= 0) return;
    setFormError(null);
    try {
      await apiFetch(`/api/tasks/${editingTask.id}/time-logs`, {
        method: 'POST',
        body: JSON.stringify({
          hours: logHours,
          loggedDate: logDate,
          note: logNote,
        }),
      });
      const tlRes = await apiFetch<{ logs: TaskTimeLog[] }>(`/api/tasks/${editingTask.id}/time-logs`);
      setTimeLogs(tlRes.logs);
      const totalLogged = tlRes.logs.reduce((acc, item) => acc + item.hours, 0);
      setActualHours(Number(totalLogged.toFixed(2)));
      setLogNote('');
      await loadBoardData();
      onWorkspaceChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not record time log.');
    }
  };

  const handleDeleteTimeLog = async (logId: number) => {
    if (!editingTask) return;
    setFormError(null);
    try {
      await apiFetch(`/api/tasks/${editingTask.id}/time-logs/${logId}`, { method: 'DELETE' });
      const tlRes = await apiFetch<{ logs: TaskTimeLog[] }>(`/api/tasks/${editingTask.id}/time-logs`);
      setTimeLogs(tlRes.logs);
      const totalLogged = tlRes.logs.reduce((acc, item) => acc + item.hours, 0);
      setActualHours(Number(totalLogged.toFixed(2)));
      await loadBoardData();
      onWorkspaceChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not delete time log.');
    }
  };

  if (!activeProject) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <p className="text-sm text-slate-600">
          Create your first project to organize sprints, tasks, and Kanban workflows.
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

  const topLevelTasks = tasks.filter((t) => t.parent_task_id === null);
  const subtasksByParent = new Map<number, TaskItem[]>();
  for (const t of tasks) {
    if (t.parent_task_id !== null) {
      const list = subtasksByParent.get(t.parent_task_id) || [];
      list.push(t);
      subtasksByParent.set(t.parent_task_id, list);
    }
  }

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const visibleTasks = tasks.filter((t) => {
    const matchSearch =
      !normalizedSearch ||
      t.title.toLowerCase().includes(normalizedSearch) ||
      `#${t.id}`.includes(normalizedSearch) ||
      (t.assignee_name || '').toLowerCase().includes(normalizedSearch) ||
      (t.milestone_title || '').toLowerCase().includes(normalizedSearch);
    const matchPrio = priorityFilter === 'all' || t.priority === priorityFilter;
    const matchSprint =
      sprintFilter === 'all' ||
      (sprintFilter === 'none' ? t.sprint_id === null : String(t.sprint_id) === sprintFilter);
    const matchAssignee =
      assigneeFilter === 'all' ||
      (assigneeFilter === 'unassigned'
        ? t.assignee_id === null
        : String(t.assignee_id) === assigneeFilter);
    return matchSearch && matchPrio && matchSprint && matchAssignee;
  });

  const selectedSprint =
    sprintFilter !== 'all' && sprintFilter !== 'none'
      ? sprints.find((s) => String(s.id) === sprintFilter) || null
      : null;

  const priorityTone = (p: Priority) => {
    if (p === 'critical') return 'text-red-700 font-semibold';
    if (p === 'high') return 'text-amber-700 font-medium';
    if (p === 'medium') return 'text-indigo-700';
    return 'text-slate-500';
  };

  const todayIso = new Date().toISOString().slice(0, 10);
  const isOverdue = (t: TaskItem) => Boolean(t.due_date && t.due_date < todayIso && t.status !== 'done');
  const hasActiveFilters =
    Boolean(normalizedSearch) ||
    priorityFilter !== 'all' ||
    sprintFilter !== 'all' ||
    assigneeFilter !== 'all';
  const resetFilters = () => {
    setSearchQuery('');
    setPriorityFilter('all');
    setSprintFilter('all');
    setAssigneeFilter('all');
  };

  const eligibleBlockerTasks = editingTask
    ? tasks.filter(
        (candidate) =>
          candidate.id !== editingTask.id &&
          !modalDeps.dependencies.some((d) => d.id === candidate.id)
      )
    : [];

  return (
    <div className="space-y-5">
      {/* Board Controls & View Switcher */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          {selectedProjectId === null && projects.length > 1 ? (
            <select
              value={activeProject.id}
              onChange={(e) => setLocalProjectId(Number(e.target.value))}
              aria-label="Board project selector"
              className="text-sm font-semibold border border-slate-200 rounded-lg px-2.5 py-1 bg-white text-slate-900 mr-1"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          ) : (
            <div className="text-sm font-semibold text-slate-900 mr-1">
              <span className="font-mono text-indigo-600 mr-2">{activeProject.code}</span>
              {activeProject.name}
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 w-44 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={sprintFilter}
            onChange={(e) => setSprintFilter(e.target.value)}
            aria-label="Filter by sprint"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="all">All Sprints</option>
            <option value="none">Backlog (No Sprint)</option>
            {sprints.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.status})
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="all">All Priorities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            aria-label="Filter by assignee"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="all">All Assignees</option>
            <option value="unassigned">Unassigned</option>
            {activeProject.members.map((m) => (
              <option key={m.user_id} value={m.user_id}>
                {m.full_name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                viewMode === 'board' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <List className="w-3.5 h-3.5" /> List
            </button>
          </div>

          {activeProject.canEdit && (
            <button
              onClick={() => openCreateModal('todo')}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Task
            </button>
          )}
        </div>
      </div>

      {/* Selected Sprint Capacity Strip */}
      {selectedSprint && selectedSprint.capacity && (
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-900">{selectedSprint.name}</span>
            <span className="font-mono text-slate-500">
              {selectedSprint.start_date} to {selectedSprint.end_date}
            </span>
          </div>
          <div className="flex items-center gap-4 font-mono tabular-nums">
            <span className="text-slate-600">
              Planned: <strong className="text-slate-900">{selectedSprint.capacity.plannedHours}h</strong> / Team Cap:{' '}
              <strong className="text-slate-900">{selectedSprint.capacity.teamAvailableHours}h</strong> (
              {selectedSprint.capacity.capacityUtilizationPct}%)
            </span>
            {selectedSprint.capacity.isOverCommitted && (
              <span className="text-red-700 font-semibold font-sans">Over-committed Sprint</span>
            )}
          </div>
        </div>
      )}

      {boardError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-center justify-between gap-2">
          <span>{boardError}</span>
          <button
            type="button"
            onClick={() => setBoardError(null)}
            className="text-xs font-medium text-red-800 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Incomplete Dependency Gate Prompt (Board-level) */}
      {dependencyPrompt && !dependencyPrompt.fromModal && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-semibold">
              Task #{dependencyPrompt.taskId} is waiting on {dependencyPrompt.blockers.length} unfinished dependency(ies):
            </div>
            <div className="mt-1 text-amber-800">
              {dependencyPrompt.blockers.map((b) => `#${b.id} ${b.title} (${b.status.replace('_', ' ')})`).join(', ')}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDependencyPrompt(null)}
              className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-900 font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                handleStatusChange(dependencyPrompt.taskId, dependencyPrompt.nextStatus, true)
              }
              className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
            >
              Complete Anyway
            </button>
          </div>
        </div>
      )}

      {/* Board or Compact Task List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((c) => (
            <div key={c} className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : viewMode === 'list' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {visibleTasks.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-500">
                {tasks.length === 0 ? 'No tasks created in this project yet.' : 'No tasks match the active filters.'}
              </p>
              <div className="flex items-center justify-center gap-2">
                {hasActiveFilters && tasks.length > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
                {activeProject.canEdit && tasks.length === 0 && (
                  <button
                    onClick={() => openCreateModal('todo')}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium cursor-pointer"
                  >
                    Create First Task
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-3 px-5">Task</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-4">Assignee</th>
                    <th className="py-3 px-4">Sprint / Milestone</th>
                    <th className="py-3 px-4 text-right">Due</th>
                    <th className="py-3 px-5 text-right">Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {visibleTasks.map((task) => {
                    const incompleteDeps = (task.dependencies || []).filter((d) => d.status !== 'done');
                    return (
                      <tr key={task.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3 px-5">
                          <button
                            onClick={() => openEditModal(task)}
                            className="font-medium text-slate-900 hover:text-indigo-600 text-left cursor-pointer"
                          >
                            <span className="font-mono text-xs text-slate-400 mr-2">#{task.id}</span>
                            {task.title}
                          </button>
                          <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                            {task.parent_task_id !== null && <span>Subtask</span>}
                            {task.is_blocked === 1 && (
                              <span className="text-red-600 font-medium">Blocked</span>
                            )}
                            {incompleteDeps.length > 0 && (
                              <span className="text-amber-700 inline-flex items-center gap-1 font-medium">
                                <Lock className="w-3 h-3" /> Waiting on {incompleteDeps.length} dep
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {activeProject.canEdit ? (
                            <select
                              value={task.status}
                              onChange={(e) =>
                                handleStatusChange(task.id, e.target.value as TaskStatus)
                              }
                              aria-label={`Status for ${task.title}`}
                              className="text-xs border border-slate-200 rounded px-2 py-1 bg-white text-slate-700"
                            >
                              {COLUMNS.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs capitalize text-slate-700">
                              {task.status.replace('_', ' ')}
                            </span>
                          )}
                        </td>
                        <td className={`py-3 px-4 text-xs capitalize ${priorityTone(task.priority)}`}>
                          {task.priority}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700">
                          {task.assignee_name || 'Unassigned'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {task.sprint_name || 'Backlog'}
                          {task.milestone_title ? ` · ${task.milestone_title}` : ''}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono text-xs tabular-nums ${
                            isOverdue(task) ? 'text-red-600 font-semibold' : 'text-slate-600'
                          }`}
                        >
                          {task.due_date || '—'}
                          {isOverdue(task) ? ' (Overdue)' : ''}
                        </td>
                        <td className="py-3 px-5 text-right font-mono text-xs text-slate-600 tabular-nums">
                          {task.actual_hours > 0
                            ? `${task.actual_hours}/${task.estimated_hours}h`
                            : `${task.estimated_hours}h`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : hasActiveFilters && visibleTasks.length === 0 && tasks.length > 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-600">No tasks match the active search or sprint filters.</p>
          <button
            type="button"
            onClick={resetFilters}
            className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {COLUMNS.map((col) => {
            const colTasks = visibleTasks.filter((t) => t.status === col.id);
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  if (activeProject.canEdit) e.preventDefault();
                }}
                onDrop={() => {
                  if (draggedTaskId && activeProject.canEdit) {
                    handleStatusChange(draggedTaskId, col.id);
                    setDraggedTaskId(null);
                  }
                }}
                className="bg-slate-100/70 border border-slate-200 rounded-xl p-3 min-h-[420px]"
              >
                <div className="flex items-center justify-between px-1 mb-3">
                  <div className="text-xs font-semibold text-slate-700">
                    {col.label}{' '}
                    <span className="font-mono text-slate-500 ml-1 tabular-nums">{colTasks.length}</span>
                  </div>
                  {activeProject.canEdit && (
                    <button
                      onClick={() => openCreateModal(col.id)}
                      className="text-xs text-slate-500 hover:text-indigo-600 cursor-pointer"
                      aria-label={`Add task to ${col.label}`}
                    >
                      + Add
                    </button>
                  )}
                </div>

                <div className="space-y-2.5">
                  {colTasks.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">No tasks</div>
                  ) : (
                    colTasks.map((task) => {
                      const childSubtasks = subtasksByParent.get(task.id) || [];
                      const doneSubtasks = childSubtasks.filter((s) => s.status === 'done').length;
                      const incompleteDeps = (task.dependencies || []).filter((d) => d.status !== 'done');
                      return (
                        <div
                          key={task.id}
                          draggable={activeProject.canEdit}
                          onDragStart={() => setDraggedTaskId(task.id)}
                          className="bg-white border border-slate-200 rounded-lg p-3.5 hover:border-indigo-300 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                            <span className="flex items-center gap-1.5">
                              <span className="font-mono">#{task.id}</span>
                              <span aria-hidden="true">·</span>
                              <span className={`capitalize ${priorityTone(task.priority)}`}>
                                {task.priority}
                              </span>
                              {task.parent_task_id !== null && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>Subtask</span>
                                </>
                              )}
                            </span>
                            {task.is_blocked === 1 ? (
                              <span className="text-red-600 font-semibold">Blocked</span>
                            ) : incompleteDeps.length > 0 ? (
                              <span
                                title={`Blocked by ${incompleteDeps.map((d) => `#${d.id}`).join(', ')}`}
                                className="text-amber-700 font-medium inline-flex items-center gap-1"
                              >
                                <Lock className="w-3 h-3" /> Dep ({incompleteDeps.length})
                              </span>
                            ) : null}
                          </div>

                          <button
                            onClick={() => openEditModal(task)}
                            className="text-left text-sm font-medium text-slate-900 hover:text-indigo-600 block w-full cursor-pointer"
                          >
                            {task.title}
                          </button>

                          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                            <span className="truncate">
                              {task.assignee_name || 'Unassigned'}
                              {task.due_date && (
                                <>
                                  {' · '}
                                  <span
                                    className={`font-mono tabular-nums ${
                                      isOverdue(task) ? 'text-red-600 font-semibold' : ''
                                    }`}
                                  >
                                    {task.due_date}
                                  </span>
                                </>
                              )}
                            </span>
                            <span className="font-mono tabular-nums shrink-0">
                              {task.actual_hours > 0
                                ? `${task.actual_hours}/${task.estimated_hours}h`
                                : `${task.estimated_hours}h`}
                            </span>
                          </div>

                          {childSubtasks.length > 0 && (
                            <div className="mt-2 text-xs text-slate-500 tabular-nums">
                              Subtasks: {doneSubtasks}/{childSubtasks.length} done
                            </div>
                          )}

                          {/* Accessible Status Selector Fallback */}
                          {activeProject.canEdit && (
                            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                              <label className="text-[11px] text-slate-400">Move:</label>
                              <select
                                value={task.status}
                                onChange={(e) =>
                                  handleStatusChange(task.id, e.target.value as TaskStatus)
                                }
                                aria-label={`Status for ${task.title}`}
                                className="text-xs border border-slate-200 rounded px-1.5 py-0.5 bg-white text-slate-700"
                              >
                                {COLUMNS.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Task Detail Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <h2 className="text-base font-semibold text-slate-900">
                  {editingTask ? `Task #${editingTask.id} Details` : 'Create Task'}
                </h2>
                {editingTask && editingTask.parent_task_id && (
                  <button
                    type="button"
                    onClick={() => {
                      const parent = tasks.find((t) => t.id === editingTask.parent_task_id);
                      if (parent) openEditModal(parent);
                    }}
                    className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                  >
                    Open Parent #{editingTask.parent_task_id}
                  </button>
                )}
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {formError}
              </div>
            )}

            {dependencyPrompt && dependencyPrompt.fromModal && (
              <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                <div className="font-semibold">
                  Cannot mark Done yet — waiting on {dependencyPrompt.blockers.length} unfinished dependency(ies):
                </div>
                <ul className="list-disc pl-5 space-y-0.5 text-amber-800">
                  {dependencyPrompt.blockers.map((b) => (
                    <li key={b.id}>
                      #{b.id} {b.title} ({b.status.replace('_', ' ')})
                    </li>
                  ))}
                </ul>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDependencyPrompt(null)}
                    className="px-3 py-1 rounded border border-amber-300 bg-white text-amber-900 cursor-pointer"
                  >
                    Keep Open
                  </button>
                  <button
                    type="button"
                    onClick={() => submitSaveTask(true)}
                    className="px-3 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
                  >
                    Complete Anyway
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSaveTask} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  disabled={!activeProject.canEdit}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  disabled={!activeProject.canEdit}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    disabled={!activeProject.canEdit}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as TaskStatus)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Priority</label>
                  <select
                    disabled={!activeProject.canEdit}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as Priority)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Assignee</label>
                  <select
                    disabled={!activeProject.canEdit}
                    value={assigneeId}
                    onChange={(e) => setAssigneeId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">Unassigned</option>
                    {activeProject.members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    disabled={!activeProject.canEdit}
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Milestone</label>
                  <select
                    disabled={!activeProject.canEdit}
                    value={milestoneId}
                    onChange={(e) => setMilestoneId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">None</option>
                    {milestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sprint</label>
                  <select
                    disabled={!activeProject.canEdit}
                    value={sprintId}
                    onChange={(e) => setSprintId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">Backlog</option>
                    {sprints.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Est. Hours</label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    disabled={!activeProject.canEdit}
                    value={estimatedHours}
                    onChange={(e) => setEstimatedHours(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Actual Hours</label>
                  <input
                    type="number"
                    min={0}
                    step={0.25}
                    disabled={!activeProject.canEdit || !editingTask}
                    value={actualHours}
                    onChange={(e) => setActualHours(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>

              {!editingTask && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Parent Task (Optional — 1-level subtask)
                  </label>
                  <select
                    value={parentTaskId}
                    onChange={(e) => setParentTaskId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">Top-level task</option>
                    {topLevelTasks.map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        #{pt.id} {pt.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!activeProject.canEdit}
                    checked={isBlocked}
                    onChange={(e) => setIsBlocked(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Mark task as blocked
                </label>
                {isBlocked && (
                  <input
                    type="text"
                    disabled={!activeProject.canEdit}
                    value={blockerReason}
                    onChange={(e) => setBlockerReason(e.target.value)}
                    placeholder="Describe blocker dependency..."
                    className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                )}
              </div>

              {activeProject.canEdit && (
                <div className="flex items-center justify-between pt-2">
                  <div>
                    {editingTask && activeProject.canManage && (
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(editingTask.id)}
                        className="text-xs font-medium text-red-600 hover:text-red-800 flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete Task
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                    >
                      Save Task
                    </button>
                  </div>
                </div>
              )}
            </form>

            {/* Subtasks, Dependencies, Time Logs & Comments for existing task */}
            {editingTask && (
              <div className="mt-6 pt-5 border-t border-slate-200 space-y-5">
                {editingTask.parent_task_id === null && (
                  <div>
                    <h3 className="text-xs font-semibold text-slate-700 mb-2">Subtasks</h3>
                    <ul className="space-y-1.5 mb-2">
                      {(subtasksByParent.get(editingTask.id) || []).map((st) => (
                        <li key={st.id} className="flex items-center justify-between gap-2 text-xs bg-slate-50 px-3 py-2 rounded-lg">
                          <button
                            type="button"
                            disabled={!activeProject.canEdit}
                            onClick={() =>
                              handleStatusChange(st.id, st.status === 'done' ? 'todo' : 'done')
                            }
                            className="flex items-center gap-2 text-left min-w-0 cursor-pointer disabled:cursor-default"
                          >
                            <CheckCircle2
                              className={`w-3.5 h-3.5 shrink-0 ${
                                st.status === 'done' ? 'text-emerald-600' : 'text-slate-300'
                              }`}
                            />
                            <span className={st.status === 'done' ? 'line-through text-slate-400 truncate' : 'text-slate-800 truncate'}>
                              #{st.id} {st.title}
                            </span>
                          </button>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-mono text-slate-500 capitalize">
                              {st.status.replace('_', ' ')}
                            </span>
                            <button
                              type="button"
                              onClick={() => openEditModal(st)}
                              className="text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer"
                            >
                              Open
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                    {activeProject.canEdit && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newSubtaskTitle}
                          onChange={(e) => setNewSubtaskTitle(e.target.value)}
                          placeholder="Add 1-level subtask..."
                          className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        />
                        <button
                          type="button"
                          onClick={handleQuickAddSubtask}
                          className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                        >
                          Add
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Dependencies Section */}
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5" /> Dependencies (Blocked By &amp; Unlocks)
                  </h3>
                  <div className="space-y-2 mb-2">
                    {modalDeps.dependencies.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500">Blocked by:</div>
                        {modalDeps.dependencies.map((dep) => (
                          <div
                            key={dep.id}
                            className="flex items-center justify-between gap-2 text-xs bg-amber-50/70 border border-amber-200 px-3 py-1.5 rounded-lg"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                const target = tasks.find((t) => t.id === dep.id);
                                if (target) openEditModal(target);
                              }}
                              className="text-left text-slate-800 hover:text-indigo-700 truncate cursor-pointer"
                            >
                              <span className="font-mono text-slate-500 mr-1.5">#{dep.id}</span>
                              {dep.title}
                            </button>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`font-mono capitalize ${
                                  dep.status === 'done' ? 'text-emerald-700' : 'text-amber-700 font-semibold'
                                }`}
                              >
                                {dep.status.replace('_', ' ')}
                              </span>
                              {activeProject.canEdit && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDependency(dep.id)}
                                  className="text-slate-400 hover:text-red-600 cursor-pointer"
                                  aria-label={`Remove dependency #${dep.id}`}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {modalDeps.dependents.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500">Unlocks downstream tasks:</div>
                        <div className="flex flex-wrap gap-2">
                          {modalDeps.dependents.map((dn) => (
                            <button
                              key={dn.id}
                              type="button"
                              onClick={() => {
                                const target = tasks.find((t) => t.id === dn.id);
                                if (target) openEditModal(target);
                              }}
                              className="text-xs bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded text-slate-700 cursor-pointer"
                            >
                              #{dn.id} {dn.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  {activeProject.canEdit && eligibleBlockerTasks.length > 0 && (
                    <div className="flex gap-2">
                      <select
                        value={selectedDepTaskId}
                        onChange={(e) => setSelectedDepTaskId(e.target.value)}
                        aria-label="Select blocking dependency"
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="">Select upstream blocking task...</option>
                        {eligibleBlockerTasks.map((cand) => (
                          <option key={cand.id} value={cand.id}>
                            #{cand.id} {cand.title} ({cand.status.replace('_', ' ')})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleAddDependency}
                        disabled={!selectedDepTaskId}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        Add Blocker
                      </button>
                    </div>
                  )}
                </div>

                {/* Time Logs Section */}
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Time Logs ({timeLogs.length}) · Total {actualHours}h
                  </h3>
                  {timeLogs.length > 0 && (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto mb-2">
                      {timeLogs.map((tl) => (
                        <div
                          key={tl.id}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono font-semibold text-indigo-700 mr-2 tabular-nums">
                              {tl.hours}h
                            </span>
                            <span className="font-medium text-slate-900 mr-2">{tl.author_name}</span>
                            <span className="font-mono text-slate-400 mr-2">{tl.logged_date}</span>
                            {tl.note && <span className="text-slate-600">{tl.note}</span>}
                          </div>
                          {activeProject.canEdit && (
                            <button
                              type="button"
                              onClick={() => handleDeleteTimeLog(tl.id)}
                              className="text-slate-400 hover:text-red-600 shrink-0 cursor-pointer"
                              aria-label="Delete time log"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {activeProject.canEdit && (
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                      <input
                        type="number"
                        min={0.25}
                        max={24}
                        step={0.25}
                        value={logHours}
                        onChange={(e) => setLogHours(Number(e.target.value))}
                        aria-label="Hours worked"
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg tabular-nums"
                      />
                      <input
                        type="date"
                        value={logDate}
                        onChange={(e) => setLogDate(e.target.value)}
                        aria-label="Date worked"
                        className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={logNote}
                        onChange={(e) => setLogNote(e.target.value)}
                        placeholder="Work note..."
                        className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={handleLogTime}
                        className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 cursor-pointer"
                      >
                        Log Time
                      </button>
                    </div>
                  )}
                </div>

                {/* Comments Section */}
                <div>
                  <h3 className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5" /> Comments ({comments.length})
                  </h3>
                  <div className="space-y-2 max-h-36 overflow-y-auto mb-2">
                    {comments.map((c) => (
                      <div key={c.id} className="p-2.5 rounded-lg bg-slate-50 text-xs">
                        <div className="font-medium text-slate-900">
                          {c.author_name}{' '}
                          <span className="font-mono text-slate-400 font-normal ml-1">
                            {c.created_at.slice(0, 16)}
                          </span>
                        </div>
                        <p className="text-slate-700 mt-0.5">{c.body}</p>
                      </div>
                    ))}
                  </div>
                  {activeProject.canEdit && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newComment}
                        onChange={(e) => setNewComment(e.target.value)}
                        placeholder="Write an update..."
                        className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={handleAddComment}
                        className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 cursor-pointer"
                      >
                        Post
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
