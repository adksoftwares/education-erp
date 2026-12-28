import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, Search, Download, CheckCircle2, AlertCircle, FileSpreadsheet, FileText,
  X, RefreshCw, ShieldCheck, Settings, CircleHelp, UserPlus, Upload
} from 'lucide-react';
import {
  isSupabaseConfigured, listRecords, listRecordsCached, getBranches, getCachedBranches, invalidateWorkspaceCache, insertRecord, updateRecord, inviteUser, manageUser, rpc, listInstitutionDocuments, uploadInstitutionDocument, downloadInstitutionDocument
} from './supabase.js';
import { exportRowsCsv, exportRowsPdf, ReportsCenter } from './reports.jsx';
import { TimetableWorkspace } from './timetable-workspace.jsx';
import { CourseModulesWorkspace } from './course-modules.jsx';
import { AttendanceWorkspace } from './attendance-workspace.jsx';

const MODULES = {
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

const COLUMNS = {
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

const PAGE_ACTIONS = {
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
  'Link Student Account': {
    button:'Link student login', secondary:true, title:'Link student account',
    desc:'Connect an existing Student login to a student record.', submit:'Link account',
    canAccess:ctx=>ctx.canManageStudents, defaults:()=>({student_id:'',user_id:''}),
    fields:(v,ctx)=>[
      {name:'student_id',label:'Student',type:'select',options:ctx.students.map(s=>[s.id,s.student_number+' · '+s.full_name]),required:true},
      {name:'user_id',label:'Student login',type:'select',options:ctx.branchMemberships.filter(m=>m.role==='student'&&m.is_active).map(m=>[m.user_id,ctx.profiles.find(p=>p.id===m.user_id)?.full_name||m.user_id]),required:true}
    ],
    submitData:async(v,ctx)=>{
      const student=ctx.students.find(s=>s.id===v.student_id);
      const membership=ctx.branchMemberships.find(m=>m.user_id===v.user_id&&m.role==='student'&&m.branch_id===student?.branch_id&&m.is_active);
      if(!student||!membership)throw new Error('Choose a Student account from the same institution.');
      await updateRecord('students',{id:'eq.'+v.student_id},{linked_user_id:v.user_id},ctx.session);
      return 'Student login linked successfully.';
    }
  },
  'Link Parent Account': {
    button:'Link parent login', secondary:true, title:'Link parent to student',
    desc:'Connect a Parent login with their child’s student record.', submit:'Link parent',
    canAccess:ctx=>ctx.canManageStudents, defaults:()=>({student_id:'',user_id:'',relationship:'Parent / Guardian'}),
    fields:(v,ctx)=>[
      {name:'student_id',label:'Student',type:'select',options:ctx.students.map(s=>[s.id,s.student_number+' · '+s.full_name]),required:true},
      {name:'user_id',label:'Parent login',type:'select',options:ctx.branchMemberships.filter(m=>m.role==='parent'&&m.is_active).map(m=>[m.user_id,ctx.profiles.find(p=>p.id===m.user_id)?.full_name||m.user_id]),required:true},
      {name:'relationship',label:'Relationship',placeholder:'Parent / Guardian'}
    ],
    submitData:async(v,ctx)=>{
      const student=ctx.students.find(s=>s.id===v.student_id);
      const membership=ctx.branchMemberships.find(m=>m.user_id===v.user_id&&m.role==='parent'&&m.branch_id===student?.branch_id&&m.is_active);
      if(!student||!membership)throw new Error('Choose a Parent account from the same institution.');
      await insertRecord('parent_student_links',{student_id:v.student_id,parent_user_id:v.user_id,relationship:v.relationship||'Parent / Guardian',is_verified:true},ctx.session);
      return 'Parent account linked and verified.';
    }
  },
  'Assign Classes': {
    button:'Assign teacher to class', secondary:true, title:'Teacher class assignment',
    desc:'Grant a teacher access only to assigned classes.', submit:'Save assignment',
    canAccess:ctx=>ctx.canManageStudents, defaults:ctx=>({branch_id:ctx.defaultBranchId,teacher_id:'',class_id:'',subject:''}),
    fields:(v,ctx)=>[
      {name:'branch_id',label:'Institution',type:'select',options:branchOpts(getManagedBranches(ctx)),required:true,resets:['teacher_id','class_id']},
      {name:'teacher_id',label:'Teacher',type:'select',options:filterByBranch(ctx.teachers,v.branch_id).map(t=>[t.id,ctx.teacherLabel(t)]),required:true},
      {name:'class_id',label:'Class',type:'select',options:filterByBranch(ctx.classes,v.branch_id).map(x=>[x.id,x.name]),required:true},
      {name:'subject',label:'Subject (optional)',placeholder:'e.g. Mathematics'}
    ],
    submitData:async(v,ctx)=>{await insertRecord('teacher_class_assignments',{branch_id:v.branch_id,teacher_id:v.teacher_id,class_id:v.class_id,subject:v.subject?.trim()||null,assigned_by:ctx.userId},ctx.session);return 'Teacher class access assigned.';}
  },
  'Record Class Delivery': {
    button:'Submit completed class', title:'Submit class delivery',
    desc:'Teachers submit lessons for manager approval before payroll.', submit:'Submit for approval',
    canAccess:ctx=>ctx.canManageStudents||ctx.isTeacher,
    defaults:ctx=>({branch_id:ctx.defaultBranchId,teacher_id:ctx.teachers.find(t=>t.user_id===ctx.userId)?.id||'',class_id:'',class_date:todayISO()}),
    fields:(v,ctx)=>[
      {name:'branch_id',label:'Institution',type:'select',options:branchOpts(ctx.isDirector?ctx.branches:getAllUserBranches(ctx)),required:true},
      ...(!ctx.isTeacher?[{name:'teacher_id',label:'Teacher',type:'select',options:filterByBranch(ctx.teachers,v.branch_id).map(t=>[t.id,ctx.teacherLabel(t)]),required:true}]:[]),
      {name:'class_id',label:'Class',type:'select',options:filterByBranch(ctx.classes,v.branch_id).map(x=>[x.id,x.name]),required:true},
      {name:'class_date',label:'Class date',type:'date',required:true}
    ],
    submitData:async(v,ctx)=>{const tid=ctx.isTeacher?ctx.teachers.find(t=>t.user_id===ctx.userId)?.id:v.teacher_id;if(!tid)throw new Error('Your teacher profile is not linked yet.');await insertRecord('teacher_class_records',{branch_id:v.branch_id,teacher_id:tid,class_id:v.class_id,class_date:v.class_date,status:'pending_approval'},ctx.session);return 'Class delivery submitted for manager approval.';}
  },
  'Class Rates': {
    button:'Set class rate', secondary:true, title:'Teacher class rate',
    desc:'Set per-lesson rates and effective dates for automatic payroll.', submit:'Save class rate',
    canAccess:ctx=>ctx.canManageStudents, defaults:ctx=>({branch_id:ctx.defaultBranchId,teacher_id:'',class_id:'',rate_per_class:'',effective_from:todayISO(),effective_to:''}),
    fields:(v,ctx)=>[
      {name:'branch_id',label:'Institution',type:'select',options:branchOpts(getManagedBranches(ctx)),required:true},
      {name:'teacher_id',label:'Teacher',type:'select',options:filterByBranch(ctx.teachers,v.branch_id).map(t=>[t.id,ctx.teacherLabel(t)]),required:true},
      {name:'class_id',label:'Class (optional)',type:'select',options:[['','All classes'],...filterByBranch(ctx.classes,v.branch_id).map(x=>[x.id,x.name])]},
      {name:'rate_per_class',label:'Rate per completed class (LKR)',type:'number',required:true},
      {name:'effective_from',label:'Effective from',type:'date',required:true},
      {name:'effective_to',label:'Effective to (optional)',type:'date'}
    ],
    submitData:async(v,ctx)=>{await insertRecord('teacher_class_rates',{branch_id:v.branch_id,teacher_id:v.teacher_id,class_id:v.class_id||null,rate_per_class:Number(v.rate_per_class),effective_from:v.effective_from,effective_to:v.effective_to||null},ctx.session);return 'Teacher class rate saved.';}
  },
  'Generate Payroll': {
    button:'Generate salary statement', secondary:true, title:'Generate teacher payroll',
    desc:'Calculate earnings from approved completed lessons and effective rates.', submit:'Calculate payroll',
    canAccess:ctx=>ctx.canManageStudents, defaults:()=>({teacher_id:'',period_start:todayISO().slice(0,7)+'-01',period_end:todayISO()}),
    fields:(v,ctx)=>[
      {name:'teacher_id',label:'Teacher',type:'select',options:ctx.teachers.map(t=>[t.id,ctx.teacherLabel(t)]),required:true},
      {name:'period_start',label:'Period start',type:'date',required:true},
      {name:'period_end',label:'Period end',type:'date',required:true}
    ],
    submitData:async(v,ctx)=>{await rpc('generate_teacher_salary_statement',{p_teacher_id:v.teacher_id,p_period_start:v.period_start,p_period_end:v.period_end},ctx.session);return 'Payroll calculated from approved lessons and saved as a draft.';}
  },

  'Students': {
    button: 'Register student',
    title: 'Register student',
    editTitle: 'Edit student record',
    editSubmit: 'Save student changes',
    desc: 'Maintain the student profile and institution-linked registration details.',
    submit: 'Save registration',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ student_number: '', full_name: '', branch_id: ctx.defaultBranchId, division_id: '', date_of_birth: '', gender: '', phone: '', email: '', address: '', status: 'active' }),
    fields: (values, ctx) => {
      const divs = filterByBranch(ctx.divisions, values.branch_id || ctx.defaultBranchId);
      const divisionField = divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: [['', 'No division'], ...divs.map(d => [d.id, d.name])] }] : [];
      const personalFields = [
        { name: 'date_of_birth', label: 'Date of birth', type: 'date' },
        { name: 'gender', label: 'Gender', type: 'select', options: [['', 'Not specified'], ['female', 'Female'], ['male', 'Male'], ['other', 'Other']] },
        { name: 'phone', label: 'Phone number', placeholder: '+94 7X XXX XXXX' },
        { name: 'email', label: 'Email address', type: 'email', placeholder: 'student@example.com' },
        { name: 'address', label: 'Home address', placeholder: 'Student address' }
      ];
      if (ctx.editingRecord) {
        return [
          { name: 'student_number', label: 'Student number', required: true },
          { name: 'full_name', label: 'Full name', required: true },
          ...divisionField,
          ...personalFields,
          { name: 'status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive'], ['transferred', 'Transferred'], ['graduated', 'Graduated']] }
        ];
      }
      return [
        { name: 'student_number', label: 'Student number', placeholder: 'e.g. GS-2026-001', required: true },
        { name: 'full_name', label: 'Full name', placeholder: 'Student full name', required: true },
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id'] },
        ...divisionField,
        ...personalFields,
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
        date_of_birth: values.date_of_birth || null,
        gender: values.gender || null,
        phone: values.phone?.trim() || null,
        email: values.email?.trim() || null,
        address: values.address?.trim() || null,
        ...(values.division_id ? { division_id: values.division_id } : {})
      }, ctx.session);
      return 'Student record saved to Supabase.';
    },
    updateData: async (values, ctx, record) => {
      await updateRecord('students', { id: 'eq.' + record.id }, {
        student_number: values.student_number.trim(),
        full_name: values.full_name.trim(),
        division_id: values.division_id || null,
        date_of_birth: values.date_of_birth || null,
        gender: values.gender || null,
        phone: values.phone?.trim() || null,
        email: values.email?.trim() || null,
        address: values.address?.trim() || null,
        status: values.status || 'active'
      }, ctx.session);
      return 'Student profile updated.';
    }
  },
  'Enrolments': {
    button: 'Enrol in class',
    secondary: true,
    title: 'Enrol student in class',
    desc: 'Assign a registered student to an active class (unlocks timetable & exam visibility).',
    submit: 'Save enrolment',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, class_id: '', student_id: '', enrolled_at: todayISO() }),
    fields: (values, ctx) => {
      const classes = filterByBranch(ctx.classes, values.branch_id);
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['class_id', 'student_id'] },
        { name: 'class_id', label: 'Class', type: 'select', options: classes.map(c => [c.id, c.name]), required: true },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true },
        { name: 'enrolled_at', label: 'Enrolled date', type: 'date', required: true }
      ];
    },
    submitData: async (values, ctx) => {
      await insertRecord('class_enrolments', {
        class_id: values.class_id,
        student_id: values.student_id,
        enrolled_at: values.enrolled_at || todayISO()
      }, ctx.session);
      return 'Student enrolled in class.';
    }
  },
  'Teachers': {
    button: 'Add teacher',
    title: 'Add teacher profile',
    editTitle: 'Edit teacher profile',
    editSubmit: 'Save teacher changes',
    desc: 'Link an existing user profile to an institution as teaching staff.',
    submit: 'Save teacher',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ user_id: '', branch_id: ctx.defaultBranchId, employee_number: '', qualifications: '', phone: '', employment_status: 'active' }),
    fields: (values, ctx) => {
      if (ctx.editingRecord) return [
        { name: 'employee_number', label: 'Employee number', required: true },
        { name: 'qualifications', label: 'Qualifications', placeholder: 'e.g. B.Sc. Mathematics' },
        { name: 'phone', label: 'Phone', placeholder: 'e.g. +94 77 123 4567' },
        { name: 'employment_status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive'], ['on_leave', 'On Leave']] }
      ];
      return [
        { name: 'employee_number', label: 'Employee number', placeholder: 'e.g. T-GS-001', required: true },
        { name: 'user_id', label: 'User account', type: 'select', options: ctx.profiles.map(p => [p.id, `${p.full_name} (${p.email || p.id.slice(0, 8)})`]), required: true },
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true },
        { name: 'qualifications', label: 'Qualifications', placeholder: 'e.g. B.Sc. Mathematics' },
        { name: 'phone', label: 'Phone', placeholder: 'e.g. +94 77 123 4567' },
        { name: 'employment_status', label: 'Status', type: 'select', options: [['active', 'Active'], ['inactive', 'Inactive'], ['on_leave', 'On Leave']] }
      ];
    },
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
    },
    updateData: async (values, ctx, record) => {
      await updateRecord('teachers', { id: 'eq.' + record.id }, {
        employee_number: values.employee_number.trim(),
        qualifications: values.qualifications?.trim() || null,
        phone: values.phone?.trim() || null,
        employment_status: values.employment_status || 'active'
      }, ctx.session);
      return 'Teacher profile updated.';
    }
  },
  'Courses & Divisions': {
    button: 'Add course', title: 'Add course', editTitle: 'Edit course', editSubmit: 'Save course changes',
    desc: 'Create and maintain academic courses and programmes under an institution.', submit: 'Save course',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, division_id: '', course_code: '', name: '', is_active: 'true' }),
    fields: (values, ctx) => {
      const divs = filterByBranch(ctx.divisions, values.branch_id || ctx.defaultBranchId);
      if (ctx.editingRecord) return [
        { name: 'course_code', label: 'Course code' }, { name: 'name', label: 'Course name', required: true },
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: [['', 'No division'], ...divs.map(d => [d.id, d.name])] }] : []),
        { name: 'is_active', label: 'Status', type: 'select', options: [['true', 'Active'], ['false', 'Inactive']] }
      ];
      return [
        { name: 'course_code', label: 'Course code', placeholder: 'e.g. VA-IELTS-01' }, { name: 'name', label: 'Course name', placeholder: 'e.g. IELTS Academic Prep', required: true },
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id'] },
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: divs.map(d => [d.id, d.name]) }] : []),
        { name: 'is_active', label: 'Status', type: 'select', options: [['true', 'Active'], ['false', 'Inactive']] }
      ];
    },
    submitData: async (v, ctx) => { await insertRecord('courses', { branch_id:v.branch_id, name:v.name.trim(), course_code:v.course_code?.trim()||null, is_active:v.is_active!=='false', division_id:v.division_id||null }, ctx.session); return 'Course saved to Supabase.'; },
    updateData: async (v, ctx, r) => { await updateRecord('courses', {id:'eq.'+r.id}, {name:v.name.trim(),course_code:v.course_code?.trim()||null,division_id:v.division_id||null,is_active:v.is_active!=='false'}, ctx.session); return 'Course updated.'; }
  },
  'Classes': {
    button: 'Add class', secondary: true, title: 'Create class', editTitle: 'Edit class', editSubmit: 'Save class changes',
    desc: 'Classes connect courses, timetables and attendance registers.', submit: 'Save class',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id:ctx.defaultBranchId, division_id:'', course_id:'', name:'', academic_year:String(new Date().getFullYear()), is_active:'true' }),
    fields: (v,ctx) => {
      const branchId=v.branch_id||ctx.defaultBranchId, divs=filterByBranch(ctx.divisions,branchId), courses=filterByBranch(ctx.courses,branchId);
      const optional=[
        ...(divs.length?[{name:'division_id',label:'Division',type:'select',options:[['','No division'],...divs.map(d=>[d.id,d.name])]}]:[]),
        ...(courses.length?[{name:'course_id',label:'Course',type:'select',options:[['','No course'],...courses.map(x=>[x.id,x.name])]}]:[])
      ];
      if(ctx.editingRecord)return [{name:'name',label:'Class name',required:true},...optional,{name:'academic_year',label:'Academic year',type:'number'},{name:'is_active',label:'Status',type:'select',options:[['true','Active'],['false','Inactive']]}];
      return [{name:'name',label:'Class name',placeholder:'e.g. Grade 8A / IELTS Batch A',required:true},{name:'branch_id',label:'Institution',type:'select',options:branchOpts(getManagedBranches(ctx)),required:true,resets:['division_id','course_id']},...optional,{name:'academic_year',label:'Academic year',type:'number',placeholder:'2026'}];
    },
    submitData:async(v,ctx)=>{await insertRecord('classes',{branch_id:v.branch_id,name:v.name.trim(),academic_year:v.academic_year?Number(v.academic_year):null,division_id:v.division_id||null,course_id:v.course_id||null},ctx.session);return 'Class created in Supabase.';},
    updateData:async(v,ctx,r)=>{await updateRecord('classes',{id:'eq.'+r.id},{name:v.name.trim(),academic_year:v.academic_year?Number(v.academic_year):null,division_id:v.division_id||null,course_id:v.course_id||null,is_active:v.is_active!=='false'},ctx.session);return 'Class updated.';}
  },
  'Timetable': {
    button:'Add schedule', title:'Add timetable entry', editTitle:'Edit timetable entry', editSubmit:'Save schedule changes',
    desc:'Assign a class, teacher and room. The system blocks overlapping teacher, class and classroom sessions.', submit:'Save schedule',
    canAccess:ctx=>ctx.canManageStudents,
    defaults:ctx=>({branch_id:ctx.defaultBranchId,class_id:'',teacher_id:'',subject:'',classroom:'',starts_at:'',ends_at:'',status:'published'}),
    fields:(v,ctx)=>{
      const branchId=v.branch_id||ctx.defaultBranchId, classes=filterByBranch(ctx.classes,branchId), teachers=filterByBranch(ctx.teachers,branchId);
      return [
        ...(!ctx.editingRecord?[{name:'branch_id',label:'Institution',type:'select',options:branchOpts(getManagedBranches(ctx)),required:true,resets:['class_id','teacher_id']}]:[]),
        {name:'class_id',label:'Class',type:'select',options:classes.map(x=>[x.id,x.name]),required:true},
        {name:'teacher_id',label:'Teacher',type:'select',options:teachers.map(x=>[x.id,ctx.teacherLabel(x)]),required:true},
        {name:'subject',label:'Subject',placeholder:'e.g. Mathematics',required:true},{name:'classroom',label:'Classroom',placeholder:'e.g. Room 204'},
        {name:'starts_at',label:'Starts at',type:'datetime-local',required:true},{name:'ends_at',label:'Ends at',type:'datetime-local',required:true},
        {name:'status',label:'Status',type:'select',options:[['draft','Draft'],['published','Published'],['cancelled','Cancelled']]}
      ];
    },
    submitData:async(v,ctx)=>{
      const start=new Date(v.starts_at),end=new Date(v.ends_at);
      if(Number.isNaN(start.getTime())||Number.isNaN(end.getTime())||end<=start)throw new Error('Choose a valid start and end time. The end must be after the start.');
      try{await insertRecord('timetable_entries',{branch_id:v.branch_id,class_id:v.class_id,teacher_id:v.teacher_id,subject:v.subject.trim(),classroom:v.classroom?.trim()||null,starts_at:start.toISOString(),ends_at:end.toISOString(),status:v.status||'published',created_by:ctx.userId},ctx.session);}
      catch(error){const msg=String(error?.message||'');if(msg.includes('timetable_teacher_no_overlap'))throw new Error('This teacher already has another class during the selected time.');if(msg.includes('timetable_class_no_overlap'))throw new Error('This class already has another timetable entry during the selected time.');if(msg.includes('timetable_classroom_no_overlap'))throw new Error('This classroom is already booked during the selected time.');throw error;}
      return 'Timetable entry saved. Teacher, class and classroom availability were checked.';
    },
    updateData:async(v,ctx,r)=>{
      const start=new Date(v.starts_at),end=new Date(v.ends_at);
      if(Number.isNaN(start.getTime())||Number.isNaN(end.getTime())||end<=start)throw new Error('Choose a valid start and end time. The end must be after the start.');
      try{await updateRecord('timetable_entries',{id:'eq.'+r.id},{class_id:v.class_id,teacher_id:v.teacher_id,subject:v.subject.trim(),classroom:v.classroom?.trim()||null,starts_at:start.toISOString(),ends_at:end.toISOString(),status:v.status||'published'},ctx.session);}
      catch(error){const msg=String(error?.message||'');if(msg.includes('timetable_teacher_no_overlap'))throw new Error('This teacher already has another class during the selected time.');if(msg.includes('timetable_class_no_overlap'))throw new Error('This class already has another timetable entry during the selected time.');if(msg.includes('timetable_classroom_no_overlap'))throw new Error('This classroom is already booked during the selected time.');throw error;}
      return 'Timetable entry updated and availability rechecked.';
    }
  },
  'Attendance': {
    button: 'Mark attendance',
    title: 'Submit attendance record',
    desc: 'Submitted attendance rows are immutable; corrections require a manager-approved request.',
    submit: 'Submit attendance',
    canAccess: ctx => ctx.canSubmitAttendance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, class_id: '', student_id: '', subject: '', attendance_date: todayISO(), status: 'present' }),
    fields: (values, ctx) => {
      const branchPool = ctx.isDirector ? ctx.branches : getAllUserBranches(ctx);
      const classes = filterByBranch(ctx.classes, values.branch_id);
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(branchPool), required: true, resets: ['class_id', 'student_id'] },
        { name: 'class_id', label: 'Class', type: 'select', options: classes.map(c => [c.id, c.name]), required: true },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true },
        { name: 'subject', label: 'Subject (optional)', placeholder: 'e.g. Mathematics' },
        { name: 'attendance_date', label: 'Date', type: 'date', required: true },
        { name: 'status', label: 'Status', type: 'select', options: [['present', 'Present'], ['absent', 'Absent'], ['late', 'Late'], ['excused', 'Excused']], required: true }
      ];
    },
    submitData: async (values, ctx) => {
      await insertRecord('attendance_records', {
        branch_id: values.branch_id,
        class_id: values.class_id,
        student_id: values.student_id,
        subject: values.subject?.trim() || null,
        attendance_date: values.attendance_date,
        status: values.status || 'present',
        marked_by: ctx.userId
      }, ctx.session);
      return 'Attendance submitted.';
    }
  },
  'Attendance Correction': {
    button: 'Request correction',
    secondary: true,
    title: 'Request attendance correction',
    desc: 'Teachers cannot overwrite submitted attendance directly; submit a correction for manager review.',
    submit: 'Submit correction',
    canAccess: ctx => ctx.isTeacher && (ctx.pageRecords?.length || 0) > 0,
    defaults: ctx => ({ attendance_record_id: '', requested_status: 'present', reason: '' }),
    fields: (_values, ctx) => {
      const studentMap = Object.fromEntries(ctx.students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]));
      return [
        {
          name: 'attendance_record_id',
          label: 'Attendance record',
          type: 'select',
          options: (ctx.pageRecords || []).map(r => [r.id, `${studentMap[r.student_id] || r.student_id} (${formatDate(r.attendance_date)} · ${formatRole(r.status)})`]),
          required: true
        },
        {
          name: 'requested_status',
          label: 'Corrected status',
          type: 'select',
          options: [['present', 'Present'], ['absent', 'Absent'], ['late', 'Late'], ['excused', 'Excused']],
          required: true
        },
        { name: 'reason', label: 'Reason', placeholder: 'Why is this correction needed?', required: true }
      ];
    },
    submitData: async (values, ctx) => {
      const target = (ctx.pageRecords || []).find(r => r.id === values.attendance_record_id);
      if (!target) throw new Error('Select a valid attendance record.');
      await insertRecord('attendance_correction_requests', {
        attendance_record_id: target.id,
        branch_id: target.branch_id,
        requested_by: ctx.userId,
        requested_status: values.requested_status,
        reason: values.reason.trim()
      }, ctx.session);
      return 'Attendance correction request submitted for manager review.';
    }
  },
  'Examinations': {
    button:'Add examination', title:'Create examination', editTitle:'Edit examination', editSubmit:'Save examination changes',
    desc:'Schedule an examination for an institution or division.', submit:'Save examination', canAccess:ctx=>ctx.canManageStudents,
    defaults:ctx=>({branch_id:ctx.defaultBranchId,division_id:'',name:'',exam_date:todayISO(),academic_year:String(new Date().getFullYear()),status:'draft'}),
    fields:(v,ctx)=>{
      const divs=filterByBranch(ctx.divisions,v.branch_id||ctx.defaultBranchId);
      return [
        ...(!ctx.editingRecord?[{name:'branch_id',label:'Institution',type:'select',options:branchOpts(getManagedBranches(ctx)),required:true,resets:['division_id']}]:[]),
        {name:'name',label:'Exam title',placeholder:'e.g. Term 1 Assessment',required:true},
        ...(divs.length?[{name:'division_id',label:'Division',type:'select',options:[['','All divisions'],...divs.map(d=>[d.id,d.name])]}]:[]),
        {name:'exam_date',label:'Exam date',type:'date'},{name:'academic_year',label:'Academic year',type:'number',placeholder:'2026'}
      ];
    },
    submitData:async(v,ctx)=>{await insertRecord('examinations',{branch_id:v.branch_id,name:v.name.trim(),exam_date:v.exam_date||null,academic_year:v.academic_year?Number(v.academic_year):null,status:v.status||'draft',division_id:v.division_id||null},ctx.session);return 'Examination created.';},
    updateData:async(v,ctx,r)=>{await updateRecord('examinations',{id:'eq.'+r.id},{name:v.name.trim(),exam_date:v.exam_date||null,academic_year:v.academic_year?Number(v.academic_year):null,division_id:v.division_id||null},ctx.session);return 'Examination details updated.';}
  },
  'Examination Marks': {
    button: 'Enter marks',
    secondary: true,
    title: 'Record examination marks',
    desc: 'Enter or publish subject marks for a student against an examination.',
    submit: 'Save marks',
    canAccess: ctx => ctx.canSubmitAttendance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, examination_id: '', student_id: '', subject: '', marks: '', maximum_marks: '100' }),
    fields: (values, ctx) => {
      const branchPool = ctx.isDirector ? ctx.branches : getAllUserBranches(ctx);
      const exams = filterByBranch(ctx.examinations || [], values.branch_id);
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(branchPool), required: true, resets: ['examination_id', 'student_id'] },
        { name: 'examination_id', label: 'Examination', type: 'select', options: exams.map(e => [e.id, `${e.name} (${formatRole(e.status)})`]), required: true },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true },
        { name: 'subject', label: 'Subject', placeholder: 'e.g. Mathematics', required: true },
        { name: 'marks', label: 'Marks scored', type: 'number', placeholder: 'e.g. 88', required: true },
        { name: 'maximum_marks', label: 'Maximum marks', type: 'number', placeholder: '100', required: true }
      ];
    },
    submitData: async (values, ctx) => {
      const score = Number(values.marks);
      const max = Number(values.maximum_marks);
      if (!(max > 0) || score < 0 || score > max) {
        throw new Error('Marks must be between 0 and maximum marks.');
      }
      const exam = (ctx.examinations || []).find(e => e.id === values.examination_id);
      await insertRecord('examination_marks', {
        examination_id: values.examination_id,
        student_id: values.student_id,
        subject: values.subject.trim(),
        marks: score,
        maximum_marks: max,
        entered_by: ctx.userId,
        ...(exam?.status === 'published' ? { published_at: new Date().toISOString() } : {})
      }, ctx.session);
      return 'Examination marks saved.';
    }
  },
  'Apply Fee Structure': {
    title: 'Apply fee structure to students',
    editTitle: 'Apply fee structure to students',
    editSubmit: 'Generate student fee accounts',
    desc: 'Create one fee account for every active student matching this fee structure. Existing student-period charges are skipped.',
    submit: 'Generate student fee accounts',
    canAccess: ctx => ctx.canManageFinance,
    defaults: () => ({ fee_structure_id: '', due_date: todayISO(), academic_period: 'Term 1 ' + new Date().getFullYear() }),
    fields: () => [
      { name: 'due_date', label: 'Payment due date', type: 'date', required: true },
      { name: 'academic_period', label: 'Academic period', placeholder: 'e.g. Term 1 2027', required: true }
    ],
    submitData: async (values, ctx) => {
      const inserted = await rpc('apply_fee_structure_to_students', { p_fee_structure_id: values.fee_structure_id, p_due_date: values.due_date, p_academic_period: values.academic_period.trim() }, ctx.session);
      const count = Number(inserted) || 0;
      return `Fee accounts generated for ${count} student ${count === 1 ? 'record' : 'records'}. Existing matching charges were skipped.`;
    }
  },
  'Reverse Payment': {
    title: 'Reverse payment',
    editTitle: 'Reverse payment',
    editSubmit: 'Confirm payment reversal',
    desc: 'Create an audited reversal receipt. The original payment remains unchanged and cannot be reversed twice.',
    submit: 'Confirm payment reversal',
    canAccess: ctx => ctx.canManageFinance,
    defaults: () => ({ payment_id: '', notes: '' }),
    fields: () => [
      { name: 'notes', label: 'Reason for reversal', placeholder: 'Explain why this payment is being reversed', required: true }
    ],
    submitData: async (values, ctx) => {
      const reversal = await rpc('reverse_payment', { p_payment_id: values.payment_id, p_notes: values.notes.trim() }, ctx.session);
      return `Payment reversed. New reversal receipt: ${reversal?.receipt_number || 'created'}.`;
    }
  },
  'Fee Structures': {
    button:'Add fee structure', title:'Create fee structure', editTitle:'Edit fee structure', editSubmit:'Save fee structure',
    desc:'Configure institutional fee tariffs by division or course and effective dates.', submit:'Save fee structure', canAccess:ctx=>ctx.canManageFinance,
    defaults:ctx=>({branch_id:ctx.defaultBranchId,division_id:'',course_id:'',fee_name:'',amount:'',effective_from:todayISO(),effective_to:'',is_active:'true'}),
    fields:(v,ctx)=>{
      const branchId=v.branch_id||ctx.defaultBranchId,divisions=filterByBranch(ctx.divisions,branchId),courses=filterByBranch(ctx.courses,branchId);
      return [
        ...(!ctx.editingRecord?[{name:'branch_id',label:'Institution',type:'select',options:branchOpts(getFinanceBranches(ctx)),required:true,resets:['division_id','course_id']}]:[]),
        {name:'fee_name',label:'Fee name',placeholder:'e.g. Term tuition fee',required:true},
        {name:'division_id',label:'Division',type:'select',options:[['','All divisions'],...divisions.map(d=>[d.id,d.name])]},
        {name:'course_id',label:'Course',type:'select',options:[['','All courses'],...courses.map(x=>[x.id,x.name])]},
        {name:'amount',label:'Amount (LKR)',type:'number',required:true},
        {name:'effective_from',label:'Effective from',type:'date',required:true},{name:'effective_to',label:'Effective to (optional)',type:'date'},
        {name:'is_active',label:'Status',type:'select',options:[['true','Active'],['false','Inactive']]}
      ];
    },
    submitData:async(v,ctx)=>{
      if(Number(v.amount)<0)throw new Error('Fee amount cannot be negative.');
      if(v.effective_to&&v.effective_to<v.effective_from)throw new Error('Effective-to date must be on or after effective-from date.');
      await insertRecord('fee_structures',{branch_id:v.branch_id,fee_name:v.fee_name.trim(),division_id:v.division_id||null,course_id:v.course_id||null,amount:Number(v.amount),currency:'LKR',effective_from:v.effective_from,effective_to:v.effective_to||null,is_active:v.is_active!=='false',created_by:ctx.userId},ctx.session);
      return 'Fee structure saved.';
    },
    updateData:async(v,ctx,r)=>{
      if(Number(v.amount)<0)throw new Error('Fee amount cannot be negative.');
      if(v.effective_to&&v.effective_to<v.effective_from)throw new Error('Effective-to date must be on or after effective-from date.');
      await updateRecord('fee_structures',{id:'eq.'+r.id},{fee_name:v.fee_name.trim(),division_id:v.division_id||null,course_id:v.course_id||null,amount:Number(v.amount),effective_from:v.effective_from,effective_to:v.effective_to||null,is_active:v.is_active!=='false'},ctx.session);
      return 'Fee structure updated.';
    }
  },
  'Fees & Payments': {
    button: 'Record payment',
    title: 'Record fee payment',
    desc: 'Payments are append-only. A unique institution/year receipt number is generated automatically when you save.',
    submit: 'Save payment',
    canAccess: ctx => ctx.canManageFinance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, student_id: '', fee_account_id: '', amount: '', payment_method: 'cash', notes: '' }),
    fields: (values, ctx) => {
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getFinanceBranches(ctx)), required: true, resets: ['student_id'] },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true, resets: ['fee_account_id'] },
        { name: 'fee_account_id', label: 'Fee item (optional)', type: 'select', options: [['','Unallocated payment'],...ctx.feeAccounts.filter(a=>a.branch_id===values.branch_id&&a.student_id===values.student_id).map(a=>[a.id,`${a.description} · Rs. ${a.amount_due}`])] },
        { name: 'amount', label: 'Amount (LKR)', type: 'number', placeholder: 'e.g. 15000', required: true },
        { name: 'payment_method', label: 'Method', type: 'select', options: [['cash', 'Cash'], ['bank_transfer', 'Bank Transfer'], ['card', 'Card'], ['online', 'Online'], ['other', 'Other']] },
        { name: 'notes', label: 'Notes', placeholder: 'Optional reference' }
      ];
    },
    submitData: async (values, ctx) => {
      if (!(Number(values.amount) > 0)) throw new Error('Amount must be greater than 0.');
      const payment = await insertRecord('payments', {
        branch_id: values.branch_id,
        student_id: values.student_id,
        ...(values.fee_account_id ? { fee_account_id: values.fee_account_id } : {}),
        amount: Number(values.amount),
        payment_method: values.payment_method || 'cash',
        notes: values.notes?.trim() || null,
        recorded_by: ctx.userId
      }, ctx.session);
      if (!payment?.receipt_number) throw new Error('Payment was saved but the server did not return its receipt number. Refresh the payment register before retrying.');
      return `Payment saved. Receipt number: ${payment.receipt_number}`;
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
  'Create Manager': {
    button: 'Create manager',
    icon: UserPlus,
    title: 'Create institution manager',
    desc: 'Set an initial password for immediate sign-in, or leave password blank to send an email invitation.',
    submit: v => (v?.password?.trim() ? 'Create manager account' : 'Create manager & send invitation'),
    canAccess: ctx => ctx.isDirector,
    defaults: ctx => ({ full_name: '', email: '', branch_id: ctx.defaultBranchId, password: '' }),
    fields: (_values, ctx) => [
      { name: 'full_name', label: 'Manager full name', placeholder: 'Enter manager name', required: true },
      { name: 'email', label: 'Email address', type: 'email', placeholder: 'manager@example.com', required: true },
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(ctx.branches), required: true },
      { name: 'password', label: 'Initial password (optional)', type: 'password', autoComplete: 'new-password', placeholder: '10+ chars (or leave blank to email invite)' }
    ],
    submitData: async (values, ctx) => {
      const branchExists = ctx.branches.some(b => b.id === values.branch_id);
      if (!branchExists) throw new Error('Choose a valid institution.');
      const password = String(values.password || '').trim();
      if (password && password.length < 10) throw new Error('Initial password must be at least 10 characters, or leave blank to send an email invite.');
      const res = await inviteUser({
        full_name: values.full_name.trim(),
        email: values.email.trim(),
        branch_id: values.branch_id,
        role: 'branch_manager',
        ...(password ? { password } : {})
      }, ctx.session);
      return res?.created
        ? `Manager account created for ${res?.email || values.email}. They will be asked to choose their own password on first sign-in.`
        : `Manager invitation sent to ${res?.email || values.email}. The manager will receive access to the selected institution after accepting the invitation and setting a password.`;
    }
  },
  'Users & Roles': {
    button: 'Invite user',
    icon: UserPlus,
    title: 'Create an individual account',
    desc: 'Set an initial password for immediate sign-in, or leave password blank to send an email invitation.',
    submit: v => (v?.password?.trim() ? 'Create account' : 'Create account & send invitation'),
    canAccess: ctx => ctx.isDirector || ctx.canManageStudents,
    defaults: ctx => ({ full_name: '', email: '', branch_id: ctx.defaultBranchId, role: ctx.isDirector ? 'branch_manager' : 'teacher', password: '' }),
    fields: (_values, ctx) => [
      { name: 'full_name', label: 'Full name', placeholder: 'Staff or user full name', required: true },
      { name: 'email', label: 'Email address', type: 'email', placeholder: 'name@example.com', required: true },
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(ctx.isDirector ? ctx.branches : getManagedBranches(ctx)), required: true },
      {
        name: 'role',
        label: 'Account role',
        type: 'select',
        options: ctx.isDirector ? [
          ['branch_manager', 'Manager'], ['accountant', 'Accountant (Good Shepherd)'], ['teacher', 'Teacher'], ['student', 'Student'], ['parent', 'Parent']
        ] : [['teacher','Teacher'],['student','Student'],['parent','Parent']],
        required: true
      },
      { name: 'password', label: 'Initial password (optional)', type: 'password', autoComplete: 'new-password', placeholder: '10+ chars (or leave blank to email invite)' }
    ],
    submitData: async (values, ctx) => {
      const password = String(values.password || '').trim();
      if (password && password.length < 10) throw new Error('Initial password must be at least 10 characters, or leave blank to send an email invite.');
      const res = await inviteUser({
        full_name: values.full_name.trim(),
        email: values.email.trim(),
        branch_id: values.branch_id,
        role: values.role,
        ...(password ? { password } : {})
      }, ctx.session);
      return res?.created
        ? `Account created for ${res?.email || values.email}. They will be asked to choose their own password on first sign-in.`
        : `Invitation sent to ${res?.email || values.email}. The user must accept the email invitation and set a password before signing in.`;
    }
  },
  'Edit Account': {
    title: 'Edit account details',
    desc: 'Update the account holder name and sign-in email address.',
    submit: 'Save account details',
    defaults: () => ({ full_name: '', email: '' }),
    fields: (values, ctx) => [
      { name: 'full_name', label: 'Full name', required: true },
      { name: 'email', label: 'Email address', type: 'email', required: true },
      ...(ctx.isDirector ? [{
        name: 'branch_id',
        label: 'Institution',
        type: 'select',
        options: ctx.branches.map(b => [b.id, b.name]),
        required: true
      }] : [])
    ],
    updateData: async (values, ctx, record) => {
      await manageUser({ action: 'update', user_id: record.user_id, branch_id: values.branch_id || record.branch_id, current_branch_id: record.branch_id, full_name: values.full_name.trim(), email: values.email.trim() }, ctx.session);
      return 'Account details updated successfully.';
    }
  },
  'Reset Password': {
    title: 'Reset account password',
    editTitle: 'Reset account password',
    editSubmit: v => (v?.password?.trim() ? 'Set new password' : 'Send reset email'),
    desc: 'Set a temporary password (10+ characters) for immediate sign-in (user must change it on first login), or leave blank to send a reset email.',
    submit: v => (v?.password?.trim() ? 'Set new password' : 'Send reset email'),
    defaults: () => ({ account_label: '', password: '', confirm_password: '' }),
    fields: () => [
      { name: 'account_label', label: 'Account', readOnly: true },
      { name: 'password', label: 'New password', type: 'password', autoComplete: 'new-password', placeholder: '10+ chars (or leave blank to email reset link)' },
      { name: 'confirm_password', label: 'Confirm new password', type: 'password', autoComplete: 'new-password', placeholder: 'Re-enter new password' }
    ],
    updateData: async (values, ctx, record) => {
      const password = String(values.password || '').trim();
      const confirm = String(values.confirm_password || '').trim();
      if (password && password.length < 10) {
        throw new Error('New password must be at least 10 characters.');
      }
      if (password !== confirm) {
        throw new Error('New password and confirmation do not match.');
      }
      const res = await manageUser({
        action: 'reset_password',
        user_id: record.user_id,
        branch_id: record.branch_id,
        ...(password ? { password } : {})
      }, ctx.session);
      return res?.updated
        ? `Temporary password saved for ${res?.email || record.profiles?.email || 'this account'}. They must set a personal password on next sign-in.`
        : `Password reset email sent to ${res?.email || record.profiles?.email || 'the user'}.`;
    }
  }
};

