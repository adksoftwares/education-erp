import { formatDate, formatDateTime, formatRole } from '../utils/format.js';

export const MODULES = {
  'Students': { title: 'Student directory', desc: 'Student registrations and branch-linked records.', table: 'students' },
  'Teachers': { title: 'Teacher directory', desc: 'Staff profiles and employment details.', table: 'teachers' },
  'Courses & Divisions': { title: 'Courses & divisions', desc: 'Programmes, divisions and course ownership.', table: 'courses' },
  'Classes': { title: 'Class catalogue', desc: 'Institution classes, divisions, courses and academic years.', table: 'classes' },
  'Enrolments': { title: 'Student class enrolments', desc: 'Manage student admission into classes and end or reactivate class enrolments.', table: 'class_enrolments', select: 'class_id,student_id,enrolled_at,ended_at,classes!inner(branch_id,name),students(student_number,full_name)', order: 'enrolled_at.desc' },
  'Teacher Assignments': { title: 'Teacher class assignments', desc: 'Manage teacher access to the classes they are assigned to teach.', table: 'teacher_class_assignments', select: 'id,branch_id,teacher_id,class_id,subject,is_active,created_at' },
  'Examinations': { title: 'Examinations & marks', desc: 'Examination schedules and academic results.', table: 'examinations' },
  'Fee Structures': { title: 'Fee structures & tariffs', desc: 'Institutional fee tariffs and effective dates.', table: 'fee_structures' },
  'Fees & Payments': { title: 'Fees & payments', desc: 'Fee structures, student balances and payment receipts.', table: 'payments', order: 'paid_at.desc' },
  'Financial Reports': { title: 'Financial reports', desc: 'Fee collections, receipts and financial summaries.', table: 'payments', order: 'paid_at.desc' },
  'Teacher Payroll': { title: 'Teacher payroll', desc: 'Approved class earnings and salary statements.', table: 'salary_statements' },
  'Timetable': { title: 'Timetable planner', desc: 'Class schedules and teaching assignments.', table: 'timetable_entries' },
  'Attendance': { title: 'Attendance register', desc: 'Submitted attendance and correction workflows.', table: 'attendance_records', order: 'submitted_at.desc' },
  'Attendance Corrections': { title: 'Attendance correction approvals', desc: 'Review teacher requests and apply approved corrections to the attendance ledger.', table: 'attendance_correction_requests' },
  'Class Delivery': { title: 'Class delivery & approvals', desc: 'Teacher lesson completion submissions and manager approval.', table: 'teacher_class_records' },
  'Approvals': { title: 'Approval centre', desc: 'Review branch requests and authorization workflows.', table: 'approval_requests' },
  'Notifications': { title: 'Notifications', desc: 'System alerts and branch announcements.', table: 'notifications' },
  'Audit Trail': { title: 'Audit trail', desc: 'Trace important record changes and financial activity.', table: 'audit_logs' },
  'Managers': {
    title: 'Institution managers',
    desc: 'Create and review manager accounts for either institution.',
    table: 'branch_memberships',
    select: 'id,user_id,branch_id,role,is_active,created_at,profiles(full_name,email)',
    order: 'created_at.desc'
  },
  'Users & Roles': {
    title: 'Users & permissions',
    desc: 'Account profiles and branch-scoped role assignments.',
    table: 'branch_memberships',
    select: 'id,user_id,branch_id,role,is_active,created_at,profiles(full_name,email)'
  },
  'Branches': { title: 'Institutions', desc: 'Manage the two institutions in this Education ERP.', table: 'branches' }
};

