import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus, Search, Download, CheckCircle2, AlertCircle, FileSpreadsheet, FileText,
  X, RefreshCw, ShieldCheck, Settings, CircleHelp, UserPlus
} from 'lucide-react';
import {
  isSupabaseConfigured, listRecords, getBranches, insertRecord, inviteUser
} from './supabase.js';
import { exportRowsCsv, exportRowsPdf, ReportsCenter } from './reports.jsx';

const MODULES = {
  'Students': { title: 'Student directory', desc: 'Student registrations and branch-linked records.', table: 'students' },
  'Teachers': { title: 'Teacher directory', desc: 'Staff profiles and employment details.', table: 'teachers' },
  'Courses & Divisions': { title: 'Courses & divisions', desc: 'Programmes, divisions and course ownership.', table: 'courses' },
  'Examinations': { title: 'Examinations & marks', desc: 'Examination schedules and academic results.', table: 'examinations' },
  'Fees & Payments': { title: 'Fees & payments', desc: 'Fee structures, student balances and payment receipts.', table: 'payments' },
  'Timetable': { title: 'Timetable planner', desc: 'Class schedules and teaching assignments.', table: 'timetable_entries' },
  'Attendance': { title: 'Attendance register', desc: 'Submitted attendance and correction workflows.', table: 'attendance_records', order: 'submitted_at.desc' },
  'Teacher Payroll': { title: 'Teacher payroll', desc: 'Approved class-based earnings and salary statements.', table: 'salary_statements' },
  'Financial Reports': { title: 'Financial reports', desc: 'Branch-separated collections, arrears and payroll summaries.', table: 'payments' },
  'Approvals': { title: 'Approval centre', desc: 'Review branch requests and authorization workflows.', table: 'approval_requests' },
  'Notifications': { title: 'Notifications', desc: 'System alerts and branch announcements.', table: 'notifications' },
  'Audit Trail': { title: 'Audit trail', desc: 'Trace important record changes and financial activity.', table: 'audit_logs' },
  'Users & Roles': {
    title: 'Users & permissions',
    desc: 'Account profiles and branch-scoped role assignments.',
    table: 'branch_memberships',
    select: 'id,user_id,branch_id,role,is_active,created_at,profiles(full_name,email)'
  },
  'Branches': { title: 'Institutions', desc: 'Manage the two institutions in this Education ERP.', table: 'branches' }
};

const COLUMNS = {
  'Students': ['Student ID', 'Student name', 'Branch', 'Division / grade', 'Status'],
  'Teachers': ['Employee ID', 'Teacher account', 'Branch', 'Qualifications', 'Status'],
  'Courses & Divisions': ['Course code', 'Course / division', 'Branch', 'Division', 'Status'],
  'Examinations': ['Exam', 'Branch', 'Division', 'Date', 'Status'],
  'Fees & Payments': ['Receipt / Fee', 'Student', 'Description / Branch', 'Amount', 'Due / Method'],
  'Timetable': ['Subject', 'Class', 'Teacher', 'Starts', 'Ends'],
  'Attendance': ['Student', 'Class', 'Date', 'Status', 'Marked by'],
  'Teacher Payroll': ['Teacher', 'Period', 'Completed classes', 'Gross amount', 'Status'],
  'Financial Reports': ['Receipt', 'Student', 'Branch', 'Amount', 'Paid at'],
  'Approvals': ['Request type', 'Branch', 'Requested by', 'Submitted', 'Status'],
  'Notifications': ['Title', 'Message', 'Recipient', 'Created', 'Read'],
  'Audit Trail': ['Action', 'Table', 'Record', 'Actor', 'Created'],
  'Users & Roles': ['User', 'Email', 'Branch', 'Role', 'Status'],
  'Branches': ['Code', 'Institution', 'Status', 'Created']
};

