import React, { useEffect, useMemo, useState } from 'react';
import { LayoutDashboard, GraduationCap, Users, CalendarDays, ShieldCheck, Wallet, ClipboardCheck, BookOpen, Clock3, AlertCircle, RefreshCw } from 'lucide-react';
import { listRecords } from './supabase.js';

const roleCopy = {
  director: { eyebrow: 'DIRECTOR OVERVIEW', description: 'Manage both institutions, teams, academic operations and financial performance.', items: [['Institutions','Branches','Manage Good Shepherd and Victorian Academy'],['People & access','Users & Roles','Create accounts and assign secure roles'],['Academic operations','Students','Monitor enrolment, classes and results'],['Finance & oversight','Financial Reports','Review consolidated institutional finance']] },
  branch_manager: { eyebrow: 'MANAGER WORKSPACE', description: 'Manage your assigned institution, staff, classes, attendance and approvals.', items: [['Student administration','Students','Register and maintain student records'],['Teaching team','Teachers','Manage branch teaching staff'],['Academic schedule','Timetable','Coordinate classes and teaching schedules'],['Class delivery','Class Delivery','Review submitted lessons and approve payroll records'],['Approvals','Approvals','Review attendance corrections and requests']] },
  accountant: { eyebrow: 'FINANCE WORKSPACE', description: 'Work with financial records for your assigned institution only.', items: [['Fee collection','Fees & Payments','Record student payments and receipts'],['Financial oversight','Financial Reports','Review collections and outstanding balances'],['Report exports','Reports Center','Generate fee & arrears reports in PDF or CSV']] },
  teacher: { eyebrow: 'TEACHER WORKSPACE', description: 'Access your assigned classes, timetable, attendance and examination work.', items: [['My schedule','Timetable','View assigned classes and lessons'],['Class register','Attendance','Submit attendance and request corrections'],['Assessment','Examinations','Enter and review examination marks'],['My class records','Class Delivery','Submit completed lessons for manager approval'],['My earnings','Teacher Payroll','View your own salary statements']] },
  student: { eyebrow: 'STUDENT PORTAL', description: 'View your timetable, attendance, published results and fee information.', items: [['My timetable','Timetable','View published lessons'],['My attendance','Attendance','Review your attendance record'],['My results','Examinations','View published examination results'],['My fees','Fees & Payments','Review fee account information']] },
  parent: { eyebrow: 'PARENT PORTAL', description: 'Keep track of linked students’ schedules, attendance, results and fees.', items: [['Children','Students','View linked student information'],['Timetables','Timetable','View published class schedules'],['Attendance','Attendance','Follow attendance records'],['Results','Examinations','Review published examination results']] }
};

const emptyData = { students: [], teachers: [], classes: [], timetable: [], corrections: [], classRecords: [], approvals: [], payments: [], feeAccounts: [], attendance: [], marks: [], salary: [], familyLinks: [], notifications: [] };
const money = value => 'LKR ' + (Number(value) || 0).toLocaleString('en-LK', { maximumFractionDigits: 2 });
const todayKey = value => value ? new Date(value).toLocaleDateString('en-CA') : '';
const today = todayKey(new Date());

function Metric({ icon: Icon, label, value, note }) {
  return <article className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon blue"><Icon size={18}/></span></div><div className="stat-value">{value}</div><div className="stat-foot"><small>{note}</small></div></article>;
}

const ROLE_QUERY_DEFS = {
  notifications: ['notifications', 'id,read_at', 'created_at.desc'],
  students: ['students', 'id,branch_id,status,full_name,student_number', 'created_at.desc'],
  teachers: ['teachers', 'id,branch_id,employment_status', 'created_at.desc'],
  classes: ['classes', 'id,branch_id,is_active,name', 'created_at.desc'],
  timetable: ['timetable_entries', 'id,branch_id,class_id,subject,starts_at,ends_at,status', 'starts_at.asc'],
  corrections: ['attendance_correction_requests', 'id,status,created_at', 'created_at.desc'],
  classRecords: ['teacher_class_records', 'id,status,class_date', 'class_date.desc'],
  approvals: ['approval_requests', 'id,status,request_type', 'created_at.desc'],
  payments: ['payments', 'id,amount,paid_at,reversal_of,receipt_number', 'paid_at.desc'],
  feeAccounts: ['student_fee_accounts', 'id,amount_due,due_date', 'created_at.desc'],
  attendance: ['attendance_records', 'id,status,attendance_date', 'submitted_at.desc'],
  marks: ['examination_marks', 'id,marks,maximum_marks,published_at,subject', 'created_at.desc'],
  salary: ['salary_statements', 'id,gross_amount,status,period_start,period_end', 'created_at.desc'],
  familyLinks: ['parent_student_links', 'student_id,relationship,is_verified', 'created_at.desc']
};

