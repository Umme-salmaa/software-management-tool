# ProjectFlow — Database Design Document (Synced)

**Engine:** SQLite via Node 22 `node:sqlite` (`DatabaseSync`, `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`)  
**Schema Source:** `database/schema/schema.sql` & `server/db.ts`  
**Initial State:** Clean empty schema (zero predefined users, skills, or projects).

## 15-Table 3NF Schema Overview
1. **Identity & Skills:**
   - `users` (`id`, `full_name`, `email` UNIQUE, `password_hash`, `role` CHECK `admin|pm|member`, `job_title`, `weekly_capacity_hours`, `is_active`, timestamps)
   - `skills` (`id`, `name` UNIQUE, `category`)
   - `user_skills` (`user_id`, `skill_id`, `proficiency` CHECK `beginner|intermediate|advanced|expert`, PK `(user_id, skill_id)`)
2. **Projects & Delivery Structure:**
   - `projects` (`id`, `code` UNIQUE, `name`, `description`, `status`, `start_date`, `end_date`, `owner_id`)
   - `project_members` (`project_id`, `user_id`, `project_role` CHECK `manager|developer|designer|qa|viewer`, `allocation_pct`, PK `(project_id, user_id)`)
   - `milestones` (`id`, `project_id`, `title`, `description`, `due_date`, `status`)
   - `sprints` (`id`, `project_id`, `name`, `goal`, `start_date`, `end_date`, `status`)
3. **Execution, Dependencies, Time Logs & Issue Tracking:**
   - `tasks` (`id`, `project_id`, `milestone_id`, `sprint_id`, `parent_task_id`, `title`, `description`, `status`, `priority`, `assignee_id`, `created_by`, `estimated_hours`, `actual_hours`, `due_date`, `is_personal`, `is_blocked`, `blocker_reason`, `version`, timestamps) — enforces `CHECK ((is_personal = 1 AND project_id IS NULL) OR (is_personal = 0 AND project_id IS NOT NULL))`.
   - `task_dependencies` (`task_id`, `depends_on_task_id`, `created_by`, `created_at`, PK `(task_id, depends_on_task_id)`, `CHECK (task_id <> depends_on_task_id)`) — stores acyclic "Blocked By" edges with `ON DELETE CASCADE` and index `idx_task_dependencies_upstream` on `depends_on_task_id`.
   - `task_time_logs` (`id`, `task_id`, `user_id`, `hours` `CHECK (hours > 0 AND hours <= 24)`, `note`, `logged_date`, `created_at`) — indexed by `idx_time_logs_task_date` on `(task_id, logged_date DESC)`; writes/deletes atomically sync `tasks.actual_hours`.
   - `task_comments` (`id`, `task_id`, `user_id`, `body`, `created_at`)
   - `issues` (`id`, `project_id`, `issue_type` `bug|feature`, `title`, `description`, `severity`, `status`, `steps_to_reproduce`, `environment`, `expected_behavior`, `actual_behavior`, `reported_by`, `assigned_to`, `linked_task_id`, `verified_by`, `verified_at`, timestamps)
4. **Alerts, AI Staging & Audit:**
   - `notifications` (`id`, `user_id`, `project_id`, `category`, `dedup_key`, `title`, `message`, `due_at`, `is_read`, `created_at`) with partial unique index `idx_notifications_dedup` on `(user_id, dedup_key)`.
   - `ai_plans` (`id`, `project_id`, `created_by`, `prompt_text`, `generated_json`, `status` `draft|applied|discarded`, timestamps)
   - `activity_logs` (`id`, `project_id`, `user_id`, `action`, `entity_type`, `entity_id`, `summary`, `created_at`) with `ON DELETE RESTRICT` on `user_id` and index `idx_activity_logs_project` on `(project_id, created_at DESC)`.
