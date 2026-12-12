# ProjectFlow — System Architecture Document (Synced)

**Status:** Implemented & Verified (reconciled with `SYSTEM_ARCHITECTURE_020da193.md` and `ai_6d7574d1.md`)

## 1. Approved Runtime Adaptation for Google AI Studio
Because the Google AI Studio container provides Node.js v22 (`node:sqlite`, Express, Vite, React, TypeScript) without Python `pip`/Flask/MySQL binaries, the user approved adapting the logical layered architecture to the native Node/TypeScript runtime on port `3000`:

- **Presentation Layer (`src/`):** React 19 + TypeScript + Tailwind CSS + Chart.js SPA communicating strictly via JSON & CSV blob `fetch` (`src/lib/api.ts`) with in-memory Bearer tokens plus `HttpOnly` signed session cookie restoration on reload, `X-Requested-With` CSRF verification, `ApiError` conflict payload handling (`409`), and `Ctrl+K` global command search. Zero direct database access.
- **Request Handling & Security Layer (`server.ts`, `server/routes/api.ts`, `server/security.ts`):** Express router, `parsePositiveInt` & input validation, sliding-window login brute-force rate limiter (`429` + `Retry-After`), `requireAuth` / `requireRole` / project RBAC checks (`canAccessProject`, `canEditProjectContent`, `canManageProject`), CSV formula sanitization (`escapeCsvCell`), and a centralized `/api` error boundary sanitizing malformed JSON and internal errors. Zero direct `db.prepare(...)` SQL queries inside `server/routes/api.ts`.
- **Application / Business Logic Layer (`server/services/`):**
  - `engines.ts`: `computeProjectProgress`, `computeMilestoneProgress`, `computeSprintProgress`, `computeSprintCapacity`, `computeTeamWorkload`, `computeDeadlineIQForProject` (including `dependencyRisks`), `computeRebalanceSuggestions`, and `syncDeadlineNotificationsForUser`.
  - `aiPlanner.ts`: Server-side `@google/genai` (`gemini-4-hydrogen`) structured JSON planner, project-member verification for suggested assignees, `ai_plans` draft staging, and transactional plan application supporting optional `targetSprintId`.
- **Data Access Layer (`server/models/workspaceModel.ts`):** Encapsulates parameterized SQL repositories (`AuthModel`, `TeamModel`, `ProjectModel`, `MilestoneSprintModel`, `TaskModel`, `IssueModel`, `NotificationAndAuditModel`, `AnalyticsModel`, `SearchModel`).
- **Database Layer (`server/db.ts`, `database/schema/schema.sql`):** SQLite (`node:sqlite` `DatabaseSync`, `projectflow.db` with `PROJECTFLOW_DB_PATH` override for `:memory:` test isolation), 15-table 3NF schema, WAL mode, and `PRAGMA foreign_keys = ON`.

## 2. Logical Request Flow

```mermaid
flowchart TD
    U[User] --> P[Presentation Layer: React SPA src/]
    P -->|JSON + Bearer / Cookie| R[Request Handling: server.ts + server/routes/api.ts]
    R --> S[Security, Rate Limit & RBAC: server/security.ts]
    S --> B[Business Services: server/services/engines.ts & aiPlanner.ts]
    B --> D[Data Access Layer: server/models/workspaceModel.ts]
    R --> D
    D -->|Parameterized SQL| DB[(15-Table SQLite: server/db.ts)]
    B -->|Server-Side SDK| AI[Gemini API: gemini-4-hydrogen]
```

## 3. Automated Testing & Verification Log
- **Test Suite:** `tests/projectflow.test.ts` executed via `PROJECTFLOW_DB_PATH=:memory: npx tsx --test tests/projectflow.test.ts`.
- **Verified Coverage:**
  1. Empty-database initialization (`needsBootstrap: true`, `hasProjects: false`), pre-bootstrap registration guard (`400`), and unauthenticated rejection (`401`).
  2. Single-use admin bootstrap (`201`), duplicate bootstrap block (`409`), login verification (`200`/`401`), and `member` registration (`201`).
  3. Project RBAC enforcement (member blocked from project creation `403`, read-only `viewer` blocked from task/issue writes `403`).
  4. 1-level subtask depth limit (`400`) and optimistic task version conflict detection (`409`).
  5. Strict isolation of private `My Day` personal tasks (`is_personal = 1`) from other users (`403`) and exclusion from team workload, search, & project progress.
  6. Deterministic progress, team workload bands, and DeadlineIQ `0–100` scoring.
  7. DevTrack QA closure verification gate (`403` for developer, `200` for QA) and transactional issue-to-task conversion (`201`, duplicate `409`).
  8. Task dependencies (`POST/GET/DELETE`), BFS circular-dependency prevention (`400`), `409` incomplete-blocker completion guard + `force: true` override, and DeadlineIQ `dependencyRisks`.
  9. Atomic `task_time_logs` creation/deletion updating `tasks.actual_hours`, author/manager delete RBAC, and Sprint Capacity telemetry.
  10. DeadlineIQ Smart Workload Rebalance Advisor suggestions and `POST /api/deadline-iq/apply-rebalance`.
  11. AI Planner transactional apply with `targetSprintId`, Global Search (`/api/search`), and Audit Activity Explorer (`/api/activity`).
  12. Analytics summary datasets, formula-safe CSV exports (`/api/analytics/export`), sanitized JSON error boundaries (`400`), `HttpOnly` cookie CSRF/logout flow, and login brute-force rate limiting (`429` + `Retry-After`).
