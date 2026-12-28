import React, { useEffect, useMemo, useState } from 'react';
import { Download, CheckCircle2, AlertCircle, FileSpreadsheet, FileText, X, Settings, CircleHelp, Upload } from 'lucide-react';
import { getBranches, listRecords, insertRecord, listInstitutionDocuments, uploadInstitutionDocument, downloadInstitutionDocument } from '../supabase.js';
import { exportRowsCsv } from '../reports.jsx';
import { parseCsvText } from '../utils/csv.js';
import { formatRole } from '../utils/format.js';

export function DocumentsWorkspace({ branch, session, profile, go, onDataChange }) {
  const [branches, setBranches] = useState([]);
  const [divisions, setDivisions] = useState([]);
  const [targetBranchId, setTargetBranchId] = useState('');
  const [parsedRows, setParsedRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [storedDocuments, setStoredDocuments] = useState([]);
  const [documentBusy, setDocumentBusy] = useState(false);

  useEffect(() => {
    if (!session) return;
    Promise.all([
      getBranches(session).catch(() => []),
      listRecords('divisions', session, { select: 'id,branch_id,code,name', order: 'name.asc', limit: 50 }).catch(() => [])
    ]).then(([bList, dList]) => {
      setBranches(bList);
      setDivisions(dList);
      const isDir = profile?.system_role === 'director';
      const managed = isDir
        ? bList
        : bList.filter(b => (profile?.memberships || []).some(m => m.branch_id === b.id && m.role === 'branch_manager'));
      const matched = managed.find(b => b.name === branch) || managed[0];
      if (matched) setTargetBranchId(matched.id);
    });
  }, [session, branch, profile]);

  const allowedBranches = useMemo(() => {
    if (profile?.system_role === 'director') return branches;
    return branches.filter(b => (profile?.memberships || []).some(m => m.branch_id === b.id && m.role === 'branch_manager'));
  }, [branches, profile]);

  useEffect(() => {
    if (!session || !targetBranchId) { setStoredDocuments([]); return; }
    listInstitutionDocuments(targetBranchId, session).then(setStoredDocuments).catch(e => setNotice({ tone: 'warn', text: e.message || 'Unable to load documents.' }));
  }, [session, targetBranchId]);

  const handleDocumentUpload = async e => {
    const file = e.target.files?.[0];
    if (!file || !targetBranchId) return;
    setDocumentBusy(true);
    setNotice(null);
    try {
      await uploadInstitutionDocument(targetBranchId, file, session);
      setStoredDocuments(await listInstitutionDocuments(targetBranchId, session));
      setNotice({ tone: 'success', text: 'Document uploaded securely to the selected institution.' });
    } catch (err) {
      setNotice({ tone: 'warn', text: err.message || 'Document upload failed.' });
    } finally {
      setDocumentBusy(false);
      e.target.value = '';
    }
  };

  const handleDocumentDownload = async doc => {
    try {
      const blob = await downloadInstitutionDocument(targetBranchId + '/' + doc.name, session);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.name;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setNotice({ tone: 'warn', text: err.message || 'Document download failed.' });
    }
  };

  const branchDivisions = useMemo(
    () => divisions.filter(d => d.branch_id === targetBranchId),
    [divisions, targetBranchId]
  );

  const handleFileChange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    setFileName(file.name);
    const text = await file.text();
    e.target.value = '';
    const matrix = parseCsvText(text);
    if (matrix.length < 2) {
      setParsedRows([]);
      setNotice({ tone: 'warn', text: 'CSV must contain a header row and at least one student row.' });
      return;
    }
    const headers = matrix[0].map(h => h.toLowerCase().replace(/[^a-z0-9_]+/g, '_'));
    const idxNum = headers.findIndex(h => ['student_number', 'student_id', 'id', 'admission_no'].includes(h));
    const idxName = headers.findIndex(h => ['full_name', 'student_name', 'name'].includes(h));
    const idxDiv = headers.findIndex(h => ['division_code', 'division', 'grade'].includes(h));
    const idxStatus = headers.findIndex(h => h === 'status');

    if (idxNum === -1 || idxName === -1) {
      setParsedRows([]);
      setNotice({ tone: 'warn', text: 'CSV headers must include "student_number" and "full_name". Download the sample template to check format.' });
      return;
    }

    const validStatuses = new Set(['active', 'inactive', 'transferred', 'graduated']);
    const preview = matrix.slice(1).map((cols, i) => {
      const studentNumber = (cols[idxNum] || '').trim();
      const fullName = (cols[idxName] || '').trim();
      const divRaw = idxDiv >= 0 ? (cols[idxDiv] || '').trim() : '';
      const rawStatus = (idxStatus >= 0 ? (cols[idxStatus] || '').trim().toLowerCase() : 'active') || 'active';
      const divObj = branchDivisions.find(
        d => d.code?.toLowerCase() === divRaw.toLowerCase() || d.name?.toLowerCase() === divRaw.toLowerCase()
      );
      let issue = '';
      if (!studentNumber || !fullName) issue = 'Missing student_number or full_name';
      else if (divRaw && !divObj && branchDivisions.length > 0) issue = `Unknown division "${divRaw}"`;
      else if (!validStatuses.has(rawStatus)) issue = `Invalid status "${rawStatus}"`;
      return {
        rowNo: i + 1,
        studentNumber,
        fullName,
        divisionLabel: divObj ? divObj.name : (divRaw || '—'),
        divisionId: divObj?.id || null,
        status: validStatuses.has(rawStatus) ? rawStatus : 'active',
        issue
      };
    });
    setParsedRows(preview);
  };

  const readyRows = parsedRows.filter(r => !r.issue);

  const handleImport = async () => {
    if (!targetBranchId || !readyRows.length) return;
    setBusy(true);
    setNotice(null);
    let inserted = 0;
    const failures = [];
    for (const r of readyRows) {
      try {
        await insertRecord('students', {
          student_number: r.studentNumber,
          full_name: r.fullName,
          branch_id: targetBranchId,
          status: r.status,
          imported_source: fileName || 'csv_import',
          created_by: session?.user?.id,
          ...(r.divisionId ? { division_id: r.divisionId } : {})
        }, session);
        inserted++;
      } catch (err) {
        failures.push(`${r.studentNumber}: ${err.message}`);
      }
    }
    setBusy(false);
    if (inserted > 0) onDataChange?.();
    if (failures.length) {
      setNotice({
        tone: inserted > 0 ? 'success' : 'warn',
        text: `Imported ${inserted} students; ${failures.length} skipped (${failures.slice(0, 2).join('; ')}).`
      });
    } else {
      setNotice({ tone: 'success', text: `Successfully imported ${inserted} student ${inserted === 1 ? 'record' : 'records'} from ${fileName}.` });
      setParsedRows([]);
      setFileName('');
    }
  };

  const downloadTemplate = () => {
    const isVA = branches.find(b => b.id === targetBranchId)?.code === 'VA';
    exportRowsCsv(
      'student-import-template.csv',
      ['student_number', 'full_name', 'division_code', 'status'],
      isVA
        ? [['VA-2026-101', 'Sample Learner', 'IELTS', 'active']]
        : [['GS-2026-101', 'Sample Student', '', 'active']]
    );
    setNotice({ tone: 'success', text: 'Downloaded student-import-template.csv.' });
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">SYSTEM WORKSPACE</div>
          <h1>Document library &amp; CSV imports</h1>
          <p>Validate and batch-import student records via CSV, download templates, or launch official report exports.</p>
        </div>
        <div className="heading-actions">
          <button className="secondary" onClick={downloadTemplate}><Download size={16} /> Sample CSV Template</button>
          <button className="primary" onClick={() => go('Reports Center')}><FileText size={16} /> Open Reports Center</button>
        </div>
      </div>

      <div className="welcome-strip compact">
        <div className="welcome-icon"><FileSpreadsheet size={20} /></div>
        <div><b>{branch}</b><p>CSV student batch import validates branch divisions before saving directly to Supabase.</p></div>
        <span className="live-status"><i /> IMPORT READY</span>
      </div>

      {notice && (
        <div className={`notice ${notice.tone === 'success' ? 'success' : ''}`}>
          {notice.tone === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {notice.text}
          <button onClick={() => setNotice(null)}><X size={15} /></button>
        </div>
      )}

      {allowedBranches.length > 0 && (
        <section className="panel compact">
          <div className="panel-head">
            <div>
              <h3>Bulk Student CSV Import</h3>
              <p>Select target institution, upload a UTF-8 CSV file (`student_number, full_name, division_code, status`), review validation, and import.</p>
            </div>
          </div>
          <div className="management-form">
            <label>
              Target institution
              <select value={targetBranchId} onChange={e => { setTargetBranchId(e.target.value); setParsedRows([]); }}>
                {allowedBranches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label>
              Select CSV file
              <input type="file" accept=".csv,text/csv" onChange={handleFileChange} />
            </label>
            <button type="button" className="primary" disabled={busy || !readyRows.length || !targetBranchId} onClick={handleImport}>
              <Upload size={15} /> {busy ? 'Importing…' : `Import ${readyRows.length} Ready`}
            </button>
          </div>
        </section>
      )}

      {allowedBranches.length > 0 && (
        <section className="panel compact">
          <div className="panel-head"><div><h3>Secure institution document library</h3><p>Private institution files: PDF, images, CSV and Office documents up to 20 MB.</p></div></div>
          <div className="management-form">
            <label>Upload document<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.csv,.docx,.xlsx" onChange={handleDocumentUpload} disabled={documentBusy} /></label>
            <span>{documentBusy ? 'Uploading securely…' : 'Only authorized branch managers can upload or view files.'}</span>
          </div>
          <div className="info-list">
            {storedDocuments.length ? storedDocuments.map(doc => <div key={doc.name}><span>{doc.name}</span><button className="secondary small" onClick={() => handleDocumentDownload(doc)}>Download</button></div>) : <div><span>No documents uploaded for this institution yet.</span></div>}
          </div>
        </section>
      )}

      {parsedRows.length > 0 && (
        <section className="panel table-panel compact">
          <div className="table-toolbar">
            <div><h3>Import preview · {fileName}</h3><p>{readyRows.length} valid of {parsedRows.length} rows parsed</p></div>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>ROW</th><th>STUDENT ID</th><th>FULL NAME</th><th>DIVISION</th><th>STATUS</th><th>VALIDATION</th></tr>
              </thead>
              <tbody>
                {parsedRows.map(r => (
                  <tr key={r.rowNo}>
                    <td><span className="id-cell">#{r.rowNo}</span></td>
                    <td><b>{r.studentNumber || '—'}</b></td>
                    <td>{r.fullName || '—'}</td>
                    <td>{r.divisionLabel}</td>
                    <td>{formatRole(r.status)}</td>
                    <td><span className={`status ${r.issue ? 'pending' : 'active'}`}>{r.issue || 'Ready'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-bottom">
            Showing {parsedRows.length} parsed rows
            <span>Duplicates or RLS failures are safely skipped and reported.</span>
          </div>
        </section>
      )}

      <div className="info-grid">
        <section className="panel info-card">
          <h3>Supported CSV Import Format</h3>
          <p>Download the sample CSV template above to prepare batch admissions cleanly.</p>
          <div className="info-list">
            <div><span>Required columns</span><b>student_number, full_name</b></div>
            <div><span>Optional columns</span><b>division_code, status</b></div>
            <div><span>VA division codes</span><b>IELTS, DIPLOMA, EVENING, ABACUS</b></div>
          </div>
        </section>
        <section className="panel info-card">
          <h3>Financial &amp; Academic Exports</h3>
          <p>Official receipts, salary statements and report cards follow institution isolation policies.</p>
          <div className="info-list">
            <div><span>Audit trail</span><b>Enabled on student inserts</b></div>
            <div><span>PDF &amp; CSV reports</span><b>Available in Reports Center</b></div>
            <div><span>Role enforcement</span><b>PostgreSQL RLS active</b></div>
          </div>
        </section>
      </div>
    </>
  );
}

export function StaticSystemPage({ page, branch, profile, go }) {
  const configs = {
    'Documents': {
      icon: FileSpreadsheet,
      title: 'Document library & imports',
      desc: 'Central workspace for institutional documents, admission files and CSV/Excel import staging.',
      cards: [
        {
          heading: 'Excel & CSV Student Import',
          body: 'Bulk student onboarding templates will validate branch and division rules before creating student records.',
          items: [['Active branch scope', branch], ['Supported institutions', 'Good Shepherd & Victorian Academy'], ['Storage backend', 'Staged for next milestone']]
        },
        {
          heading: 'Financial & Academic Exports',
          body: 'Official fee receipts, salary statements and report cards follow branch isolation policies.',
          items: [['Audit trail', 'Enabled on core tables'], ['Receipt rule', 'Append-only payment ledger'], ['Role enforcement', 'PostgreSQL RLS active']]
        }
      ]
    },
    'Settings': {
      icon: Settings,
      title: 'System & workspace settings',
      desc: 'Review your active Education ERP session, branch scope and security configuration.',
      cards: [
        {
          heading: 'Active Account Session',
          body: 'Your session is authenticated through Supabase Auth and scoped by row-level security.',
          items: [
            ['Account name', profile?.full_name || 'User'],
            ['Email', profile?.email || '—'],
            ['Role', profile?.roleLabel || 'User'],
            ['Selected branch view', branch]
          ]
        },
        {
          heading: 'Platform Architecture',
          body: 'Multi-branch data boundaries are enforced at the database layer.',
          items: [
            ['Database', 'Supabase PostgreSQL (RLS enabled)'],
            ['Institutions seeded', 'GSIS & Victorian Academy'],
            ['VA Divisions', 'IELTS, Diploma, Evening, Abacus']
          ]
        }
      ]
    },
    'Help & Support': {
      icon: CircleHelp,
      title: 'Help & access policy guide',
      desc: 'Quick reference for institutional roles, approval rules and data isolation boundaries.',
      cards: [
        {
          heading: 'Role & Access Boundaries',
          body: 'Every record is scoped to its institution and approved role permissions.',
          items: [
            ['Director / Super Admin', 'Full oversight across both institutions'],
            ['Branch Manager', 'Manages registrations & branch operations'],
            ['Accountant', 'Restricted to Good Shepherd finance only'],
            ['Students & Parents', 'Read-only access to linked records']
          ]
        },
        {
          heading: 'Immutable Workflow Rules',
          body: 'Sensitive operational records cannot be silently overwritten.',
          items: [
            ['Attendance', 'Corrections require manager approval'],
            ['Fee payments', 'Append-only; use reversals for fixes'],
            ['Teacher payroll', 'Paid only on approved completed classes']
          ]
        }
      ]
    }
  };
  const cfg = configs[page] || configs['Help & Support'];
  const Icon = cfg.icon;
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="eyebrow blue">SYSTEM WORKSPACE</div>
          <h1>{cfg.title}</h1>
          <p>{cfg.desc}</p>
        </div>
        <div className="heading-actions">
          {page === 'Documents' && (
            <button className="primary" onClick={() => go('Reports Center')}><FileText size={16} /> Open Reports Center</button>
          )}
          <button className="secondary" onClick={() => go('Dashboard')}>Back to dashboard</button>
        </div>
      </div>
      <div className="welcome-strip compact">
        <div className="welcome-icon"><Icon size={20} /></div>
        <div><b>{branch}</b><p>Live Supabase session active · Policies enforced by row-level security.</p></div>
        <span className="live-status"><i /> CONNECTED</span>
      </div>
      <div className="info-grid">
        {cfg.cards.map(c => (
          <section className="panel info-card" key={c.heading}>
            <h3>{c.heading}</h3>
            <p>{c.body}</p>
            <div className="info-list">
              {c.items.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