export const COLUMNS = {
  'Students': ['Student ID', 'Student name', 'Branch', 'Division / grade', 'Status'],
  'Teachers': ['Employee ID', 'Teacher account', 'Branch', 'Qualifications', 'Status'],
  'Courses & Divisions': ['Course code', 'Course / division', 'Branch', 'Division', 'Status'],
  'Classes': ['Class name', 'Branch', 'Division', 'Course', 'Academic year', 'Status'],
  'Enrolments': ['Student', 'Class', 'Branch', 'Enrolled date', 'Status'],
  'Teacher Assignments': ['Teacher', 'Class', 'Branch', 'Subject', 'Status'],
  'Examinations': ['Exam', 'Branch', 'Division', 'Date', 'Status'],
  'Fee Structures': ['Fee name', 'Branch', 'Division / course', 'Amount', 'Effective from', 'Status'],
  'Fees & Payments': ['Receipt / Fee', 'Student', 'Description / Branch', 'Amount', 'Due / Method'],
  'Timetable': ['Subject', 'Class', 'Teacher', 'Starts', 'Ends'],
  'Attendance': ['Student', 'Class', 'Date', 'Status', 'Marked by'],
  'Attendance Corrections': ['Attendance record', 'Requested by', 'Requested status', 'Reason', 'Request status'],
  'Class Delivery': ['Teacher', 'Class', 'Date', 'Status', 'Approved by'],
  'Teacher Payroll': ['Teacher', 'Period', 'Completed classes', 'Gross amount', 'Status'],
  'Financial Reports': ['Receipt', 'Student', 'Branch', 'Amount', 'Paid at'],
  'Approvals': ['Request type', 'Branch', 'Requested by', 'Submitted', 'Status'],
  'Notifications': ['Title', 'Message', 'Recipient', 'Created', 'Read'],
  'Audit Trail': ['Action', 'Table', 'Record', 'Actor', 'Created'],
  'Users & Roles': ['User', 'Email', 'Branch', 'Role', 'Status'],
  'Managers': ['Manager', 'Email', 'Institution', 'Role', 'Status'],
  'Branches': ['Code', 'Institution', 'Status', 'Created']
};

export const PAGE_ACTIONS = {
  'Students': ['Students', 'Enrolments', 'Link Student Account', 'Link Parent Account'],
  'Teachers': ['Teachers', 'Assign Classes'],
  'Courses & Divisions': ['Courses & Divisions'],
  'Classes': ['Classes'],
  'Enrolments': ['Enrolments'],
  'Teacher Assignments': ['Assign Classes'],
  'Timetable': ['Timetable'],
  'Attendance': ['Attendance', 'Attendance Correction'],
  'Examinations': ['Examinations', 'Examination Marks'],
  'Fee Structures': ['Fee Structures'],
  'Fees & Payments': ['Fees & Payments', 'Fee Account'],
  'Financial Reports': ['Fees & Payments', 'Fee Account'],
  'Teacher Payroll': ['Generate Payroll', 'Class Rates'],
  'Class Delivery': ['Record Class Delivery'],
  'Approvals': ['Approvals'],
  'Users & Roles': ['Users & Roles'],
  'Managers': ['Create Manager']
};

export const EMPTY_LOOKUPS = {
  branches: [], divisions: [], students: [], teachers: [], classes: [],
  courses: [], examinations: [], profiles: [], branchMemberships: [], feeAccounts: []
};

export const LOOKUP_SPECS = {
  divisions: ['divisions', { select: 'id,branch_id,code,name', order: 'name.asc', limit: 50 }],
  students: ['students', { select: 'id,branch_id,student_number,full_name', order: 'full_name.asc', limit: 500 }],
  teachers: ['teachers', { select: 'id,branch_id,user_id,employee_number', order: 'employee_number.asc', limit: 300 }],
  classes: ['classes', { select: 'id,branch_id,name', order: 'name.asc', limit: 300 }],
  courses: ['courses', { select: 'id,branch_id,name', order: 'name.asc', limit: 300 }],
  examinations: ['examinations', { select: 'id,branch_id,name,status', order: 'created_at.desc', limit: 200 }],
  profiles: ['profiles', { select: 'id,full_name,email', order: 'full_name.asc', limit: 500 }],
  branchMemberships: ['branch_memberships', { select: 'id,user_id,branch_id,role,is_active', filters: {}, limit: 1000 }],
  feeAccounts: ['student_fee_accounts', { select: 'id,branch_id,student_id,description,amount_due,due_date', limit: 1000 }]
};

