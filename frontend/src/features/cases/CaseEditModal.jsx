import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, FolderOpen, X } from 'lucide-react';
import { Button, ErrorNotice } from '../../components/ui';
import { useUpdateCaseMutation } from '../../lib/query/hooks';

const editCaseFormSchema = z.object({
  displayLabel: z.string().trim().min(1, 'Case label is required').max(120, 'Maximum 120 characters'),
  cancerType: z.string().trim().max(120, 'Maximum 120 characters'),
  researchNotes: z.string().trim().max(2000, 'Maximum 2000 characters'),
});

export default function CaseEditModal({ researchCase, onClose, onUpdated }) {
  const dialog = useRef(null);
  const updateMutation = useUpdateCaseMutation(researchCase.caseId);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(editCaseFormSchema),
    defaultValues: {
      displayLabel: researchCase.displayLabel || '',
      cancerType: researchCase.cancerType || '',
      researchNotes: researchCase.researchNotes || '',
    },
  });

  useEffect(() => {
    const d = dialog.current;
    d.showModal();
    return () => {
      if (d.open) d.close();
    };
  }, []);

  async function onSubmit(values) {
    try {
      const updated = await updateMutation.mutateAsync({
        displayLabel: values.displayLabel,
        cancerType: values.cancerType ? values.cancerType : null,
        researchNotes: values.researchNotes ? values.researchNotes : null,
      });
      onUpdated?.(updated);
      onClose();
    } catch {
      // Handled by updateMutation.error
    }
  }

  return (
    <dialog
      className="case-modal"
      ref={dialog}
      onCancel={e => {
        if (updateMutation.isPending) e.preventDefault();
        else onClose();
      }}
    >
      <div className="modal-top">
        <span className="empty-icon">
          <FolderOpen size={22} />
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          disabled={updateMutation.isPending}
          aria-label="Close dialog"
        >
          <X size={20} />
        </button>
      </div>
      <h2>Edit research case</h2>
      <p>Update case label, cancer context, or research notes.</p>
      <ErrorNotice error={updateMutation.error} />
      <form onSubmit={handleSubmit(onSubmit)} className="case-form">
        <label>
          Case label
          <input {...register('displayLabel')} placeholder="e.g. Lung research cohort · 001" autoFocus />
          {errors.displayLabel && (
            <span className="field-error" role="alert">
              {errors.displayLabel.message}
            </span>
          )}
        </label>
        <label>
          Cancer context <span>(optional)</span>
          <input {...register('cancerType')} placeholder="e.g. lung adenocarcinoma" />
          {errors.cancerType && (
            <span className="field-error" role="alert">
              {errors.cancerType.message}
            </span>
          )}
        </label>
        <label>
          Research notes <span>(optional)</span>
          <textarea {...register('researchNotes')} placeholder="Research context for your team…" />
          {errors.researchNotes && (
            <span className="field-error" role="alert">
              {errors.researchNotes.message}
            </span>
          )}
        </label>
        <div className="modal-actions">
          <Button type="button" className="button-outline" onClick={onClose} disabled={updateMutation.isPending}>
            Cancel
          </Button>
          <Button loading={updateMutation.isPending}>
            Save changes <ArrowRight size={16} />
          </Button>
        </div>
      </form>
    </dialog>
  );
}
