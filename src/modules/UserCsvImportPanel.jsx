import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, X, Upload } from 'lucide-react';
import { inviteUser } from '../supabase.js';
import { exportRowsCsv } from '../reports.jsx';
import { parseCsvText, normalizeCsvRole, matchBranchOption } from '../utils/csv.js';
import { formatRole } from '../utils/format.js';
import { getManagedBranches } from './moduleConfig.js';

export function UserCsvImportPanel({ ctx, onClose, onComplete, setNotice }) {
  const allowedBranches = useMemo(
    () => (ctx.isDirector ? ctx.branches : getManagedBranches(ctx)),
    [ctx]
  );
  const allowedRoles = useMemo(
    () => (ctx.isDirector
      ? [['branch_manager', 'Manager'], ['accountant', 'Accountant'], ['teacher', 'Teacher'], ['student', 'Student'], ['parent', 'Parent']]
      : [['teacher', 'Teacher'], ['student', 'Student'], ['parent', 'Parent']]),
    [ctx.isDirector]
  );
  const allowedRoleSet = useMemo(() => new Set(allowedRoles.map(([value]) => value)), [allowedRoles]);

  const [defaultBranchId, setDefaultBranchId] = useState(() => ctx.defaultBranchId || allowedBranches[0]?.id || '');
  const [defaultRole, setDefaultRole] = useState('teacher');
  const [defaultPassword, setDefaultPassword] = useState('');
  const [parsedRows, setParsedRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!defaultBranchId && allowedBranches[0]?.id) {
      setDefaultBranchId(ctx.defaultBranchId || allowedBranches[0].id);
    }
  }, [allowedBranches, ctx.defaultBranchId, defaultBranchId]);

  const parseCsvRows = useCallback((matrix, fallbackBranchId, fallbackRole, fallbackPassword) => {
    const headers = matrix[0].map(h => h.toLowerCase().replace(/[^a-z0-9_]+/g, '_'));
    const idxName = headers.findIndex(h => ['full_name', 'name', 'user_name', 'staff_name', 'user'].includes(h));
    const idxEmail = headers.findIndex(h => ['email', 'email_address', 'mail'].includes(h));
    const idxRole = headers.findIndex(h => ['role', 'account_role', 'user_role'].includes(h));
    const idxBranch = headers.findIndex(h => ['institution', 'branch', 'branch_code', 'branch_name', 'school'].includes(h));
    const idxPassword = headers.findIndex(h => ['password', 'initial_password', 'temp_password'].includes(h));
    if (idxName === -1 || idxEmail === -1) {
      setNotice({ tone: 'warn', text: 'CSV headers must include "full_name" and "email". Download the sample template to check format.' });
      return [];
    }

    const seenEmails = new Set();
    const defaultBranchObj = allowedBranches.find(b => b.id === fallbackBranchId) || null;
    const trimmedFallbackPass = String(fallbackPassword || '').trim();
    return matrix.slice(1).map((cols, i) => {
      const fullName = (cols[idxName] || '').trim();
      const email = (cols[idxEmail] || '').trim().toLowerCase();
      const rawRole = idxRole >= 0 ? (cols[idxRole] || '').trim() : '';
      const rawBranch = idxBranch >= 0 ? (cols[idxBranch] || '').trim() : '';
      const rawPassword = idxPassword >= 0 ? (cols[idxPassword] || '').trim() : '';
      const rowPassword = rawPassword || trimmedFallbackPass;
      const role = rawRole ? normalizeCsvRole(rawRole) : fallbackRole;
      const branchObj = rawBranch ? matchBranchOption(rawBranch, allowedBranches) : defaultBranchObj;

      let issue = '';
      if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issue = 'Missing full_name or valid email';
      else if (seenEmails.has(email)) issue = 'Duplicate email in CSV';
      else if (!role || !allowedRoleSet.has(role)) issue = rawRole ? `Role "${rawRole}" is not permitted` : 'Select a role';
      else if (!branchObj) issue = rawBranch ? `Unknown institution "${rawBranch}"` : 'Select an institution';
      else if (role === 'accountant' && branchObj.code !== 'GSIS') issue = 'Accountant is restricted to Good Shepherd';
      else if (rowPassword && rowPassword.length < 10) issue = 'Password must be at least 10 characters';
      if (email) seenEmails.add(email);

      return {
        rowNo: i + 1,
        fullName,
        email,
        role,
        roleLabel: formatRole(role || rawRole || '—'),
        branchId: branchObj?.id || '',
        branchLabel: branchObj?.name || rawBranch || '—',
        password: rowPassword,
        issue
      };
    });
  }, [allowedBranches, allowedRoleSet, setNotice]);

  const [rawMatrix, setRawMatrix] = useState([]);

  const handleFileChange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    setFileName(file.name);
    const text = await file.text();
    e.target.value = '';
    const matrix = parseCsvText(text);
    if (matrix.length < 2) {
      setRawMatrix([]);
      setParsedRows([]);
      setNotice({ tone: 'warn', text: 'CSV must contain a header row and at least one user row.' });
      return;
    }
    setRawMatrix(matrix);
    setParsedRows(parseCsvRows(matrix, defaultBranchId, defaultRole, defaultPassword));
  };

  useEffect(() => {
    if (rawMatrix.length >= 2) {
      setParsedRows(parseCsvRows(rawMatrix, defaultBranchId, defaultRole, defaultPassword));
    }
  }, [rawMatrix, defaultBranchId, defaultRole, defaultPassword, parseCsvRows]);

  const readyRows = parsedRows.filter(r => !r.issue);

  const downloadTemplate = () => {
    const branchCode = allowedBranches[0]?.code || 'GSIS';
    exportRowsCsv(
      'users-import-template.csv',
      ['full_name', 'email', 'role', 'institution', 'password'],
      [
        ['Amara Silva', 'amara.silva@example.com', 'teacher', branchCode, ''],
        ['Nisal Perera', 'nisal.perera@example.com', 'student', branchCode, '']
      ]
    );
    setNotice({ tone: 'success', text: 'Downloaded users-import-template.csv.' });
  };

  const handleImport = async () => {
    if (!readyRows.length) return;
    setBusy(true);
    setNotice(null);
    let created = 0;
    let invited = 0;
    const failures = [];
    for (const r of readyRows) {
      try {
        const res = await inviteUser({
          full_name: r.fullName,
          email: r.email,
          branch_id: r.branchId,
          role: r.role,
          ...(r.password ? { password: r.password } : {})
        }, ctx.session);
        if (res?.created) created++;
        else invited++;
      } catch (err) {
        failures.push(`${r.email}: ${err.message}`);
      }
    }
    const succeeded = created + invited;
    setBusy(false);
    if (succeeded > 0) await onComplete();
    const summaryParts = [];
    if (created > 0) summaryParts.push(`created ${created} direct`);
    if (invited > 0) summaryParts.push(`invited ${invited} by email`);
    const summary = summaryParts.join(', ') || 'processed 0';
    if (failures.length) {
      setNotice({
        tone: succeeded > 0 ? 'success' : 'warn',
        text: `${summary}; ${failures.length} failed (${failures.slice(0, 2).join('; ')}).`
      });
    } else {
      setNotice({ tone: 'success', text: `Successfully ${summary} from ${fileName}.` });
      onClose();
    }
  };

  return (
    <section className="panel compact">
      <div className="panel-head">
        <div>
          <h3>Import users via CSV</h3>
          <p>Upload a UTF-8 CSV (`full_name, email, role, institution, password`) to create accounts directly or send email invites.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="secondary small" onClick={downloadTemplate}><Download size={14} /> Sample CSV</button>
          <button type="button" className="more-btn" onClick={onClose} aria-label="Close CSV import"><X size={17} /></button>
        </div>
      </div>

      <div className="management-form">
        <label>
          Default institution
          <select value={defaultBranchId} onChange={e => setDefaultBranchId(e.target.value)}>
            <option value="">Require in CSV</option>
            {allowedBranches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label>
          Default role
          <select value={defaultRole} onChange={e => setDefaultRole(e.target.value)}>
            <option value="">Require in CSV</option>
            {allowedRoles.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          Default initial password (optional)
          <input
            type="password"
            autoComplete="new-password"
            value={defaultPassword}
            onChange={e => setDefaultPassword(e.target.value)}
            placeholder="10+ chars (skips email invite)"
            disabled={busy}
          />
        </label>
        <label>
          Select CSV file
          <input type="file" accept=".csv,text/csv" onChange={handleFileChange} disabled={busy} />
        </label>
      </div>

      {parsedRows.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <div className="table-toolbar" style={{ padding: '0 0 12px' }}>
            <div>
              <h3>Preview · {fileName}</h3>
              <p>{readyRows.length} ready of {parsedRows.length} rows parsed</p>
            </div>
            <button type="button" className="primary" disabled={busy || !readyRows.length} onClick={handleImport}>
              <Upload size={15} /> {busy ? 'Processing…' : `Import ${readyRows.length} Ready`}
            </button>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>ROW</th><th>FULL NAME</th><th>EMAIL</th><th>INSTITUTION</th><th>ROLE</th><th>ACCESS MODE</th><th>VALIDATION</th></tr>
              </thead>
              <tbody>
                {parsedRows.map(r => (
                  <tr key={r.rowNo}>
                    <td><span className="id-cell">#{r.rowNo}</span></td>
                    <td><b>{r.fullName || '—'}</b></td>
                    <td>{r.email || '—'}</td>
                    <td>{r.branchLabel}</td>
                    <td>{r.roleLabel}</td>
                    <td>{r.password ? 'Direct password' : 'Email invite'}</td>
                    <td><span className={`status ${r.issue ? 'pending' : 'active'}`}>{r.issue || 'Ready'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
