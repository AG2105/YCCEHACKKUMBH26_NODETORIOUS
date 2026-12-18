import { useState, useEffect, useRef } from 'react';
import { ArrowRight, FolderOpen, X } from 'lucide-react';
import { Button, ErrorNotice } from '../../components/ui';
import { api } from '../../lib/api';
import { ResearchCaseSchema } from '../../contracts/api';

export function CaseCreateForm({ onCreated, onCancel, submitLabel = 'Create case' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const values = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const created = await api('/cases', {
        method: 'POST',
        body: {
          ...values,
          cancerType: values.cancerType || null,
          researchNotes: values.researchNotes || null,
        },
        schema: ResearchCaseSchema,
      });
      onCreated(created);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <>
      <ErrorNotice error={error} />
      <form onSubmit={submit} className="case-form">
        <label>
          Case label
          <input name="displayLabel" placeholder="e.g. Lung research cohort · 001" required maxLength={120} autoFocus />
        </label>
        <label>
          Cancer context
          <input name="cancerType" placeholder="e.g. lung adenocarcinoma" maxLength={120} />
        </label>
        <label>
          Research notes <span>(optional)</span>
          <textarea name="researchNotes" placeholder="A little context for your team…" maxLength={2000} />
        </label>
        <div className="modal-actions">
          {onCancel && (
            <Button type="button" className="button-outline" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
          )}
          <Button loading={busy}>
            {submitLabel} <ArrowRight size={16} />
          </Button>
        </div>
      </form>
    </>
  );
}

export default function CaseCreateModal({ onClose, onCreated }) {
  const dialog = useRef(null);
  useEffect(() => {
    const d = dialog.current;
    d.showModal();
    return () => {
      if (d.open) d.close();
    };
  }, []);

  return (
    <dialog className="case-modal" ref={dialog} onCancel={() => onClose()}>
      <div className="modal-top">
        <span className="empty-icon">
          <FolderOpen size={23} />
        </span>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close dialog">
          <X size={20} />
        </button>
      </div>
      <h2>A new starting point.</h2>
      <p>Create a case to organize your profiles and findings.</p>
      <CaseCreateForm onCreated={onCreated} onCancel={onClose} />
    </dialog>
  );
}
