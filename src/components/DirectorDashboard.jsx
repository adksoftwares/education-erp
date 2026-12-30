import React from 'react';
import {
  Building2, Download, Plus, GraduationCap, Users, Wallet, BadgeDollarSign,
  ArrowUpRight, ArrowDownRight, MoreHorizontal, ChevronRight, CheckCircle2,
  AlertCircle, ClipboardCheck, UserRound
} from 'lucide-react';
import { formatCurrency } from '../utils/format.js';

export function DirectorDashboard({
  role,
  displayName,
  branch,
  setBranch,
  stats,
  chart,
  chartRange,
  setChartRange,
  branchSnapshots,
  recentActivities,
  pendingCounts,
  attendanceStats,
  go
}) {
  return (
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
      <div className="quick-action-bar" role="navigation" aria-label="Dashboard quick actions">
        <button type="button" className="quick-action-pill" onClick={() => go('Timetable')}><ClipboardCheck size={14} /> Weekly timetable</button>
        <button type="button" className="quick-action-pill" onClick={() => go('Attendance')}><CheckCircle2 size={14} /> Attendance register</button>
        <button type="button" className="quick-action-pill" onClick={() => go('Fees & Payments')}><Wallet size={14} /> Fees & payments</button>
        <button type="button" className="quick-action-pill" onClick={() => go('Approvals')}><AlertCircle size={14} /> Pending approvals ({pendingCounts.total})</button>
      </div>
      <div className="stats-grid">
        <Stat title="Total students" value={stats.totalStudents.toLocaleString()} change={`${stats.activeStudents} active`} trend="up" note="in database" icon={GraduationCap} tone="blue" />
        <Stat title="Teaching staff" value={stats.totalTeachers.toLocaleString()} change={`${stats.activeTeachers} active`} trend="up" note="in database" icon={Users} tone="purple" />
        <Stat title="Fees collected" value={formatCurrency(stats.collected)} change={`${stats.paymentCount} receipts`} trend="up" note="recorded" icon={Wallet} tone="green" />
        <Stat title="Outstanding fees" value={formatCurrency(stats.outstanding)} change={`${stats.feeAccountCount} accounts`} trend="down" note="balance due" icon={BadgeDollarSign} tone="orange" />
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
      <div className="dashboard-charts-strip">
        <section className="panel compact">
          <div className="panel-head">
            <div><h3>Attendance breakdown</h3><p>Live register ratio across visible logs</p></div>
            <button className="text-link" onClick={() => go('Attendance')}>Open register <ArrowUpRight size={14} /></button>
          </div>
          <div className="report-bars">
            {[
              ['Present', attendanceStats?.present || 0, 1],
              ['Late', attendanceStats?.late || 0, 3],
              ['Absent', attendanceStats?.absent || 0, 2]
            ].map(([label, count, tone]) => {
              const total = Math.max(1, attendanceStats?.total || 0);
              const pct = Math.round((count / total) * 100);
              return (
                <div className="report-bar-row" key={label}>
                  <span className="report-bar-label">{label}</span>
                  <div className="report-bar-track" aria-hidden="true">
                    <i className={`tone-${tone}`} style={{ width: `${count ? Math.max(8, pct) : 0}%` }} />
                  </div>
                  <b className="report-bar-val">{count} ({pct}%)</b>
                </div>
              );
            })}
          </div>
        </section>
        <section className="panel compact">
          <div className="panel-head">
            <div><h3>Student & staff distribution</h3><p>Institutional enrolment and teaching roster share</p></div>
            <button className="text-link" onClick={() => go('Teachers')}>View staff <ArrowUpRight size={14} /></button>
          </div>
          <div className="report-bars">
            {branchSnapshots.map((b, idx) => {
              const totalPeople = Math.max(1, (stats.totalStudents || 0) + (stats.totalTeachers || 0));
              const count = (b.students || 0) + (b.teachers || 0);
              const pct = Math.round((count / totalPeople) * 100);
              return (
                <div className="report-bar-row" key={b.id}>
                  <span className="report-bar-label">{b.code || b.name}</span>
                  <div className="report-bar-track" aria-hidden="true">
                    <i className={`tone-${idx % 4}`} style={{ width: `${count ? Math.max(10, pct) : 0}%` }} />
                  </div>
                  <b className="report-bar-val">{b.students} std · {b.teachers} tch</b>
                </div>
              );
            })}
          </div>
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
