import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCheck, RefreshCw, Users } from 'lucide-react';
import { getBranches, listRecords, insertRecord } from './supabase.js';
import { todayISO } from './utils/format.js';

const today = todayISO;

export function AttendanceWorkspace({ branch, session, profile }) {
  const [branches, setBranches] = useState([]);
  const [teacher, setTeacher] = useState(null);
  const [classes, setClasses] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [enrolments, setEnrolments] = useState([]);
  const [existing, setExisting] = useState([]);
  const [batch, setBatch] = useState('');
  const [classId, setClassId] = useState('');
  const [subject, setSubject] = useState('');
  const [date, setDate] = useState(today());
  const [marked, setMarked] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const selectedBranch = branches.find(item => item.name === branch) || branches.find(item => item.id === teacher?.branch_id);
  const availableClasses = useMemo(() => classes.filter(item =>
    item.branch_id === selectedBranch?.id &&
    String(item.academic_year || 'Unassigned') === batch &&
    assignments.some(a => a.class_id === item.id)
  ), [classes, selectedBranch, batch, assignments]);
  const availableSubjects = useMemo(() => [...new Set(assignments
    .filter(a => a.class_id === classId && a.is_active && a.subject)
    .map(a => a.subject.trim()).filter(Boolean))].sort(), [assignments, classId]);
  const roster = useMemo(() => enrolments
    .filter(item => item.class_id === classId && (!item.ended_at || item.ended_at >= date))
    .map(item => item.students)
    .filter(student => student && student.status !== 'inactive')
    .sort((a, b) => String(a.student_number).localeCompare(String(b.student_number), undefined, { numeric: true })), [enrolments, classId, date]);
  const existingByStudent = useMemo(() => Object.fromEntries(existing.map(row => [row.student_id, row])), [existing]);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError('');
    try {
      const [branchRows, teacherRows, classRows] = await Promise.all([
        getBranches(session),
        listRecords('teachers', session, { select: 'id,branch_id,user_id,employment_status', filters: { user_id: 'eq.' + session.user.id }, limit: 20 }),
        listRecords('classes', session, { select: 'id,branch_id,name,academic_year,is_active', order: 'academic_year.desc,name.asc', limit: 500 })
      ]);
      const activeTeacher = teacherRows.find(row => row.employment_status === 'active') || teacherRows[0];
      setBranches(branchRows);
      setTeacher(activeTeacher || null);
      setClasses(classRows.filter(row => row.is_active));
      if (!activeTeacher) {
        setAssignments([]);
        setEnrolments([]);
        return;
      }
      const [assignmentRows, enrolmentRows] = await Promise.all([
        listRecords('teacher_class_assignments', session, {
          select: 'id,branch_id,teacher_id,class_id,subject,is_active',
          filters: { teacher_id: 'eq.' + activeTeacher.id, is_active: 'eq.true' },
          limit: 500
        }),
        listRecords('class_enrolments', session, {
          select: 'class_id,student_id,enrolled_at,ended_at,students(id,student_number,full_name,status)',
          order: 'enrolled_at.desc',
          limit: 2000
        })
      ]);
      setAssignments(assignmentRows.filter(row => row.is_active));
      setEnrolments(enrolmentRows);
    } catch (e) {
      setError(e.message || 'Unable to load attendance data.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!batch && classes.length) {
      const years = [...new Set(classes.filter(c => c.branch_id === selectedBranch?.id).map(c => String(c.academic_year || 'Unassigned')))].sort().reverse();
      if (years.length) setBatch(years[0]);
    }
  }, [classes, selectedBranch, batch]);

  useEffect(() => {
    if (classId && !availableClasses.some(item => item.id === classId)) {
      setClassId('');
      setSubject('');
    }
  }, [availableClasses, classId]);

  useEffect(() => {
    if (subject && !availableSubjects.includes(subject)) setSubject('');
  }, [availableSubjects, subject]);

  useEffect(() => {
    let active = true;
    async function loadExisting() {
      if (!classId || !subject || !date) { setExisting([]); return; }
      try {
        const rows = await listRecords('attendance_records', session, {
          select: 'id,student_id,status,subject',
          filters: { class_id: 'eq.' + classId, attendance_date: 'eq.' + date, subject: 'eq.' + subject },
          order: 'submitted_at.desc',
          limit: 1000
        });
        if (active) {
          setExisting(rows);
          setMarked(Object.fromEntries(rows.map(row => [row.student_id, row.status === 'present'])));
        }
      } catch (e) {
        if (active) setError(e.message || 'Unable to check existing attendance.');
      }
    }
    loadExisting();
    return () => { active = false; };
  }, [classId, subject, date, session]);

  const batches = useMemo(() => [...new Set(classes
    .filter(c => c.branch_id === selectedBranch?.id && assignments.some(a => a.class_id === c.id))
    .map(c => String(c.academic_year || 'Unassigned')))].sort().reverse(), [classes, selectedBranch, assignments]);

  const submit = async () => {
    if (!teacher || !selectedBranch || !classId || !subject || !date || !roster.length) return;
    const unsubmitted = roster.filter(student => !existingByStudent[student.id]);
    if (!unsubmitted.length) {
      setNotice('Attendance has already been submitted for every student in this class, subject and date.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await insertRecord('attendance_records', unsubmitted.map(student => ({
        branch_id: selectedBranch.id,
        class_id: classId,
        student_id: student.id,
        attendance_date: date,
        subject,
        status: marked[student.id] ? 'present' : 'absent',
        marked_by: session.user.id
      })), session);
      setNotice('Attendance submitted successfully.');
      const rows = await listRecords('attendance_records', session, {
        select: 'id,student_id,status,subject',
        filters: { class_id: 'eq.' + classId, attendance_date: 'eq.' + date, subject: 'eq.' + subject },
        order: 'submitted_at.desc',
        limit: 1000
      });
      setExisting(rows);
    } catch (e) {
      setError(e.message || 'Unable to submit attendance.');
    } finally {
      setSaving(false);
    }
  };

  const allMarked = roster.length > 0 && roster.every(student => Boolean(marked[student.id]));
  const setAll = checked => setMarked(current => Object.fromEntries(roster.map(student => [
    student.id, existingByStudent[student.id] ? current[student.id] : checked
  ])));

  return (
    <div className="attendance-workspace">
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">TEACHER WORKSPACE</div>
          <h1>Attendance Register</h1>
          <p>Select your batch, class and assigned subject to mark the student register.</p>
        </div>
        <button className="secondary" onClick={load} disabled={loading || saving}><RefreshCw size={16} /> Refresh</button>
      </div>
      <div className="welcome-strip compact">
        <div className="welcome-icon"><ClipboardCheck size={20} /></div>
        <div><b>{selectedBranch?.name || branch}</b><p>Only your active class and subject assignments are displayed.</p></div>
        <span className="live-status"><i /> LIVE REGISTER</span>
      </div>
      {error && <div className="notice"><AlertCircle size={16} />{error}</div>}
      {notice && <div className="notice success"><CheckCircle2 size={16} />{notice}</div>}
      {!loading && !teacher && <div className="notice"><AlertCircle size={16} />Your teacher profile is not linked to this login. Please contact the institution manager.</div>}
      <section className="panel attendance-filter-panel">
        <div className="attendance-select-grid">
          <label>Batch
            <select value={batch} onChange={e => { setBatch(e.target.value); setClassId(''); setSubject(''); }}>
              <option value="">Select batch</option>
              {batches.map(value => <option key={value} value={value}>{value === 'Unassigned' ? value : 'Batch ' + value}</option>)}
            </select>
          </label>
          <label>Class
            <select value={classId} onChange={e => { setClassId(e.target.value); setSubject(''); }} disabled={!batch}>
              <option value="">Select class</option>
              {availableClasses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>Subject
            <select value={subject} onChange={e => setSubject(e.target.value)} disabled={!classId}>
              <option value="">Select assigned subject</option>
              {availableSubjects.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>Attendance date
            <input type="date" value={date} onChange={e => setDate(e.target.value)} />
          </label>
        </div>
      </section>
      {subject && classId && (
        <section className="panel table-panel">
          <div className="table-toolbar">
            <div><h3>Student Attendance</h3><p>{roster.length} enrolled students · {subject}</p></div>
            <div className="table-actions"><button className="secondary small" onClick={() => setAll(true)}>Mark all present</button><button className="secondary small" onClick={() => setAll(false)}>Clear all</button></div>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>ENROLLMENT NO.</th><th>STUDENT NAME</th><th style={{ textAlign: 'center' }}>PRESENT</th><th>STATUS</th></tr></thead>
              <tbody>
                {roster.map(student => {
                  const saved = existingByStudent[student.id];
                  const checked = saved ? saved.status === 'present' : Boolean(marked[student.id]);
                  return <tr key={student.id}>
                    <td><span className="id-cell">{student.student_number}</span></td>
                    <td><b>{student.full_name}</b></td>
                    <td style={{ textAlign: 'center' }}><input type="checkbox" aria-label={'Mark ' + student.full_name + ' present'} checked={checked} disabled={Boolean(saved) || saving} onChange={e => setMarked(current => ({ ...current, [student.id]: e.target.checked }))} /></td>
                    <td><span className={'status ' + (saved ? 'active' : checked ? 'active' : 'pending')}>{saved ? (saved.status === 'present' ? 'Submitted · Present' : 'Submitted · Absent') : checked ? 'Present' : 'Absent'}</span></td>
                  </tr>;
                })}
                {!roster.length && <tr><td colSpan="4" style={{ textAlign: 'center', padding: 28 }}>No active student enrolments found for this class.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="table-bottom" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
            <span>{existing.length} already submitted · {roster.length - existing.length} remaining</span>
            <button className="primary" onClick={submit} disabled={saving || !roster.length || roster.every(student => Boolean(existingByStudent[student.id]))}>{saving ? 'Submitting…' : 'Submit attendance'}</button>
          </div>
        </section>
      )}
      {!loading && !subject && <div className="panel" style={{ padding: 30, textAlign: 'center', color: '#64748b' }}><Users size={22} /><p>Select your batch, class and subject to view the student list.</p></div>}
    </div>
  );
}
