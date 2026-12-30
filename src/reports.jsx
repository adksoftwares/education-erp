import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet, FileText, Download, ShieldCheck,
  CheckCircle2, AlertCircle, X, Eye, SlidersHorizontal, BarChart3
} from 'lucide-react';
import { getBranches, listRecords } from './supabase.js';

function buildReportChartBars(columns = [], rows = []) {
  if (!rows.length || !columns.length) return null;
  let bestColIdx = -1;
  let bestCounts = null;
  for (let ci = columns.length - 1; ci >= 0; ci -= 1) {
    const header = String(columns[ci] || '').toLowerCase();
    if (/id|date|time|notes|email|phone|receipt/.test(header)) continue;
    const map = new Map();
    rows.forEach(r => {
      const val = String(r[ci] ?? '—').trim() || '—';
      if (val === '—' || /^Rs\./.test(val)) return;
      map.set(val, (map.get(val) || 0) + 1);
    });
    if (map.size >= 1 && map.size <= 10) {
      bestColIdx = ci;
      bestCounts = map;
      if (/status|method|branch|type|role|action/.test(header)) break;
    }
  }
  if (!bestCounts || !bestCounts.size) return null;
  const sorted = [...bestCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const max = sorted[0]?.[1] || 1;
  return {
    dimension: columns[bestColIdx],
    items: sorted.map(([label, count]) => ({
      label,
      count,
      pct: Math.max(8, Math.round((count / max) * 100)),
      share: Math.round((count / rows.length) * 100)
    }))
  };
}

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatRole(value) {
  return String(value || '—').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatLkr(amount) {
  const n = Number(amount) || 0;
  return `Rs. ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeSlug(value) {
  return String(value || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'report';
}

function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportRowsCsv(filename, columns, rows) {
  const lines = [columns.map(csvCell).join(','), ...rows.map(r => r.map(csvCell).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportRowsPdf({
  filename,
  title,
  subtitle = 'Live database export',
  branch = 'All branches',
  author = 'Education ERP User',
  dateRange = 'All dates',
  columns = [],
  rows = [],
  summaryPairs = []
}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable')
  ]);
  const landscape = columns.length > 5;
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 36;

  // Brand header strip
  doc.setFillColor(16, 29, 53);
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setTextColor(115, 166, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('GS + VA  |  EDUCATION ERP OFFICIAL REPORT', margin, 26);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text(String(title || 'Education ERP Report'), margin, 49);

  doc.setTextColor(200, 214, 236);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(String(subtitle), margin, 67);

  // Metadata strip
  let cursorY = 102;
  doc.setTextColor(82, 98, 122);
  doc.setFontSize(8.5);
  const generatedLabel = formatDateTime(new Date().toISOString());
  doc.text(`Institution: ${branch}   •   Period: ${dateRange}`, margin, cursorY);
  doc.text(`Prepared by: ${author}   •   Generated: ${generatedLabel}   •   Records: ${rows.length}`, margin, cursorY + 14);
  cursorY += 28;

  // Optional KPI summary strip
  if (summaryPairs.length) {
    const items = summaryPairs.slice(0, 4);
    const gap = 10;
    const boxW = (pageWidth - margin * 2 - gap * (items.length - 1)) / items.length;
    items.forEach(([label, val], idx) => {
      const x = margin + idx * (boxW + gap);
      doc.setFillColor(246, 249, 253);
      doc.setDrawColor(224, 231, 240);
      doc.roundedRect(x, cursorY, boxW, 40, 4, 4, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(115, 130, 152);
      doc.text(String(label).toUpperCase(), x + 10, cursorY + 15);
      doc.setFontSize(11);
      doc.setTextColor(23, 38, 64);
      doc.text(String(val), x + 10, cursorY + 31);
    });
    cursorY += 54;
  }

  const tableRows = rows.length
    ? rows.map(r => r.map(cell => String(cell ?? '—')))
    : [[{ content: 'No records matched the selected branch or date criteria.', colSpan: Math.max(1, columns.length) }]];

  autoTable(doc, {
    startY: cursorY,
    head: [columns],
    body: tableRows,
    margin: { left: margin, right: margin, bottom: 42 },
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 6,
      textColor: [45, 59, 81],
      lineColor: [232, 237, 244],
      lineWidth: 0.5,
      overflow: 'linebreak'
    },
    headStyles: {
      fillColor: [23, 38, 64],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    alternateRowStyles: {
      fillColor: [248, 250, 253]
    },
    didDrawPage: data => {
      const pageCount = doc.internal.getNumberOfPages();
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(140, 152, 168);
      doc.text(
        'Education ERP · Verified via Supabase Row-Level Security',
        margin,
        pageHeight - 18
      );
      doc.text(
        `Page ${data.pageNumber} of ${pageCount}`,
        pageWidth - margin,
        pageHeight - 18,
        { align: 'right' }
      );
    }
  });

  doc.save(filename);
}

function matchesDateRange(isoValue, fromDate, toDate) {
  if (!fromDate && !toDate) return true;
  if (!isoValue) return false;
  const day = String(isoValue).slice(0, 10);
  if (fromDate && day < fromDate) return false;
  if (toDate && day > toDate) return false;
  return true;
}

function buildBranchScopeFilter(branchObj) {
  return branchObj ? { branch_id: `eq.${branchObj.id}` } : {};
}

async function fetchCoreLookups(session) {
  const [branches, divisions, students, teachers, classes, courses, profiles] = await Promise.all([
    getBranches(session).catch(() => []),
    listRecords('divisions', session, { select: 'id,branch_id,code,name', order: 'name.asc', limit: 50 }).catch(() => []),
    listRecords('students', session, { select: 'id,branch_id,student_number,full_name,division_id,status,created_at', order: 'full_name.asc', limit: 500 }).catch(() => []),
    listRecords('teachers', session, { select: 'id,branch_id,user_id,employee_number,qualifications,phone,employment_status,created_at', order: 'employee_number.asc', limit: 300 }).catch(() => []),
    listRecords('classes', session, { select: 'id,branch_id,division_id,course_id,name,academic_year,is_active,created_at', order: 'name.asc', limit: 300 }).catch(() => []),
    listRecords('courses', session, { select: 'id,branch_id,division_id,course_code,name,is_active,created_at', order: 'name.asc', limit: 300 }).catch(() => []),
    listRecords('profiles', session, { select: 'id,full_name,email', order: 'full_name.asc', limit: 500 }).catch(() => [])
  ]);
  const branchNames = Object.fromEntries(branches.map(b => [b.id, b.name]));
  const divisionNames = Object.fromEntries(divisions.map(d => [d.id, d.name]));
  const studentLabels = Object.fromEntries(students.map(s => [s.id, `${s.student_number} · ${s.full_name}`]));
  const classNames = Object.fromEntries(classes.map(c => [c.id, c.name]));
  const courseNames = Object.fromEntries(courses.map(c => [c.id, c.name]));
  const profileNames = Object.fromEntries(profiles.map(p => [p.id, p.full_name]));
  const teacherLabels = Object.fromEntries(
    teachers.map(t => [t.id, profileNames[t.user_id] ? `${t.employee_number} · ${profileNames[t.user_id]}` : t.employee_number])
  );
  return {
    branches, divisions, students, teachers, classes, courses, profiles,
    branchNames, divisionNames, studentLabels, classNames, courseNames, profileNames, teacherLabels
  };
}

export const REPORT_CATALOG = [
  {
    id: 'executive-summary',
    title: 'Consolidated Executive Summary',
    category: 'Executive',
    desc: 'Cross-branch institution KPIs covering students, staff, fee collections, arrears, payroll and approvals.',
    canAccess: ctx => ctx.isDirector || ctx.isBranchManager,
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const branchScope = branchObj ? lkp.branches.filter(b => b.id === branchObj.id) : lkp.branches;
      const scopeFilter = buildBranchScopeFilter(branchObj);
      const [payments, feeAccounts, salary, approvals, corrections] = await Promise.all([
        ctx.canManageFinance ? listRecords('payments', ctx.session, { filters: scopeFilter, limit: 500 }).catch(() => []) : Promise.resolve([]),
        ctx.canManageFinance ? listRecords('student_fee_accounts', ctx.session, { filters: scopeFilter, limit: 500 }).catch(() => []) : Promise.resolve([]),
        listRecords('salary_statements', ctx.session, { filters: scopeFilter, limit: 500 }).catch(() => []),
        listRecords('approval_requests', ctx.session, { filters: scopeFilter, limit: 300 }).catch(() => []),
        listRecords('attendance_correction_requests', ctx.session, { filters: scopeFilter, limit: 300 }).catch(() => [])
      ]);

      const filteredPayments = payments.filter(p => matchesDateRange(p.paid_at, dateFrom, dateTo));
      const rows = branchScope.map(b => {
        const bStudents = lkp.students.filter(s => s.branch_id === b.id);
        const bTeachers = lkp.teachers.filter(t => t.branch_id === b.id);
        const bPayments = filteredPayments.filter(p => p.branch_id === b.id);
        const bFees = feeAccounts.filter(f => f.branch_id === b.id);
        const collected = bPayments.reduce((s, p) => s + (p.reversal_of ? -1 : 1) * (Number(p.amount) || 0), 0);
        const paidMap = {};
        const dueMap = {};
        bFees.forEach(f => { dueMap[f.student_id] = (dueMap[f.student_id] || 0) + (Number(f.amount_due) || 0); });
        payments.filter(p => p.branch_id === b.id).forEach(p => { paidMap[p.student_id] = (paidMap[p.student_id] || 0) + (p.reversal_of ? -1 : 1) * (Number(p.amount) || 0); });
        const outstanding = Object.entries(dueMap).reduce((sum, [sid, due]) => sum + Math.max(0, due - (paidMap[sid] || 0)), 0);
        const payrollTotal = salary.filter(s => s.branch_id === b.id).reduce((sum, s) => sum + (Number(s.gross_amount) || 0), 0);
        const pending = approvals.filter(a => a.branch_id === b.id && a.status === 'pending').length +
          corrections.filter(c => c.branch_id === b.id && c.status === 'pending').length;
        return [
          b.name,
          `${bStudents.filter(s => s.status === 'active').length} / ${bStudents.length}`,
          `${bTeachers.filter(t => t.employment_status === 'active').length} / ${bTeachers.length}`,
          `${lkp.courses.filter(c => c.branch_id === b.id).length} / ${lkp.classes.filter(c => c.branch_id === b.id).length}`,
          ctx.canManageFinance ? formatLkr(collected) : 'Restricted',
          ctx.canManageFinance ? formatLkr(outstanding) : 'Restricted',
          formatLkr(payrollTotal),
          pending
        ];
      });

      const totalCollected = filteredPayments.reduce((s, p) => s + (p.reversal_of ? -1 : 1) * (Number(p.amount) || 0), 0);
      const totalPayroll = salary.filter(s => !branchObj || s.branch_id === branchObj.id).reduce((sum, s) => sum + (Number(s.gross_amount) || 0), 0);
      const totalPending = approvals.filter(a => (!branchObj || a.branch_id === branchObj.id) && a.status === 'pending').length +
        corrections.filter(c => (!branchObj || c.branch_id === branchObj.id) && c.status === 'pending').length;

      return {
        columns: ['Institution', 'Students (Active/All)', 'Teachers (Active/All)', 'Courses / Classes', 'Collected (Period)', 'Outstanding Due', 'Payroll Total', 'Pending Approvals'],
        rows,
        summaryPairs: [
          ['Institutions', branchScope.length],
          ['Fees Collected', ctx.canManageFinance ? formatLkr(totalCollected) : 'Finance Restricted'],
          ['Payroll Total', formatLkr(totalPayroll)],
          ['Pending Approvals', totalPending]
        ]
      };
    }
  },
  {
    id: 'fee-collection',
    title: 'Fee Collection & Receipts Ledger',
    category: 'Finance',
    desc: 'Append-only student fee payment receipts with payment method breakdown and totals.',
    canAccess: ctx => ctx.isDirector || ctx.canManageFinance,
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const rowsRaw = await listRecords('payments', ctx.session, {
        filters: buildBranchScopeFilter(branchObj),
        order: 'paid_at.desc',
        limit: 500
      });
      const filtered = rowsRaw.filter(r => matchesDateRange(r.paid_at, dateFrom, dateTo));
      const total = filtered.reduce((s, r) => s + (r.reversal_of ? -1 : 1) * (Number(r.amount) || 0), 0);
      const avg = filtered.length ? total / filtered.length : 0;
      const normalReceipts = filtered.filter(r => !r.reversal_of);
      const cashCount = normalReceipts.filter(r => r.payment_method === 'cash').length;
      const reversalCount = filtered.filter(r => Boolean(r.reversal_of)).length;
      return {
        columns: ['Receipt #', 'Student', 'Institution', 'Method', 'Amount (LKR)', 'Paid Date', 'Notes'],
        rows: filtered.map(r => [
          r.receipt_number,
          lkp.studentLabels[r.student_id] || r.student_id,
          lkp.branchNames[r.branch_id] || '—',
          r.reversal_of ? 'Reversal' : formatRole(r.payment_method),
          formatLkr(r.amount),
          formatDate(r.paid_at),
          r.notes || '—'
        ]),
        summaryPairs: [
          ['Total Collected', formatLkr(total)],
          ['Receipts Count', filtered.length],
          ['Average Receipt', formatLkr(avg)],
          ['Cash / Non-Cash', `${cashCount} / ${normalReceipts.length - cashCount}`],
          ['Reversals', reversalCount]
        ]
      };
    }
  },
  {
    id: 'student-fee-accounts',
    title: 'Student Fee Accounts & Arrears',
    category: 'Finance',
    desc: 'Billed tuition/fee dues matched against recorded payments to highlight outstanding student balances.',
    canAccess: ctx => ctx.isDirector || ctx.canManageFinance || ctx.roleKey === 'student' || ctx.roleKey === 'parent',
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const scopeFilter = buildBranchScopeFilter(branchObj);
      const [accounts, payments] = await Promise.all([
        listRecords('student_fee_accounts', ctx.session, { filters: scopeFilter, order: 'created_at.desc', limit: 500 }),
        (ctx.isDirector || ctx.canManageFinance)
          ? listRecords('payments', ctx.session, { filters: scopeFilter, limit: 500 }).catch(() => [])
          : Promise.resolve([])
      ]);
      const filtered = accounts.filter(a => matchesDateRange(a.due_date || a.created_at, dateFrom, dateTo));
      const paidByStudent = {};
      payments.forEach(p => {
        const key = `${p.branch_id}:${p.student_id}`;
        paidByStudent[key] = (paidByStudent[key] || 0) + (p.reversal_of ? -1 : 1) * (Number(p.amount) || 0);
      });
      const dueByStudent = {};
      accounts.forEach(a => {
        const key = `${a.branch_id}:${a.student_id}`;
        dueByStudent[key] = (dueByStudent[key] || 0) + (Number(a.amount_due) || 0);
      });

      const totalBilled = filtered.reduce((s, a) => s + (Number(a.amount_due) || 0), 0);
      const totalOutstanding = (ctx.isDirector || ctx.canManageFinance)
        ? Object.entries(dueByStudent).reduce((s, [k, due]) => s + Math.max(0, due - (paidByStudent[k] || 0)), 0)
        : totalBilled;

      return {
        columns: ['Student', 'Institution', 'Description', 'Period', 'Due Date', 'Amount Due', 'Student Balance'],
        rows: filtered.map(a => {
          const key = `${a.branch_id}:${a.student_id}`;
          const netDue = (ctx.isDirector || ctx.canManageFinance)
            ? Math.max(0, (dueByStudent[key] || 0) - (paidByStudent[key] || 0))
            : Number(a.amount_due) || 0;
          return [
            lkp.studentLabels[a.student_id] || a.student_id,
            lkp.branchNames[a.branch_id] || '—',
            a.description,
            a.academic_period || '—',
            formatDate(a.due_date),
            formatLkr(a.amount_due),
            formatLkr(netDue)
          ];
        }),
        summaryPairs: [
          ['Fee Accounts', filtered.length],
          ['Total Billed', formatLkr(totalBilled)],
          ['Outstanding Balance', formatLkr(totalOutstanding)]
        ]
      };
    }
  },
  {
    id: 'fee-structures',
    title: 'Fee Structures & Tariffs',
    category: 'Finance',
    desc: 'Configured institutional fee schedules by division, course and effective dates.',
    canAccess: ctx => ctx.isDirector || ctx.canManageFinance || ctx.isBranchManager,
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const data = await listRecords('fee_structures', ctx.session, {
        filters: buildBranchScopeFilter(branchObj),
        order: 'created_at.desc',
        limit: 300
      });
      const filtered = data.filter(f => matchesDateRange(f.effective_from || f.created_at, dateFrom, dateTo));
      return {
        columns: ['Fee Name', 'Institution', 'Division / Course', 'Amount (LKR)', 'Effective From', 'Status'],
        rows: filtered.map(f => [
          f.fee_name,
          lkp.branchNames[f.branch_id] || '—',
          [lkp.divisionNames[f.division_id], lkp.courseNames[f.course_id]].filter(Boolean).join(' · ') || 'General',
          formatLkr(f.amount),
          formatDate(f.effective_from),
          f.is_active ? 'Active' : 'Inactive'
        ]),
        summaryPairs: [
          ['Structures', filtered.length],
          ['Active Tariffs', filtered.filter(f => f.is_active).length]
        ]
      };
    }
  },
  {
    id: 'teacher-payroll',
    title: 'Teacher Payroll & Salary Statements',
    category: 'Finance',
    desc: 'Class-based salary statements, completed class counts and authorization status.',
    canAccess: ctx => ctx.isDirector || ctx.isBranchManager || ctx.roleKey === 'teacher',
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const data = await listRecords('salary_statements', ctx.session, {
        filters: buildBranchScopeFilter(branchObj),
        order: 'created_at.desc',
        limit: 500
      });
      const filtered = data.filter(s => matchesDateRange(s.period_end || s.created_at, dateFrom, dateTo));
      const totalGross = filtered.reduce((sum, s) => sum + (Number(s.gross_amount) || 0), 0);
      const totalClasses = filtered.reduce((sum, s) => sum + (Number(s.completed_classes) || 0), 0);
      return {
        columns: ['Teacher', 'Institution', 'Period', 'Classes', 'Gross Amount', 'Status'],
        rows: filtered.map(s => [
          lkp.teacherLabels[s.teacher_id] || s.teacher_id,
          lkp.branchNames[s.branch_id] || '—',
          `${s.period_start} to ${s.period_end}`,
          s.completed_classes,
          formatLkr(s.gross_amount),
          formatRole(s.status)
        ]),
        summaryPairs: [
          ['Statements', filtered.length],
          ['Total Classes', totalClasses],
          ['Gross Payroll', formatLkr(totalGross)],
          ['Paid', filtered.filter(s => s.status === 'paid').length]
        ]
      };
    }
  },
  {
    id: 'student-directory',
    title: 'Student Directory & Enrolment',
    category: 'Academics',
    desc: 'Registered student roster filtered by institution, division and registration date.',
    canAccess: ctx => ctx.isDirector || ctx.isBranchManager || ctx.roleKey === 'accountant' || ctx.roleKey === 'teacher' || ctx.roleKey === 'parent',
    run: async ({ branchObj, classId, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      let enrolledIds = null;
      if (classId) {
        const enrols = await listRecords('class_enrolments', ctx.session, {
          select: 'student_id,ended_at',
          filters: { class_id: `eq.${classId}` },
          order: 'enrolled_at.desc',
          limit: 500
        }).catch(() => []);
        enrolledIds = new Set(enrols.filter(e => !e.ended_at).map(e => e.student_id));
      }
      const filtered = lkp.students
        .filter(s => (!branchObj || s.branch_id === branchObj.id) && (!enrolledIds || enrolledIds.has(s.id)) && matchesDateRange(s.created_at, dateFrom, dateTo));
      return {
        columns: ['Student ID', 'Full Name', 'Institution', 'Division', 'Status', 'Registered'],
        rows: filtered.map(s => [
          s.student_number,
          s.full_name,
          lkp.branchNames[s.branch_id] || '—',
          lkp.divisionNames[s.division_id] || '—',
          formatRole(s.status),
          formatDate(s.created_at)
        ]),
        summaryPairs: [
          ['Total Students', filtered.length],
          ['Active', filtered.filter(s => s.status === 'active').length],
          ['Inactive / Other', filtered.filter(s => s.status !== 'active').length]
        ]
      };
    }
  },
  {
    id: 'teacher-directory',
    title: 'Teaching Staff Roster',
    category: 'Academics',
    desc: 'Employee numbers, qualifications, contact numbers and active employment status.',
    canAccess: ctx => ctx.isDirector || ctx.isBranchManager || ctx.roleKey === 'accountant' || ctx.roleKey === 'teacher',
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const filtered = lkp.teachers
        .filter(t => (!branchObj || t.branch_id === branchObj.id) && matchesDateRange(t.created_at, dateFrom, dateTo));
      return {
        columns: ['Employee #', 'Teacher', 'Institution', 'Qualifications', 'Phone', 'Status'],
        rows: filtered.map(t => [
          t.employee_number,
          lkp.profileNames[t.user_id] || t.employee_number,
          lkp.branchNames[t.branch_id] || '—',
          t.qualifications || '—',
          t.phone || '—',
          formatRole(t.employment_status)
        ]),
        summaryPairs: [
          ['Total Teachers', filtered.length],
          ['Active', filtered.filter(t => t.employment_status === 'active').length]
        ]
      };
    }
  },
  {
    id: 'attendance-register',
    title: 'Attendance Register & Rate Summary',
    category: 'Academics',
    desc: 'Date-filtered attendance entries with Present, Absent, Late and attendance percentage summary.',
    canAccess: () => true,
    run: async ({ branchObj, classId, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const scopeFilter = buildBranchScopeFilter(branchObj);
      if (classId) scopeFilter.class_id = `eq.${classId}`;
      const data = await listRecords('attendance_records', ctx.session, {
        filters: scopeFilter,
        order: 'submitted_at.desc',
        limit: 500
      });
      const filtered = data.filter(a => matchesDateRange(a.attendance_date, dateFrom, dateTo));
      const presentCount = filtered.filter(a => a.status === 'present').length;
      const absentCount = filtered.filter(a => a.status === 'absent').length;
      const rate = filtered.length ? `${Math.round((presentCount / filtered.length) * 100)}%` : '0%';
      return {
        columns: ['Student', 'Class', 'Institution', 'Date', 'Status', 'Marked By'],
        rows: filtered.map(a => [
          lkp.studentLabels[a.student_id] || a.student_id,
          lkp.classNames[a.class_id] || a.class_id,
          lkp.branchNames[a.branch_id] || '—',
          formatDate(a.attendance_date),
          formatRole(a.status),
          lkp.profileNames[a.marked_by] || a.marked_by
        ]),
        summaryPairs: [
          ['Total Records', filtered.length],
          ['Present', presentCount],
          ['Absent', absentCount],
          ['Attendance Rate', rate]
        ]
      };
    }
  },
  {
    id: 'examinations-marks',
    title: 'Examinations & Student Marks',
    category: 'Academics',
    desc: 'Examination schedules combined with entered student marks and percentage scores.',
    canAccess: () => true,
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const [exams, marks] = await Promise.all([
        listRecords('examinations', ctx.session, { filters: buildBranchScopeFilter(branchObj), order: 'created_at.desc', limit: 300 }),
        listRecords('examination_marks', ctx.session, { order: 'created_at.desc', limit: 500 }).catch(() => [])
      ]);
      const filteredExams = exams.filter(e => matchesDateRange(e.exam_date || e.created_at, dateFrom, dateTo));
      const examIds = new Set(filteredExams.map(e => e.id));
      const examMap = Object.fromEntries(filteredExams.map(e => [e.id, e]));
      const marksForExams = marks.filter(m => examIds.has(m.examination_id));
      const examsWithMarks = new Set(marksForExams.map(m => m.examination_id));

      const rows = [];
      marksForExams.forEach(m => {
        const ex = examMap[m.examination_id];
        const pct = Number(m.maximum_marks) > 0 ? `${Math.round((Number(m.marks) / Number(m.maximum_marks)) * 100)}%` : '—';
        rows.push([
          ex?.name || '—',
          lkp.branchNames[ex?.branch_id] || '—',
          lkp.studentLabels[m.student_id] || m.student_id,
          m.subject,
          `${m.marks} / ${m.maximum_marks} (${pct})`,
          formatDate(ex?.exam_date),
          formatRole(ex?.status)
        ]);
      });
      filteredExams.filter(e => !examsWithMarks.has(e.id)).forEach(e => {
        rows.push([
          e.name,
          lkp.branchNames[e.branch_id] || '—',
          'Schedule only',
          lkp.divisionNames[e.division_id] || 'All Subjects',
          '—',
          formatDate(e.exam_date),
          formatRole(e.status)
        ]);
      });

      return {
        columns: ['Examination', 'Institution', 'Student / Scope', 'Subject / Division', 'Marks / Score', 'Exam Date', 'Status'],
        rows,
        summaryPairs: [
          ['Examinations', filteredExams.length],
          ['Published', filteredExams.filter(e => e.status === 'published').length],
          ['Marks Entries', marksForExams.length]
        ]
      };
    }
  },
  {
    id: 'timetable-schedule',
    title: 'Class & Teaching Timetable',
    category: 'Academics',
    desc: 'Scheduled lessons, assigned teachers, classrooms and session windows.',
    canAccess: () => true,
    run: async ({ branchObj, classId, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const scopeFilter = buildBranchScopeFilter(branchObj);
      if (classId) scopeFilter.class_id = `eq.${classId}`;
      const data = await listRecords('timetable_entries', ctx.session, {
        filters: scopeFilter,
        order: 'starts_at.asc',
        limit: 500
      });
      const filtered = data.filter(t => matchesDateRange(t.starts_at, dateFrom, dateTo));
      return {
        columns: ['Subject', 'Class', 'Teacher', 'Institution', 'Room', 'Starts', 'Status'],
        rows: filtered.map(t => [
          t.subject,
          lkp.classNames[t.class_id] || t.class_id,
          lkp.teacherLabels[t.teacher_id] || t.teacher_id,
          lkp.branchNames[t.branch_id] || '—',
          t.classroom || '—',
          formatDateTime(t.starts_at),
          formatRole(t.status)
        ]),
        summaryPairs: [
          ['Sessions', filtered.length],
          ['Published', filtered.filter(t => t.status === 'published').length]
        ]
      };
    }
  },
  {
    id: 'courses-classes',
    title: 'Courses, Divisions & Classes',
    category: 'Academics',
    desc: 'Academic curriculum catalogues, Victorian Academy divisions and active batches.',
    canAccess: ctx => ctx.isDirector || ctx.isBranchManager || ctx.roleKey === 'accountant' || ctx.roleKey === 'teacher',
    run: async ({ branchObj }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const branchCourses = lkp.courses.filter(c => !branchObj || c.branch_id === branchObj.id);
      const branchClasses = lkp.classes.filter(c => !branchObj || c.branch_id === branchObj.id);
      const rows = [
        ...branchCourses.map(c => [
          'Course',
          c.course_code || '—',
          c.name,
          lkp.branchNames[c.branch_id] || '—',
          lkp.divisionNames[c.division_id] || '—',
          c.is_active ? 'Active' : 'Inactive'
        ]),
        ...branchClasses.map(c => [
          'Class',
          c.academic_year || '—',
          c.name,
          lkp.branchNames[c.branch_id] || '—',
          [lkp.divisionNames[c.division_id], lkp.courseNames[c.course_id]].filter(Boolean).join(' · ') || '—',
          c.is_active ? 'Active' : 'Inactive'
        ])
      ];
      return {
        columns: ['Item Type', 'Code / Year', 'Name', 'Institution', 'Division / Course', 'Status'],
        rows,
        summaryPairs: [
          ['Courses', branchCourses.length],
          ['Classes', branchClasses.length],
          ['Divisions', lkp.divisions.filter(d => !branchObj || d.branch_id === branchObj.id).length]
        ]
      };
    }
  },
  {
    id: 'approvals-corrections',
    title: 'Approvals & Corrections Log',
    category: 'Operations',
    desc: 'Pending and reviewed branch approval requests and teacher attendance correction workflows.',
    canAccess: ctx => ctx.isDirector || ctx.isBranchManager || ctx.roleKey === 'teacher',
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const scopeFilter = buildBranchScopeFilter(branchObj);
      const [approvals, corrections] = await Promise.all([
        listRecords('approval_requests', ctx.session, { filters: scopeFilter, order: 'created_at.desc', limit: 300 }).catch(() => []),
        listRecords('attendance_correction_requests', ctx.session, { filters: scopeFilter, order: 'created_at.desc', limit: 300 }).catch(() => [])
      ]);
      const combined = [
        ...approvals.map(a => ({
          kind: 'Branch Approval',
          detail: `${formatRole(a.request_type)} — ${a.payload?.reason || a.payload?.title || 'Request'}`,
          branch_id: a.branch_id,
          by: a.requested_by,
          created_at: a.created_at,
          status: a.status
        })),
        ...corrections.map(c => ({
          kind: 'Attendance Correction',
          detail: `Change to ${formatRole(c.requested_status)} — ${c.reason}`,
          branch_id: c.branch_id,
          by: c.requested_by,
          created_at: c.created_at,
          status: c.status
        }))
      ].filter(item => matchesDateRange(item.created_at, dateFrom, dateTo));

      return {
        columns: ['Category', 'Detail / Reason', 'Institution', 'Requested By', 'Submitted', 'Status'],
        rows: combined.map(item => [
          item.kind,
          item.detail,
          lkp.branchNames[item.branch_id] || '—',
          lkp.profileNames[item.by] || item.by,
          formatDate(item.created_at),
          formatRole(item.status)
        ]),
        summaryPairs: [
          ['Total Requests', combined.length],
          ['Pending', combined.filter(i => i.status === 'pending').length],
          ['Approved', combined.filter(i => i.status === 'approved').length]
        ]
      };
    }
  },
  {
    id: 'users-roles',
    title: 'Users & Role Access Matrix',
    category: 'Governance',
    desc: 'Directory of user accounts, assigned institutions, active roles and permission status.',
    canAccess: ctx => ctx.isDirector,
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const data = await listRecords('branch_memberships', ctx.session, {
        select: 'id,user_id,branch_id,role,is_active,created_at,profiles(full_name,email)',
        filters: buildBranchScopeFilter(branchObj),
        order: 'created_at.desc',
        limit: 500
      });
      const filtered = data.filter(m => matchesDateRange(m.created_at, dateFrom, dateTo));
      return {
        columns: ['Full Name', 'Email', 'Institution', 'Role', 'Status', 'Assigned On'],
        rows: filtered.map(m => [
          m.profiles?.full_name || lkp.profileNames[m.user_id] || m.user_id,
          m.profiles?.email || '—',
          lkp.branchNames[m.branch_id] || '—',
          formatRole(m.role),
          m.is_active ? 'Active' : 'Inactive',
          formatDate(m.created_at)
        ]),
        summaryPairs: [
          ['Role Assignments', filtered.length],
          ['Active', filtered.filter(m => m.is_active).length]
        ]
      };
    }
  },
  {
    id: 'audit-trail',
    title: 'Security Audit Trail Report',
    category: 'Governance',
    desc: 'Database-captured INSERT, UPDATE and DELETE activity logs for compliance and governance.',
    canAccess: ctx => ctx.isDirector,
    run: async ({ branchObj, dateFrom, dateTo }, ctx) => {
      const lkp = await fetchCoreLookups(ctx.session);
      const data = await listRecords('audit_logs', ctx.session, {
        filters: buildBranchScopeFilter(branchObj),
        order: 'created_at.desc',
        limit: 500
      });
      const filtered = data.filter(log => matchesDateRange(log.created_at, dateFrom, dateTo));
      return {
        columns: ['Action', 'Table', 'Record ID', 'Institution', 'Actor', 'Timestamp'],
        rows: filtered.map(log => [
          log.action,
          log.table_name,
          log.record_id || '—',
          lkp.branchNames[log.branch_id] || '—',
          lkp.profileNames[log.actor_user_id] || log.actor_user_id || 'System',
          formatDateTime(log.created_at)
        ]),
        summaryPairs: [
          ['Audit Events', filtered.length],
          ['Inserts', filtered.filter(l => l.action === 'INSERT').length],
          ['Updates', filtered.filter(l => l.action === 'UPDATE').length]
        ]
      };
    }
  }
];

export function ReportsCenter({ branch, session, profile }) {
  const roleKey = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');
  const isDirector = roleKey === 'director';
  const memberships = profile?.memberships || [];
  const canManageFinance = isDirector || memberships.some(
    m => (m.branches?.code === 'GSIS' && m.role === 'accountant') || (m.branches?.code === 'VA' && m.role === 'branch_manager')
  );
  const ctx = useMemo(
    () => ({ session, isDirector, isBranchManager: roleKey === 'branch_manager', roleKey, canManageFinance }),
    [session, isDirector, roleKey, canManageFinance]
  );

  const availableReports = useMemo(
    () => REPORT_CATALOG.filter(r => r.canAccess(ctx)),
    [ctx]
  );

  const [selectedReportId, setSelectedReportId] = useState(() => availableReports[0]?.id || 'attendance-register');
  const [classes, setClasses] = useState([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [notice, setNotice] = useState(null);
  const [preview, setPreview] = useState(null);
  const previewRef = useRef(null);

  useEffect(() => {
    let active = true;
    if (!session?.access_token) return () => { active = false; };
    Promise.all([
      getBranches(session).catch(() => []),
      listRecords('classes', session, { select: 'id,branch_id,name', order: 'name.asc', limit: 300 }).catch(() => [])
    ]).then(([branchList, classList]) => {
      if (!active) return;
      const bObj = branchList.find(b => b.name === branch);
      setClasses(bObj ? classList.filter(c => c.branch_id === bObj.id) : classList);
    });
    return () => { active = false; };
  }, [session?.access_token, branch]);

  useEffect(() => { setSelectedClassId(''); }, [branch]);

  useEffect(() => {
    if (preview?.shouldScroll) {
      previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [preview]);

  const currentDef = useMemo(
    () => availableReports.find(r => r.id === selectedReportId) || availableReports[0],
    [availableReports, selectedReportId]
  );

  const executeReport = async (reportDef, format) => {
    if (!reportDef || !session) return;
    setBusyKey(`${reportDef.id}:${format}`);
    setNotice(null);
    try {
      const branches = await getBranches(session).catch(() => []);
      const branchObj = branches.find(b => b.name === branch) || null;
      const result = await reportDef.run({ branchObj, classId: selectedClassId, dateFrom, dateTo }, ctx);
      const selectedClassName = classes.find(c => c.id === selectedClassId)?.name;
      const dateLabelBase = dateFrom || dateTo ? `${dateFrom || 'Start'} to ${dateTo || 'Today'}` : 'All dates';
      const dateLabel = selectedClassName ? `${dateLabelBase} · ${selectedClassName}` : dateLabelBase;
      const slug = `${sanitizeSlug(reportDef.id)}-${sanitizeSlug(branch)}-${todayISO()}`;

      setPreview({
        title: reportDef.title,
        subtitle: reportDef.desc,
        branchLabel: branchObj?.name || branch,
        dateLabel,
        shouldScroll: format === 'preview',
        ...result
      });

      if (format === 'csv') {
        const filename = `${slug}.csv`;
        exportRowsCsv(filename, result.columns, result.rows);
        setNotice({ tone: 'success', text: `Created Excel/CSV report "${reportDef.title}" (${result.rows.length} rows) as ${filename}.` });
      } else if (format === 'pdf') {
        const filename = `${slug}.pdf`;
        await exportRowsPdf({
          filename,
          title: reportDef.title,
          subtitle: reportDef.desc,
          branch: branchObj?.name || branch,
          author: profile?.full_name || profile?.email || 'Education ERP User',
          dateRange: dateLabel,
          columns: result.columns,
          rows: result.rows,
          summaryPairs: result.summaryPairs
        });
        setNotice({ tone: 'success', text: `Created PDF report "${reportDef.title}" (${result.rows.length} rows) as ${filename}.` });
      } else {
        setNotice({ tone: 'success', text: `Preview ready for "${reportDef.title}" (${result.rows.length} ${result.rows.length === 1 ? 'row' : 'rows'}).` });
      }
    } catch (err) {
      setNotice({ tone: 'warn', text: err.message || 'Unable to generate the selected report.' });
    } finally {
      setBusyKey('');
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">REPORTING & EXPORTS</div>
          <h1>Reports center</h1>
          <p>Generate and download live institutional reports in PDF or CSV format.</p>
        </div>
        <div className="heading-actions">
          <button
            className="secondary"
            disabled={Boolean(busyKey)}
            onClick={() => executeReport(currentDef, 'csv')}
          >
            <FileSpreadsheet size={16} /> Export Excel (CSV)
          </button>
          <button
            className="primary"
            disabled={Boolean(busyKey)}
            onClick={() => executeReport(currentDef, 'pdf')}
          >
            <Download size={16} /> Create PDF
          </button>
        </div>
      </div>

      <div className="welcome-strip compact">
        <div className="welcome-icon"><ShieldCheck size={20} /></div>
        <div>
          <b>{branch}</b>
          <p>{availableReports.length} report templates available for {profile?.roleLabel || 'your account'} · Scoped by PostgreSQL RLS.</p>
        </div>
        <span className="live-status"><i /> PDF & CSV READY</span>
      </div>

      {notice && (
        <div className={`notice ${notice.tone === 'success' ? 'success' : ''}`}>
          {notice.tone === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {notice.text}
          <button onClick={() => setNotice(null)}><X size={15} /></button>
        </div>
      )}

      <section className="panel compact">
        <div className="panel-head">
          <div>
            <h3>Custom report builder</h3>
            <p>Select any available dataset, optional date window, and generate an instant preview, CSV, or PDF file.</p>
          </div>
          <SlidersHorizontal size={17} />
        </div>
        <div className="management-form">
          <label>
            Report type
            <select value={currentDef?.id || ''} onChange={e => setSelectedReportId(e.target.value)}>
              {availableReports.map(r => (
                <option key={r.id} value={r.id}>{r.category} — {r.title}</option>
              ))}
            </select>
          </label>
          {classes.length > 0 && (
            <label>
              Class filter
              <select value={selectedClassId} onChange={e => setSelectedClassId(e.target.value)}>
                <option value="">All classes</option>
                {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <label>
            From date
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </label>
          <label>
            To date
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </label>
          <button className="secondary" disabled={Boolean(busyKey)} onClick={() => executeReport(currentDef, 'preview')}>
            <Eye size={15} /> {busyKey === `${currentDef?.id}:preview` ? 'Loading…' : 'Preview data'}
          </button>
          <button className="secondary" disabled={Boolean(busyKey)} onClick={() => executeReport(currentDef, 'csv')}>
            <FileSpreadsheet size={15} /> {busyKey === `${currentDef?.id}:csv` ? 'Creating…' : 'Download Excel (CSV)'}
          </button>
          <button className="primary" disabled={Boolean(busyKey)} onClick={() => executeReport(currentDef, 'pdf')}>
            <FileText size={15} /> {busyKey === `${currentDef?.id}:pdf` ? 'Creating…' : 'Download PDF'}
          </button>
        </div>
      </section>

      {preview && (
        <section className="panel table-panel compact" ref={previewRef}>
          <div className="table-toolbar">
            <div>
              <h3>{preview.title}</h3>
              <p>{preview.branchLabel} · {preview.dateLabel} · {preview.rows.length} rows generated</p>
            </div>
            <div className="table-actions">
              <button className="secondary small" onClick={() => executeReport(currentDef, 'csv')}>
                <FileSpreadsheet size={13} /> Export CSV
              </button>
              <button className="primary small" onClick={() => executeReport(currentDef, 'pdf')}>
                <Download size={13} /> Export PDF
              </button>
              <button className="secondary small" onClick={() => setPreview(null)}>
                <X size={13} /> Close
              </button>
            </div>
          </div>

          {preview.summaryPairs?.length > 0 && (
            <div className="report-summary-strip">
              {preview.summaryPairs.map(([label, val]) => (
                <div className="report-summary-item" key={label}>
                  <span>{label}</span>
                  <b>{val}</b>
                </div>
              ))}
            </div>
          )}

          {(() => {
            const chartInfo = buildReportChartBars(preview.columns, preview.rows);
            if (!chartInfo) return null;
            return (
              <div className="report-visual-chart">
                <div className="report-visual-head">
                  <b><BarChart3 size={15} /> Visual breakdown by {chartInfo.dimension}</b>
                  <small>{preview.rows.length} records analyzed</small>
                </div>
                <div className="report-bars">
                  {chartInfo.items.map((item, idx) => (
                    <div className="report-bar-row" key={item.label}>
                      <span className="report-bar-label">{item.label}</span>
                      <div className="report-bar-track" aria-hidden="true">
                        <i className={`tone-${idx % 4}`} style={{ width: `${item.pct}%` }} />
                      </div>
                      <b className="report-bar-val">{item.count} ({item.share}%)</b>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="table-scroll">
            <table>
              <thead>
                <tr>{preview.columns.map(col => <th key={col}>{col.toUpperCase()}</th>)}</tr>
              </thead>
              <tbody>
                {preview.rows.length ? preview.rows.map((r, idx) => (
                  <tr key={idx}>
                    {r.map((cell, ci) => (
                      <td key={ci}>
                        {ci === 0 ? <span className="id-cell">{cell}</span> : ci === 1 ? <b>{cell}</b> : cell}
                      </td>
                    ))}
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={preview.columns.length} style={{ textAlign: 'center', padding: '24px' }}>
                      No records matched this report filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="table-bottom">
            Showing {preview.rows.length} records
            <span>Live snapshot ready for CSV or PDF download</span>
          </div>
        </section>
      )}

      <section className="panel compact">
        <div className="panel-head">
          <div>
            <h3>Report coverage overview</h3>
            <p>Distribution of permitted PDF & CSV report templates across modules</p>
          </div>
          <BarChart3 size={17} />
        </div>
        <div className="report-bars">
          {Object.entries(
            availableReports.reduce((acc, r) => {
              acc[r.category] = (acc[r.category] || 0) + 1;
              return acc;
            }, {})
          ).map(([cat, count], idx) => {
            const pct = Math.max(12, Math.round((count / Math.max(1, availableReports.length)) * 100));
            return (
              <div className="report-bar-row" key={cat}>
                <span className="report-bar-label">{cat}</span>
                <div className="report-bar-track" aria-hidden="true">
                  <i className={`tone-${idx % 4}`} style={{ width: `${pct}%` }} />
                </div>
                <b className="report-bar-val">{count} {count === 1 ? 'report' : 'reports'}</b>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel compact">
        <div className="panel-head">
          <div>
            <h3>All available reports</h3>
            <p>One-click PDF and CSV generation for every report permitted on your account.</p>
          </div>
        </div>
        <div className="report-grid">
          {availableReports.map(r => (
            <article className={`report-card ${currentDef?.id === r.id ? 'selected' : ''}`} key={r.id}>
              <div className="report-card-top">
                <span className="report-badge">{r.category}</span>
                {currentDef?.id === r.id && <span className="status active">Selected</span>}
              </div>
              <h4>{r.title}</h4>
              <p>{r.desc}</p>
              <div className="report-card-actions">
                <button
                  className="secondary small"
                  disabled={Boolean(busyKey)}
                  onClick={() => { setSelectedReportId(r.id); executeReport(r, 'preview'); }}
                >
                  <Eye size={13} /> {busyKey === `${r.id}:preview` ? 'Loading…' : 'Preview'}
                </button>
                <button
                  className="secondary small"
                  disabled={Boolean(busyKey)}
                  onClick={() => { setSelectedReportId(r.id); executeReport(r, 'csv'); }}
                >
                  <FileSpreadsheet size={13} /> {busyKey === `${r.id}:csv` ? 'Creating…' : 'CSV'}
                </button>
                <button
                  className="primary small"
                  disabled={Boolean(busyKey)}
                  onClick={() => { setSelectedReportId(r.id); executeReport(r, 'pdf'); }}
                >
                  <Download size={13} /> {busyKey === `${r.id}:pdf` ? 'Creating…' : 'PDF'}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
