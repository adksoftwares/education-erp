import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, Search, Download, CheckCircle2, AlertCircle, FileSpreadsheet, FileText,
  X, RefreshCw, ShieldCheck, Upload
} from 'lucide-react';
import {
  isSupabaseConfigured, listRecords, listRecordsCached, getBranches, getCachedBranches,
  invalidateWorkspaceCache, updateRecord, manageUser, rpc
} from './supabase.js';
import { exportRowsCsv, exportRowsPdf, ReportsCenter } from './reports.jsx';
import { TimetableWorkspace } from './timetable-workspace.jsx';
import { CourseModulesWorkspace } from './course-modules.jsx';
import { AttendanceWorkspace } from './attendance-workspace.jsx';
import { formatDateTime, formatRole, formatCurrency, todayISO } from './utils/format.js';
import {
  MODULES, COLUMNS, PAGE_ACTIONS, EMPTY_LOOKUPS, LOOKUP_SPECS, PAGE_LOOKUPS, FORM_LOOKUPS,
  buildRecordsFilter, mapRows, recordKey
} from './modules/moduleConfig.js';
import { FORM_DEFS } from './modules/formDefs.js';
import { DocumentsWorkspace, StaticSystemPage } from './modules/DocumentsWorkspace.jsx';
import { UserCsvImportPanel } from './modules/UserCsvImportPanel.jsx';
import { DynamicCreateForm } from './modules/DynamicCreateForm.jsx';
import { RecordProfileModal } from './modules/RecordProfileModal.jsx';

const tableViewCache = new Map();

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

