# Individual account access and role workspaces

## Sign-in
Every person uses an individual Supabase Auth account and their own email/password. The Director creates manager, accountant, teacher, student or parent accounts from **Users & Roles**. Branch Managers can invite only Teacher, Student or Parent accounts for their own institution. The backend sends an invitation email; the recipient accepts it and completes password setup before signing in.

The application loads the authenticated profile and active branch memberships after sign-in. A person without an active profile or role assignment cannot enter the workspace.

## Role workspaces

| Account role | Workspace access |
| --- | --- |
| Director / Super Admin | Both institutions, account invitations, institution-wide oversight and all management modules |
| Branch Manager | Assigned institution's students, teachers, divisions, class assignments, timetable, attendance corrections, lesson approvals, examinations, requests and branch operations |
| Accountant | Good Shepherd finance workspace: fees, payments and financial reports |
| Teacher | Assigned classes only: timetable, attendance, correction requests, class delivery submissions, examinations and own payroll information |
| Student | Own learning portal: published timetable, attendance, published results and own fee information |
| Parent | Verified linked students' published timetable, attendance, results and student information |

Navigation is filtered by the signed-in role. Branch selection is restricted to the account's assigned institution except for the Director.

## Account creation security
- Active Directors can create Manager, Accountant, Teacher, Student and Parent accounts; active Branch Managers can create Teacher, Student and Parent accounts only in their assigned institution.
- The invitation Edge Function verifies the caller's Supabase access token and enforces the role and institution scope server-side.
- Account creation uses the server-side Supabase service-role key; it is never exposed to the browser.
- The invitation is assigned to one institution and one branch role.
- Accountant role assignment is restricted to Good Shepherd International School.
- Student and Parent logins must be linked to their student records by an authorized manager. Parent-child links are verified at linking time.
- Teachers see only explicitly assigned classes. Class delivery must be approved before it is counted in payroll.
- Payroll statements are generated from approved lessons and effective rates; manual amount entry is disabled. Managers can approve drafts, while only the Director can authorize and mark them paid.
- Branch memberships and database row-level security remain the authorization source; hiding navigation is not treated as security.
- Account creators can edit account names and email addresses, send password-reset emails, and permanently delete accounts they are authorized to manage. Directors can manage accounts across both institutions; Branch Managers can manage only Teacher, Student and Parent accounts belonging exclusively to their own institution. Users cannot manage their own account or another Director account. Account deletion is permanent and removes the Auth user; confirm carefully before using it.

## Required deployment configuration
- Apply every SQL migration in `supabase/migrations` in filename order.
- Deploy `supabase/functions/invite-user` and `supabase/functions/manage-user`.
- Configure the Edge Function secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and the approved `APP_ORIGIN`.
- Configure Supabase Auth Site URL and Redirect URLs for the deployed frontend, and configure the invitation email provider/template.
- Set frontend `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.

Ensure all migrations, Edge Functions (`invite-user`, `manage-user`), Auth redirect URLs, and email templates are verified on the target Supabase project (`zkatyxfqtdnarljfemrj.supabase.co` in the current setup) before onboarding production users; see [production-release-checklist.md](production-release-checklist.md).
