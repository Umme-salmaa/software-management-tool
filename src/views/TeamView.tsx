import React, { useEffect, useState } from 'react';
import { Plus, Search, Tag, UserPlus, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser, GlobalRole, UserSkill, WorkloadMember } from '../types';

interface SkillCatalogItem {
  id: number;
  name: string;
  category: string;
}

interface TeamViewProps {
  user: AuthUser;
  workload: WorkloadMember[];
  allUsers: AuthUser[];
  selectedProjectId: number | null;
  onRefresh: () => void;
}

export const TeamView: React.FC<TeamViewProps> = ({
  user,
  workload,
  allUsers,
  selectedProjectId,
  onRefresh,
}) => {
  const [scopedWorkload, setScopedWorkload] = useState<WorkloadMember[]>(workload);
  const [searchQuery, setSearchQuery] = useState('');
  const [bandFilter, setBandFilter] = useState<'all' | WorkloadMember['band']>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<GlobalRole>('member');
  const [jobTitle, setJobTitle] = useState('Software Developer');
  const [capacity, setCapacity] = useState<number>(40);
  const [isActive, setIsActive] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Skill tagging modal (Admin / PM)
  const [skillMember, setSkillMember] = useState<WorkloadMember | null>(null);
  const [skillCatalog, setSkillCatalog] = useState<SkillCatalogItem[]>([]);
  const [memberSkills, setMemberSkills] = useState<
    { skillId: number; proficiency: UserSkill['proficiency'] }[]
  >([]);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillCat, setNewSkillCat] = useState('Engineering');

  const isAdmin = user.role === 'admin';
  const canTagSkills = user.role === 'admin' || user.role === 'pm';

  useEffect(() => {
    if (!selectedProjectId) {
      setScopedWorkload(workload);
      return;
    }
    apiFetch<{ workload: WorkloadMember[] }>(`/api/team?projectId=${selectedProjectId}`)
      .then((res) => setScopedWorkload(res.workload))
      .catch(() => setScopedWorkload(workload));
  }, [selectedProjectId, workload]);

  useEffect(() => {
    if (!modalOpen && !skillMember) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (skillMember) setSkillMember(null);
        else if (modalOpen) setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, skillMember]);

  const openCreate = () => {
    setEditingUser(null);
    setFullName('');
    setEmail('');
    setPassword('');
    setRole('member');
    setJobTitle('Software Developer');
    setCapacity(40);
    setIsActive(true);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (u: AuthUser) => {
    setEditingUser(u);
    setFullName(u.full_name);
    setEmail(u.email);
    setPassword('');
    setRole(u.role);
    setJobTitle(u.job_title);
    setCapacity(u.weekly_capacity_hours);
    setIsActive(u.is_active === 1);
    setError(null);
    setModalOpen(true);
  };

  const openSkillModal = async (m: WorkloadMember) => {
    setError(null);
    setSkillMember(m);
    setMemberSkills(
      m.skills.map((s) => ({
        skillId: s.id,
        proficiency: (s.proficiency as UserSkill['proficiency']) || 'intermediate',
      }))
    );
    try {
      const res = await apiFetch<{ skills: SkillCatalogItem[] }>('/api/skills');
      setSkillCatalog(res.skills);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load skill catalog.');
    }
  };

  const handleSaveMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (editingUser) {
        await apiFetch(`/api/team/members/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            role,
            jobTitle,
            weeklyCapacityHours: capacity,
            isActive,
            resetPassword: password.trim() || undefined,
          }),
        });
      } else {
        await apiFetch('/api/team/members', {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            email,
            password,
            role,
            jobTitle,
            weeklyCapacityHours: capacity,
          }),
        });
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save team member.');
    }
  };

  const handleCreateSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim()) return;
    setError(null);
    try {
      const created = await apiFetch<SkillCatalogItem>('/api/skills', {
        method: 'POST',
        body: JSON.stringify({ name: newSkillName.trim(), category: newSkillCat }),
      });
      setSkillCatalog((prev) => [...prev, created]);
      setMemberSkills((prev) => [...prev, { skillId: created.id, proficiency: 'intermediate' }]);
      setNewSkillName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create skill.');
    }
  };

  const handleSaveMemberSkills = async () => {
    if (!skillMember) return;
    setError(null);
    try {
      await apiFetch(`/api/team/members/${skillMember.userId}/skills`, {
        method: 'PUT',
        body: JSON.stringify({ skills: memberSkills }),
      });
      setSkillMember(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member skills.');
    }
  };

  const bandColor = (band: WorkloadMember['band']) => {
    if (band === 'Overloaded') return { text: 'text-red-700', bar: 'bg-red-600' };
    if (band === 'Underloaded') return { text: 'text-amber-700', bar: 'bg-amber-500' };
    return { text: 'text-emerald-700', bar: 'bg-indigo-600' };
  };

  const q = searchQuery.trim().toLowerCase();
  const filteredWorkload = scopedWorkload.filter((m) => {
    const matchSearch =
      !q ||
      m.fullName.toLowerCase().includes(q) ||
      m.jobTitle.toLowerCase().includes(q) ||
      m.skills.some((s) => s.name.toLowerCase().includes(q));
    const matchBand = bandFilter === 'all' || m.band === bandFilter;
    return matchSearch && matchBand;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search member or skill..."
              className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 w-52 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'Optimal', 'Overloaded', 'Underloaded'] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBandFilter(b)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  bandFilter === b ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {b === 'all' ? 'All Bands' : b}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {isAdmin && (
            <button
              onClick={openCreate}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <UserPlus className="w-4 h-4" /> Provision User
            </button>
          )}
        </div>
      </div>

      {/* Workload Matrix */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Team Directory &amp; Capacity {selectedProjectId ? '(Project Scoped)' : '(Workspace)'}
          </h2>
          <span className="text-xs text-slate-500">
            Underloaded &lt;60% · Optimal 60–85% · Overloaded &gt;85%
          </span>
        </div>

        {filteredWorkload.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No team members match the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-6">Member</th>
                  <th className="py-3 px-4">Skills</th>
                  <th className="py-3 px-4">Open Load</th>
                  <th className="py-3 px-4 w-52">Utilization</th>
                  <th className="py-3 px-4">Band</th>
                  {canTagSkills && <th className="py-3 px-4 text-right">Skills</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredWorkload.map((m) => {
                  const style = bandColor(m.band);
                  return (
                    <tr key={m.userId} className="hover:bg-slate-50">
                      <td className="py-3.5 px-6">
                        <div className="font-medium text-slate-900">{m.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {m.jobTitle} · <span className="uppercase font-mono">{m.role}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600">
                        {m.skills.length === 0
                          ? 'No skills tagged'
                          : m.skills.map((s) => `${s.name} (${s.proficiency})`).join(' · ')}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {m.assignedOpenHours}h / {m.weeklyCapacityHours}h ({m.openTaskCount} tasks)
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${style.bar}`}
                              style={{ width: `${Math.min(100, m.utilizationPct)}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs font-medium text-slate-700 tabular-nums w-10 text-right">
                            {m.utilizationPct}%
                          </span>
                        </div>
                      </td>
                      <td className={`py-3.5 px-4 text-xs font-semibold ${style.text}`}>{m.band}</td>
                      {canTagSkills && (
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openSkillModal(m)}
                            className="text-xs font-medium text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Tag className="w-3.5 h-3.5" /> Tag
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Admin User Management Table */}
      {isAdmin && allUsers.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Account Administration</h2>
            <p className="text-xs text-slate-500">Manage roles, weekly capacity, passwords, and active status</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-6">Name &amp; Email</th>
                  <th className="py-3 px-4">Global Role</th>
                  <th className="py-3 px-4">Capacity</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {allUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-6">
                      <div className="font-medium text-slate-900">{u.full_name}</div>
                      <div className="text-xs text-slate-500 font-mono">{u.email}</div>
                    </td>
                    <td className="py-3 px-4 uppercase font-mono text-xs text-slate-700">{u.role}</td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums">{u.weekly_capacity_hours}h/wk</td>
                    <td className="py-3 px-4 text-xs">
                      <span className={u.is_active ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => openEdit(u)}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Provision / Edit User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900">
                {editingUser ? `Manage ${editingUser.full_name}` : 'Provision Team Account'}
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
            <form onSubmit={handleSaveMember} className="space-y-3.5">
              {!editingUser && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">System Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as GlobalRole)}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="member">Team Member</option>
                    <option value="pm">Project Manager</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Capacity (h/wk)</label>
                  <input
                    type="number"
                    min={5}
                    max={80}
                    value={capacity}
                    onChange={(e) => setCapacity(Number(e.target.value))}
                    className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Job Title</label>
                <input
                  type="text"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {editingUser ? 'Reset Password (optional)' : 'Initial Password'}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              {editingUser && (
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Account active (can sign in)
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Save Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Member Skills Modal */}
      {skillMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Manage Skills · {skillMember.fullName}
                </h2>
                <p className="text-xs text-slate-500">Used by AI Task Planner for skill-matched assignments</p>
              </div>
              <button
                onClick={() => setSkillMember(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {error && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <form onSubmit={handleCreateSkill} className="flex gap-2">
              <input
                type="text"
                value={newSkillName}
                onChange={(e) => setNewSkillName(e.target.value)}
                placeholder="New skill..."
                className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={newSkillCat}
                onChange={(e) => setNewSkillCat(e.target.value)}
                className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
              >
                <option value="Engineering">Engineering</option>
                <option value="Frontend">Frontend</option>
                <option value="Backend">Backend</option>
                <option value="Database">Database</option>
                <option value="Quality">Quality</option>
              </select>
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </form>

            <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
              {skillCatalog.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">No skills in catalog yet. Add one above.</p>
              ) : (
                skillCatalog.map((s) => {
                  const selected = memberSkills.find((ms) => ms.skillId === s.id);
                  return (
                    <div key={s.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selected)}
                          onChange={() =>
                            setMemberSkills((prev) =>
                              prev.some((ms) => ms.skillId === s.id)
                                ? prev.filter((ms) => ms.skillId !== s.id)
                                : [...prev, { skillId: s.id, proficiency: 'intermediate' }]
                            )
                          }
                          className="rounded border-slate-300 text-indigo-600"
                        />
                        <span className="text-slate-800">{s.name}</span>
                        <span className="text-slate-400">({s.category})</span>
                      </label>
                      {selected && (
                        <select
                          value={selected.proficiency}
                          onChange={(e) =>
                            setMemberSkills((prev) =>
                              prev.map((ms) =>
                                ms.skillId === s.id
                                  ? { ...ms, proficiency: e.target.value as UserSkill['proficiency'] }
                                  : ms
                              )
                            )
                          }
                          className="border border-slate-200 rounded px-2 py-1"
                        >
                          <option value="beginner">Beginner</option>
                          <option value="intermediate">Intermediate</option>
                          <option value="advanced">Advanced</option>
                          <option value="expert">Expert</option>
                        </select>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSkillMember(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveMemberSkills}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Member Skills
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
