import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Bell, CalendarDays, CheckCircle2, Clock3, Download, FileSpreadsheet, Pencil, Plus, RefreshCw, Save, Search, Sparkles, Trash2, Users, X } from 'lucide-react';
import { getBranches, insertRecord, listRecords, rpc, updateRecord } from './supabase.js';
import { exportRowsCsv, exportRowsPdf } from './reports.jsx';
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

function createEmptyRequest() {
  return { id: crypto.randomUUID(), class_id: '', teacher_id: '', subject: '', customSubject: false, sessions: '2', hours: '1', classroom: '' };
}

function makeRequests() {
  return [createEmptyRequest()];
}

function mergeConsecutiveBlocks(items, getSlot) {
  const sorted = [...items].sort((a, b) => {
    const sa = getSlot(a);
    const sb = getSlot(b);
    return (sa.day - sb.day) || (sa.hour - sb.hour);
  });
  const merged = [];
  for (const item of sorted) {
    const { day, hour } = getSlot(item);
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.day === day &&
      prev.endHour === hour &&
      prev.class_id === item.class_id &&
      prev.teacher_id === item.teacher_id &&
      prev.subject === item.subject &&
      (prev.classroom || '') === (item.classroom || '')
    ) {
      prev.endHour = hour + 1;
      prev.items.push(item);
    } else {
      merged.push({ ...item, day, startHour: hour, endHour: hour + 1, items: [item] });
    }
  }
  return merged;
}

