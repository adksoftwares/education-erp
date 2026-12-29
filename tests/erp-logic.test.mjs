import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCurrency, buildMonthlySeries, computeDirectorStats, todayISO } from '../src/utils/format.js';
import { parseCsvText, normalizeCsvRole, matchBranchOption } from '../src/utils/csv.js';
import { getAllowedPages, ROLE_PAGES } from '../src/config/navigation.js';
import { MODULES, PAGE_ACTIONS, getManagedBranches, getFinanceBranches, buildRecordsFilter } from '../src/modules/moduleConfig.js';
import { FORM_DEFS } from '../src/modules/formDefs.js';
import {
  slotKey, mergeConsecutiveBlocks, entrySlot, planTimetableSchedule, findEditBlockConflict
} from '../src/utils/timetableScheduler.js';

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

test('Timetable generator allocates consecutive multi-hour slots while avoiding teacher, class, and room clashes', () => {
  const avail = new Map([
    ['t1:' + slotKey(1, 9), true],
    ['t1:' + slotKey(1, 10), true],
    ['t1:' + slotKey(1, 11), true],
    ['t1:' + slotKey(2, 10), true],
    ['t1:' + slotKey(2, 11), true],
    ['t2:' + slotKey(1, 10), true],
    ['t2:' + slotKey(2, 10), true]
  ]);
  const existing = [
    { id: 'e1', status: 'published', branch_id: 'b1', class_id: 'c1', teacher_id: 't9', classroom: 'Room 101', recurrence_day_of_week: 1, recurrence_start_time: '09:00:00' }
  ];

  const result = planTimetableSchedule({
    branchId: 'b1',
    week: '2026-12-27',
    activeAllocatedEntries: existing,
    availableByTeacher: avail,
    className: id => id,
    requests: [
      { class_id: 'c1', teacher_id: 't1', subject: 'Maths', classroom: 'Room 101', sessions: '1', hours: '2' },
      { class_id: 'c2', teacher_id: 't2', subject: 'Physics', classroom: 'Room 101', sessions: '1', hours: '1' }
    ]
  });

  assert.equal(result.error, '');
  assert.equal(result.totalSessions, 2);
  assert.equal(result.entries.length, 3);
  assert.deepEqual(result.entries.slice(0, 2).map(e => e.recurrence_start_time), ['10:00:00', '11:00:00']);
  assert.equal(result.entries[2].recurrence_day_of_week, 2);

  const impossible = planTimetableSchedule({
    branchId: 'b1',
    week: '2026-12-27',
    activeAllocatedEntries: existing,
    availableByTeacher: avail,
    className: () => 'Grade 8A',
    requests: [{ class_id: 'c1', teacher_id: 't1', subject: 'Maths', classroom: '', sessions: '4', hours: '2' }]
  });
  assert.match(impossible.error, /Not enough 2-hour consecutive free slots/i);

  const merged = mergeConsecutiveBlocks(result.entries);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].startHour, 10);
  assert.equal(merged[0].endHour, 12);

  const editItems = [
    { id: 'slot1', status: 'published', class_id: 'c1', teacher_id: 't1', classroom: 'Room A', recurrence_day_of_week: 1, recurrence_start_time: '10:00:00' },
    { id: 'slot2', status: 'published', class_id: 'c2', teacher_id: 't2', classroom: 'Room B', recurrence_day_of_week: 1, recurrence_start_time: '11:00:00' }
  ];
  assert.equal(findEditBlockConflict({ block: { items: [editItems[0]] }, entries: editItems, classId: 'c1', teacherId: 't1', classroom: 'Room A', day: 1, startHour: 10, hours: 1 }), null);
  assert.equal(findEditBlockConflict({ block: { items: [editItems[0]] }, entries: editItems, classId: 'c1', teacherId: 't1', classroom: 'room b', day: 1, startHour: 11, hours: 1 })?.kind, 'room');
  assert.equal(findEditBlockConflict({ block: { items: [editItems[0]] }, entries: editItems, classId: 'c1', teacherId: 't2', classroom: 'Room A', day: 1, startHour: 11, hours: 1 })?.kind, 'teacher');
  assert.deepEqual(entrySlot(editItems[0]), { day: 1, hour: 10 });
});