export const PAGE_LOOKUPS = {
  'Students': ['divisions'],
  'Teachers': ['profiles'],
  'Courses & Divisions': ['divisions'],
  'Classes': ['divisions', 'courses'],
  'Enrolments': ['classes', 'students'],
  'Teacher Assignments': ['teachers', 'classes', 'profiles'],
  'Examinations': ['divisions'],
  'Fee Structures': ['divisions', 'courses'],
  'Fees & Payments': ['students', 'feeAccounts'],
  'Financial Reports': ['students'],
  'Attendance': ['students', 'classes', 'profiles'],
  'Attendance Corrections': ['profiles'],
  'Class Delivery': ['teachers', 'classes', 'profiles'],
  'Teacher Payroll': ['teachers', 'profiles'],
  'Approvals': ['profiles'],
  'Notifications': ['profiles'],
  'Audit Trail': ['profiles'],
  'Managers': [],
  'Users & Roles': [],
  'Branches': []
};

export const FORM_LOOKUPS = {
  'Enrolments': ['classes', 'students'],
  'Link Student Account': ['students', 'branchMemberships', 'profiles'],
  'Link Parent Account': ['students', 'branchMemberships', 'profiles'],
  'Assign Classes': ['teachers', 'classes', 'profiles'],
  'Examination Marks': ['students', 'examinations'],
  'Fee Account': ['students', 'feeAccounts']
};

export function getManagedBranches(ctx) {
  if (ctx.isDirector) return ctx.branches;
  return ctx.branches.filter(b => ctx.memberships.some(m => m.branch_id === b.id && m.role === 'branch_manager'));
}

export function getFinanceBranches(ctx) {
  if (ctx.isDirector) return ctx.branches;
  return ctx.branches.filter(b => ctx.memberships.some(
    m => m.branch_id === b.id && ((b.code === 'GSIS' && m.role === 'accountant') || (b.code === 'VA' && m.role === 'branch_manager'))
  ));
}

export function getAllUserBranches(ctx) {
  if (ctx.isDirector) return ctx.branches;
  return ctx.branches.filter(b => ctx.memberships.some(m => m.branch_id === b.id));
}

export function branchOpts(list) {
  return list.map(b => [b.id, b.name]);
}

export function filterByBranch(list, branchId) {
  return branchId ? list.filter(item => item.branch_id === branchId) : list;
}

export function recordKey(record) {
  return record?.id || [record?.class_id, record?.student_id].filter(Boolean).join(':');
}

export function buildRecordsFilter(branchId, recordsTable, page) {
  const filters = {};
  if (branchId && recordsTable === 'class_enrolments') {
    filters['classes.branch_id'] = 'eq.' + branchId;
  } else if (branchId && recordsTable !== 'branches' && recordsTable !== 'notifications') {
    filters.branch_id = 'eq.' + branchId;
  }
  if (page === 'Managers') filters.role = 'eq.branch_manager';
  return filters;
}

