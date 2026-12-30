import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppErrorBoundary } from './app-error-boundary.jsx';
import { createRoot } from 'react-dom/client';
import {
  Bell, Settings, Menu, X, ChevronDown, ChevronRight, MoreHorizontal,
  Building2, AlertCircle, CalendarDays, LogOut, RefreshCw, Search, CheckCircle2
} from 'lucide-react';
import './style.css';
import { ManagementWorkspace } from './management.jsx';
import { RoleDashboard } from './role-dashboard.jsx';
import { DEFAULT_BRANCHES, NAV, getAllowedPages } from './config/navigation.js';
import { getInitials, formatTimeAgo, buildMonthlySeries, computeDirectorStats } from './utils/format.js';
import { LoginView, PasswordSetupView } from './components/AuthViews.jsx';
import { DirectorDashboard } from './components/DirectorDashboard.jsx';
import {
  signIn, restoreSession, signOut, getWorkspaceProfile,
  setAccountPassword, requestPasswordReset, getBranches, listRecords, updateRecord, hasSavedSession, getCachedWorkspace
} from './supabase.js';

const PAGE_STORAGE_KEY = 'education-erp-active-page';
const BRANCH_STORAGE_KEY = 'education-erp-active-branch';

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
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const emailInputRef = useRef(null);
  const passwordInputRef = useRef(null);
  const userMenuRef = useRef(null);
  const notifRef = useRef(null);
  const searchRef = useRef(null);
  const topSearchInputRef = useRef(null);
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
    notifications: [],
    attendance: []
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
        const notifications = await listRecords('notifications', session, { select: 'id,title,body,read_at,created_at', order: 'created_at.desc', limit: 40 });
        setDashData(prev => ({ ...prev, notifications }));
        return;
      }
      const [branches, students, teachers, payments, feeAccounts, corrections, approvals, auditLogs, notifications, attendance] = await Promise.all([
        getBranches(session),
        listRecords('students', session, { select: 'id,branch_id,status,created_at', limit: 500 }),
        listRecords('teachers', session, { select: 'id,branch_id,employment_status', limit: 500 }),
        listRecords('payments', session, { select: 'id,branch_id,student_id,amount,paid_at,receipt_number,reversal_of', order: 'paid_at.desc', limit: 500 }),
        listRecords('student_fee_accounts', session, { select: 'id,branch_id,student_id,amount_due', limit: 500 }),
        listRecords('attendance_correction_requests', session, { select: 'id,branch_id,status,created_at', limit: 200 }),
        listRecords('approval_requests', session, { select: 'id,branch_id,request_type,status,created_at', limit: 200 }),
        listRecords('audit_logs', session, { select: 'id,branch_id,action,table_name,record_id,created_at', order: 'created_at.desc', limit: 6 }),
        listRecords('notifications', session, { select: 'id,title,body,read_at,created_at', order: 'created_at.desc', limit: 40 }),
        listRecords('attendance_records', session, { select: 'id,branch_id,status,attendance_date', order: 'submitted_at.desc', limit: 300 }).catch(() => [])
      ]);
      setDashData({ branches, students, teachers, payments, feeAccounts, corrections, approvals, auditLogs, notifications, attendance });
    } catch (error) {
      setDashboardError(error?.message || 'Dashboard data could not be loaded. Please try again.');
    }
  }, [session, passwordSetup, roleKey]);

  const refreshNotifications = useCallback(async () => {
    if (!session || passwordSetup) return;
    try {
      const notifications = await listRecords('notifications', session, { select: 'id,title,body,read_at,created_at', order: 'created_at.desc', limit: 40 });
      setDashData(prev => ({ ...prev, notifications }));
    } catch { /* ignore notification poll failures */ }
  }, [session, passwordSetup]);

  const markNotificationRead = async id => {
    if (!session || !id) return;
    const nowIso = new Date().toISOString();
    setDashData(prev => ({
      ...prev,
      notifications: prev.notifications.map(n => (n.id === id ? { ...n, read_at: n.read_at || nowIso } : n))
    }));
    try {
      await updateRecord('notifications', { id: `eq.${id}` }, { read_at: nowIso }, session);
    } catch { /* ignore if read-only */ }
  };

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

  const handleRequestReset = async e => {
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
    setDashData({ branches: [], students: [], teachers: [], payments: [], feeAccounts: [], corrections: [], approvals: [], auditLogs: [], notifications: [], attendance: [] });
    setShowLogin(true);
  };

  const allowedPages = useMemo(() => getAllowedPages(roleKey, profile), [roleKey, profile]);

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

  const visibleNav = useMemo(
    () => NAV.map(g => ({ ...g, items: g.items.filter(([name]) => allowedPages.includes(name)) })).filter(g => g.items.length),
    [allowedPages]
  );

  const branchOptions = useMemo(() => {
    if (roleKey !== 'director') return [profile?.memberships?.[0]?.branches?.name || branch];
    if (!dashData.branches.length) return DEFAULT_BRANCHES;
    return ['All branches', ...dashData.branches.map(b => b.name)];
  }, [roleKey, profile, branch, dashData.branches]);

  const selectedBranchObj = useMemo(
    () => dashData.branches.find(b => b.name === branch) || null,
    [dashData.branches, branch]
  );

  const stats = useMemo(
    () => computeDirectorStats(dashData, selectedBranchObj),
    [dashData, selectedBranchObj]
  );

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
    const scope = rows => (!selectedBranchObj ? rows : rows.filter(r => r.branch_id === selectedBranchObj.id));
    const corr = scope(dashData.corrections).filter(c => c.status === 'pending').length;
    const reqs = scope(dashData.approvals).filter(a => a.status === 'pending');
    const payroll = reqs.filter(r => /salary|payroll/i.test(r.request_type)).length;
    const other = reqs.length - payroll;
    return { corr, other, payroll, total: corr + reqs.length };
  }, [dashData.corrections, dashData.approvals, selectedBranchObj]);

  const attendanceStats = useMemo(() => {
    const scope = !selectedBranchObj ? dashData.attendance : dashData.attendance.filter(a => a.branch_id === selectedBranchObj.id);
    const total = scope.length;
    const present = scope.filter(a => a.status === 'present').length;
    const late = scope.filter(a => a.status === 'late').length;
    const absent = scope.filter(a => a.status === 'absent').length;
    const rate = total ? Math.round(((present + late) / total) * 100) : 0;
    return { total, present, late, absent, rate };
  }, [dashData.attendance, selectedBranchObj]);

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
  const go = p => { setPage(p); setMenu(false); setUserMenuOpen(false); setNotifOpen(false); setSearchOpen(false); };

  const inferNotificationPage = n => {
    const text = `${n?.title || ''} ${n?.body || ''}`.toLowerCase();
    const pick = candidate => (allowedPages.includes(candidate) ? candidate : 'Notifications');
    if (text.includes('correction')) return pick('Attendance Corrections');
    if (text.includes('attendance')) return pick('Attendance');
    if (text.includes('timetable') || text.includes('schedule')) return pick('Timetable');
    if (text.includes('fee') || text.includes('payment') || text.includes('receipt')) return pick('Fees & Payments');
    if (text.includes('payroll') || text.includes('salary')) return pick('Teacher Payroll');
    if (text.includes('approval')) return pick('Approvals');
    if (text.includes('exam') || text.includes('mark')) return pick('Examinations');
    return 'Notifications';
  };

  const quickJumpMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const results = [];
    NAV.forEach(group => {
      group.items.forEach(([name, Icon]) => {
        if (allowedPages.includes(name) && name.toLowerCase().includes(q)) {
          results.push({ name, Icon, group: group.group });
        }
      });
    });
    return results.slice(0, 6);
  }, [query, allowedPages]);

  useEffect(() => {
    if (!userMenuOpen && !notifOpen && !searchOpen) return;
    const onPointer = e => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
      if (searchRef.current && !searchRef.current.contains(e.target)) setSearchOpen(false);
    };
    const onKey = e => {
      if (e.key === 'Escape') { setUserMenuOpen(false); setNotifOpen(false); setSearchOpen(false); }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [userMenuOpen, notifOpen, searchOpen]);

  useEffect(() => {
    if (showLogin || passwordSetup || booting) return;
    const onSlash = e => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      e.preventDefault();
      topSearchInputRef.current?.focus();
      setSearchOpen(true);
    };
    window.addEventListener('keydown', onSlash);
    return () => window.removeEventListener('keydown', onSlash);
  }, [showLogin, passwordSetup, booting]);

  if (passwordSetup) {
    return (
      <PasswordSetupView
        newPassword={newPassword}
        setNewPassword={setNewPassword}
        confirmPassword={confirmPassword}
        setConfirmPassword={setConfirmPassword}
        authBusy={authBusy}
        authError={authError}
        onSubmit={handleInvitationPassword}
        onSignOut={handleSignOut}
      />
    );
  }

  if (booting) {
    return <div className="app-loading" role="status" aria-live="polite"><div className="loading-mark">GS<span>+</span>VA</div><div className="loading-track"><i /></div><p>Securing your workspace…</p></div>;
  }

  if (showLogin) {
    return (
      <LoginView
        forgotMode={forgotMode}
        setForgotMode={setForgotMode}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        authBusy={authBusy}
        authError={authError}
        authNotice={authNotice}
        setAuthError={setAuthError}
        setAuthNotice={setAuthNotice}
        emailInputRef={emailInputRef}
        passwordInputRef={passwordInputRef}
        onSignIn={handleSignIn}
        onRequestReset={handleRequestReset}
      />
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
            <div className="topbar-search" ref={searchRef}>
              <Search size={15} />
              <input
                ref={topSearchInputRef}
                type="search"
                aria-label="Search modules or filter records"
                placeholder="Search modules or records…"
                value={query}
                onFocus={() => setSearchOpen(true)}
                onChange={e => { setQuery(e.target.value); setSearchOpen(true); }}
              />
              {query && (
                <button type="button" className="topbar-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
                  <X size={13} />
                </button>
              )}
              {searchOpen && quickJumpMatches.length > 0 && (
                <div className="topbar-search-menu" role="listbox" aria-label="Quick module jump">
                  <div className="topbar-search-head">Quick jump</div>
                  {quickJumpMatches.map(({ name, Icon, group }) => (
                    <button
                      type="button"
                      key={name}
                      className="topbar-search-item"
                      onClick={() => { go(name); setQuery(''); }}
                    >
                      <Icon size={15} />
                      <span>{name}</span>
                      <small>{group}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="top-date"><CalendarDays size={15} /> {todayLabel}</div>
            <div className="notif-wrap" ref={notifRef}>
              <button
                className="icon-btn notification-btn"
                type="button"
                aria-expanded={notifOpen}
                aria-haspopup="menu"
                aria-label={`Notifications${unreadNotifications ? `, ${unreadNotifications} unread` : ''}`}
                onClick={() => { setNotifOpen(o => !o); setUserMenuOpen(false); }}
              >
                <Bell size={18} />{unreadNotifications > 0 && <i />}
              </button>
              {notifOpen && (
                <div className="notif-popover" role="dialog" aria-label="Recent notifications">
                  <div className="notif-popover-head">
                    <b>Notifications</b>
                    <span className={`status ${unreadNotifications > 0 ? 'pending' : 'active'}`}>
                      {unreadNotifications > 0 ? `${unreadNotifications} unread` : 'All read'}
                    </span>
                  </div>
                  <div className="notif-popover-list">
                    {dashData.notifications.slice(0, 8).map(n => {
                      const isImportant = /urgent|overdue|rejected|deleted|edited|correction|alert|warning/i.test(`${n.title || ''} ${n.body || ''}`);
                      const targetPage = inferNotificationPage(n);
                      return (
                        <div className={`notif-item ${n.read_at ? '' : 'unread'} ${isImportant ? 'important' : ''}`} key={n.id}>
                          <span className={`notif-dot ${n.read_at ? 'read' : ''}`} aria-hidden="true" />
                          <button
                            type="button"
                            className="notif-copy notif-link-btn"
                            onClick={() => { if (!n.read_at) markNotificationRead(n.id); go(targetPage); }}
                          >
                            <div className="notif-title-row">
                              <b>{n.title || 'Notification'}</b>
                              {isImportant && <span className="status pending">Priority</span>}
                            </div>
                            {n.body && <p>{n.body}</p>}
                            <small>{formatTimeAgo(n.created_at)} · Open {targetPage}</small>
                          </button>
                          {!n.read_at && (
                            <button
                              type="button"
                              className="notif-mark-btn"
                              title="Mark as read"
                              onClick={() => markNotificationRead(n.id)}
                            >
                              <CheckCircle2 size={14} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                    {!dashData.notifications.length && (
                      <div className="notif-empty">No notifications yet.</div>
                    )}
                  </div>
                  <button type="button" className="secondary full small" onClick={() => go('Notifications')}>
                    Open notifications center
                  </button>
                </div>
              )}
            </div>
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
              <DirectorDashboard
                role={role}
                displayName={displayName}
                branch={branch}
                setBranch={setBranch}
                stats={stats}
                chart={chart}
                chartRange={chartRange}
                setChartRange={setChartRange}
                branchSnapshots={branchSnapshots}
                recentActivities={recentActivities}
                pendingCounts={pendingCounts}
                attendanceStats={attendanceStats}
                go={go}
              />
            ) : (
              <RoleDashboard profile={profile} go={go} branch={branch} session={session} />
            )
          ) : (
            <ManagementWorkspace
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

createRoot(document.getElementById('root')).render(<React.StrictMode><AppErrorBoundary><App /></AppErrorBoundary></React.StrictMode>);
