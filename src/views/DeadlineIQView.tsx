import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, GitBranch, RefreshCw } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { DeadlineIQReport, NavSection, RebalanceSuggestion } from '../types';

interface DeadlineIQViewProps {
  selectedProjectId: number | null;
  onWorkspaceChanged: () => void;
  onNavigate: (section: NavSection, projectId?: number) => void;
  onOpenTask?: (projectId: number, taskId: number) => void;
}

export const DeadlineIQView: React.FC<DeadlineIQViewProps> = ({
  selectedProjectId,
  onWorkspaceChanged,
  onNavigate,
  onOpenTask,
}) => {
  const [reports, setReports] = useState<DeadlineIQReport[]>([]);
  const [rebalanceSuggestions, setRebalanceSuggestions] = useState<RebalanceSuggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [applyingTaskId, setApplyingTaskId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        reports: DeadlineIQReport[];
        rebalanceSuggestions?: RebalanceSuggestion[];
      }>('/api/deadline-iq');
      setReports(res.reports);
      setRebalanceSuggestions(res.rebalanceSuggestions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load DeadlineIQ reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSyncAlerts = async () => {
    setError(null);
    try {
      const res = await apiFetch<{ created: number }>('/api/deadline-iq/sync-alerts', {
        method: 'POST',
      });
      setSyncMessage(
        res.created > 0
          ? `Generated ${res.created} new deadline alert(s) in your Alerts drawer.`
          : 'All deadline alerts are already up to date.'
      );
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sync deadline alerts.');
    }
  };

  const handleApplyRebalance = async (s: RebalanceSuggestion) => {
    setError(null);
    setSyncMessage(null);
    setApplyingTaskId(s.taskId);
    try {
      await apiFetch('/api/deadline-iq/apply-rebalance', {
        method: 'POST',
        body: JSON.stringify({
          taskId: s.taskId,
          assigneeId: s.suggestedAssigneeId,
        }),
      });
      setSyncMessage(
        `Reassigned "${s.taskTitle}" (${s.projectCode}) to ${s.suggestedAssigneeName}.`
      );
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply workload rebalance.');
    } finally {
      setApplyingTaskId(null);
    }
  };

  if (loading) {
    return <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  const visibleReports = selectedProjectId
    ? reports.filter((r) => r.projectId === selectedProjectId)
    : reports;

  const visibleSuggestions = selectedProjectId
    ? rebalanceSuggestions.filter((s) => s.projectId === selectedProjectId)
    : rebalanceSuggestions;

  const openTaskOrBoard = (projectId: number, taskId: number) => {
    if (onOpenTask) {
      onOpenTask(projectId, taskId);
    } else {
      onNavigate('kanban', projectId);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Deterministic 0–100 health scoring across overdue work, 48h deadlines, dependency cascades, blockers, and critical DevTrack bugs.
        </p>
        <button
          onClick={handleSyncAlerts}
          className="px-4 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-sm font-medium text-slate-700 flex items-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" /> Sync Deadline Alerts
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}

      {syncMessage && (
        <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-lg text-sm text-indigo-800">
          {syncMessage}
        </div>
      )}

      {visibleSuggestions.length > 0 && (
        <div className="bg-white border border-indigo-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-indigo-600" />
                Smart Workload Rebalance Advisor ({visibleSuggestions.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Skill-aware reassignment recommendations to relieve overloaded contributors and cover unassigned urgent work
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {visibleSuggestions.map((s) => (
              <div
                key={`${s.projectId}-${s.taskId}`}
                className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-indigo-600">{s.projectCode}</span>
                    <span className="capitalize text-slate-500">{s.priority}</span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono tabular-nums text-slate-600">{s.estimatedHours}h</span>
                    {s.matchedSkills.length > 0 && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="text-emerald-700 font-medium">
                          Matched skills: {s.matchedSkills.join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openTaskOrBoard(s.projectId, s.taskId)}
                    className="text-sm font-semibold text-slate-900 hover:text-indigo-600 text-left cursor-pointer"
                  >
                    {s.taskTitle}
                  </button>
                  <div className="text-xs text-slate-600">
                    {s.currentAssigneeName ? (
                      <span>
                        Move from <strong>{s.currentAssigneeName}</strong> ({s.currentUtilizationPct}% load) to{' '}
                      </span>
                    ) : (
                      <span>Assign unassigned task to </span>
                    )}
                    <strong className="text-indigo-700">{s.suggestedAssigneeName}</strong> (
                    <span className="tabular-nums">{s.targetUtilizationPct}%</span> load) — {s.reason}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={applyingTaskId === s.taskId}
                  onClick={() => handleApplyRebalance(s)}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {applyingTaskId === s.taskId ? 'Applying...' : 'Apply Rebalance'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {visibleReports.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-600">No projects available to monitor in the current filter.</p>
          <button
            onClick={() => onNavigate('projects')}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
          >
            Go to Projects
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {visibleReports.map((r) => {
            const bandClass =
              r.healthBand === 'Healthy'
                ? 'text-emerald-700'
                : r.healthBand === 'At Risk'
                ? 'text-amber-700'
                : 'text-red-700';

            const depRisks = r.dependencyRisks || [];

            return (
              <div key={r.projectId} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
                  <div>
                    <div className="text-xs text-slate-500">
                      <span className="font-mono text-indigo-600">{r.projectCode}</span> · Target End:{' '}
                      <span className="font-mono tabular-nums">{r.endDate}</span> · Completion:{' '}
                      <span className="tabular-nums">{r.progressPct}%</span>
                    </div>
                    <h2 className="text-lg font-semibold text-slate-900 mt-0.5">{r.projectName}</h2>
                  </div>
                  <div className="flex items-center gap-5">
                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => onNavigate('milestones', r.projectId)}
                        className="text-slate-600 hover:text-indigo-600 whitespace-nowrap cursor-pointer"
                      >
                        Milestones
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('kanban', r.projectId)}
                        className="text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                      >
                        Open Board
                      </button>
                    </div>
                    <div className="text-right">
                      <div className={`text-xl font-bold tabular-nums ${bandClass}`}>
                        {r.healthScore}/100
                      </div>
                      <div className={`text-xs font-semibold ${bandClass}`}>{r.healthBand}</div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 text-sm">
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-xs font-semibold text-slate-700 mb-2 tabular-nums">
                      Overdue Tasks ({r.overdueTasks.length})
                    </div>
                    {r.overdueTasks.length === 0 ? (
                      <p className="text-xs text-slate-500">None</p>
                    ) : (
                      <ul className="space-y-2 text-xs">
                        {r.overdueTasks.map((t) => (
                          <li key={t.id} className="flex justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openTaskOrBoard(r.projectId, t.id)}
                              className="text-slate-800 hover:text-indigo-600 text-left cursor-pointer"
                            >
                              {t.title}
                            </button>
                            <span className="text-red-600 font-mono shrink-0 tabular-nums">
                              +{t.daysOverdue}d
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-xs font-semibold text-slate-700 mb-2 tabular-nums">
                      Due Within 48h ({r.upcomingTasks.length})
                    </div>
                    {r.upcomingTasks.length === 0 ? (
                      <p className="text-xs text-slate-500">None</p>
                    ) : (
                      <ul className="space-y-2 text-xs">
                        {r.upcomingTasks.map((t) => (
                          <li key={t.id} className="flex justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openTaskOrBoard(r.projectId, t.id)}
                              className="text-slate-800 hover:text-indigo-600 text-left cursor-pointer"
                            >
                              {t.title}
                            </button>
                            <span className="text-amber-700 font-mono shrink-0 tabular-nums">
                              {t.dueDate}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg">
                    <div className="text-xs font-semibold text-slate-700 mb-2 tabular-nums">
                      Blocked &amp; Unassigned Urgent ({r.blockedTasks.length + r.unassignedUrgentTasks.length})
                    </div>
                    {r.blockedTasks.length === 0 && r.unassignedUrgentTasks.length === 0 ? (
                      <p className="text-xs text-slate-500">None</p>
                    ) : (
                      <ul className="space-y-2 text-xs">
                        {r.blockedTasks.map((b) => (
                          <li key={`b-${b.id}`}>
                            <button
                              type="button"
                              onClick={() => openTaskOrBoard(r.projectId, b.id)}
                              className="font-medium text-red-700 hover:underline text-left cursor-pointer"
                            >
                              Blocked: {b.title}
                            </button>
                            <div className="text-slate-500">{b.blockerReason}</div>
                          </li>
                        ))}
                        {r.unassignedUrgentTasks.map((u) => (
                          <li key={`u-${u.id}`}>
                            <button
                              type="button"
                              onClick={() => openTaskOrBoard(r.projectId, u.id)}
                              className="text-amber-800 hover:underline text-left cursor-pointer"
                            >
                              Unassigned ({u.priority}): {u.title}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {depRisks.length > 0 && (
                  <div className="p-4 border border-amber-200 bg-amber-50/50 rounded-lg text-xs space-y-2">
                    <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5" />
                      Dependency Cascade Risks ({depRisks.length})
                    </div>
                    <div className="space-y-2">
                      {depRisks.map((dr) => (
                        <div key={dr.upstreamTaskId} className="text-amber-900">
                          <button
                            type="button"
                            onClick={() => openTaskOrBoard(r.projectId, dr.upstreamTaskId)}
                            className="font-semibold hover:underline cursor-pointer"
                          >
                            {dr.upstreamTitle}
                          </button>{' '}
                          <span className="text-amber-800">
                            ({dr.upstreamStatus.replace('_', ' ')}
                            {dr.upstreamDueDate ? ` · due ${dr.upstreamDueDate}` : ''}) blocks{' '}
                            <strong className="tabular-nums">{dr.downstreamCount}</strong> downstream task(s):{' '}
                            {dr.downstreamTitles.join(', ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(r.overdueMilestones.length > 0 || r.criticalOpenIssues.length > 0) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
                    {r.overdueMilestones.length > 0 && (
                      <div className="p-3 border border-red-200 bg-red-50/50 rounded-lg">
                        <div className="font-semibold text-red-800 mb-1">Overdue Milestones</div>
                        {r.overdueMilestones.map((m) => (
                          <div key={m.id} className="text-red-700 tabular-nums">
                            {m.title} (due {m.dueDate} · {m.progressPct}%)
                          </div>
                        ))}
                      </div>
                    )}
                    {r.criticalOpenIssues.length > 0 && (
                      <div className="p-3 border border-amber-200 bg-amber-50/50 rounded-lg">
                        <div className="font-semibold text-amber-900 mb-1">
                          High/Critical DevTrack Issues
                        </div>
                        {r.criticalOpenIssues.map((i) => (
                          <div key={i.id} className="text-amber-800">
                            [{i.severity.toUpperCase()}] {i.title} ({i.status})
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