const PAGE_ACTIONS = {
  'Students': ['Students'],
  'Teachers': ['Teachers'],
  'Courses & Divisions': ['Courses & Divisions', 'Classes'],
  'Timetable': ['Timetable', 'Classes'],
  'Attendance': ['Attendance'],
  'Examinations': ['Examinations'],
  'Fees & Payments': ['Fees & Payments', 'Fee Account'],
  'Financial Reports': ['Fees & Payments', 'Fee Account'],
  'Teacher Payroll': ['Teacher Payroll'],
  'Approvals': ['Approvals'],
  'Users & Roles': ['Users & Roles']
};

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function formatRole(role) {
  return String(role || '—').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function getManagedBranches(ctx) {
  if (ctx.isDirector) return ctx.branches;
  return ctx.branches.filter(b => ctx.memberships.some(m => m.branch_id === b.id && m.role === 'branch_manager'));
}

function getFinanceBranches(ctx) {
  if (ctx.isDirector) return ctx.branches;
  return ctx.branches.filter(b => ctx.memberships.some(
    m => m.branch_id === b.id && ((b.code === 'GSIS' && m.role === 'accountant') || (b.code === 'VA' && m.role === 'branch_manager'))
  ));
}

function getAllUserBranches(ctx) {
  if (ctx.isDirector) return ctx.branches;
  return ctx.branches.filter(b => ctx.memberships.some(m => m.branch_id === b.id));
}

function branchOpts(list) {
  return list.map(b => [b.id, b.name]);
}

function filterByBranch(list, branchId) {
  return branchId ? list.filter(item => item.branch_id === branchId) : list;
}

const FORM_DEFS = {
  'Students': {
    button: 'Register student',
    title: 'Register student',
    desc: 'New student registration is saved directly to the selected institution.',
    submit: 'Save registration',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ student_number: '', full_name: '', branch_id: ctx.defaultBranchId, division_id: '', status: 'active' }),
    fields: (values, ctx) => {
      const divs = filterByBranch(ctx.divisions, values.branch_id);
      return [
        { name: 'student_number', label: 'Student number', placeholder: 'e.g. GS-2026-001', required: true },
        { name: 'full_name', label: 'Full name', placeholder: 'Student full name', required: true },
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id'] },
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: divs.map(d => [d.id, d.name]) }] : []),
        { name: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive'], ['transferred', 'Transferred'], ['graduated', 'Graduated']] }
      ];
    },
    submitData: async (values, ctx) => {
      await insertRecord('students', {
        student_number: values.student_number.trim(),
        full_name: values.full_name.trim(),
        branch_id: values.branch_id,
        status: values.status || 'active',
        created_by: ctx.userId,
        ...(values.division_id ? { division_id: values.division_id } : {})
      }, ctx.session);
      return 'Student record saved to Supabase.';
    }
  },
  'Teachers': {
    button: 'Add teacher',
    title: 'Add teacher profile',
    desc: 'Link an existing user profile to an institution as teaching staff.',
    submit: 'Save teacher',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ user_id: '', branch_id: ctx.defaultBranchId, employee_number: '', qualifications: '', phone: '', employment_status: 'active' }),
    fields: (values, ctx) => [
      { name: 'employee_number', label: 'Employee number', placeholder: 'e.g. T-GS-001', required: true },
      { name: 'user_id', label: 'User account', type: 'select', options: ctx.profiles.map(p => [p.id, `${p.full_name} (${p.email || p.id.slice(0, 8)})`]), required: true },
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true },
      { name: 'qualifications', label: 'Qualifications', placeholder: 'e.g. B.Sc. Mathematics' },
      { name: 'phone', label: 'Phone', placeholder: 'e.g. +94 77 123 4567' },
      { name: 'employment_status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive'], ['on_leave', 'On Leave']] }
    ],
    submitData: async (values, ctx) => {
      await insertRecord('teachers', {
        user_id: values.user_id,
        branch_id: values.branch_id,
        employee_number: values.employee_number.trim(),
        qualifications: values.qualifications?.trim() || null,
        phone: values.phone?.trim() || null,
        employment_status: values.employment_status || 'active'
      }, ctx.session);
      return 'Teacher profile saved to Supabase.';
    }
  },
  'Courses & Divisions': {
    button: 'Add course',
    title: 'Add course',
    desc: 'Create an academic course or programme under an institution.',
    submit: 'Save course',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, division_id: '', course_code: '', name: '', is_active: 'true' }),
    fields: (values, ctx) => {
      const divs = filterByBranch(ctx.divisions, values.branch_id);
      return [
        { name: 'course_code', label: 'Course code', placeholder: 'e.g. VA-IELTS-01' },
        { name: 'name', label: 'Course name', placeholder: 'e.g. IELTS Academic Prep', required: true },
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id'] },
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: divs.map(d => [d.id, d.name]) }] : []),
        { name: 'is_active', label: 'Status', type: 'select', options: [['true', 'Active'], ['false', 'Inactive']] }
      ];
    },
    submitData: async (values, ctx) => {
      await insertRecord('courses', {
        branch_id: values.branch_id,
        name: values.name.trim(),
        course_code: values.course_code?.trim() || null,
        is_active: values.is_active !== 'false',
        ...(values.division_id ? { division_id: values.division_id } : {})
      }, ctx.session);
      return 'Course saved to Supabase.';
    }
  },
  'Classes': {
    button: 'Add class',
    secondary: true,
    title: 'Create class',
    desc: 'Classes connect courses, timetables and attendance registers.',
    submit: 'Save class',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, division_id: '', course_id: '', name: '', academic_year: String(new Date().getFullYear()) }),
    fields: (values, ctx) => {
      const divs = filterByBranch(ctx.divisions, values.branch_id);
      const courses = filterByBranch(ctx.courses, values.branch_id);
      return [
        { name: 'name', label: 'Class name', placeholder: 'e.g. Grade 8A / IELTS Batch A', required: true },
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id', 'course_id'] },
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: divs.map(d => [d.id, d.name]) }] : []),
        ...(courses.length ? [{ name: 'course_id', label: 'Course', type: 'select', options: courses.map(c => [c.id, c.name]) }] : []),
        { name: 'academic_year', label: 'Academic year', type: 'number', placeholder: '2026' }
      ];
    },
    submitData: async (values, ctx) => {
      await insertRecord('classes', {
        branch_id: values.branch_id,
        name: values.name.trim(),
        academic_year: values.academic_year ? Number(values.academic_year) : null,
        ...(values.division_id ? { division_id: values.division_id } : {}),
        ...(values.course_id ? { course_id: values.course_id } : {})
      }, ctx.session);
      return 'Class created in Supabase.';
    }
  },
  'Timetable': {
    button: 'Add schedule',
    title: 'Add timetable entry',
    desc: 'Assign a class, teacher and session window.',
    submit: 'Save schedule',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, class_id: '', teacher_id: '', subject: '', classroom: '', starts_at: '', ends_at: '', status: 'published' }),
    fields: (values, ctx) => {
      const classes = filterByBranch(ctx.classes, values.branch_id);
      const teachers = filterByBranch(ctx.teachers, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['class_id', 'teacher_id'] },
        { name: 'class_id', label: 'Class', type: 'select', options: classes.map(c => [c.id, c.name]), required: true },
        { name: 'teacher_id', label: 'Teacher', type: 'select', options: teachers.map(t => [t.id, ctx.teacherLabel(t)]), required: true },
        { name: 'subject', label: 'Subject', placeholder: 'e.g. Mathematics', required: true },
        { name: 'classroom', label: 'Classroom', placeholder: 'e.g. Room 204' },
        { name: 'starts_at', label: 'Starts at', type: 'datetime-local', required: true },
        { name: 'ends_at', label: 'Ends at', type: 'datetime-local', required: true },
        { name: 'status', label: 'Status', type: 'select', options: [['draft', 'Draft'], ['published', 'Published'], ['cancelled', 'Cancelled']] }
      ];
    },
    submitData: async (values, ctx) => {
      if (new Date(values.ends_at) <= new Date(values.starts_at)) {
        throw new Error('End time must be after start time.');
      }
      await insertRecord('timetable_entries', {
        branch_id: values.branch_id,
        class_id: values.class_id,
        teacher_id: values.teacher_id,
        subject: values.subject.trim(),
        classroom: values.classroom?.trim() || null,
        starts_at: new Date(values.starts_at).toISOString(),
        ends_at: new Date(values.ends_at).toISOString(),
        status: values.status || 'published',
        created_by: ctx.userId
      }, ctx.session);
      return 'Timetable entry saved.';
    }
  },
  'Attendance': {
    button: 'Mark attendance',
    title: 'Submit attendance record',
    desc: 'Submitted attendance rows are immutable; corrections require a manager-approved request.',
    submit: 'Submit attendance',
    canAccess: ctx => ctx.canSubmitAttendance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, class_id: '', student_id: '', attendance_date: todayISO(), status: 'present' }),
    fields: (values, ctx) => {
      const branchPool = ctx.isDirector ? ctx.branches : getAllUserBranches(ctx);
      const classes = filterByBranch(ctx.classes, values.branch_id);
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(branchPool), required: true, resets: ['class_id', 'student_id'] },
        { name: 'class_id', label: 'Class', type: 'select', options: classes.map(c => [c.id, c.name]), required: true },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true },
        { name: 'attendance_date', label: 'Date', type: 'date', required: true },
        { name: 'status', label: 'Status', type: 'select', options: [['present', 'Present'], ['absent', 'Absent'], ['late', 'Late'], ['excused', 'Excused']], required: true }
      ];
    },
    submitData: async (values, ctx) => {
      await insertRecord('attendance_records', {
        branch_id: values.branch_id,
        class_id: values.class_id,
        student_id: values.student_id,
        attendance_date: values.attendance_date,
        status: values.status || 'present',
        marked_by: ctx.userId
      }, ctx.session);
      return 'Attendance submitted.';
    }
  },
  'Examinations': {
    button: 'Add examination',
    title: 'Create examination',
    desc: 'Schedule an examination for an institution or division.',
    submit: 'Save examination',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, division_id: '', name: '', exam_date: todayISO(), academic_year: String(new Date().getFullYear()), status: 'draft' }),
    fields: (values, ctx) => {
      const divs = filterByBranch(ctx.divisions, values.branch_id);
      return [
        { name: 'name', label: 'Exam title', placeholder: 'e.g. Term 1 Assessment', required: true },
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id'] },
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: divs.map(d => [d.id, d.name]) }] : []),
        { name: 'exam_date', label: 'Exam date', type: 'date' },
        { name: 'academic_year', label: 'Academic year', type: 'number', placeholder: '2026' },
        { name: 'status', label: 'Status', type: 'select', options: [['draft', 'Draft'], ['published', 'Published'], ['completed', 'Completed']] }
      ];
    },
    submitData: async (values, ctx) => {
      await insertRecord('examinations', {
        branch_id: values.branch_id,
        name: values.name.trim(),
        exam_date: values.exam_date || null,
        academic_year: values.academic_year ? Number(values.academic_year) : null,
        status: values.status || 'draft',
        ...(values.division_id ? { division_id: values.division_id } : {})
      }, ctx.session);
      return 'Examination created.';
    }
  },
  'Fees & Payments': {
    button: 'Record payment',
    title: 'Record fee payment',
    desc: 'Payments are append-only ledger entries scoped to the student institution.',
    submit: 'Save payment',
    canAccess: ctx => ctx.canManageFinance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, student_id: '', receipt_number: '', amount: '', payment_method: 'cash', notes: '' }),
    fields: (values, ctx) => {
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getFinanceBranches(ctx)), required: true, resets: ['student_id'] },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true },
        { name: 'receipt_number', label: 'Receipt number', placeholder: 'e.g. GS-1049', required: true },
        { name: 'amount', label: 'Amount (LKR)', type: 'number', placeholder: 'e.g. 15000', required: true },
        { name: 'payment_method', label: 'Method', type: 'select', options: [['cash', 'Cash'], ['bank_transfer', 'Bank Transfer'], ['card', 'Card'], ['online', 'Online'], ['other', 'Other']] },
        { name: 'notes', label: 'Notes', placeholder: 'Optional reference' }
      ];
    },
    submitData: async (values, ctx) => {
      if (!(Number(values.amount) > 0)) throw new Error('Amount must be greater than 0.');
      await insertRecord('payments', {
        branch_id: values.branch_id,
        student_id: values.student_id,
        receipt_number: values.receipt_number.trim(),
        amount: Number(values.amount),
        payment_method: values.payment_method || 'cash',
        notes: values.notes?.trim() || null,
        recorded_by: ctx.userId
      }, ctx.session);
      return 'Payment receipt recorded.';
    }
  },
  'Fee Account': {
    button: 'Add fee due',
    secondary: true,
    title: 'Add student fee due',
    desc: 'Assign a payable fee charge to a student account.',
    submit: 'Save fee due',
    canAccess: ctx => ctx.canManageFinance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, student_id: '', description: '', amount_due: '', due_date: todayISO(), academic_period: 'Term 1 2026' }),
    fields: (values, ctx) => {
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getFinanceBranches(ctx)), required: true, resets: ['student_id'] },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true },
        { name: 'description', label: 'Description', placeholder: 'e.g. Term 1 Tuition Fee', required: true },
        { name: 'amount_due', label: 'Amount due (LKR)', type: 'number', placeholder: 'e.g. 25000', required: true },
        { name: 'due_date', label: 'Due date', type: 'date' },
        { name: 'academic_period', label: 'Period', placeholder: 'e.g. Term 1 2026' }
      ];
    },
    submitData: async (values, ctx) => {
      if (Number(values.amount_due) < 0) throw new Error('Amount due cannot be negative.');
      await insertRecord('student_fee_accounts', {
        branch_id: values.branch_id,
        student_id: values.student_id,
        description: values.description.trim(),
        amount_due: Number(values.amount_due),
        due_date: values.due_date || null,
        academic_period: values.academic_period?.trim() || null
      }, ctx.session);
      return 'Student fee due saved.';
    }
  },
  'Teacher Payroll': {
    button: 'Add salary statement',
    title: 'Create salary statement',
    desc: 'Prepare a teacher salary statement based on completed approved classes.',
    submit: 'Save statement',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, teacher_id: '', period_start: todayISO(), period_end: todayISO(), completed_classes: '0', gross_amount: '0', status: 'draft' }),
    fields: (values, ctx) => {
      const teachers = filterByBranch(ctx.teachers, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['teacher_id'] },
        { name: 'teacher_id', label: 'Teacher', type: 'select', options: teachers.map(t => [t.id, ctx.teacherLabel(t)]), required: true },
        { name: 'period_start', label: 'Period start', type: 'date', required: true },
        { name: 'period_end', label: 'Period end', type: 'date', required: true },
        { name: 'completed_classes', label: 'Completed classes', type: 'number', required: true },
        { name: 'gross_amount', label: 'Gross amount (LKR)', type: 'number', required: true },
        { name: 'status', label: 'Status', type: 'select', options: [['draft', 'Draft'], ['manager_approved', 'Manager Approved'], ['director_authorized', 'Director Authorized'], ['paid', 'Paid']] }
      ];
    },
    submitData: async (values, ctx) => {
      if (values.period_end < values.period_start) throw new Error('Period end must be on or after period start.');
      await insertRecord('salary_statements', {
        branch_id: values.branch_id,
        teacher_id: values.teacher_id,
        period_start: values.period_start,
        period_end: values.period_end,
        completed_classes: Number(values.completed_classes) || 0,
        gross_amount: Number(values.gross_amount) || 0,
        status: values.status || 'draft'
      }, ctx.session);
      return 'Salary statement created.';
    }
  },
  'Approvals': {
    button: 'New request',
    title: 'Submit approval request',
    desc: 'Create a branch approval request for manager or director review.',
    submit: 'Submit request',
    canAccess: ctx => ctx.isDirector || ctx.memberships.length > 0,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, request_type: 'general_approval', reason: '' }),
    fields: (_values, ctx) => [
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getAllUserBranches(ctx)), required: true },
      {
        name: 'request_type',
        label: 'Request type',
        type: 'select',
        options: [
          ['general_approval', 'General Approval'],
          ['attendance_correction', 'Attendance Correction'],
          ['salary_authorization', 'Salary Authorization'],
          ['fee_adjustment', 'Fee Adjustment']
        ],
        required: true
      },
      { name: 'reason', label: 'Reason / details', placeholder: 'Describe what needs approval', required: true }
    ],
    submitData: async (values, ctx) => {
      await insertRecord('approval_requests', {
        branch_id: values.branch_id,
        requested_by: ctx.userId,
        request_type: values.request_type,
        reason: values.reason.trim(),
        status: 'pending'
      }, ctx.session);
      return 'Approval request submitted.';
    }
  },
  'Users & Roles': {
    button: 'Invite user',
    icon: UserPlus,
    title: 'Create an individual account',
    desc: 'Send a secure sign-in invitation and assign one institution and role.',
    submit: 'Create account & send invitation',
    canAccess: ctx => ctx.isDirector,
    defaults: ctx => ({ full_name: '', email: '', branch_id: ctx.defaultBranchId, role: 'branch_manager' }),
    fields: (_values, ctx) => [
      { name: 'full_name', label: 'Full name', placeholder: 'Staff or user full name', required: true },
      { name: 'email', label: 'Email address', type: 'email', placeholder: 'name@example.com', required: true },
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(ctx.branches), required: true },
      {
        name: 'role',
        label: 'Account role',
        type: 'select',
        options: [
          ['branch_manager', 'Manager'],
          ['accountant', 'Accountant (Good Shepherd)'],
          ['teacher', 'Teacher'],
          ['student', 'Student'],
          ['parent', 'Parent']
        ],
        required: true
      }
    ],
    submitData: async (values, ctx) => {
      const res = await inviteUser({
        full_name: values.full_name.trim(),
        email: values.email.trim(),
        branch_id: values.branch_id,
        role: values.role
      }, ctx.session);
      return `Invitation sent to ${res?.email || values.email}. The user must accept the email invitation and set a password before signing in.`;
    }
  }
};

