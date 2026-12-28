# Production release checklist

Last reviewed: 2026-12-29 against Supabase project `zkatyxfqtdnarljfemrj` and Vercel deployment `https://education-erp-xi.vercel.app`.

## Backend provisioning & deployment configuration
- [x] Provisioned Education ERP Supabase project (`zkatyxfqtdnarljfemrj.supabase.co`).
- [x] Applied SQL migrations in filename order through `supabase/migrations/20261228150000_transactional_account_ops_and_retention.sql`.
- [x] Deployed `supabase/functions/invite-user` and `supabase/functions/manage-user` with server-side secrets only.
- [x] Created initial Director profile (`system_role = director`).
- [x] Configured `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel Production, Preview, and Development environments (no service-role key in browser).
- [x] Provisioned private `education-documents` and `course-modules` Storage buckets with RLS & MIME restrictions.
- [ ] Verify custom SMTP sender domain, Auth rate limits, and end-to-end password-reset / email-invite delivery on production domain.
- [ ] Confirm backups/PITR plan, custom domain (if moving off `.vercel.app`), monitoring, and operational incident contact.

## Role acceptance & live security checks
- [x] Live security matrix (`tests/security-matrix-live.test.mjs`) verified non-Director test roles against live Supabase (`ERP_LIVE_SECURITY_TESTS=1`):
  - Good Shepherd Accountant restricted strictly to `GSIS` branches/payments and blocked from academic inserts.
  - Victorian Academy Branch Manager isolated from `GSIS` students/records.
  - Parent restricted to verified child links and blocked from `audit_logs`.
  - Student reads `student_fee_balances`, is blocked from admin Edge Functions, admin RPCs, and `course-modules` Storage uploads.
  - Teacher blocked from deleting `attendance_records` or inserting `salary_statements`.
  - Invalid/expired JWTs rejected with `401`.
- [x] Verified UI smoke & module checks across VA Branch Manager, GSIS Accountant, GSIS Teacher, GSIS Student, and GSIS Parent test accounts (`0` unexpected 4xx/5xx errors).
- [ ] Run end-to-end interactive UAT as `Director` (`system_role = director`) and `GSIS Branch Manager` using owner credentials (cross-branch oversight, Director-only payroll authorization/mark-paid, and institution transfer conflict checks).
- [ ] Verify password recovery and email invitation links end-to-end after custom SMTP configuration.

## CI, headers & release verification
- [x] `package.json` runs `npm test` automatically in `prebuild` before `vite build`, ensuring GitHub Actions (`npm run build`) validates SQL migration invariants, finance/role/CSV logic, and `vercel.json` CSP alignment on every push and PR.
- [x] Verified HTTP `200`, SPA rewrites, security headers, and CSP alignment (`https://zkatyxfqtdnarljfemrj.supabase.co`) on `https://education-erp-xi.vercel.app`.
- [ ] Optional: configure `ERP_LIVE_SECURITY_TESTS=1` and non-production test credentials as protected GitHub Actions secrets if live RLS matrix execution is required inside CI runs.
- [ ] Complete backup restore drill and final client operational sign-off before onboarding full production student/financial records.
