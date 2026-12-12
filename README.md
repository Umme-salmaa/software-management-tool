# ProjectFlow – Unified Project, Sprint, Risk & Team Management System

**ProjectFlow** is an integrated, web-based project and team management platform built around a single relational source of truth. It brings together project portfolio tracking, sprint capacity planning, Kanban execution with structured task dependencies, time logging with a live focus timer, QA-gated DevTrack bug/feature tracking, private personal productivity (**My Day**), deterministic **DeadlineIQ** risk scoring with one-click workload rebalancing, an **AI Task Planner** powered by Google Gemini, global command search, audit logging, and visual analytics with CSV exports.

> **Database Initialization Policy:** ProjectFlow launches with a **clean empty database** (`0` users, `0` projects, `0` sample rows). On first run, the first user bootstraps the workspace administrator account and creates projects, team members, skills, sprints, milestones, tasks, and issues from scratch.

---

## 1. Key Differentiators & Unique Capabilities

1. **DeadlineIQ Risk Engine + Smart Workload Rebalance Advisor**
   - Scores every accessible project from `0–100` (`Healthy`, `At Risk`, `Critical`) based on overdue tasks, deadlines within 48 hours, blocked work, unassigned urgent tasks, overdue milestones, critical DevTrack bugs, and **dependency cascade bottlenecks** (upstream unfinished tasks blocking multiple downstream deliverables).
   - Computes skill-matched, capacity-aware reassignment recommendations (`Overloaded > 85%` or unassigned urgent tasks → available project contributors with matching skills) and lets Project Managers / Admins apply reassignments in **one click** (`POST /api/deadline-iq/apply-rebalance`).
2. **Structured Task Dependencies & Completion Guard**
   - Model `"Blocked By"` relationships between project tasks with server-side **BFS circular-dependency prevention** (`400`) and a **completion gate** (`409 Conflict` listing incomplete blockers when moving a blocked task to `Done`, with an explicit `"Complete Anyway"` override option).
3. **My Day Focus Session Timer & Atomic Time Logs**
   - **My Day** strictly isolates private personal to-dos and reminders (`is_personal = 1`) from team workloads and project metrics while giving each user an inline status switcher and built-in **Focus Session Timer** that logs elapsed work directly into `task_time_logs`, atomically syncing `tasks.actual_hours`.
4. **Sprint Capacity Telemetry**
   - Sprints automatically compare total estimated task hours against allocated team member capacity across the sprint duration (`plannedHours` vs. `teamAvailableHours`), flagging over-committed sprints before execution starts.
5. **AI Task Planner (Human-in-the-Loop Staging)**
   - Uses `@google/genai` (`gemini-4-hydrogen`) server-side to convert natural-language briefs into structured milestones, tasks, 1-level subtasks, and skill/capacity-aware assignee recommendations—staged in an editable preview with **target sprint selection** and custom task/subtask rows before transactional commit.
6. **Global Quick Search (`Ctrl+K` / `Cmd+K`) & Full Audit Explorer**
   - Instant cross-module command palette searching projects, tasks, milestones, issues, and strictly the caller's own personal tasks, paired with a filterable workspace **Audit Activity** view.

---

## 2. Core Modules

| # | Module | Key Capabilities |
|---|--------|------------------|
| 0 | **Auth, Bootstrap & Security** | First-run Admin bootstrap, member registration, `scrypt` password hashing, in-memory Bearer + `HttpOnly` signed session cookie (`pf_session`), CSRF header/origin verification, sliding-window login brute-force rate limiting (`429`), and two-tier global + project RBAC. |
| 1 | **Unified Dashboard** | Live KPI cards, Project Health & DeadlineIQ summary table, My Day snapshot with deep-links to Kanban tasks, upcoming milestones, and recent audit trail link. |
| 2 | **Projects & Roster Allocation** | Project lifecycle (`planning`, `active`, `on_hold`, `completed`, `archived` tucked behind the Archived filter), unique project codes, date validation, and per-project role (`manager`, `developer`, `designer`, `qa`, `viewer`) + allocation %. |
| 3 | **Kanban Board & Task Execution** | Drag-and-drop 4-column board (`todo`, `in_progress`, `in_review`, `done`) + List view, 1-level subtask hierarchy, optimistic concurrency (`version` lock), Blocked-By dependencies, comments, and time log ledger. |
| 4 | **Milestones & Sprint Capacity** | Stage-gate milestones with derived task progress alongside sprint capacity vs. team available hours telemetry and direct board launch shortcuts. |
| 5 | **My Day (Private Productivity)** | Strictly isolated personal to-dos (`project_id IS NULL`), personal reminders, assigned project tasks with inline status dropdowns, and live Focus Session Timer. |
| 6 | **DevTrack (Bugs & Features)** | Bug/feature tracking with severity, reproduction steps, environment, QA/PM/Admin closure verification (`verified_by`, `verified_at`), direct Kanban task deep-links, and transactional **Convert to Task**. |
| 7 | **Team & Skills Matrix** | Directory, normalized skill catalog (`skills`, `user_skills`), weekly hour capacities, and live workload bands (`<60%` Underloaded, `60–85%` Optimal, `>85%` Overloaded). |
| 8 | **DeadlineIQ & Rebalancer** | Health breakdown, Dependency Cascade Risks, deduplicated alert sync, and one-click Workload Rebalance Advisor. |
| 9 | **AI Task Planner** | Gemini-powered structured plan staging (`draft` → editable preview with target sprint + manual custom rows → atomic `applied` commit). Gracefully optional when `GEMINI_API_KEY` is omitted. |
| 10 | **Analytics & Exports** | 6 Chart.js dashboards + formula-injection-safe CSV exports (`tasks`, `sprints`, `issues`, `workload`) + one-click **Copy Executive Brief** Markdown generator. |
| 11 | **Audit Activity Explorer** | Filterable chronological ledger of workspace actions across projects, entity types (`task`, `issue`, `milestone`, `sprint`, `project`, `ai_plan`), and text queries. |

