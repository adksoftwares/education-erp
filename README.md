# Good Shepherd & Victorian Academy — Education ERP

Responsive React + Vite frontend for a centralized, browser-based, multi-branch Education Management System.

## Run locally

1. Install Node.js 20+.
2. Run `npm install`.
3. Run `npm run dev` and open the local Vite URL.

## Current milestones

### Frontend
- Responsive sign-in and Director/Super Admin dashboard UI.
- Branch switcher for Good Shepherd International School and Victorian Academy.
- Student directory with search and branch filtering.
- Navigation scaffolds for users/roles, teachers, courses/divisions, timetable, attendance, examinations, fees/payments, payroll, reports, documents, notifications, audit trail and settings.
- Sample content only; login is not yet connected to Supabase Auth.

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
- Students and parents receive read-only access to their own/verified linked information.
- Payments are append-only; corrections must use reversals/adjustments with audit history.
- Teacher salary is based on completed and approved classes and the agreed class rate. Cancelled/not-conducted classes are not payable.

## Backend setup

See [docs/supabase-setup.md](docs/supabase-setup.md) and copy `.env.example` to `.env` after creating a Supabase project.

**Deployment status:** no Supabase project credentials were provided, so the migration has been committed as source code only. It has not been applied to a live database. No real student/staff records or production credentials are included.
