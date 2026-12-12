import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Plus, Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { IssueItem, Milestone, Priority, Project, Sprint } from '../types';

interface DevTrackViewProps {
  projects: Project[];
  selectedProjectId: number | null;
  onWorkspaceChanged: () => void;
  onGoToProjects: () => void;
  onOpenTask?: (projectId: number, taskId: number) => void;
}

export const DevTrackView: React.FC<DevTrackViewProps> = ({
  projects,
  selectedProjectId,
  onWorkspaceChanged,
  onGoToProjects,
  onOpenTask,
}) => {
  const [issues, setIssues] = useState<IssueItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'bug' | 'feature'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [activeIssue, setActiveIssue] = useState<IssueItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Convert-to-task modal state
  const [convertIssue, setConvertIssue] = useState<IssueItem | null>(null);
  const [convertSprints, setConvertSprints] = useState<Sprint[]>([]);
  const [convertMilestones, setConvertMilestones] = useState<Milestone[]>([]);
  const [convertSprintId, setConvertSprintId] = useState<string>('');
  const [convertMilestoneId, setConvertMilestoneId] = useState<string>('');
  const [convertAssigneeId, setConvertAssigneeId] = useState<string>('');
  const [convertDueDate, setConvertDueDate] = useState<string>('');
  const [convertHours, setConvertHours] = useState<number>(6);

  // New issue form
  const [projectId, setProjectId] = useState<number>(selectedProjectId || projects[0]?.id || 0);
  const [issueType, setIssueType] = useState<'bug' | 'feature'>('bug');
  const [title, setTitle] = useState('');
  const [severity, setSeverity] = useState<Priority>('medium');
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState('');
  const [environment, setEnvironment] = useState('');
  const [expected, setExpected] = useState('');
  const [actual, setActual] = useState('');

  const load = useCallback(async () => {
    setError(null);
    try {
      const query = selectedProjectId ? `?projectId=${selectedProjectId}` : '';
      const res = await apiFetch<{ issues: IssueItem[] }>(`/api/issues${query}`);
      setIssues(res.issues);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load issues.');
    }
  }, [selectedProjectId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (selectedProjectId) {
      setProjectId(selectedProjectId);
    } else if (projects.length > 0 && !projects.some((p) => p.id === projectId)) {
      setProjectId(projects[0].id);
    }
  }, [selectedProjectId, projects, projectId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (convertIssue) setConvertIssue(null);
        else if (activeIssue) setActiveIssue(null);
        else if (createOpen) setCreateOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [convertIssue, activeIssue, createOpen]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/issues', {
        method: 'POST',
        body: JSON.stringify({
          projectId: projectId || projects[0]?.id,
          issueType,
          title,
          severity,
          description,
          stepsToReproduce: steps,
          environment,
          expectedBehavior: expected,
          actualBehavior: actual,
        }),
      });
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setSteps('');
      setExpected('');
      setActual('');
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log issue.');
    }
  };

  const handleUpdateIssue = async (
    issue: IssueItem,
    nextStatus: IssueItem['status'],
    nextAssigneeId: number | null
  ) => {
    setError(null);
    try {
      await apiFetch(`/api/issues/${issue.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus, assignedTo: nextAssigneeId }),
      });
      await load();
      setActiveIssue(null);
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update denied.');
    }
  };

  const openConvertModal = async (issue: IssueItem) => {
    setError(null);
    setConvertIssue(issue);
    setConvertAssigneeId(issue.assigned_to ? String(issue.assigned_to) : '');
    setConvertDueDate('');
    setConvertHours(6);
    setConvertSprintId('');
    setConvertMilestoneId('');
    try {
      const [sRes, mRes] = await Promise.all([
        apiFetch<{ sprints: Sprint[] }>(`/api/projects/${issue.project_id}/sprints`),
        apiFetch<{ milestones: Milestone[] }>(`/api/projects/${issue.project_id}/milestones`),
      ]);
      setConvertSprints(sRes.sprints);
      setConvertMilestones(mRes.milestones);
      const activeSprint = sRes.sprints.find((s) => s.status === 'active');
      if (activeSprint) setConvertSprintId(String(activeSprint.id));
    } catch {
      setConvertSprints([]);
      setConvertMilestones([]);
    }
  };

  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertIssue) return;
    setError(null);
    try {
      await apiFetch(`/api/issues/${convertIssue.id}/convert-to-task`, {
        method: 'POST',
        body: JSON.stringify({
          sprintId: convertSprintId ? Number(convertSprintId) : null,
          milestoneId: convertMilestoneId ? Number(convertMilestoneId) : null,
          assigneeId: convertAssigneeId ? Number(convertAssigneeId) : null,
          dueDate: convertDueDate || null,
          estimatedHours: convertHours,
        }),
      });
      setConvertIssue(null);
      setActiveIssue(null);
      await load();
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const filtered = issues.filter((i) => {
    const matchSearch =
      !q ||
      i.title.toLowerCase().includes(q) ||
      i.project_code.toLowerCase().includes(q) ||
      i.reporter_name.toLowerCase().includes(q);
    const matchType = typeFilter === 'all' || i.issue_type === typeFilter;
    const matchStatus = statusFilter === 'all' || i.status === statusFilter;
    const matchSev = severityFilter === 'all' || i.severity === severityFilter;
    return matchSearch && matchType && matchStatus && matchSev;
  });

  const sevTone = (s: Priority) => {
    if (s === 'critical') return 'text-red-700 font-semibold';
    if (s === 'high') return 'text-amber-700 font-medium';
    return 'text-slate-600';
  };

  if (projects.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
        <p className="text-sm text-slate-600">
          Create your first project before logging DevTrack bugs or feature requests.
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

  const issueProject = activeIssue
    ? projects.find((p) => p.id === activeIssue.project_id)
    : convertIssue
    ? projects.find((p) => p.id === convertIssue.project_id)
    : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'bug', 'feature'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                  typeFilter === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t === 'all' ? 'All Issues' : `${t}s`}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search issues..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 w-44 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by issue status"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="triaged">Triaged</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
            <option value="reopened">Reopened</option>
          </select>

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            aria-label="Filter by severity"
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        {projects.some((p) => p.canEdit) && (
          <button
            onClick={() => {
              setProjectId(selectedProjectId || projects[0]?.id || 0);
              setError(null);
              setCreateOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Report Issue
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{error}</div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No DevTrack issues found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-5">Issue</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Severity</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Assignee</th>
                  <th className="py-3 px-4">Linked Task</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((issue) => (
                  <tr key={issue.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-5">
                      <button
                        onClick={() => {
                          setActiveIssue(issue);
                          setError(null);
                        }}
                        className="font-medium text-slate-900 hover:text-indigo-600 text-left cursor-pointer"
                      >
                        {issue.title}
                      </button>
                      <div className="text-xs text-slate-500 mt-0.5">
                        <span className="font-mono">{issue.project_code}</span> · Reported by{' '}
                        {issue.reporter_name}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 capitalize text-slate-600">{issue.issue_type}</td>
                    <td className={`py-3.5 px-4 capitalize ${sevTone(issue.severity)}`}>
                      {issue.severity}
                    </td>
                    <td className="py-3.5 px-4 capitalize text-slate-700">
                      {issue.status.replace('_', ' ')}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      {issue.assignee_name || 'Unassigned'}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {issue.linked_task_id ? (
                        <button
                          type="button"
                          onClick={() => onOpenTask?.(issue.project_id, issue.linked_task_id!)}
                          className="font-mono text-indigo-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          Task #{issue.linked_task_id} ({issue.linked_task_status})
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="text-slate-400">Not converted</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      {!issue.linked_task_id && (
                        <button
                          onClick={() => openConvertModal(issue)}
                          className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          Convert to Task <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Report Issue Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">Report DevTrack Issue</h2>
              <button
                onClick={() => setCreateOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3.5">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Project</label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
                  <select
                    value={issueType}
                    onChange={(e) => setIssueType(e.target.value as 'bug' | 'feature')}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="bug">Bug</option>
                    <option value="feature">Feature Request</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Severity</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as Priority)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Steps to Reproduce</label>
                <textarea
                  rows={2}
                  value={steps}
                  onChange={(e) => setSteps(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Expected Behavior</label>
                  <input
                    type="text"
                    value={expected}
                    onChange={(e) => setExpected(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Actual Behavior</label>
                  <input
                    type="text"
                    value={actual}
                    onChange={(e) => setActual(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Environment</label>
                <input
                  type="text"
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  placeholder="Browser / OS / Staging"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Submit Issue
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue Inspection & QA Gate Modal */}
      {activeIssue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-slate-500">
                  <span className="font-mono">{activeIssue.project_code}</span> · Issue #{activeIssue.id} ·{' '}
                  <span className="capitalize">{activeIssue.issue_type}</span> ·{' '}
                  <span className={`capitalize ${sevTone(activeIssue.severity)}`}>{activeIssue.severity}</span>
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-1">{activeIssue.title}</h2>
              </div>
              <button
                onClick={() => setActiveIssue(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {activeIssue.description && <p className="text-sm text-slate-700">{activeIssue.description}</p>}

            {activeIssue.steps_to_reproduce && (
              <div>
                <div className="text-xs font-semibold text-slate-700 mb-1">Steps to Reproduce</div>
                <pre className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 whitespace-pre-wrap font-sans text-slate-700">
                  {activeIssue.steps_to_reproduce}
                </pre>
              </div>
            )}

            {(activeIssue.expected_behavior || activeIssue.actual_behavior) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="font-semibold text-slate-700 mb-1">Expected</div>
                  <div className="text-slate-600">{activeIssue.expected_behavior || '—'}</div>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="font-semibold text-slate-700 mb-1">Actual</div>
                  <div className="text-slate-600">{activeIssue.actual_behavior || '—'}</div>
                </div>
              </div>
            )}

            {activeIssue.verifier_name && (
              <div className="text-xs text-emerald-700">
                QA verified closed by {activeIssue.verifier_name}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <label className="text-xs font-medium text-slate-600">State:</label>
                  <select
                    value={activeIssue.status}
                    onChange={(e) =>
                      handleUpdateIssue(
                        activeIssue,
                        e.target.value as IssueItem['status'],
                        activeIssue.assigned_to
                      )
                    }
                    className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                  >
                    <option value="open">Open</option>
                    <option value="triaged">Triaged</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed (QA Verified)</option>
                    <option value="reopened">Reopened</option>
                  </select>
                </div>

                {issueProject && (
                  <div className="flex items-center gap-1.5">
                    <label className="text-xs font-medium text-slate-600">Assignee:</label>
                    <select
                      value={activeIssue.assigned_to ?? ''}
                      onChange={(e) =>
                        handleUpdateIssue(
                          activeIssue,
                          activeIssue.status,
                          e.target.value ? Number(e.target.value) : null
                        )
                      }
                      className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    >
                      <option value="">Unassigned</option>
                      {issueProject.members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.full_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {!activeIssue.linked_task_id ? (
                <button
                  onClick={() => openConvertModal(activeIssue)}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Convert to Sprint Task
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const pid = activeIssue.project_id;
                    const tid = activeIssue.linked_task_id!;
                    setActiveIssue(null);
                    onOpenTask?.(pid, tid);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  Open Task #{activeIssue.linked_task_id} <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Convert Issue to Sprint Task Modal */}
      {convertIssue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Convert Issue to Sprint Task</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  [{convertIssue.issue_type.toUpperCase()}] {convertIssue.title}
                </p>
              </div>
              <button
                onClick={() => setConvertIssue(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConvertSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sprint</label>
                  <select
                    value={convertSprintId}
                    onChange={(e) => setConvertSprintId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">Backlog</option>
                    {convertSprints.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Milestone</label>
                  <select
                    value={convertMilestoneId}
                    onChange={(e) => setConvertMilestoneId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">None</option>
                    {convertMilestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Assignee</label>
                  <select
                    value={convertAssigneeId}
                    onChange={(e) => setConvertAssigneeId(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="">Unassigned</option>
                    {issueProject?.members.map((m) => (
                      <option key={m.user_id} value={m.user_id}>
                        {m.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Est. Hours</label>
                  <input
                    type="number"
                    min={1}
                    step={0.5}
                    value={convertHours}
                    onChange={(e) => setConvertHours(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Due Date</label>
                <input
                  type="date"
                  value={convertDueDate}
                  onChange={(e) => setConvertDueDate(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertIssue(null)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Create Linked Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
