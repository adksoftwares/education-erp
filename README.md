# Good Shepherd & Victorian Academy — Education ERP UI

Responsive React + Vite frontend starter for the browser-based, multi-branch Education Management System described in `SOFTWARE DEVELOPMENT REQUIREMENTS.pdf`.

## Run locally

1. Install Node.js 20+.
2. In this folder run `npm install`.
3. Run `npm run dev` and open the local URL shown by Vite.
4. Create a production bundle with `npm run build`.

## Included in this first UI milestone

- Responsive sign-in screen (demo-only; no authentication connected).
- Director/Super Admin dashboard layout.
- Branch switcher for Good Shepherd International School and Victorian Academy.
- Sample consolidated KPI cards, branch snapshots, collection chart, recent activity and pending approvals.
- Student directory with search and branch filtering.
- Navigation scaffolds for users/roles, teachers, courses/divisions, timetable, attendance, exams, fees/payments, payroll, reports, documents, notifications, audit trail and settings.
- Mobile navigation and responsive layouts.

## Important implementation status

This is **frontend UI scaffolding with sample data**, not production-ready software. Login, database persistence, role enforcement, Excel import, financial transactions, attendance locking/correction approvals, timetable conflict detection, payroll calculation, notifications, reports and audit history still require backend implementation and security verification.

## Requirements to preserve in backend

- One Director/Super Admin oversees both branches.
- Good Shepherd and Victorian Academy records and permissions are isolated.
- Victorian Academy has IELTS, Diploma Courses, Evening Classes and Abacus divisions.
- Accountant access is restricted to Good Shepherd finance only.
- Only Director/relevant branch manager can edit student registration.
- Submitted teacher attendance cannot be edited directly; corrections require manager approval and retain history.
- Students and parents have read-only access to their own/linked records; one parent may have multiple children.
- Financial changes use auditable adjustments/reversals; never silently overwrite transactions.
- Salary is based on each teacher's agreed class rate and completed approved classes; cancelled/not-conducted classes are excluded.
- Every operational record must be scoped to the correct branch and (where relevant) division.

No real student or staff information is included. All displayed records are illustrative placeholders.
