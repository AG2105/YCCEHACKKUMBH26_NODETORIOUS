import { useEffect, useRef } from 'react';
import { Archive, X } from 'lucide-react';
import { Button, ErrorNotice } from '../../components/ui';
import { useArchiveCaseMutation } from '../../lib/query/hooks';

export default function CaseArchiveModal({ researchCase, onClose, onArchived }) {
  const dialog = useRef(null);
  const archiveMutation = useArchiveCaseMutation(researchCase.caseId);

  useEffect(() => {
    const d = dialog.current;
    d.showModal();
    return () => {
      if (d.open) d.close();
    };
  }, []);

  async function confirmArchive() {
    try {
      const archived = await archiveMutation.mutateAsync();
      onArchived?.(archived);
      onClose();
    } catch {
      // Handled by archiveMutation.error
    }
  }

  return (
    <dialog
      className="case-modal"
      ref={dialog}
      onCancel={e => {
        if (archiveMutation.isPending) e.preventDefault();
        else onClose();
      }}
    >
      <div className="modal-top">
        <span className="empty-icon state-icon-warn">
          <Archive size={22} />
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          disabled={archiveMutation.isPending}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      <h2>Archive research case?</h2>
      <p>
        Archiving marks <strong>{researchCase.displayLabel}</strong> as <strong>ARCHIVED</strong> and blocks new
        genomic imports. Existing profiles and analyses remain readable, but restoring an archived case is not supported
        by the backend.
      </p>
      <ErrorNotice error={archiveMutation.error} />
      <div className="modal-actions">
        <Button type="button" className="button-outline" onClick={onClose} disabled={archiveMutation.isPending}>
          Cancel
        </Button>
        <Button loading={archiveMutation.isPending} onClick={confirmArchive}>
          Confirm archive
        </Button>
      </div>
    </dialog>
  );
}