function entrySlot(entry) {
  if (entry.recurrence_day_of_week != null && entry.recurrence_start_time) {
    return {
      day: Number(entry.recurrence_day_of_week),
      hour: Number(String(entry.recurrence_start_time).slice(0, 2))
    };
  }
  const date = new Date(entry.starts_at);
  const localDate = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  const day = entry.recurrence_day_of_week == null ? getWeekday(localDate) : Number(entry.recurrence_day_of_week);
  const hour = entry.recurrence_start_time
    ? Number(String(entry.recurrence_start_time).slice(0, 2))
    : Number(date.toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', hour12: false }));
  return { day, hour };
}

export function TimetableWorkspace({ branch, session, profile }) {
  const role = profile?.system_role === 'director' ? 'director' : profile?.memberships?.[0]?.role || 'student';
  const isDirector = role === 'director';
  const memberships = profile?.memberships || [];
  const isManager = isDirector || memberships.some(m => m.role === 'branch_manager' && m.is_active !== false);
  const isTeacher = memberships.some(m => m.role === 'teacher' && m.is_active !== false);
  const isStudent = memberships.some(m => m.role === 'student' && m.is_active !== false);
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [divisions, setDivisions] = useState([]);
  const [courses, setCourses] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [classes, setClasses] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [availability, setAvailability] = useState([]);
  const [entries, setEntries] = useState([]);
  const [enrolledClassIds, setEnrolledClassIds] = useState(null);
  const [selectedSlots, setSelectedSlots] = useState([]);
  const [week, setWeek] = useState(() => startOfWeek(new Date().toISOString().slice(0, 10)));
  const [requests, setRequests] = useState(makeRequests);
  const [preview, setPreview] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [teacherId, setTeacherId] = useState('');
  const [tab, setTab] = useState(() => isManager ? 'generate' : 'view');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [filterTeacherId, setFilterTeacherId] = useState('');
  const [viewMode, setViewMode] = useState('table');
  const [alerts, setAlerts] = useState([]);
  const [editState, setEditState] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const branchOptions = useMemo(() => isDirector ? branches : branches.filter(b => memberships.some(m => m.branch_id === b.id && m.role === 'branch_manager')), [branches, memberships, isDirector]);
  const activeTab = isManager ? (tab === 'availability' ? 'view' : tab) : isTeacher ? (tab === 'generate' ? 'view' : tab) : 'view';

  const prevBranchPropRef = useRef(branch);

  useEffect(() => {
    if (prevBranchPropRef.current === branch) return;
    prevBranchPropRef.current = branch;
    if (!branch || branch === 'All branches' || !branchOptions.length) return;
    const matched = branchOptions.find(b => b.name === branch);
    if (matched) {
      setBranchId(matched.id);
      setPreview([]);
      setFilterClassId('');
      setFilterTeacherId('');
    }
  }, [branch, branchOptions]);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true); setError('');
    try {
      const branchList = await getBranches(session);
      setBranches(branchList);
      const managed = isDirector ? branchList : branchList.filter(b => memberships.some(m => m.branch_id === b.id && m.role === 'branch_manager'));
      const ownMembership = memberships.find(m => m.role === 'teacher' || m.role === 'student' || m.role === 'parent');
      const target = isManager
        ? (managed.find(b => b.id === (branchId || managed.find(x => x.name === branch)?.id)) || managed[0])
        : branchList.find(b => b.id === ownMembership?.branch_id);
      const id = target?.id || '';
      setBranchId(id);
      if (!id) { setDivisions([]); setCourses([]); setTeachers([]); setClasses([]); setAssignments([]); setEntries([]); setAvailability([]); setEnrolledClassIds(null); setAlerts([]); return; }
      const [divisionRows, courseRows, teacherRows, classRows, assignmentRows, profileRows, timetableRows, alertRows] = await Promise.all([
        listRecords('divisions', session, { select: 'id,branch_id,name', filters: { branch_id: 'eq.' + id }, order: 'name.asc', limit: 200 }).catch(() => []),
        listRecords('courses', session, { select: 'id,branch_id,name', filters: { branch_id: 'eq.' + id }, order: 'name.asc', limit: 300 }).catch(() => []),
        listRecords('teachers', session, { select: 'id,branch_id,user_id,employee_number,employment_status', filters: { branch_id: 'eq.' + id }, order: 'employee_number.asc', limit: 500 }).catch(() => []),
        listRecords('classes', session, { select: 'id,branch_id,division_id,course_id,name,academic_year,is_active', filters: { branch_id: 'eq.' + id }, order: 'name.asc', limit: 500 }),
        listRecords('teacher_class_assignments', session, { select: 'id,branch_id,teacher_id,class_id,subject,is_active', filters: { branch_id: 'eq.' + id, is_active: 'eq.true' }, limit: 1000 }).catch(() => []),
        listRecords('profiles', session, { select: 'id,full_name', limit: 1000 }).catch(() => []),
        listRecords('timetable_entries', session, { select: 'id,branch_id,class_id,teacher_id,subject,classroom,starts_at,ends_at,status,recurrence_day_of_week,recurrence_start_time,recurrence_end_time,effective_from,effective_until', filters: { branch_id: 'eq.' + id }, order: 'starts_at.asc', limit: 2000 }),
        isManager
          ? listRecords('notifications', session, {
              select: 'id,branch_id,title,body,read_at,created_at',
              filters: { read_at: 'is.null', title: 'ilike.Timetable %' },
              order: 'created_at.desc',
              limit: 6
            }).catch(() => [])
          : Promise.resolve([])
      ]);
      setDivisions(divisionRows);
      setCourses(courseRows);
      setTeachers(teacherRows.filter(t => t.employment_status === 'active'));
      setClasses(classRows.filter(c => c.is_active));
      setAssignments(assignmentRows.filter(a => a.is_active && a.subject));
      setProfiles(profileRows);
      setEntries(timetableRows);
      setAlerts(alertRows);
      const mine = teacherRows.find(t => t.user_id === session.user.id);
      setTeacherId(mine?.id || '');

      if (!isManager && !isTeacher && isStudent) {
        const studentRows = await listRecords('students', session, {
          select: 'id,branch_id,linked_user_id',
          filters: { linked_user_id: 'eq.' + session.user.id, branch_id: 'eq.' + id },
          limit: 10
        }).catch(() => []);
        const studentIds = studentRows.map(s => s.id);
        if (studentIds.length) {
          const enrolments = await listRecords('class_enrolments', session, {
            select: 'class_id,student_id,ended_at',
            filters: { student_id: 'in.(' + studentIds.join(',') + ')' },
            limit: 200
          }).catch(() => []);
          const todayIso = new Date().toISOString().slice(0, 10);
          setEnrolledClassIds(new Set(enrolments.filter(en => !en.ended_at || en.ended_at >= todayIso).map(en => en.class_id)));
        } else {
          setEnrolledClassIds(new Set());
        }
      } else {
        setEnrolledClassIds(null);
      }

      if (isManager || (isTeacher && mine)) {
        const avail = await listRecords('teacher_availability_slots', session, {
          select: 'id,branch_id,teacher_id,weekday,slot_start,slot_end,is_available',
          filters: { branch_id: 'eq.' + id },
          order: 'weekday.asc,slot_start.asc',
          limit: 2000
        });
        setAvailability(avail);
        if (mine) setSelectedSlots(avail.filter(s => s.teacher_id === mine.id && s.is_available).map(s => slotKey(s.weekday, Number(String(s.slot_start).slice(0, 2)))));
      } else {
        setAvailability([]);
      }
    } catch (e) { setError(e.message || 'Timetable data could not be loaded.'); }
    finally { setLoading(false); }
  }, [session, isDirector, isManager, isTeacher, isStudent, memberships, branch, branchId, week]);

  useEffect(() => { load(); }, [load]);

  const profileNames = useMemo(() => Object.fromEntries(profiles.map(p => [p.id, p.full_name])), [profiles]);
  const branchName = id => branches.find(b => b.id === id)?.name || branch || 'Institution';
  const teacherName = id => {
    const t = teachers.find(x => x.id === id);
    if (t && profileNames[t.user_id]) return profileNames[t.user_id];
    if (id && id === teacherId && profile?.full_name) return profile.full_name;
    return t?.employee_number || 'Teacher';
  };
  const classRecord = id => classes.find(x => x.id === id);
  const className = id => classRecord(id)?.name || 'Class';
  const batchName = id => {
    const cls = classRecord(id);
    if (!cls) return '—';
    const divName = divisions.find(d => d.id === cls.division_id)?.name;
    const courseName = courses.find(c => c.id === cls.course_id)?.name;
    const parts = [divName, courseName].filter(Boolean);
    if (parts.length) return parts.join(' · ');
    return cls.academic_year ? 'Batch ' + cls.academic_year : '—';
  };
  const yearLabel = entry => {
    const cls = classRecord(entry.class_id);
    return cls?.academic_year || (entry.effective_from ? String(entry.effective_from).slice(0, 4) : (entry.starts_at ? String(entry.starts_at).slice(0, 4) : '—'));
  };
  const ownEntries = useMemo(() => entries.filter(e => {
    const date = e.recurrence_day_of_week == null ? new Date(e.starts_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }) : null;
    const occurs = e.recurrence_day_of_week != null
      ? Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 0)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 1)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 2)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 3)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 4)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 5)) || Number(e.recurrence_day_of_week) === getWeekday(addDays(week, 6))
      : date >= week && date <= addDays(week, 6);
    const inRange = e.recurrence_day_of_week == null || ((!e.effective_from || e.effective_from <= addDays(week, 6)) && (!e.effective_until || e.effective_until >= week));
    if (!occurs || !inRange || e.status !== 'published') return false;
    if (!isManager && isTeacher) return e.teacher_id === teacherId;
    if (!isManager && !isTeacher && isStudent && enrolledClassIds) return enrolledClassIds.has(e.class_id);
    return true;
  }), [entries, week, isManager, isTeacher, isStudent, teacherId, enrolledClassIds]);
  const activeAllocatedEntries = useMemo(() => entries.filter(e => {
    if (e.status === 'cancelled') return false;
    if (e.recurrence_day_of_week != null) return true;
    const date = new Date(e.starts_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
    return date >= week && date <= addDays(week, 6);
  }), [entries, week]);

  const teacherAllocatedMap = useMemo(() => {
    const map = new Map();
    activeAllocatedEntries.forEach(e => {
      const { day, hour } = entrySlot(e);
      map.set(e.teacher_id + ':' + slotKey(day, hour), e);
    });
    return map;
  }, [activeAllocatedEntries]);

  const availableByTeacher = useMemo(() => {
    const map = new Map();
    availability.filter(a => a.is_available).forEach(a => {
      const k = a.teacher_id + ':' + slotKey(a.weekday, Number(String(a.slot_start).slice(0, 2)));
      if (!teacherAllocatedMap.has(k)) map.set(k, true);
    });
    return map;
  }, [availability, teacherAllocatedMap]);

  const teacherSlotStats = tId => {
    const preferred = availability.filter(a => a.teacher_id === tId && a.is_available);
    const remaining = preferred.filter(a => !teacherAllocatedMap.has(tId + ':' + slotKey(a.weekday, Number(String(a.slot_start).slice(0, 2))))).length;
    const allocated = activeAllocatedEntries.filter(e => e.teacher_id === tId).length;
    return { preferred: preferred.length, remaining, allocated };
  };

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

  const getAssignedSubjects = (tId, cId) => {
    if (!tId) return [];
    const byTeacher = assignments.filter(a => a.teacher_id === tId && a.subject?.trim());
    const exactClass = cId ? byTeacher.filter(a => a.class_id === cId) : [];
    const pool = exactClass.length ? exactClass : byTeacher;
    return [...new Set(pool.map(a => a.subject.trim()))].sort((a, b) => a.localeCompare(b));
  };

  const addRequest = () => setRequests(prev => [createEmptyRequest(), ...prev]);
  const updateRequest = (id, patch) => setRequests(prev => prev.map(r => r.id === id ? { ...r, ...patch } : r));
  const removeRequest = id => setRequests(prev => prev.filter(r => r.id !== id));

  const generatePreview = () => {
    setError(''); setNotice('');
    if (!branchId) return setError('Select an institution.');
    const invalid = requests.find(r => !r.class_id || !r.teacher_id || !r.subject.trim() || Number(r.sessions) < 1 || Number(r.sessions) > 7 || Number(r.hours || 1) < 1 || Number(r.hours || 1) > 4);
    if (invalid) return setError('Every lesson row needs a batch, subject, teacher, 1–7 sessions per week and 1–4 hours per class.');
    const planned = [];
    const existingSlotKey = e => {
      const { day, hour } = entrySlot(e);
      return day + ':' + pad(hour);
    };
    const teacherBusy = new Set(activeAllocatedEntries.map(e => e.teacher_id + ':' + existingSlotKey(e)));
    const classBusy = new Set(activeAllocatedEntries.map(e => e.class_id + ':' + existingSlotKey(e)));
    const roomBusy = new Set(activeAllocatedEntries.filter(e => e.classroom).map(e => e.classroom.trim().toLowerCase() + ':' + existingSlotKey(e)));
    for (const request of requests) {
      const sessions = Number(request.sessions);
      const hours = Number(request.hours) || 1;
      const room = request.classroom.trim();
      const roomLower = room.toLowerCase();
      let count = 0;
      const usedDays = new Set();
      for (let day = 0; day < 7; day++) {
        if (count >= sessions) break;
        if (usedDays.has(day)) continue;
        for (let startHour = 9; startHour <= 18 - hours; startHour++) {
          let fits = true;
          for (let offset = 0; offset < hours; offset++) {
            const h = startHour + offset;
            const availKey = request.teacher_id + ':' + slotKey(day, h);
            const busyKey = day + ':' + pad(h);
            if (
              !availableByTeacher.get(availKey) ||
              teacherBusy.has(request.teacher_id + ':' + busyKey) ||
              classBusy.has(request.class_id + ':' + busyKey) ||
              (room && roomBusy.has(roomLower + ':' + busyKey))
            ) {
              fits = false;
              break;
            }
          }
          if (!fits) continue;
          const date = addDays(week, day);
          for (let offset = 0; offset < hours; offset++) {
            const h = startHour + offset;
            const busyKey = day + ':' + pad(h);
            planned.push({
              branch_id: branchId, class_id: request.class_id, teacher_id: request.teacher_id,
              subject: request.subject.trim(), classroom: room || null,
              starts_at: localIso(date, h), ends_at: localIso(date, h + 1), status: 'published',
              recurrence_day_of_week: day, recurrence_start_time: pad(h) + ':00:00', recurrence_end_time: pad(h + 1) + ':00:00',
              effective_from: week, effective_until: null
            });
            teacherBusy.add(request.teacher_id + ':' + busyKey);
            classBusy.add(request.class_id + ':' + busyKey);
            if (room) roomBusy.add(roomLower + ':' + busyKey);
          }
          usedDays.add(day);
          count++;
          break;
        }
      }
      if (count < sessions) return setError('Not enough ' + hours + '-hour consecutive free slots for ' + request.subject + ' / ' + className(request.class_id) + '. Found ' + count + ' of ' + sessions + '. Update teacher availability or reduce hours/sessions.');
    }
    setPreview(planned);
    const totalSessions = requests.reduce((sum, r) => sum + Number(r.sessions), 0);
    setNotice(totalSessions + ' timetable sessions (' + planned.length + ' hourly slots) generated. Review the preview and publish when ready.');
  };

  const publishPreview = async () => {
    if (!preview.length) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const saved = await rpc('publish_generated_timetable', { p_branch_id: branchId, p_entries: preview }, session);
      setNotice((Array.isArray(saved) ? saved.length : preview.length) + ' timetable lessons published.');
      setPreview([]);
      setRequests(makeRequests());
      await load();
      window.dispatchEvent(new CustomEvent('erp-notifications-refresh'));
      setTab('view');
    } catch (e) { setError(e.message || 'Timetable could not be published. Check teacher availability and schedule conflicts.'); }
    finally { setSaving(false); }
  };

  const removeEntryRow = async id => {
    const updated = await updateRecord('timetable_entries', { id: 'eq.' + id }, { status: 'cancelled' }, session);
    if (!Array.isArray(updated) || !updated.length) {
      throw new Error('This timetable entry could not be removed. Check your institution access.');
    }
  };

  const openEditModal = block => {
    if (!isManager) return;
    setError(''); setNotice('');
    const assigned = getAssignedSubjects(block.teacher_id, block.class_id);
    setEditState({
      block,
      class_id: block.class_id,
      teacher_id: block.teacher_id,
      subject: block.subject,
      customSubject: !assigned.includes(block.subject),
      day: String(block.day),
      startHour: String(block.startHour),
      hours: String(Math.min(4, Math.max(1, block.endHour - block.startHour))),
      classroom: block.classroom || ''
    });
  };

  const saveEditedBlock = async event => {
    event.preventDefault();
    if (!isManager || !editState) return;
    const { block } = editState;
    const subjectTrimmed = editState.subject.trim();
    const roomTrimmed = editState.classroom.trim();
    const day = Number(editState.day);
    const startHour = Number(editState.startHour);
    const hours = Number(editState.hours) || 1;
    if (!editState.class_id || !editState.teacher_id || !subjectTrimmed) {
      return setError('Class, teacher and subject are required.');
    }
    if (hours < 1 || hours > 4 || startHour < 9 || startHour + hours > 18) {
      return setError('Class timing must fit within 09:00–18:00 (1–4 hours).');
    }
    const editingIds = new Set((block.items || [block]).map(x => x.id));
    const roomLower = roomTrimmed.toLowerCase();
    const otherActive = entries.filter(e => e.status === 'published' && !editingIds.has(e.id));
    for (let offset = 0; offset < hours; offset++) {
      const h = startHour + offset;
      const conflict = otherActive.find(e => {
        const s = slotFor(e);
        return s.day === day && s.hour === h && (
          e.teacher_id === editState.teacher_id ||
          e.class_id === editState.class_id ||
          (roomLower && e.classroom && e.classroom.trim().toLowerCase() === roomLower)
        );
      });
      if (conflict) {
        if (conflict.teacher_id === editState.teacher_id) return setError(teacherName(editState.teacher_id) + ' already has another class at ' + pad(h) + ':00 on ' + DAYS[day] + '.');
        if (conflict.class_id === editState.class_id) return setError(className(editState.class_id) + ' already has another class at ' + pad(h) + ':00 on ' + DAYS[day] + '.');
        return setError('Room ' + roomTrimmed + ' is already booked at ' + pad(h) + ':00 on ' + DAYS[day] + '.');
      }
    }

    setSaving(true); setError(''); setNotice('');
    try {
      const targetDate = addDays(week, day);
      const oldItems = [...(block.items || [block])].sort((a, b) => slotFor(a).hour - slotFor(b).hour);
      const newSlots = Array.from({ length: hours }, (_, offset) => {
        const h = startHour + offset;
        return {
          branch_id: block.branch_id || branchId,
          class_id: editState.class_id,
          teacher_id: editState.teacher_id,
          subject: subjectTrimmed,
          classroom: roomTrimmed || null,
          starts_at: localIso(targetDate, h),
          ends_at: localIso(targetDate, h + 1),
          status: 'published',
          recurrence_day_of_week: day,
          recurrence_start_time: pad(h) + ':00:00',
          recurrence_end_time: pad(h + 1) + ':00:00',
          effective_from: block.effective_from || week,
          effective_until: null
        };
      });

      if (newSlots.length < oldItems.length) {
        for (const extra of oldItems.slice(newSlots.length)) {
          await removeEntryRow(extra.id);
        }
      }
      const overlapCount = Math.min(oldItems.length, newSlots.length);
      const shiftForward = day === block.day && startHour > block.startHour;
      const indices = Array.from({ length: overlapCount }, (_, i) => i);
      if (shiftForward) indices.reverse();
      for (const idx of indices) {
        const slot = newSlots[idx];
        await updateRecord('timetable_entries', { id: 'eq.' + oldItems[idx].id }, {
          class_id: slot.class_id,
          teacher_id: slot.teacher_id,
          subject: slot.subject,
          classroom: slot.classroom,
          starts_at: slot.starts_at,
          ends_at: slot.ends_at,
          recurrence_day_of_week: slot.recurrence_day_of_week,
          recurrence_start_time: slot.recurrence_start_time,
          recurrence_end_time: slot.recurrence_end_time,
          effective_from: slot.effective_from,
          effective_until: null,
          status: 'published'
        }, session);
      }
      if (newSlots.length > oldItems.length) {
        for (const extraSlot of newSlots.slice(oldItems.length)) {
          await insertRecord('timetable_entries', { ...extraSlot, created_by: session.user.id }, session);
        }
      }

      if (!assignments.some(a => a.teacher_id === editState.teacher_id && a.class_id === editState.class_id && a.subject === subjectTrimmed)) {
        await insertRecord('teacher_class_assignments', {
          branch_id: block.branch_id || branchId,
          teacher_id: editState.teacher_id,
          class_id: editState.class_id,
          subject: subjectTrimmed,
          assigned_by: session.user.id,
          is_active: true
        }, session).catch(() => null);
      }

      setEditState(null);
      setNotice('Timetable class updated across Director, Manager, Teacher & Student views. Alert sent to Director and Institution Manager.');
      await load();
      window.dispatchEvent(new CustomEvent('erp-notifications-refresh'));
    } catch (e) {
      setError(e.message || 'Timetable entry could not be updated.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDeleteBlock = async () => {
    if (!isManager || !deleteTarget) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const rows = deleteTarget.items || [deleteTarget];
      for (const row of rows) {
        await removeEntryRow(row.id);
      }
      setDeleteTarget(null);
      setNotice('Published timetable class removed for Director, Manager, Teacher & Student. Alert sent to Director and Institution Manager.');
      await load();
      window.dispatchEvent(new CustomEvent('erp-notifications-refresh'));
    } catch (e) {
      setError(e.message || 'Timetable entry could not be deleted.');
    } finally {
      setSaving(false);
    }
  };

  const dismissAlert = async alertId => {
    try {
      await updateRecord('notifications', { id: 'eq.' + alertId }, { read_at: new Date().toISOString() }, session);
      setAlerts(prev => prev.filter(a => a.id !== alertId));
      window.dispatchEvent(new CustomEvent('erp-notifications-refresh'));
    } catch { /* ignore dismiss error */ }
  };

  const slotFor = entrySlot;

  const mergedOwnEntries = useMemo(() => mergeConsecutiveBlocks(ownEntries, slotFor), [ownEntries]);
  const filteredPublished = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return mergedOwnEntries.filter(item => {
      if (filterClassId && item.class_id !== filterClassId) return false;
      if (filterTeacherId && item.teacher_id !== filterTeacherId) return false;
      if (!q) return true;
      return [
        DAYS[item.day],
        item.subject,
        teacherName(item.teacher_id),
        className(item.class_id),
        batchName(item.class_id),
        branchName(item.branch_id),
        yearLabel(item),
        item.classroom || ''
      ].join(' ').toLowerCase().includes(q);
    });
  }, [mergedOwnEntries, filterClassId, filterTeacherId, searchQuery, classes, teachers, profiles, divisions, courses, branches]);

  const blockKey = block => block.id + '-' + block.startHour;
  const isFiltered = Boolean(filterClassId || filterTeacherId || searchQuery.trim());
  const selectedBlocks = useMemo(
    () => filteredPublished.filter(b => selectedKeys.includes(blockKey(b))),
    [filteredPublished, selectedKeys]
  );
  const allFilteredSelected = filteredPublished.length > 0 && selectedBlocks.length === filteredPublished.length;
  const remainingAfterBulkDelete = Math.max(0, mergedOwnEntries.length - selectedBlocks.length);

  const toggleSelectRow = key => {
    setSelectedKeys(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]);
  };

  const toggleSelectAll = () => {
    if (!filteredPublished.length) return;
    if (allFilteredSelected) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(filteredPublished.map(blockKey));
    }
  };

  const confirmBulkDelete = async () => {
    if (!isManager || !selectedBlocks.length) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const targetRows = selectedBlocks.flatMap(b => b.items || [b]);
      for (const row of targetRows) {
        await removeEntryRow(row.id);
      }
      const deletedCount = selectedBlocks.length;
      setSelectedKeys([]);
      setBulkDeleteOpen(false);
      setNotice(deletedCount + ' published timetable ' + (deletedCount === 1 ? 'class' : 'classes') + ' deleted and those teacher slots are now available again. Alert sent to Director and Institution Manager.');
      await load();
      window.dispatchEvent(new CustomEvent('erp-notifications-refresh'));
    } catch (e) {
      setError(e.message || 'Selected timetable entries could not be deleted.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadTimetable = format => {
    const source = selectedBlocks.length > 0 ? selectedBlocks : filteredPublished;
    if (!source.length) {
      setError('No timetable classes available to download.');
      return;
    }
    setError('');
    const columns = ['Day', 'Time', 'Duration', 'Subject', 'Teacher Name', 'Class', 'Batch', 'Institute Name', 'Year', 'Room'];
    const rows = source.map(e => {
      const duration = e.endHour - e.startHour;
      return [
        DAYS[e.day],
        pad(e.startHour) + ':00 - ' + pad(e.endHour) + ':00',
        duration + (duration === 1 ? ' hr' : ' hrs'),
        e.subject,
        teacherName(e.teacher_id),
        className(e.class_id),
        batchName(e.class_id),
        branchName(e.branch_id),
        yearLabel(e),
        e.classroom || '—'
      ];
    });
    const instLabel = branchName(branchId);
    const stamp = new Date().toISOString().slice(0, 10);
    const baseName = 'weekly-timetable-' + (instLabel || 'institution').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + stamp;
    if (format === 'csv') {
      exportRowsCsv(baseName + '.csv', columns, rows);
      setNotice('Downloaded ' + rows.length + ' timetable ' + (rows.length === 1 ? 'class' : 'classes') + ' as CSV.');
    } else {
      exportRowsPdf({
        filename: baseName + '.pdf',
        title: isStudent ? 'My Class Timetable' : (!isManager && isTeacher) ? 'My Teaching Timetable' : 'Published Weekly Timetable',
        subtitle: selectedBlocks.length > 0 ? `Selected schedule export (${rows.length} classes)` : `Weekly schedule (${rows.length} classes)`,
        branch: instLabel,
        author: profile?.full_name || 'Education ERP User',
        dateRange: week + ' to ' + addDays(week, 6),
        columns,
        rows,
        summaryPairs: [
          ['Classes', String(rows.length)],
          ['Selection', selectedBlocks.length > 0 ? 'Selected rows' : 'All visible'],
          ['Institution', instLabel]
        ]
      });
      setNotice('Downloaded ' + rows.length + ' timetable ' + (rows.length === 1 ? 'class' : 'classes') + ' as PDF.');
    }
  };

  if (loading) return <section className="panel tt-panel"><div className="tt-loading"><RefreshCw className="tt-spin" /> Loading timetable…</div></section>;

  return (
    <div className="tt-workspace">
      <div className="tt-heading">
        <div><span className="tt-eyebrow">ACADEMIC PLANNING</span><h2>Weekly timetable</h2><p>Teacher availability, automatic class allocation and published timetables.</p></div>
        <button className="secondary small" type="button" onClick={load}><RefreshCw size={15}/> Refresh</button>
      </div>

      <div className="tt-tabs" role="tablist" aria-label="Timetable views">
        {isManager && (
          <>
            <button type="button" role="tab" aria-selected={activeTab === 'generate'} className={'tt-tab ' + (activeTab === 'generate' ? 'active' : '')} onClick={() => setTab('generate')}>
              <Sparkles size={15} /> Generate timetable
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'view'} className={'tt-tab ' + (activeTab === 'view' ? 'active' : '')} onClick={() => setTab('view')}>
              <CalendarDays size={15} /> Published timetable <span className="tt-tab-badge">{mergedOwnEntries.length}</span>
            </button>
          </>
        )}
        {!isManager && isTeacher && (
          <>
            <button type="button" role="tab" aria-selected={activeTab === 'view'} className={'tt-tab ' + (activeTab === 'view' ? 'active' : '')} onClick={() => setTab('view')}>
              <CalendarDays size={15} /> My timetable <span className="tt-tab-badge">{mergedOwnEntries.length}</span>
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'availability'} className={'tt-tab ' + (activeTab === 'availability' ? 'active' : '')} onClick={() => setTab('availability')}>
              <Clock3 size={15} /> Preferred slots <span className="tt-tab-badge">{selectedSlots.length}/63</span>
            </button>
          </>
        )}
        {!isManager && !isTeacher && (
          <button type="button" role="tab" aria-selected className="tt-tab active">
            <CalendarDays size={15} /> My timetable <span className="tt-tab-badge">{mergedOwnEntries.length}</span>
          </button>
        )}
      </div>

      {error && <div className="notice" role="alert"><AlertCircle size={16}/>{error}</div>}
      {notice && <div className="notice success" role="status"><CheckCircle2 size={16}/>{notice}</div>}
      {isManager && alerts.length > 0 && (
        <section className="tt-alerts-panel" aria-label="Timetable change alerts">
          {alerts.map(a => (
            <div className="tt-alert-item" key={a.id} role="status">
              <Bell size={15} />
              <div>
                <b>{a.title}</b>
                <span>{a.body}</span>
              </div>
              <button type="button" className="secondary small" onClick={() => dismissAlert(a.id)}>Dismiss</button>
            </div>
          ))}
        </section>
      )}
      <section className="panel tt-panel">
        <div className="tt-toolbar">
          {isManager && <label>Institution<select value={branchId} onChange={e => { setBranchId(e.target.value); setPreview([]); setFilterClassId(''); setFilterTeacherId(''); }}><option value="">Select institution</option>{branchOptions.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}
          <label>Week starting (Sunday)<input type="date" value={week} onChange={e => { setWeek(startOfWeek(e.target.value)); setPreview([]); }}/></label>
          <div className="tt-week-label"><CalendarDays size={16}/>{week} – {addDays(week, 6)}</div>
        </div>
      </section>

      {!isManager && isTeacher && activeTab === 'availability' && !loading && !teacherId && (
        <div className="notice" role="alert">
          <AlertCircle size={16} /> Your teacher profile is not linked in the Teachers directory yet. Ask your institution manager or Director to link your account in Teachers so you can select your preferred time slots.
        </div>
      )}

      {!isManager && isTeacher && activeTab === 'availability' && teacherId && (
        <section className="panel tt-panel">
          <div className="tt-section-head"><div><h3>My available hours (Preferred slots)</h3><p>Select every one-hour time slot you prefer or are free to teach. This repeats as your weekly availability.</p></div><button className="primary small" type="button" onClick={saveAvailability} disabled={saving}><Save size={15}/>{saving ? 'Saving…' : 'Save availability'}</button></div>
          <div className="tt-grid-wrap"><table className="tt-grid"><thead><tr><th>Time</th>{DAYS.map(d => <th key={d}>{d.slice(0,3)}</th>)}</tr></thead><tbody>{HOURS.map(hour => <tr key={hour}><th>{timeLabel(hour)}</th>{DAYS.map((d,day) => {const key=slotKey(day,hour);const allocatedEntry=teacherAllocatedMap.get(teacherId+':'+key);if(allocatedEntry) return <td key={key}><button type="button" disabled className="tt-slot booked" title={`Allocated: ${allocatedEntry.subject} (${className(allocatedEntry.class_id)})`}>Booked</button></td>;return <td key={key}><button type="button" aria-pressed={selectedSlots.includes(key)} className={'tt-slot ' + (selectedSlots.includes(key) ? 'selected' : '')} onClick={() => toggleSlot(day,hour)}>{selectedSlots.includes(key) ? 'Free' : '—'}</button></td>;})}</tr>)}</tbody></table></div>
          <div className="tt-grid-legend"><span><i className="free"/> Available to allocate &nbsp; <i className="booked"/> Already allocated</span><span>63 slots per week · 09:00–18:00</span></div>
        </section>
      )}

      {isManager && activeTab === 'generate' && (
        <>
          <section className="panel tt-panel">
            <div className="tt-section-head"><div><h3>Teacher availability overview</h3><p>Shows remaining unallocated preferred slots. Already published classes are automatically excluded.</p></div><span className="tt-count"><Users size={14}/>{teachers.length} teachers</span></div>
            <div className="tt-availability-list">{teachers.map(t => {
              const stats = teacherSlotStats(t.id);
              return <div key={t.id}><b>{teacherName(t.id)}</b><span>{stats.remaining} free · {stats.allocated} allocated ({stats.preferred} preferred)</span><div className="tt-meter"><i style={{width:(stats.remaining/63*100)+'%'}}/></div></div>;
            })}{!teachers.length && <p className="tt-empty">No active teachers in this institution yet.</p>}</div>
          </section>
          <section className="panel tt-panel">
            <div className="tt-section-head"><div><h3>Automatic timetable builder</h3><p>Add every batch and subject. Previously allocated slots for each teacher are excluded automatically.</p></div><button className="secondary small" type="button" onClick={addRequest}><Plus size={15}/> Add subject</button></div>
            <div className="tt-request-list">{requests.map((r,index) => {
              const assignedSubjects = getAssignedSubjects(r.teacher_id, r.class_id);
              const showSubjectSelect = !r.customSubject && (!r.teacher_id || assignedSubjects.length > 0);
              return (
              <div className="tt-request-row" key={r.id}>
                <div className="tt-request-index">{index+1}</div>
                <label>Batch / Class<select value={r.class_id} onChange={e => {
                  const nextClassId = e.target.value;
                  const nextSubjects = getAssignedSubjects(r.teacher_id, nextClassId);
                  updateRequest(r.id, {
                    class_id: nextClassId,
                    ...(r.teacher_id && nextSubjects.length === 1 && !r.customSubject ? { subject: nextSubjects[0] } :
                        r.teacher_id && nextSubjects.length > 0 && !nextSubjects.includes(r.subject) && !r.customSubject ? { subject: '' } : {})
                  });
                }}><option value="">Select class</option>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                <label>Teacher<select value={r.teacher_id} onChange={e => {
                  const nextTeacherId = e.target.value;
                  const nextSubjects = getAssignedSubjects(nextTeacherId, r.class_id);
                  updateRequest(r.id, {
                    teacher_id: nextTeacherId,
                    customSubject: false,
                    subject: nextSubjects.length === 1 ? nextSubjects[0] : (nextSubjects.includes(r.subject) ? r.subject : '')
                  });
                }}><option value="">Select teacher</option>{teachers.map(t=>{const stats=teacherSlotStats(t.id);return <option key={t.id} value={t.id}>{teacherName(t.id)} ({stats.remaining} free)</option>;})}</select></label>
                <label>Subject{showSubjectSelect ? (
                  <select
                    value={r.subject}
                    disabled={!r.teacher_id}
                    onChange={e => {
                      if (e.target.value === '__custom__') updateRequest(r.id, { customSubject: true, subject: '' });
                      else updateRequest(r.id, { subject: e.target.value });
                    }}
                  >
                    <option value="">{r.teacher_id ? 'Select assigned subject' : 'Select teacher first'}</option>
                    {assignedSubjects.map(subj => <option key={subj} value={subj}>{subj}</option>)}
                    {r.teacher_id && <option value="__custom__">+ Other subject…</option>}
                  </select>
                ) : (
                  <input
                    value={r.subject}
                    onChange={e => updateRequest(r.id, { subject: e.target.value })}
                    placeholder={r.teacher_id ? 'Type subject (none assigned)' : 'Select teacher first'}
                  />
                )}</label>
                <label>Lessons / week<select value={r.sessions} onChange={e=>updateRequest(r.id,{sessions:e.target.value})}>{[1,2,3,4,5,6,7].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
                <label>Hours / class<select value={r.hours || '1'} onChange={e=>updateRequest(r.id,{hours:e.target.value})}>{[1,2,3,4].map(n=><option key={n} value={n}>{n} {n===1?'hr':'hrs'}</option>)}</select></label>
                <label>Room<input value={r.classroom} onChange={e=>updateRequest(r.id,{classroom:e.target.value})} placeholder="Optional"/></label>
                <button className="tt-remove" type="button" aria-label="Remove subject" onClick={()=>removeRequest(r.id)} disabled={requests.length===1}><Trash2 size={16}/></button>
              </div>
              );
            })}</div>
            <div className="tt-builder-footer"><span><Clock3 size={15}/> 7 days · 09:00–18:00 · 1–4 hour classes</span><button className="primary" type="button" onClick={generatePreview}><Sparkles size={16}/> Generate timetable</button></div>
          </section>
          {preview.length>0 && (() => {
            const previewBlocks = mergeConsecutiveBlocks(preview, p => ({
              day: p.recurrence_day_of_week,
              hour: Number(p.recurrence_start_time.slice(0, 2))
            }));
            return (
              <section className="panel table-panel">
                <div className="table-toolbar">
                  <div>
                    <h3>Generated timetable preview</h3>
                    <p>{previewBlocks.length} classes ({preview.length} hourly slots) found without teacher, class or room conflicts.</p>
                  </div>
                  <button className="primary" type="button" onClick={publishPreview} disabled={saving}>
                    <CheckCircle2 size={16}/>{saving?'Publishing…':'Publish timetable'}
                  </button>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>DAY</th>
                        <th>TIME</th>
                        <th>DURATION</th>
                        <th>SUBJECT</th>
                        <th>TEACHER NAME</th>
                        <th>CLASS</th>
                        <th>BATCH</th>
                        <th>INSTITUTE NAME</th>
                        <th>YEAR</th>
                        <th>ROOM</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewBlocks.map((p, i) => {
                        const duration = p.endHour - p.startHour;
                        return (
                          <tr key={i}>
                            <td><span className="id-cell">{DAYS[p.day]}</span></td>
                            <td><b>{pad(p.startHour)}:00 – {pad(p.endHour)}:00</b></td>
                            <td>{duration} {duration === 1 ? 'hr' : 'hrs'}</td>
                            <td><b>{p.subject}</b></td>
                            <td>{teacherName(p.teacher_id)}</td>
                            <td>{className(p.class_id)}</td>
                            <td>{batchName(p.class_id)}</td>
                            <td>{branchName(p.branch_id)}</td>
                            <td>{yearLabel(p)}</td>
                            <td>{p.classroom || '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="table-bottom">
                  Showing {previewBlocks.length} planned {previewBlocks.length === 1 ? 'class' : 'classes'}
                  <span>Click Publish timetable to publish for Director, Manager, Teachers & Students</span>
                </div>
              </section>
            );
          })()}
        </>
      )}

      {activeTab === 'view' && (
        <section className="panel table-panel">
          <div className="table-toolbar">
            <div>
              <h3>{isStudent ? 'My class timetable' : (!isManager && isTeacher) ? 'My teaching timetable' : 'Published timetable'}</h3>
              <p>{isStudent ? 'Only published subjects for your enrolled classes are listed below.' : (!isManager && isTeacher) ? 'Only your assigned published subjects are listed below.' : 'Published schedule for all classes and teachers in the selected institution.'}</p>
            </div>
            <div className="table-actions">
              <div className="search-box">
                <Search size={14} />
                <input value={searchQuery} onChange={e => { setSearchQuery(e.target.value); setSelectedKeys([]); }} placeholder="Search subject, teacher, class…" />
              </div>
              {isManager && classes.length > 0 && (
                <select className="tt-filter-select" aria-label="Filter by class" value={filterClassId} onChange={e => { setFilterClassId(e.target.value); setSelectedKeys([]); }}>
                  <option value="">All classes</option>
                  {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              {isManager && teachers.length > 0 && (
                <select className="tt-filter-select" aria-label="Filter by teacher" value={filterTeacherId} onChange={e => { setFilterTeacherId(e.target.value); setSelectedKeys([]); }}>
                  <option value="">All teachers</option>
                  {teachers.map(t => <option key={t.id} value={t.id}>{teacherName(t.id)}</option>)}
                </select>
              )}
              <div className="tt-view-switch" role="group" aria-label="Display format">
                <button type="button" className={viewMode === 'table' ? 'active' : ''} onClick={() => setViewMode('table')}>Table</button>
                <button type="button" className={viewMode === 'grid' ? 'active' : ''} onClick={() => setViewMode('grid')}>Weekly grid</button>
              </div>
            </div>
          </div>

          {filteredPublished.length > 0 && (
            <div className="tt-bulk-bar">
              <div className="tt-bulk-left">
                <button type="button" className="secondary small" onClick={toggleSelectAll}>
                  {allFilteredSelected ? 'Deselect all' : (isFiltered ? `Select all filtered (${filteredPublished.length})` : `Select all (${filteredPublished.length})`)}
                </button>
                <span className="tt-bulk-count">
                  {selectedBlocks.length > 0 ? `${selectedBlocks.length} of ${filteredPublished.length} visible selected` : (isFiltered ? `Showing ${filteredPublished.length} filtered of ${mergedOwnEntries.length} total` : (isManager ? 'Select rows to bulk delete or download' : 'Select rows to download'))}
                </span>
              </div>
              <div className="tt-bulk-actions">
                <button type="button" className="secondary small" onClick={() => handleDownloadTimetable('csv')}>
                  <FileSpreadsheet size={14} /> {selectedBlocks.length > 0 ? `Download CSV (${selectedBlocks.length})` : 'Download CSV'}
                </button>
                <button type="button" className="secondary small" onClick={() => handleDownloadTimetable('pdf')}>
                  <Download size={14} /> {selectedBlocks.length > 0 ? `Download PDF (${selectedBlocks.length})` : 'Download PDF'}
                </button>
                {isManager && selectedBlocks.length > 0 && (
                  <button type="button" className="tt-btn-del tt-btn-del-bulk" onClick={() => { setError(''); setBulkDeleteOpen(true); }}>
                    <Trash2 size={14} /> Delete selected ({selectedBlocks.length})
                  </button>
                )}
              </div>
            </div>
          )}

          {viewMode === 'table' ? (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th className="tt-check-col">
                        <input
                          type="checkbox"
                          aria-label="Select all published classes"
                          checked={allFilteredSelected}
                          disabled={!filteredPublished.length}
                          onChange={toggleSelectAll}
                        />
                      </th>
                      <th>DAY</th>
                      <th>TIME</th>
                      <th>DURATION</th>
                      <th>SUBJECT</th>
                      <th>TEACHER NAME</th>
                      <th>CLASS</th>
                      <th>BATCH</th>
                      <th>INSTITUTE NAME</th>
                      <th>YEAR</th>
                      <th>ROOM</th>
                      {isManager && <th>ACTIONS</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPublished.map(e => {
                      const duration = e.endHour - e.startHour;
                      const key = blockKey(e);
                      const isChecked = selectedKeys.includes(key);
                      return (
                        <tr key={key} className={isChecked ? 'tt-row-selected' : ''}>
                          <td className="tt-check-col">
                            <input
                              type="checkbox"
                              aria-label={`Select ${e.subject} on ${DAYS[e.day]}`}
                              checked={isChecked}
                              onChange={() => toggleSelectRow(key)}
                            />
                          </td>
                          <td><span className="id-cell">{DAYS[e.day]}</span></td>
                          <td><b>{pad(e.startHour)}:00 – {pad(e.endHour)}:00</b></td>
                          <td>{duration} {duration === 1 ? 'hr' : 'hrs'}</td>
                          <td><b>{e.subject}</b></td>
                          <td>{teacherName(e.teacher_id)}</td>
                          <td>{className(e.class_id)}</td>
                          <td>{batchName(e.class_id)}</td>
                          <td>{branchName(e.branch_id)}</td>
                          <td>{yearLabel(e)}</td>
                          <td>{e.classroom || '—'}</td>
                          {isManager && (
                            <td>
                              <div className="tt-row-actions">
                                <button type="button" className="tt-btn-edit" onClick={() => openEditModal(e)} title="Edit published class">
                                  <Pencil size={13} /> Edit
                                </button>
                                <button type="button" className="tt-btn-del" onClick={() => setDeleteTarget(e)} title="Delete published class">
                                  <Trash2 size={13} /> Delete
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {!filteredPublished.length && (
                      <tr>
                        <td colSpan={isManager ? 12 : 11} style={{ textAlign: 'center', padding: 28, color: '#8492a5' }}>
                          {isStudent ? 'No published timetable classes found for your enrolments yet.' : (!isManager && isTeacher) ? 'No published teaching sessions assigned to you for this week yet.' : 'No published timetable entries for this week yet. Use the Generate timetable tab to create and publish one.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="table-bottom">
                Showing {filteredPublished.length} of {mergedOwnEntries.length} published {mergedOwnEntries.length === 1 ? 'class' : 'classes'}
                <span>{week} – {addDays(week, 6)}</span>
              </div>
            </>
          ) : (
            <div style={{ padding: '0 18px 18px' }}>
              <div className="tt-week-grid">{DAYS.map((day, d) => {
                const dayEntries = filteredPublished.filter(e => e.day === d);
                return <div className="tt-day-column" key={day}><h4>{day}</h4>{dayEntries.map(e => {
                  const duration = e.endHour - e.startHour;
                  return (
                    <article className="tt-lesson" key={e.id + '-' + e.startHour}>
                      <b>{pad(e.startHour)}:00 – {pad(e.endHour)}:00 · {duration}{duration === 1 ? 'hr' : 'hrs'}</b>
                      <strong>{e.subject}</strong>
                      <span>{className(e.class_id)} · {batchName(e.class_id)}</span>
                      <small>{teacherName(e.teacher_id)}</small>
                      <small>{branchName(e.branch_id)} · {yearLabel(e)}</small>
                      {e.classroom && <small>Room {e.classroom}</small>}
                      {isManager && (
                        <div className="tt-card-actions">
                          <button type="button" className="tt-btn-edit" onClick={() => openEditModal(e)}><Pencil size={12} /> Edit</button>
                          <button type="button" className="tt-btn-del" onClick={() => setDeleteTarget(e)}><Trash2 size={12} /> Delete</button>
                        </div>
                      )}
                    </article>
                  );
                })}{!dayEntries.length && <p className="tt-no-class">No classes</p>}</div>;
              })}</div>
            </div>
          )}
        </section>
      )}

      {isManager && editState && (
        <div className="tt-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="tt-edit-title">
          <form className="tt-modal" onSubmit={saveEditedBlock}>
            <div className="tt-modal-head">
              <div>
                <span className="tt-eyebrow">PUBLISHED TIMETABLE</span>
                <h3 id="tt-edit-title">Edit scheduled class</h3>
                <p>Changes update Director, Manager, Teacher & Student timetables and alert both Director & Manager.</p>
              </div>
              <button type="button" className="tt-modal-close" aria-label="Close edit dialog" onClick={() => setEditState(null)}><X size={18} /></button>
            </div>
            {error && <div className="notice" role="alert"><AlertCircle size={16} />{error}</div>}
            <div className="tt-modal-grid">
              <label>
                Class
                <select value={editState.class_id} onChange={e => {
                  const nextClassId = e.target.value;
                  const nextSubjects = getAssignedSubjects(editState.teacher_id, nextClassId);
                  setEditState(prev => ({
                    ...prev,
                    class_id: nextClassId,
                    ...(!prev.customSubject && nextSubjects.length === 1 ? { subject: nextSubjects[0] } : {})
                  }));
                }}>
                  {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label>
                Teacher
                <select value={editState.teacher_id} onChange={e => {
                  const nextTeacherId = e.target.value;
                  const nextSubjects = getAssignedSubjects(nextTeacherId, editState.class_id);
                  setEditState(prev => ({
                    ...prev,
                    teacher_id: nextTeacherId,
                    customSubject: nextSubjects.length === 0,
                    subject: nextSubjects.includes(prev.subject) ? prev.subject : (nextSubjects[0] || '')
                  }));
                }}>
                  {teachers.map(t => <option key={t.id} value={t.id}>{teacherName(t.id)}</option>)}
                </select>
              </label>
              <label>
                Subject
                {(() => {
                  const assigned = getAssignedSubjects(editState.teacher_id, editState.class_id);
                  if (!editState.customSubject && assigned.length > 0) {
                    return (
                      <select value={editState.subject} onChange={e => {
                        if (e.target.value === '__custom__') setEditState(prev => ({ ...prev, customSubject: true, subject: '' }));
                        else setEditState(prev => ({ ...prev, subject: e.target.value }));
                      }}>
                        <option value="">Select subject</option>
                        {assigned.map(s => <option key={s} value={s}>{s}</option>)}
                        <option value="__custom__">+ Other subject…</option>
                      </select>
                    );
                  }
                  return (
                    <input value={editState.subject} onChange={e => setEditState(prev => ({ ...prev, subject: e.target.value }))} placeholder="Enter subject" required />
                  );
                })()}
              </label>
              <label>
                Day
                <select value={editState.day} onChange={e => setEditState(prev => ({ ...prev, day: e.target.value }))}>
                  {DAYS.map((d, idx) => <option key={d} value={idx}>{d}</option>)}
                </select>
              </label>
              <label>
                Hours / class
                <select value={editState.hours} onChange={e => {
                  const nextHours = Number(e.target.value) || 1;
                  setEditState(prev => ({
                    ...prev,
                    hours: String(nextHours),
                    startHour: String(Math.min(Number(prev.startHour), 18 - nextHours))
                  }));
                }}>
                  {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} {n === 1 ? 'hr' : 'hrs'}</option>)}
                </select>
              </label>
              <label>
                Start time
                <select value={editState.startHour} onChange={e => setEditState(prev => ({ ...prev, startHour: e.target.value }))}>
                  {HOURS.filter(h => h + Number(editState.hours) <= 18).map(h => <option key={h} value={h}>{pad(h)}:00 – {pad(h + Number(editState.hours))}:00</option>)}
                </select>
              </label>
              <label>
                Room
                <input value={editState.classroom} onChange={e => setEditState(prev => ({ ...prev, classroom: e.target.value }))} placeholder="Optional" />
              </label>
            </div>
            <div className="tt-modal-actions">
              <button type="button" className="secondary small" onClick={() => setEditState(null)} disabled={saving}>Cancel</button>
              <button type="submit" className="primary small" disabled={saving}><Save size={14} />{saving ? 'Saving…' : 'Save changes'}</button>
            </div>
          </form>
        </div>
      )}

      {isManager && deleteTarget && (
        <div className="tt-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="tt-del-title">
          <div className="tt-modal tt-modal-compact">
            <div className="tt-modal-head">
              <div>
                <span className="tt-eyebrow">CONFIRM REMOVAL</span>
                <h3 id="tt-del-title">Delete published class?</h3>
                <p>
                  Remove <b>{deleteTarget.subject}</b> ({className(deleteTarget.class_id)}, {DAYS[deleteTarget.day]} {pad(deleteTarget.startHour)}:00–{pad(deleteTarget.endHour)}:00) from Director, Manager, Teacher and Student timetables? Both Director and Manager will be alerted.
                </p>
              </div>
              <button type="button" className="tt-modal-close" aria-label="Close delete confirmation" onClick={() => setDeleteTarget(null)}><X size={18} /></button>
            </div>
            {error && <div className="notice" role="alert"><AlertCircle size={16} />{error}</div>}
            <div className="tt-modal-actions">
              <button type="button" className="secondary small" onClick={() => setDeleteTarget(null)} disabled={saving}>Keep class</button>
              <button type="button" className="tt-btn-del-confirm" onClick={confirmDeleteBlock} disabled={saving}><Trash2 size={14} />{saving ? 'Deleting…' : 'Delete class'}</button>
            </div>
          </div>
        </div>
      )}

      {isManager && bulkDeleteOpen && selectedBlocks.length > 0 && (
        <div className="tt-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="tt-bulk-del-title">
          <div className="tt-modal tt-modal-compact">
            <div className="tt-modal-head">
              <div>
                <span className="tt-eyebrow">BULK REMOVAL</span>
                <h3 id="tt-bulk-del-title">Delete {selectedBlocks.length} selected {selectedBlocks.length === 1 ? 'class' : 'classes'}?</h3>
                <p>
                  Remove the {selectedBlocks.length} selected published {selectedBlocks.length === 1 ? 'class' : 'classes'} from Director, Manager, Teacher and Student timetables?{remainingAfterBulkDelete > 0 ? ` The other ${remainingAfterBulkDelete} published ${remainingAfterBulkDelete === 1 ? 'class' : 'classes'} will remain untouched.` : ''} Deleted teacher slots automatically become available again, and both Director and Manager will be alerted.
                </p>
              </div>
              <button type="button" className="tt-modal-close" aria-label="Close bulk delete confirmation" onClick={() => setBulkDeleteOpen(false)}><X size={18} /></button>
            </div>
            {error && <div className="notice" role="alert"><AlertCircle size={16} />{error}</div>}
            <div className="tt-modal-actions">
              <button type="button" className="secondary small" onClick={() => setBulkDeleteOpen(false)} disabled={saving}>Keep classes</button>
              <button type="button" className="tt-btn-del-confirm" onClick={confirmBulkDelete} disabled={saving}><Trash2 size={14} />{saving ? 'Deleting…' : `Delete ${selectedBlocks.length} ${selectedBlocks.length === 1 ? 'class' : 'classes'}`}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
