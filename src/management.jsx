import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus, Search, Download, CheckCircle2, AlertCircle, FileSpreadsheet,
  X, RefreshCw, ShieldCheck, Settings, CircleHelp, UserPlus
} from 'lucide-react';
import {
  isSupabaseConfigured, listRecords, getBranches, insertRecord, inviteUser
} from './supabase.js';

const MODULES = {
  'Students': { title: 'Student directory', desc: 'Student registrations and branch-linked records.', table: 'students', select: 'id,student_number,full_name,branch_id,division_id,status,created_at' },
  'Teachers': { title: 'Teacher directory', desc: 'Staff profiles and employment details.', table: 'teachers' },
  'Courses & Divisions': { title: 'Courses & divisions', desc: 'Programmes, divisions and course ownership.', table: 'courses' },
  'Examinations': { title: 'Examinations & marks', desc: 'Examination schedules and academic results.', table: 'examinations' },
  'Fees & Payments': { title: 'Fees & payments', desc: 'Fee structures, student balances and payment receipts.', table: 'payments' },
  'Timetable': { title: 'Timetable planner', desc: 'Class schedules and teaching assignments.', table: 'timetable_entries' },
  'Attendance': { title: 'Attendance register', desc: 'Submitted attendance and correction workflows.', table: 'attendance_records' },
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
  'Fees & Payments': ['Receipt / Fee', 'Student ID', 'Description / Branch', 'Amount', 'Due / Method'],
  'Timetable': ['Subject', 'Class ID', 'Teacher ID', 'Starts', 'Ends'],
  'Attendance': ['Student ID', 'Class ID', 'Date', 'Status', 'Marked by'],
  'Teacher Payroll': ['Teacher ID', 'Period', 'Completed classes', 'Gross amount', 'Status'],
  'Financial Reports': ['Receipt', 'Student ID', 'Branch', 'Amount', 'Paid at'],
  'Approvals': ['Request type', 'Branch', 'Requested by', 'Submitted', 'Status'],
  'Notifications': ['Title', 'Message', 'Recipient', 'Created', 'Read'],
  'Audit Trail': ['Action', 'Table', 'Record', 'Actor', 'Created'],
  'Users & Roles': ['User', 'Email', 'Branch', 'Role', 'Status'],
  'Branches': ['Code', 'Institution', 'Status', 'Created']
};

const INVITE_ROLES = [
  ['branch_manager', 'Branch Manager'],
  ['accountant', 'Accountant (Good Shepherd)'],
  ['teacher', 'Teacher'],
  ['student', 'Student'],
  ['parent', 'Parent']
];

