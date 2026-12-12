# ProjectFlow — Product Requirements Document (Synced)

**Status:** Implemented & Verified (reconciled from uploaded `PRD_c7c3e52f.md`, `ai_6d7574d1.md`, `README_ab640b67.md`, and explicit user directives)

## 1. Product Purpose
**ProjectFlow** is a unified AI-powered project and team management web application bringing project planning, sprint capacity planning, task/dependency execution, time logging, team workload rebalancing, milestone tracking, private personal productivity, deadline monitoring, software issue tracking, audit exploration, and analytics onto a single relational dataset.

## 2. User Roles & Permissions
- **Global Roles (`users.role`):**
  - `admin`: First-run administrator bootstrap, user/role provisioning, full visibility across all projects, analytics, exports, and audit explorer.
  - `pm` (Project Manager): Create/manage projects, allocate members, manage milestones/sprints, run AI Task Planner, apply DeadlineIQ workload rebalances, convert DevTrack issues to tasks.
  - `member` (Team Member): Self-registration (after admin bootstrap) or admin provisioning; access assigned projects, manage own private My Day workspace, update tasks, manage dependencies, log time, report DevTrack issues.
- **Project-Level Roles (`project_members.project_role`):**
  - `manager`, `developer`, `designer`, `qa` (required along with `manager`/`admin` to verify and close DevTrack issues), `viewer` (read-only within assigned projects).

## 3. Core Functional Modules Implemented
0. **Authentication & Bootstrap:** First-run workspace administrator creation (`POST /api/auth/bootstrap-admin`), member registration (`POST /api/auth/register`), login with brute-force rate limiting (`429`), and profile/skill management. Database initializes cleanly with zero predefined sample data.
1. **Unified Dashboard:** 4 KPIs (`Active Projects`, `Open Tasks`, `Overdue Tasks`, `Open Issues`), DeadlineIQ project health overview, assigned open tasks with direct Kanban deep-links, private My Day checklist, upcoming milestones, and recent activity feed linked to the full Audit Explorer.
2. **Project Management:** Lifecycle states (`planning`, `active`, `on_hold`, `completed`, `archived` tucked into its dedicated filter tab), unique project codes, date validation, and team allocation percentages.
3. **Task, Dependency & Sprint Execution:** Sprints (`planned`, `active`, `completed`) with planned-vs-available **Sprint Capacity** telemetry, tasks, 1-level subtask depth enforcement (`parent_task_id`), optimistic concurrency (`version`), blocker flags, **Blocked-By task dependencies** (BFS cycle check + `409` incomplete-blocker completion guard with override), atomic **Time Logs**, task comments, and 4-column drag-and-drop Kanban board + list view.
4. **Team Management:** Normalized skill catalog (`skills`, `user_skills`), weekly hour capacities, and live workload bands (`<60%` Underloaded, `60–85%` Optimal, `>85%` Overloaded).
5. **Milestone & Timeline Management:** Stage-gate milestones with derived task completion percentages and chronological sprint capacity & progress cards.
6. **Personal Productivity ("My Day"):** Strictly private personal tasks (`is_personal = 1`, `project_id IS NULL`) and personal deadline reminders isolated from other users, search, team workload, and project progress; plus inline status switcher and a **Focus Session Timer** logging elapsed sessions directly to project task time logs.
7. **DeadlineIQ Risk Engine & Rebalance Advisor:** Deterministic `0–100` project health scoring (`Healthy`, `At Risk`, `Critical`), **Dependency Cascade Risks**, deduplicated upcoming/overdue alerts, and a **Smart Workload Rebalance Advisor** with one-click skill/capacity-aware reassignment (`POST /api/deadline-iq/apply-rebalance`).
8. **DevTrack:** Bug & feature request tracking with severity, reproduction steps, environment, QA closure verification (`verified_by`, `verified_at`), clickable Kanban deep-links for linked tasks, and transactional "Convert to Task" linkage (`linked_task_id`).
9. **AI Task Planner:** Server-side `@google/genai` (`gemini-4-hydrogen`) structured JSON breakdown of project briefs into staged milestones, tasks, 1-level subtasks, and skill/capacity-aware assignee recommendations (`ai_plans` `draft` → editable preview with **target sprint selection** and custom task/subtask rows → transactional `applied`).
10. **Reports, CSV Exports & Executive Briefs:** Read-only Chart.js visualizations (task status, task priority, open issue severity, team workload vs. capacity, milestone completion, sprint completion), formula-safe CSV exports (`tasks`, `sprints`, `issues`, `workload`), and copyable Markdown executive briefs.
11. **Global Quick Search (`Ctrl+K`) & Audit Activity Explorer:** Workspace-wide command palette (`/api/search`) respecting project RBAC and private personal task isolation, plus a filterable chronological Audit Explorer (`/api/activity`).

## 4. Non-Functional & Security Requirements
- Zero hardcoded secrets (`GEMINI_API_KEY` and `SESSION_SECRET` server-side only).
- Salted `crypto.scryptSync` password hashing, HMAC-SHA256 Bearer tokens + `HttpOnly` signed cookies with CSRF verification, login brute-force rate limiting, server-side RBAC on every `/api/*` route, CSV formula-injection neutralization, parameterized SQL only, and safe API error responses without stack/SQL exposure.
- Graceful degradation when `GEMINI_API_KEY` is unconfigured or unavailable: all core modules remain operational.
