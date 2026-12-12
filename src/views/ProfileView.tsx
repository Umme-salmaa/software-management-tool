import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser, UserSkill } from '../types';

interface SkillCatalogItem {
  id: number;
  name: string;
  category: string;
}

export const ProfileView: React.FC<{
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onWorkspaceChanged: () => void;
}> = ({ user, onUserUpdated, onWorkspaceChanged }) => {
  const [fullName, setFullName] = useState(user.full_name);
  const [jobTitle, setJobTitle] = useState(user.job_title);
  const [capacity, setCapacity] = useState(user.weekly_capacity_hours);
  const [newPassword, setNewPassword] = useState('');
  const [catalog, setCatalog] = useState<SkillCatalogItem[]>([]);
  const [mySkills, setMySkills] = useState<
    { skillId: number; proficiency: UserSkill['proficiency'] }[]
  >([]);
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillCat, setNewSkillCat] = useState('Engineering');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ user: AuthUser; skills: UserSkill[] }>('/api/auth/me'),
      apiFetch<{ skills: SkillCatalogItem[] }>('/api/skills'),
    ])
      .then(([meRes, catRes]) => {
        setCatalog(catRes.skills);
        setMySkills(meRes.skills.map((s) => ({ skillId: s.id, proficiency: s.proficiency })));
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load profile skills.');
      });
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName,
          jobTitle,
          weeklyCapacityHours: capacity,
          newPassword: newPassword || undefined,
        }),
      });
      onUserUpdated(res.user);
      setNewPassword('');
      onWorkspaceChanged();
      setMessage('Profile updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    }
  };

  const handleCreateSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSkillName.trim()) return;
    setError(null);
    setMessage(null);
    try {
      const created = await apiFetch<SkillCatalogItem>('/api/skills', {
        method: 'POST',
        body: JSON.stringify({ name: newSkillName.trim(), category: newSkillCat }),
      });
      setCatalog((prev) => [...prev, created]);
      setMySkills((prev) => [...prev, { skillId: created.id, proficiency: 'intermediate' }]);
      setNewSkillName('');
      setMessage(`Added skill "${created.name}" to catalog.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add skill.');
    }
  };

  const toggleSkill = (skillId: number) => {
    setMySkills((prev) =>
      prev.some((s) => s.skillId === skillId)
        ? prev.filter((s) => s.skillId !== skillId)
        : [...prev, { skillId, proficiency: 'intermediate' }]
    );
  };

  const setSkillProf = (skillId: number, proficiency: UserSkill['proficiency']) => {
    setMySkills((prev) =>
      prev.map((s) => (s.skillId === skillId ? { ...s, proficiency } : s))
    );
  };

  const handleSaveSkills = async () => {
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/api/team/members/${user.id}/skills`, {
        method: 'PUT',
        body: JSON.stringify({ skills: mySkills }),
      });
      onWorkspaceChanged();
      setMessage('Skills updated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update skills.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Account Profile &amp; Security</h2>
        {message && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
            {message}
          </div>
        )}
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
            {error}
          </div>
        )}
        <form onSubmit={handleSaveProfile} className="space-y-3.5">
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
              Weekly Capacity (Hours)
            </label>
            <input
              type="number"
              min={5}
              max={80}
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Change Password (leave blank to keep current)
            </label>
            <input
              type="password"
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
          >
            Save Profile
          </button>
        </form>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Technical Skills Matrix</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Create skills for your workspace and select your proficiency levels
          </p>
        </div>

        <form onSubmit={handleCreateSkill} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={newSkillName}
            onChange={(e) => setNewSkillName(e.target.value)}
            placeholder="Add new skill (e.g., Python / Flask)"
            className="flex-1 min-w-[160px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
          <select
            value={newSkillCat}
            onChange={(e) => setNewSkillCat(e.target.value)}
            className="px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg"
          >
            <option value="Engineering">Engineering</option>
            <option value="Frontend">Frontend</option>
            <option value="Backend">Backend</option>
            <option value="Database">Database</option>
            <option value="Design">Design</option>
            <option value="Quality">Quality</option>
            <option value="Management">Management</option>
          </select>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Skill
          </button>
        </form>

        {catalog.length === 0 ? (
          <p className="text-sm text-slate-500 py-2">
            No skills added yet. Use the form above to add your first skill.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto">
            {catalog.map((s) => {
              const selected = mySkills.find((ms) => ms.skillId === s.id);
              return (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selected)}
                      onChange={() => toggleSkill(s.id)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    <span className="text-slate-800">{s.name}</span>
                    <span className="text-xs text-slate-400">({s.category})</span>
                  </label>
                  {selected && (
                    <select
                      value={selected.proficiency}
                      onChange={(e) =>
                        setSkillProf(s.id, e.target.value as UserSkill['proficiency'])
                      }
                      className="text-xs border border-slate-200 rounded px-2 py-1"
                    >
                      <option value="beginner">Beginner</option>
                      <option value="intermediate">Intermediate</option>
                      <option value="advanced">Advanced</option>
                      <option value="expert">Expert</option>
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={handleSaveSkills}
          disabled={catalog.length === 0}
          className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
        >
          Save Skills
        </button>
      </div>
    </div>
  );
};