---

## 3. Technology Stack & Architectural Continuity Note

Original Phase 0 planning documents (`public/assets/aistudio/`) proposed a Python/Flask + MySQL logical design. Because the Google AI Studio execution environment runs **Node.js v22** without Python `pip`/Flask or MySQL server binaries, the project was adapted—preserving every logical layer, 3NF relational constraint, RBAC rule, calculation engine, and security boundary—to the native TypeScript stack on port `3000`:

| Layer | Implementation | Responsibility |
|-------|----------------|----------------|
| **Presentation (`src/`)** | React 19, TypeScript, Tailwind CSS v4, Chart.js, Lucide Icons | Modular SPA (`12` feature views + `AppShell` + `AuthGate`), communicating strictly via `src/lib/api.ts` JSON/blob fetches. |
| **API & Security (`server.ts`, `server/routes/api.ts`, `server/security.ts`)** | Express | Request parsing, positive-integer ID & date validation, CSRF protection, login rate limiting, active-account + RBAC middleware, CSV formula sanitization, and safe JSON error boundaries. Zero raw SQL in route handlers. |
| **Domain Services (`server/services/`)** | `engines.ts`, `aiPlanner.ts` | Progress calculations, sprint capacity math, workload utilization bands, DeadlineIQ scoring, dependency cascade detection, rebalance heuristics, and Gemini structured planning. |
| **Data Access (`server/models/workspaceModel.ts`)** | Parameterized Repository Pattern | Typed model classes (`AuthModel`, `TeamModel`, `ProjectModel`, `MilestoneSprintModel`, `TaskModel`, `IssueModel`, `NotificationAndAuditModel`, `AnalyticsModel`, `SearchModel`). |
| **Database (`server/db.ts`, `database/schema/schema.sql`)** | Node 22 built-in `node:sqlite` (`DatabaseSync`) | 15-table 3NF schema in WAL mode with `PRAGMA foreign_keys = ON`. Supports `PROJECTFLOW_DB_PATH=:memory:` for isolated automated tests. |

---

## 4. Directory Structure

```text
.
├── server.ts                         # Express + Vite middleware / static serving entry point (port 3000)
├── server/
│   ├── db.ts                         # SQLite initialization, schema bootstrap, migrations & indexes
│   ├── security.ts                   # scrypt hashing, HMAC sessions, CSRF, rate limiter, CSV escaping
│   ├── models/workspaceModel.ts      # Parameterized SQL data-access repositories
│   ├── services/
│   │   ├── engines.ts                # Progress, sprint capacity, workload, DeadlineIQ & rebalance engines
│   │   └── aiPlanner.ts              # Server-side @google/genai planner & transactional apply
│   └── routes/api.ts                 # Authenticated /api/* REST router
├── database/schema/schema.sql        # Canonical 15-table DDL reference
├── src/
│   ├── App.tsx                       # Root state, auth bootstrap, deep-linking & view router
│   ├── types.ts                      # Shared TypeScript interfaces
│   ├── lib/api.ts                    # Typed fetch client + ApiError (409 conflict payloads)
│   ├── components/
│   │   ├── AppShell.tsx              # Sidebar nav, project scope, alerts drawer & Ctrl+K search palette
│   │   └── AuthGate.tsx              # First-run admin bootstrap, sign-in & member registration
│   └── views/                        # 12 workspace modules (Dashboard, MyDay, Projects, Kanban, Milestones,
│                                     # DevTrack, Team, DeadlineIQ, AIPlanner, Analytics, Activity, Profile)
├── tests/projectflow.test.ts         # Automated backend & engine verification suite (node:test)
├── docs/                             # Synced engineering & product specifications
│   ├── ai.md
│   ├── PRD.md
│   ├── DATABASE_DESIGN.md
│   └── SYSTEM_ARCHITECTURE.md
└── public/assets/aistudio/           # Original uploaded planning & charter documents
```

---

## 5. Setup, Environment & Verification Commands

### Environment Variables (`.env.example`)
- `GEMINI_API_KEY`: Optional server-side Google Gemini API key for the AI Task Planner (`gemini-4-hydrogen`). All other workspace features work even if unset.
- `SESSION_SECRET`: Recommended server-side HMAC secret in production (auto-generates a secure ephemeral secret in development if omitted).
- `PROJECTFLOW_DB_PATH`: Optional SQLite file path override (defaults to `projectflow.db`; tests use `:memory:`).

### Local Commands
```bash
# 1. Install dependencies
npm install

# 2. Run the full automated backend, RBAC, engine & security test suite (in-memory DB)
PROJECTFLOW_DB_PATH=:memory: npx tsx --test tests/projectflow.test.ts

# 3. Typecheck and build the frontend bundle
npm run lint
npm run build

# 4. Start the development server (port 3000)
npm run dev
```

---

## 6. Synced Documentation Index
- [`docs/ai.md`](docs/ai.md) — Engineering charter, resolved decisions, and layering rules.
- [`docs/PRD.md`](docs/PRD.md) — Product requirements, roles, and implemented module catalog.
- [`docs/DATABASE_DESIGN.md`](docs/DATABASE_DESIGN.md) — 15-table 3NF schema, constraints, and index overview.
- [`docs/SYSTEM_ARCHITECTURE.md`](docs/SYSTEM_ARCHITECTURE.md) — Layered architecture diagram, security controls, and test verification coverage.
