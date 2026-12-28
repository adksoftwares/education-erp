import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCurrency, buildMonthlySeries, computeDirectorStats } from '../src/utils/format.js';
import { parseCsvText, normalizeCsvRole, matchBranchOption } from '../src/utils/csv.js';
import { getAllowedPages, ROLE_PAGES } from '../src/config/navigation.js';
import { MODULES, getManagedBranches, getFinanceBranches, buildRecordsFilter } from '../src/modules/moduleConfig.js';

test('Finance calculations handle payments, reversals and outstanding dues accurately', () => {
  const dashData = {
    students: [
      { id: 's1', branch_id: 'b-gsis', status: 'active' },
      { id: 's2', branch_id: 'b-gsis', status: 'inactive' },
      { id: 's3', branch_id: 'b-va', status: 'active' }
    ],
    teachers: [
      { id: 't1', branch_id: 'b-gsis', employment_status: 'active' },
      { id: 't2', branch_id: 'b-va', employment_status: 'on_leave' }
    ],
    feeAccounts: [
      { id: 'f1', branch_id: 'b-gsis', student_id: 's1', amount_due: 25000 },
      { id: 'f2', branch_id: 'b-va', student_id: 's3', amount_due: 18000 }
    ],
    payments: [
      { id: 'p1', branch_id: 'b-gsis', student_id: 's1', amount: 15000, paid_at: '2026-12-08T10:00:00Z' },
      { id: 'p2', branch_id: 'b-gsis', student_id: 's1', amount: 5000, reversal_of: 'p1', paid_at: '2026-12-09T10:00:00Z' },
      { id: 'p3', branch_id: 'b-va', student_id: 's3', amount: 18000, paid_at: '2026-12-10T10:00:00Z' }
    ]
  };

  const allStats = computeDirectorStats(dashData, null);
  assert.equal(allStats.totalStudents, 3);
  assert.equal(allStats.activeStudents, 2);
  assert.equal(allStats.collected, 28000); // 15000 - 5000 + 18000
  assert.equal(allStats.outstanding, 15000); // s1: 25000 - 10000 = 15000; s3: 0

  const gsisStats = computeDirectorStats(dashData, { id: 'b-gsis', name: 'Good Shepherd International School' });
  assert.equal(gsisStats.collected, 10000);
  assert.equal(gsisStats.outstanding, 15000);
  assert.equal(formatCurrency(gsisStats.collected), 'Rs. 10.0K');

  const series = buildMonthlySeries(
    dashData.payments,
    [{ id: 'b-gsis', code: 'GSIS' }, { id: 'b-va', code: 'VA' }],
    6,
    new Date('2026-12-15T00:00:00Z')
  );
  assert.equal(series.items.length, 6);
  const dec = series.items.at(-1);
  assert.equal(dec.gsis, 10000);
  assert.equal(dec.va, 18000);
});

test('Role & branch boundaries keep GSIS accountant, GSIS manager, and VA manager isolated properly', () => {
  const branches = [
    { id: 'b-gsis', code: 'GSIS', name: 'Good Shepherd International School' },
    { id: 'b-va', code: 'VA', name: 'Victorian Academy' }
  ];

  // Accountant at GSIS can manage GSIS finance only
  const accountantCtx = { isDirector: false, branches, memberships: [{ branch_id: 'b-gsis', role: 'accountant' }] };
  assert.deepEqual(getFinanceBranches(accountantCtx).map(b => b.code), ['GSIS']);
  assert.deepEqual(getManagedBranches(accountantCtx), []);

  // Accountant cannot access VA finance even if membership wrongly existed
  const rogueVaAccountant = { isDirector: false, branches, memberships: [{ branch_id: 'b-va', role: 'accountant' }] };
  assert.deepEqual(getFinanceBranches(rogueVaAccountant), []);

  // VA branch manager has VA finance access; GSIS branch manager does not
  const vaManagerProfile = { system_role: 'user', memberships: [{ branch_id: 'b-va', role: 'branch_manager', branches: { code: 'VA' } }] };
  const gsisManagerProfile = { system_role: 'user', memberships: [{ branch_id: 'b-gsis', role: 'branch_manager', branches: { code: 'GSIS' } }] };
  assert.ok(getAllowedPages('branch_manager', vaManagerProfile).includes('Fees & Payments'));
  assert.ok(!getAllowedPages('branch_manager', gsisManagerProfile).includes('Fees & Payments'));
  assert.ok(!getAllowedPages('branch_manager', gsisManagerProfile).includes('Financial Reports'));
  assert.ok(ROLE_PAGES.director.includes('Approvals'));
  assert.ok(ROLE_PAGES.branch_manager.includes('Approvals'));
});

test('Module registry covers Financial Reports and Teacher Payroll without falling back to Users & Roles', () => {
  assert.equal(MODULES['Financial Reports'].table, 'payments');
  assert.equal(MODULES['Teacher Payroll'].table, 'salary_statements');
  assert.deepEqual(buildRecordsFilter('b-1', 'class_enrolments', 'Enrolments'), { 'classes.branch_id': 'eq.b-1' });
  assert.deepEqual(buildRecordsFilter('b-1', 'branch_memberships', 'Managers'), { branch_id: 'eq.b-1', role: 'eq.branch_manager' });
});

test('CSV parsing and user import helpers handle quotes, CRLF, BOM, roles and branch matching', () => {
  const raw = '\uFEFFfull_name,email,role,institution\r\n"Perera, Amaya",amaya@example.com,Student,GSIS\r\nNisal,"nisal@example.com",Manager,"Victorian"';
  const rows = parseCsvText(raw);
  assert.equal(rows.length, 3);
  assert.equal(rows[1][0], 'Perera, Amaya');
  assert.equal(normalizeCsvRole(rows[1][2]), 'student');
  assert.equal(normalizeCsvRole(rows[2][2]), 'branch_manager');

  const branches = [
    { id: '1', code: 'GSIS', name: 'Good Shepherd International School' },
    { id: '2', code: 'VA', name: 'Victorian Academy' }
  ];
  assert.equal(matchBranchOption('GSIS', branches)?.id, '1');
  assert.equal(matchBranchOption('Victorian', branches)?.id, '2');
  assert.equal(matchBranchOption('Unknown', branches), null);
});
