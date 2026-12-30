import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard, GraduationCap, Users, CalendarDays, Wallet,
  ClipboardCheck, BookOpen, Clock3, AlertCircle, RefreshCw, Bell, CheckCircle2, FileText
} from 'lucide-react';
import { listRecords } from './supabase.js';
import { formatDate, formatRole } from './utils/format.js';

const roleCopy = {
  director: { eyebrow: 'DIRECTOR OVERVIEW', description: 'Manage both institutions, teams, academic operations and financial performance.', items: [['Institutions','Branches','Manage Good Shepherd and Victorian Academy'],['People & access','Users & Roles','Create accounts and assign secure roles'],['Academic operations','Students','Monitor enrolment, classes and results'],['Finance & oversight','Financial Reports','Review consolidated institutional finance']] },
  branch_manager: { eyebrow: 'MANAGER WORKSPACE', description: 'Manage your assigned institution, staff, classes, attendance and approvals.', items: [['Student administration','Students','Register and maintain student records'],['Teaching team','Teachers','Manage branch teaching staff'],['Academic schedule','Timetable','Coordinate classes and teaching schedules'],['Class delivery','Class Delivery','Review submitted lessons and approve payroll records'],['Approvals','Approvals','Review attendance corrections and requests']] },
  accountant: { eyebrow: 'FINANCE WORKSPACE', description: 'Work with financial records for your assigned institution only.', items: [['Fee collection','Fees & Payments','Record student payments and receipts'],['Fee structures','Fee Structures','Manage institutional fee tariffs'],['Financial oversight','Financial Reports','Review collections and outstanding balances'],['Report exports','Reports Center','Generate fee & arrears reports in PDF or CSV']] },
  teacher: { eyebrow: 'TEACHER WORKSPACE', description: 'Access your assigned classes, timetable, attendance and examination work.', items: [['My schedule','Timetable','View assigned classes and lessons'],['Class register','Attendance','Submit attendance and request corrections'],['Assessment','Examinations','Enter and review examination marks'],['My class records','Class Delivery','Submit completed lessons for manager approval'],['My earnings','Teacher Payroll','View your own salary statements']] },
  student: { eyebrow: 'STUDENT PORTAL', description: 'View your timetable, attendance, published results and fee information.', items: [['My timetable','Timetable','View published lessons'],['Course materials','Course Modules','Access subject notes and files'],['My attendance','Attendance','Review your attendance record'],['My results','Examinations','View published examination results'],['My fees','Fees & Payments','Review fee account information']] },
  parent: { eyebrow: 'PARENT PORTAL', description: 'Keep track of linked students’ schedules, attendance, results and fees.', items: [['Children','Students','View linked student profiles'],['Timetables','Timetable','View published class schedules'],['Attendance','Attendance','Follow attendance records'],['Results','Examinations','Review published examination results'],['Announcements','Notifications','Read institution notices & alerts']] }
};

const emptyData = {
  students: [], teachers: [], classes: [], timetable: [], corrections: [],
  classRecords: [], approvals: [], payments: [], feeAccounts: [], attendance: [],
  marks: [], salary: [], familyLinks: [], notifications: []
};
const money = value => 'LKR ' + (Number(value) || 0).toLocaleString('en-LK', { maximumFractionDigits: 2 });
const todayKey = value => (value ? new Date(value).toLocaleDateString('en-CA') : '');
const today = todayKey(new Date());

function Metric({ icon: Icon, label, value, note, tone = 'blue' }) {
  return (
    <article className="stat-card">
      <div className="stat-top"><span>{label}</span><span className={`stat-icon ${tone}`}><Icon size={18} /></span></div>
      <div className="stat-value">{value}</div>
      <div className="stat-foot"><small>{note}</small></div>
    </article>
  );
}