export function mapRows(page, records, lookups) {
  const branchNames = Object.fromEntries(lookups.branches.map(b => [b.id, b.name]));
  const divisionNames = Object.fromEntries(lookups.divisions.map(d => [d.id, d.name]));
  const courseNames = Object.fromEntries(lookups.courses.map(c => [c.id, c.name]));
  const studentNames = Object.fromEntries(lookups.students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]));
  const classNames = Object.fromEntries(lookups.classes.map(c => [c.id, c.name]));
  const profileNames = Object.fromEntries(lookups.profiles.map(p => [p.id, p.full_name]));
  const teacherNames = Object.fromEntries(lookups.teachers.map(t => [t.id, lookups.teacherLabel(t)]));

  return records.map(r => {
    const branchName = branchNames[r.branch_id] || '—';
    const divisionName = divisionNames[r.division_id] || '—';
    if (page === 'Students') return [r.student_number, r.full_name, branchName, divisionName, formatRole(r.status)];
    if (page === 'Managers') { const p = r.profiles || lookups.profiles.find(x => x.id === r.user_id); return [p?.full_name || r.user_id, p?.email || '—', branchName, 'Manager', r.is_active ? 'Active' : 'Inactive']; }
    if (page === 'Teachers') return [r.employee_number, profileNames[r.user_id] || r.user_id, branchName, r.qualifications || '—', formatRole(r.employment_status)];
    if (page === 'Courses & Divisions') return [r.course_code || '—', r.name, branchName, divisionName, r.is_active ? 'Active' : 'Inactive'];
    if (page === 'Classes') return [r.name, branchName, divisionName, courseNames[r.course_id] || '—', r.academic_year || '—', r.is_active ? 'Active' : 'Inactive'];
    if (page === 'Enrolments') return [r.students?.full_name || studentNames[r.student_id] || r.student_id, r.classes?.name || classNames[r.class_id] || r.class_id, branchNames[r.classes?.branch_id] || '—', formatDate(r.enrolled_at), r.ended_at ? 'Ended ' + formatDate(r.ended_at) : 'Active'];
    if (page === 'Teacher Assignments') return [teacherNames[r.teacher_id] || r.teacher_id, classNames[r.class_id] || r.class_id, branchName, r.subject || 'All subjects', r.is_active ? 'Active' : 'Inactive'];
    if (page === 'Examinations') return [r.name, branchName, divisionName, formatDate(r.exam_date), formatRole(r.status)];
    if (page === 'Fee Structures') return [r.fee_name, branchName, [divisionNames[r.division_id], courseNames[r.course_id]].filter(Boolean).join(' · ') || 'General', 'Rs. ' + r.amount, formatDate(r.effective_from), r.is_active ? 'Active' : 'Inactive'];
    if (page === 'Fees & Payments' && !r.receipt_number) return [r.fee_account_id || r.id, studentNames[r.student_id] || r.student_id, r.description, 'Rs. ' + (r.balance ?? r.amount_due), formatDate(r.due_date)];
    if (page === 'Fees & Payments') return [r.receipt_number, studentNames[r.student_id] || r.student_id, branchName, 'Rs. ' + r.amount, r.reversal_of ? 'Reversal' : formatRole(r.payment_method)];
    if (page === 'Financial Reports') return [r.receipt_number, studentNames[r.student_id] || r.student_id, branchName, 'Rs. ' + r.amount, formatDate(r.paid_at)];
    if (page === 'Timetable') return [r.subject, classNames[r.class_id] || r.class_id, teacherNames[r.teacher_id] || r.teacher_id, formatDateTime(r.starts_at), formatDateTime(r.ends_at)];
    if (page === 'Attendance') return [studentNames[r.student_id] || r.student_id, (classNames[r.class_id] || r.class_id) + (r.subject ? ` · ${r.subject}` : ''), formatDate(r.attendance_date), formatRole(r.status), profileNames[r.marked_by] || r.marked_by || '—'];
    if (page === 'Teacher Payroll') return [teacherNames[r.teacher_id] || r.teacher_id, `${r.period_start} – ${r.period_end}`, r.completed_classes, 'Rs. ' + r.gross_amount, formatRole(r.status)];
    if (page === 'Class Delivery') return [teacherNames[r.teacher_id] || r.teacher_id, classNames[r.class_id] || r.class_id, formatDate(r.class_date), formatRole(r.status), profileNames[r.approved_by] || '—'];
    if (page === 'Attendance Corrections') return [r.attendance_record_id, profileNames[r.requested_by] || r.requested_by, formatRole(r.requested_status), r.reason, formatRole(r.status)];
    if (page === 'Approvals') return [formatRole(r.request_type), branchName, profileNames[r.requested_by] || r.requested_by, formatDate(r.created_at), formatRole(r.status)];
    if (page === 'Notifications') return [r.title, r.body, profileNames[r.recipient_user_id] || r.recipient_user_id, formatDate(r.created_at), r.read_at ? 'Read' : 'Unread'];
    if (page === 'Audit Trail') return [r.action, r.table_name, r.record_id || '—', profileNames[r.actor_user_id] || r.actor_user_id || '—', formatDate(r.created_at)];
    if (page === 'Users & Roles') {
      return [
        r.profiles?.full_name || profileNames[r.user_id] || r.user_id,
        r.profiles?.email || '—',
        branchName,
        formatRole(r.role),
        r.is_active ? 'Active' : 'Inactive'
      ];
    }
    if (page === 'Branches') return [r.code, r.name, r.is_active ? 'Active' : 'Inactive', formatDate(r.created_at)];
    return Object.values(r).slice(0, 5).map(String);
  });
}