function mapRows(page, records, lookups) {
  const branchNames = Object.fromEntries(lookups.branches.map(b => [b.id, b.name]));
  const divisionNames = Object.fromEntries(lookups.divisions.map(d => [d.id, d.name]));
  const studentNames = Object.fromEntries(lookups.students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]));
  const classNames = Object.fromEntries(lookups.classes.map(c => [c.id, c.name]));
  const profileNames = Object.fromEntries(lookups.profiles.map(p => [p.id, p.full_name]));
  const teacherNames = Object.fromEntries(lookups.teachers.map(t => [t.id, lookups.teacherLabel(t)]));

  return records.map(r => {
    const branchName = branchNames[r.branch_id] || '—';
    const divisionName = divisionNames[r.division_id] || '—';
    if (page === 'Students') return [r.student_number, r.full_name, branchName, divisionName, formatRole(r.status)];
    if (page === 'Teachers') return [r.employee_number, profileNames[r.user_id] || r.user_id, branchName, r.qualifications || '—', formatRole(r.employment_status)];
    if (page === 'Courses & Divisions') return [r.course_code || '—', r.name, branchName, divisionName, r.is_active ? 'Active' : 'Inactive'];
    if (page === 'Examinations') return [r.name, branchName, divisionName, formatDate(r.exam_date), formatRole(r.status)];
    if (page === 'Fees & Payments' && !r.receipt_number) return [r.id, studentNames[r.student_id] || r.student_id, r.description, 'Rs. ' + r.amount_due, formatDate(r.due_date)];
    if (page === 'Fees & Payments') return [r.receipt_number, studentNames[r.student_id] || r.student_id, branchName, 'Rs. ' + r.amount, formatRole(r.payment_method)];
    if (page === 'Financial Reports') return [r.receipt_number, studentNames[r.student_id] || r.student_id, branchName, 'Rs. ' + r.amount, formatDate(r.paid_at)];
    if (page === 'Timetable') return [r.subject, classNames[r.class_id] || r.class_id, teacherNames[r.teacher_id] || r.teacher_id, formatDateTime(r.starts_at), formatDateTime(r.ends_at)];
    if (page === 'Attendance') return [studentNames[r.student_id] || r.student_id, classNames[r.class_id] || r.class_id, formatDate(r.attendance_date), formatRole(r.status), profileNames[r.marked_by] || r.marked_by];
    if (page === 'Teacher Payroll') return [teacherNames[r.teacher_id] || r.teacher_id, `${r.period_start} – ${r.period_end}`, r.completed_classes, 'Rs. ' + r.gross_amount, formatRole(r.status)];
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

function StaticSystemPage({ page, branch, profile, go }) {
  const configs = {
    'Documents': {
      icon: FileSpreadsheet,
      title: 'Document library & imports',
      desc: 'Central workspace for institutional documents, admission files and CSV/Excel import staging.',
      cards: [
        {
          heading: 'Excel & CSV Student Import',
          body: 'Bulk student onboarding templates will validate branch and division rules before creating student records.',
          items: [['Active branch scope', branch], ['Supported institutions', 'Good Shepherd & Victorian Academy'], ['Storage backend', 'Staged for next milestone']]
        },
        {
          heading: 'Financial & Academic Exports',
          body: 'Official fee receipts, salary statements and report cards follow branch isolation policies.',
          items: [['Audit trail', 'Enabled on core tables'], ['Receipt rule', 'Append-only payment ledger'], ['Role enforcement', 'PostgreSQL RLS active']]
        }
      ]
    },
    'Settings': {
      icon: Settings,
      title: 'System & workspace settings',
      desc: 'Review your active Education ERP session, branch scope and security configuration.',
      cards: [
        {
          heading: 'Active Account Session',
          body: 'Your session is authenticated through Supabase Auth and scoped by row-level security.',
          items: [
            ['Account name', profile?.full_name || 'User'],
            ['Email', profile?.email || '—'],
            ['Role', profile?.roleLabel || 'User'],
            ['Selected branch view', branch]
          ]
        },
        {
          heading: 'Platform Architecture',
          body: 'Multi-branch data boundaries are enforced at the database layer.',
          items: [
            ['Database', 'Supabase PostgreSQL (RLS enabled)'],
            ['Institutions seeded', 'GSIS & Victorian Academy'],
            ['VA Divisions', 'IELTS, Diploma, Evening, Abacus']
          ]
        }
      ]
    },
    'Help & Support': {
      icon: CircleHelp,
      title: 'Help & access policy guide',
      desc: 'Quick reference for institutional roles, approval rules and data isolation boundaries.',
      cards: [
        {
          heading: 'Role & Access Boundaries',
          body: 'Every record is scoped to its institution and approved role permissions.',
          items: [
            ['Director / Super Admin', 'Full oversight across both institutions'],
            ['Branch Manager', 'Manages registrations & branch operations'],
            ['Accountant', 'Restricted to Good Shepherd finance only'],
            ['Students & Parents', 'Read-only access to linked records']
          ]
        },
        {
          heading: 'Immutable Workflow Rules',
          body: 'Sensitive operational records cannot be silently overwritten.',
          items: [
            ['Attendance', 'Corrections require manager approval'],
            ['Fee payments', 'Append-only; use reversals for fixes'],
            ['Teacher payroll', 'Paid only on approved completed classes']
          ]
        }
      ]
    }
  };
  const cfg = configs[page] || configs['Help & Support'];
  const Icon = cfg.icon;
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">SYSTEM WORKSPACE</div>
          <h1>{cfg.title}</h1>
          <p>{cfg.desc}</p>
        </div>
        <div className="heading-actions">
          {page === 'Documents' && (
            <button className="primary" onClick={() => go('Reports Center')}>
              <FileText size={16} /> Open Reports Center
            </button>
          )}
          <button className="secondary" onClick={() => go('Dashboard')}>Back to dashboard</button>
        </div>
      </div>
      <div className="welcome-strip compact">
        <div className="welcome-icon"><Icon size={20} /></div>
        <div><b>{branch}</b><p>Live Supabase session active · Policies enforced by row-level security.</p></div>
        <span className="live-status"><i /> CONNECTED</span>
      </div>
      <div className="info-grid">
        {cfg.cards.map(c => (
          <section className="panel info-card" key={c.heading}>
            <h3>{c.heading}</h3>
            <p>{c.body}</p>
            <div className="info-list">
              {c.items.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

function DynamicCreateForm({ def, values, setValues, ctx, saving, onSubmit, onClose }) {
  const fields = def.fields(values, ctx);
  const handleSubmit = e => {
    e.preventDefault();
    onSubmit(fields);
  };
  return (
    <section className="panel" style={{ marginBottom: 15 }}>
      <div className="panel-head">
        <div>
          <h3>{def.title}</h3>
          <p>{def.desc}</p>
        </div>
        <button className="more-btn" type="button" onClick={onClose}><X /></button>
      </div>
      <form className="management-form" onSubmit={handleSubmit}>
        {fields.map(f => (
          <label key={f.name}>
            {f.label}{f.required ? ' *' : ''}
            {f.type === 'select' ? (
              <select
                value={values[f.name] ?? ''}
                onChange={e => {
                  const val = e.target.value;
                  setValues(prev => {
                    const next = { ...prev, [f.name]: val };
                    (f.resets || []).forEach(k => { next[k] = ''; });
                    return next;
                  });
                }}
              >
                {!f.options.some(([v]) => v === (values[f.name] ?? '')) && <option value="">Select {f.label.toLowerCase()}</option>}
                {f.options.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
              </select>
            ) : (
              <input
                type={f.type || 'text'}
                value={values[f.name] ?? ''}
                onChange={e => setValues(prev => ({ ...prev, [f.name]: e.target.value }))}
                placeholder={f.placeholder || ''}
              />
            )}
          </label>
        ))}
        <button className="primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : def.submit} <CheckCircle2 size={15} />
        </button>
      </form>
    </section>
  );
}

export function ManagementWorkspace(props) {
  const { page, branch, session, profile, go } = props;
  if (page === 'Reports Center') {
    return <ReportsCenter branch={branch} session={session} profile={profile} />;
  }
  if (page === 'Documents' || page === 'Settings' || page === 'Help & Support') {
    return <StaticSystemPage page={page} branch={branch} profile={profile} go={go} />;
  }
  return <ManagementTableWorkspace {...props} />;
}

function ManagementTableWorkspace({ page, branch, query, setQuery, session, profile, go, onDataChange }) {

  const meta = MODULES[page] || MODULES['Users & Roles'];
  const accountRole = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');
  const isFamilyFeeView = page === 'Fees & Payments' && (accountRole === 'student' || accountRole === 'parent');
  const recordsTable = isFamilyFeeView ? 'student_fee_accounts' : meta.table;
  const recordsSelect = isFamilyFeeView ? '*' : (meta.select || '*');

  const [rows, setRows] = useState([]);
  const [lookups, setLookups] = useState({ branches: [], divisions: [], students: [], teachers: [], classes: [], courses: [], profiles: [] });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activeFormKey, setActiveFormKey] = useState('');
  const [formValues, setFormValues] = useState({});
  const [notice, setNotice] = useState(null);

  const isDirector = profile?.system_role === 'director';
  const memberships = profile?.memberships || [];
  const selectedBranchObj = lookups.branches.find(b => b.name === branch);

  const ctx = useMemo(() => {
    const profileById = Object.fromEntries(lookups.profiles.map(p => [p.id, p.full_name]));
    const teacherLabel = t => {
      const name = profileById[t.user_id];
      return name ? `${t.employee_number} · ${name}` : t.employee_number;
    };
    const isBranchManager = memberships.some(
      m => m.role === 'branch_manager' && (!selectedBranchObj || m.branch_id === selectedBranchObj.id)
    );
    const canManageFinance = isDirector || memberships.some(m => {
      const b = lookups.branches.find(x => x.id === m.branch_id);
      const matchesBranch = !selectedBranchObj || m.branch_id === selectedBranchObj.id;
      return matchesBranch && ((b?.code === 'GSIS' && m.role === 'accountant') || (b?.code === 'VA' && m.role === 'branch_manager'));
    });
    return {
      ...lookups,
      teacherLabel,
      session,
      userId: session?.user?.id,
      isDirector,
      memberships,
      defaultBranchId: selectedBranchObj?.id || (lookups.branches.length === 1 ? lookups.branches[0].id : ''),
      canManageStudents: isDirector || isBranchManager,
      canManageFinance,
      canSubmitAttendance: isDirector || isBranchManager || memberships.some(m => m.role === 'teacher')
    };
  }, [lookups, session, isDirector, memberships, selectedBranchObj]);

  const load = useCallback(async () => {
    if (!session || !isSupabaseConfigured) return;
    setLoading(true);
    setError('');
    try {
      const [branches, divisions, students, teachers, classes, courses, profiles] = await Promise.all([
        getBranches(session),
        listRecords('divisions', session, { select: 'id,branch_id,code,name', order: 'name.asc', limit: 50 }).catch(() => []),
        listRecords('students', session, { select: 'id,branch_id,student_number,full_name', order: 'full_name.asc', limit: 500 }).catch(() => []),
        listRecords('teachers', session, { select: 'id,branch_id,user_id,employee_number', order: 'employee_number.asc', limit: 300 }).catch(() => []),
        listRecords('classes', session, { select: 'id,branch_id,name', order: 'name.asc', limit: 300 }).catch(() => []),
        listRecords('courses', session, { select: 'id,branch_id,name', order: 'name.asc', limit: 300 }).catch(() => []),
        listRecords('profiles', session, { select: 'id,full_name,email', order: 'full_name.asc', limit: 500 }).catch(() => [])
      ]);
      const profileById = Object.fromEntries(profiles.map(p => [p.id, p.full_name]));
      const nextLookups = {
        branches, divisions, students, teachers, classes, courses, profiles,
        teacherLabel: t => (profileById[t.user_id] ? `${t.employee_number} · ${profileById[t.user_id]}` : t.employee_number)
      };
      setLookups({ branches, divisions, students, teachers, classes, courses, profiles });
      const selected = branches.find(x => x.name === branch);
      const filters = {};
      if (selected && recordsTable !== 'branches' && recordsTable !== 'notifications') {
        filters.branch_id = 'eq.' + selected.id;
      }
      const data = await listRecords(recordsTable, session, {
        select: recordsSelect,
        filters,
        order: meta.order || 'created_at.desc',
        limit: 500
      });
      setRows(mapRows(page, data, nextLookups));
    } catch (e) {
      setError(e.message || 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  }, [page, branch, recordsTable, recordsSelect, meta.order, session]);

  useEffect(() => {
    setNotice(null);
    setActiveFormKey('');
    setRows([]);
    load();
  }, [load]);

  const availableActions = useMemo(
    () => (PAGE_ACTIONS[page] || []).filter(key => FORM_DEFS[key]?.canAccess(ctx)),
    [page, ctx]
  );

  const toggleForm = key => {
    if (activeFormKey === key) {
      setActiveFormKey('');
      return;
    }
    setFormValues(FORM_DEFS[key].defaults(ctx));
    setActiveFormKey(key);
  };

  const handleFormSubmit = async fields => {
    const def = FORM_DEFS[activeFormKey];
    if (!def) return;
    const missing = fields.find(f => f.required && !String(formValues[f.name] ?? '').trim());
    if (missing) {
      setNotice({ tone: 'warn', text: `${missing.label} is required.` });
      return;
    }
    setSaving(true);
    try {
      const successText = await def.submitData(formValues, ctx);
      setActiveFormKey('');
      setNotice({ tone: 'success', text: successText });
      await load();
      onDataChange?.();
    } catch (e) {
      setNotice({ tone: 'warn', text: e.message || 'Unable to save record.' });
    } finally {
      setSaving(false);
    }
  };

  const cols = COLUMNS[page] || COLUMNS['Users & Roles'];
  const visible = useMemo(
    () => rows.filter(r => r.join(' ').toLowerCase().includes((query || '').toLowerCase())),
    [rows, query]
  );

  const handleExport = format => {
    if (!visible.length) {
      setNotice({ tone: 'warn', text: 'No records in the current view to export.' });
      return;
    }
    const slug = `${page}-${branch}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const filename = `${slug}-${todayISO()}.${format}`;
    if (format === 'pdf') {
      exportRowsPdf({
        filename,
        title: meta.title,
        subtitle: meta.desc,
        branch,
        author: profile?.full_name || profile?.email || 'Education ERP User',
        dateRange: query ? `Filtered ("${query}")` : 'Current view',
        columns: cols,
        rows: visible,
        summaryPairs: [['Module', page], ['Records Exported', visible.length], ['Branch Scope', branch]]
      });
    } else {
      exportRowsCsv(filename, cols, visible);
    }
    setNotice({ tone: 'success', text: `Exported ${visible.length} ${visible.length === 1 ? 'record' : 'records'} to ${filename}.` });
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">MANAGEMENT WORKSPACE</div>
          <h1>{meta.title}</h1>
          <p>{meta.desc}</p>
        </div>
        <div className="heading-actions">
          {page === 'Financial Reports' && (
            <button className="secondary" onClick={() => go('Reports Center')}>
              <FileText size={16} /> All Reports (PDF/CSV)
            </button>
          )}
          <button className="secondary" onClick={() => handleExport('csv')}>
            <FileSpreadsheet size={16} /> Export CSV
          </button>
          <button className="secondary" onClick={() => handleExport('pdf')}>
            <Download size={16} /> Export PDF
          </button>
          {availableActions.map(key => {
            const def = FORM_DEFS[key];
            const Icon = def.icon || Plus;
            return (
              <button
                key={key}
                className={def.secondary ? 'secondary' : 'primary'}
                onClick={() => toggleForm(key)}
              >
                <Icon size={16} /> {def.button}
              </button>
            );
          })}
        </div>
      </div>

      <div className="welcome-strip compact">
        <div className="welcome-icon"><ShieldCheck size={20} /></div>
        <div>
          <b>{branch}</b>
          <p>Live database workspace · Access is enforced by Supabase row-level security.</p>
        </div>
        <span className="live-status"><i /> CONNECTED</span>
      </div>

      {notice && (
        <div className={`notice ${notice.tone === 'success' ? 'success' : ''}`}>
          {notice.tone === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {notice.text}
          <button onClick={() => setNotice(null)}><X size={15} /></button>
        </div>
      )}

      {error && (
        <div className="notice">
          <AlertCircle size={16} />{error}
          <button onClick={load}><RefreshCw size={14} /> Retry</button>
        </div>
      )}

      {activeFormKey && FORM_DEFS[activeFormKey] && (
        <DynamicCreateForm
          def={FORM_DEFS[activeFormKey]}
          values={formValues}
          setValues={setFormValues}
          ctx={ctx}
          saving={saving}
          onSubmit={handleFormSubmit}
          onClose={() => setActiveFormKey('')}
        />
      )}

      <section className="panel table-panel">
        <div className="table-toolbar">
          <div>
            <h3>{page === 'Students' ? 'Student records' : meta.title}</h3>
            <p>{loading ? 'Loading records…' : `${visible.length} records in this view`}</p>
          </div>
          <div className="table-actions">
            <div className="search-box">
              <Search size={16} />
              <input
                value={query || ''}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search records..."
              />
            </div>
            <button className="secondary small" onClick={load}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>{cols.map(x => <th key={x}>{x.toUpperCase()}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j}>
                      {j === 0 ? (
                        <span className="id-cell">{String(v ?? '—')}</span>
                      ) : j === r.length - 1 ? (
                        <span className={'status ' + (/pending|inactive|unread|draft|rejected|leave|absent|late/i.test(String(v)) ? 'pending' : 'active')}>
                          {String(v ?? '—')}
                        </span>
                      ) : (
                        <b>{String(v ?? '—')}</b>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
              {!visible.length && !loading && (
                <tr>
                  <td colSpan={cols.length} style={{ textAlign: 'center', padding: 30 }}>
                    No records found for this branch.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-bottom">
          Showing {visible.length} records <span>Records are loaded from the authenticated database.</span>
        </div>
      </section>
    </>
  );
}
