import { useCallback, useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './lib/api';
import { AuthGate } from './components/AuthGate';
import { AppShell } from './components/AppShell';
import { DashboardView } from './views/DashboardView';
import { ProjectsView } from './views/ProjectsView';
import { KanbanView } from './views/KanbanView';
import { MilestonesView } from './views/MilestonesView';
import { MyDayView } from './views/MyDayView';
import { DevTrackView } from './views/DevTrackView';
import { TeamView } from './views/TeamView';
import { DeadlineIQView } from './views/DeadlineIQView';
import { AIPlannerView } from './views/AIPlannerView';
import { AnalyticsView } from './views/AnalyticsView';
import { ActivityView } from './views/ActivityView';
import { ProfileView } from './views/ProfileView';
import type { AuthUser, NavSection, NotificationItem, Project, WorkloadMember } from './types';

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [focusTaskId, setFocusTaskId] = useState<number | null>(null);
  const [focusSprintId, setFocusSprintId] = useState<number | null>(null);
  const [workload, setWorkload] = useState<WorkloadMember[]>([]);
  const [allUsers, setAllUsers] = useState<AuthUser[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await apiFetch<{ needsBootstrap: boolean }>('/api/auth/status');
        if (!active) return;
        setNeedsBootstrap(status.needsBootstrap);
        if (!status.needsBootstrap) {
          try {
            const me = await apiFetch<{ user: AuthUser }>('/api/auth/me');
            if (active && me.user) {
              setUser(me.user);
            }
          } catch {
            // No active session cookie yet; user stays on AuthGate
          }
        }
      } finally {
        if (active) setBootLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!user) return;
    const [pRes, tRes, nRes] = await Promise.all([
      apiFetch<{ projects: Project[] }>('/api/projects'),
      apiFetch<{ workload: WorkloadMember[]; allUsers: AuthUser[] }>('/api/team'),
      apiFetch<{ notifications: NotificationItem[] }>('/api/notifications'),
    ]);
    setProjects(pRes.projects);
    setWorkload(tRes.workload);
    setAllUsers(tRes.allUsers);
    setNotifications(nRes.notifications);
    setRefreshTrigger((n) => n + 1);
  }, [user]);

  useEffect(() => {
    if (user) {
      loadWorkspace();
    }
  }, [user, loadWorkspace]);

  const handleAuthenticated = (token: string, authedUser: AuthUser) => {
    setAuthToken(token);
    setNeedsBootstrap(false);
    setUser(authedUser);
    setActiveSection('dashboard');
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore network issues while clearing client session
    }
    setAuthToken(null);
    setUser(null);
    setProjects([]);
    setSelectedProjectId(null);
    setFocusTaskId(null);
    setFocusSprintId(null);
    setNotifications([]);
  };

  const handleMarkNotificationRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
  };

  const handleMarkAllNotificationsRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
  };

  const handleNavigate = (section: NavSection, projectId?: number) => {
    if (projectId !== undefined) {
      setSelectedProjectId(projectId);
    }
    setActiveSection(section);
  };

  const handleOpenTask = (projectId: number, taskId: number) => {
    setSelectedProjectId(projectId);
    setFocusTaskId(taskId);
    setActiveSection('kanban');
  };

  const handleOpenSprint = (projectId: number, sprintId: number) => {
    setSelectedProjectId(projectId);
    setFocusSprintId(sprintId);
    setActiveSection('kanban');
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Initializing ProjectFlow...
      </div>
    );
  }

  if (!user) {
    return <AuthGate needsBootstrap={needsBootstrap} onAuthenticated={handleAuthenticated} />;
  }

  return (
    <AppShell
      user={user}
      activeSection={activeSection}
      onSelectSection={setActiveSection}
      projects={projects}
      selectedProjectId={selectedProjectId}
      onSelectProjectId={setSelectedProjectId}
      notifications={notifications}
      onMarkNotificationRead={handleMarkNotificationRead}
      onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
      onNavigate={handleNavigate}
      onOpenTask={handleOpenTask}
      onLogout={handleLogout}
    >
      {activeSection === 'dashboard' && (
        <DashboardView
          onNavigate={handleNavigate}
          onOpenTask={handleOpenTask}
          refreshTrigger={refreshTrigger}
        />
      )}
      {activeSection === 'my-day' && (
        <MyDayView onWorkspaceChanged={loadWorkspace} onOpenTask={handleOpenTask} />
      )}
      {activeSection === 'projects' && (
        <ProjectsView
          user={user}
          projects={projects}
          teamMembers={workload}
          onRefresh={loadWorkspace}
          onOpenBoard={handleNavigate}
        />
      )}
      {activeSection === 'kanban' && (
        <KanbanView
          projects={projects}
          selectedProjectId={selectedProjectId}
          onWorkspaceChanged={loadWorkspace}
          onGoToProjects={() => setActiveSection('projects')}
          focusTaskId={focusTaskId}
          onConsumeFocusTask={() => setFocusTaskId(null)}
          initialSprintFilter={focusSprintId}
          onConsumeSprintFilter={() => setFocusSprintId(null)}
        />
      )}
      {activeSection === 'milestones' && (
        <MilestonesView
          projects={projects}
          selectedProjectId={selectedProjectId}
          onWorkspaceChanged={loadWorkspace}
          onGoToProjects={() => setActiveSection('projects')}
          onOpenSprintBoard={handleOpenSprint}
        />
      )}
      {activeSection === 'devtrack' && (
        <DevTrackView
          projects={projects}
          selectedProjectId={selectedProjectId}
          onWorkspaceChanged={loadWorkspace}
          onGoToProjects={() => setActiveSection('projects')}
          onOpenTask={handleOpenTask}
        />
      )}
      {activeSection === 'team' && (
        <TeamView
          user={user}
          workload={workload}
          allUsers={allUsers}
          selectedProjectId={selectedProjectId}
          onRefresh={loadWorkspace}
        />
      )}
      {activeSection === 'deadline-iq' && (
        <DeadlineIQView
          selectedProjectId={selectedProjectId}
          onWorkspaceChanged={loadWorkspace}
          onNavigate={handleNavigate}
          onOpenTask={handleOpenTask}
        />
      )}
      {activeSection === 'ai-planner' && (
        <AIPlannerView
          projects={projects}
          selectedProjectId={selectedProjectId}
          onWorkspaceChanged={loadWorkspace}
          onGoToProjects={() => setActiveSection('projects')}
        />
      )}
      {activeSection === 'analytics' && (
        <AnalyticsView
          selectedProjectId={selectedProjectId}
          projectsCount={projects.length}
          onGoToProjects={() => setActiveSection('projects')}
        />
      )}
      {activeSection === 'activity' && (
        <ActivityView
          projects={projects}
          selectedProjectId={selectedProjectId}
          onNavigate={handleNavigate}
          onOpenTask={handleOpenTask}
        />
      )}
      {activeSection === 'profile' && (
        <ProfileView
          user={user}
          onUserUpdated={setUser}
          onWorkspaceChanged={loadWorkspace}
        />
      )}
    </AppShell>
  );
}
