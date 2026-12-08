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
- Management workspaces are scaffolded for teachers, courses/divisions, timetable, attendance, examinations, fees/payments, payroll, reports, documents, notifications, audit trail and approvals.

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

See [docs/supabase-setup.md](docs/supabase-setup.md) and copy `.env.example` to `.env` after creating a Supabase project.

**Deployment status:** no Supabase project credentials were provided, so the migration has been committed as source code only. It has not been applied to a live database. No real student/staff records or production credentials are included.


## Live data connection

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting environment. Apply the SQL migration in `supabase/migrations/` to a dedicated Education ERP Supabase project, then create Auth users and corresponding `profiles` and `branch_memberships` records. Never place a service-role key in browser environment variables. The live student workspace uses the authenticated session and database RLS; other modules remain staged until their complete create/update workflows are implemented.


## Secure user invitations

The repository includes the director-only Edge Function at `supabase/functions/invite-user/index.ts`. Deploy it to the dedicated Education ERP Supabase project and configure the function secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `APP_ORIGIN`. The service-role key must remain a server-side function secret and must never be added to Vite/browser environment variables. The function validates the caller's Supabase access token, requires an active Director profile, sends an Auth invitation, and creates the profile and branch membership. The function source is committed but has not been deployed because no Education ERP Supabase project is connected.
