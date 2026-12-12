# `ai.md` — Synced Project Status & Engineering Charter

**Original Charter Reference:** `public/assets/aistudio/ai_6d7574d1.md`  
**Current Phase Status:** Implementation, Unique Feature Expansion, Automated Verification, and Documentation Sync Complete

## Resolved Decisions (Approved During Google AI Studio Development)
1. **Runtime Stack:** Express + TypeScript (`server.ts`) + Node 22 built-in SQLite (`node:sqlite`, `projectflow.db`) + React 19 SPA (`src/`) + Tailwind CSS + Chart.js (`chart.js/auto`) + server-side `@google/genai` (`gemini-4-hydrogen`).
2. **Initial Data Policy:** Clean empty database (`projectflow.db` starts with 0 users, 0 projects, and 0 sample rows). Users bootstrap the first administrator and begin creating data from scratch.
3. **Registration & Roles:** Admin bootstrap on first run (`POST /api/auth/bootstrap-admin`), optional self-registration locked to `member` (`POST /api/auth/register`), admin user provisioning (`POST /api/team/members`), and two-tier global + project-level RBAC (`viewer` strictly read-only; `qa`/`manager`/`admin` gate DevTrack closure).
4. **Progress, Sprint Capacity & Workload Rules:** Project, milestone, and sprint progress computed dynamically from non-personal tasks (`Done / Total`). Sprint capacity compares planned task hours against pro-rated team allocated hours (`plannedHours` vs. `teamAvailableHours`). Team workload utilization uses open non-personal `estimated_hours / weekly_capacity_hours` (`<60%` Underloaded, `60–85%` Optimal, `>85%` Overloaded), powering DeadlineIQ's one-click **Smart Workload Rebalance Advisor**.
5. **Task Nesting, Dependencies, Time Logs & Concurrency:**
   - 1-level subtask depth enforced server-side (`400` on deeper nesting).
   - Optimistic concurrency enforced via `tasks.version` (`409` on conflict).
   - Structured `"Blocked By"` task dependencies (`task_dependencies`) enforce same-project integrity, BFS cycle rejection (`400`), and incomplete-blocker completion guards (`409` unless `force: true`).
   - Structured time logs (`task_time_logs`) atomically maintain `tasks.actual_hours` inside database transactions.
   - Personal tasks (`is_personal = 1`) stay strictly isolated to creator across My Day, Global Search, analytics, and workload engines.

## Layering & Security Verification Summary
- `server/routes/api.ts` delegates all database operations to `server/models/workspaceModel.ts` and domain engines in `server/services/`.
- Authentication supports in-memory `Authorization: Bearer` tokens and `HttpOnly` signed session cookies (`pf_session` with `X-Requested-With` / `Origin` CSRF verification on cookie mutations and `POST /api/auth/logout`), plus sliding-window login brute-force rate limiting (`429` + `Retry-After`).
- CSV exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, tab, CR) via `escapeCsvCell`.
- All `/api/*` handlers enforce parameterized SQL, `parsePositiveInt` ID checks, `requireAuth` active-account checks, RBAC permissions, date-range checks, and safe JSON error boundaries via `server.ts`.
- Verified via `PROJECTFLOW_DB_PATH=:memory: npx tsx --test tests/projectflow.test.ts`, `npm run lint`, and `npm run build`.
