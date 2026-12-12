import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Bug,
  CheckSquare,
  Flag,
  FolderKanban,
  History,
  Kanban,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Sparkles,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser, GlobalSearchResults, NavSection, NotificationItem, Project } from '../types';

interface AppShellProps {
  user: AuthUser;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  projects: Project[];
  selectedProjectId: number | null;
  onSelectProjectId: (id: number | null) => void;
  notifications: NotificationItem[];
  onMarkNotificationRead: (id: number) => void;
  onMarkAllNotificationsRead: () => void;
  onNavigate: (section: NavSection, projectId?: number) => void;
  onOpenTask: (projectId: number, taskId: number) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Unified Dashboard',
  'my-day': 'My Day & Personal Productivity',
  projects: 'Projects',
  kanban: 'Kanban & Sprints',
  milestones: 'Milestones & Timeline',
  devtrack: 'DevTrack Issues',
  team: 'Team & Workload',
  'deadline-iq': 'DeadlineIQ Risk Monitor',
  'ai-planner': 'AI Task Planner',
  analytics: 'Reports & Analytics',
  activity: 'Audit Activity Log',
  profile: 'Profile & Skills',
};

export const AppShell: React.FC<AppShellProps> = ({
  user,
  activeSection,
  onSelectSection,
  projects,
  selectedProjectId,
  onSelectProjectId,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onNavigate,
  onOpenTask,
  onLogout,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GlobalSearchResults | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === 'Escape') {
        if (searchOpen) setSearchOpen(false);
        if (notifOpen) setNotifOpen(false);
        if (mobileOpen) setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notifOpen, mobileOpen, searchOpen]);

  useEffect(() => {
    if (!searchOpen) {
      setSearchTerm('');
      setSearchResults(null);
      return;
    }
    const focusTimer = setTimeout(() => searchInputRef.current?.focus(), 20);
    return () => clearTimeout(focusTimer);
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchTerm.trim();
    if (!trimmed) {
      setSearchResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      apiFetch<GlobalSearchResults>(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((res) => setSearchResults(res))
        .catch(() => setSearchResults(null))
        .finally(() => setSearching(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [searchTerm, searchOpen]);

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;
  const canSeeAiPlanner =
    user.role === 'admin' || user.role === 'pm' || projects.some((p) => p.canManage);

  const navGroups: {
    label: string;
    items: { id: NavSection; label: string; icon: React.ReactNode; visible?: boolean }[];
  }[] = [
    {
      label: 'Workspace',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
        { id: 'my-day', label: 'My Day', icon: <CheckSquare className="w-4 h-4" /> },
      ],
    },
    {
      label: 'Execution',
      items: [
        { id: 'projects', label: 'Projects', icon: <FolderKanban className="w-4 h-4" /> },
        { id: 'kanban', label: 'Kanban & Sprints', icon: <Kanban className="w-4 h-4" /> },
        { id: 'milestones', label: 'Milestones', icon: <Flag className="w-4 h-4" /> },
        { id: 'devtrack', label: 'DevTrack', icon: <Bug className="w-4 h-4" /> },
      ],
    },
    {
      label: 'Intelligence & Team',
      items: [
        { id: 'team', label: 'Team & Workload', icon: <Users className="w-4 h-4" /> },
        { id: 'deadline-iq', label: 'DeadlineIQ', icon: <Activity className="w-4 h-4" /> },
        { id: 'ai-planner', label: 'AI Task Planner', icon: <Sparkles className="w-4 h-4" />, visible: canSeeAiPlanner },
        { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
        { id: 'activity', label: 'Audit Activity', icon: <History className="w-4 h-4" /> },
      ],
    },
    {
      label: 'Account',
      items: [{ id: 'profile', label: 'Profile & Skills', icon: <UserCog className="w-4 h-4" /> }],
    },
  ];

  const handleNavClick = (id: NavSection) => {
    onSelectSection(id);
    setMobileOpen(false);
  };

  const roleLabel =
    user.role === 'admin' ? 'Administrator' : user.role === 'pm' ? 'Project Manager' : 'Team Member';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-64">
      <div className="px-5 h-16 flex items-center justify-between border-b border-slate-200 shrink-0">
        <button
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </span>
          <span className="text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">
            ProjectFlow
          </span>
        </button>
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-1.5 text-xs font-medium text-slate-400">{group.label}</div>
            <div className="space-y-0.5">
              {group.items
                .filter((item) => item.visible !== false)
                .map((item) => {
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span className={active ? 'text-indigo-600' : 'text-slate-400'}>{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate">{user.full_name}</div>
            <div className="text-xs text-slate-500 truncate">{roleLabel}</div>
          </div>
          <button
            onClick={onLogout}
            title="Sign out"
            className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  const totalMatches = searchResults
    ? searchResults.projects.length +
      searchResults.tasks.length +
      searchResults.milestones.length +
      searchResults.issues.length +
      searchResults.personalTasks.length
    : 0;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{sidebarContent}</aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Workspace</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="text-base font-semibold text-slate-900 truncate">
                {SECTION_TITLES[activeSection]}
              </h1>
              {selectedProjectId && projects.some((p) => p.id === selectedProjectId) && (
                <>
                  <span className="text-slate-300 hidden md:inline">/</span>
                  <span className="hidden md:inline font-mono text-xs font-medium text-indigo-600 whitespace-nowrap">
                    {projects.find((p) => p.id === selectedProjectId)?.code}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-600 flex items-center gap-2 whitespace-nowrap cursor-pointer"
              title="Quick search (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden md:inline">Quick Search</span>
              <kbd className="hidden lg:inline font-mono text-[10px] text-slate-400 border border-slate-200 rounded px-1 py-0.5 bg-white">
                Ctrl+K
              </kbd>
            </button>

            {projects.length > 0 && (
              <select
                value={selectedProjectId ?? ''}
                onChange={(e) => onSelectProjectId(e.target.value ? Number(e.target.value) : null)}
                aria-label="Active project filter"
                className="text-sm border border-slate-200 rounded-lg px-3 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[200px]"
              >
                <option value="">All Accessible Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Bell className="w-4 h-4 text-slate-500" />
              <span className="hidden sm:inline">Alerts</span>
              {unreadCount > 0 && (
                <span className="font-mono text-xs font-semibold text-indigo-600 tabular-nums">
                  ({unreadCount})
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Global Quick Search Command Palette */}
        {searchOpen && (
          <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4 bg-slate-900/40">
            <div
              className="fixed inset-0"
              onClick={() => setSearchOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Jump to project, #task ID, milestone, DevTrack issue, or personal to-do..."
                  className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="text-xs font-mono text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  ESC
                </button>
              </div>

              <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
                {!searchTerm.trim() ? (
                  <div className="p-6 text-xs text-slate-500">
                    Type at least 1 character to search across all accessible projects, tasks, milestones, DevTrack issues, and your private My Day list.
                  </div>
                ) : searching ? (
                  <div className="p-6 text-xs text-slate-500">Searching workspace...</div>
                ) : !searchResults || totalMatches === 0 ? (
                  <div className="p-6 text-xs text-slate-500">
                    No matching records found for "{searchTerm.trim()}".
                  </div>
                ) : (
                  <>
                    {searchResults.projects.length > 0 && (
                      <div className="p-3">
                        <div className="px-2 pb-1 text-[11px] font-semibold text-slate-400">
                          Projects
                        </div>
                        {searchResults.projects.map((p) => (
                          <button
                            key={`sp-${p.id}`}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onNavigate('kanban', p.id);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-3 text-sm cursor-pointer"
                          >
                            <span>
                              <span className="font-mono text-xs text-indigo-600 mr-2">{p.code}</span>
                              <span className="font-medium text-slate-900">{p.name}</span>
                            </span>
                            <span className="text-xs text-slate-500 capitalize">{p.status}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.tasks.length > 0 && (
                      <div className="p-3">
                        <div className="px-2 pb-1 text-[11px] font-semibold text-slate-400">
                          Tasks
                        </div>
                        {searchResults.tasks.map((t) => (
                          <button
                            key={`st-${t.id}`}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onOpenTask(t.project_id, t.id);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-3 text-sm cursor-pointer"
                          >
                            <span className="truncate">
                              <span className="font-mono text-xs text-slate-400 mr-2">#{t.id}</span>
                              <span className="font-mono text-xs text-indigo-600 mr-2">
                                {t.project_code}
                              </span>
                              <span className="font-medium text-slate-900">{t.title}</span>
                            </span>
                            <span className="text-xs text-slate-500 capitalize shrink-0">
                              {t.status.replace('_', ' ')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.issues.length > 0 && (
                      <div className="p-3">
                        <div className="px-2 pb-1 text-[11px] font-semibold text-slate-400">
                          DevTrack Issues
                        </div>
                        {searchResults.issues.map((i) => (
                          <button
                            key={`si-${i.id}`}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onNavigate('devtrack', i.project_id);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-3 text-sm cursor-pointer"
                          >
                            <span className="truncate">
                              <span className="font-mono text-xs text-indigo-600 mr-2">
                                {i.project_code}
                              </span>
                              <span className="font-medium text-slate-900">{i.title}</span>
                            </span>
                            <span className="text-xs text-slate-500 capitalize shrink-0">
                              {i.issue_type} · {i.status.replace('_', ' ')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.milestones.length > 0 && (
                      <div className="p-3">
                        <div className="px-2 pb-1 text-[11px] font-semibold text-slate-400">
                          Milestones
                        </div>
                        {searchResults.milestones.map((m) => (
                          <button
                            key={`sm-${m.id}`}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onNavigate('milestones', m.project_id);
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-3 text-sm cursor-pointer"
                          >
                            <span className="truncate">
                              <span className="font-mono text-xs text-indigo-600 mr-2">
                                {m.project_code}
                              </span>
                              <span className="font-medium text-slate-900">{m.title}</span>
                            </span>
                            <span className="font-mono text-xs text-slate-500 shrink-0">
                              {m.due_date}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {searchResults.personalTasks.length > 0 && (
                      <div className="p-3">
                        <div className="px-2 pb-1 text-[11px] font-semibold text-slate-400">
                          My Day Private To-Dos
                        </div>
                        {searchResults.personalTasks.map((pt) => (
                          <button
                            key={`spt-${pt.id}`}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onNavigate('my-day');
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-50 flex items-center justify-between gap-3 text-sm cursor-pointer"
                          >
                            <span className="font-medium text-slate-900 truncate">{pt.title}</span>
                            <span className="text-xs text-slate-500 capitalize shrink-0">
                              {pt.status.replace('_', ' ')}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Notifications Slide-Over */}
        {notifOpen && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <div className="fixed inset-0 bg-slate-900/30" onClick={() => setNotifOpen(false)} />
            <div className="relative z-10 w-full max-w-md bg-white h-full border-l border-slate-200 flex flex-col">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Alerts &amp; Reminders</h2>
                  <p className="text-xs text-slate-500 tabular-nums">{unreadCount} unread notifications</p>
                </div>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllNotificationsRead}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                    >
                      Mark all read
                    </button>
                  )}
                  <button
                    onClick={() => setNotifOpen(false)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                    aria-label="Close alerts"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No notifications yet.</div>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className={`p-4 ${n.is_read ? 'bg-white' : 'bg-indigo-50/40'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs text-slate-500 flex items-center gap-1.5">
                            <span className="capitalize">{n.category}</span>
                            {n.project_code && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{n.project_code}</span>
                              </>
                            )}
                            {n.due_at && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">{n.due_at}</span>
                              </>
                            )}
                          </div>
                          <div className="text-sm font-medium text-slate-900 mt-0.5">{n.title}</div>
                          <p className="text-sm text-slate-600 mt-1">{n.message}</p>
                        </div>
                        {!n.is_read && (
                          <button
                            onClick={() => onMarkNotificationRead(n.id)}
                            className="text-xs font-medium text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
