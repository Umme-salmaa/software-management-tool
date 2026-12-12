import React, { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { NavSection } from '../types';

interface DashboardData {
  kpis: {
    activeProjects: number;
    openTasks: number;
    overdueTasks: number;
    openIssues: number;
  };
  projectHealth: {
    id: number;
    code: string;
    name: string;
    status: string;
    end_date: string;
    owner_name: string;
    progressPct: number;
    totalTasks: number;
    doneTasks: number;
    healthScore: number;
    healthBand: 'Healthy' | 'At Risk' | 'Critical';
    overdueCount: number;
  }[];
  openAssignedTasks: {
    id: number;
    project_id: number;
    title: string;
    status: string;
    priority: string;
    due_date: string | null;
    is_blocked: number;
    project_code: string;
  }[];
  personalTasks: {
    id: number;
    title: string;
    priority: string;
    due_date: string | null;
  }[];
  upcomingMilestones: {
    id: number;
    project_id: number;
    title: string;
    due_date: string;
    project_code: string;
    progressPct: number;
  }[];
  recentActivity: {
    id: number;
    actor_name: string;
    project_code: string | null;
    summary: string;
    created_at: string;
  }[];
}

interface DashboardViewProps {
  onNavigate: (section: NavSection, projectId?: number) => void;
  onOpenTask?: (projectId: number, taskId: number) => void;
  refreshTrigger: number;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigate,
  onOpenTask,
  refreshTrigger,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTrigger]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 bg-white border border-red-200 rounded-xl text-sm text-red-700">
        {error || 'Dashboard data unavailable.'}
      </div>
    );
  }

  const healthColor = (band: string) => {
    if (band === 'Healthy') return 'text-emerald-700';
    if (band === 'At Risk') return 'text-amber-700';
    return 'text-red-700';
  };

  return (
    <div className="space-y-6">
      {/* 4 KPI Strip — Clickable drill-downs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-indigo-300 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500">Active Projects</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {data.kpis.activeProjects}
          </div>
          <div className="mt-1 text-xs text-slate-500">Currently in execution</div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('kanban')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-indigo-300 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500">Open Project Tasks</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {data.kpis.openTasks}
          </div>
          <div className="mt-1 text-xs text-slate-500">Across accessible boards</div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('deadline-iq')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-indigo-300 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500">Overdue Tasks</div>
          <div
            className={`mt-2 text-2xl font-bold tabular-nums ${
              data.kpis.overdueTasks > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {data.kpis.overdueTasks}
          </div>
          <div className="mt-1 text-xs text-slate-500">Flagged by DeadlineIQ</div>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('devtrack')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-indigo-300 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500">Open DevTrack Issues</div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
            {data.kpis.openIssues}
          </div>
          <div className="mt-1 text-xs text-slate-500">Unresolved bugs &amp; features</div>
        </button>
      </div>

      {/* Main Split: Project Health + My Day Focus */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Project Health &amp; Progress</h2>
              <p className="text-xs text-slate-500">
                Real-time completion paired with DeadlineIQ risk scoring
              </p>
            </div>
            <button
              onClick={() => onNavigate('projects')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {data.projectHealth.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600 mb-3">No projects have been created yet.</p>
              <button
                onClick={() => onNavigate('projects')}
                className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
              >
                Create First Project
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-3 px-6">Project</th>
                    <th className="py-3 px-4">Progress</th>
                    <th className="py-3 px-4">DeadlineIQ</th>
                    <th className="py-3 px-4 text-right">Target Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {data.projectHealth.map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => onNavigate('kanban', p.id)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-slate-900">{p.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                          <span className="font-mono">{p.code}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{p.status.replace('_', ' ')}</span>
                          <span aria-hidden="true">·</span>
                          <span>Lead: {p.owner_name}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 w-44">
                        <div className="flex items-center justify-between text-xs mb-1 tabular-nums">
                          <span className="font-medium text-slate-700">{p.progressPct}%</span>
                          <span className="text-slate-500">
                            {p.doneTasks}/{p.totalTasks} tasks
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 rounded-full"
                            style={{ width: `${p.progressPct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className={`text-xs font-semibold tabular-nums ${healthColor(p.healthBand)}`}>
                          {p.healthBand} ({p.healthScore}/100)
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {p.overdueCount} overdue
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {p.end_date}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* My Day Snapshot */}
        <div className="bg-white border border-slate-200 rounded-xl flex flex-col">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">My Day Focus</h2>
              <p className="text-xs text-slate-500">Assigned tasks &amp; private to-dos</p>
            </div>
            <button
              onClick={() => onNavigate('my-day')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              Open workspace
            </button>
          </div>
          <div className="p-5 space-y-5 flex-1">
            <div>
              <div className="text-xs font-medium text-slate-500 mb-2">Assigned Project Tasks</div>
              {data.openAssignedTasks.length === 0 ? (
                <p className="text-xs text-slate-500">No open project tasks assigned to you.</p>
              ) : (
                <ul className="space-y-2">
                  {data.openAssignedTasks.slice(0, 5).map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenTask ? onOpenTask(t.project_id, t.id) : onNavigate('kanban', t.project_id)
                        }
                        className="w-full text-left flex items-start justify-between gap-2 text-sm rounded-lg p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 truncate">{t.title}</div>
                          <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <span className="font-mono">{t.project_code}</span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{t.priority}</span>
                            {t.is_blocked === 1 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-red-600 font-medium">Blocked</span>
                              </>
                            )}
                          </div>
                        </div>
                        <span className="font-mono text-xs text-slate-500 shrink-0 tabular-nums">
                          {t.due_date || '—'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100">
              <div className="text-xs font-medium text-slate-500 mb-2">Private Personal To-Dos</div>
              {data.personalTasks.length === 0 ? (
                <p className="text-xs text-slate-500">No private personal tasks pending.</p>
              ) : (
                <ul className="space-y-1.5">
                  {data.personalTasks.slice(0, 4).map((pt) => (
                    <li key={pt.id}>
                      <button
                        type="button"
                        onClick={() => onNavigate('my-day')}
                        className="w-full flex items-center justify-between gap-2 text-sm rounded-lg p-1 -mx-1 hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-2 min-w-0 text-slate-700">
                          <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{pt.title}</span>
                        </span>
                        <span className="font-mono text-xs text-slate-400 shrink-0 tabular-nums">
                          {pt.due_date || '—'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: Milestones + Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Upcoming Milestones</h2>
            <button
              onClick={() => onNavigate('milestones')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              Timeline
            </button>
          </div>
          {data.upcomingMilestones.length === 0 ? (
            <p className="text-sm text-slate-500">No upcoming milestones.</p>
          ) : (
            <div className="space-y-4">
              {data.upcomingMilestones.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onNavigate('milestones', m.project_id)}
                  className="w-full text-left block rounded-lg p-1.5 -mx-1.5 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="font-medium text-slate-800 truncate">
                      <span className="font-mono text-xs text-slate-500 mr-2">{m.project_code}</span>
                      {m.title}
                    </span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                      {m.due_date} · {m.progressPct}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full"
                      style={{ width: `${m.progressPct}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Recent Audit Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
            >
              View full log
            </button>
          </div>
          {data.recentActivity.length === 0 ? (
            <p className="text-sm text-slate-500">No activity recorded yet.</p>
          ) : (
            <ul className="space-y-3">
              {data.recentActivity.map((a) => (
                <li key={a.id} className="flex items-start gap-3 text-sm">
                  <Clock className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-slate-800">{a.summary}</div>
                    <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                      <span>{a.actor_name}</span>
                      {a.project_code && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{a.project_code}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{a.created_at.slice(0, 16)}</span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
