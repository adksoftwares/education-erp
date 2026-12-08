# Supabase backend setup

This repository now contains the first database foundation for the Education ERP.

## What the migration creates

- Good Shepherd International School and Victorian Academy branch records.
- Victorian Academy's IELTS, Diploma Courses, Evening Classes and Abacus divisions.
- Individual profiles and branch memberships for Director, branch managers, Accountant, teachers, students and parents.
- Student, parent-child link, teacher, course, class and timetable tables.
- Attendance submission and a separate correction-approval workflow.
- Examinations, marks, fee structures, student fee accounts, append-only payments and teacher salary records.
- Notifications, approval requests and an audit log.
- Row Level Security policies for branch scoping and role-limited operations.

## Apply the migration

1. Create a Supabase project for this client.
2. Open the Supabase SQL Editor and run these migrations in filename order:\n   - `supabase/migrations/20261207220000_initial_core_schema.sql`\n   - `supabase/migrations/20261208100000_role_security_workflows.sql`
3. In Project Settings → API, copy the project URL and publishable key into a local `.env` file using `.env.example` as the template.
4. Configure Auth email/password sign-in and invite the first Director user.
5. Have a trusted project administrator assign the Director's `profiles.system_role = 'director'` and create branch memberships for other invited users. Do not let users assign their own roles.
6. Confirm Data API exposure/grants for the selected tables in Supabase settings. The migration grants the authenticated role only the table privileges needed by the current policies; RLS still controls row access.

## Important security notes

- Do not put a Supabase service-role or secret key in the frontend.
- The Accountant's finance access is restricted to Good Shepherd. Victorian Academy finance is managed by its branch manager. The Director can oversee both.
- Submitted attendance and payment rows intentionally have no client UPDATE/DELETE policy. Corrections and reversals must be represented by approved workflow records.
- Parent visibility is limited to verified parent-child links; managers can link existing Parent and Student accounts to student records.\n- Teacher visibility is restricted to explicitly assigned classes. Teachers submit lesson completion; managers approve it before payroll calculation.\n- Family fee balances are calculated per fee account, and payments can be allocated to an individual fee item.\n- Private institution document storage is provisioned in the `education-documents` bucket with manager-only access and a 20 MB file limit.\n- Approval and attendance-correction submissions, and their review outcomes, create in-app notifications.
- These migrations are code changes only until they are applied to the dedicated Supabase project. Validate policies against real role test accounts before loading real student, parent, staff or finance data.
- Automatic salary statement generation uses approved completed class records and effective teacher class rates. Timetable overlap prevention and payment receipt numbering still require additional server-side workflows.\n- Notifications currently appear in the in-app notification centre. Email delivery requires a configured email provider, sender domain and production secrets; it is not enabled by this migration.

## Authentication integration included in the web app

The frontend now uses Supabase email/password authentication, restores sessions, refreshes expired sessions and signs out through Supabase Auth. The login screen no longer contains demo credentials or bypasses authentication.

Before the first login:
- Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting provider's environment variables.
- Create/invite users through Supabase Auth; public self-registration is not enabled by this client.
- Create the matching `profiles` row and branch membership for each invited Auth user using a trusted administrator workflow.
- Ensure the `profiles` and `branch_memberships` tables are available through the Data API and their RLS policies permit the signed-in user to read their own profile and memberships.

The browser uses only the publishable key. Never expose a service-role or secret key. Password reset and invitation delivery still require configured Supabase Auth email templates and a verified sender domain.