test('All PAGE_ACTIONS and FORM_DEFS resolve cleanly with working field builders and validation guards', async () => {
  const sampleCtx = {
    isDirector: true,
    isTeacher: false,
    canManageStudents: true,
    canManageFinance: true,
    canSubmitAttendance: true,
    defaultBranchId: 'b-gsis',
    userId: 'u-1',
    memberships: [{ branch_id: 'b-gsis', role: 'branch_manager' }],
    branches: [{ id: 'b-gsis', code: 'GSIS', name: 'Good Shepherd International School' }],
    divisions: [{ id: 'd-1', branch_id: 'b-gsis', name: 'Primary' }],
    courses: [{ id: 'c-1', branch_id: 'b-gsis', name: 'Science' }],
    classes: [{ id: 'cl-1', branch_id: 'b-gsis', name: 'Grade 8A' }],
    students: [{ id: 's-1', branch_id: 'b-gsis', student_number: 'GS-001', full_name: 'Amaya Perera' }],
    teachers: [{ id: 't-1', branch_id: 'b-gsis', user_id: 'u-2', employee_number: 'T-001' }],
    examinations: [{ id: 'ex-1', branch_id: 'b-gsis', name: 'Term 1', status: 'draft' }],
    profiles: [{ id: 'u-2', full_name: 'Tharushi Silva', email: 't@school.edu' }],
    branchMemberships: [{ user_id: 'u-3', branch_id: 'b-gsis', role: 'student', is_active: true }],
    feeAccounts: [{ id: 'fa-1', branch_id: 'b-gsis', student_id: 's-1', description: 'Tuition', amount_due: 25000 }],
    pageRecords: [{ id: 'att-1', branch_id: 'b-gsis', student_id: 's-1', attendance_date: '2026-12-20', status: 'present' }],
    teacherLabel: t => t.employee_number
  };

  for (const [page, actionKeys] of Object.entries(PAGE_ACTIONS)) {
    assert.ok(MODULES[page], `PAGE_ACTIONS references unknown module ${page}`);
    for (const key of actionKeys) {
      const def = FORM_DEFS[key];
      assert.ok(def, `Missing FORM_DEFS entry for action "${key}" on page "${page}"`);
      const defaults = def.defaults(sampleCtx);
      const fields = def.fields(defaults, sampleCtx);
      assert.ok(Array.isArray(fields) && fields.length > 0, `Form "${key}" must return non-empty fields`);
      const expectedAccess = key === 'Attendance Correction' ? def.canAccess({ ...sampleCtx, isTeacher: true }) : def.canAccess(sampleCtx);
      assert.equal(expectedAccess, true, `Expected valid context to access "${key}"`);
    }
  }

  await assert.rejects(() => FORM_DEFS['Fees & Payments'].submitData({ branch_id: 'b-gsis', student_id: 's-1', amount: '0' }, sampleCtx), /greater than 0/i);
  await assert.rejects(() => FORM_DEFS['Fee Account'].submitData({ branch_id: 'b-gsis', student_id: 's-1', description: 'Fee', amount_due: '-50' }, sampleCtx), /cannot be negative/i);
  await assert.rejects(() => FORM_DEFS['Examination Marks'].submitData({ branch_id: 'b-gsis', examination_id: 'ex-1', student_id: 's-1', subject: 'Maths', marks: '120', maximum_marks: '100' }, sampleCtx), /between 0 and maximum/i);
  await assert.rejects(() => FORM_DEFS['Teacher Payroll'].submitData({ branch_id: 'b-gsis', teacher_id: 't-1', period_start: '2026-12-10', period_end: '2026-12-01' }, sampleCtx), /on or after period start/i);
  await assert.rejects(() => FORM_DEFS['Reset Password'].updateData({ password: 'short', confirm_password: 'short' }, sampleCtx, { user_id: 'u-2', branch_id: 'b-gsis' }), /at least 10 characters/i);
  await assert.rejects(() => FORM_DEFS['Reset Password'].updateData({ password: 'ValidPassword123', confirm_password: 'DifferentPassword123' }, sampleCtx, { user_id: 'u-2', branch_id: 'b-gsis' }), /do not match/i);
});


test('Sri Lanka business date uses Asia/Colombo rather than UTC date', () => {
  assert.equal(todayISO(new Date('2026-12-28T20:00:00.000Z')), '2026-12-29');
});
