import React from 'react';
import { CheckCircle2, X } from 'lucide-react';

export function DynamicCreateForm({ def, values, setValues, ctx, saving, onSubmit, onClose, editingRecord }) {
  const fields = def.fields(values, ctx);
  const handleSubmit = e => {
    e.preventDefault();
    onSubmit(fields);
  };
  return (
    <section className="panel" style={{ marginBottom: 15 }}>
      <div className="panel-head">
        <div>
          <h3>{editingRecord ? (def.editTitle || `Edit ${def.title.toLowerCase()}`) : def.title}</h3>
          <p>{def.desc}</p>
        </div>
        <button className="more-btn" type="button" onClick={onClose}><X /></button>
      </div>
      <form className="management-form" onSubmit={handleSubmit}>
        {fields.map(f => (
          <label key={f.name}>
            {f.label}{f.required ? ' *' : ''}
            {f.type === 'select' ? (
              <select
                value={values[f.name] ?? ''}
                onChange={e => {
                  const val = e.target.value;
                  setValues(prev => {
                    const next = { ...prev, [f.name]: val };
                    (f.resets || []).forEach(k => { next[k] = ''; });
                    return next;
                  });
                }}
              >
                {!f.options.some(([v]) => v === (values[f.name] ?? '')) && <option value="">Select {f.label.toLowerCase()}</option>}
                {f.options.map(([val, label]) => <option key={val} value={val}>{label}</option>)}
              </select>
            ) : (
              <input
                type={f.type || 'text'}
                autoComplete={f.autoComplete}
                readOnly={Boolean(f.readOnly)}
                disabled={Boolean(f.readOnly)}
                value={values[f.name] ?? ''}
                onChange={e => setValues(prev => ({ ...prev, [f.name]: e.target.value }))}
                placeholder={f.placeholder || ''}
              />
            )}
          </label>
        ))}
        <button className="primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : (editingRecord ? (typeof def.editSubmit === 'function' ? def.editSubmit(values) : (def.editSubmit || 'Save changes')) : (typeof def.submit === 'function' ? def.submit(values) : def.submit))} <CheckCircle2 size={15} />
        </button>
      </form>
    </section>
  );
}
