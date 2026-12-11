import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, Clock3, Plus, RefreshCw, Save, Sparkles, Trash2, Users } from 'lucide-react';
import { getBranches, insertRecord, listRecords, rpc, updateRecord } from './supabase.js';
import './timetable.css';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOURS = Array.from({ length: 9 }, (_, i) => 9 + i);
const pad = n => String(n).padStart(2, '0');
const slotKey = (day, hour) => day + ':' + pad(hour) + ':00';
const localIso = (date, hour) => date + 'T' + pad(hour) + ':00:00+05:30';
const timeLabel = hour => pad(hour) + ':00 – ' + pad(hour + 1) + ':00';
const startOfWeek = value => {
  const d = new Date(value + 'T12:00:00');
  d.setDate(d.getDate() - d.getDay());
  return d.toISOString().slice(0, 10);
};
const addDays = (date, days) => {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
const getWeekday = date => new Date(date + 'T12:00:00').getDay();

function makeRequests() {
  return [{ id: crypto.randomUUID(), class_id: '', teacher_id: '', subject: '', sessions: '2', classroom: '' }];
}

export function TimetableWorkspace({ branch, session, profile }) {
  const role = profile?.system_role === 'director' ? 'director' : profile?.memberships?.[0]?.role || 'student';
  const isDirector = role === 'director';
  const memberships = profile?.memberships || [];
  const isManager = isDirector || memberships.some(m => m.role === 'branch_manager' && m.is_active);
  const isTeacher = memberships.some(m => m.role === 'teacher' && m.is_active);
  const isStudent = memberships.some(m => m.role === 'student' && m.is_active);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [availability, setAvailability] = useState([]);
  const [entries, setEntries] = useState([]);
  const [selectedSlots, setSelectedSlots] = useState([]);
  const [week, setWeek] = useState(() => startOfWeek(new Date().toISOString().slice(0, 10)));
  const [requests, setRequests] = useState(makeRequests);
  const [preview, setPreview] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [teacherId, setTeacherId] = useState('');

  const branchOptions = useMemo(() => isDirector ? branches : branches.filter(b => memberships.some(m => m.branch_id === b.id && m.role === 'branch_manager')), [branches, memberships, isDirector]);
  const activeBranchId = branchId || branchOptions.find(b => b.name === branch)?.id || branchOptions[0]?.id || '';

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true); setError('');
    try {
      const branchList = await getBranches(session);
      setBranches(branchList);
      const managed = isDirector ? branchList : branchList.filter(b => memberships.some(m => m.branch_id === b.id && m.role === 'branch_manager'));
      const ownMembership = memberships.find(m => m.role === 'teacher' || m.role === 'student');
      const target = isManager
        ? (managed.find(b => b.id === (branchId || managed.find(x => x.name === branch)?.id)) || managed[0])
        : branchList.find(b => b.id === ownMembership?.branch_id);
      const id = target?.id || '';
      setBranchId(id);
      if (!id) { setTeachers([]); setClasses([]); setEntries([]); setAvailability([]); return; }
      const [teacherRows, classRows, profileRows, timetableRows] = await Promise.all([
        listRecords('teachers', session, { select: 'id,branch_id,user_id,employee_number,employment_status', filters: { branch_id: 'eq.' + id }, order: 'employee_number.asc', limit: 500 }),
        listRecords('classes', session, { select: 'id,branch_id,name,is_active', filters: { branch_id: 'eq.' + id }, order: 'name.asc', limit: 500 }),
        listRecords('profiles', session, { select: 'id,full_name', limit: 1000 }),
        listRecords('timetable_entries', session, { select: 'id,branch_id,class_id,teacher_id,subject,classroom,starts_at,ends_at,status,recurrence_day_of_week,recurrence_start_time,recurrence_end_time,effective_from,effective_until', filters: { branch_id: 'eq.' + id }, order: 'starts_at.asc', limit: 2000 })
      ]);
      setTeachers(teacherRows.filter(t => t.employment_status === 'active'));
      setClasses(classRows.filter(c => c.is_active));
      setProfiles(profileRows);
      setEntries(timetableRows);
      const mine = teacherRows.find(t => t.user_id === session.user.id);
      setTeacherId(mine?.id || '');
      if (isManager || (isTeacher && mine)) {
        const avail = await listRecords('teacher_availability_slots', session, {
          select: 'id,branch_id,teacher_id,weekday,slot_start,slot_end,is_available',
          filters: { branch_id: 'eq.' + id },
          limit: 2000
        });
        setAvailability(avail);
        if (mine) setSelectedSlots(avail.filter(s => s.teacher_id === mine.id && s.is_available).map(s => slotKey(s.weekday, Number(String(s.slot_start).slice(0, 2)))));
      } else {
        setAvailability([]);
      }
    } catch (e) { setError(e.message || 'Timetable data could not be loaded.'); }
    finally { setLoading(false); }
  }, [session, isDirector, isManager, isTeacher, memberships, branch, branchId, week]);

  useEffect(() => { load(); }, [load]);

  const profileNames = useMemo(() => Object.fromEntries(profiles.map(p => [p.id, p.full_name])), [profiles]);
  const teacherName = id => {
    const t = teachers.find(x => x.id === id);
    return t ? profileNames[t.user_id] || t.employee_number : 'Teacher';
  };
  const className = id => classes.find(x => x.id === id)?.name || 'Class';
  const ownEntries = useMemo(() => entries.filter(e => {
    const date = e.recurrence_day_of_week == null ? new Date(e.starts_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }) : null;
    const occurs = e.recurrence_day_of_week != null
      ? Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 0)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 1)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 2)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 3)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 4)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 5)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 6))
      : date >= week && date <= addDays(week, 6);
    const inRange = e.recurrence_day_of_week == null || ((!e.effective_from || e.effective_from <= addDays(week, 6)) && (!e.effective_until || e.effective_until >= week));
    return occurs && inRange && e.status !== 'cancelled' && (!isTeacher || e.teacher_id === teacherId);
  }), [entries, week, isTeacher, teacherId]);
  const availableByTeacher = useMemo(() => {
    const map = new Map();
    availability.filter(a => a.is_available).forEach(a => map.set(a.teacher_id + ':' + slotKey(a.weekday, Number(String(a.slot_start).slice(0, 2))), true));
    return map;
  }, [availability]);

  const toggleSlot = (day, hour) => {
    const key = slotKey(day, hour);
    setSelectedSlots(prev => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key]);
  };

  const saveAvailability = async () => {
    if (!teacherId || !branchId) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const current = availability.filter(a => a.teacher_id === teacherId);
      const currentMap = new Map(current.map(a => [slotKey(a.weekday, Number(String(a.slot_start).slice(0, 2))), a]));
      const chosen = new Set(selectedSlots);
      for (const [key, row] of currentMap) {
        const should = chosen.has(key);
        if (Boolean(row.is_available) !== should) {
          await updateRecord('teacher_availability_slots', { id: 'eq.' + row.id }, { is_available: should }, session);
        }
      }
      for (const key of chosen) {
        if (currentMap.has(key)) continue;
        const [day, time] = key.split(':');
        const hour = Number(time);
        await insertRecord('teacher_availability_slots', {
          branch_id: branchId, teacher_id: teacherId, weekday: Number(day),
          slot_start: pad(hour) + ':00:00', slot_end: pad(hour + 1) + ':00:00', is_available: true
        }, session);
      }
      setNotice('Your weekly availability has been saved.');
      await load();
    } catch (e) { setError(e.message || 'Availability could not be saved.'); }
    finally { setSaving(false); }
  };

  const addRequest = () => setRequests(prev => [...prev, { id: crypto.randomUUID(), class_id: '', teacher_id: '', subject: '', sessions: '2', classroom: '' }]);
  const updateRequest = (id, patch) => setRequests(prev => prev.map(r => r.id === id ? { ...r, ...patch } : r));
  const removeRequest = id => setRequests(prev => prev.filter(r => r.id !== id));

  const generatePreview = () => {
    setError(''); setNotice('');
    if (!branchId) return setError('Select an institution.');
    const invalid = requests.find(r => !r.class_id || !r.teacher_id || !r.subject.trim() || Number(r.sessions) < 1 || Number(r.sessions) > 7);
    if (invalid) return setError('Every lesson row needs a batch, subject, teacher and 1–7 sessions per week.');
    const planned = [];
    const existingSlotKey = e => {
      const day = e.recurrence_day_of_week == null ? getWeekday(new Date(e.starts_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' })) : Number(e.recurrence_day_of_week);
      const hour = e.recurrence_start_time ? Number(String(e.recurrence_start_time).slice(0, 2)) : Number(new Date(e.starts_at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', hour12: false }));
      return day + ':' + pad(hour);
    };
    const activeEntries = entries.filter(e => e.status !== 'cancelled' && (e.recurrence_day_of_week == null
      ? (() => { const date = new Date(e.starts_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }); return date >= week && date <= addDays(week, 6); })()
      : ((!e.effective_from || e.effective_from <= addDays(week, 6)) && (!e.effective_until || e.effective_until >= week))));
    const teacherBusy = new Set(activeEntries.map(e => e.teacher_id + ':' + existingSlotKey(e)));
    const classBusy = new Set(activeEntries.map(e => e.class_id + ':' + existingSlotKey(e)));
    const roomBusy = new Set(activeEntries.filter(e => e.classroom).map(e => e.classroom.trim().toLowerCase() + ':' + existingSlotKey(e)));
    const candidates = Array.from({ length: 7 }, (_, day) => Array.from(HOURS, hour => ({ day, hour }))).flat();
    for (const request of requests) {
      let count = 0;
      const usedDays = new Set();
      for (const slot of candidates) {
        if (count >= Number(request.sessions)) break;
        const { day, hour } = slot;
        const key = request.teacher_id + ':' + slotKey(day, hour);
        if (!availableByTeacher.get(key)) continue;
        const date = addDays(week, day);
        const busyKey = day + ':' + pad(hour);
        if (teacherBusy.has(request.teacher_id + ':' + busyKey) || classBusy.has(request.class_id + ':' + busyKey)) continue;
        const roomKey = request.classroom.trim().toLowerCase() + ':' + busyKey;
        if (request.classroom.trim() && roomBusy.has(roomKey)) continue;
        if (usedDays.has(day)) continue;
        planned.push({
          branch_id: branchId, class_id: request.class_id, teacher_id: request.teacher_id,
          subject: request.subject.trim(), classroom: request.classroom.trim() || null,
          starts_at: localIso(date, hour), ends_at: localIso(date, hour + 1), status: 'published', recurrence_day_of_week: day, recurrence_start_time: pad(hour) + ':00:00', recurrence_end_time: pad(hour + 1) + ':00:00', effective_from: week, effective_until: null
        });
        teacherBusy.add(request.teacher_id + ':' + busyKey);
        classBusy.add(request.class_id + ':' + busyKey);
        if (request.classroom.trim()) roomBusy.add(roomKey);
        usedDays.add(day); count++;
      }
      if (count < Number(request.sessions)) return setError('Not enough free slots for ' + request.subject + ' / ' + className(request.class_id) + '. Found ' + count + ' of ' + request.sessions + '. Update teacher availability or reduce weekly sessions.');
    }
    setPreview(planned);
    setNotice(planned.length + ' timetable lessons generated. Review the preview and publish when ready.');
  };

  const publishPreview = async () => {
    if (!preview.length) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const saved = await rpc('publish_generated_timetable', { p_branch_id: branchId, p_entries: preview }, session);
      setNotice((Array.isArray(saved) ? saved.length : preview.length) + ' timetable lessons published.');
      setPreview([]);
      await load();
    } catch (e) { setError(e.message || 'Timetable could not be published. Check teacher availability and schedule conflicts.'); }
    finally { setSaving(false); }
  };

  const slotFor = entry => {
    const date = new Date(entry.starts_at);
    const localDate = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
    const day = entry.recurrence_day_of_week == null ? getWeekday(localDate) : Number(entry.recurrence_day_of_week);
    const hour = entry.recurrence_start_time ? Number(String(entry.recurrence_start_time).slice(0, 2)) : Number(date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', hour12: false }));
    return { day, hour };
  };

  if (loading) return <section className="panel tt-panel"><div className="tt-loading"><RefreshCw className="tt-spin" /> Loading timetable…</div></section>;

  return (
    <div className="tt-workspace">
      <div className="tt-heading">
        <div><span className="tt-eyebrow">ACADEMIC PLANNING</span><h2>Weekly timetable</h2><p>Teacher availability, automatic class allocation and student schedules.</p></div>
        <button className="secondary small" type="button" onClick={load}><RefreshCw size={15}/> Refresh</button>
      </div>
      {error && <div className="notice" role="alert"><AlertCircle size={16}/>{error}</div>}
      {notice && <div className="notice success" role="status"><CheckCircle2 size={16}/>{notice}</div>}
      <section className="panel tt-panel">
        <div className="tt-toolbar">
          {isManager && <label>Institution<select value={branchId} onChange={e => { setBranchId(e.target.value); setPreview([]); }}><option value="">Select institution</option>{branchOptions.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Week starting (Sunday)<input type="date" value={week} onChange={e => { setWeek(startOfWeek(e.target.value)); setPreview([]); }}/></label>
          <div className="tt-week-label"><CalendarDays size={16}/>{week} – {addDays(week, 6)}</div>
        </div>
      </section>

      {isTeacher && teacherId && (
        <section className="panel tt-panel">
          <div className="tt-section-head"><div><h3>My available hours</h3><p>Select every one-hour slot when you are free to teach. This repeats as your weekly availability.</p></div><button className="primary small" type="button" onClick={saveAvailability} disabled={saving}><Save size={15}/>{saving ? 'Saving…' : 'Save availability'}</button></div>
          <div className="tt-grid-wrap"><table className="tt-grid"><thead><tr><th>Time</th>{DAYS.map(d => <th key={d}>{d.slice(0,3)}</th>)}</tr></thead><tbody>{HOURS.map(hour => <tr key={hour}><th>{timeLabel(hour)}</th>{DAYS.map((d,day) => {const key=slotKey(day,hour);return <td key={key}><button type="button" aria-pressed={selectedSlots.includes(key)} className={'tt-slot ' + (selectedSlots.includes(key) ? 'selected' : '')} onClick={() => toggleSlot(day,hour)}>{selectedSlots.includes(key) ? 'Free' : '—'}</button></td>;})}</tr>)}</tbody></table></div>
          <div className="tt-grid-legend"><span><i className="free"/> Available to allocate</span><span>63 slots per week · 09:00–18:00</span></div>
        </section>
      )}

      {isManager && (
        <>
          <section className="panel tt-panel">
            <div className="tt-section-head"><div><h3>Teacher availability overview</h3><p>Availability is managed by each teacher in their own account.</p></div><span className="tt-count"><Users size={14}/>{teachers.length} teachers</span></div>
            <div className="tt-availability-list">{teachers.map(t => {
              const free = availability.filter(a => a.teacher_id === t.id && a.is_available).length;
              return <div key={t.id}><b>{teacherName(t.id)}</b><span>{free} / 63 free slots</span><div className="tt-meter"><i style={{width:(free/63*100)+'%'}}/></div></div>;
            })}{!teachers.length && <p className="tt-empty">No active teachers in this institution yet.</p>}</div>
          </section>
          <section className="panel tt-panel">
            <div className="tt-section-head"><div><h3>Automatic timetable builder</h3><p>Add every batch and subject. The planner uses teacher free slots and avoids clashes.</p></div><button className="secondary small" type="button" onClick={addRequest}><Plus size={15}/> Add subject</button></div>
            <div className="tt-request-list">{requests.map((r,index) => (
              <div className="tt-request-row" key={r.id}>
                <div className="tt-request-index">{index+1}</div>
                <label>Batch / Class<select value={r.class_id} onChange={e => updateRequest(r.id,{class_id:e.target.value})}><option value="">Select class</option>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                <label>Subject<input value={r.subject} onChange={e=>updateRequest(r.id,{subject:e.target.value})} placeholder="e.g. Mathematics"/></label>
                <label>Teacher<select value={r.teacher_id} onChange={e=>updateRequest(r.id,{teacher_id:e.target.value})}><option value="">Select teacher</option>{teachers.map(t=><option key={t.id} value={t.id}>{teacherName(t.id)}</option>)}</select></label>
                <label>Lessons / week<select value={r.sessions} onChange={e=>updateRequest(r.id,{sessions:e.target.value})}>{[1,2,3,4,5,6,7].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
                <label>Room<input value={r.classroom} onChange={e=>updateRequest(r.id,{classroom:e.target.value})} placeholder="Optional"/></label>
                <button className="tt-remove" type="button" aria-label="Remove subject" onClick={()=>removeRequest(r.id)} disabled={requests.length===1}><Trash2 size={16}/></button>
              </div>
            ))}</div>
            <div className="tt-builder-footer"><span><Clock3 size={15}/> 7 days · 09:00–18:00 · 1-hour lessons</span><button className="primary" type="button" onClick={generatePreview}><Sparkles size={16}/> Generate timetable</button></div>
          </section>
          {preview.length>0 && <section className="panel tt-panel"><div className="tt-section-head"><div><h3>Generated timetable preview</h3><p>{preview.length} lessons found without teacher, class or room conflicts.</p></div><button className="primary" type="button" onClick={publishPreview} disabled={saving}><CheckCircle2 size={16}/>{saving?'Publishing…':'Publish timetable'}</button></div><div className="tt-preview-list">{preview.map((p,i)=><div key={i}><b>{DAYS[getWeekday(p.starts_at.slice(0,10))]} · {p.starts_at.slice(11,16)}</b><span>{p.subject} · {className(p.class_id)} · {teacherName(p.teacher_id)}</span></div>)}</div></section>}
        </>
      )}

      <section className="panel tt-panel">
        <div className="tt-section-head"><div><h3>{isStudent ? 'My class timetable' : isTeacher ? 'My teaching timetable' : 'Published timetable'}</h3><p>{isStudent ? 'Only published lessons for your enrolled classes are shown.' : 'Weekly class schedule for the selected institution.'}</p></div><span className="tt-count">{ownEntries.length} lessons</span></div>
        <div className="tt-week-grid">{DAYS.map((day,d)=> {
          const dayEntries=ownEntries.filter(e=>slotFor(e).day===d).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
          return <div className="tt-day-column" key={day}><h4>{day}</h4>{dayEntries.map(e=><article className="tt-lesson" key={e.id}><b>{e.recurrence_start_time ? String(e.recurrence_start_time).slice(0,5) : e.starts_at ? new Date(e.starts_at).toLocaleTimeString('en-GB',{timeZone:'Asia/Colombo',hour:'2-digit',minute:'2-digit'}) : ''}</b><strong>{e.subject}</strong><span>{className(e.class_id)}</span>{!isTeacher && <small>{teacherName(e.teacher_id)}</small>}{e.classroom && <small>Room {e.classroom}</small>}</article>)}{!dayEntries.length&&<p className="tt-no-class">No classes</p>}</div>;
        })}</div>
      </section>
    </div>
  );
}
