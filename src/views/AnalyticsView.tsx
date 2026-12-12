import React, { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { Check, Copy, Download } from 'lucide-react';
import { apiFetch, getAuthToken } from '../lib/api';

interface AnalyticsData {
  summary: {
    totalTasks: number;
    doneTasks: number;
    completionPct: number;
    openIssues: number;
    activeMembers: number;
  };
  taskStatus: { todo: number; in_progress: number; in_review: number; done: number };
  taskPriority: { low: number; medium: number; high: number; critical: number };
  issueSeverity: { low: number; medium: number; high: number; critical: number };
  milestones: { label: string; progressPct: number }[];
  sprints: {
    label: string;
    status: string;
    progressPct: number;
    doneTasks: number;
    totalTasks: number;
  }[];
  workload: { name: string; assignedHours: number; capacityHours: number; utilizationPct: number }[];
}

export const AnalyticsView: React.FC<{
  selectedProjectId: number | null;
  projectsCount: number;
  onGoToProjects: () => void;
}> = ({ selectedProjectId, projectsCount, onGoToProjects }) => {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);

  const statusCanvas = useRef<HTMLCanvasElement | null>(null);
  const priorityCanvas = useRef<HTMLCanvasElement | null>(null);
  const workloadCanvas = useRef<HTMLCanvasElement | null>(null);
  const milestoneCanvas = useRef<HTMLCanvasElement | null>(null);
  const sprintCanvas = useRef<HTMLCanvasElement | null>(null);
  const issueCanvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (projectsCount === 0) return;
    setError(null);
    const query = selectedProjectId ? `?projectId=${selectedProjectId}` : '';
    apiFetch<AnalyticsData>(`/api/analytics${query}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load analytics.'));
  }, [selectedProjectId, projectsCount]);

  useEffect(() => {
    if (!data) return;
    const charts: Chart[] = [];

    if (statusCanvas.current) {
      charts.push(
        new Chart(statusCanvas.current, {
          type: 'doughnut',
          data: {
            labels: ['To Do', 'In Progress', 'In Review', 'Done'],
            datasets: [
              {
                data: [
                  data.taskStatus.todo,
                  data.taskStatus.in_progress,
                  data.taskStatus.in_review,
                  data.taskStatus.done,
                ],
                backgroundColor: ['#94a3b8', '#4f46e5', '#d97706', '#16a34a'],
              },
            ],
          },
          options: { responsive: true, maintainAspectRatio: false },
        })
      );
    }

    if (priorityCanvas.current) {
      charts.push(
        new Chart(priorityCanvas.current, {
          type: 'bar',
          data: {
            labels: ['Low', 'Medium', 'High', 'Critical'],
            datasets: [
              {
                label: 'Tasks',
                data: [
                  data.taskPriority.low,
                  data.taskPriority.medium,
                  data.taskPriority.high,
                  data.taskPriority.critical,
                ],
                backgroundColor: ['#94a3b8', '#4f46e5', '#d97706', '#dc2626'],
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
          },
        })
      );
    }

    if (workloadCanvas.current) {
      charts.push(
        new Chart(workloadCanvas.current, {
          type: 'bar',
          data: {
            labels: data.workload.map((w) => w.name),
            datasets: [
              {
                label: 'Assigned Open Hours',
                data: data.workload.map((w) => w.assignedHours),
                backgroundColor: '#4f46e5',
                borderRadius: 6,
              },
              {
                label: 'Weekly Capacity (h)',
                data: data.workload.map((w) => w.capacityHours),
                backgroundColor: '#cbd5e1',
                borderRadius: 6,
              },
            ],
          },
          options: { responsive: true, maintainAspectRatio: false },
        })
      );
    }

    if (milestoneCanvas.current) {
      charts.push(
        new Chart(milestoneCanvas.current, {
          type: 'bar',
          data: {
            labels: data.milestones.map((m) => m.label),
            datasets: [
              {
                label: 'Completion %',
                data: data.milestones.map((m) => m.progressPct),
                backgroundColor: '#4f46e5',
                borderRadius: 6,
              },
            ],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: { x: { max: 100 } },
            plugins: { legend: { display: false } },
          },
        })
      );
    }

    if (sprintCanvas.current) {
      charts.push(
        new Chart(sprintCanvas.current, {
          type: 'bar',
          data: {
            labels: data.sprints.map((s) => s.label),
            datasets: [
              {
                label: 'Sprint Completion %',
                data: data.sprints.map((s) => s.progressPct),
                backgroundColor: '#16a34a',
                borderRadius: 6,
              },
            ],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            scales: { x: { max: 100 } },
            plugins: { legend: { display: false } },
          },
        })
      );
    }

    if (issueCanvas.current) {
      charts.push(
        new Chart(issueCanvas.current, {
          type: 'doughnut',
          data: {
            labels: ['Low', 'Medium', 'High', 'Critical'],
            datasets: [
              {
                data: [
                  data.issueSeverity.low,
                  data.issueSeverity.medium,
                  data.issueSeverity.high,
                  data.issueSeverity.critical,
                ],
                backgroundColor: ['#94a3b8', '#4f46e5', '#d97706', '#dc2626'],
              },
            ],
          },
          options: { responsive: true, maintainAspectRatio: false },
        })
      );
    }

    return () => {
      charts.forEach((c) => c.destroy());
    };
  }, [data]);

  const handleDownloadCsv = async (type: 'tasks' | 'sprints' | 'issues' | 'workload') => {
    setError(null);
    setExporting(type);
    try {
      const token = getAuthToken();
      const headers = new Headers({ 'X-Requested-With': 'ProjectFlow' });
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const query = new URLSearchParams({ type });
      if (selectedProjectId) query.set('projectId', String(selectedProjectId));

      const res = await fetch(`/api/analytics/export?${query.toString()}`, {
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'CSV export failed.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `projectflow-${type}${selectedProjectId ? `-p${selectedProjectId}` : ''}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExporting(null);
    }
  };

  const handleCopyBrief = async () => {
    if (!data) return;
    const lines = [
      `# ProjectFlow Executive Summary (${new Date().toISOString().slice(0, 10)})`,
      `- **Scope**: ${selectedProjectId ? `Project #${selectedProjectId}` : 'All Accessible Projects'}`,
      `- **Task Completion**: ${data.summary.completionPct}% (${data.summary.doneTasks}/${data.summary.totalTasks} tasks done)`,
      `- **Open DevTrack Issues**: ${data.summary.openIssues} (Critical: ${data.issueSeverity.critical}, High: ${data.issueSeverity.high})`,
      `- **Active Contributors**: ${data.summary.activeMembers}`,
      '',
      '## Sprints',
      ...(data.sprints.length > 0
        ? data.sprints.map(
            (s) => `- ${s.label} (${s.status}): ${s.progressPct}% (${s.doneTasks}/${s.totalTasks} tasks)`
          )
        : ['- No sprints in scope']),
      '',
      '## Milestones',
      ...(data.milestones.length > 0
        ? data.milestones.map((m) => `- ${m.label}: ${m.progressPct}%`)
        : ['- No milestones in scope']),
      '',
      '## Team Workload',
      ...(data.workload.length > 0
        ? data.workload.map(
            (w) => `- ${w.name}: ${w.assignedHours}h / ${w.capacityHours}h (${w.utilizationPct}%)`
          )
        : ['- No active contributors']),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedBrief(true);
      setTimeout(() => setCopiedBrief(false), 2200);
    } catch {
      setError('Clipboard access was denied in this browser context.');
    }
  };

  if (projectsCount === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <h2 className="text-base font-semibold text-slate-900">No analytics data yet</h2>
        <p className="text-sm text-slate-500 mt-1">
          Create a project and add tasks, milestones, or DevTrack issues to populate live charts.
        </p>
        <button
          onClick={onGoToProjects}
          className="mt-4 px-4 py-2 rounded-lg bg-[#4f46e5] text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
        >
          Go to Projects
        </button>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 bg-white border border-red-200 rounded-xl text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (!data) {
    return <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-slate-900">Reports &amp; Executive Exports</div>
          <div className="text-xs text-slate-500">
            Formula-safe CSV spreadsheets and copyable Markdown status briefs scoped to your current filter
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['tasks', 'sprints', 'issues', 'workload'] as const).map((t) => (
            <button
              key={t}
              type="button"
              disabled={exporting !== null}
              onClick={() => handleDownloadCsv(t)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700 capitalize flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting === t ? 'Exporting...' : `${t} CSV`}
            </button>
          ))}
          <button
            type="button"
            onClick={handleCopyBrief}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {copiedBrief ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedBrief ? 'Copied Brief' : 'Copy Executive Brief'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Task Completion</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {data.summary.completionPct}%
          </div>
          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {data.summary.doneTasks}/{data.summary.totalTasks} tasks complete
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Tracked Tasks</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {data.summary.totalTasks}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Across selected scope</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Open DevTrack Issues</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {data.summary.openIssues}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Bugs &amp; feature requests</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Active Team Members</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {data.summary.activeMembers}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Capacity contributors</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Task Status Breakdown</h2>
          <div className="h-56">
            <canvas ref={statusCanvas} />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Task Priority Distribution</h2>
          <div className="h-56">
            <canvas ref={priorityCanvas} />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Open DevTrack Severity</h2>
          <div className="h-56">
            <canvas ref={issueCanvas} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">
            Team Workload vs. Weekly Capacity
          </h2>
          <div className="h-64">
            <canvas ref={workloadCanvas} />
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Milestone Completion (%)</h2>
          <div className="h-64">
            {data.milestones.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No milestones in scope
              </div>
            ) : (
              <canvas ref={milestoneCanvas} />
            )}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-4">Sprint Completion (%)</h2>
          <div className="h-64">
            {data.sprints.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-400">
                No sprints in scope
              </div>
            ) : (
              <canvas ref={sprintCanvas} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