function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatRole(role) {
  return String(role || '—').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function mapRows(page, records, branches, divisions) {
  const branchNames = Object.fromEntries(branches.map(b => [b.id, b.name]));
  const divisionNames = Object.fromEntries(divisions.map(d => [d.id, d.name]));
  return records.map(r => {
    const branchName = branchNames[r.branch_id] || '—';
    const divisionName = divisionNames[r.division_id] || '—';
    if (page === 'Students') return [r.student_number, r.full_name, branchName, divisionName, formatRole(r.status)];
    if (page === 'Teachers') return [r.employee_number, r.user_id, branchName, r.qualifications || '—', formatRole(r.employment_status)];
    if (page === 'Courses & Divisions') return [r.course_code || '—', r.name, branchName, divisionName, r.is_active ? 'Active' : 'Inactive'];
    if (page === 'Examinations') return [r.name, branchName, divisionName, formatDate(r.exam_date), formatRole(r.status)];
    if (page === 'Fees & Payments' && !r.receipt_number) return [r.id, r.student_id, r.description, 'Rs. ' + r.amount_due, formatDate(r.due_date)];
    if (page === 'Fees & Payments') return [r.receipt_number, r.student_id, branchName, 'Rs. ' + r.amount, formatRole(r.payment_method)];
    if (page === 'Financial Reports') return [r.receipt_number, r.student_id, branchName, 'Rs. ' + r.amount, formatDate(r.paid_at)];
    if (page === 'Timetable') return [r.subject, r.class_id, r.teacher_id, formatDate(r.starts_at), formatDate(r.ends_at)];
    if (page === 'Attendance') return [r.student_id, r.class_id, formatDate(r.attendance_date), formatRole(r.status), r.marked_by];
    if (page === 'Teacher Payroll') return [r.teacher_id, `${r.period_start} – ${r.period_end}`, r.completed_classes, 'Rs. ' + r.gross_amount, formatRole(r.status)];
    if (page === 'Approvals') return [formatRole(r.request_type), branchName, r.requested_by, formatDate(r.created_at), formatRole(r.status)];
    if (page === 'Notifications') return [r.title, r.body, r.recipient_user_id, formatDate(r.created_at), r.read_at ? 'Read' : 'Unread'];
    if (page === 'Audit Trail') return [r.action, r.table_name, r.record_id || '—', r.actor_user_id || '—', formatDate(r.created_at)];
    if (page === 'Users & Roles') {
      return [
        r.profiles?.full_name || r.user_id,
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

export function ManagementWorkspace({ page, branch, query, setQuery, session, profile, go, onDataChange }) {
  if (page === 'Documents' || page === 'Settings' || page === 'Help & Support') {
    return <StaticSystemPage page={page} branch={branch} profile={profile} go={go} />;
  }

  const meta = MODULES[page] || MODULES['Users & Roles'];
  const accountRole = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');
  const isFamilyFeeView = page === 'Fees & Payments' && (accountRole === 'student' || accountRole === 'parent');
  const recordsTable = isFamilyFeeView ? 'student_fee_accounts' : meta.table;
  const recordsSelect = isFamilyFeeView ? '*' : (meta.select || '*');

  const [rows, setRows] = useState([]);
  const [branches, setBranches] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [draft, setDraft] = useState({ student_number: '', full_name: '', branch_id: '', division_id: '', status: 'active' });
  const [inviteDraft, setInviteDraft] = useState({ full_name: '', email: '', branch_id: '', role: 'branch_manager' });
  const [notice, setNotice] = useState(null);

  const isDirector = profile?.system_role === 'director';
  const memberships = profile?.memberships || [];
  const canAddStudent = isDirector || memberships.some(
    m => m.role === 'branch_manager' && (branch === 'All branches' || branches.find(b => b.id === m.branch_id)?.name === branch)
  );
  const isStudentPage = page === 'Students';
  const isUsersPage = page === 'Users & Roles';

  const load = useCallback(async () => {
    if (!session || !isSupabaseConfigured) return;
    setLoading(true);
    setError('');
    try {
      const [branchList, divisionList] = await Promise.all([
        getBranches(session),
        listRecords('divisions', session, { select: 'id,branch_id,code,name', order: 'name.asc', limit: 50 }).catch(() => [])
      ]);
      setBranches(branchList);
      setDivisions(divisionList);
      const selected = branchList.find(x => x.name === branch);
      const filters = {};
      if (selected && recordsTable !== 'branches' && recordsTable !== 'notifications') {
        filters.branch_id = 'eq.' + selected.id;
      }
      const data = await listRecords(recordsTable, session, {
        select: recordsSelect,
        filters,
        order: 'created_at.desc',
        limit: 500
      });
      setRows(mapRows(page, data, branchList, divisionList));
    } catch (e) {
      setError(e.message || 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  }, [page, branch, recordsTable, recordsSelect, session]);

  useEffect(() => {
    setNotice(null);
    setShowStudentForm(false);
    setShowInviteForm(false);
    load();
  }, [load]);

  const cols = COLUMNS[page] || COLUMNS['Users & Roles'];
  const visible = useMemo(
    () => rows.filter(r => r.join(' ').toLowerCase().includes((query || '').toLowerCase())),
    [rows, query]
  );

  const branchDivisions = useMemo(
    () => divisions.filter(d => d.branch_id === draft.branch_id),
    [divisions, draft.branch_id]
  );

  const addStudent = async () => {
    if (!draft.student_number.trim() || !draft.full_name.trim() || !draft.branch_id) {
      setNotice({ tone: 'warn', text: 'Student number, full name and institution are required.' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        student_number: draft.student_number.trim(),
        full_name: draft.full_name.trim(),
        branch_id: draft.branch_id,
        status: draft.status,
        created_by: session.user.id,
        ...(draft.division_id ? { division_id: draft.division_id } : {})
      };
      await insertRecord('students', payload, session);
      setShowStudentForm(false);
      setDraft({ student_number: '', full_name: '', branch_id: '', division_id: '', status: 'active' });
      setNotice({ tone: 'success', text: 'Student record saved to Supabase.' });
      await load();
      onDataChange?.();
    } catch (e) {
      setNotice({ tone: 'warn', text: e.message || 'Unable to save student.' });
    } finally {
      setSaving(false);
    }
  };

  const sendInvite = async () => {
    if (!inviteDraft.full_name.trim() || !inviteDraft.email.trim() || !inviteDraft.branch_id) {
      setNotice({ tone: 'warn', text: 'Full name, email and institution are required.' });
      return;
    }
    setSaving(true);
    try {
      const res = await inviteUser({
        full_name: inviteDraft.full_name.trim(),
        email: inviteDraft.email.trim(),
        branch_id: inviteDraft.branch_id,
        role: inviteDraft.role
      }, session);
      setShowInviteForm(false);
      setInviteDraft({ full_name: '', email: '', branch_id: '', role: 'branch_manager' });
      setNotice({
        tone: 'success',
        text: `Invitation sent to ${res?.email || inviteDraft.email}. The user must accept the email invitation and set a password before signing in.`
      });
      await load();
    } catch (e) {
      setNotice({ tone: 'warn', text: e.message || 'Unable to send user invitation. Ensure the invite-user Edge Function is deployed.' });
    } finally {
      setSaving(false);
    }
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
          <button
            className="secondary"
            onClick={() => setNotice({ tone: 'warn', text: 'CSV/PDF export will be enabled once reporting templates are configured.' })}
          >
            <Download size={16} /> Export
          </button>
          {isStudentPage && canAddStudent && (
            <button className="primary" onClick={() => setShowStudentForm(v => !v)}>
              <Plus size={17} /> Register student
            </button>
          )}
          {isUsersPage && isDirector && (
            <button className="primary" onClick={() => setShowInviteForm(v => !v)}>
              <UserPlus size={17} /> Invite user
            </button>
          )}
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

      {showStudentForm && isStudentPage && (
        <section className="panel" style={{ marginBottom: 15 }}>
          <div className="panel-head">
            <div>
              <h3>Register student</h3>
              <p>New student registration is saved directly to the selected institution.</p>
            </div>
            <button className="more-btn" onClick={() => setShowStudentForm(false)}><X /></button>
          </div>
          <div className="management-form">
            <label>
              Student number
              <input
                value={draft.student_number}
                onChange={e => setDraft(v => ({ ...v, student_number: e.target.value }))}
                placeholder="e.g. GS-2026-001"
              />
            </label>
            <label>
              Full name
              <input
                value={draft.full_name}
                onChange={e => setDraft(v => ({ ...v, full_name: e.target.value }))}
                placeholder="Student full name"
              />
            </label>
            <label>
              Institution
              <select
                value={draft.branch_id}
                onChange={e => setDraft(v => ({ ...v, branch_id: e.target.value, division_id: '' }))}
              >
                <option value="">Select institution</option>
                {branches
                  .filter(b => isDirector || memberships.some(m => m.branch_id === b.id && m.role === 'branch_manager'))
                  .map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            {branchDivisions.length > 0 && (
              <label>
                Division
                <select
                  value={draft.division_id}
                  onChange={e => setDraft(v => ({ ...v, division_id: e.target.value }))}
                >
                  <option value="">Select division</option>
                  {branchDivisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            )}
            <label>
              Status
              <select value={draft.status} onChange={e => setDraft(v => ({ ...v, status: e.target.value }))}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            <button className="primary" disabled={saving} onClick={addStudent}>
              {saving ? 'Saving…' : 'Save registration'} <CheckCircle2 size={15} />
            </button>
          </div>
        </section>
      )}

      {showInviteForm && isUsersPage && isDirector && (
        <section className="panel" style={{ marginBottom: 15 }}>
          <div className="panel-head">
            <div>
              <h3>Create an individual account</h3>
              <p>Send a secure sign-in invitation and assign one institution and role.</p>
            </div>
            <button className="more-btn" onClick={() => setShowInviteForm(false)}><X /></button>
          </div>
          <div className="management-form">
            <label>
              Full name
              <input
                value={inviteDraft.full_name}
                onChange={e => setInviteDraft(v => ({ ...v, full_name: e.target.value }))}
                placeholder="Staff or user full name"
              />
            </label>
            <label>
              Email address
              <input
                type="email"
                value={inviteDraft.email}
                onChange={e => setInviteDraft(v => ({ ...v, email: e.target.value }))}
                placeholder="name@example.com"
              />
            </label>
            <label>
              Institution
              <select
                value={inviteDraft.branch_id}
                onChange={e => setInviteDraft(v => ({ ...v, branch_id: e.target.value }))}
              >
                <option value="">Select institution</option>
                {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label>
              Account role
              <select
                value={inviteDraft.role}
                onChange={e => setInviteDraft(v => ({ ...v, role: e.target.value }))}
              >
                {INVITE_ROLES.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
              </select>
            </label>
            <button className="primary" disabled={saving} onClick={sendInvite}>
              {saving ? 'Sending invitation…' : 'Create account & send invitation'} <UserPlus size={15} />
            </button>
          </div>
        </section>
      )}

      <section className="panel table-panel">
        <div className="table-toolbar">
          <div>
            <h3>{isStudentPage ? 'Student records' : meta.title}</h3>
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
                        <span className={'status ' + (/pending|inactive|unread|draft|rejected/i.test(String(v)) ? 'pending' : 'active')}>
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
