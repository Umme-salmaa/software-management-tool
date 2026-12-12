import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ActivityLogItem, NavSection, Project } from '../types';

interface ActivityViewProps {
  projects: Project[];
  selectedProjectId: number | null;
  onNavigate: (section: NavSection, projectId?: number) => void;
  onOpenTask: (projectId: number, taskId: number) => void;
}

export const ActivityView: React.FC<ActivityViewProps> = ({
  projects,
  selectedProjectId,
  onNavigate,
  onOpenTask,
}) => {
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState<string>(
    selectedProjectId ? String(selectedProjectId) : 'all'
  );
  const [entityFilter, setEntityFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  useEffect(() => {
    if (selectedProjectId !== null) {
      setProjectFilter(String(selectedProjectId));
    }
  }, [selectedProjectId]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (projectFilter !== 'all') params.set('projectId', projectFilter);
      if (entityFilter !== 'all') params.set('entityType', entityFilter);
      if (search.trim()) params.set('search', search.trim());
      params.set('limit', '120');
      const res = await apiFetch<{ logs: ActivityLogItem[] }>(`/api/activity?${params.toString()}`);
      setLogs(res.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit activity log.');
    } finally {
      setLoading(false);
    }
  }, [projectFilter, entityFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      load();
    }, 150);
    return () => clearTimeout(t);
  }, [load]);

  const handleOpenEntity = (item: ActivityLogItem) => {
    if (!item.project_id) return;
    if (item.entity_type === 'task' && item.entity_id) {
      onOpenTask(item.project_id, item.entity_id);
    } else if (item.entity_type === 'issue') {
      onNavigate('devtrack', item.project_id);
    } else if (item.entity_type === 'milestone' || item.entity_type === 'sprint') {
      onNavigate('milestones', item.project_id);
    } else if (item.entity_type === 'ai_plan') {
      onNavigate('ai-planner', item.project_id);
    } else {
      onNavigate('kanban', item.project_id);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search actor, action, or summary..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 w-64 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter activity by project"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="all">All Accessible Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>

          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            aria-label="Filter activity by entity type"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="all">All Entities</option>
            <option value="task">Tasks</option>
            <option value="project">Projects</option>
            <option value="sprint">Sprints</option>
            <option value="milestone">Milestones</option>
            <option value="issue">DevTrack Issues</option>
            <option value="ai_plan">AI Plans</option>
            <option value="user">Users</option>
          </select>
        </div>

        <div className="text-xs text-slate-500 font-mono tabular-nums">
          Showing {logs.length} audit event(s)
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No audit events match the active filters.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {logs.map((item) => (
              <li key={item.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70">
                <div className="flex items-start gap-3 min-w-0">
                  <Clock className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm text-slate-900">{item.summary}</div>
                    <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-700">{item.actor_name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{item.action}</span>
                      {item.project_code && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-indigo-600">{item.project_code}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{item.created_at.slice(0, 16)}</span>
                    </div>
                  </div>
                </div>

                {item.project_id && (
                  <button
                    type="button"
                    onClick={() => handleOpenEntity(item)}
                    className="text-xs font-medium text-indigo-600 hover:underline shrink-0 cursor-pointer"
                  >
                    Open {item.entity_type.replace('_', ' ')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
