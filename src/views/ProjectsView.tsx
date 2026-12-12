import React, { useEffect, useState } from 'react';
import { Plus, UserPlus, Users, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser, NavSection, Project, ProjectRole, WorkloadMember } from '../types';

interface ProjectsViewProps {
  user: AuthUser;
  projects: Project[];
  teamMembers: WorkloadMember[];
  onRefresh: () => void;
  onOpenBoard: (section: NavSection, projectId: number) => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  user,
  projects,
  teamMembers,
  onRefresh,
  onOpenBoard,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [rosterProjectId, setRosterProjectId] = useState<number | null>(null);
  const [rosterNotice, setRosterNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rosterProject = projects.find((p) => p.id === rosterProjectId) || null;

  // Project form state
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<Project['status']>('active');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10)
  );

  // Roster allocation state
  const [allocUserId, setAllocUserId] = useState<string>('');
  const [allocRole, setAllocRole] = useState<ProjectRole>('developer');
  const [allocPct, setAllocPct] = useState<number>(50);

  const canCreate = user.role === 'admin' || user.role === 'pm';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modalOpen) setModalOpen(false);
        if (rosterProjectId !== null) setRosterProjectId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, rosterProjectId]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setDescription('');
    setStatus('active');
    setStartDate(new Date().toISOString().slice(0, 10));
    setEndDate(new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10));
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (p: Project) => {
    setEditing(p);
    setCode(p.code);
    setName(p.name);
    setDescription(p.description);
    setStatus(p.status);
    setStartDate(p.start_date);
    setEndDate(p.end_date);
    setError(null);
    setModalOpen(true);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (editing) {
        await apiFetch(`/api/projects/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name, description, status, startDate, endDate }),
        });
      } else {
        await apiFetch('/api/projects', {
          method: 'POST',
          body: JSON.stringify({ code, name, description, status, startDate, endDate }),
        });
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save project.');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rosterProject || !allocUserId) return;
    setError(null);
    setRosterNotice(null);
    try {
      await apiFetch(`/api/projects/${rosterProject.id}/members`, {
        method: 'POST',
        body: JSON.stringify({
          userId: Number(allocUserId),
          projectRole: allocRole,
          allocationPct: allocPct,
        }),
      });
      const addedName = teamMembers.find((u) => u.userId === Number(allocUserId))?.fullName || 'Member';
      setAllocUserId('');
      setRosterNotice(`Saved ${addedName} on ${rosterProject.code}.`);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update roster.');
    }
  };

  const handleRemoveMember = async (projectId: number, userId: number) => {
    setError(null);
    setRosterNotice(null);
    try {
      await apiFetch(`/api/projects/${projectId}/members/${userId}`, { method: 'DELETE' });
      setRosterNotice('Removed member from project roster.');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const statusCounts: Record<string, number> = {
    all: projects.filter((p) => p.status !== 'archived').length,
    active: projects.filter((p) => p.status === 'active').length,
    planning: projects.filter((p) => p.status === 'planning').length,
    on_hold: projects.filter((p) => p.status === 'on_hold').length,
    completed: projects.filter((p) => p.status === 'completed').length,
    archived: projects.filter((p) => p.status === 'archived').length,
  };

  const filtered = projects.filter((p) => {
    const matchSearch =
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.code.toLowerCase().includes(search.toLowerCase());
    const matchStatus =
      statusFilter === 'all' ? p.status !== 'archived' : p.status === statusFilter;
    return matchSearch && matchStatus;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search project name or code..."
            className="w-64 px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {['all', 'active', 'planning', 'on_hold', 'completed', 'archived'].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.replace('_', ' ')} ({statusCounts[st]})
              </button>
            ))}
          </div>
        </div>

        {canCreate && (
          <button
            onClick={openCreate}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Project
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600">No projects match the current filter.</p>
          {canCreate && projects.length === 0 && (
            <button
              onClick={openCreate}
              className="mt-4 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              Create First Project
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filtered.map((p) => (
            <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <span className="font-mono font-medium text-indigo-600">{p.code}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{p.status.replace('_', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-medium ${
                          p.healthBand === 'Healthy'
                            ? 'text-emerald-700'
                            : p.healthBand === 'At Risk'
                            ? 'text-amber-700'
                            : 'text-red-700'
                        }`}
                      >
                        {p.healthBand} ({p.healthScore})
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900 mt-1">{p.name}</h3>
                  </div>
                  {p.canManage && (
                    <button
                      onClick={() => openEdit(p)}
                      className="text-xs font-medium text-slate-600 hover:text-indigo-600 whitespace-nowrap cursor-pointer"
                    >
                      Edit
                    </button>
                  )}
                </div>

                <p className="text-sm text-slate-600 mt-2 line-clamp-2">
                  {p.description || 'No project summary provided.'}
                </p>

                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs text-slate-600 mb-1 tabular-nums">
                    <span>
                      Completion: <strong className="text-slate-900">{p.progress.progressPct}%</strong>
                    </span>
                    <span>
                      {p.progress.doneTasks}/{p.progress.totalTasks} tasks · {p.start_date} to {p.end_date}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full"
                      style={{ width: `${p.progress.progressPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                <div className="text-xs text-slate-500 flex items-center gap-1.5 tabular-nums">
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  <span>{p.members.length} members allocated</span>
                </div>
                <div className="flex items-center gap-3">
                  {p.canManage && (
                    <button
                      onClick={() => {
                        setRosterProjectId(p.id);
                        setRosterNotice(null);
                        setError(null);
                      }}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Roster
                    </button>
                  )}
                  <button
                    onClick={() => onOpenBoard('milestones', p.id)}
                    className="text-xs font-medium text-slate-600 hover:text-indigo-600 cursor-pointer"
                  >
                    Milestones
                  </button>
                  <button
                    onClick={() => onOpenBoard('kanban', p.id)}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    Open Board
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Project Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editing ? `Edit ${editing.code}` : 'Create New Project'}
              </h2>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {error && (
              <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}
            <form onSubmit={handleSaveProject} className="space-y-4">
              {!editing && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Project Code</label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="PF-WEB"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as Project['status'])}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="planning">Planning</option>
                    <option value="active">Active</option>
                    <option value="on_hold">On Hold</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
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
                  Save Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Roster Allocation Modal */}
      {rosterProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Member Allocation · {rosterProject.code}
                </h2>
                <p className="text-xs text-slate-500">Assign project-level roles and allocation %</p>
              </div>
              <button
                onClick={() => setRosterProjectId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {rosterNotice && (
              <div className="mb-3 p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                {rosterNotice}
              </div>
            )}
            {error && (
              <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto mb-5">
              {rosterProject.members.map((m) => (
                <div key={m.user_id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium text-slate-900">{m.full_name}</div>
                    <div className="text-xs text-slate-500 capitalize">
                      {m.project_role} · <span className="tabular-nums">{m.allocation_pct}%</span> allocation
                    </div>
                  </div>
                  <button
                    onClick={() => handleRemoveMember(rosterProject.id, m.user_id)}
                    className="text-xs text-red-600 hover:text-red-800 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleAddMember} className="pt-4 border-t border-slate-200 space-y-3">
              <div className="text-xs font-semibold text-slate-700">Allocate / Update Member</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  required
                  value={allocUserId}
                  onChange={(e) => setAllocUserId(e.target.value)}
                  className="px-2.5 py-2 text-sm border border-slate-300 rounded-lg sm:col-span-1"
                >
                  <option value="">Select user...</option>
                  {teamMembers.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
                <select
                  value={allocRole}
                  onChange={(e) => setAllocRole(e.target.value as ProjectRole)}
                  className="px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="manager">Manager</option>
                  <option value="developer">Developer</option>
                  <option value="designer">Designer</option>
                  <option value="qa">QA</option>
                  <option value="viewer">Viewer (Read-Only)</option>
                </select>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={allocPct}
                  onChange={(e) => setAllocPct(Number(e.target.value))}
                  className="px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  placeholder="%"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" /> Save Member
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