const ROLE_QUERY_KEYS = {
  branch_manager: ['students', 'teachers', 'classes', 'timetable', 'corrections', 'classRecords', 'approvals'],
  accountant: ['notifications', 'payments', 'feeAccounts'],
  teacher: ['timetable', 'attendance', 'classRecords', 'salary'],
  student: ['students', 'timetable', 'attendance', 'marks', 'feeAccounts'],
  parent: ['students', 'familyLinks', 'timetable', 'attendance', 'marks', 'feeAccounts']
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
        const rows = await listRecords(table, session, { select, filters: {}, order, limit: 300 });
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
      ['Students',data.students.length,data.students.filter(s=>s.status==='active').length+' active',GraduationCap],
      ['Teaching staff',data.teachers.length,data.teachers.filter(t=>t.employment_status==='active').length+' active',Users],
      ['Active classes',data.classes.filter(c=>c.is_active).length,'Across your institution',BookOpen],
      ['Today’s lessons',data.timetable.filter(t=>todayKey(t.starts_at)===today&&t.status!=='cancelled').length,'Scheduled for today',CalendarDays],
      ['Pending reviews',data.corrections.filter(x=>x.status==='pending').length+data.classRecords.filter(x=>x.status==='pending_approval').length+data.approvals.filter(x=>x.status==='pending').length,'Attendance, lessons and requests',ClipboardCheck]
    ];
    if (role === 'accountant') {
      const collected=data.payments.reduce((s,p)=>s+(p.reversal_of?-1:1)*(Number(p.amount)||0),0);
      const billed=data.feeAccounts.reduce((s,f)=>s+(Number(f.amount_due)||0),0);
      return [['Payments recorded',data.payments.length,'Visible institution receipts',Wallet],['Total collected',money(collected),'Recorded payments',Wallet],['Fee accounts',data.feeAccounts.length,'Student billing records',BookOpen],['Total billed',money(billed),'Configured student dues',ClipboardCheck],['Unread alerts',unread,'Finance notifications',AlertCircle]];
    }
    if (role === 'teacher') return [
      ['My lessons',data.timetable.length,'Assigned timetable entries',CalendarDays],
      ['Today’s lessons',data.timetable.filter(t=>todayKey(t.starts_at)===today&&t.status!=='cancelled').length,'Scheduled for today',Clock3],
      ['Attendance records',data.attendance.length,'Accessible class attendance',ClipboardCheck],
      ['Lessons awaiting approval',data.classRecords.filter(x=>x.status==='pending_approval').length,'Your submitted class records',AlertCircle],
      ['Salary statements',data.salary.length,'Your payroll records',Wallet]
    ];
    const visibleStudents = role === 'parent' ? data.students : data.students.slice(0,1);
    const publishedMarks=data.marks.filter(m=>m.published_at);
    const attendancePresent=data.attendance.filter(a=>a.status==='present').length;
    return [
      [role==='parent'?'Linked children':'My student record',role==='parent'?data.familyLinks.filter(x=>x.is_verified).length:visibleStudents.length,role==='parent'?'Verified family links':'Linked student profile',GraduationCap],
      ['Upcoming lessons',data.timetable.filter(t=>t.status==='published').length,'Published timetable entries',CalendarDays],
      ['Attendance records',data.attendance.length,attendancePresent+' marked present',ClipboardCheck],
      ['Published results',publishedMarks.length,'Marks released by the institution',BookOpen],
      ['Fee accounts',data.feeAccounts.length,'Your accessible fee records',Wallet]
    ];
  }, [data, role]);

  const todayLessons = useMemo(() => data.timetable
    .filter(t => todayKey(t.starts_at)===today && t.status!=='cancelled')
    .sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at)).slice(0,4), [data.timetable]);

  return <>
    <div className="page-heading"><div><div className="eyebrow blue">{config.eyebrow}</div><h1>Welcome, {profile?.full_name||'User'}</h1><p>{config.description}</p></div><button className="secondary small" onClick={()=>go('Notifications')}><AlertCircle size={15}/> Notifications</button></div>
    <div className="welcome-strip compact"><div className="welcome-icon"><LayoutDashboard size={20}/></div><div><b>{branch}</b><p>Your access is limited to the role and institution assigned to your account.</p></div><span className="live-status"><i/> SECURE SESSION</span></div>
    {error&&<div className="notice"><AlertCircle size={16}/>{error}</div>}
    <div className="stats-grid role-metrics">{metrics.map(([label,value,note,Icon])=><Metric key={label} label={label} value={loading?'—':value} note={loading?'Loading live records…':note} icon={Icon}/>)}</div>
    {role==='teacher'||role==='branch_manager'?<section className="panel"><div className="panel-head"><div><h3>Today’s timetable</h3><p>Lessons visible to your account for today</p></div><button className="secondary small" onClick={()=>go('Timetable')}>Open timetable</button></div>{todayLessons.length?<div className="info-list">{todayLessons.map(t=><div key={t.id}><span><b>{t.subject}</b><small>{new Date(t.starts_at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})} – {new Date(t.ends_at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}</small></span><b>{t.status==='published'?'Published':'Draft'}</b></div>)}</div>:<p className="muted">No lessons are scheduled for today in the records visible to this account.</p>}</section>:null}
    {role==='accountant'?<section className="panel"><div className="panel-head"><div><h3>Finance snapshot</h3><p>Figures are calculated from records currently visible to this account.</p></div><button className="secondary small" onClick={()=>go('Fees & Payments')}>Open fees</button></div><div className="info-list"><div><span>Recent receipts</span><b>{data.payments.slice(0,5).map(p=>(p.reversal_of?'Reversal ':'')+money(p.amount)).join(' · ')||'No payments recorded'}</b></div><div><span>Outstanding estimate</span><b>{money(Math.max(0,data.feeAccounts.reduce((s,f)=>s+(Number(f.amount_due)||0),0)-data.payments.reduce((s,p)=>s+(p.reversal_of?-1:1)*(Number(p.amount)||0),0)))}</b></div></div></section>:null}
    <section className="panel"><div className="panel-head"><div><h3>Your workspace</h3><p>Choose a module available to your account.</p></div></div><div className="role-quicklinks">{config.items.map(([label,page,desc])=><button className="role-quicklink" key={label+':'+page} onClick={()=>go(page)}><span>{label}</span><b>{page}</b><small>{desc}</small></button>)}</div></section>
    {loading?<p className="muted"><RefreshCw size={14}/> Loading your live workspace…</p>:null}
  </>;
}
