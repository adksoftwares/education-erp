import { UserPlus } from 'lucide-react';
import { insertRecord, updateRecord, inviteUser, manageUser, rpc } from '../supabase.js';
import { formatDate, formatRole, todayISO } from '../utils/format.js';
import { getManagedBranches, getFinanceBranches, getAllUserBranches, branchOpts, filterByBranch } from './moduleConfig.js';

export const FORM_DEFS = {
  'Link Student Account': {
    button: 'Link student login', secondary: true, title: 'Link student account',
    desc: 'Connect an existing Student login to a student record.', submit: 'Link account',
    canAccess: ctx => ctx.canManageStudents, defaults: () => ({ student_id: '', user_id: '' }),
    fields: (v, ctx) => [
      { name: 'student_id', label: 'Student', type: 'select', options: ctx.students.map(s => [s.id, s.student_number + ' · ' + s.full_name]), required: true },
      { name: 'user_id', label: 'Student login', type: 'select', options: ctx.branchMemberships.filter(m => m.role === 'student' && m.is_active).map(m => [m.user_id, ctx.profiles.find(p => p.id === m.user_id)?.full_name || m.user_id]), required: true }
    ],
    submitData: async (v, ctx) => {
      const student = ctx.students.find(s => s.id === v.student_id);
      const membership = ctx.branchMemberships.find(m => m.user_id === v.user_id && m.role === 'student' && m.branch_id === student?.branch_id && m.is_active);
      if (!student || !membership) throw new Error('Choose a Student account from the same institution.');
      await updateRecord('students', { id: 'eq.' + v.student_id }, { linked_user_id: v.user_id }, ctx.session);
      return 'Student login linked successfully.';
    }
  },
  'Link Parent Account': {
    button: 'Link parent login', secondary: true, title: 'Link parent to student',
    desc: 'Connect a Parent login with their child’s student record.', submit: 'Link parent',
    canAccess: ctx => ctx.canManageStudents, defaults: () => ({ student_id: '', user_id: '', relationship: 'Parent / Guardian' }),
    fields: (v, ctx) => [
      { name: 'student_id', label: 'Student', type: 'select', options: ctx.students.map(s => [s.id, s.student_number + ' · ' + s.full_name]), required: true },
      { name: 'user_id', label: 'Parent login', type: 'select', options: ctx.branchMemberships.filter(m => m.role === 'parent' && m.is_active).map(m => [m.user_id, ctx.profiles.find(p => p.id === m.user_id)?.full_name || m.user_id]), required: true },
      { name: 'relationship', label: 'Relationship', placeholder: 'Parent / Guardian' }
    ],
    submitData: async (v, ctx) => {
      const student = ctx.students.find(s => s.id === v.student_id);
      const membership = ctx.branchMemberships.find(m => m.user_id === v.user_id && m.role === 'parent' && m.branch_id === student?.branch_id && m.is_active);
      if (!student || !membership) throw new Error('Choose a Parent account from the same institution.');
      await insertRecord('parent_student_links', { student_id: v.student_id, parent_user_id: v.user_id, relationship: v.relationship || 'Parent / Guardian', is_verified: true }, ctx.session);
      return 'Parent account linked and verified.';
    }
  },
  'Assign Classes': {
    button: 'Assign teacher to class', secondary: true, title: 'Teacher class assignment',
    desc: 'Grant a teacher access only to assigned classes.', submit: 'Save assignment',
    canAccess: ctx => ctx.canManageStudents, defaults: ctx => ({ branch_id: ctx.defaultBranchId, teacher_id: '', class_id: '', subject: '' }),
    fields: (v, ctx) => [
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['teacher_id', 'class_id'] },
      { name: 'teacher_id', label: 'Teacher', type: 'select', options: filterByBranch(ctx.teachers, v.branch_id).map(t => [t.id, ctx.teacherLabel(t)]), required: true },
      { name: 'class_id', label: 'Class', type: 'select', options: filterByBranch(ctx.classes, v.branch_id).map(x => [x.id, x.name]), required: true },
      { name: 'subject', label: 'Subject (optional)', placeholder: 'e.g. Mathematics' }
    ],
    submitData: async (v, ctx) => {
      await insertRecord('teacher_class_assignments', { branch_id: v.branch_id, teacher_id: v.teacher_id, class_id: v.class_id, subject: v.subject?.trim() || null, assigned_by: ctx.userId }, ctx.session);
      return 'Teacher class access assigned.';
    }
  },
  'Record Class Delivery': {
    button: 'Submit completed class', title: 'Submit class delivery',
    desc: 'Teachers submit lessons for manager approval before payroll.', submit: 'Submit for approval',
    canAccess: ctx => ctx.canManageStudents || ctx.isTeacher,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, teacher_id: ctx.teachers.find(t => t.user_id === ctx.userId)?.id || '', class_id: '', class_date: todayISO() }),
    fields: (v, ctx) => [
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(ctx.isDirector ? ctx.branches : getAllUserBranches(ctx)), required: true },
      ...(!ctx.isTeacher ? [{ name: 'teacher_id', label: 'Teacher', type: 'select', options: filterByBranch(ctx.teachers, v.branch_id).map(t => [t.id, ctx.teacherLabel(t)]), required: true }] : []),
      { name: 'class_id', label: 'Class', type: 'select', options: filterByBranch(ctx.classes, v.branch_id).map(x => [x.id, x.name]), required: true },
      { name: 'class_date', label: 'Class date', type: 'date', required: true }
    ],
    submitData: async (v, ctx) => {
      const tid = ctx.isTeacher ? ctx.teachers.find(t => t.user_id === ctx.userId)?.id : v.teacher_id;
      if (!tid) throw new Error('Your teacher profile is not linked yet.');
      await insertRecord('teacher_class_records', { branch_id: v.branch_id, teacher_id: tid, class_id: v.class_id, class_date: v.class_date, status: 'pending_approval' }, ctx.session);
      return 'Class delivery submitted for manager approval.';
    }
  },
  'Class Rates': {
    button: 'Set class rate', secondary: true, title: 'Teacher class rate',
    desc: 'Set per-lesson rates and effective dates for automatic payroll.', submit: 'Save class rate',
    canAccess: ctx => ctx.canManageStudents, defaults: ctx => ({ branch_id: ctx.defaultBranchId, teacher_id: '', class_id: '', rate_per_class: '', effective_from: todayISO(), effective_to: '' }),
    fields: (v, ctx) => [
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true },
      { name: 'teacher_id', label: 'Teacher', type: 'select', options: filterByBranch(ctx.teachers, v.branch_id).map(t => [t.id, ctx.teacherLabel(t)]), required: true },
      { name: 'class_id', label: 'Class (optional)', type: 'select', options: [['', 'All classes'], ...filterByBranch(ctx.classes, v.branch_id).map(x => [x.id, x.name])] },
      { name: 'rate_per_class', label: 'Rate per completed class (LKR)', type: 'number', required: true },
      { name: 'effective_from', label: 'Effective from', type: 'date', required: true },
      { name: 'effective_to', label: 'Effective to (optional)', type: 'date' }
    ],
    submitData: async (v, ctx) => {
      await insertRecord('teacher_class_rates', { branch_id: v.branch_id, teacher_id: v.teacher_id, class_id: v.class_id || null, rate_per_class: Number(v.rate_per_class), effective_from: v.effective_from, effective_to: v.effective_to || null }, ctx.session);
      return 'Teacher class rate saved.';
    }
  },
  'Generate Payroll': {
    button: 'Generate salary statement', secondary: true, title: 'Generate teacher payroll',
    desc: 'Calculate earnings from approved completed lessons and effective rates.', submit: 'Calculate payroll',
    canAccess: ctx => ctx.canManageStudents, defaults: () => ({ teacher_id: '', period_start: todayISO().slice(0, 7) + '-01', period_end: todayISO() }),
    fields: (_v, ctx) => [
      { name: 'teacher_id', label: 'Teacher', type: 'select', options: ctx.teachers.map(t => [t.id, ctx.teacherLabel(t)]), required: true },
      { name: 'period_start', label: 'Period start', type: 'date', required: true },
      { name: 'period_end', label: 'Period end', type: 'date', required: true }
    ],
    submitData: async (v, ctx) => {
      await rpc('generate_teacher_salary_statement', { p_teacher_id: v.teacher_id, p_period_start: v.period_start, p_period_end: v.period_end }, ctx.session);
      return 'Payroll calculated from approved lessons and saved as a draft.';
    }
  },
  'Students': {
    button: 'Register student', title: 'Register student', editTitle: 'Edit student record', editSubmit: 'Save student changes',
    desc: 'Maintain the student profile and institution-linked registration details.', submit: 'Save registration',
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
    button: 'Enrol in class', secondary: true, title: 'Enrol student in class',
    desc: 'Assign a registered student to an active class (unlocks timetable & exam visibility).', submit: 'Save enrolment',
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
      await insertRecord('class_enrolments', { class_id: values.class_id, student_id: values.student_id, enrolled_at: values.enrolled_at || todayISO() }, ctx.session);
      return 'Student enrolled in class.';
    }
  },
  'Teachers': {
    button: 'Add teacher', title: 'Add teacher profile', editTitle: 'Edit teacher profile', editSubmit: 'Save teacher changes',
    desc: 'Link an existing user profile to an institution as teaching staff.', submit: 'Save teacher',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ user_id: '', branch_id: ctx.defaultBranchId, employee_number: '', qualifications: '', phone: '', employment_status: 'active' }),
    fields: (_values, ctx) => {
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
    submitData: async (v, ctx) => { await insertRecord('courses', { branch_id: v.branch_id, name: v.name.trim(), course_code: v.course_code?.trim() || null, is_active: v.is_active !== 'false', division_id: v.division_id || null }, ctx.session); return 'Course saved to Supabase.'; },
    updateData: async (v, ctx, r) => { await updateRecord('courses', { id: 'eq.' + r.id }, { name: v.name.trim(), course_code: v.course_code?.trim() || null, division_id: v.division_id || null, is_active: v.is_active !== 'false' }, ctx.session); return 'Course updated.'; }
  },
  'Classes': {
    button: 'Add class', secondary: true, title: 'Create class', editTitle: 'Edit class', editSubmit: 'Save class changes',
    desc: 'Classes connect courses, timetables and attendance registers.', submit: 'Save class',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, division_id: '', course_id: '', name: '', academic_year: String(new Date().getFullYear()), is_active: 'true' }),
    fields: (v, ctx) => {
      const branchId = v.branch_id || ctx.defaultBranchId;
      const divs = filterByBranch(ctx.divisions, branchId);
      const courses = filterByBranch(ctx.courses, branchId);
      const optional = [
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: [['', 'No division'], ...divs.map(d => [d.id, d.name])] }] : []),
        ...(courses.length ? [{ name: 'course_id', label: 'Course', type: 'select', options: [['', 'No course'], ...courses.map(x => [x.id, x.name])] }] : [])
      ];
      if (ctx.editingRecord) return [{ name: 'name', label: 'Class name', required: true }, ...optional, { name: 'academic_year', label: 'Academic year', type: 'number' }, { name: 'is_active', label: 'Status', type: 'select', options: [['true', 'Active'], ['false', 'Inactive']] }];
      return [{ name: 'name', label: 'Class name', placeholder: 'e.g. Grade 8A / IELTS Batch A', required: true }, { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id', 'course_id'] }, ...optional, { name: 'academic_year', label: 'Academic year', type: 'number', placeholder: '2026' }];
    },
    submitData: async (v, ctx) => { await insertRecord('classes', { branch_id: v.branch_id, name: v.name.trim(), academic_year: v.academic_year ? Number(v.academic_year) : null, division_id: v.division_id || null, course_id: v.course_id || null }, ctx.session); return 'Class created in Supabase.'; },
    updateData: async (v, ctx, r) => { await updateRecord('classes', { id: 'eq.' + r.id }, { name: v.name.trim(), academic_year: v.academic_year ? Number(v.academic_year) : null, division_id: v.division_id || null, course_id: v.course_id || null, is_active: v.is_active !== 'false' }, ctx.session); return 'Class updated.'; }
  },
  'Timetable': {
    button: 'Add schedule', title: 'Add timetable entry', editTitle: 'Edit timetable entry', editSubmit: 'Save schedule changes',
    desc: 'Assign a class, teacher and room. The system blocks overlapping teacher, class and classroom sessions.', submit: 'Save schedule',
    canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, class_id: '', teacher_id: '', subject: '', classroom: '', starts_at: '', ends_at: '', status: 'published' }),
    fields: (v, ctx) => {
      const branchId = v.branch_id || ctx.defaultBranchId;
      const classes = filterByBranch(ctx.classes, branchId);
      const teachers = filterByBranch(ctx.teachers, branchId);
      return [
        ...(!ctx.editingRecord ? [{ name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['class_id', 'teacher_id'] }] : []),
        { name: 'class_id', label: 'Class', type: 'select', options: classes.map(x => [x.id, x.name]), required: true },
        { name: 'teacher_id', label: 'Teacher', type: 'select', options: teachers.map(x => [x.id, ctx.teacherLabel(x)]), required: true },
        { name: 'subject', label: 'Subject', placeholder: 'e.g. Mathematics', required: true },
        { name: 'classroom', label: 'Classroom', placeholder: 'e.g. Room 204' },
        { name: 'starts_at', label: 'Starts at', type: 'datetime-local', required: true },
        { name: 'ends_at', label: 'Ends at', type: 'datetime-local', required: true },
        { name: 'status', label: 'Status', type: 'select', options: [['draft', 'Draft'], ['published', 'Published'], ['cancelled', 'Cancelled']] }
      ];
    },
    submitData: async (v, ctx) => {
      const start = new Date(v.starts_at), end = new Date(v.ends_at);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw new Error('Choose a valid start and end time. The end must be after the start.');
      try { await insertRecord('timetable_entries', { branch_id: v.branch_id, class_id: v.class_id, teacher_id: v.teacher_id, subject: v.subject.trim(), classroom: v.classroom?.trim() || null, starts_at: start.toISOString(), ends_at: end.toISOString(), status: v.status || 'published', created_by: ctx.userId }, ctx.session); }
      catch (error) { const msg = String(error?.message || ''); if (msg.includes('timetable_teacher_no_overlap')) throw new Error('This teacher already has another class during the selected time.'); if (msg.includes('timetable_class_no_overlap')) throw new Error('This class already has another timetable entry during the selected time.'); if (msg.includes('timetable_classroom_no_overlap')) throw new Error('This classroom is already booked during the selected time.'); throw error; }
      return 'Timetable entry saved. Teacher, class and classroom availability were checked.';
    },
    updateData: async (v, ctx, r) => {
      const start = new Date(v.starts_at), end = new Date(v.ends_at);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw new Error('Choose a valid start and end time. The end must be after the start.');
      try { await updateRecord('timetable_entries', { id: 'eq.' + r.id }, { class_id: v.class_id, teacher_id: v.teacher_id, subject: v.subject.trim(), classroom: v.classroom?.trim() || null, starts_at: start.toISOString(), ends_at: end.toISOString(), status: v.status || 'published' }, ctx.session); }
      catch (error) { const msg = String(error?.message || ''); if (msg.includes('timetable_teacher_no_overlap')) throw new Error('This teacher already has another class during the selected time.'); if (msg.includes('timetable_class_no_overlap')) throw new Error('This class already has another timetable entry during the selected time.'); if (msg.includes('timetable_classroom_no_overlap')) throw new Error('This classroom is already booked during the selected time.'); throw error; }
      return 'Timetable entry updated and availability rechecked.';
    }
  },
  'Attendance': {
    button: 'Mark attendance', title: 'Submit attendance record',
    desc: 'Submitted attendance rows are immutable; corrections require a manager-approved request.', submit: 'Submit attendance',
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
      await insertRecord('attendance_records', { branch_id: values.branch_id, class_id: values.class_id, student_id: values.student_id, subject: values.subject?.trim() || null, attendance_date: values.attendance_date, status: values.status || 'present', marked_by: ctx.userId }, ctx.session);
      return 'Attendance submitted.';
    }
  },
  'Attendance Correction': {
    button: 'Request correction', secondary: true, title: 'Request attendance correction',
    desc: 'Teachers cannot overwrite submitted attendance directly; submit a correction for manager review.', submit: 'Submit correction',
    canAccess: ctx => ctx.isTeacher && (ctx.pageRecords?.length || 0) > 0,
    defaults: () => ({ attendance_record_id: '', requested_status: 'present', reason: '' }),
    fields: (_values, ctx) => {
      const studentMap = Object.fromEntries(ctx.students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]));
      return [
        { name: 'attendance_record_id', label: 'Attendance record', type: 'select', options: (ctx.pageRecords || []).map(r => [r.id, `${studentMap[r.student_id] || r.student_id} (${formatDate(r.attendance_date)} · ${formatRole(r.status)})`]), required: true },
        { name: 'requested_status', label: 'Corrected status', type: 'select', options: [['present', 'Present'], ['absent', 'Absent'], ['late', 'Late'], ['excused', 'Excused']], required: true },
        { name: 'reason', label: 'Reason', placeholder: 'Why is this correction needed?', required: true }
      ];
    },
    submitData: async (values, ctx) => {
      const target = (ctx.pageRecords || []).find(r => r.id === values.attendance_record_id);
      if (!target) throw new Error('Select a valid attendance record.');
      await insertRecord('attendance_correction_requests', { attendance_record_id: target.id, branch_id: target.branch_id, requested_by: ctx.userId, requested_status: values.requested_status, reason: values.reason.trim() }, ctx.session);
      return 'Attendance correction request submitted for manager review.';
    }
  },
  'Examinations': {
    button: 'Add examination', title: 'Create examination', editTitle: 'Edit examination', editSubmit: 'Save examination changes',
    desc: 'Schedule an examination for an institution or division.', submit: 'Save examination', canAccess: ctx => ctx.canManageStudents,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, division_id: '', name: '', exam_date: todayISO(), academic_year: String(new Date().getFullYear()), status: 'draft' }),
    fields: (v, ctx) => {
      const divs = filterByBranch(ctx.divisions, v.branch_id || ctx.defaultBranchId);
      return [
        ...(!ctx.editingRecord ? [{ name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getManagedBranches(ctx)), required: true, resets: ['division_id'] }] : []),
        { name: 'name', label: 'Exam title', placeholder: 'e.g. Term 1 Assessment', required: true },
        ...(divs.length ? [{ name: 'division_id', label: 'Division', type: 'select', options: [['', 'All divisions'], ...divs.map(d => [d.id, d.name])] }] : []),
        { name: 'exam_date', label: 'Exam date', type: 'date' },
        { name: 'academic_year', label: 'Academic year', type: 'number', placeholder: '2026' }
      ];
    },
    submitData: async (v, ctx) => { await insertRecord('examinations', { branch_id: v.branch_id, name: v.name.trim(), exam_date: v.exam_date || null, academic_year: v.academic_year ? Number(v.academic_year) : null, status: v.status || 'draft', division_id: v.division_id || null }, ctx.session); return 'Examination created.'; },
    updateData: async (v, ctx, r) => { await updateRecord('examinations', { id: 'eq.' + r.id }, { name: v.name.trim(), exam_date: v.exam_date || null, academic_year: v.academic_year ? Number(v.academic_year) : null, division_id: v.division_id || null }, ctx.session); return 'Examination details updated.'; }
  },
  'Examination Marks': {
    button: 'Enter marks', secondary: true, title: 'Record examination marks',
    desc: 'Enter or publish subject marks for a student against an examination.', submit: 'Save marks',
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
      if (!(max > 0) || score < 0 || score > max) throw new Error('Marks must be between 0 and maximum marks.');
      const exam = (ctx.examinations || []).find(e => e.id === values.examination_id);
      await insertRecord('examination_marks', { examination_id: values.examination_id, student_id: values.student_id, subject: values.subject.trim(), marks: score, maximum_marks: max, entered_by: ctx.userId, ...(exam?.status === 'published' ? { published_at: new Date().toISOString() } : {}) }, ctx.session);
      return 'Examination marks saved.';
    }
  },
  'Apply Fee Structure': {
    title: 'Apply fee structure to students', editTitle: 'Apply fee structure to students', editSubmit: 'Generate student fee accounts',
    desc: 'Create one fee account for every active student matching this fee structure. Existing student-period charges are skipped.',
    submit: 'Generate student fee accounts', canAccess: ctx => ctx.canManageFinance,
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
    title: 'Reverse payment', editTitle: 'Reverse payment', editSubmit: 'Confirm payment reversal',
    desc: 'Create an audited reversal receipt. The original payment remains unchanged and cannot be reversed twice.',
    submit: 'Confirm payment reversal', canAccess: ctx => ctx.canManageFinance,
    defaults: () => ({ payment_id: '', notes: '' }),
    fields: () => [{ name: 'notes', label: 'Reason for reversal', placeholder: 'Explain why this payment is being reversed', required: true }],
    submitData: async (values, ctx) => {
      const reversal = await rpc('reverse_payment', { p_payment_id: values.payment_id, p_notes: values.notes.trim() }, ctx.session);
      return `Payment reversed. New reversal receipt: ${reversal?.receipt_number || 'created'}.`;
    }
  },
  'Fee Structures': {
    button: 'Add fee structure', title: 'Create fee structure', editTitle: 'Edit fee structure', editSubmit: 'Save fee structure',
    desc: 'Configure institutional fee tariffs by division or course and effective dates.', submit: 'Save fee structure', canAccess: ctx => ctx.canManageFinance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, division_id: '', course_id: '', fee_name: '', amount: '', effective_from: todayISO(), effective_to: '', is_active: 'true' }),
    fields: (v, ctx) => {
      const branchId = v.branch_id || ctx.defaultBranchId, divisions = filterByBranch(ctx.divisions, branchId), courses = filterByBranch(ctx.courses, branchId);
      return [
        ...(!ctx.editingRecord ? [{ name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getFinanceBranches(ctx)), required: true, resets: ['division_id', 'course_id'] }] : []),
        { name: 'fee_name', label: 'Fee name', placeholder: 'e.g. Term tuition fee', required: true },
        { name: 'division_id', label: 'Division', type: 'select', options: [['', 'All divisions'], ...divisions.map(d => [d.id, d.name])] },
        { name: 'course_id', label: 'Course', type: 'select', options: [['', 'All courses'], ...courses.map(x => [x.id, x.name])] },
        { name: 'amount', label: 'Amount (LKR)', type: 'number', required: true },
        { name: 'effective_from', label: 'Effective from', type: 'date', required: true },
        { name: 'effective_to', label: 'Effective to (optional)', type: 'date' },
        { name: 'is_active', label: 'Status', type: 'select', options: [['true', 'Active'], ['false', 'Inactive']] }
      ];
    },
    submitData: async (v, ctx) => {
      if (Number(v.amount) < 0) throw new Error('Fee amount cannot be negative.');
      if (v.effective_to && v.effective_to < v.effective_from) throw new Error('Effective-to date must be on or after effective-from date.');
      await insertRecord('fee_structures', { branch_id: v.branch_id, fee_name: v.fee_name.trim(), division_id: v.division_id || null, course_id: v.course_id || null, amount: Number(v.amount), currency: 'LKR', effective_from: v.effective_from, effective_to: v.effective_to || null, is_active: v.is_active !== 'false', created_by: ctx.userId }, ctx.session);
      return 'Fee structure saved.';
    },
    updateData: async (v, ctx, r) => {
      if (Number(v.amount) < 0) throw new Error('Fee amount cannot be negative.');
      if (v.effective_to && v.effective_to < v.effective_from) throw new Error('Effective-to date must be on or after effective-from date.');
      await updateRecord('fee_structures', { id: 'eq.' + r.id }, { fee_name: v.fee_name.trim(), division_id: v.division_id || null, course_id: v.course_id || null, amount: Number(v.amount), effective_from: v.effective_from, effective_to: v.effective_to || null, is_active: v.is_active !== 'false' }, ctx.session);
      return 'Fee structure updated.';
    }
  },
  'Fees & Payments': {
    button: 'Record payment', title: 'Record fee payment',
    desc: 'Payments are append-only. A unique institution/year receipt number is generated automatically when you save.', submit: 'Save payment',
    canAccess: ctx => ctx.canManageFinance,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, student_id: '', fee_account_id: '', amount: '', payment_method: 'cash', notes: '' }),
    fields: (values, ctx) => {
      const students = filterByBranch(ctx.students, values.branch_id);
      return [
        { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getFinanceBranches(ctx)), required: true, resets: ['student_id'] },
        { name: 'student_id', label: 'Student', type: 'select', options: students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]), required: true, resets: ['fee_account_id'] },
        { name: 'fee_account_id', label: 'Fee item (optional)', type: 'select', options: [['', 'Unallocated payment'], ...ctx.feeAccounts.filter(a => a.branch_id === values.branch_id && a.student_id === values.student_id).map(a => [a.id, `${a.description} · Rs. ${a.amount_due}`])] },
        { name: 'amount', label: 'Amount (LKR)', type: 'number', placeholder: 'e.g. 15000', required: true },
        { name: 'payment_method', label: 'Method', type: 'select', options: [['cash', 'Cash'], ['bank_transfer', 'Bank Transfer'], ['card', 'Card'], ['online', 'Online'], ['other', 'Other']] },
        { name: 'notes', label: 'Notes', placeholder: 'Optional reference' }
      ];
    },
    submitData: async (values, ctx) => {
      if (!(Number(values.amount) > 0)) throw new Error('Amount must be greater than 0.');
      const payment = await insertRecord('payments', { branch_id: values.branch_id, student_id: values.student_id, ...(values.fee_account_id ? { fee_account_id: values.fee_account_id } : {}), amount: Number(values.amount), payment_method: values.payment_method || 'cash', notes: values.notes?.trim() || null, recorded_by: ctx.userId }, ctx.session);
      if (!payment?.receipt_number) throw new Error('Payment was saved but the server did not return its receipt number. Refresh the payment register before retrying.');
      return `Payment saved. Receipt number: ${payment.receipt_number}`;
    }
  },
  'Fee Account': {
    button: 'Add fee due', secondary: true, title: 'Add student fee due',
    desc: 'Assign a payable fee charge to a student account.', submit: 'Save fee due', canAccess: ctx => ctx.canManageFinance,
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
      await insertRecord('student_fee_accounts', { branch_id: values.branch_id, student_id: values.student_id, description: values.description.trim(), amount_due: Number(values.amount_due), due_date: values.due_date || null, academic_period: values.academic_period?.trim() || null }, ctx.session);
      return 'Student fee due saved.';
    }
  },
  'Teacher Payroll': {
    button: 'Add salary statement', title: 'Create salary statement',
    desc: 'Prepare a teacher salary statement based on completed approved classes.', submit: 'Save statement', canAccess: ctx => ctx.canManageStudents,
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
      await insertRecord('salary_statements', { branch_id: values.branch_id, teacher_id: values.teacher_id, period_start: values.period_start, period_end: values.period_end, completed_classes: Number(values.completed_classes) || 0, gross_amount: Number(values.gross_amount) || 0, status: values.status || 'draft' }, ctx.session);
      return 'Salary statement created.';
    }
  },
  'Approvals': {
    button: 'New request', title: 'Submit approval request',
    desc: 'Create a branch approval request for manager or director review.', submit: 'Submit request',
    canAccess: ctx => ctx.isDirector || ctx.memberships.length > 0,
    defaults: ctx => ({ branch_id: ctx.defaultBranchId, request_type: 'general_approval', reason: '' }),
    fields: (_values, ctx) => [
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(getAllUserBranches(ctx)), required: true },
      { name: 'request_type', label: 'Request type', type: 'select', options: [['general_approval', 'General Approval'], ['attendance_correction', 'Attendance Correction'], ['salary_authorization', 'Salary Authorization'], ['fee_adjustment', 'Fee Adjustment']], required: true },
      { name: 'reason', label: 'Reason / details', placeholder: 'Describe what needs approval', required: true }
    ],
    submitData: async (values, ctx) => {
      await insertRecord('approval_requests', { branch_id: values.branch_id, requested_by: ctx.userId, request_type: values.request_type, reason: values.reason.trim(), status: 'pending' }, ctx.session);
      return 'Approval request submitted.';
    }
  },
  'Create Manager': {
    button: 'Create manager', icon: UserPlus, title: 'Create institution manager',
    desc: 'Recommended: leave initial password blank to email a personal invite link.',
    submit: v => (v?.password?.trim() ? 'Create manager account' : 'Create manager & send invitation'),
    canAccess: ctx => ctx.isDirector,
    defaults: ctx => ({ full_name: '', email: '', branch_id: ctx.defaultBranchId, password: '' }),
    fields: (_values, ctx) => [
      { name: 'full_name', label: 'Manager full name', placeholder: 'Enter manager name', required: true },
      { name: 'email', label: 'Email address', type: 'email', placeholder: 'manager@example.com', required: true },
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(ctx.branches), required: true },
      { name: 'password', label: 'Initial password (optional)', type: 'password', autoComplete: 'new-password', placeholder: 'Leave blank to email invite (or 10+ chars)' }
    ],
    submitData: async (values, ctx) => {
      const branchExists = ctx.branches.some(b => b.id === values.branch_id);
      if (!branchExists) throw new Error('Choose a valid institution.');
      const password = String(values.password || '').trim();
      if (password && password.length < 10) throw new Error('Initial password must be at least 10 characters, or leave blank to send an email invite.');
      const res = await inviteUser({ full_name: values.full_name.trim(), email: values.email.trim(), branch_id: values.branch_id, role: 'branch_manager', ...(password ? { password } : {}) }, ctx.session);
      return res?.created
        ? `Manager account created for ${res?.email || values.email}. They will be asked to choose their own password on first sign-in.`
        : `Manager invitation sent to ${res?.email || values.email}. The manager will receive access to the selected institution after accepting the invitation and setting a password.`;
    }
  },
  'Users & Roles': {
    button: 'Invite user', icon: UserPlus, title: 'Create an individual account',
    desc: 'Recommended: leave initial password blank to send a personal email invitation.',
    submit: v => (v?.password?.trim() ? 'Create account' : 'Create account & send invitation'),
    canAccess: ctx => ctx.isDirector || ctx.canManageStudents,
    defaults: ctx => ({ full_name: '', email: '', branch_id: ctx.defaultBranchId, role: ctx.isDirector ? 'branch_manager' : 'teacher', password: '' }),
    fields: (_values, ctx) => [
      { name: 'full_name', label: 'Full name', placeholder: 'Staff or user full name', required: true },
      { name: 'email', label: 'Email address', type: 'email', placeholder: 'name@example.com', required: true },
      { name: 'branch_id', label: 'Institution', type: 'select', options: branchOpts(ctx.isDirector ? ctx.branches : getManagedBranches(ctx)), required: true },
      { name: 'role', label: 'Account role', type: 'select', options: ctx.isDirector ? [['branch_manager', 'Manager'], ['accountant', 'Accountant (Good Shepherd)'], ['teacher', 'Teacher'], ['student', 'Student'], ['parent', 'Parent']] : [['teacher', 'Teacher'], ['student', 'Student'], ['parent', 'Parent']], required: true },
      { name: 'password', label: 'Initial password (optional)', type: 'password', autoComplete: 'new-password', placeholder: 'Leave blank to email invite (or 10+ chars)' }
    ],
    submitData: async (values, ctx) => {
      const password = String(values.password || '').trim();
      if (password && password.length < 10) throw new Error('Initial password must be at least 10 characters, or leave blank to send an email invite.');
      const res = await inviteUser({ full_name: values.full_name.trim(), email: values.email.trim(), branch_id: values.branch_id, role: values.role, ...(password ? { password } : {}) }, ctx.session);
      return res?.created
        ? `Account created for ${res?.email || values.email}. They will be asked to choose their own password on first sign-in.`
        : `Invitation sent to ${res?.email || values.email}. The user must accept the email invitation and set a password before signing in.`;
    }
  },
  'Edit Account': {
    title: 'Edit account details', desc: 'Update the account holder name, email and (as Director) institution assignment atomically.', submit: 'Save account details',
    defaults: () => ({ full_name: '', email: '' }),
    fields: (_values, ctx) => [
      { name: 'full_name', label: 'Full name', required: true },
      { name: 'email', label: 'Email address', type: 'email', required: true },
      ...(ctx.isDirector ? [{ name: 'branch_id', label: 'Institution', type: 'select', options: ctx.branches.map(b => [b.id, b.name]), required: true }] : [])
    ],
    updateData: async (values, ctx, record) => {
      await manageUser({ action: 'update', user_id: record.user_id, branch_id: values.branch_id || record.branch_id, current_branch_id: record.branch_id, full_name: values.full_name.trim(), email: values.email.trim() }, ctx.session);
      return 'Account details updated successfully.';
    }
  },
  'Reset Password': {
    title: 'Reset account password', editTitle: 'Reset account password',
    editSubmit: v => (v?.password?.trim() ? 'Set temporary password' : 'Send reset email'),
    desc: 'Recommended: leave password fields blank to send a recovery email link instead of creating a shared temporary password.',
    submit: v => (v?.password?.trim() ? 'Set temporary password' : 'Send reset email'),
    defaults: () => ({ account_label: '', password: '', confirm_password: '' }),
    fields: () => [
      { name: 'account_label', label: 'Account', readOnly: true },
      { name: 'password', label: 'Temporary password (optional)', type: 'password', autoComplete: 'new-password', placeholder: 'Leave blank to email reset link (recommended)' },
      { name: 'confirm_password', label: 'Confirm temporary password', type: 'password', autoComplete: 'new-password', placeholder: 'Re-enter if setting a temporary password' }
    ],
    updateData: async (values, ctx, record) => {
      const password = String(values.password || '').trim();
      const confirm = String(values.confirm_password || '').trim();
      if (password && password.length < 10) throw new Error('New password must be at least 10 characters.');
      if (password !== confirm) throw new Error('New password and confirmation do not match.');
      const res = await manageUser({ action: 'reset_password', user_id: record.user_id, branch_id: record.branch_id, ...(password ? { password } : {}) }, ctx.session);
      return res?.updated
        ? `Temporary password saved for ${res?.email || record.profiles?.email || 'this account'}. They must set a personal password on next sign-in.`
        : `Password reset email sent to ${res?.email || record.profiles?.email || 'the user'}.`;
    }
  }
};