function recordKey(record) { return record?.id || [record?.class_id, record?.student_id].filter(Boolean).join(':'); }

function mapRows(page, records, lookups) {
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

function parseCsvText(rawText) {
  const clean = String(rawText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function DocumentsWorkspace({ branch, session, profile, go, onDataChange }) {
  const [branches, setBranches] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [targetBranchId, setTargetBranchId] = useState('');
  const [parsedRows, setParsedRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [storedDocuments, setStoredDocuments] = useState([]);
  const [documentBusy, setDocumentBusy] = useState(false);

  useEffect(() => {
    if (!session) return;
    Promise.all([
      getBranches(session).catch(() => []),
      listRecords('divisions', session, { select: 'id,branch_id,code,name', order: 'name.asc', limit: 50 }).catch(() => [])
    ]).then(([bList, dList]) => {
      setBranches(bList);
      setDivisions(dList);
      const isDir = profile?.system_role === 'director';
      const managed = isDir
        ? bList
        : bList.filter(b => (profile?.memberships || []).some(m => m.branch_id === b.id && m.role === 'branch_manager'));
      const matched = managed.find(b => b.name === branch) || managed[0];
      if (matched) setTargetBranchId(matched.id);
    });
  }, [session, branch, profile]);

  const allowedBranches = useMemo(() => {
    if (profile?.system_role === 'director') return branches;
    return branches.filter(b => (profile?.memberships || []).some(m => m.branch_id === b.id && m.role === 'branch_manager'));
  }, [branches, profile]);

  useEffect(() => {
    if (!session || !targetBranchId) { setStoredDocuments([]); return; }
    listInstitutionDocuments(targetBranchId,session).then(setStoredDocuments).catch(e=>setNotice({tone:'warn',text:e.message||'Unable to load documents.'}));
  },[session,targetBranchId]);
  const handleDocumentUpload = async e => {
    const file=e.target.files?.[0]; if(!file||!targetBranchId)return;
    setDocumentBusy(true);setNotice(null);
    try { await uploadInstitutionDocument(targetBranchId,file,session); setStoredDocuments(await listInstitutionDocuments(targetBranchId,session)); setNotice({tone:'success',text:'Document uploaded securely to the selected institution.'}); }
    catch(err) { setNotice({tone:'warn',text:err.message||'Document upload failed.'}); }
    finally { setDocumentBusy(false);e.target.value=''; }
  };
  const handleDocumentDownload = async doc => {
    try { const blob=await downloadInstitutionDocument(targetBranchId+'/'+doc.name,session); const url=window.URL.createObjectURL(blob); const a=document.createElement('a');a.href=url;a.download=doc.name;a.click();window.URL.revokeObjectURL(url); }
    catch(err) { setNotice({tone:'warn',text:err.message||'Document download failed.'}); }
  };

  const branchDivisions = useMemo(
    () => divisions.filter(d => d.branch_id === targetBranchId),
    [divisions, targetBranchId]
  );

  const handleFileChange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    setFileName(file.name);
    const text = await file.text();
    e.target.value = '';
    const matrix = parseCsvText(text);
    if (matrix.length < 2) {
      setParsedRows([]);
      setNotice({ tone: 'warn', text: 'CSV must contain a header row and at least one student row.' });
      return;
    }
    const headers = matrix[0].map(h => h.toLowerCase().replace(/[^a-z0-9_]+/g, '_'));
    const idxNum = headers.findIndex(h => ['student_number', 'student_id', 'id', 'admission_no'].includes(h));
    const idxName = headers.findIndex(h => ['full_name', 'student_name', 'name'].includes(h));
    const idxDiv = headers.findIndex(h => ['division_code', 'division', 'grade'].includes(h));
    const idxStatus = headers.findIndex(h => h === 'status');

    if (idxNum === -1 || idxName === -1) {
      setParsedRows([]);
      setNotice({ tone: 'warn', text: 'CSV headers must include "student_number" and "full_name". Download the sample template to check format.' });
      return;
    }

    const validStatuses = new Set(['active', 'inactive', 'transferred', 'graduated']);
    const preview = matrix.slice(1).map((cols, i) => {
      const studentNumber = (cols[idxNum] || '').trim();
      const fullName = (cols[idxName] || '').trim();
      const divRaw = idxDiv >= 0 ? (cols[idxDiv] || '').trim() : '';
      const rawStatus = (idxStatus >= 0 ? (cols[idxStatus] || '').trim().toLowerCase() : 'active') || 'active';
      const divObj = branchDivisions.find(
        d => d.code?.toLowerCase() === divRaw.toLowerCase() || d.name?.toLowerCase() === divRaw.toLowerCase()
      );
      let issue = '';
      if (!studentNumber || !fullName) issue = 'Missing student_number or full_name';
      else if (divRaw && !divObj && branchDivisions.length > 0) issue = `Unknown division "${divRaw}"`;
      else if (!validStatuses.has(rawStatus)) issue = `Invalid status "${rawStatus}"`;
      return {
        rowNo: i + 1,
        studentNumber,
        fullName,
        divisionLabel: divObj ? divObj.name : (divRaw || '—'),
        divisionId: divObj?.id || null,
        status: validStatuses.has(rawStatus) ? rawStatus : 'active',
        issue
      };
    });
    setParsedRows(preview);
  };

  const readyRows = parsedRows.filter(r => !r.issue);

  const handleImport = async () => {
    if (!targetBranchId || !readyRows.length) return;
    setBusy(true);
    setNotice(null);
    let inserted = 0;
    const failures = [];
    for (const r of readyRows) {
      try {
        await insertRecord('students', {
          student_number: r.studentNumber,
          full_name: r.fullName,
          branch_id: targetBranchId,
          status: r.status,
          imported_source: fileName || 'csv_import',
          created_by: session?.user?.id,
          ...(r.divisionId ? { division_id: r.divisionId } : {})
        }, session);
        inserted++;
      } catch (err) {
        failures.push(`${r.studentNumber}: ${err.message}`);
      }
    }
    setBusy(false);
    if (inserted > 0) {
      onDataChange?.();
    }
    if (failures.length) {
      setNotice({
        tone: inserted > 0 ? 'success' : 'warn',
        text: `Imported ${inserted} students; ${failures.length} skipped (${failures.slice(0, 2).join('; ')}).`
      });
    } else {
      setNotice({ tone: 'success', text: `Successfully imported ${inserted} student ${inserted === 1 ? 'record' : 'records'} from ${fileName}.` });
      setParsedRows([]);
      setFileName('');
    }
  };

  const downloadTemplate = () => {
    const isVA = branches.find(b => b.id === targetBranchId)?.code === 'VA';
    exportRowsCsv(
      'student-import-template.csv',
      ['student_number', 'full_name', 'division_code', 'status'],
      isVA
        ? [['VA-2026-101', 'Sample Learner', 'IELTS', 'active']]
        : [['GS-2026-101', 'Sample Student', '', 'active']]
    );
    setNotice({ tone: 'success', text: 'Downloaded student-import-template.csv.' });
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">SYSTEM WORKSPACE</div>
          <h1>Document library &amp; CSV imports</h1>
          <p>Validate and batch-import student records via CSV, download templates, or launch official report exports.</p>
        </div>
        <div className="heading-actions">
          <button className="secondary" onClick={downloadTemplate}>
            <Download size={16} /> Sample CSV Template
          </button>
          <button className="primary" onClick={() => go('Reports Center')}>
            <FileText size={16} /> Open Reports Center
          </button>
        </div>
      </div>

      <div className="welcome-strip compact">
        <div className="welcome-icon"><FileSpreadsheet size={20} /></div>
        <div>
          <b>{branch}</b>
          <p>CSV student batch import validates branch divisions before saving directly to Supabase.</p>
        </div>
        <span className="live-status"><i /> IMPORT READY</span>
      </div>

      {notice && (
        <div className={`notice ${notice.tone === 'success' ? 'success' : ''}`}>
          {notice.tone === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {notice.text}
          <button onClick={() => setNotice(null)}><X size={15} /></button>
        </div>
      )}

      {allowedBranches.length > 0 && (
        <section className="panel compact">
          <div className="panel-head">
            <div>
              <h3>Bulk Student CSV Import</h3>
              <p>Select target institution, upload a UTF-8 CSV file (`student_number, full_name, division_code, status`), review validation, and import.</p>
            </div>
          </div>
          <div className="management-form">
            <label>
              Target institution
              <select value={targetBranchId} onChange={e => { setTargetBranchId(e.target.value); setParsedRows([]); }}>
                {allowedBranches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label>
              Select CSV file
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} />
            </label>
            <button
              type="button"
              className="primary"
              disabled={busy || !readyRows.length || !targetBranchId}
              onClick={handleImport}
            >
              <Upload size={15} /> {busy ? 'Importing…' : `Import ${readyRows.length} Ready`}
            </button>
          </div>
        </section>
      )}

      {allowedBranches.length > 0 && (
        <section className="panel compact">
          <div className="panel-head"><div><h3>Secure institution document library</h3><p>Private institution files: PDF, images, CSV and Office documents up to 20 MB.</p></div></div>
          <div className="management-form">
            <label>Upload document<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.docx,.xlsx" onChange={handleDocumentUpload} disabled={documentBusy}/></label>
            <span>{documentBusy ? 'Uploading securely…' : 'Only authorized branch managers can upload or view files.'}</span>
          </div>
          <div className="info-list">
            {storedDocuments.length ? storedDocuments.map(doc => <div key={doc.name}><span>{doc.name}</span><button className="secondary small" onClick={() => handleDocumentDownload(doc)}>Download</button></div>) : <div><span>No documents uploaded for this institution yet.</span></div>}
          </div>
        </section>
      )}

      {parsedRows.length > 0 && (
        <section className="panel table-panel compact">
          <div className="table-toolbar">
            <div>
              <h3>Import preview · {fileName}</h3>
              <p>{readyRows.length} valid of {parsedRows.length} rows parsed</p>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ROW</th>
                  <th>STUDENT ID</th>
                  <th>FULL NAME</th>
                  <th>DIVISION</th>
                  <th>STATUS</th>
                  <th>VALIDATION</th>
                </tr>
              </thead>
              <tbody>
                {parsedRows.map(r => (
                  <tr key={r.rowNo}>
                    <td><span className="id-cell">#{r.rowNo}</span></td>
                    <td><b>{r.studentNumber || '—'}</b></td>
                    <td>{r.fullName || '—'}</td>
                    <td>{r.divisionLabel}</td>
                    <td>{formatRole(r.status)}</td>
                    <td>
                      <span className={`status ${r.issue ? 'pending' : 'active'}`}>
                        {r.issue || 'Ready'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-bottom">
            Showing {parsedRows.length} parsed rows
            <span>Duplicates or RLS failures are safely skipped and reported.</span>
          </div>
        </section>
      )}

      <div className="info-grid">
        <section className="panel info-card">
          <h3>Supported CSV Import Format</h3>
          <p>Download the sample CSV template above to prepare batch admissions cleanly.</p>
          <div className="info-list">
            <div><span>Required columns</span><b>student_number, full_name</b></div>
            <div><span>Optional columns</span><b>division_code, status</b></div>
            <div><span>VA division codes</span><b>IELTS, DIPLOMA, EVENING, ABACUS</b></div>
          </div>
        </section>
        <section className="panel info-card">
          <h3>Financial &amp; Academic Exports</h3>
          <p>Official receipts, salary statements and report cards follow institution isolation policies.</p>
          <div className="info-list">
            <div><span>Audit trail</span><b>Enabled on student inserts</b></div>
            <div><span>PDF &amp; CSV reports</span><b>Available in Reports Center</b></div>
            <div><span>Role enforcement</span><b>PostgreSQL RLS active</b></div>
          </div>
        </section>
      </div>
    </>
  );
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

function DynamicCreateForm({ def, values, setValues, ctx, saving, onSubmit, onClose, editingRecord }) {
  const fields = def.fields(values, ctx);
  const handleSubmit = e => {
    e.preventDefault();
    onSubmit(fields);
  };
  return (
    <section className="panel" style={{ marginBottom: 15 }}>
      <div className="panel-head">
        <div>
          <h3>{editingRecord ? (def.editTitle || `Edit ${def.title.toLowerCase()}`) : def.title}</h3>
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
                autoComplete={f.autoComplete}
                readOnly={Boolean(f.readOnly)}
                disabled={Boolean(f.readOnly)}
                value={values[f.name] ?? ''}
                onChange={e => setValues(prev => ({ ...prev, [f.name]: e.target.value }))}
                placeholder={f.placeholder || ''}
              />
            )}
          </label>
        ))}
        <button className="primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : (editingRecord ? (typeof def.editSubmit === 'function' ? def.editSubmit(values) : (def.editSubmit || 'Save changes')) : (typeof def.submit === 'function' ? def.submit(values) : def.submit))} <CheckCircle2 size={15} />
        </button>
      </form>
    </section>
  );
}

export function ManagementWorkspace(props) {
  const { page, branch, session, profile, go, onDataChange } = props;
  const activeRole = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');
  if (page === 'Timetable') {
    return <TimetableWorkspace branch={branch} session={session} profile={profile} />;
  }
  if (page === 'Attendance' && activeRole === 'teacher') {
    return <AttendanceWorkspace branch={branch} session={session} profile={profile} />;
  }
  if (page === 'Course Modules') {
    return <CourseModulesWorkspace branch={branch} session={session} profile={profile} />;
  }
  if (page === 'Reports Center') {
    return <ReportsCenter branch={branch} session={session} profile={profile} />;
  }
  if (page === 'Documents') {
    return <DocumentsWorkspace branch={branch} session={session} profile={profile} go={go} onDataChange={onDataChange} />;
  }
  if (page === 'Settings' || page === 'Help & Support') {
    return <StaticSystemPage page={page} branch={branch} profile={profile} go={go} />;
  }
  return <ManagementTableWorkspace {...props} />;
}

function normalizeCsvRole(raw) {
  const key = String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (key === 'manager' || key === 'branch_manager') return 'branch_manager';
  if (key === 'accountant' || key === 'accountant_(good_shepherd)') return 'accountant';
  if (['teacher', 'student', 'parent'].includes(key)) return key;
  return '';
}

function matchBranchOption(raw, branches) {
  const val = String(raw || '').trim().toLowerCase();
  if (!val) return null;
  const exact = branches.find(b => b.code?.toLowerCase() === val || b.name?.toLowerCase() === val);
  if (exact) return exact;
  const matches = branches.filter(b => b.name?.toLowerCase().includes(val));
  return matches.length === 1 ? matches[0] : null;
}

function UserCsvImportPanel({ ctx, onClose, onComplete, setNotice }) {
  const allowedBranches = useMemo(
    () => (ctx.isDirector ? ctx.branches : getManagedBranches(ctx)),
    [ctx]
  );
  const allowedRoles = useMemo(
    () => (ctx.isDirector
      ? [['branch_manager', 'Manager'], ['accountant', 'Accountant'], ['teacher', 'Teacher'], ['student', 'Student'], ['parent', 'Parent']]
      : [['teacher', 'Teacher'], ['student', 'Student'], ['parent', 'Parent']]),
    [ctx.isDirector]
  );
  const allowedRoleSet = useMemo(() => new Set(allowedRoles.map(([value]) => value)), [allowedRoles]);

  const [defaultBranchId, setDefaultBranchId] = useState(() => ctx.defaultBranchId || allowedBranches[0]?.id || '');
  const [defaultRole, setDefaultRole] = useState('teacher');
  const [defaultPassword, setDefaultPassword] = useState('');
  const [parsedRows, setParsedRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!defaultBranchId && allowedBranches[0]?.id) {
      setDefaultBranchId(ctx.defaultBranchId || allowedBranches[0].id);
    }
  }, [allowedBranches, ctx.defaultBranchId, defaultBranchId]);

  const parseCsvRows = useCallback((matrix, fallbackBranchId, fallbackRole, fallbackPassword) => {
    const headers = matrix[0].map(h => h.toLowerCase().replace(/[^a-z0-9_]+/g, '_'));
    const idxName = headers.findIndex(h => ['full_name', 'name', 'user_name', 'staff_name', 'user'].includes(h));
    const idxEmail = headers.findIndex(h => ['email', 'email_address', 'mail'].includes(h));
    const idxRole = headers.findIndex(h => ['role', 'account_role', 'user_role'].includes(h));
    const idxBranch = headers.findIndex(h => ['institution', 'branch', 'branch_code', 'branch_name', 'school'].includes(h));
    const idxPassword = headers.findIndex(h => ['password', 'initial_password', 'temp_password'].includes(h));
    if (idxName === -1 || idxEmail === -1) {
      setNotice({ tone: 'warn', text: 'CSV headers must include "full_name" and "email". Download the sample template to check format.' });
      return [];
    }

    const seenEmails = new Set();
    const defaultBranchObj = allowedBranches.find(b => b.id === fallbackBranchId) || null;
    const trimmedFallbackPass = String(fallbackPassword || '').trim();
    return matrix.slice(1).map((cols, i) => {
      const fullName = (cols[idxName] || '').trim();
      const email = (cols[idxEmail] || '').trim().toLowerCase();
      const rawRole = idxRole >= 0 ? (cols[idxRole] || '').trim() : '';
      const rawBranch = idxBranch >= 0 ? (cols[idxBranch] || '').trim() : '';
      const rawPassword = idxPassword >= 0 ? (cols[idxPassword] || '').trim() : '';
      const rowPassword = rawPassword || trimmedFallbackPass;
      const role = rawRole ? normalizeCsvRole(rawRole) : fallbackRole;
      const branchObj = rawBranch ? matchBranchOption(rawBranch, allowedBranches) : defaultBranchObj;

      let issue = '';
      if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issue = 'Missing full_name or valid email';
      else if (seenEmails.has(email)) issue = 'Duplicate email in CSV';
      else if (!role || !allowedRoleSet.has(role)) issue = rawRole ? `Role "${rawRole}" is not permitted` : 'Select a role';
      else if (!branchObj) issue = rawBranch ? `Unknown institution "${rawBranch}"` : 'Select an institution';
      else if (role === 'accountant' && branchObj.code !== 'GSIS') issue = 'Accountant is restricted to Good Shepherd';
      else if (rowPassword && rowPassword.length < 10) issue = 'Password must be at least 10 characters';
      if (email) seenEmails.add(email);

      return {
        rowNo: i + 1,
        fullName,
        email,
        role,
        roleLabel: formatRole(role || rawRole || '—'),
        branchId: branchObj?.id || '',
        branchLabel: branchObj?.name || rawBranch || '—',
        password: rowPassword,
        issue
      };
    });
  }, [allowedBranches, allowedRoleSet, setNotice]);

  const [rawMatrix, setRawMatrix] = useState([]);

  const handleFileChange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    setFileName(file.name);
    const text = await file.text();
    e.target.value = '';
    const matrix = parseCsvText(text);
    if (matrix.length < 2) {
      setRawMatrix([]);
      setParsedRows([]);
      setNotice({ tone: 'warn', text: 'CSV must contain a header row and at least one user row.' });
      return;
    }
    setRawMatrix(matrix);
    setParsedRows(parseCsvRows(matrix, defaultBranchId, defaultRole, defaultPassword));
  };

  useEffect(() => {
    if (rawMatrix.length >= 2) {
      setParsedRows(parseCsvRows(rawMatrix, defaultBranchId, defaultRole, defaultPassword));
    }
  }, [rawMatrix, defaultBranchId, defaultRole, defaultPassword, parseCsvRows]);

  const readyRows = parsedRows.filter(r => !r.issue);

  const downloadTemplate = () => {
    const branchCode = allowedBranches[0]?.code || 'GSIS';
    exportRowsCsv(
      'users-import-template.csv',
      ['full_name', 'email', 'role', 'institution', 'password'],
      [
        ['Amara Silva', 'amara.silva@example.com', 'teacher', branchCode, 'TempPass@2026'],
        ['Nisal Perera', 'nisal.perera@example.com', 'student', branchCode, 'TempPass@2026']
      ]
    );
    setNotice({ tone: 'success', text: 'Downloaded users-import-template.csv.' });
  };

  const handleImport = async () => {
    if (!readyRows.length) return;
    setBusy(true);
    setNotice(null);
    let created = 0;
    let invited = 0;
    const failures = [];
    for (const r of readyRows) {
      try {
        const res = await inviteUser({
          full_name: r.fullName,
          email: r.email,
          branch_id: r.branchId,
          role: r.role,
          ...(r.password ? { password: r.password } : {})
        }, ctx.session);
        if (res?.created) created++;
        else invited++;
      } catch (err) {
        failures.push(`${r.email}: ${err.message}`);
      }
    }
    const succeeded = created + invited;
    setBusy(false);
    if (succeeded > 0) {
      await onComplete();
    }
    const summaryParts = [];
    if (created > 0) summaryParts.push(`created ${created} direct`);
    if (invited > 0) summaryParts.push(`invited ${invited} by email`);
    const summary = summaryParts.join(', ') || 'processed 0';
    if (failures.length) {
      setNotice({
        tone: succeeded > 0 ? 'success' : 'warn',
        text: `${summary}; ${failures.length} failed (${failures.slice(0, 2).join('; ')}).`
      });
    } else {
      setNotice({ tone: 'success', text: `Successfully ${summary} from ${fileName}.` });
      onClose();
    }
  };

  return (
    <section className="panel compact">
      <div className="panel-head">
        <div>
          <h3>Import users via CSV</h3>
          <p>Upload a UTF-8 CSV (`full_name, email, role, institution, password`) to create accounts directly or send email invites.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="secondary small" onClick={downloadTemplate}>
            <Download size={14} /> Sample CSV
          </button>
          <button type="button" className="more-btn" onClick={onClose} aria-label="Close CSV import"><X size={17} /></button>
        </div>
      </div>

      <div className="management-form">
        <label>
          Default institution
          <select value={defaultBranchId} onChange={e => setDefaultBranchId(e.target.value)}>
            <option value="">Require in CSV</option>
            {allowedBranches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label>
          Default role
          <select value={defaultRole} onChange={e => setDefaultRole(e.target.value)}>
            <option value="">Require in CSV</option>
            {allowedRoles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          Default initial password (optional)
          <input
            type="password"
            autoComplete="new-password"
            value={defaultPassword}
            onChange={e => setDefaultPassword(e.target.value)}
            placeholder="10+ chars (skips email invite)"
            disabled={busy}
          />
        </label>
        <label>
          Select CSV file
          <input type="file" accept=".csv,text/csv" onChange={handleFileChange} disabled={busy} />
        </label>
      </div>

      {parsedRows.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div className="table-toolbar" style={{ padding: '0 0 12px' }}>
            <div>
              <h3>Preview · {fileName}</h3>
              <p>{readyRows.length} ready of {parsedRows.length} rows parsed</p>
            </div>
            <button type="button" className="primary" disabled={busy || !readyRows.length} onClick={handleImport}>
              <Upload size={15} /> {busy ? 'Processing…' : `Import ${readyRows.length} Ready`}
            </button>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ROW</th>
                  <th>FULL NAME</th>
                  <th>EMAIL</th>
                  <th>INSTITUTION</th>
                  <th>ROLE</th>
                  <th>ACCESS MODE</th>
                  <th>VALIDATION</th>
                </tr>
              </thead>
              <tbody>
                {parsedRows.map(r => (
                  <tr key={r.rowNo}>
                    <td><span className="id-cell">#{r.rowNo}</span></td>
                    <td><b>{r.fullName || '—'}</b></td>
                    <td>{r.email || '—'}</td>
                    <td>{r.branchLabel}</td>
                    <td>{r.roleLabel}</td>
                    <td>{r.password ? 'Direct password' : 'Email invite'}</td>
                    <td>
                      <span className={`status ${r.issue ? 'pending' : 'active'}`}>
                        {r.issue || 'Ready'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

const EMPTY_LOOKUPS = { branches: [], divisions: [], students: [], teachers: [], classes: [], courses: [], examinations: [], profiles: [], branchMemberships: [], feeAccounts: [] };

const LOOKUP_SPECS = {
  divisions: ['divisions', { select: 'id,branch_id,code,name', order: 'name.asc', limit: 50 }],
  students: ['students', { select: 'id,branch_id,student_number,full_name', order: 'full_name.asc', limit: 500 }],
  teachers: ['teachers', { select: 'id,branch_id,user_id,employee_number', order: 'employee_number.asc', limit: 300 }],
  classes: ['classes', { select: 'id,branch_id,name', order: 'name.asc', limit: 300 }],
  courses: ['courses', { select: 'id,branch_id,name', order: 'name.asc', limit: 300 }],
  examinations: ['examinations', { select: 'id,branch_id,name,status', order: 'created_at.desc', limit: 200 }],
  profiles: ['profiles', { select: 'id,full_name,email', order: 'full_name.asc', limit: 500 }],
  branchMemberships: ['branch_memberships', { select: 'id,user_id,branch_id,role,is_active', filters: {}, limit: 1000 }],
  feeAccounts: ['student_fee_accounts', { select: 'id,branch_id,student_id,description,amount_due', limit: 1000 }]
};

const PAGE_LOOKUPS = {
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

const FORM_LOOKUPS = {
  'Enrolments': ['classes', 'students'],
  'Link Student Account': ['students', 'branchMemberships', 'profiles'],
  'Link Parent Account': ['students', 'branchMemberships', 'profiles'],
  'Assign Classes': ['teachers', 'classes', 'profiles'],
  'Examination Marks': ['students', 'examinations'],
  'Fee Account': ['students', 'feeAccounts']
};

const tableViewCache = new Map();

function buildRecordsFilter(branchId, recordsTable, page) {
  const filters = {};
  if (branchId && recordsTable === 'class_enrolments') {
    filters['classes.branch_id'] = 'eq.' + branchId;
  } else if (branchId && recordsTable !== 'branches' && recordsTable !== 'notifications') {
    filters.branch_id = 'eq.' + branchId;
  }
  if (page === 'Managers') filters.role = 'eq.branch_manager';
  return filters;
}

function resolveKnownBranchId(branchName, session, profile) {
  if (!branchName || branchName === 'All branches') return '';
  const cached = getCachedBranches(session)?.find(b => b.name === branchName);
  if (cached?.id) return cached.id;
  const fromMembership = (profile?.memberships || []).find(m => m.branches?.name === branchName)?.branch_id;
  return fromMembership || '';
}

async function fetchLookupKeys(keys, session, forceFresh = false) {
  const uniqueKeys = [...new Set(keys)].filter(k => LOOKUP_SPECS[k]);
  if (!uniqueKeys.length) return {};
  const entries = await Promise.all(
    uniqueKeys.map(async key => {
      const [table, opts] = LOOKUP_SPECS[key];
      const rows = await (forceFresh ? listRecords(table, session, opts) : listRecordsCached(table, session, opts)).catch(() => []);
      return [key, rows];
    })
  );
  return Object.fromEntries(entries);
}

function ManagementTableWorkspace({ page, branch, query, setQuery, session, profile, go, onDataChange }) {

  const meta = MODULES[page] || MODULES['Users & Roles'];
  const accountRole = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');
  const isFamilyFeeView = page === 'Fees & Payments' && (accountRole === 'student' || accountRole === 'parent');
  const recordsTable = isFamilyFeeView ? 'student_fee_balances' : meta.table;
  const recordsSelect = isFamilyFeeView ? '*' : (meta.select || '*');
  const recordsOrder = isFamilyFeeView ? 'due_date.asc,fee_account_id.desc' : (meta.order || 'created_at.desc');

  const accessToken = session?.access_token || '';
  const userId = session?.user?.id || '';
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const loadSeqRef = useRef(0);

  const [rows, setRows] = useState([]);
  const [rawRecords, setRawRecords] = useState([]);
  const [lookups, setLookups] = useState(EMPTY_LOOKUPS);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rowBusyKey, setRowBusyKey] = useState('');
  const [error, setError] = useState('');
  const [activeFormKey, setActiveFormKey] = useState('');
  const [showUserImport, setShowUserImport] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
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
    const isTeacher = memberships.some(
      m => m.role === 'teacher' && (!selectedBranchObj || m.branch_id === selectedBranchObj.id)
    );
    const canManageFinance = isDirector || memberships.some(m => {
      const b = lookups.branches.find(x => x.id === m.branch_id);
      const matchesBranch = !selectedBranchObj || m.branch_id === selectedBranchObj.id;
      return matchesBranch && ((b?.code === 'GSIS' && m.role === 'accountant') || (b?.code === 'VA' && m.role === 'branch_manager'));
    });
    return {
      ...lookups,
      pageRecords: rawRecords,
      teacherLabel,
      session,
      userId,
      isDirector,
      isTeacher,
      memberships,
      defaultBranchId: selectedBranchObj?.id || (lookups.branches.length === 1 ? lookups.branches[0].id : ''),
      canManageStudents: isDirector || isBranchManager,
      canManageFinance,
      canSubmitAttendance: isDirector || isBranchManager || memberships.some(m => m.role === 'teacher'),
      editingRecord
    };
  }, [lookups, rawRecords, session, userId, isDirector, memberships, selectedBranchObj, editingRecord]);

  const load = useCallback(async (forceFresh = false) => {
    const activeSession = sessionRef.current;
    if (!activeSession?.access_token || !isSupabaseConfigured) return;
    const seq = ++loadSeqRef.current;
    const viewKey = `${userId}:${branch}:${page}`;
    if (forceFresh) {
      invalidateWorkspaceCache();
      tableViewCache.delete(viewKey);
    }
    const cachedView = !forceFresh ? tableViewCache.get(viewKey) : null;
    if (cachedView) {
      setRawRecords(cachedView.rawRecords);
      setRows(cachedView.rows);
      setLookups(prev => ({ ...prev, ...cachedView.lookups }));
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const lookupKeys = PAGE_LOOKUPS[page] || [];
      const knownBranchId = resolveKnownBranchId(branch, activeSession, profile);
      const canFetchRecordsImmediately = Boolean(
        knownBranchId || !branch || branch === 'All branches' || recordsTable === 'branches' || recordsTable === 'notifications'
      );

      const branchesPromise = getBranches(activeSession);
      const lookupsPromise = fetchLookupKeys(lookupKeys, activeSession, forceFresh);
      const directRecordsPromise = canFetchRecordsImmediately
        ? listRecords(recordsTable, activeSession, {
            select: recordsSelect,
            filters: buildRecordsFilter(knownBranchId, recordsTable, page),
            order: recordsOrder,
            limit: 500
          })
        : null;

      const [branches, extraLookups, directData] = await Promise.all([
        branchesPromise,
        lookupsPromise,
        directRecordsPromise
      ]);

      if (seq !== loadSeqRef.current) return;

      const resolvedBranchId = branches.find(x => x.name === branch)?.id || '';
      const data = directRecordsPromise && resolvedBranchId === knownBranchId
        ? directData
        : await listRecords(recordsTable, activeSession, {
            select: recordsSelect,
            filters: buildRecordsFilter(resolvedBranchId, recordsTable, page),
            order: recordsOrder,
            limit: 500
          });

      if (seq !== loadSeqRef.current) return;

      const mergedLookups = { ...EMPTY_LOOKUPS, branches, ...extraLookups };
      const profileById = Object.fromEntries(mergedLookups.profiles.map(p => [p.id, p.full_name]));
      const nextLookups = {
        ...mergedLookups,
        teacherLabel: t => (profileById[t.user_id] ? `${t.employee_number} · ${profileById[t.user_id]}` : t.employee_number)
      };
      const mappedRows = mapRows(page, data, nextLookups);
      tableViewCache.set(viewKey, { rawRecords: data, rows: mappedRows, lookups: { branches, ...extraLookups } });
      setLookups(prev => ({ ...prev, branches, ...extraLookups }));
      setRawRecords(data);
      setRows(mappedRows);
    } catch (e) {
      if (seq !== loadSeqRef.current) return;
      setError(e.message || 'Unable to load records.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [page, branch, recordsTable, recordsSelect, recordsOrder, accessToken, userId, profile]);

  useEffect(() => {
    setNotice(null);
    setActiveFormKey('');
    setShowUserImport(false);
    const viewKey = `${userId}:${branch}:${page}`;
    if (!tableViewCache.has(viewKey)) {
      setRawRecords([]);
      setRows([]);
    }
    load(false);
  }, [load, page, branch, userId]);

  const availableActions = useMemo(
    () => (PAGE_ACTIONS[page] || []).filter(key => FORM_DEFS[key]?.canAccess(ctx)),
    [page, ctx]
  );

  const ensureFormLookups = useCallback(async key => {
    const activeSession = sessionRef.current;
    const needed = FORM_LOOKUPS[key] || [];
    if (!needed.length || !activeSession?.access_token) return;
    const extra = await fetchLookupKeys(needed, activeSession, false);
    setLookups(prev => ({ ...prev, ...extra }));
  }, []);

  const toggleForm = (key, record = null) => {
    setShowUserImport(false);
    if (activeFormKey === key && !record) {
      setActiveFormKey('');
      setEditingRecord(null);
      return;
    }
    ensureFormLookups(key);
    setEditingRecord(record);
    const initialValues = record ? { ...FORM_DEFS[key].defaults(ctx), ...record } : FORM_DEFS[key].defaults(ctx);
    if (record && key === 'Edit Account') { const accountProfile = record.profiles || ctx.profiles.find(p => p.id === record.user_id); initialValues.full_name = accountProfile?.full_name || record.full_name || ''; initialValues.email = accountProfile?.email || ''; initialValues.branch_id = record.branch_id || ''; }
    if (record && key === 'Reset Password') {
      const accountProfile = record.profiles || ctx.profiles.find(p => p.id === record.user_id);
      const displayName = accountProfile?.full_name || record.full_name || record.user_id;
      const displayEmail = accountProfile?.email || '';
      initialValues.account_label = displayEmail ? `${displayName} (${displayEmail})` : displayName;
      initialValues.password = '';
      initialValues.confirm_password = '';
    }
    if (record && key === 'Apply Fee Structure') initialValues.fee_structure_id = record.id;
    if (record && key === 'Reverse Payment') initialValues.payment_id = record.id;
    if (record && Object.prototype.hasOwnProperty.call(record, 'is_active')) initialValues.is_active = String(record.is_active);
    if (record && key === 'Timetable') {
      const toLocalDateTime = value => { if (!value) return ''; const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
      initialValues.starts_at = toLocalDateTime(record.starts_at);
      initialValues.ends_at = toLocalDateTime(record.ends_at);
    }
    setFormValues(initialValues);
    setActiveFormKey(key);
    if (record) window.scrollTo?.({ top: 0, behavior: 'smooth' });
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
      const successText = editingRecord && def.updateData
        ? await def.updateData(formValues, ctx, editingRecord)
        : await def.submitData(formValues, ctx);
      setActiveFormKey('');
      setEditingRecord(null);
      tableViewCache.clear();
      await load(true);
      onDataChange?.();
      setNotice({ tone: 'success', text: successText });
    } catch (e) {
      setNotice({ tone: 'warn', text: e.message || 'Unable to save record.' });
    } finally {
      setSaving(false);
    }
  };

  const cols = COLUMNS[page] || COLUMNS['Users & Roles'];
  const rowEntries = useMemo(
    () => rows.map((cells, idx) => ({ cells, raw: rawRecords[idx] })).filter(entry => entry.cells.join(' ').toLowerCase().includes((query || '').toLowerCase())),
    [rows, rawRecords, query]
  );
  const visible = useMemo(() => rowEntries.map(e => e.cells), [rowEntries]);

  const getRowActions = raw => {
    if (!raw?.id) return [];
    const actions = [];
    if (page === 'Managers' && ctx.isDirector && raw.user_id !== ctx.userId) {
      actions.push({ label: 'Edit details', tone: '', form: 'Edit Account' });
      actions.push({ label: 'Reset password', tone: '', form: 'Reset Password' });
      actions.push({ label: 'Delete account', tone: 'reject', accountAction: 'delete' });
      return actions;
    }
    if (page === 'Students' && ctx.canManageStudents) actions.push({ label: 'Edit', tone: '', form: 'Students' });
    if (page === 'Students' && ctx.isDirector && raw.user_id) actions.push({ label: 'Edit account', tone: '', form: 'Edit Account' });
    if (page === 'Teachers' && ctx.canManageStudents) actions.push({ label: 'Edit', tone: '', form: 'Teachers' });
    if (page === 'Teachers' && ctx.isDirector && raw.user_id) actions.push({ label: 'Edit account', tone: '', form: 'Edit Account' });
    if (page === 'Courses & Divisions' && ctx.canManageStudents) actions.push({ label: 'Edit', tone: '', form: 'Courses & Divisions' });
    if (page === 'Enrolments' && ctx.canManageStudents) {
      const ending = !raw.ended_at;
      actions.push({ label: ending ? 'End enrolment' : 'Reactivate', tone: ending ? 'reject' : 'approve', table: 'class_enrolments', filters: { class_id: 'eq.' + raw.class_id, student_id: 'eq.' + raw.student_id }, patch: { ended_at: ending ? todayISO() : null }, msg: ending ? 'Student class enrolment ended.' : 'Student class enrolment reactivated.' });
    }
    if (page === 'Teacher Assignments' && ctx.canManageStudents) {
      const nextActive = !raw.is_active;
      actions.push({ label: nextActive ? 'Reactivate' : 'Deactivate', tone: nextActive ? 'approve' : 'reject', table: 'teacher_class_assignments', patch: { is_active: nextActive }, msg: nextActive ? 'Teacher class assignment reactivated.' : 'Teacher class assignment deactivated.' });
    }
    if (page === 'Classes' && ctx.canManageStudents) {
      actions.push({ label: 'Edit', tone: '', form: 'Classes' });
      const nextActive = !raw.is_active;
      actions.push({ label: nextActive ? 'Activate' : 'Deactivate', tone: nextActive ? 'approve' : 'reject', table: 'classes', patch: { is_active: nextActive }, msg: nextActive ? 'Class activated.' : 'Class deactivated.' });
    }
    if (page === 'Timetable' && ctx.canManageStudents) actions.push({ label: 'Edit', tone: '', form: 'Timetable' });
    if (page === 'Examinations' && ctx.canManageStudents) actions.push({ label: 'Edit', tone: '', form: 'Examinations' });
    if (page === 'Fees & Payments' && ctx.canManageFinance && raw.receipt_number) {
      actions.push({ label: 'Print receipt', tone: '', exportReceipt: true });
      if (!raw.reversal_of) actions.push({ label: 'Reverse payment', tone: 'reject', form: 'Reverse Payment' });
    }
    if (page === 'Fee Structures' && ctx.canManageFinance) {
      actions.push({ label: 'Edit', tone: '', form: 'Fee Structures' });
      actions.push({ label: 'Apply to students', tone: 'approve', form: 'Apply Fee Structure' });
      const nextActive = !raw.is_active;
      actions.push({ label: nextActive ? 'Activate' : 'Deactivate', tone: nextActive ? 'approve' : 'reject', table: 'fee_structures', patch: { is_active: nextActive }, msg: nextActive ? 'Fee structure activated.' : 'Fee structure deactivated.' });
    }
    if (page === 'Users & Roles' && (ctx.isDirector || ctx.canManageStudents) && raw.user_id !== ctx.userId) {
      const canManageMembership = ctx.isDirector || ['teacher', 'student', 'parent'].includes(raw.role);
      if (canManageMembership) {
        actions.push({ label: 'Edit details', tone: '', form: 'Edit Account' });
        actions.push({ label: 'Reset password', tone: '', form: 'Reset Password' });
        actions.push({ label: 'Delete account', tone: 'reject', accountAction: 'delete' });
        const nextActive = !raw.is_active;
        actions.push({ label: nextActive ? 'Reactivate access' : 'Deactivate access', tone: nextActive ? 'approve' : 'reject', table: 'branch_memberships', patch: { is_active: nextActive }, msg: nextActive ? 'Institution access reactivated.' : 'Institution access deactivated.' });
      }
    }
    if (page === 'Attendance Corrections' && ctx.canManageStudents && raw.status === 'pending') {
      actions.push(
        {label:'Approve & apply',tone:'approve',rpc:'review_attendance_correction',rpcArgs:{p_request_id:raw.id,p_decision:'approved'},msg:'Attendance correction approved and applied.'},
        {label:'Reject',tone:'reject',rpc:'review_attendance_correction',rpcArgs:{p_request_id:raw.id,p_decision:'rejected'},msg:'Attendance correction rejected.'}
      );
    } else if (page === 'Class Delivery' && ctx.canManageStudents && raw.status === 'pending_approval') {
      actions.push(
        { label: 'Approve lesson', tone: 'approve', table: 'teacher_class_records', patch: { status: 'completed', approved_by: ctx.userId, approved_at: new Date().toISOString() }, msg: 'Completed class approved for payroll.' },
        { label: 'Reject lesson', tone: 'reject', table: 'teacher_class_records', patch: { status: 'not_conducted', approved_by: ctx.userId, approved_at: new Date().toISOString() }, msg: 'Class delivery rejected.' }
      );
    } else if (page === 'Approvals' && ctx.canManageStudents && raw.status === 'pending') {
      actions.push(
        { label: 'Approve', tone: 'approve', table: 'approval_requests', patch: { status: 'approved', reviewed_by: ctx.userId, reviewed_at: new Date().toISOString() }, msg: 'Approval request approved.' },
        { label: 'Reject', tone: 'reject', table: 'approval_requests', patch: { status: 'rejected', reviewed_by: ctx.userId, reviewed_at: new Date().toISOString() }, msg: 'Approval request rejected.' }
      );
    } else if (page === 'Teacher Payroll' && ctx.canManageStudents) {
      if (raw.status === 'draft') actions.push({ label: 'Approve', tone: 'approve', table: 'salary_statements', patch: { status: 'manager_approved', reviewed_by: ctx.userId, reviewed_at: new Date().toISOString() }, msg: 'Salary statement manager-approved.' });
      if (raw.status === 'manager_approved' && ctx.isDirector) actions.push({ label: 'Authorize', tone: 'approve', table: 'salary_statements', patch: { status: 'director_authorized', authorized_by: ctx.userId }, msg: 'Salary statement authorized by Director.' });
      if (raw.status === 'director_authorized' && ctx.isDirector) actions.push({ label: 'Mark Paid', tone: 'approve', table: 'salary_statements', patch: { status: 'paid' }, msg: 'Salary statement marked paid.' });
    } else if (page === 'Examinations' && ctx.canManageStudents) {
      if (raw.status === 'draft') actions.push({ label: 'Publish', tone: 'approve', table: 'examinations', patch: { status: 'published' }, msg: 'Examination published.' });
      if (raw.status === 'published') actions.push({ label: 'Complete', tone: '', table: 'examinations', patch: { status: 'completed' }, msg: 'Examination marked completed.' });
    } else if (page === 'Students' && ctx.canManageStudents) {
      const next = raw.status === 'active' ? 'inactive' : 'active';
      actions.push({ label: next === 'active' ? 'Activate' : 'Set Inactive', tone: next === 'active' ? 'approve' : 'reject', table: 'students', patch: { status: next }, msg: `Student status updated to ${next}.` });
    } else if (page === 'Teachers' && ctx.canManageStudents) {
      const next = raw.employment_status === 'active' ? 'on_leave' : 'active';
      actions.push({ label: next === 'active' ? 'Activate' : 'Set On Leave', tone: next === 'active' ? 'approve' : '', table: 'teachers', patch: { employment_status: next }, msg: `Teacher status updated to ${formatRole(next)}.` });
    } else if (page === 'Courses & Divisions' && ctx.canManageStudents) {
      const next = !raw.is_active;
      actions.push({ label: next ? 'Activate' : 'Deactivate', tone: next ? 'approve' : 'reject', table: 'courses', patch: { is_active: next }, msg: `Course ${next ? 'activated' : 'deactivated'}.` });
    } else if (page === 'Notifications' && !raw.read_at) {
      actions.push({ label: 'Mark read', tone: 'approve', table: 'notifications', patch: { read_at: new Date().toISOString() }, msg: 'Notification marked as read.' });
    }
    return actions;
  };

  const hasRowActions = rowEntries.some(e => getRowActions(e.raw).length > 0);

  const handleRowAction = async (raw, act) => {
    if (act.accountAction) {
      const key = String(recordKey(raw)) + ':' + act.label;
      const confirmation = act.accountAction === 'delete'
        ? window.confirm('Permanently delete the account for ' + (raw.profiles?.full_name || raw.user_id) + '? This cannot be undone.')
        : true;
      if (!confirmation) return;
      setRowBusyKey(key);
      try {
        const result = await manageUser({ action: act.accountAction, user_id: raw.user_id, branch_id: raw.branch_id }, ctx.session);
        tableViewCache.clear();
        await load(true);
        onDataChange?.();
        setNotice({ tone: 'success', text: act.accountAction === 'delete' ? 'Account permanently deleted.' : 'Password reset email sent to ' + (result?.email || raw.profiles?.email || 'the user') + '.' });
      } catch (e) {
        setNotice({ tone: 'warn', text: e.message || 'Unable to manage this account.' });
      } finally {
        setRowBusyKey('');
      }
      return;
    }
    if (act.exportReceipt) {
      const student = lookups.students.find(s => s.id === raw.student_id);
      const branchName = lookups.branches.find(b => b.id === raw.branch_id)?.name || branch;
      const isReversal = Boolean(raw.reversal_of);
      const filename = `receipt-${String(raw.receipt_number || raw.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-')}.pdf`;
      exportRowsPdf({
        filename,
        title: isReversal ? 'Payment Reversal Receipt' : 'Official Payment Receipt',
        subtitle: isReversal ? 'Reversal transaction · Original payment remains in the audit ledger' : 'Student fee payment receipt',
        branch: branchName,
        author: profile?.full_name || profile?.email || 'Education ERP User',
        dateRange: formatDateTime(raw.paid_at),
        columns: ['Receipt number', 'Student', 'Amount (LKR)', 'Method', 'Payment date', 'Notes'],
        rows: [[raw.receipt_number, student ? `${student.student_number} · ${student.full_name}` : raw.student_id, Number(raw.amount).toLocaleString('en-LK'), formatRole(raw.payment_method), formatDateTime(raw.paid_at), raw.notes || '—']],
        summaryPairs: [['Receipt', raw.receipt_number], ['Institution', branchName], ['Transaction', isReversal ? 'Reversal' : 'Payment'], ['Amount', 'LKR ' + Number(raw.amount).toLocaleString('en-LK')]]
      });
      setNotice({ tone: 'success', text: `Receipt ${raw.receipt_number} exported as PDF.` });
      return;
    }
    if (act.form) {
      toggleForm(act.form, raw);
      return;
    }
    const key = `${recordKey(raw)}:${act.label}`;
    setRowBusyKey(key);
    try {
      const updatedRes = act.rpc ? await rpc(act.rpc, act.rpcArgs, ctx.session) : await updateRecord(act.table, act.filters || { id: `eq.${raw.id}` }, act.patch, ctx.session);
      const updated = Array.isArray(updatedRes) ? updatedRes[0] : updatedRes;
      if (updated?.id) {
        const nextRecords = rawRecords.map(item => (item.id === updated.id ? { ...item, ...updated } : item));
        const profileById = Object.fromEntries(lookups.profiles.map(p => [p.id, p.full_name]));
        const nextLookups = {
          ...lookups,
          teacherLabel: t => (profileById[t.user_id] ? `${t.employee_number} · ${profileById[t.user_id]}` : t.employee_number)
        };
        setRawRecords(nextRecords);
        setRows(mapRows(page, nextRecords, nextLookups));
      }
      tableViewCache.clear();
      await load(true);
      onDataChange?.();
      setNotice({ tone: 'success', text: act.msg });
    } catch (e) {
      setNotice({ tone: 'warn', text: e.message || 'Unable to update record.' });
    } finally {
      setRowBusyKey('');
    }
  };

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
          {page === 'Users & Roles' && (ctx.isDirector || ctx.canManageStudents) && (
            <button
              className="secondary"
              onClick={() => { setActiveFormKey(''); setEditingRecord(null); setShowUserImport(v => !v); }}
            >
              <Upload size={16} /> Import CSV
            </button>
          )}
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
          <button onClick={() => load(true)}><RefreshCw size={14} /> Retry</button>
        </div>
      )}

      {showUserImport && page === 'Users & Roles' && (ctx.isDirector || ctx.canManageStudents) && (
        <UserCsvImportPanel
          ctx={ctx}
          setNotice={setNotice}
          onClose={() => setShowUserImport(false)}
          onComplete={async () => { tableViewCache.clear(); await load(true); onDataChange?.(); }}
        />
      )}

      {activeFormKey && FORM_DEFS[activeFormKey] && (
        <DynamicCreateForm
          def={FORM_DEFS[activeFormKey]}
          values={formValues}
          setValues={setFormValues}
          ctx={ctx}
          saving={saving}
          onSubmit={handleFormSubmit}
          onClose={() => { setActiveFormKey(''); setEditingRecord(null); }}
          editingRecord={editingRecord}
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
            <button className="secondary small" onClick={() => load(true)}>
              <RefreshCw size={15} /> Refresh
            </button>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {cols.map(x => <th key={x}>{x.toUpperCase()}</th>)}
                {hasRowActions && <th>ACTIONS</th>}
              </tr>
            </thead>
            <tbody>
              {rowEntries.map((entry, i) => {
                const r = entry.cells;
                const actions = hasRowActions ? getRowActions(entry.raw) : [];
                return (
                  <tr key={entry.raw?.id || i}>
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
                    {hasRowActions && (
                      <td>
                        <div className="row-actions">
                          {actions.map(act => (
                            <button
                              key={act.label}
                              className={`row-btn ${act.tone}`}
                              disabled={Boolean(rowBusyKey)}
                              onClick={() => handleRowAction(entry.raw, act)}
                            >
                              {rowBusyKey === `${recordKey(entry.raw)}:${act.label}` ? '…' : act.label}
                            </button>
                          ))}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {!visible.length && !loading && (
                <tr>
                  <td colSpan={cols.length + (hasRowActions ? 1 : 0)} style={{ textAlign: 'center', padding: 30 }}>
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
