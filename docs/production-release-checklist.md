# Production release checklist

## Before connecting real records
- [ ] Create the dedicated Supabase project in the client-owned organization.
- [ ] Configure Auth email/password, verified sender domain, redirect URLs and SMTP limits.
- [ ] Apply every SQL migration in filename order and confirm there are no migration errors.
- [ ] Deploy `supabase/functions/invite-user` with server-side secrets only.
- [ ] Create the first Director using a trusted administrator process.
- [ ] Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting provider. Never use a service-role key in the browser.
- [ ] Provision the private `education-documents` Storage bucket and verify its policies and file-size limits.
- [ ] Configure a custom domain, TLS, backups/PITR, monitoring and an incident contact.

## Role acceptance checks
- [ ] Director can oversee both branches but cannot bypass append-only financial history.
- [ ] Good Shepherd Accountant cannot read or change Victorian Academy records.
- [ ] Branch Manager cannot access another branch or elevate own role.
- [ ] Teacher can access only assigned classes and submit attendance/class delivery.
- [ ] Student can see only their own published records.
- [ ] Parent can see only children with verified parent links.
- [ ] Payment reversals, attendance corrections, membership changes and payroll approvals are auditable.
- [ ] Password recovery and invitation links work on the production domain.

## Release verification
- [ ] GitHub Actions production build is green.
- [ ] Verify CSP and security headers on the deployed domain; extend the policy only for explicitly required trusted origins.
- [ ] Verify SPA deep links, mobile layouts, keyboard navigation and supported browsers.
- [ ] Run role-based smoke checks against non-production test accounts before importing live personal/financial data.
- [ ] Confirm backup restore procedure and operational ownership.

A green frontend build is necessary but does not replace database policy validation, role acceptance checks or a restore drill.