const ROLE_QUERY_DEFS = {
  notifications: ['notifications', 'id,title,body,read_at,created_at', 'created_at.desc'],
  students: ['students', 'id,branch_id,status,full_name,student_number', 'created_at.desc'],
  teachers: ['teachers', 'id,branch_id,employment_status', 'created_at.desc'],
  classes: ['classes', 'id,branch_id,is_active,name', 'created_at.desc'],
  timetable: ['timetable_entries', 'id,branch_id,class_id,subject,starts_at,ends_at,classroom,status', 'starts_at.asc'],
  corrections: ['attendance_correction_requests', 'id,status,created_at', 'created_at.desc'],
  classRecords: ['teacher_class_records', 'id,status,class_date', 'class_date.desc'],
  approvals: ['approval_requests', 'id,status,request_type', 'created_at.desc'],
  payments: ['payments', 'id,amount,paid_at,reversal_of,receipt_number,payment_method', 'paid_at.desc'],
  feeAccounts: ['student_fee_accounts', 'id,amount_due,due_date,description', 'created_at.desc'],
  attendance: ['attendance_records', 'id,status,attendance_date,subject', 'submitted_at.desc'],
  marks: ['examination_marks', 'id,marks,maximum_marks,published_at,subject', 'created_at.desc'],
  salary: ['salary_statements', 'id,gross_amount,status,period_start,period_end', 'created_at.desc'],
  familyLinks: ['parent_student_links', 'student_id,relationship,is_verified', 'created_at.desc']
};

const ROLE_QUERY_KEYS = {
  branch_manager: ['students', 'teachers', 'classes', 'timetable', 'corrections', 'classRecords', 'approvals'],
  accountant: ['notifications', 'payments', 'feeAccounts'],
  teacher: ['timetable', 'attendance', 'classRecords', 'salary', 'notifications'],
  student: ['students', 'timetable', 'attendance', 'marks', 'feeAccounts', 'notifications'],
  parent: ['students', 'familyLinks', 'timetable', 'attendance', 'marks', 'feeAccounts', 'notifications']
};

