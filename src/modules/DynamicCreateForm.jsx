import React, { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export function DynamicCreateForm({ def, values, setValues, ctx, saving, onSubmit, onClose, editingRecord, errorText }) {
  const fields = def.fields(values, ctx);

  useEffect(() => {
    const onKeyDown = e => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const handleSubmit = e => {
    e.preventDefault();
    onSubmit(fields);
  };

  return (
    <div
      className="erp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="erp-modal-title"
      onClick={e => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <section className="erp-modal">
        <div className="erp-modal-head">
          <div>
            <h3 id="erp-modal-title">
              {editingRecord ? (def.editTitle || `Edit ${def.title.toLowerCase()}`) : def.title}
            </h3>
            {def.desc && <p>{def.desc}</p>}
          </div>
          <button className="more-btn" type="button" onClick={onClose} aria-label="Close modal" disabled={saving}>
            <X size={16} />
          </button>
        </div>

        <form className="erp-modal-form" onSubmit={handleSubmit}>
          {errorText && (
            <div className="notice error" role="alert">
              <AlertCircle size={16} />
              <span>{errorText}</span>
            </div>
          )}
          <div className="management-form">
            {fields.map(f => {
              const isInvalid = Boolean(errorText && errorText === `${f.label} is required.`);
              return (
                <label key={f.name}>
                  <span>
                    {f.label}
                    {f.required && <span className="erp-req" aria-hidden="true">*</span>}
                  </span>
                  {f.type === 'select' ? (
                    <select
                      className={isInvalid ? 'field-invalid' : undefined}
                      aria-invalid={isInvalid || undefined}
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
                      className={isInvalid ? 'field-invalid' : undefined}
                      aria-invalid={isInvalid || undefined}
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
              );
            })}
          </div>

          <div className="erp-modal-actions">
            <button className="secondary" type="button" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button className="primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : (editingRecord ? (typeof def.editSubmit === 'function' ? def.editSubmit(values) : (def.editSubmit || 'Save changes')) : (typeof def.submit === 'function' ? def.submit(values) : def.submit))} <CheckCircle2 size={15} />
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

