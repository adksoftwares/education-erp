export function formatCurrency(amount) {
  const n = Number(amount) || 0;
  if (n >= 1_000_000) return `Rs. ${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `Rs. ${(n / 1_000).toFixed(1)}K`;
  return `Rs. ${n.toLocaleString('en-US')}`;
}

export function getInitials(name) {
  const parts = String(name || 'User').trim().split(/\s+/);
  return parts.slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('') || 'U';
}

export function formatTimeAgo(iso) {
  if (!iso) return '';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function formatRole(role) {
  return String(role || '—').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}

export function todayISO(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const date = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${date.year}-${date.month}-${date.day}`;
}

export function buildMonthlySeries(payments, branches, monthsCount, now = new Date()) {
  const gsisId = branches.find(b => b.code === 'GSIS')?.id;
  const vaId = branches.find(b => b.code === 'VA')?.id;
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

export function computeDirectorStats(dashData, selectedBranchObj) {
  const scope = rows => (!selectedBranchObj ? rows : rows.filter(r => r.branch_id === selectedBranchObj.id));
  const scopedStudents = scope(dashData.students || []);
  const activeStudents = scopedStudents.filter(s => s.status === 'active').length;
  const scopedTeachers = scope(dashData.teachers || []);
  const activeTeachers = scopedTeachers.filter(t => t.employment_status === 'active').length;
  const scopedPayments = scope(dashData.payments || []);
  const scopedFees = scope(dashData.feeAccounts || []);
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
    outstanding,
    paymentCount: scopedPayments.length,
    feeAccountCount: scopedFees.length
  };
}
