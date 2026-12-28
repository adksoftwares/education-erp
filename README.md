# Good Shepherd & Victorian Academy — Education ERP

Responsive React + Vite frontend for a centralized, browser-based, multi-branch Education Management System.

## Run locally

1. Install Node.js 20+.
2. Run `npm install`.
3. Run `npm run dev` and open the local Vite URL.

## Current milestones

### Frontend
- Responsive individual sign-in and role-specific workspaces for Director, Branch Manager, Accountant, Teacher, Student and Parent.
- Live role dashboard summaries for branch operations, finance, teacher workloads and linked learner records, filtered by Supabase row-level security.
- Branch switcher for Good Shepherd International School and Victorian Academy.
- Supabase Auth sign-in, session restoration/refresh and sign-out.
- Authenticated PostgREST data-access helpers and branch-aware live record loading.
- Student directory reads live student records; authorized branch managers/director can register and edit student profiles.
- Authorized branch managers/director can edit teacher employment profiles without changing account identity or institution assignment.
- Managers can maintain courses, classes, timetable entries and examination details; Finance-authorized accounts can create, edit and activate institution fee structures.
- Dedicated enrolment and teacher-assignment registers let managers review class rosters, end/reactivate enrolments and deactivate/reactivate teacher-class access.
- Finance-authorized users can bulk-apply fee structures to matching active students, generating auditable fee accounts while preventing duplicate charges for the same period.
- Director and branch-scoped manager account lifecycle controls for deactivating/reactivating permitted institution memberships, with database-enforced role and self-lockout protections.
- Demo previews are explicitly labelled and are not presented as saved database records.
- Operational workspaces cover student/teacher records, courses, classes, enrolments, teacher assignments, timetable, attendance and correction approvals, examinations and marks, fee structures and student fee accounts, payment receipts/reversals, payroll, reports, documents, notifications, audit trail and approvals.

### Backend foundation added
- Initial Supabase/PostgreSQL schema migration under `supabase/migrations/`.
- Branches, Academy divisions, profiles and branch memberships.
- Student/parent/teacher, course/class/timetable and academic record tables.
- Attendance submissions with separate correction requests.
- Branch-separated finance records and append-only payment records.
- Teacher class rates, class records and salary statement workflow tables.
- Notifications, approval requests and audit log.
- Row Level Security policies implementing the core branch and role boundaries.

## Non-negotiable access boundaries

- One Director/Super Admin oversees both branches.
- Good Shepherd and Victorian Academy data are isolated by branch.
- Victorian Academy divisions are IELTS, Diploma Courses, Evening Classes and Abacus.
- Accountant finance access is Good Shepherd only; Victorian Academy finance is managed by its manager.
- Only Director/relevant branch manager can create or edit student registration.
- Teachers submit attendance; submitted attendance cannot be directly edited or deleted by client users. Corrections go through a manager-reviewed request.
- Students and parents receive read-only access to their own/verified linked information. Examination marks are released automatically when the examination is published.
- Payments are append-only; finance users create audited reversal records instead of editing or deleting original payments. Each reversal receives its own receipt number.
- Teacher salary is generated from completed and approved classes and the effective class rate. Duplicate teacher-period statements are blocked; only managers can approve drafts and only the Director can authorize or mark them paid.

## Backend setup

See [docs/supabase-setup.md](docs/supabase-setup.md) and copy `.env.example` to `.env` for local development.

**Deployment status:** Connected to the provisioned Education ERP Supabase project (`zkatyxfqtdnarljfemrj.supabase.co`) and deployed to Vercel (`https://education-erp-xi.vercel.app`). Schema migrations in `supabase/migrations/` and Edge Functions (`invite-user`, `manage-user`) power live authentication, PostgreSQL Row Level Security (RLS), and branch-isolated operations. Re-apply any new migration files in filename order whenever upgrading an environment.


## Live data connection

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting environment (matching the Supabase origin allowed in `vercel.json` Content Security Policy). Apply every SQL migration in `supabase/migrations/` in filename order, then configure Auth and deploy the `invite-user` and `manage-user` Edge Functions. All implemented workspaces use authenticated Supabase requests and database RLS. Never place a service-role key in browser environment variables.


## Secure user invitations & account management

The repository includes secure Edge Functions at `supabase/functions/invite-user/index.ts` and `supabase/functions/manage-user/index.ts`. Deploy both to the Supabase project with `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and optional extra `APP_ORIGIN` values configured as server-side function secrets. The service-role key must never be added to Vite/browser environment variables. Both functions validate the caller's access token, enforce Director / Branch Manager institution scopes, run account updates and institution moves inside a transactional PostgreSQL RPC (`admin_transfer_or_update_account`), enforce academic/financial retention before permanent account deletion, revoke active sessions on admin password reset, and fail loudly if audit logging fails.


## Frontend and production baseline

- React, Vite and the React plugin are pinned to exact versions; `package-lock.json` is kept in sync for repeatable CI installs.
- `package.json` runs `npm test` automatically via `prebuild` before every `vite build`, so GitHub Actions (`npm ci` + `npm run build`) and Vercel builds verify SQL migration/RLS/RPC invariants, finance/role/CSV unit logic, and `vercel.json` CSP alignment automatically.
- `vercel.json` serves the SPA fallback and applies strict browser security headers, pinning `connect-src` and `img-src` to `https://zkatyxfqtdnarljfemrj.supabase.co` (checked against `VITE_SUPABASE_URL` by `npm test`).
- The frontend includes keyboard skip navigation, visible focus states, reduced-motion support, responsive mobile navigation, a startup state, a rendering-error boundary and visible dashboard data errors.
- Dashboard data failures are surfaced instead of being silently represented as empty/zero records.
- **Verification status:** Automated offline checks (`npm test`) pass in CI and locally. Live role checks (`tests/security-matrix-live.test.mjs` with `ERP_LIVE_SECURITY_TESTS=1` plus browser QA) were verified against live Supabase for the 5 non-Director test roles (VA Manager, GSIS Accountant, Teacher, Student, Parent). Director interactive verification, custom SMTP email delivery, and live CI execution with protected secrets remain tracked in [docs/production-release-checklist.md](docs/production-release-checklist.md).


## Teacher availability and automatic timetable

- Teachers maintain their recurring weekly free-hour grid: Sunday–Saturday, 09:00–18:00, one-hour slots.
- Institution managers and the Director can view teacher availability for planning.
- Managers add one or more batch/class + subject + teacher + weekly lesson count rows, generate a conflict-aware preview, then publish the timetable.
- The scheduler respects teacher availability, existing teacher/class/room bookings and the one-hour slot rule. Database exclusion constraints remain the final protection against overlapping sessions, and alert notifications are generated when published slots are edited or deleted.
- Teachers see their own teaching timetable; students see published timetable entries only for their enrolled classes.


## Teacher course modules

The Course Modules workspace lets teachers publish subject-wise lesson modules with written notes and an optional downloadable attachment (PDF, Office documents, images, text or MP4; 30 MB maximum). Teachers can edit their own modules, while branch managers and the Director can edit modules in their permitted institution scope. Students can view and download published material but cannot create or edit it.

Apply `supabase/migrations/20261212100000_teacher_course_modules.sql` after the earlier core and role-security migrations. It creates the module metadata table, row-level permissions and a private `course-modules` Storage bucket. Downloads require an authenticated account with membership in the module's institution.
