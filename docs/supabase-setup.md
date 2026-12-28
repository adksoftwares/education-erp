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

1. Create or connect the Education ERP Supabase project (`zkatyxfqtdnarljfemrj.supabase.co` in production).
2. Open the Supabase SQL Editor (or `supabase db push`) and apply all migrations in filename order:
   - `supabase/migrations/20261207220000_initial_core_schema.sql`
   - `supabase/migrations/20261208100000_role_security_workflows.sql`
   - `supabase/migrations/20261208130000_timetable_conflicts_auto_receipts.sql`
   - `supabase/migrations/20261208150000_salary_workflow_hardening.sql`
   - `supabase/migrations/20261208170000_membership_lifecycle.sql`
   - `supabase/migrations/20261208190000_examination_result_publication.sql`
   - `supabase/migrations/20261208200000_fee_structure_application.sql`
   - `supabase/migrations/20261208210000_payment_reversals_receipts.sql`
   - `supabase/migrations/20261211160000_teacher_availability_auto_timetable.sql`
   - `supabase/migrations/20261212090000_subject_wise_attendance.sql`
   - `supabase/migrations/20261212100000_teacher_course_modules.sql`
   - `supabase/migrations/20261212110000_fix_rls_teacher_recursion.sql`
   - `supabase/migrations/20261212120000_security_hardening.sql`
   - `supabase/migrations/20261212130000_timetable_change_alerts.sql`
   - `supabase/migrations/20261228150000_transactional_account_ops_and_retention.sql`
3. Deploy Edge Functions `supabase/functions/invite-user` and `supabase/functions/manage-user`, and verify `vercel.json` CSP matches `VITE_SUPABASE_URL`.
3. In Project Settings → API, copy the project URL and publishable key into a local `.env` file using `.env.example` as the template.
4. Configure Auth email/password sign-in and invite the first Director user.
5. Have a trusted project administrator assign the Director's `profiles.system_role = 'director'`. Do not let users assign their own roles.
6. Confirm Data API exposure/grants for the selected tables in Supabase settings. The migration grants the authenticated role only the table privileges needed by the current policies; RLS still controls row access.

## Important security notes

- Do not put a Supabase service-role or secret key in the frontend.
- The Accountant's finance access is restricted to Good Shepherd. Victorian Academy finance is managed by its branch manager. The Director can oversee both.
- Submitted attendance and payment rows intentionally have no client UPDATE/DELETE policy. Corrections and reversals must be represented by approved workflow records.
- Parent visibility is limited to verified parent-child links; managers can link existing Parent and Student accounts to student records.
- Teacher visibility is restricted to explicitly assigned classes. Teachers submit lesson completion; managers approve it before payroll calculation.
- Family fee balances are calculated per fee account, and payments can be allocated to an individual fee item.
- Private institution document storage is provisioned in the `education-documents` bucket with manager-only access and a 20 MB file limit.
- Approval and attendance-correction submissions, and their review outcomes, create in-app notifications.
- Timetable entries are rejected if the teacher, class, or named classroom is already booked during any overlapping time. Cancelled entries do not block a slot; back-to-back sessions are allowed. Database exclusion constraints protect against simultaneous bookings as well as ordinary form submissions.
- Payment receipts are generated automatically in the format `GSIS-YYYY-000001` or `VA-YYYY-000001`, with a separate sequence per institution and local Sri Lankan calendar year. The number is assigned in the payment insert transaction; users cannot choose or overwrite it.
- Automatic salary statement generation uses approved completed class records and effective teacher class rates. The database prevents duplicate statements for the same teacher and period; the frontend cannot manually enter salary totals. Only the permitted manager/director approval transitions can change statement status.
- Institution membership lifecycle controls allow Directors to deactivate/reactivate access and Branch Managers to manage Teacher, Student and Parent memberships within their own institution. A user with no active institution membership cannot enter the ERP.
- Publishing an examination automatically releases marks already entered for that examination; marks entered after publication are released on save. Linked students and verified parents can only read released marks for published examinations.
- Finance-authorized users can apply an active fee structure to matching active students by division/course. Duplicate student-fee-period charges are prevented by a unique index; generated accounts are audited.
- Payments remain append-only. Finance-authorized users can create one audited reversal per original payment; the reversal receives its own automatic receipt number and is applied as a negative amount in fee balances. Receipt PDFs can be exported from the payment register.
- These migrations are code changes only until they are applied to the dedicated Supabase project. The new timetable migration checks for existing overlapping schedules and stops with the conflicting entry IDs if any are found; resolve those conflicts, then reapply the migration. Validate policies against real role test accounts before loading real student, parent, staff or finance data.
- Notifications currently appear in the in-app notification centre. Email delivery requires a configured email provider, sender domain and production secrets; it is not enabled by this migration.

## Authentication integration included in the web app

The frontend now uses Supabase email/password authentication, restores sessions, refreshes expired sessions and signs out through Supabase Auth. The login screen no longer contains demo credentials or bypasses authentication.

Before the first login:
- Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting provider's environment variables.
- Create/invite users through Supabase Auth; public self-registration is not enabled by this client.
- Create the matching `profiles` row and branch membership for each invited Auth user using a trusted administrator workflow.
- Ensure the `profiles` and `branch_memberships` tables are available through the Data API and their RLS policies permit the signed-in user to read their own profile and memberships.

The browser uses only the publishable key. Never expose a service-role or secret key. Password reset and invitation delivery still require configured Supabase Auth email templates and a verified sender domain.
