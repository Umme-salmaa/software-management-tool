import React, { useCallback, useEffect, useState } from 'react';
import {
  BellPlus,
  CheckCircle2,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
} from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api';
import type { NotificationItem, Priority, TaskItem, TaskStatus } from '../types';

interface MyDayResponse {
  assignedProjectTasks: TaskItem[];
  personalTasks: TaskItem[];
  reminders: NotificationItem[];
}

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':');
}

export const MyDayView: React.FC<{
  onWorkspaceChanged: () => void;
  onOpenTask?: (projectId: number, taskId: number) => void;
}> = ({ onWorkspaceChanged, onOpenTask }) => {
  const [data, setData] = useState<MyDayResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [remTitle, setRemTitle] = useState('');
  const [remDue, setRemDue] = useState('');

  // Focus Session Timer
  const [focusTaskKey, setFocusTaskKey] = useState<string>('');
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [focusNote, setFocusNote] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<MyDayResponse>('/api/my-day');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load My Day workspace.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const handleAddPersonal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setError(null);
    try {
      await apiFetch('/api/personal-tasks', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), priority, dueDate: dueDate || null }),
      });
      setTitle('');
      setDueDate('');
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create personal task.');
    }
  };

  const handleTaskStatusChange = async (
    task: TaskItem,
    nextStatus: TaskStatus,
    forceComplete = false
  ) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/tasks/${task.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, force: forceComplete }),
      });
      await load();
      onWorkspaceChanged();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && Array.isArray(err.data.incompleteDependencies)) {
        const blockers = err.data.incompleteDependencies as { id: number; title: string }[];
        setError(
          `Task #${task.id} is blocked by ${blockers.map((b) => `#${b.id} ${b.title}`).join(', ')}. Open the task on Kanban to override or finish blockers first.`
        );
        return;
      }
      setError(err instanceof Error ? err.message : 'Could not update task status.');
    }
  };

  const handleTogglePersonal = async (task: TaskItem) => {
    const nextStatus: TaskStatus = task.status === 'done' ? 'todo' : 'done';
    await handleTaskStatusChange(task, nextStatus);
  };

  const handleDeletePersonal = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete personal task.');
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    setError(null);
    try {
      await apiFetch('/api/reminders', {
        method: 'POST',
        body: JSON.stringify({ title: remTitle.trim(), dueAt: remDue || null }),
      });
      setRemTitle('');
      setRemDue('');
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not schedule reminder.');
    }
  };

  const handleAckReminder = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not acknowledge reminder.');
    }
  };

  const handleLogFocusSession = async () => {
    if (!data || !focusTaskKey) return;
    setError(null);
    setNotice(null);
    const [kind, rawId] = focusTaskKey.split(':');
    const id = Number(rawId);
    const computedHours = Math.max(0.25, Number((elapsedSeconds / 3600).toFixed(2)));

    try {
      if (kind === 'project') {
        const task = data.assignedProjectTasks.find((t) => t.id === id);
        await apiFetch(`/api/tasks/${id}/time-logs`, {
          method: 'POST',
          body: JSON.stringify({
            hours: computedHours,
            loggedDate: new Date().toISOString().slice(0, 10),
            note: focusNote.trim() || `Focus session (${formatDuration(elapsedSeconds)})`,
          }),
        });
        setNotice(
          `Logged ${computedHours}h focus session on "${task?.title || `Task #${id}`}".`
        );
      } else {
        await apiFetch(`/api/tasks/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'done' }),
        });
        setNotice('Completed private personal task from focus session.');
      }
      setTimerRunning(false);
      setElapsedSeconds(0);
      setFocusNote('');
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log focus session.');
    }
  };

  if (!data) {
    return error ? (
      <div className="p-6 bg-white border border-red-200 rounded-xl text-sm text-red-700">{error}</div>
    ) : (
      <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
    );
  }

  const openPersonalCount = data.personalTasks.filter((t) => t.status !== 'done').length;
  const activeRemindersCount = data.reminders.filter((r) => r.is_read === 0).length;

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-medium text-red-800 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-800 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-emerald-900 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Focus Session Timer Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <Timer className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Focus Session Timer</h2>
            <p className="text-xs text-slate-500">
              Time a work block and log hours straight into project task time logs
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={focusTaskKey}
            onChange={(e) => setFocusTaskKey(e.target.value)}
            aria-label="Select task for focus timer"
            className="text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white text-slate-700 max-w-[240px]"
          >
            <option value="">Choose task to focus on...</option>
            {data.assignedProjectTasks.length > 0 && (
              <optgroup label="Assigned Project Tasks">
                {data.assignedProjectTasks.map((t) => (
                  <option key={`p-${t.id}`} value={`project:${t.id}`}>
                    [{t.project_code}] #{t.id} {t.title}
                  </option>
                ))}
              </optgroup>
            )}
            {data.personalTasks.filter((t) => t.status !== 'done').length > 0 && (
              <optgroup label="Private Personal To-Dos">
                {data.personalTasks
                  .filter((t) => t.status !== 'done')
                  .map((pt) => (
                    <option key={`pt-${pt.id}`} value={`personal:${pt.id}`}>
                      [Private] {pt.title}
                    </option>
                  ))}
              </optgroup>
            )}
          </select>

          <input
            type="text"
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            placeholder="Session note (optional)"
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg w-44"
          />

          <div className="font-mono text-base font-bold text-slate-900 tabular-nums px-2">
            {formatDuration(elapsedSeconds)}
          </div>

          <button
            type="button"
            onClick={() => setTimerRunning((prev) => !prev)}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {timerRunning ? 'Pause' : 'Start'}
          </button>

          <button
            type="button"
            onClick={() => {
              setTimerRunning(false);
              setElapsedSeconds(0);
            }}
            aria-label="Reset focus timer"
            className="p-2 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={!focusTaskKey}
            onClick={handleLogFocusSession}
            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            Log Session
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Assigned Project Tasks</div>
          <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
            {data.assignedProjectTasks.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Private To-Dos Pending</div>
          <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{openPersonalCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">Active Personal Reminders</div>
          <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{activeRemindersCount}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Assigned Project Tasks */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900">Assigned Project Tasks</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Synced directly from your active project boards
          </p>

          {data.assignedProjectTasks.length === 0 ? (
            <p className="text-sm text-slate-500">All assigned project tasks are complete.</p>
          ) : (
            <ul className="space-y-3">
              {data.assignedProjectTasks.map((t) => (
                <li key={t.id} className="p-3 border border-slate-200 rounded-lg flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <span className="font-mono text-indigo-600">{t.project_code}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{t.priority}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (t.project_id) onOpenTask?.(t.project_id, t.id);
                      }}
                      className="text-sm font-medium text-slate-900 hover:text-indigo-600 text-left mt-0.5 cursor-pointer"
                    >
                      {t.title}
                    </button>
                    <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                      Due: {t.due_date || 'No date'} · {t.actual_hours}/{t.estimated_hours}h
                    </div>
                  </div>
                  <select
                    value={t.status}
                    onChange={(e) => handleTaskStatusChange(t, e.target.value as TaskStatus)}
                    aria-label={`Status for ${t.title}`}
                    className="text-xs border border-slate-200 rounded px-2 py-1 bg-white text-slate-700 shrink-0"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="in_review">In Review</option>
                    <option value="done">Done</option>
                  </select>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Strictly Private Personal To-Dos */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Private Personal To-Dos</h2>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                <Lock className="w-3 h-3" /> Visible only to you · Excluded from team workload
              </p>
            </div>
          </div>

          <form onSubmit={handleAddPersonal} className="space-y-2">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Add private personal task..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex gap-2">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
          </form>

          <ul className="divide-y divide-slate-100">
            {data.personalTasks.length === 0 ? (
              <li className="py-4 text-sm text-slate-500">No personal to-dos yet.</li>
            ) : (
              data.personalTasks.map((pt) => (
                <li key={pt.id} className="py-2.5 flex items-center justify-between gap-2">
                  <button
                    onClick={() => handleTogglePersonal(pt)}
                    className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                  >
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        pt.status === 'done' ? 'text-emerald-600' : 'text-slate-300'
                      }`}
                    />
                    <div className="min-w-0">
                      <div
                        className={`text-sm truncate ${
                          pt.status === 'done' ? 'line-through text-slate-400' : 'text-slate-900'
                        }`}
                      >
                        {pt.title}
                      </div>
                      <div className="text-xs text-slate-400 font-mono tabular-nums">
                        {pt.priority} {pt.due_date ? `· ${pt.due_date}` : ''}
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => handleDeletePersonal(pt.id)}
                    className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Delete personal task"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>

        {/* Personal Deadline Reminders */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Personal Reminders</h2>
            <p className="text-xs text-slate-500 mt-0.5">Scheduled reminders synced with Alerts drawer</p>
          </div>

          <form onSubmit={handleAddReminder} className="space-y-2">
            <input
              type="text"
              required
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder="Reminder note..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex gap-2">
              <input
                type="date"
                value={remDue}
                onChange={(e) => setRemDue(e.target.value)}
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <BellPlus className="w-3.5 h-3.5" /> Schedule
              </button>
            </div>
          </form>

          <ul className="space-y-2.5">
            {data.reminders.length === 0 ? (
              <li className="text-sm text-slate-500">No reminders scheduled.</li>
            ) : (
              data.reminders.map((r) => (
                <li key={r.id} className="p-3 border border-slate-200 rounded-lg text-sm flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className={r.is_read ? 'text-slate-400 line-through' : 'font-medium text-slate-900'}>
                      {r.title}
                    </div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {r.due_at ? `Remind on ${r.due_at}` : 'General reminder'} · {r.is_read ? 'Acknowledged' : 'Active'}
                    </div>
                  </div>
                  {!r.is_read && (
                    <button
                      type="button"
                      onClick={() => handleAckReminder(r.id)}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                    >
                      Acknowledge
                    </button>
                  )}
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </div>
  );
};
