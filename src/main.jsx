import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppErrorBoundary } from './app-error-boundary.jsx';
import { createRoot } from 'react-dom/client';
import {
  LayoutDashboard, Users, GraduationCap, BookOpen, CalendarDays, ClipboardCheck,
  Wallet, BadgeDollarSign, FileText, Bell, Settings, Menu, X, ChevronDown,
  ChevronRight, ArrowUpRight, ArrowDownRight, Download, Plus, MoreHorizontal,
  ShieldCheck, Building2, CheckCircle2, AlertCircle, UserRound,
  FileSpreadsheet, LogOut, RefreshCw
} from 'lucide-react';
import './style.css';
import { ManagementWorkspace } from './management.jsx';
import { RoleDashboard } from './role-dashboard.jsx';
import {
  signIn, restoreSession, signOut, getWorkspaceProfile,
  setAccountPassword, requestPasswordReset, getBranches, listRecords, hasSavedSession, getCachedWorkspace
} from './supabase.js';

const PAGE_STORAGE_KEY = 'education-erp-active-page';
const BRANCH_STORAGE_KEY = 'education-erp-active-branch';

const DEFAULT_BRANCHES = ['All branches', 'Good Shepherd International School', 'Victorian Academy'];
const NAV = [
  { group: 'OVERVIEW', items: [['Dashboard', LayoutDashboard], ['Branches', Building2], ['Users & Roles', ShieldCheck], ['Managers', UserRound]] },
  { group: 'ACADEMICS', items: [['Students', GraduationCap], ['Teachers', Users], ['Courses & Divisions', BookOpen], ['Classes', BookOpen], ['Enrolments', GraduationCap], ['Teacher Assignments', Users], ['Timetable', CalendarDays], ['Course Modules', BookOpen], ['Attendance', ClipboardCheck], ['Attendance Corrections', ClipboardCheck], ['Class Delivery', ClipboardCheck], ['Examinations', FileText]] },
  { group: 'FINANCE', items: [['Fees & Payments', Wallet], ['Fee Structures', FileText], ['Teacher Payroll', BadgeDollarSign], ['Financial Reports', FileSpreadsheet], ['Reports Center', FileText]] },
  { group: 'SYSTEM', items: [['Documents', FileText], ['Approvals', CheckCircle2], ['Notifications', Bell], ['Audit Trail', ShieldCheck], ['Settings', Settings]] }
];

const ROLE_PAGES = {
  director: ['Dashboard', 'Branches', 'Users & Roles', 'Managers', 'Students', 'Teachers', 'Courses & Divisions', 'Classes', 'Enrolments', 'Teacher Assignments', 'Timetable', 'Course Modules', 'Attendance', 'Attendance Corrections', 'Class Delivery', 'Examinations', 'Fees & Payments', 'Fee Structures', 'Teacher Payroll', 'Financial Reports', 'Reports Center', 'Documents', 'Notifications', 'Audit Trail', 'Settings', 'Approvals'],
  branch_manager: ['Dashboard', 'Students', 'Teachers', 'Courses & Divisions', 'Classes', 'Enrolments', 'Teacher Assignments', 'Timetable', 'Course Modules', 'Attendance', 'Attendance Corrections', 'Class Delivery', 'Examinations', 'Fees & Payments', 'Fee Structures', 'Teacher Payroll', 'Financial Reports', 'Reports Center', 'Documents', 'Notifications', 'Approvals', 'Users & Roles'],
  accountant: ['Dashboard', 'Fees & Payments', 'Fee Structures', 'Financial Reports', 'Reports Center', 'Notifications'],
  teacher: ['Dashboard', 'Timetable', 'Course Modules', 'Attendance', 'Class Delivery', 'Examinations', 'Teacher Payroll', 'Reports Center', 'Notifications'],
  student: ['Dashboard', 'Timetable', 'Course Modules', 'Attendance', 'Examinations', 'Fees & Payments', 'Reports Center', 'Notifications'],
  parent: ['Dashboard', 'Students', 'Timetable', 'Attendance', 'Examinations', 'Fees & Payments', 'Reports Center', 'Notifications']
};

