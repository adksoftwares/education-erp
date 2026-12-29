export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const HOURS = Array.from({ length: 9 }, (_, i) => 9 + i);
export const pad = n => String(n).padStart(2, '0');
export const slotKey = (day, hour) => day + ':' + pad(hour) + ':00';
export const localIso = (date, hour) => date + 'T' + pad(hour) + ':00:00+05:30';
export const timeLabel = hour => pad(hour) + ':00 – ' + pad(hour + 1) + ':00';

export function startOfWeek(value) {
  const d = new Date(value + 'T12:00:00');
  d.setDate(d.getDate() - d.getDay());
  return d.toISOString().slice(0, 10);
}

export function addDays(date, days) {
  const d = new Date(date + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getWeekday(date) {
  return new Date(date + 'T12:00:00').getDay();
}

export function mergeConsecutiveBlocks(items, getSlot = entrySlot) {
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

export function entrySlot(entry) {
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

export function planTimetableSchedule({
  branchId,
  week,
  requests,
  activeAllocatedEntries = [],
  availableByTeacher,
  className = id => id
}) {
  if (!branchId) return { error: 'Select an institution.', entries: [], totalSessions: 0 };
  const invalid = requests.find(
    r => !r.class_id || !r.teacher_id || !String(r.subject || '').trim() ||
      Number(r.sessions) < 1 || Number(r.sessions) > 7 ||
      Number(r.hours || 1) < 1 || Number(r.hours || 1) > 4
  );
  if (invalid) {
    return {
      error: 'Every lesson row needs a batch, subject, teacher, 1–7 sessions per week and 1–4 hours per class.',
      entries: [],
      totalSessions: 0
    };
  }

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
    const room = String(request.classroom || '').trim();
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
            branch_id: branchId,
            class_id: request.class_id,
            teacher_id: request.teacher_id,
            subject: request.subject.trim(),
            classroom: room || null,
            starts_at: localIso(date, h),
            ends_at: localIso(date, h + 1),
            status: 'published',
            recurrence_day_of_week: day,
            recurrence_start_time: pad(h) + ':00:00',
            recurrence_end_time: pad(h + 1) + ':00:00',
            effective_from: week,
            effective_until: null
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

    if (count < sessions) {
      return {
        error: 'Not enough ' + hours + '-hour consecutive free slots for ' + request.subject + ' / ' + className(request.class_id) + '. Found ' + count + ' of ' + sessions + '. Update teacher availability or reduce hours/sessions.',
        entries: [],
        totalSessions: 0
      };
    }
  }

  const totalSessions = requests.reduce((sum, r) => sum + Number(r.sessions), 0);
  return { error: '', entries: planned, totalSessions };
}

export function findEditBlockConflict({
  block,
  entries,
  classId,
  teacherId,
  classroom = '',
  day,
  startHour,
  hours
}) {
  const editingIds = new Set((block?.items || (block ? [block] : [])).map(x => x.id));
  const roomTrimmed = String(classroom || '').trim();
  const roomLower = roomTrimmed.toLowerCase();
  const otherActive = entries.filter(e => e.status === 'published' && !editingIds.has(e.id));

  for (let offset = 0; offset < hours; offset++) {
    const h = startHour + offset;
    const conflict = otherActive.find(e => {
      const s = entrySlot(e);
      return s.day === day && s.hour === h && (
        e.teacher_id === teacherId ||
        e.class_id === classId ||
        (roomLower && e.classroom && e.classroom.trim().toLowerCase() === roomLower)
      );
    });
    if (conflict) {
      if (conflict.teacher_id === teacherId) return { kind: 'teacher', hour: h, conflict };
      if (conflict.class_id === classId) return { kind: 'class', hour: h, conflict };
      return { kind: 'room', hour: h, conflict };
    }
  }
  return null;
}
