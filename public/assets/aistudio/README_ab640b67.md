# ProjectFlow – AI-Powered Project & Team Management System

**ProjectFlow** is a unified, web-based project and team management platform designed to streamline software and team workflows—from initial project planning and AI-assisted task breakdown to Kanban execution, milestone tracking, bug management, personal productivity, deadline risk monitoring, and visual analytics.

> **Current Project Stage:** **Preparation & Architecture Planning (Phase 0)**  
> This repository currently contains the planned folder architecture and complete technical documentation. No application code or database schemas have been implemented yet; implementation will begin after architectural decisions are reviewed and approved.

---

## 1. Project Purpose & Differentiator

Many teams rely on disconnected tools for task boards, bug tracking, personal to-dos, milestone schedules, and progress reports. **ProjectFlow** unifies these workflows around a **single source of truth** in one cohesive dashboard.

Its key differentiator is the **AI Task Planner**, which converts natural-language project descriptions into structured milestones, tasks, subtasks, skill-matched assignee recommendations, and realistic timeline suggestions—while keeping human Project Managers in full control via a preview-and-edit staging step.

---

## 2. Core Modules

| # | Module | Summary |
|---|--------|---------|
| 0 | **Authentication & RBAC** *(Core)* | Login, registration/user provisioning, session security, and role-based access control (`Admin`, `Project Manager`, `Team Member`). |
| 1 | **Project Management** | Create, configure, archive, and monitor projects with member allocation and high-level health summaries. |
| 2 | **Task & Sprint Management** | Manage sprints, tasks, subtasks, priorities, assignees, comments, and an interactive drag-and-drop Kanban board. |
| 3 | **Team Management** | Maintain team directory, member skills, weekly hour capacities, task assignments, and live workload utilization. |
| 4 | **Milestone & Timeline Management** | Define project stage gates, link tasks to milestones, track auto-computed completion, and visualize timelines. |
| 5 | **Personal Productivity** | Individual "My Day" workspace aggregating assigned project tasks, personal to-dos, and personal deadline reminders. |
| 6 | **DeadlineIQ** | Deterministic delay-risk engine monitoring overdue tasks, approaching deadlines, blocked work, and overall project health scores. |
| 7 | **DevTrack** | Software issue tracking for bugs (with severity & reproduction steps) and feature requests, convertible into sprint tasks. |
| 8 | **AI Task Planner** | LLM-powered planner that generates structured task hierarchies, workload-aware assignee suggestions, and schedules from project briefs. |
| 9 | **Reports & Analytics** | Interactive Chart.js dashboards for project progress, sprint velocity, task status breakdown, bug trends, and team workload. |

---

## 3. Technology Stack

| Layer | Technology | Rationale |
|-------|------------|-----------|
| **Frontend** | HTML5, CSS3, Vanilla JavaScript, Bootstrap 5 *(optional/recommended)* | Clean, beginner-friendly, zero frontend build-tool overhead while supporting interactive AJAX/Kanban workflows. |
| **Visualizations** | Chart.js | Lightweight, responsive charts for analytics, workload distribution, and deadline trends. |
| **Backend** | Python 3.x + Flask | Modular Blueprint-based MVC architecture suitable for clean separation of concerns. |
| **Database** | MySQL 8.x | Relational integrity with foreign keys, transactions, and structured reporting queries. |
| **AI Integration** | Google Gemini API *(or compatible LLM API)* | Structured JSON output for task breakdown, timeline estimation, and skill matching. |
| **Version Control** | Git & GitHub | Standard branching, commit history, and collaborative review. |

---

## 4. Directory Structure

