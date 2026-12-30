import React, { useEffect, useMemo, useState } from 'react';
import { Award, BookOpen, CalendarDays, ClipboardCheck, GraduationCap, Mail, MapPin, Pencil, Phone, UserCheck, Users, X } from 'lucide-react';
import { listRecords } from '../supabase.js';
import { DAYS } from '../utils/timetableScheduler.js';
import { formatDate, formatRole, getInitials } from '../utils/format.js';

export function RecordProfileModal({ mode, record, cells, columns, title, ctx, onClose, onEdit, onNavigate }) {
  const [loading, setLoading] = useState(mode !== 'record');
  const [loadError, setLoadError] = useState('');
  const [enrolments, setEnrolments] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [examMarks, setExamMarks] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [timetable, setTimetable] = useState([]);
  const [availability, setAvailability] = useState([]);

  useEffect(() => {
    const onKeyDown = e => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    if (mode === 'record' || !record?.id || !ctx?.session?.access_token) {
      setLoading(false);
      return () => { active = false; };
    }
    setLoading(true);
    setLoadError('');

    const run = async () => {
      if (mode === 'student') {
        const [enrolRows, attRows, markRows] = await Promise.all([
          listRecords('class_enrolments', ctx.session, {
            select: 'class_id,enrolled_at,ended_at,classes(name,academic_year)',
            filters: { student_id: `eq.${record.id}` },
            order: 'enrolled_at.desc',
            limit: 30
          }).catch(() => []),
          listRecords('attendance_records', ctx.session, {
            select: 'id,attendance_date,status,subject,class_id',
            filters: { student_id: `eq.${record.id}` },
            order: 'attendance_date.desc',
            limit: 120
          }).catch(() => []),
          listRecords('examination_marks', ctx.session, {
            select: 'id,marks,maximum_marks,subject,published_at',
            filters: { student_id: `eq.${record.id}` },
            order: 'created_at.desc',
            limit: 25
          }).catch(() => [])
        ]);
        if (!active) return;
        setEnrolments(enrolRows);
        setAttendance(attRows);
        setExamMarks(markRows);
      } else {
        const [assignRows, ttRows, slotRows] = await Promise.all([
          listRecords('teacher_class_assignments', ctx.session, {
            select: 'id,class_id,subject,is_active,classes(name,academic_year)',
            filters: { teacher_id: `eq.${record.id}` },
            order: 'created_at.desc',
            limit: 50
          }).catch(() => []),
          listRecords('timetable_entries', ctx.session, {
            select: 'id,class_id,subject,starts_at,ends_at,classroom,status,classes(name)',
            filters: { teacher_id: `eq.${record.id}` },
            order: 'starts_at.asc',
            limit: 60
          }).catch(() => []),
          listRecords('teacher_availability_slots', ctx.session, {
            select: 'id,weekday,slot_start,slot_end,is_available',
            filters: { teacher_id: `eq.${record.id}` },
            order: 'weekday.asc,slot_start.asc',
            limit: 60
          }).catch(() => [])
        ]);
        if (!active) return;
        setAssignments(assignRows);
        setTimetable(ttRows);
        setAvailability(slotRows);
      }
    };

    run()
      .catch(err => { if (active) setLoadError(err?.message || 'Unable to load profile details.'); })
      .finally(() => { if (active) setLoading(false); });

    return () => { active = false; };
  }, [mode, record?.id, ctx?.session]);

  const branchName = useMemo(
    () => ctx?.branches?.find(b => b.id === record?.branch_id)?.name || '—',
    [ctx?.branches, record?.branch_id]
  );

  const divisionName = useMemo(
    () => ctx?.divisions?.find(d => d.id === record?.division_id)?.name || '—',
    [ctx?.divisions, record?.division_id]
  );

  const teacherProfile = useMemo(
    () => (mode === 'teacher' ? ctx?.profiles?.find(p => p.id === record?.user_id) : null),
    [mode, ctx?.profiles, record?.user_id]
  );

  const displayName = mode === 'student'
    ? (record?.full_name || record?.student_number || 'Student')
    : mode === 'teacher'
      ? (teacherProfile?.full_name || record?.employee_number || 'Teacher')
      : String(cells?.[1] || cells?.[0] || title || 'Record Details');

  const statusText = mode === 'student'
    ? formatRole(record?.status)
    : mode === 'teacher'
      ? formatRole(record?.employment_status)
      : String(cells?.[cells.length - 1] || 'Active');
  const statusTone = /inactive|ended|suspended|rejected|absent|overdue|reversal/i.test(statusText) ? 'danger' : (/leave|pending|unread|draft/i.test(statusText) ? 'pending' : 'active');

  const attendanceStats = useMemo(() => {
    const total = attendance.length;
    const present = attendance.filter(a => a.status === 'present').length;
    const late = attendance.filter(a => a.status === 'late').length;
    const absent = attendance.filter(a => a.status === 'absent').length;
    const pct = total ? Math.round(((present + late) / total) * 100) : 0;
    return { total, present, late, absent, pct };
  }, [attendance]);

  const performanceStats = useMemo(() => {
    const scored = examMarks.filter(m => Number(m.maximum_marks) > 0);
    if (!scored.length) return { avgPct: 0, count: 0 };
    const totalPct = scored.reduce((s, m) => s + (Number(m.marks) / Number(m.maximum_marks)) * 100, 0);
    return { avgPct: Math.round(totalPct / scored.length), count: scored.length };
  }, [examMarks]);

  const teacherWorkload = useMemo(() => {
    const activeAssignments = assignments.filter(a => a.is_active !== false);
    const activeLessons = timetable.filter(t => t.status !== 'cancelled');
    const weeklyHours = activeLessons.reduce((sum, t) => {
      const diff = (new Date(t.ends_at).getTime() - new Date(t.starts_at).getTime()) / 3600000;
      return sum + (Number.isFinite(diff) && diff > 0 ? diff : 1);
    }, 0);
    const preferredCount = availability.filter(s => s.is_available !== false).length;
    return {
      classCount: activeAssignments.length,
      lessonCount: activeLessons.length,
      weeklyHours: Math.round(weeklyHours * 10) / 10,
      preferredCount
    };
  }, [assignments, timetable, availability]);

  if (!record) return null;

  return (
    <div
      className="erp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="erp-modal erp-profile-modal">
        <div className="erp-profile-head">
          <div className="erp-profile-identity">
            <div className="erp-profile-avatar">
              {record.photo_url
                ? <img src={record.photo_url} alt={displayName} />
                : getInitials(displayName)}
            </div>
            <div>
              <div className="erp-profile-tags">
                <span className="id-cell">
                  {mode === 'student' ? (record.student_number || 'Student') : mode === 'teacher' ? (record.employee_number || 'Staff') : String(cells?.[0] || title)}
                </span>
                <span className={`status ${statusTone}`}>{statusText}</span>
              </div>
              <h3 id="profile-modal-title">{displayName}</h3>
              <p>
                {mode === 'record'
                  ? `${title || 'Workspace'} record overview`
                  : `${branchName}${mode === 'student' && divisionName !== '—' ? ` · ${divisionName}` : ''}${mode === 'teacher' && record.qualifications ? ` · ${record.qualifications}` : ''}`}
              </p>
            </div>
          </div>
          <button className="more-btn" type="button" onClick={onClose} aria-label="Close profile modal">
            <X size={16} />
          </button>
        </div>

        {loadError && <div className="notice error" role="alert">{loadError}</div>}

        {mode === 'record' ? (
          <div className="erp-profile-body">
            <div className="erp-profile-section">
              <h4>Record Fields</h4>
              <div className="erp-profile-facts">
                {(columns || []).map((col, idx) => (
                  <div key={col} className={idx === (columns.length - 1) ? 'full-span' : undefined}>
                    <span>{col}</span>
                    <b>{String(cells?.[idx] ?? '—')}</b>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : mode === 'student' ? (
          <div className="erp-profile-body">
            <div className="erp-profile-section">
              <h4>Personal & Contact Details</h4>
              <div className="erp-profile-facts">
                <div><span><CalendarDays size={13} /> Date of birth</span><b>{formatDate(record.date_of_birth)}</b></div>
                <div><span><Users size={13} /> Gender</span><b>{record.gender ? formatRole(record.gender) : '—'}</b></div>
                <div><span><Phone size={13} /> Phone</span><b>{record.phone || '—'}</b></div>
                <div><span><Mail size={13} /> Email</span><b>{record.email || '—'}</b></div>
                <div className="full-span"><span><MapPin size={13} /> Address</span><b>{record.address || '—'}</b></div>
              </div>
            </div>

            <div className="erp-profile-section">
              <div className="erp-profile-section-head">
                <h4><ClipboardCheck size={15} /> Attendance Overview</h4>
                <b>{loading ? '…' : `${attendanceStats.pct}% attendance rate`}</b>
              </div>
              <div className="erp-progress-track" aria-hidden="true">
                <i style={{ width: `${attendanceStats.pct}%` }} />
              </div>
              <div className="erp-profile-kpis">
                <div><span>Present</span><b>{attendanceStats.present}</b></div>
                <div><span>Late</span><b>{attendanceStats.late}</b></div>
                <div><span>Absent</span><b>{attendanceStats.absent}</b></div>
                <div><span>Total logs</span><b>{attendanceStats.total}</b></div>
              </div>
            </div>

            <div className="erp-profile-section">
              <div className="erp-profile-section-head">
                <h4><Award size={15} /> Performance & Results</h4>
                <b>{loading ? '…' : `${performanceStats.avgPct}% avg (${performanceStats.count} exams)`}</b>
              </div>
              {loading ? (
                <p className="muted-inline">Loading examination marks…</p>
              ) : examMarks.length ? (
                <div className="erp-profile-list">
                  {examMarks.slice(0, 6).map(m => {
                    const pct = Number(m.maximum_marks) > 0 ? Math.round((Number(m.marks) / Number(m.maximum_marks)) * 100) : 0;
                    return (
                      <div className="erp-profile-list-item" key={m.id}>
                        <div>
                          <b>{m.subject || 'Subject'}</b>
                          <small>{m.published_at ? `Published ${formatDate(m.published_at)}` : 'Pending publication'}</small>
                        </div>
                        <span className={`status ${pct >= 50 ? 'active' : 'pending'}`}>
                          {m.marks} / {m.maximum_marks} ({pct}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted-inline">No examination marks recorded yet.</p>
              )}
            </div>

            <div className="erp-profile-section">
              <div className="erp-profile-section-head">
                <h4><GraduationCap size={15} /> Academic Enrolments</h4>
                <small>{enrolments.length} records</small>
              </div>
              {loading ? (
                <p className="muted-inline">Loading academic enrolments…</p>
              ) : enrolments.length ? (
                <div className="erp-profile-list">
                  {enrolments.map((enr, idx) => (
                    <div className="erp-profile-list-item" key={`${enr.class_id}-${idx}`}>
                      <div>
                        <b>{enr.classes?.name || 'Class'}</b>
                        <small>Enrolled {formatDate(enr.enrolled_at)}{enr.classes?.academic_year ? ` · ${enr.classes.academic_year}` : ''}</small>
                      </div>
                      <span className={`status ${enr.ended_at ? 'danger' : 'active'}`}>
                        {enr.ended_at ? `Ended ${formatDate(enr.ended_at)}` : 'Active'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted-inline">No class enrolments recorded yet.</p>
              )}
            </div>
          </div>
        ) : (
          <div className="erp-profile-body">
            <div className="erp-profile-section">
              <h4>Staff Details</h4>
              <div className="erp-profile-facts">
                <div><span><UserCheck size={13} /> Employee ID</span><b>{record.employee_number || '—'}</b></div>
                <div><span><Phone size={13} /> Phone</span><b>{record.phone || '—'}</b></div>
                <div><span><Mail size={13} /> Account Email</span><b>{teacherProfile?.email || '—'}</b></div>
                <div><span><BookOpen size={13} /> Qualifications</span><b>{record.qualifications || '—'}</b></div>
              </div>
            </div>

            <div className="erp-profile-section">
              <div className="erp-profile-section-head">
                <h4><ClipboardCheck size={15} /> Teaching Workload</h4>
                <small>{loading ? 'Loading…' : `${teacherWorkload.weeklyHours} scheduled hrs`}</small>
              </div>
              <div className="erp-profile-kpis">
                <div><span>Assigned classes</span><b>{teacherWorkload.classCount}</b></div>
                <div><span>Scheduled lessons</span><b>{teacherWorkload.lessonCount}</b></div>
                <div><span>Teaching hours</span><b>{teacherWorkload.weeklyHours}h</b></div>
                <div><span>Preferred slots</span><b>{teacherWorkload.preferredCount}</b></div>
              </div>
            </div>

            <div className="erp-profile-section">
              <div className="erp-profile-section-head">
                <h4><BookOpen size={15} /> Assigned Classes & Subjects</h4>
                <small>{assignments.length} assignments</small>
              </div>
              {loading ? (
                <p className="muted-inline">Loading assignments…</p>
              ) : assignments.length ? (
                <div className="erp-chip-list">
                  {assignments.map(a => (
                    <span className={`erp-chip ${a.is_active === false ? 'muted' : ''}`} key={a.id}>
                      <b>{a.classes?.name || 'Class'}</b>
                      <span>{a.subject || 'All subjects'}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="muted-inline">No classes assigned yet.</p>
              )}
            </div>

            <div className="erp-profile-section">
              <div className="erp-profile-section-head">
                <h4><CalendarDays size={15} /> Timetable Preview</h4>
                <small>{timetable.length} lessons</small>
              </div>
              {loading ? (
                <p className="muted-inline">Loading schedule…</p>
              ) : timetable.length ? (
                <div className="erp-profile-list">
                  {timetable.slice(0, 8).map(t => {
                    const start = new Date(t.starts_at);
                    const end = new Date(t.ends_at);
                    const dayName = DAYS[start.getDay()] || formatDate(t.starts_at);
                    const timeStr = `${start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}–${end.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
                    return (
                      <div className="erp-profile-list-item" key={t.id}>
                        <div>
                          <b>{t.subject} · {t.classes?.name || 'Class'}</b>
                          <small>{dayName} {timeStr}{t.classroom ? ` · Room ${t.classroom}` : ''}</small>
                        </div>
                        <span className={`status ${t.status === 'cancelled' ? 'danger' : (t.status === 'published' ? 'active' : 'pending')}`}>
                          {formatRole(t.status || 'scheduled')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="muted-inline">No timetable entries scheduled for this teacher.</p>
              )}
            </div>
          </div>
        )}

        <div className="erp-modal-actions">
          <button type="button" className="secondary" onClick={onClose}>Close</button>
          {mode === 'teacher' && onNavigate && (
            <button type="button" className="secondary" onClick={() => { onClose(); onNavigate('Timetable'); }}>
              <CalendarDays size={15} /> Open Timetable
            </button>
          )}
          {ctx?.canManageStudents && onEdit && (mode === 'student' || mode === 'teacher') && (
            <button type="button" className="primary" onClick={() => { onClose(); onEdit(record); }}>
              <Pencil size={15} /> Edit {mode === 'student' ? 'student' : 'teacher'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
