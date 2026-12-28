export function parseCsvText(rawText) {
  const clean = String(rawText || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function normalizeCsvRole(raw) {
  const key = String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (key === 'manager' || key === 'branch_manager') return 'branch_manager';
  if (key === 'accountant' || key === 'accountant_(good_shepherd)') return 'accountant';
  if (['teacher', 'student', 'parent'].includes(key)) return key;
  return '';
}

export function matchBranchOption(raw, branches) {
  const val = String(raw || '').trim().toLowerCase();
  if (!val) return null;
  const exact = branches.find(b => b.code?.toLowerCase() === val || b.name?.toLowerCase() === val);
  if (exact) return exact;
  const matches = branches.filter(b => b.name?.toLowerCase().includes(val));
  return matches.length === 1 ? matches[0] : null;
}