```text
Software_Management_App/            # ProjectFlow Root Directory
├── frontend/                       # Presentation Layer (Jinja2 Templates & Static Assets)
│   ├── templates/                  # Server-rendered HTML templates organized by module
│   │   ├── auth/                   # Login, registration, password/profile views
│   │   ├── dashboard/              # Unified role-aware main dashboard
│   │   ├── projects/               # Project list, create/edit forms, project overview
│   │   ├── tasks/                  # Kanban board, task list, task detail & sprint views
│   │   ├── team/                   # Team directory, skills & workload matrix
│   │   ├── milestones/             # Milestone tracker & timeline/Gantt-style view
│   │   ├── productivity/           # Personal "My Day", personal tasks & reminders
│   │   ├── deadline_monitor/       # DeadlineIQ risk dashboard & delay alerts
│   │   ├── bug_tracker/            # DevTrack bug & feature request views
│   │   ├── ai_planner/             # AI prompt form, generated plan preview & history
│   │   ├── analytics/              # Reports & Chart.js visualization pages
│   │   ├── components/             # Reusable Jinja2 partials (navbar, sidebar, modals, cards)
│   │   └── errors/                 # Custom HTTP error pages (403, 404, 500)
│   └── static/
│       ├── css/                    # Modular stylesheets (base, layout, components, kanban)
│       ├── js/                     # Modular vanilla JS (API helper, Kanban, charts, AI UI)
│       ├── images/                 # App logos, illustrations, avatars
│       └── icons/                  # Custom SVG/UI icons
├── backend/                        # Application Layer (Flask MVC-Inspired Structure)
│   ├── routes/                     # Flask Blueprints mapping URLs to controllers (SSR + JSON API)
│   ├── controllers/                # Request parsing, validation, response formatting
│   ├── services/                   # Business logic (progress, workload, DeadlineIQ, AI client)
│   ├── models/                     # Data access layer / MySQL entities & queries
│   ├── middleware/                 # Auth decorators, RBAC guards, project-access checks
│   └── utils/                      # Shared helpers (date math, JSON validators, formatters)
├── database/                       # Persistence Assets
│   ├── schema/                     # SQL DDL scripts for tables, indexes, constraints
│   ├── migrations/                 # Incremental schema change scripts
│   └── seeds/                      # Sample development/demo data scripts
├── config/                         # Environment & application configuration classes
├── docs/                           # Architecture & Planning Documentation
│   ├── project_ideation.md         # Requirements analysis, roles, overlaps & page specs
│   ├── architecture.md             # System architecture, module flows & calculation engines
│   ├── database_design.md          # ER model, schema specification & query patterns
│   ├── module_documentation.md     # Detailed module specs, routes & business rules
│   └── development_roadmap.md      # Phased build plan, dependencies & approval checklist
└── tests/                          # Automated unit and integration tests (planned)
```

> **Note:** Runtime entry files (`run.py`, `requirements.txt`, `.env.example`, `.gitignore`) will be added in **Phase 1 (Foundation & Setup)** once the technical decisions in the documentation are approved.

---

## 5. Planned Setup Overview (For Phase 1 Implementation)

Once implementation begins, the planned local development setup will follow these steps:

1. **Clone & Environment:** Create a Python virtual environment (`python -m venv venv`) and install dependencies from `requirements.txt` (Flask, MySQL driver, Gemini SDK, etc.).
2. **Configuration:** Copy `.env.example` to `.env` and configure `SECRET_KEY`, MySQL connection credentials (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`), and `GEMINI_API_KEY`.
3. **Database Initialization:** Run the DDL scripts in `database/schema/` against a local MySQL instance and optionally load demo fixtures from `database/seeds/`.
4. **Run Application:** Start the Flask development server via `python run.py` and access the app in the browser.

---

## 6. Documentation Index

1. [**Project Ideation & Requirements** (`docs/project_ideation.md`)](docs/project_ideation.md) — Product vision, user roles, RBAC matrix, overlap resolution, workflows, and page-by-page functionality.
2. [**System Architecture** (`docs/architecture.md`)](docs/architecture.md) — Flask MVC layered design, module interconnections, auth/security, AI pipeline, and progress/workload/DeadlineIQ engines.
3. [**Database Design** (`docs/database_design.md`)](docs/database_design.md) — ER diagram, 13-table MySQL schema specification, relationships, and indexing strategy.
4. [**Module Documentation** (`docs/module_documentation.md`)](docs/module_documentation.md) — Detailed feature specs, business rules, routes, and dependencies for every module.
5. [**Development Roadmap** (`docs/development_roadmap.md`)](docs/development_roadmap.md) — Recommended implementation sequence across 6 phases, testing strategy, and open decisions requiring approval.