function formatCurrency(amount) {
  const n = Number(amount) || 0;
  if (n >= 1_000_000) return `Rs. ${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `Rs. ${(n / 1_000).toFixed(1)}K`;
  return `Rs. ${n.toLocaleString('en-US')}`;
}

function getInitials(name) {
  const parts = String(name || 'User').trim().split(/\s+/);
  return parts.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || 'U';
}

function formatTimeAgo(iso) {
  if (!iso) return '';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function buildMonthlySeries(payments, branches, monthsCount) {
  const gsisId = branches.find(b => b.code === 'GSIS')?.id;
  const vaId = branches.find(b => b.code === 'VA')?.id;
  const now = new Date();
  const buckets = [];
  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key,
      label: d.toLocaleString('en-US', { month: 'short' }),
      gsis: 0,
      va: 0
    });
  }
  const byKey = Object.fromEntries(buckets.map(b => [b.key, b]));
  for (const p of payments) {
    if (!p.paid_at) continue;
    const d = new Date(p.paid_at);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const bucket = byKey[key];
    if (!bucket) continue;
    const amt = (Number(p.amount) || 0) * (p.reversal_of ? -1 : 1);
    if (p.branch_id === gsisId) bucket.gsis += amt;
    else if (p.branch_id === vaId) bucket.va += amt;
  }
  const maxVal = Math.max(600_000, ...buckets.flatMap(b => [b.gsis, b.va]));
  return {
    maxVal,
    items: buckets.map(b => ({
      ...b,
      gsisPct: b.gsis > 0 ? Math.max(6, Math.round((b.gsis / maxVal) * 100)) : 0,
      vaPct: b.va > 0 ? Math.max(6, Math.round((b.va / maxVal) * 100)) : 0
    }))
  };
}

function App() {
  const initial = useMemo(() => getCachedWorkspace(), []);
  const [page, setPage] = useState(() => {
    try {
      return (initial || hasSavedSession()) ? (localStorage.getItem(PAGE_STORAGE_KEY) || 'Dashboard') : 'Dashboard';
    } catch {
      return 'Dashboard';
    }
  });
  const [branch, setBranch] = useState(() => {
    if (initial?.profile?.memberships?.[0]?.branches?.name && initial?.profile?.system_role !== 'director') {
      return initial.profile.memberships[0].branches.name;
    }
    try {
      return (initial || hasSavedSession()) ? (localStorage.getItem(BRANCH_STORAGE_KEY) || DEFAULT_BRANCHES[0]) : DEFAULT_BRANCHES[0];
    } catch {
      return DEFAULT_BRANCHES[0];
    }
  });
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState('');
  const [showLogin, setShowLogin] = useState(() => !initial);
  const [booting, setBooting] = useState(() => !initial && hasSavedSession());
  const [role, setRole] = useState(() => initial?.profile?.roleLabel || 'User');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [forgotMode, setForgotMode] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [profile, setProfile] = useState(() => initial?.profile || null);
  const [session, setSession] = useState(() => initial?.session || null);
  const [passwordSetup, setPasswordSetup] = useState(() => Boolean(initial?.session?.needs_password_setup));
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [chartRange, setChartRange] = useState('6');
  const [refreshKey, setRefreshKey] = useState(0);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const emailInputRef = useRef(null);
  const passwordInputRef = useRef(null);
  const userMenuRef = useRef(null);
  const [dashboardError, setDashboardError] = useState('');
  const [dashData, setDashData] = useState({
    branches: [],
    students: [],
    teachers: [],
    payments: [],
    feeAccounts: [],
    corrections: [],
    approvals: [],
    auditLogs: [],
    notifications: []
  });

  useEffect(() => {
    restoreSession()
      .then(async restored => {
        if (!restored) {
          try { localStorage.removeItem(PAGE_STORAGE_KEY); localStorage.removeItem(BRANCH_STORAGE_KEY); } catch { /* ignore */ }
          setSession(null);
          setProfile(null);
          setShowLogin(true);
          return;
        }
        const p = await getWorkspaceProfile(restored);
        setSession(prev => (
          prev?.access_token === restored.access_token
          && prev?.user?.id === restored.user?.id
          && Boolean(prev?.needs_password_setup) === Boolean(restored.needs_password_setup)
            ? prev
            : restored
        ));
        setPasswordSetup(Boolean(restored.needs_password_setup));
        setProfile(prev => (prev && JSON.stringify(prev) === JSON.stringify(p) ? prev : p));
        setRole(p?.roleLabel || 'User');
        if (p?.system_role !== 'director' && p?.memberships?.[0]?.branches?.name) setBranch(p.memberships[0].branches.name);
        setShowLogin(false);
      })
      .catch(async e => {
        await signOut().catch(() => {});
        try { localStorage.removeItem(PAGE_STORAGE_KEY); localStorage.removeItem(BRANCH_STORAGE_KEY); } catch { /* ignore */ }
        setSession(null);
        setProfile(null);
        setShowLogin(true);
        setAuthError(e.message || 'Session expired. Please sign in again.');
      })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    const onUpdated = e => {
      if (e?.detail?.access_token) setSession(e.detail);
    };
    const onExpired = () => {
      try { localStorage.removeItem(PAGE_STORAGE_KEY); localStorage.removeItem(BRANCH_STORAGE_KEY); } catch { /* ignore */ }
      setSession(null);
      setProfile(null);
      setShowLogin(true);
      setAuthError('Session expired. Please sign in again.');
    };
    window.addEventListener('erp-session-updated', onUpdated);
    window.addEventListener('erp-session-expired', onExpired);
    return () => {
      window.removeEventListener('erp-session-updated', onUpdated);
      window.removeEventListener('erp-session-expired', onExpired);
    };
  }, []);

  const roleKey = profile?.system_role === 'director' ? 'director' : (profile?.memberships?.[0]?.role || 'student');

  const loadDashboard = useCallback(async () => {
    if (!session || passwordSetup) return;
    setDashboardError('');
    try {
      if (roleKey !== 'director') {
        const notifications = await listRecords('notifications', session, { select: 'id,read_at', limit: 100 });
        setDashData(prev => ({ ...prev, notifications }));
        return;
      }
      const [branches, students, teachers, payments, feeAccounts, corrections, approvals, auditLogs, notifications] = await Promise.all([
        getBranches(session),
        listRecords('students', session, { select: 'id,branch_id,status,created_at', limit: 500 }),
        listRecords('teachers', session, { select: 'id,branch_id,employment_status', limit: 500 }),
        listRecords('payments', session, { select: 'id,branch_id,student_id,amount,paid_at,receipt_number,reversal_of', order: 'paid_at.desc', limit: 500 }),
        listRecords('student_fee_accounts', session, { select: 'id,branch_id,student_id,amount_due', limit: 500 }),
        listRecords('attendance_correction_requests', session, { select: 'id,branch_id,status,created_at', limit: 200 }),
        listRecords('approval_requests', session, { select: 'id,branch_id,request_type,status,created_at', limit: 200 }),
        listRecords('audit_logs', session, { select: 'id,branch_id,action,table_name,record_id,created_at', order: 'created_at.desc', limit: 6 }),
        listRecords('notifications', session, { select: 'id,read_at', limit: 100 })
      ]);
      setDashData({ branches, students, teachers, payments, feeAccounts, corrections, approvals, auditLogs, notifications });
    } catch (error) {
      setDashboardError(error?.message || 'Dashboard data could not be loaded. Please try again.');
    }
  }, [session, passwordSetup, roleKey]);

  const refreshNotifications = useCallback(async () => {
    if (!session || passwordSetup) return;
    try {
      const notifications = await listRecords('notifications', session, { select: 'id,read_at', limit: 100 });
      setDashData(prev => ({ ...prev, notifications }));
    } catch { /* ignore notification poll failures */ }
  }, [session, passwordSetup]);

  useEffect(() => {
    if (page === 'Dashboard') loadDashboard();
    else refreshNotifications();
  }, [page, loadDashboard, refreshNotifications, refreshKey]);

  useEffect(() => {
    const onRefresh = () => { refreshNotifications(); };
    window.addEventListener('erp-notifications-refresh', onRefresh);
    return () => window.removeEventListener('erp-notifications-refresh', onRefresh);
  }, [refreshNotifications]);

  const handleSignIn = useCallback(async (e, overrideEmail, overridePassword) => {
    e?.preventDefault();
    const loginEmail = (overrideEmail ?? emailInputRef.current?.value ?? email).trim();
    const loginPassword = overridePassword ?? passwordInputRef.current?.value ?? password;
    if (authBusy || !loginEmail || !loginPassword) return;
    if (loginEmail !== email) setEmail(loginEmail);
    if (loginPassword !== password) setPassword(loginPassword);
    setAuthBusy(true);
    setAuthError('');
    try {
      const nextSession = await signIn(loginEmail, loginPassword);
      const p = await getWorkspaceProfile(nextSession);
      setSession(nextSession);
      setPasswordSetup(Boolean(nextSession.needs_password_setup));
      setProfile(p);
      setRole(p?.roleLabel || 'User');
      if (p?.system_role !== 'director' && p?.memberships?.[0]?.branches?.name) setBranch(p.memberships[0].branches.name);
      else setBranch(DEFAULT_BRANCHES[0]);
      setPage('Dashboard');
      try { localStorage.setItem(PAGE_STORAGE_KEY, 'Dashboard'); localStorage.removeItem(BRANCH_STORAGE_KEY); } catch { /* ignore */ }
      setQuery('');
      setShowLogin(false);
    } catch (err) {
      setAuthError(err.message || 'Unable to sign in.');
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy, email, password]);

  useEffect(() => {
    if (!showLogin || forgotMode || passwordSetup || booting) return;
    const onKeyDown = e => {
      if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = e.target?.tagName;
      if (tag === 'A' || tag === 'BUTTON') return;
      const currentEmail = (emailInputRef.current?.value ?? email).trim();
      const currentPassword = passwordInputRef.current?.value ?? password;
      if (currentEmail && currentPassword) {
        e.preventDefault();
        handleSignIn(null, currentEmail, currentPassword);
      } else if (e.target === emailInputRef.current && currentEmail) {
        e.preventDefault();
        passwordInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showLogin, forgotMode, passwordSetup, booting, email, password, handleSignIn]);

  const handleInvitationPassword = async e => {
    e?.preventDefault();
    if (newPassword.length < 10) {
      setAuthError('Use at least 10 characters for your password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setAuthError('The passwords do not match.');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    try {
      const updatedSession = await setAccountPassword(newPassword, session);
      setSession(updatedSession);
      setPasswordSetup(false);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setAuthError(err.message || 'Unable to set your password.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setUserMenuOpen(false);
    await signOut();
    try { localStorage.removeItem(PAGE_STORAGE_KEY); localStorage.removeItem(BRANCH_STORAGE_KEY); } catch { /* ignore */ }
    setSession(null);
    setProfile(null);
    setPassword('');
    setPasswordSetup(false);
    setPage('Dashboard');
    setQuery('');
    setDashData({ branches: [], students: [], teachers: [], payments: [], feeAccounts: [], corrections: [], approvals: [], auditLogs: [], notifications: [] });
    setShowLogin(true);
  };

  const managerBranchCode = profile?.memberships?.[0]?.branches?.code;
  const managerPages = managerBranchCode === 'GSIS'
    ? ROLE_PAGES.branch_manager.filter(p => !['Fees & Payments', 'Fee Structures', 'Financial Reports'].includes(p))
    : ROLE_PAGES.branch_manager;
  const allowedPages = roleKey === 'branch_manager' ? managerPages : (ROLE_PAGES[roleKey] || ROLE_PAGES.student);
  useEffect(() => {
    if (!showLogin && page !== 'Help & Support' && !allowedPages.includes(page)) {
      setPage('Dashboard');
    }
  }, [showLogin, page, allowedPages]);

  useEffect(() => {
    if (showLogin) return;
    try { localStorage.setItem(PAGE_STORAGE_KEY, page); } catch { /* ignore */ }
  }, [showLogin, page]);

  useEffect(() => {
    if (showLogin || roleKey !== 'director') return;
    try { localStorage.setItem(BRANCH_STORAGE_KEY, branch); } catch { /* ignore */ }
  }, [showLogin, roleKey, branch]);
  const visibleNav = NAV.map(g => ({ ...g, items: g.items.filter(([name]) => allowedPages.includes(name)) })).filter(g => g.items.length);

  const branchOptions = useMemo(() => {
    if (roleKey !== 'director') return [profile?.memberships?.[0]?.branches?.name || branch];
    if (!dashData.branches.length) return DEFAULT_BRANCHES;
    return ['All branches', ...dashData.branches.map(b => b.name)];
  }, [roleKey, profile, branch, dashData.branches]);

  const selectedBranchObj = useMemo(
    () => dashData.branches.find(b => b.name === branch) || null,
    [dashData.branches, branch]
  );

  const scopeByBranch = useCallback(
    rows => (!selectedBranchObj ? rows : rows.filter(r => r.branch_id === selectedBranchObj.id)),
    [selectedBranchObj]
  );

  const stats = useMemo(() => {
    const scopedStudents = scopeByBranch(dashData.students);
    const activeStudents = scopedStudents.filter(s => s.status === 'active').length;
    const scopedTeachers = scopeByBranch(dashData.teachers);
    const activeTeachers = scopedTeachers.filter(t => t.employment_status === 'active').length;
    const scopedPayments = scopeByBranch(dashData.payments);
    const scopedFees = scopeByBranch(dashData.feeAccounts);
    const collected = scopedPayments.reduce((sum, p) => sum + (p.reversal_of ? -1 : 1) * (Number(p.amount) || 0), 0);
    const billedByStudent = {};
    const paidByStudent = {};
    scopedFees.forEach(f => {
      const k = `${f.branch_id || ''}:${f.student_id || f.id}`;
      billedByStudent[k] = (billedByStudent[k] || 0) + (Number(f.amount_due) || 0);
    });
    scopedPayments.forEach(p => {
      const k = `${p.branch_id || ''}:${p.student_id || p.id}`;
      paidByStudent[k] = (paidByStudent[k] || 0) + (p.reversal_of ? -1 : 1) * (Number(p.amount) || 0);
    });
    const outstanding = Object.entries(billedByStudent).reduce(
      (sum, [k, due]) => sum + Math.max(0, due - (paidByStudent[k] || 0)),
      0
    );
    return {
      totalStudents: scopedStudents.length,
      activeStudents,
      totalTeachers: scopedTeachers.length,
      activeTeachers,
      collected,
      outstanding
    };
  }, [dashData, scopeByBranch]);

  const chart = useMemo(
    () => buildMonthlySeries(dashData.payments, dashData.branches, Number(chartRange)),
    [dashData.payments, dashData.branches, chartRange]
  );

  const branchSnapshots = useMemo(() => {
    const list = dashData.branches.length
      ? dashData.branches
      : [
          { id: 'gsis', code: 'GSIS', name: 'Good Shepherd International School' },
          { id: 'va', code: 'VA', name: 'Victorian Academy' }
        ];
    return list.map(b => ({
      ...b,
      sub: b.code === 'GSIS' ? 'Branch 01 · School' : 'Branch 02 · 4 divisions',
      color: b.code === 'GSIS' ? 'navy' : 'violet',
      students: dashData.students.filter(s => s.branch_id === b.id).length,
      teachers: dashData.teachers.filter(t => t.branch_id === b.id).length
    }));
  }, [dashData.branches, dashData.students, dashData.teachers]);

  const recentActivities = useMemo(() => {
    const branchNames = Object.fromEntries(dashData.branches.map(b => [b.id, b.name]));
    return dashData.auditLogs.map(log => ({
      title: `${log.action} · ${log.table_name.replaceAll('_', ' ')}`,
      sub: `${branchNames[log.branch_id] || 'System'} · ${log.record_id || 'Record'}`,
      time: formatTimeAgo(log.created_at),
      tone: log.action === 'INSERT' ? 'success' : log.action === 'UPDATE' ? 'warning' : 'info'
    }));
  }, [dashData.auditLogs, dashData.branches]);

  const pendingCounts = useMemo(() => {
    const corr = scopeByBranch(dashData.corrections).filter(c => c.status === 'pending').length;
    const reqs = scopeByBranch(dashData.approvals).filter(a => a.status === 'pending');
    const payroll = reqs.filter(r => /salary|payroll/i.test(r.request_type)).length;
    const other = reqs.length - payroll;
    return { corr, other, payroll, total: corr + reqs.length };
  }, [dashData.corrections, dashData.approvals, scopeByBranch]);

  const unreadNotifications = useMemo(
    () => dashData.notifications.filter(n => !n.read_at).length,
    [dashData.notifications]
  );

  const displayName = profile?.full_name || email || 'User';
  const initials = getInitials(displayName);
  const todayLabel = useMemo(
    () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }),
    []
  );
  const go = p => { setPage(p); setMenu(false); setUserMenuOpen(false); };

  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointer = e => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
    };
    const onKey = e => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [userMenuOpen]);

  if (passwordSetup) {
    return (
      <div className="login-wrap">
        <div className="login-art">
          <div className="brand-mark">GS<span>+</span>VA</div>
          <div className="art-copy">
            <div className="eyebrow">SECURE ACCOUNT ACTIVATION</div>
            <h1>Your account.<br />Your workspace.<br /><em>Your access.</em></h1>
            <p>Complete your account setup to access your assigned institution.</p>
          </div>
          <div className="art-orb orb-one" />
          <div className="art-orb orb-two" />
        </div>
        <div className="login-panel">
          <div className="login-top">
            <div className="brand-mark dark">GS<span>+</span>VA</div>
            <span className="secure"><ShieldCheck size={14} /> ACCOUNT SETUP</span>
          </div>
          <form className="login-form" onSubmit={handleInvitationPassword}>
            <div className="eyebrow blue">WELCOME</div>
            <h2>Create your password</h2>
            <p className="muted">Choose a personal password (at least 10 characters) before entering your workspace.</p>
            <label>New password</label>
            <input type="password" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="At least 10 characters" />
            <label>Confirm password</label>
            <input type="password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Enter your password again" />
            <button type="submit" className="primary full" disabled={authBusy || newPassword.length < 10 || !confirmPassword}>
              {authBusy ? 'Saving password…' : 'Save personal password'} <ChevronRight size={17} />
            </button>
            <button type="button" className="secondary full" style={{ marginTop: 8 }} onClick={handleSignOut} disabled={authBusy}>
              Sign out
            </button>
            {authError && <div className="auth-error">{authError}</div>}
            <div className="demo-note"><ShieldCheck size={15} /> Your account is protected by secure authentication.</div>
          </form>
          <div className="login-bottom">© 2026 Education Management System</div>
        </div>
      </div>
    );
  }

  if (booting) {
    return <div className="app-loading" role="status" aria-live="polite"><div className="loading-mark">GS<span>+</span>VA</div><div className="loading-track"><i /></div><p>Securing your workspace…</p></div>;
  }

  if (showLogin) {
    return (
      <div className="login-wrap">
        <div className="login-art">
          <div className="brand-mark">GS<span>+</span>VA</div>
          <div className="art-copy">
            <div className="eyebrow">EDUCATION MANAGEMENT PLATFORM</div>
            <h1>One platform.<br />Two institutions.<br /><em>Complete control.</em></h1>
            <p>A unified workspace for Good Shepherd International School and Victorian Academy.</p>
            <div className="art-foot"><ShieldCheck size={17} /> Secure role-based access <span>•</span> Built for education</div>
          </div>
          <div className="art-orb orb-one" />
          <div className="art-orb orb-two" />
        </div>
        <div className="login-panel">
          <div className="login-top">
            <div className="brand-mark dark">GS<span>+</span>VA</div>
            <span className="secure"><ShieldCheck size={14} /> SECURE LOGIN</span>
          </div>
          {forgotMode ? (
            <form
              className="login-form"
              onSubmit={async e => {
                e.preventDefault();
                setAuthBusy(true);
                setAuthError('');
                setAuthNotice('');
                try {
                  await requestPasswordReset(email);
                  setAuthNotice('Password reset instructions have been sent if an account exists for that email.');
                } catch (err) {
                  setAuthError(err.message || 'Unable to send reset email.');
                } finally {
                  setAuthBusy(false);
                }
              }}
            >
              <div className="eyebrow blue">ACCOUNT RECOVERY</div>
              <h2>Reset your password</h2>
              <p className="muted">Enter your registered email address to receive a password recovery link.</p>
              <label>Email address</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter your email" />
              <div className="login-row">
                <span />
                <a href="#login" onClick={e => { e.preventDefault(); setForgotMode(false); setAuthError(''); setAuthNotice(''); }}>Back to sign in</a>
              </div>
              <button type="submit" className="primary full" disabled={authBusy || !email}>
                {authBusy ? 'Sending link…' : 'Send reset link'} <ChevronRight size={17} />
              </button>
              {authNotice && <div className="notice success" style={{ marginTop: 12 }}><CheckCircle2 size={15} /> {authNotice}</div>}
              {authError && <div className="auth-error">{authError}</div>}
              <div className="demo-note"><ShieldCheck size={15} /> Recovery links expire automatically · Supabase Auth</div>
            </form>
          ) : (
            <form className="login-form" onSubmit={handleSignIn} noValidate>
              <div className="eyebrow blue">WELCOME BACK</div>
              <h2>Sign in to your workspace</h2>
              <p className="muted">Enter your account details to continue.</p>
              <label htmlFor="login-email">Email address</label>
              <input id="login-email" ref={emailInputRef} type="email" autoComplete="username" inputMode="email" required enterKeyHint="next" value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter your email" />
              <label htmlFor="login-password">Password</label>
              <input id="login-password" ref={passwordInputRef} type="password" required autoComplete="current-password" enterKeyHint="go" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" />
              <div className="login-row">
                <span className="session-note">Secure session · Sign out on shared devices</span>
                <a href="#forgot" onClick={e => { e.preventDefault(); setForgotMode(true); setAuthError(''); setAuthNotice(''); }}>Forgot password?</a>
              </div>
              <button type="submit" className="primary full" disabled={authBusy || !email.trim() || !password}>
                {authBusy ? 'Signing in…' : 'Sign in'} <ChevronRight size={17} />
              </button>
              {authError && <div className="auth-error">{authError}</div>}
              <div className="demo-note"><ShieldCheck size={15} /> Secure sign-in · Supabase Auth</div>
            </form>
          )}
          <div className="login-bottom">© 2026 Education Management System <span>Privacy · Support</span></div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside id="primary-sidebar" className={`sidebar ${menu ? 'open' : ''}`}>
        <div className="side-brand">
          <div className="brand-mark">GS<span>+</span>VA</div>
          <div><b>Education ERP</b><small>MANAGEMENT SUITE</small></div>
          <button className="mobile-close" type="button" aria-label="Close navigation" onClick={() => setMenu(false)}><X /></button>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <div className="branch-select">
          <Building2 size={16} />
          <select value={branch} onChange={e => setBranch(e.target.value)} disabled={roleKey !== 'director'}>
            {branchOptions.map(b => <option key={b}>{b}</option>)}
          </select>
          <ChevronDown size={14} />
        </div>
        <nav aria-label="Main navigation">
          {visibleNav.map(g => (
            <div className="nav-group" key={g.group}>
              <div className="nav-heading">{g.group}</div>
              {g.items.map(([name, Icon]) => (
                <button key={name} className={`nav-link ${page === name ? 'active' : ''}`} aria-current={page === name ? 'page' : undefined} onClick={() => go(name)}>
                  <Icon size={18} />
                  <span>{name}</span>
                  {name === 'Notifications' && unreadNotifications > 0 && <i className="nav-count">{unreadNotifications}</i>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="profile-mini" onClick={handleSignOut} title="Click to sign out">
            <div className="avatar">{initials}</div>
            <div><b>{displayName}</b><small>{role}</small></div>
            <MoreHorizontal size={18} />
          </button>
        </div>
      </aside>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      <main id="main-content" className="main-area" tabIndex="-1">
        <header className="topbar">
          <div className="top-left">
            <button className="hamburger" type="button" aria-label="Open navigation" aria-expanded={menu} aria-controls="primary-sidebar" onClick={() => setMenu(true)}><Menu /></button>
            <div className="breadcrumb">Workspace <ChevronRight size={14} /> <b>{page}</b></div>
          </div>
          <div className="top-actions">
            <div className="top-date"><CalendarDays size={15} /> {todayLabel}</div>
            <button className="icon-btn notification-btn" type="button" aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`} onClick={() => go('Notifications')}>
              <Bell size={18} />{unreadNotifications > 0 && <i />}
            </button>
            <div className="top-user-wrap" ref={userMenuRef}>
              <button
                type="button"
                className="top-user"
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                onClick={() => setUserMenuOpen(o => !o)}
              >
                <div className="avatar">{initials}</div>
                <div><b>{displayName}</b><small>{role}</small></div>
                <ChevronDown size={14} />
              </button>
              {userMenuOpen && (
                <div className="user-menu" role="menu">
                  <div className="user-menu-head">
                    <b>{displayName}</b>
                    <small>{profile?.email || email || role}</small>
                  </div>
                  {allowedPages.includes('Settings') && (
                    <button type="button" className="user-menu-item" role="menuitem" onClick={() => go('Settings')}>
                      <Settings size={15} /> Workspace settings
                    </button>
                  )}
                  <button type="button" className="user-menu-signout" role="menuitem" onClick={handleSignOut}>
                    <LogOut size={15} /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <div className="content">
          {dashboardError && page === 'Dashboard' && <div className="notice" role="alert"><AlertCircle size={16} />{dashboardError}<button type="button" onClick={loadDashboard}><RefreshCw size={14} /> Retry</button></div>}
          {page === 'Dashboard' ? (
            roleKey === 'director' ? (
              <>
                <div className="page-heading">
                  <div>
                    <div className="eyebrow blue">{role.toUpperCase()} OVERVIEW</div>
                    <h1>Good morning, {displayName} <span>✦</span></h1>
                    <p>Live overview across your connected institutions.</p>
                  </div>
                  <div className="heading-actions">
                    <button className="secondary" onClick={() => go('Reports Center')}><Download size={16} /> Export reports</button>
                    <button className="primary" onClick={() => go('Students')}><Plus size={17} /> Add student</button>
                  </div>
                </div>
                <div className="welcome-strip">
                  <div className="welcome-icon"><Building2 size={21} /></div>
                  <div>
                    <b>{branch === 'All branches' ? 'Both institutions are in view' : branch}</b>
                    <p>{branch === 'All branches' ? 'Live consolidated database metrics across Good Shepherd & Victorian Academy.' : 'Viewing live branch-scoped metrics and activity.'}</p>
                  </div>
                  <span className="live-status"><i /> LIVE DATABASE</span>
                </div>
                <div className="stats-grid">
                  <Stat title="Total students" value={stats.totalStudents.toLocaleString()} change={`${stats.activeStudents} active`} trend="up" note="in database" icon={GraduationCap} tone="blue" />
                  <Stat title="Teaching staff" value={stats.totalTeachers.toLocaleString()} change={`${stats.activeTeachers} active`} trend="up" note="in database" icon={Users} tone="purple" />
                  <Stat title="Fees collected" value={formatCurrency(stats.collected)} change={`${scopeByBranch(dashData.payments).length} receipts`} trend="up" note="recorded" icon={Wallet} tone="green" />
                  <Stat title="Outstanding fees" value={formatCurrency(stats.outstanding)} change={`${scopeByBranch(dashData.feeAccounts).length} accounts`} trend="down" note="balance due" icon={BadgeDollarSign} tone="orange" />
                </div>
                <div className="dashboard-grid">
                  <section className="panel performance">
                    <div className="panel-head">
                      <div><h3>Institution performance</h3><p>Monthly fee collection overview</p></div>
                      <select value={chartRange} onChange={e => setChartRange(e.target.value)}>
                        <option value="6">Last 6 months</option>
                        <option value="12">Last 12 months</option>
                      </select>
                    </div>
                    <div className="chart-legend">
                      <span><i className="legend-blue" /> Good Shepherd</span>
                      <span><i className="legend-purple" /> Victorian Academy</span>
                    </div>
                    <div className="chart">
                      <div className="y-labels">
                        <span>{formatCurrency(chart.maxVal)}</span>
                        <span>{formatCurrency(chart.maxVal * 0.75)}</span>
                        <span>{formatCurrency(chart.maxVal * 0.5)}</span>
                        <span>{formatCurrency(chart.maxVal * 0.25)}</span>
                        <span>Rs. 0</span>
                      </div>
                      <div className="chart-main">
                        <div className="grid-lines"><i /><i /><i /><i /><i /></div>
                        <div className="bars">
                          {chart.items.map(item => (
                            <div className="bar-set" key={item.key}>
                              <div className="bar-pair">
                                <i className="bar b1" style={{ height: item.gsisPct + '%' }} title={`Good Shepherd: ${formatCurrency(item.gsis)}`} />
                                <i className="bar b2" style={{ height: item.vaPct + '%' }} title={`Victorian Academy: ${formatCurrency(item.va)}`} />
                              </div>
                              <small>{item.label}</small>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                  <section className="panel branch-panel">
                    <div className="panel-head">
                      <div><h3>Branch snapshot</h3><p>Live institutional summary</p></div>
                      <button className="more-btn" onClick={() => go('Branches')}><MoreHorizontal /></button>
                    </div>
                    {branchSnapshots.map(b => (
                      <BranchCard
                        key={b.id}
                        name={b.name}
                        sub={b.sub}
                        students={b.students.toLocaleString()}
                        teachers={b.teachers.toLocaleString()}
                        color={b.color}
                        onClick={() => setBranch(b.name)}
                      />
                    ))}
                    <button className="text-link" onClick={() => go('Branches')}>View branch details <ArrowUpRight size={14} /></button>
                  </section>
                </div>
                <div className="lower-grid">
                  <section className="panel">
                    <div className="panel-head">
                      <div><h3>Recent activity</h3><p>Live audit events from your workspace</p></div>
                      <button className="text-link" onClick={() => go('Audit Trail')}>View audit trail <ArrowUpRight size={14} /></button>
                    </div>
                    <div className="activity-list">
                      {recentActivities.length ? recentActivities.map((a, i) => (
                        <div className="activity" key={i}>
                          <div className={`activity-icon ${a.tone}`}>
                            {a.tone === 'success' ? <CheckCircle2 size={16} /> : a.tone === 'warning' ? <AlertCircle size={16} /> : <Users size={16} />}
                          </div>
                          <div className="activity-copy"><b>{a.title}</b><small>{a.sub}</small></div>
                          <time>{a.time}</time>
                        </div>
                      )) : (
                        <div className="activity">
                          <div className="activity-copy">
                            <b>No audit events yet</b>
                            <small>Register students or submit approvals to record live audit activity.</small>
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                  <section className="panel approvals">
                    <div className="panel-head">
                      <div><h3>Pending approvals</h3><p>Items requiring your attention</p></div>
                      <span className="pending-count">{String(pendingCounts.total).padStart(2, '0')}</span>
                    </div>
                    <div className="approval-row">
                      <div className="approval-symbol amber"><ClipboardCheck size={17} /></div>
                      <div><b>Attendance corrections</b><small>Pending manager review</small></div>
                      <span>{String(pendingCounts.corr).padStart(2, '0')}</span>
                    </div>
                    <div className="approval-row">
                      <div className="approval-symbol blue-soft"><UserRound size={17} /></div>
                      <div><b>General branch requests</b><small>Pending approval items</small></div>
                      <span>{String(pendingCounts.other).padStart(2, '0')}</span>
                    </div>
                    <div className="approval-row">
                      <div className="approval-symbol green-soft"><BadgeDollarSign size={17} /></div>
                      <div><b>Payroll authorization</b><small>Pending salary approvals</small></div>
                      <span>{String(pendingCounts.payroll).padStart(2, '0')}</span>
                    </div>
                    <button className="secondary full" onClick={() => go('Approvals')}>Review all approvals <ChevronRight size={16} /></button>
                  </section>
                </div>
              </>
            ) : (
              <RoleDashboard profile={profile} go={go} branch={branch} session={session} />
            )
          ) : (
            <GenericPage
              page={page}
              branch={branch}
              query={query}
              setQuery={setQuery}
              go={go}
              session={session}
              profile={profile}
              onDataChange={() => setRefreshKey(k => k + 1)}
            />
          )}
          <footer className="footer">
            <span>Education ERP <b>v0.1.0</b></span>
            <span>Connected to Supabase · Row-level security active</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

function Stat({ title, value, change, trend, note, icon: Icon, tone }) {
  return (
    <div className="stat-card">
      <div className="stat-top"><span>{title}</span><div className={`stat-icon ${tone}`}><Icon size={18} /></div></div>
      <div className="stat-value">{value}</div>
      <div className="stat-foot">
        <span className={trend === 'up' ? 'positive' : 'negative'}>
          {trend === 'up' ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />} {change}
        </span>
        <small>{note}</small>
      </div>
    </div>
  );
}

function BranchCard({ name, sub, students, teachers, color, onClick }) {
  return (
    <button className="branch-card" onClick={onClick}>
      <div className={`branch-emblem ${color}`}><Building2 size={19} /></div>
      <div className="branch-info">
        <b>{name}</b>
        <small>{sub}</small>
        <div className="branch-metrics">
          <span><GraduationCap size={13} />{students} students</span>
          <span><Users size={13} />{teachers} teachers</span>
        </div>
      </div>
      <ChevronRight size={17} />
    </button>
  );
}

function GenericPage(props) {
  return <ManagementWorkspace {...props} />;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><AppErrorBoundary><App /></AppErrorBoundary></React.StrictMode>);