export function RoleDashboard({ profile, go, branch, session }) {
  const role = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');
  const config = roleCopy[role] || roleCopy.student;
  const [data, setData] = useState(emptyData);
  const [loading, setLoading] = useState(Boolean(session));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (!session?.access_token || role === 'director') { setLoading(false); return () => { active = false; }; }
    setLoading(true);
    setError('');
    const keys = ROLE_QUERY_KEYS[role] || ROLE_QUERY_KEYS.student;
    Promise.all(
      keys.map(async key => {
        const [table, select, order] = ROLE_QUERY_DEFS[key];
        const rows = await listRecords(table, session, { select, filters: {}, order, limit: 300 }).catch(() => []);
        return [key, rows];
      })
    ).then(entries => {
      if (active) setData({ ...emptyData, ...Object.fromEntries(entries) });
    }).catch(err => { if (active) setError(err.message || 'Unable to load workspace summary.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session?.access_token, role]);

  const metrics = useMemo(() => {
    const unread = data.notifications.filter(n => !n.read_at).length;
    if (role === 'branch_manager') return [
      ['Students', data.students.length, data.students.filter(s => s.status === 'active').length + ' active', GraduationCap, 'blue'],
      ['Teaching staff', data.teachers.length, data.teachers.filter(t => t.employment_status === 'active').length + ' active', Users, 'purple'],
      ['Active classes', data.classes.filter(c => c.is_active).length, 'Across your institution', BookOpen, 'green'],
      ['Today’s lessons', data.timetable.filter(t => todayKey(t.starts_at) === today && t.status !== 'cancelled').length, 'Scheduled for today', CalendarDays, 'blue'],
      ['Pending reviews', data.corrections.filter(x => x.status === 'pending').length + data.classRecords.filter(x => x.status === 'pending_approval').length + data.approvals.filter(x => x.status === 'pending').length, 'Attendance, lessons and requests', ClipboardCheck, 'orange']
    ];
    if (role === 'accountant') {
      const collected = data.payments.reduce((s, p) => s + (p.reversal_of ? -1 : 1) * (Number(p.amount) || 0), 0);
      const billed = data.feeAccounts.reduce((s, f) => s + (Number(f.amount_due) || 0), 0);
      const pending = Math.max(0, billed - collected);
      return [
        ['Payments recorded', data.payments.length, 'Visible institution receipts', Wallet, 'blue'],
        ['Net collected', money(collected), 'Receipts less reversals', Wallet, 'green'],
        ['Fee accounts', data.feeAccounts.length, 'Student billing records', BookOpen, 'purple'],
        ['Estimated due', money(pending), `Out of ${money(billed)} billed`, ClipboardCheck, 'orange'],
        ['Unread alerts', unread, 'Finance notifications', AlertCircle, 'blue']
      ];
    }
    if (role === 'teacher') {
      const totalHours = data.timetable
        .filter(t => t.status !== 'cancelled')
        .reduce((s, t) => s + Math.max(0.5, (new Date(t.ends_at) - new Date(t.starts_at)) / 3600000 || 1), 0);
      return [
        ['My lessons', data.timetable.length, `${Math.round(totalHours * 10) / 10} total scheduled hrs`, CalendarDays, 'blue'],
        ['Today’s lessons', data.timetable.filter(t => todayKey(t.starts_at) === today && t.status !== 'cancelled').length, 'Scheduled for today', Clock3, 'purple'],
        ['Attendance records', data.attendance.length, 'Accessible class attendance', ClipboardCheck, 'green'],
        ['Lessons awaiting approval', data.classRecords.filter(x => x.status === 'pending_approval').length, 'Your submitted class records', AlertCircle, 'orange'],
        ['Salary statements', data.salary.length, 'Your payroll records', Wallet, 'blue']
      ];
    }
    const visibleStudents = role === 'parent' ? data.students : data.students.slice(0, 1);
    const publishedMarks = data.marks.filter(m => m.published_at);
    const attendancePresent = data.attendance.filter(a => a.status === 'present').length;
    return [
      [role === 'parent' ? 'Linked children' : 'My student record', role === 'parent' ? data.familyLinks.filter(x => x.is_verified).length : visibleStudents.length, role === 'parent' ? 'Verified family links' : 'Linked student profile', GraduationCap, 'blue'],
      ['Upcoming lessons', data.timetable.filter(t => t.status === 'published').length, 'Published timetable entries', CalendarDays, 'purple'],
      ['Attendance records', data.attendance.length, attendancePresent + ' marked present', ClipboardCheck, 'green'],
      ['Published results', publishedMarks.length, 'Marks released by the institution', BookOpen, 'blue'],
      ['Fee accounts', data.feeAccounts.length, unread ? `${unread} unread alerts` : 'Your accessible fee records', Wallet, 'orange']
    ];
  }, [data, role]);

  const todayLessons = useMemo(() => data.timetable
    .filter(t => todayKey(t.starts_at) === today && t.status !== 'cancelled')
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)).slice(0, 6), [data.timetable]);

  const upcomingLessons = useMemo(() => data.timetable
    .filter(t => t.status !== 'cancelled')
    .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)).slice(0, 6), [data.timetable]);

  const attendanceSummary = useMemo(() => {
    const total = data.attendance.length;
    const present = data.attendance.filter(a => a.status === 'present').length;
    const late = data.attendance.filter(a => a.status === 'late').length;
    const absent = data.attendance.filter(a => a.status === 'absent').length;
    const rate = total ? Math.round(((present + late) / total) * 100) : 0;
    return { total, present, late, absent, rate };
  }, [data.attendance]);

  const publishedResults = useMemo(
    () => data.marks.filter(m => m.published_at).slice(0, 5),
    [data.marks]
  );

  const feeSummary = useMemo(() => {
    const todayIso = new Date().toLocaleDateString('en-CA');
    const billed = data.feeAccounts.reduce((s, f) => s + (Number(f.amount_due) || 0), 0);
    const paidRows = data.payments.filter(p => !p.reversal_of);
    const reversalRows = data.payments.filter(p => Boolean(p.reversal_of));
    const grossCollected = paidRows.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const reversalsTotal = reversalRows.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const collected = grossCollected - reversalsTotal;
    const todayCollected = paidRows.filter(p => todayKey(p.paid_at) === todayIso).reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const overdueCount = data.feeAccounts.filter(f => f.due_date && f.due_date < todayIso).length;
    const pendingCount = Math.max(0, data.feeAccounts.length - overdueCount);
    const rate = billed > 0 ? Math.min(100, Math.max(0, Math.round((collected / billed) * 100))) : 0;
    const outstanding = Math.max(0, billed - collected);
    return {
      billed, collected, grossCollected, reversalsTotal, todayCollected,
      paidCount: paidRows.length, reversalCount: reversalRows.length,
      overdueCount, pendingCount, rate, outstanding
    };
  }, [data.feeAccounts, data.payments]);

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">{config.eyebrow}</div>
          <h1>Welcome, {profile?.full_name || 'User'}</h1>
          <p>{config.description}</p>
        </div>
        <button className="secondary small" onClick={() => go('Notifications')}><Bell size={15} /> Notifications</button>
      </div>
      <div className="welcome-strip compact">
        <div className="welcome-icon"><LayoutDashboard size={20} /></div>
        <div><b>{branch}</b><p>Your access is limited to the role and institution assigned to your account.</p></div>
        <span className="live-status"><i /> SECURE SESSION</span>
      </div>
      {error && <div className="notice" role="alert"><AlertCircle size={16} />{error}</div>}
      <div className="stats-grid role-metrics">
        {metrics.map(([label, value, note, Icon, tone]) => (
          <Metric key={label} label={label} value={loading ? '—' : value} note={loading ? 'Loading live records…' : note} icon={Icon} tone={tone} />
        ))}
      </div>

      {(role === 'teacher' || role === 'branch_manager') && (
        <section className="panel">
          <div className="panel-head">
            <div><h3>{todayLessons.length ? 'Today’s timetable' : 'Upcoming schedule'}</h3><p>Lessons visible to your account</p></div>
            <button className="secondary small" onClick={() => go('Timetable')}>Open timetable</button>
          </div>
          {(todayLessons.length ? todayLessons : upcomingLessons).length ? (
            <div className="info-list">
              {(todayLessons.length ? todayLessons : upcomingLessons).map(t => (
                <div key={t.id}>
                  <span>
                    <b>{t.subject}</b>
                    <small>{formatDate(t.starts_at)} · {new Date(t.starts_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} – {new Date(t.ends_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}{t.classroom ? ` · Room ${t.classroom}` : ''}</small>
                  </span>
                  <span className={`status ${t.status === 'published' ? 'active' : 'pending'}`}>
                    {t.status === 'published' ? 'Published' : 'Draft'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">No lessons are scheduled in the records visible to this account.</p>
          )}
        </section>
      )}

      {role === 'accountant' && (
        <div className="lower-grid">
          <section className="panel">
            <div className="panel-head">
              <div><h3>Daily & collection summary</h3><p>Paid, pending, overdue & net income breakdown</p></div>
              <button className="secondary small" onClick={() => go('Fees & Payments')}>Open fees</button>
            </div>
            <div className="erp-profile-kpis" style={{ marginBottom: 14 }}>
              <div><span>Today’s receipts</span><b>{money(feeSummary.todayCollected)}</b></div>
              <div><span>Paid receipts</span><b>{feeSummary.paidCount}</b></div>
              <div><span>Pending accounts</span><b>{feeSummary.pendingCount}</b></div>
              <div><span>Overdue accounts</span><b>{feeSummary.overdueCount}</b></div>
            </div>
            <div className="erp-progress-block">
              <div className="erp-profile-section-head">
                <span>Collection rate</span>
                <b>{feeSummary.rate}% collected</b>
              </div>
              <div className="erp-progress-track" aria-hidden="true"><i style={{ width: `${feeSummary.rate}%` }} /></div>
            </div>
            <div className="report-bars" style={{ marginTop: 14 }}>
              {[
                ['Gross Income', feeSummary.grossCollected, 1],
                ['Reversals / Deductions', feeSummary.reversalsTotal, 2],
                ['Outstanding Balance', feeSummary.outstanding, 3]
              ].map(([label, val, tone]) => {
                const maxVal = Math.max(1, feeSummary.grossCollected, feeSummary.reversalsTotal, feeSummary.outstanding);
                return (
                  <div className="report-bar-row" key={label}>
                    <span className="report-bar-label">{label}</span>
                    <div className="report-bar-track" aria-hidden="true">
                      <i className={`tone-${tone}`} style={{ width: `${val > 0 ? Math.max(10, Math.round((val / maxVal) * 100)) : 0}%` }} />
                    </div>
                    <b className="report-bar-val">{money(val)}</b>
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop: 14 }}>
              <button className="primary small" onClick={() => go('Reports Center')}><FileText size={14} /> Open Financial Reports (PDF/Excel)</button>
            </div>
          </section>
          <section className="panel">
            <div className="panel-head">
              <div><h3>Payment history & receipts</h3><p>Latest visible transactions and fee due status</p></div>
            </div>
            <div className="info-list">
              {data.payments.slice(0, 5).map(p => (
                <div key={p.id}>
                  <span>
                    <b>{p.receipt_number || 'Receipt'}</b>
                    <small>{formatDate(p.paid_at)} · {formatRole(p.payment_method || 'payment')}</small>
                  </span>
                  <div className="role-row-right">
                    <span className={`status ${p.reversal_of ? 'danger' : 'active'}`}>{p.reversal_of ? 'Reversal' : 'Paid'}</span>
                    <b>{money(p.amount)}</b>
                  </div>
                </div>
              ))}
              {data.feeAccounts.slice(0, 3).map(f => {
                const overdue = f.due_date && f.due_date < new Date().toLocaleDateString('en-CA');
                return (
                  <div key={f.id}>
                    <span><b>{f.description || 'Fee due'}</b><small>Due {formatDate(f.due_date)}</small></span>
                    <div className="role-row-right">
                      <span className={`status ${overdue ? 'danger' : 'pending'}`}>{overdue ? 'Overdue' : 'Pending'}</span>
                      <b>{money(f.amount_due)}</b>
                    </div>
                  </div>
                );
              })}
              {!data.payments.length && !data.feeAccounts.length && <p className="muted">No payment receipts recorded yet.</p>}
            </div>
          </section>
        </div>
      )}

      {(role === 'student' || role === 'parent') && (
        <div className="lower-grid">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>{role === 'parent' ? 'Linked children & attendance' : 'Attendance & academic summary'}</h3>
                <p>Live academic progress from visible records</p>
              </div>
              <button className="secondary small" onClick={() => go('Attendance')}>View attendance</button>
            </div>
            {role === 'parent' && data.students.length > 0 && (
              <div className="erp-chip-list" style={{ marginBottom: 14 }}>
                {data.students.map(s => (
                  <span className="erp-chip" key={s.id}>
                    <b>{s.full_name}</b>
                    <span>{s.student_number} · {formatRole(s.status)}</span>
                  </span>
                ))}
              </div>
            )}
            <div className="erp-progress-block">
              <div className="erp-profile-section-head">
                <span>Attendance rate</span>
                <b>{attendanceSummary.rate}% ({attendanceSummary.present + attendanceSummary.late}/{attendanceSummary.total || 0})</b>
              </div>
              <div className="erp-progress-track" aria-hidden="true"><i style={{ width: `${attendanceSummary.rate}%` }} /></div>
            </div>
            <div className="erp-profile-kpis" style={{ marginTop: 12 }}>
              <div><span>Present</span><b>{attendanceSummary.present}</b></div>
              <div><span>Late</span><b>{attendanceSummary.late}</b></div>
              <div><span>Absent</span><b>{attendanceSummary.absent}</b></div>
              <div><span>Fee balance</span><b>{money(feeSummary.billed)}</b></div>
            </div>
            {data.feeAccounts.length > 0 && (
              <div className="info-list" style={{ marginTop: 12 }}>
                {data.feeAccounts.slice(0, 3).map(f => {
                  const overdue = f.due_date && f.due_date < new Date().toLocaleDateString('en-CA');
                  return (
                    <div key={f.id}>
                      <span><b>{f.description || 'School fee'}</b><small>Due {formatDate(f.due_date)}</small></span>
                      <div className="role-row-right">
                        <span className={`status ${overdue ? 'danger' : 'pending'}`}>{overdue ? 'Overdue' : 'Due'}</span>
                        <b>{money(f.amount_due)}</b>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div><h3>Results & announcements</h3><p>Published examination marks and latest notices</p></div>
              <button className="secondary small" onClick={() => go('Examinations')}>View results</button>
            </div>
            <div className="info-list">
              {publishedResults.map(m => {
                const pct = m.maximum_marks ? Math.round((Number(m.marks) / Number(m.maximum_marks)) * 100) : 0;
                return (
                  <div key={m.id}>
                    <span><b>{m.subject || 'Examination'}</b><small>Published {formatDate(m.published_at)}</small></span>
                    <div className="role-row-right">
                      <span className="status active">{pct}%</span>
                      <b>{m.marks} / {m.maximum_marks}</b>
                    </div>
                  </div>
                );
              })}
              {data.notifications.slice(0, 3).map(n => (
                <div key={n.id}>
                  <span><b>{n.title || 'Announcement'}</b><small>{n.body || formatDate(n.created_at)}</small></span>
                  <span className={`status ${n.read_at ? 'active' : 'pending'}`}>{n.read_at ? 'Read' : 'New'}</span>
                </div>
              ))}
              {!publishedResults.length && !data.notifications.length && (
                <p className="muted">No published examination results or announcements yet.</p>
              )}
            </div>
          </section>
        </div>
      )}

      <section className="panel">
        <div className="panel-head"><div><h3>Your workspace</h3><p>Choose a module available to your account.</p></div></div>
        <div className="role-quicklinks">
          {config.items.map(([label, targetPage, desc]) => (
            <button className="role-quicklink" key={label + ':' + targetPage} onClick={() => go(targetPage)}>
              <span>{label}</span><b>{targetPage}</b><small>{desc}</small>
            </button>
          ))}
        </div>
      </section>
      {loading && <p className="muted"><RefreshCw size={14} /> Loading your live workspace…</p>}
    </>
  );
}