export function ManagementWorkspace(props) {
  const { page, branch, session, profile, go, onDataChange } = props;
  const activeRole = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');
  if (page === 'Timetable') return <TimetableWorkspace branch={branch} session={session} profile={profile} />;
  if (page === 'Attendance' && activeRole === 'teacher') return <AttendanceWorkspace branch={branch} session={session} profile={profile} />;
  if (page === 'Course Modules') return <CourseModulesWorkspace branch={branch} session={session} profile={profile} />;
  if (page === 'Reports Center') return <ReportsCenter branch={branch} session={session} profile={profile} />;
  if (page === 'Documents') return <DocumentsWorkspace branch={branch} session={session} profile={profile} go={go} onDataChange={onDataChange} />;
  if (page === 'Settings' || page === 'Help & Support') return <StaticSystemPage page={page} branch={branch} profile={profile} go={go} />;
  return <ManagementTableWorkspace {...props} />;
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
  const [formError, setFormError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [pageIndex, setPageIndex] = useState(0);
  const [profileModal, setProfileModal] = useState(null);
  const [notice, setNotice] = useState(null);
  const PAGE_SIZE = 20;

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

      const [branches, extraLookups, directData] = await Promise.all([
        getBranches(activeSession),
        fetchLookupKeys(lookupKeys, activeSession, forceFresh),
        canFetchRecordsImmediately
          ? listRecords(recordsTable, activeSession, {
              select: recordsSelect,
              filters: buildRecordsFilter(knownBranchId, recordsTable, page),
              order: recordsOrder,
              limit: 500
            })
          : null
      ]);

      if (seq !== loadSeqRef.current) return;

      const resolvedBranchId = branches.find(x => x.name === branch)?.id || '';
      const data = canFetchRecordsImmediately && resolvedBranchId === knownBranchId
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
    setFormError('');
    setActiveFormKey('');
    setShowUserImport(false);
    setProfileModal(null);
    setStatusFilter('all');
    setPageIndex(0);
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
    setFormError('');
    if (activeFormKey === key && !record) {
      setActiveFormKey('');
      setEditingRecord(null);
      return;
    }
    ensureFormLookups(key);
    setEditingRecord(record);
    const initialValues = record ? { ...FORM_DEFS[key].defaults(ctx), ...record } : FORM_DEFS[key].defaults(ctx);
    if (record && key === 'Edit Account') {
      const accountProfile = record.profiles || ctx.profiles.find(p => p.id === record.user_id);
      initialValues.full_name = accountProfile?.full_name || record.full_name || '';
      initialValues.email = accountProfile?.email || '';
      initialValues.branch_id = record.branch_id || '';
    }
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
      const toLocalDateTime = value => {
        if (!value) return '';
        const date = new Date(value);
        return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      };
      initialValues.starts_at = toLocalDateTime(record.starts_at);
      initialValues.ends_at = toLocalDateTime(record.ends_at);
    }
    setFormValues(initialValues);
    setActiveFormKey(key);
  };

  const handleFormSubmit = async fields => {
    const def = FORM_DEFS[activeFormKey];
    if (!def) return;
    setFormError('');
    const missing = fields.find(f => f.required && !String(formValues[f.name] ?? '').trim());
    if (missing) {
      setFormError(`${missing.label} is required.`);
      return;
    }
    setSaving(true);
    try {
      const successText = editingRecord && def.updateData
        ? await def.updateData(formValues, ctx, editingRecord)
        : await def.submitData(formValues, ctx);
      setFormError('');
      setActiveFormKey('');
      setEditingRecord(null);
      tableViewCache.clear();
      await load(true);
      onDataChange?.();
      setNotice({ tone: 'success', text: successText });
    } catch (e) {
      setFormError(e.message || 'Unable to save record.');
    } finally {
      setSaving(false);
    }
  };

  const cols = COLUMNS[page] || COLUMNS['Users & Roles'];
  const statusOptions = useMemo(() => {
    const seen = new Set();
    rows.forEach(cells => {
      const val = String(cells?.[cells.length - 1] ?? '').trim();
      if (val && val !== '—') seen.add(val);
    });
    return [...seen].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  useEffect(() => {
    setPageIndex(0);
  }, [query, statusFilter]);

  const rowEntries = useMemo(
    () =>
      rows
        .map((cells, idx) => ({ cells, raw: rawRecords[idx] }))
        .filter(entry => {
          const matchesQuery = entry.cells.join(' ').toLowerCase().includes((query || '').toLowerCase());
          const statusVal = String(entry.cells?.[entry.cells.length - 1] ?? '').trim();
          const matchesStatus = statusFilter === 'all' || statusVal.toLowerCase() === statusFilter.toLowerCase();
          return matchesQuery && matchesStatus;
        }),
    [rows, rawRecords, query, statusFilter]
  );
  const visible = useMemo(() => rowEntries.map(e => e.cells), [rowEntries]);
  const totalPages = Math.max(1, Math.ceil(rowEntries.length / PAGE_SIZE));
  const safePageIndex = Math.min(pageIndex, totalPages - 1);
  const pagedEntries = useMemo(
    () => rowEntries.slice(safePageIndex * PAGE_SIZE, (safePageIndex + 1) * PAGE_SIZE),
    [rowEntries, safePageIndex]
  );
  const rangeStart = rowEntries.length ? safePageIndex * PAGE_SIZE + 1 : 0;
  const rangeEnd = Math.min(rowEntries.length, (safePageIndex + 1) * PAGE_SIZE);

  const getRowActions = (raw, cells) => {
    if (!raw?.id) return [];
    const actions = [];
    if (page === 'Managers' && ctx.isDirector && raw.user_id !== ctx.userId) {
      actions.push({ label: 'Edit details', tone: '', form: 'Edit Account' });
      actions.push({ label: 'Reset password', tone: '', form: 'Reset Password' });
      actions.push({ label: 'Delete account', tone: 'reject', accountAction: 'delete' });
      return actions;
    }
    if (page === 'Students') actions.push({ label: 'Profile', tone: '', profileMode: 'student' });
    if (page !== 'Students' && page !== 'Teachers') actions.push({ label: 'View', tone: '', profileMode: 'record', cells });
    if (page === 'Students' && ctx.canManageStudents) actions.push({ label: 'Edit', tone: '', form: 'Students' });
    if (page === 'Students' && ctx.isDirector && raw.user_id) actions.push({ label: 'Edit account', tone: '', form: 'Edit Account' });
    if (page === 'Teachers') actions.push({ label: 'Profile', tone: '', profileMode: 'teacher' });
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
        { label: 'Approve & apply', tone: 'approve', rpc: 'review_attendance_correction', rpcArgs: { p_request_id: raw.id, p_decision: 'approved' }, msg: 'Attendance correction approved and applied.' },
        { label: 'Reject', tone: 'reject', rpc: 'review_attendance_correction', rpcArgs: { p_request_id: raw.id, p_decision: 'rejected' }, msg: 'Attendance correction rejected.' }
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

  const hasRowActions = rowEntries.some(e => getRowActions(e.raw, e.cells).length > 0);

  const handleRowAction = async (raw, act) => {
    if (act.accountAction) {
      const key = String(recordKey(raw)) + ':' + act.label;
      const confirmation = act.accountAction === 'delete'
        ? window.confirm('Permanently delete the account for ' + (raw.profiles?.full_name || raw.user_id) + '? Accounts with retained academic/financial history cannot be deleted.')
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
      await exportRowsPdf({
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
    if (act.profileMode) {
      setProfileModal({ mode: act.profileMode, record: raw, cells: act.cells });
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
      if (page === 'Notifications') window.dispatchEvent(new Event('erp-notifications-refresh'));
      setNotice({ tone: 'success', text: act.msg });
    } catch (e) {
      setNotice({ tone: 'warn', text: e.message || 'Unable to update record.' });
    } finally {
      setRowBusyKey('');
    }
  };

  const handleExport = async format => {
    if (!visible.length) {
      setNotice({ tone: 'warn', text: 'No records in the current view to export.' });
      return;
    }
    const slug = `${page}-${branch}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const filename = `${slug}-${todayISO()}.${format}`;
    if (format === 'pdf') {
      await exportRowsPdf({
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

      {profileModal && (
        <RecordProfileModal
          mode={profileModal.mode}
          record={profileModal.record}
          cells={profileModal.cells}
          columns={cols}
          title={page}
          ctx={ctx}
          onClose={() => setProfileModal(null)}
          onNavigate={go}
          onEdit={rec => toggleForm(profileModal.mode === 'student' ? 'Students' : 'Teachers', rec)}
        />
      )}

      {(page === 'Fees & Payments' || page === 'Financial Reports') && rawRecords.length > 0 && (() => {
        const today = todayISO();
        const collectedRows = rawRecords.filter(r => !r.reversal_of && r.receipt_number);
        const collected = collectedRows.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const todayCollected = collectedRows
          .filter(r => String(r.paid_at || '').slice(0, 10) === today)
          .reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const reversals = rawRecords.filter(r => Boolean(r.reversal_of)).reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const net = collected - reversals;
        const accounts = lookups.feeAccounts || [];
        const overdueAccounts = accounts.filter(f => f.due_date && f.due_date < today);
        const pendingTotal = Math.max(0, accounts.reduce((s, f) => s + (Number(f.amount_due) || 0), 0) - net);
        return (
          <div className="erp-finance-strip">
            <div className="erp-finance-card accent"><span>Today’s collection</span><b>{formatCurrency(todayCollected)}</b></div>
            <div className="erp-finance-card"><span>Net collected ({collectedRows.length} paid)</span><b>{formatCurrency(net)}</b></div>
            <div className="erp-finance-card"><span>Pending balance</span><b>{formatCurrency(pendingTotal)}</b></div>
            <div className="erp-finance-card warn"><span>Overdue due-dates</span><b>{overdueAccounts.length} accounts</b></div>
          </div>
        );
      })()}

      {activeFormKey && FORM_DEFS[activeFormKey] && (
        <DynamicCreateForm
          def={FORM_DEFS[activeFormKey]}
          values={formValues}
          setValues={setFormValues}
          ctx={ctx}
          saving={saving}
          errorText={formError}
          onSubmit={handleFormSubmit}
          onClose={() => { setActiveFormKey(''); setEditingRecord(null); setFormError(''); }}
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
            {statusOptions.length > 1 && (
              <select
                className="table-filter-select"
                aria-label="Filter by status"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                {statusOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            )}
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
              {pagedEntries.map((entry, i) => {
                const r = entry.cells;
                const actions = hasRowActions ? getRowActions(entry.raw, r) : [];
                return (
                  <tr key={entry.raw?.id || i}>
                    {r.map((v, j) => {
                      const text = String(v ?? '—');
                      const statusTone = /inactive|rejected|absent|ended|reversal|cancelled|suspended|overdue/i.test(text)
                        ? 'danger'
                        : (/pending|unread|draft|leave|late|waiting/i.test(text) ? 'pending' : 'active');
                      return (
                        <td key={j}>
                          {j === 0 ? (
                            <span className="id-cell">{text}</span>
                          ) : j === r.length - 1 ? (
                            <span className={`status ${statusTone}`}>
                              {text}
                            </span>
                          ) : (
                            <b>{text}</b>
                          )}
                        </td>
                      );
                    })}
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
          <span>Showing {rangeStart}–{rangeEnd} of {visible.length} records</span>
          {totalPages > 1 ? (
            <div className="table-pagination">
              <button
                type="button"
                className="secondary small"
                disabled={safePageIndex <= 0}
                onClick={() => setPageIndex(p => Math.max(0, p - 1))}
              >
                Previous
              </button>
              <span>Page {safePageIndex + 1} of {totalPages}</span>
              <button
                type="button"
                className="secondary small"
                disabled={safePageIndex >= totalPages - 1}
                onClick={() => setPageIndex(p => Math.min(totalPages - 1, p + 1))}
              >
                Next
              </button>
            </div>
          ) : (
            <span>Records are loaded from the authenticated database.</span>
          )}
        </div>
      </section>
    </>
  );
}
