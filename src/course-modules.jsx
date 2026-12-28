import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Download, FileText, Plus, Search, Pencil, X, UploadCloud, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import './course-modules.css';
import { getBranches, listRecords, insertRecord, updateRecord, uploadCourseModuleFile, downloadCourseModuleFile, deleteCourseModuleFile } from './supabase.js';

const MAX_FILE_SIZE = 30 * 1024 * 1024;
const ACCEPTED_FILES = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.mp4';

function formatBytes(bytes = 0) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename || 'course-material';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function CourseModulesWorkspace({ branch, session, profile }) {
  const memberships = profile?.memberships || [];
  const role = profile?.system_role === 'director' ? 'director' : (memberships.find(m => m.branch_id)?.role || 'student');
  const isDirector = role === 'director';
  const isManager = isDirector || memberships.some(m => m.role === 'branch_manager');
  const isTeacher = memberships.some(m => m.role === 'teacher');
  const canCreate = isTeacher;
  const [branchId, setBranchId] = useState('');
  const [modules, setModules] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [branchNames, setBranchNames] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState(null);
  const [form, setForm] = useState({ subject: '', title: '', description: '', content: '', file: null });

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError('');
    try {
      const branches = await getBranches(session);
      const membershipBranch = memberships.find(m => m.role === 'student' || m.role === 'teacher' || m.role === 'branch_manager')?.branch_id;
      const allBranches = isDirector && (!branch || branch === 'All branches');
      const selectedBranches = allBranches ? branches : [isDirector
        ? (branches.find(b => b.name === branch || b.code === branch) || branches[0])
        : (branches.find(b => b.id === membershipBranch) || branches.find(b => b.name === branch || b.code === branch))].filter(Boolean);
      const selected = selectedBranches[0]?.id;
      setBranchId(selected || '');
      setBranchNames(Object.fromEntries(branches.map(b => [b.id, b.name])));
      if (!selected) {
        setModules([]);
        setTeachers([]);
        return;
      }
      const [items, teacherRows] = await Promise.all([
        listRecords('course_modules', session, { select: '*', filters: { branch_id: allBranches ? 'in.(' + selectedBranches.map(b => b.id).join(',') + ')' : 'eq.' + selected }, order: 'updated_at.desc', limit: 500 }),
        listRecords('teachers', session, { select: 'id,user_id,employee_number', filters: { branch_id: allBranches ? 'in.(' + selectedBranches.map(b => b.id).join(',') + ')' : 'eq.' + selected }, order: 'employee_number.asc', limit: 300 }).catch(() => [])
      ]);
      setModules(items || []);
      setTeachers(teacherRows || []);
    } catch (e) {
      setError(e.message || 'Unable to load course modules.');
    } finally {
      setLoading(false);
    }
  }, [session, branch, isDirector, memberships]);

  useEffect(() => { load(); }, [load]);

  const myTeacher = teachers.find(t => t.user_id === session?.user?.id);
  const teacherNames = useMemo(() => Object.fromEntries(teachers.map(t => [t.id, t.employee_number])), [teachers]);
  const filtered = modules.filter(m => [m.subject, m.title, m.description, m.teacher_name].join(' ').toLowerCase().includes(search.toLowerCase()));

  function openCreate() {
    setEditor({ mode: 'create' });
    setForm({ subject: '', title: '', description: '', content: '', file: null });
    setError('');
    setNotice('');
  }

  function openEdit(item) {
    setEditor({ mode: 'edit', item });
    setForm({ subject: item.subject || '', title: item.title || '', description: item.description || '', content: item.content || '', file: null });
    setError('');
    setNotice('');
  }

  async function save(event) {
    event.preventDefault();
    if (!form.subject.trim() || !form.title.trim()) {
      setError('Subject and module title are required.');
      return;
    }
    if (form.file && form.file.size > MAX_FILE_SIZE) {
      setError('File size must be 30 MB or less.');
      return;
    }
    if (editor?.mode === 'create' && !myTeacher) {
      setError('Your teacher profile is not linked to this institution. Please contact the manager.');
      return;
    }
    setSaving(true);
    setError('');
    let uploadedPath = '';
    try {
      const oldFilePath = editor?.mode === 'edit' ? editor.item.file_path : '';
      let record;
      const changes = {
        subject: form.subject.trim(),
        title: form.title.trim(),
        description: form.description.trim() || null,
        content: form.content.trim() || null,
        updated_at: new Date().toISOString()
      };
      if (editor.mode === 'create') {
        record = await insertRecord('course_modules', {
          branch_id: branchId,
          teacher_id: myTeacher.id,
          ...changes,
          created_by: session.user.id
        }, session);
      } else {
        record = { ...editor.item, ...changes };
      }
      let fileChanges = {};
      if (form.file) {
        const uploaded = await uploadCourseModuleFile(branchId, record.id, form.file, session);
        uploadedPath = uploaded.path;
        fileChanges = {
          file_path: uploaded.path,
          file_name: uploaded.name,
          file_type: uploaded.type,
          file_size: uploaded.size
        };
      }
      if (editor.mode === 'edit') {
        await updateRecord('course_modules', { id: 'eq.' + record.id }, { ...changes, ...fileChanges }, session);
      } else if (Object.keys(fileChanges).length) {
        await updateRecord('course_modules', { id: 'eq.' + record.id }, fileChanges, session);
      }
      if (uploadedPath && oldFilePath && oldFilePath !== uploadedPath) {
        await deleteCourseModuleFile(oldFilePath, session).catch(() => {});
      }
      setEditor(null);
      setNotice(editor.mode === 'create' ? 'Course module created successfully.' : 'Course module updated successfully.');
      await load();
    } catch (e) {
      if (uploadedPath) {
        await deleteCourseModuleFile(uploadedPath, session).catch(() => {});
      }
      setError(e.message || 'Unable to save this course module.');
    } finally {
      setSaving(false);
    }
  }

  async function download(item) {
    if (!item.file_path) return;
    setDownloading(item.id);
    setError('');
    try {
      const blob = await downloadCourseModuleFile(item.file_path, session);
      saveBlob(blob, item.file_name || 'course-material');
    } catch (e) {
      setError(e.message || 'Unable to download this material.');
    } finally {
      setDownloading('');
    }
  }

  async function removeFile(item) {
    if (!window.confirm('Remove the attached file from this module?')) return;
    setSaving(true);
    setError('');
    try {
      await updateRecord('course_modules', { id: 'eq.' + item.id }, { file_path: null, file_name: null, file_type: null, file_size: null }, session);
      if (item.file_path) {
        await deleteCourseModuleFile(item.file_path, session).catch(() => {});
      }
      setNotice('Attachment removed.');
      await load();
    } catch (e) {
      setError(e.message || 'Unable to remove the attachment.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="workspace course-modules">
      <div className="workspace-head">
        <div>
          <div className="eyebrow">ACADEMIC RESOURCES</div>
          <h1>Course Modules</h1>
          <p>Subject notes, lesson modules and downloadable learning materials.</p>
        </div>
        <div className="module-head-actions">
          <button className="secondary" type="button" onClick={load} disabled={loading}><RefreshCw size={16} /> Refresh</button>
          {canCreate && <button className="primary" type="button" onClick={openCreate}><Plus size={17} /> Add module</button>}
        </div>
      </div>

      {error && <div className="module-alert error"><AlertCircle size={16} />{error}</div>}
      {notice && <div className="module-alert success"><CheckCircle2 size={16} />{notice}</div>}

      <div className="module-toolbar">
        <div className="module-search"><Search size={17} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search subject or module..." /></div>
        <span>{modules.length} module{modules.length === 1 ? '' : 's'}</span>
      </div>

      {loading ? <div className="module-empty">Loading course modules…</div> : filtered.length === 0 ? (
        <div className="module-empty"><BookOpen size={34} /><b>No course modules yet</b><span>{canCreate ? 'Create the first subject module and share learning materials with students.' : 'Your institution has not published any course modules yet.'}</span></div>
      ) : (
        <div className="module-grid">
          {filtered.map(item => {
            const own = item.created_by === session?.user?.id || (myTeacher && item.teacher_id === myTeacher.id);
            const canEdit = isManager || (isTeacher && own);
            return <article className="module-card" key={item.id}>
              <div className="module-card-top"><span className="module-subject">{item.subject}</span><span className="module-updated">{isDirector ? branchNames[item.branch_id] + ' · ' : ''}{new Date(item.updated_at || item.created_at).toLocaleDateString()}</span></div>
              <h2>{item.title}</h2>
              {item.description && <p className="module-description">{item.description}</p>}
              {item.content && <div className="module-content">{item.content}</div>}
              <div className="module-card-footer">
                <span className="module-file">{item.file_name ? <><FileText size={15} />{item.file_name} <small>{formatBytes(item.file_size)}</small></> : 'Online notes'}</span>
                <div className="module-actions">
                  {item.file_path && <button className="secondary" type="button" onClick={() => download(item)} disabled={downloading === item.id}><Download size={15} />{downloading === item.id ? 'Downloading…' : 'Download'}</button>}
                  {canEdit && <button className="secondary" type="button" onClick={() => openEdit(item)}><Pencil size={15} /> Edit</button>}
                </div>
              </div>
            </article>;
          })}
        </div>
      )}

      {editor && <div className="module-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget && !saving) setEditor(null); }}>
        <form className="module-editor" onSubmit={save}>
          <div className="module-editor-head"><div><span className="eyebrow">{editor.mode === 'create' ? 'NEW LEARNING RESOURCE' : 'EDIT LEARNING RESOURCE'}</span><h2>{editor.mode === 'create' ? 'Create course module' : 'Edit course module'}</h2></div><button type="button" className="icon-button" onClick={() => setEditor(null)} disabled={saving}><X size={19} /></button></div>
          <label>Subject<input value={form.subject} onChange={e => setForm(v => ({ ...v, subject: e.target.value }))} placeholder="e.g. Biology" required /></label>
          <label>Module title<input value={form.title} onChange={e => setForm(v => ({ ...v, title: e.target.value }))} placeholder="e.g. Cell Structure – Module 01" required /></label>
          <label>Short description<textarea rows="2" value={form.description} onChange={e => setForm(v => ({ ...v, description: e.target.value }))} placeholder="What students will learn in this module" /></label>
          <label>Lesson notes / module content<textarea rows="6" value={form.content} onChange={e => setForm(v => ({ ...v, content: e.target.value }))} placeholder="Write lesson notes, key points, homework or learning outcomes…" /></label>
          <label className="module-upload"><UploadCloud size={18} /><span>{form.file ? form.file.name : (editor.item?.file_name ? 'Replace attached file (optional)' : 'Attach PDF, Word, PowerPoint, Excel, image or video (optional)')}<small>Maximum file size: 30 MB</small></span><input type="file" accept={ACCEPTED_FILES} onChange={e => setForm(v => ({ ...v, file: e.target.files?.[0] || null }))} /></label>
          {error && <div className="module-alert error"><AlertCircle size={16} />{error}</div>}
          <div className="module-editor-actions"><button type="button" className="secondary" onClick={() => setEditor(null)} disabled={saving}>Cancel</button><button type="submit" className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save module'}</button></div>
        </form>
      </div>}
    </section>
  );
}
