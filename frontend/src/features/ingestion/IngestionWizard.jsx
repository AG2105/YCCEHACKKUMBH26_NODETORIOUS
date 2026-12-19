import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  FileCheck2,
  FileUp,
  Info,
  Plus,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Badge, Button, ErrorNotice } from '../../components/ui';
import { ScientificLimitationNote } from '../../components/common/StateViews';
import {
  buildAutoAnalysisPayload,
  buildIngestionOptions,
  DEFAULT_RESEARCH_METADATA,
  purityPercentToFraction,
  validateCopyNumberFile,
  validateMutationFile,
} from './ingestionUtils';
import { api } from '../../lib/api';
import { AnalysisRunSchema } from '../../contracts/api';
import {
  useInspectFileMutation,
  useNormalizeFileMutation,
  useUploadProfileMutation,
} from '../../lib/query/hooks';

const STEPS = [
  '1. File selection',
  '2. File inspection',
  '3. Configuration',
  '4. Normalization preview',
  '5. Review & confirm',
  '6. Persist profile',
];

const configSchema = z.object({
  genomeBuild: z.enum(['', 'GRCh38', 'GRCh37']),
  tumourPurityPercent: z
    .string()
    .refine(v => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100), {
      message: 'Tumour purity must be a percentage between 0 and 100.',
    }),
  ploidy: z
    .string()
    .refine(v => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= 0), {
      message: 'Ploidy must be a non-negative number.',
    }),
  sequencingType: z.enum(['', 'WGS', 'WES', 'PANEL', 'RNA_SEQ', 'OTHER']),
  sampleType: z.enum(['', 'PRIMARY', 'METASTATIC', 'RELAPSE', 'NORMAL', 'OTHER']),
  cancerType: z.string().max(120, 'Maximum 120 characters'),
  med03Provenance: z.string().max(500),
  med03Annotation: z.string().max(500),
  med03Somatic: z.boolean(),
  med03Complete: z.boolean(),
  med03Assay: z.string().max(80),
  med03CallableGenes: z.string().max(8192),
});

export default function IngestionWizard({ researchCase, onPersisted, onDirtyChange, preserveNavigation }) {
  const [step, setStep] = useState(0);
  const [mutationFile, setMutationFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [drag, setDrag] = useState(false);

  const [copyNumberFile, setCopyNumberFile] = useState(null);
  const [cnError, setCnError] = useState('');

  const [inspectResult, setInspectResult] = useState(null);
  const [selectedSample, setSelectedSample] = useState('');
  const [normalizeResult, setNormalizeResult] = useState(null);
  const [previewPage, setPreviewPage] = useState(1);

  const [multiplicities, setMultiplicities] = useState([]);
  const [multDraftId, setMultDraftId] = useState('');
  const [multDraftVal, setMultDraftVal] = useState('');
  const [multError, setMultError] = useState('');
  const [quickRunning, setQuickRunning] = useState(false);
  const [quickError, setQuickError] = useState(null);

  const fileInputRef = useRef(null);
  const cnInputRef = useRef(null);
  const abortRef = useRef(null);

  const inspectMutation = useInspectFileMutation();
  const normalizeMutation = useNormalizeFileMutation();
  const uploadMutation = useUploadProfileMutation(researchCase.caseId);

  const {
    register,
    getValues,
    watch,
    trigger,
    formState: { errors: formErrors },
  } = useForm({
    resolver: zodResolver(configSchema),
    mode: 'onChange',
    defaultValues: {
      genomeBuild: '',
      cancerType: researchCase.cancerType || 'Breast Cancer',
      ...DEFAULT_RESEARCH_METADATA,
    },
  });

  const watchedValues = step === 4 ? getValues() : {};

  useEffect(() => {
    onDirtyChange?.(Boolean(mutationFile && !uploadMutation.isSuccess));
    return () => onDirtyChange?.(false);
  }, [mutationFile, uploadMutation.isSuccess, onDirtyChange]);

  // Warn user on browser close/refresh or internal SPA link click if a file is staged and not persisted yet.
  useEffect(() => {
    if (!mutationFile || uploadMutation.isSuccess) return undefined;
    const unloadHandler = e => {
      e.preventDefault();
      e.returnValue = '';
    };
    const clickHandler = e => {
      const anchor = e.target?.closest?.('a[href]');
      if (!anchor) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#') || anchor.target === '_blank' || preserveNavigation?.(href)) return;
      if (!window.confirm('You have an unpersisted genomic file staged. Leave the ingestion wizard and discard staged changes?')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unloadHandler);
    document.addEventListener('click', clickHandler, true);
    return () => {
      window.removeEventListener('beforeunload', unloadHandler);
      document.removeEventListener('click', clickHandler, true);
    };
  }, [mutationFile, uploadMutation.isSuccess, preserveNavigation]);

  // Abort any in-flight inspect/normalize on unmount.
  useEffect(() => () => abortRef.current?.abort(), []);

  function invalidatePreviews() {
    setNormalizeResult(null);
    setPreviewPage(1);
    normalizeMutation.reset();
    uploadMutation.reset();
  }

  async function handleSelectMutationFile(file) {
    if (!file) return;
    const err = await validateMutationFile(file);
    if (err) {
      setFileError(err);
      return;
    }
    setFileError('');
    setMutationFile(file);
    setInspectResult(null);
    setSelectedSample('');
    inspectMutation.reset();
    invalidatePreviews();
  }

  async function handleSelectCopyNumber(file) {
    if (!file) return;
    const err = await validateCopyNumberFile(file);
    if (err) {
      setCnError(err);
      return;
    }
    setCnError('');
    setCopyNumberFile(file);
    invalidatePreviews();
  }

  function removeMutationFile() {
    setMutationFile(null);
    setFileError('');
    setInspectResult(null);
    setSelectedSample('');
    inspectMutation.reset();
    invalidatePreviews();
    setStep(0);
  }

  async function runInspection() {
    if (!mutationFile) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const data = await inspectMutation.mutateAsync({ file: mutationFile, signal: controller.signal });
      setInspectResult(data);
      if (data.sampleIds.length === 1) {
        setSelectedSample(data.sampleIds[0]);
      } else {
        setSelectedSample('');
      }
      setStep(1);
    } catch {
      // Surfaced via inspectMutation.error
    }
  }

  async function runNormalization() {
    const valid = await trigger();
    if (!valid || !mutationFile || !selectedSample) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const options = buildIngestionOptions({
      caseId: researchCase.caseId,
      selectedSample,
      configValues: getValues(),
      multiplicities,
    });

    try {
      const data = await normalizeMutation.mutateAsync({
        file: mutationFile,
        copyNumberFile,
        options,
        signal: controller.signal,
      });
      setNormalizeResult(data);
      setPreviewPage(1);
      setStep(3);
    } catch {
      // Surfaced via normalizeMutation.error
    }
  }

  async function launchAllModules(profileId, normalizedProfile) {
    const payload = buildAutoAnalysisPayload(normalizedProfile);
    const idempotencyKey = `run_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    return api(`/profiles/${profileId}/analyses`, {
      method: 'POST',
      body: payload,
      headers: { 'Idempotency-Key': idempotencyKey },
      schema: AnalysisRunSchema,
    });
  }

  async function handleQuickUploadAndRun() {
    if (!mutationFile || quickRunning) return;
    setQuickError(null);
    setQuickRunning(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const inspected = await inspectMutation.mutateAsync({ file: mutationFile, signal: controller.signal });
      setInspectResult(inspected);
      if (inspected.sampleIds.length !== 1) {
        setSelectedSample('');
        setStep(1);
        return;
      }
      const sample = inspected.sampleIds[0];
      setSelectedSample(sample);
      const options = buildIngestionOptions({
        caseId: researchCase.caseId,
        selectedSample: sample,
        configValues: getValues(),
        multiplicities,
      });
      const normalized = await normalizeMutation.mutateAsync({
        file: mutationFile,
        copyNumberFile,
        options,
        signal: controller.signal,
      });
      setNormalizeResult(normalized);
      const res = await uploadMutation.mutateAsync({
        file: mutationFile,
        copyNumberFile,
        options,
      });
      const run = await launchAllModules(res.profile.profileId, normalized.profile);
      onPersisted?.(res, run);
    } catch (error) {
      setQuickError(error);
    } finally {
      setQuickRunning(false);
    }
  }

  async function handlePersist({ launchAll = false } = {}) {
    if (!mutationFile || !selectedSample || !normalizeResult || uploadMutation.isPending || quickRunning) return;
    setQuickError(null);
    try {
      const options = buildIngestionOptions({
        caseId: researchCase.caseId,
        selectedSample,
        configValues: getValues(),
        multiplicities,
      });
      const res = await uploadMutation.mutateAsync({
        file: mutationFile,
        copyNumberFile,
        options,
      });
      if (launchAll) {
        setQuickRunning(true);
        const run = await launchAllModules(res.profile.profileId, normalizeResult.profile);
        onPersisted?.(res, run);
      } else {
        onPersisted?.(res);
      }
    } catch (error) {
      if (launchAll) setQuickError(error);
    } finally {
      if (launchAll) setQuickRunning(false);
    }
  }

  function addMultiplicity() {
    const id = multDraftId.trim();
    const num = Number(multDraftVal);
    if (!id) {
      setMultError('Enter a normalized mutation ID.');
      return;
    }
    if (!Number.isInteger(num) || num < 1) {
      setMultError('Multiplicity must be a positive integer (>= 1).');
      return;
    }
    setMultError('');
    setMultiplicities(prev => [...prev.filter(m => m.mutationId !== id), { mutationId: id, multiplicity: num }]);
    setMultDraftId('');
    setMultDraftVal('');
    invalidatePreviews();
  }

  const currentOptions = buildIngestionOptions({
    caseId: researchCase.caseId,
    selectedSample,
    configValues: watchedValues,
    multiplicities,
  });

  const mutations = normalizeResult?.profile?.mutations || [];
  const previewPages = Math.max(1, Math.ceil(mutations.length / 10));
  const safePage = Math.min(previewPage, previewPages);
  const previewSlice = mutations.slice((safePage - 1) * 10, safePage * 10);

  return (
    <div className="wizard-stack">
      <nav className="wizard-steps panel" aria-label="Ingestion steps">
        {STEPS.map((label, idx) => (
          <div
            key={label}
            className={`wizard-step ${idx === step ? 'wizard-step-active' : ''} ${idx < step ? 'wizard-step-done' : ''}`}
          >
            <span className="step-circle">{idx < step ? <Check size={14} /> : idx + 1}</span>
            <span>{label}</span>
          </div>
        ))}
      </nav>

      {/* STEP 1: FILE SELECTION */}
      {step === 0 && (
        <section className="panel wizard-panel">
          <div className="panel-title">
            <div>
              <h2>Step 1 — Select mutation file</h2>
              <p>Accepted formats: MAF (.maf), VCF (.vcf), and gzipped MAF or VCF (.maf.gz or .vcf.gz), up to 32 MiB.</p>
            </div>
            <FileUp size={20} />
          </div>

          <div
            role="button"
            tabIndex={0}
            className={`dropzone ${drag ? 'dragging' : ''}`}
            onClick={() => fileInputRef.current.click()}
            onKeyDown={e => {
              if (['Enter', ' '].includes(e.key)) {
                e.preventDefault();
                fileInputRef.current.click();
              }
            }}
            onDragOver={e => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={e => {
              e.preventDefault();
              setDrag(false);
              handleSelectMutationFile(e.dataTransfer.files[0]);
            }}
          >
            <UploadCloud size={28} />
            <strong>{mutationFile ? mutationFile.name : 'Drop a mutation file here'}</strong>
            <span>
              {mutationFile
                ? `${(mutationFile.size / 1024).toFixed(1)} KB · Click to replace`
                : 'or click to browse your files'}
            </span>
            <small>MAF · VCF · VCF.GZ / max 32 MiB · UTF-8 text</small>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".maf,.maf.gz,.vcf,.vcf.gz"
            hidden
            onChange={e => handleSelectMutationFile(e.target.files[0])}
          />

          {fileError && (
            <p className="field-error" role="alert">
              {fileError}
            </p>
          )}
          <ErrorNotice error={quickError || inspectMutation.error} />

          <div className="wizard-actions">
            {mutationFile && (
              <Button type="button" className="button-outline" disabled={quickRunning} onClick={removeMutationFile}>
                Remove file
              </Button>
            )}
            <Button
              type="button"
              className="button-outline"
              disabled={!mutationFile || inspectMutation.isPending || quickRunning}
              loading={inspectMutation.isPending && !quickRunning}
              onClick={runInspection}
            >
              Inspect file <ArrowRight size={16} />
            </Button>
            <Button
              type="button"
              disabled={!mutationFile || inspectMutation.isPending || quickRunning}
              loading={quickRunning}
              onClick={handleQuickUploadAndRun}
            >
              Upload &amp; run all modules <ArrowRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* STEP 2: FILE INSPECTION */}
      {step === 1 && inspectResult && (
        <section className="panel wizard-panel">
          <div className="panel-title">
            <div>
              <h2>Step 2 — File inspection results</h2>
              <p>Inspect detected format, sample identifiers, and genome build declarations before configuration.</p>
            </div>
            <Badge tone="green">{inspectResult.format}</Badge>
          </div>

          <dl className="meta-grid">
            <div>
              <dt>Source file</dt>
              <dd>{mutationFile?.name}</dd>
            </div>
            <div>
              <dt>Detected format</dt>
              <dd>{inspectResult.format}</dd>
            </div>
            <div>
              <dt>Source rows</dt>
              <dd>{inspectResult.sourceRows}</dd>
            </div>
            <div>
              <dt>Detected genome build declarations</dt>
              <dd>
                {inspectResult.genomeBuildDeclarations.length
                  ? inspectResult.genomeBuildDeclarations.join(', ')
                  : 'None declared in file'}
              </dd>
            </div>
            <div>
              <dt>File SHA-256</dt>
              <dd>
                <code>{inspectResult.sha256.slice(0, 16)}…</code>
              </dd>
            </div>
          </dl>

          <div className="wizard-subsection">
            <h3>Sample selection</h3>
            {inspectResult.sampleIds.length === 0 ? (
              <div className="info-notice module-notice-warn" role="alert">
                <AlertTriangle size={16} />
                <span>No tumour sample identifiers were detected in this file. Cannot proceed.</span>
              </div>
            ) : inspectResult.sampleIds.length === 1 ? (
              <p className="notes-text">
                Single sample detected: <code>{inspectResult.sampleIds[0]}</code>
              </p>
            ) : (
              <label>
                Select tumour sample ({inspectResult.sampleIds.length} detected — explicit selection required)
                <select
                  aria-label="Select tumour sample"
                  value={selectedSample}
                  onChange={e => {
                    setSelectedSample(e.target.value);
                    invalidatePreviews();
                  }}
                >
                  <option value="">Choose a sample ID…</option>
                  {inspectResult.sampleIds.map(s => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="wizard-subsection">
            <h3>Available genomic fields ({inspectResult.availableFields.length})</h3>
            <div className="capability-pills">
              {inspectResult.availableFields.map(f => (
                <Badge key={f} tone="neutral">
                  {f}
                </Badge>
              ))}
            </div>
          </div>

          {inspectResult.diagnostics.length > 0 && (
            <div className="wizard-subsection">
              <h3>Parsing diagnostics ({inspectResult.diagnostics.length})</h3>
              <ul className="diagnostic-list">
                {inspectResult.diagnostics.map((d, i) => (
                  <li key={i}>
                    {d.line ? `Line ${d.line}: ` : ''}
                    {d.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="wizard-actions">
            <Button type="button" className="button-outline" onClick={() => setStep(0)}>
              <ArrowLeft size={16} /> Back
            </Button>
            <Button type="button" disabled={!selectedSample} onClick={() => setStep(2)}>
              Configure metadata <ArrowRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* STEP 3: GENOMIC CONFIGURATION */}
      {step === 2 && (
        <section className="panel wizard-panel">
          <div className="panel-title">
            <div>
              <h2>Step 3 — Genomic metadata & optional inputs</h2>
              <p>
                All scientific metadata below is optional. Missing values remain null and are never fabricated or
                imputed.
              </p>
            </div>
            <Badge>{selectedSample}</Badge>
          </div>

          <div className="info-notice">
            <Info size={16} />
            <span>
              Default research settings are pre-filled (80% purity, WGS, PRIMARY, somatic report provenance) so all
              modules can run right away. Edit any field below if your sample differs.
            </span>
          </div>

          <form className="config-grid" onSubmit={e => e.preventDefault()}>
            <label>
              User-selected genome build <span>(optional override)</span>
              <select
                {...register('genomeBuild', { onChange: invalidatePreviews })}
                aria-label="Genome build"
              >
                <option value="">
                  {inspectResult?.genomeBuildDeclarations?.length
                    ? `Use file declaration (${inspectResult.genomeBuildDeclarations.join(', ')})`
                    : 'Not specified (requires build declaration in file)'}
                </option>
                <option value="GRCh38">GRCh38</option>
                <option value="GRCh37">GRCh37</option>
              </select>
            </label>

            <label>
              Tumour purity (%) <span>(optional, converted to 0–1 fraction; used by clonal reconstruction)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                placeholder="Leave blank if unknown"
                {...register('tumourPurityPercent', { onChange: invalidatePreviews })}
              />
              {formErrors.tumourPurityPercent && (
                <span className="field-error" role="alert">
                  {formErrors.tumourPurityPercent.message}
                </span>
              )}
            </label>

            <label>
              Ploidy <span>(optional, chromosome sets per cell)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="Leave blank if unknown"
                {...register('ploidy', { onChange: invalidatePreviews })}
              />
              {formErrors.ploidy && (
                <span className="field-error" role="alert">
                  {formErrors.ploidy.message}
                </span>
              )}
            </label>

            <label>
              Sequencing type <span>(optional)</span>
              <select {...register('sequencingType', { onChange: invalidatePreviews })}>
                <option value="">Not specified</option>
                <option value="WGS">WGS</option>
                <option value="WES">WES</option>
                <option value="PANEL">PANEL</option>
                <option value="RNA_SEQ">RNA_SEQ</option>
                <option value="OTHER">OTHER</option>
              </select>
            </label>

            <label>
              Sample type <span>(optional)</span>
              <select {...register('sampleType', { onChange: invalidatePreviews })}>
                <option value="">Not specified</option>
                <option value="PRIMARY">PRIMARY</option>
                <option value="METASTATIC">METASTATIC</option>
                <option value="RELAPSE">RELAPSE</option>
                <option value="NORMAL">NORMAL</option>
                <option value="OTHER">OTHER</option>
              </select>
            </label>

            <label>
              Sample cancer type <span>(optional)</span>
              <input
                placeholder={researchCase.cancerType || 'Leave blank if unspecified'}
                {...register('cancerType', { onChange: invalidatePreviews })}
              />
            </label>
            <label>Somatic report source
              <input {...register('med03Provenance', { onChange: invalidatePreviews })} placeholder="Dataset and release or report provenance" />
              {((watch('med03Somatic') || watch('med03Complete')) && !watch('med03Provenance')?.trim()) && (
                <small className="field-error">Required to save the somatic/complete report attestation below.</small>
              )}
            </label>
            <label>Gene annotation source
              <input {...register('med03Annotation', { onChange: invalidatePreviews })} />
            </label>
            <label><input type="checkbox" {...register('med03Somatic', { onChange: invalidatePreviews })} /> Verified somatic-only report</label>
            <label><input type="checkbox" {...register('med03Complete', { onChange: invalidatePreviews })} /> Complete report for the declared assay</label>
            <label>Verified assay identifier
              <input {...register('med03Assay', { onChange: invalidatePreviews })} />
            </label>
            <label>Verified callable gene symbols for targeted sequencing
              <textarea {...register('med03CallableGenes', { onChange: invalidatePreviews })} placeholder="Comma- or whitespace-separated HGNC symbols" />
            </label>
          </form>

          <div className="wizard-subsection">
            <h3>Optional copy-number segments (.csv / .tsv)</h3>
            <p className="notes-text">
              Expected header: <code>sample_id,chromosome,start_position,end_position,total_copy_number,...</code>.
              Missing copy number is never assumed diploid.
            </p>
            <div className="cn-row">
              <Button type="button" className="button-outline button-small" onClick={() => cnInputRef.current.click()}>
                <FileUp size={15} /> {copyNumberFile ? 'Replace copy-number file' : 'Select copy-number file'}
              </Button>
              {copyNumberFile && (
                <>
                  <span>
                    {copyNumberFile.name} ({(copyNumberFile.size / 1024).toFixed(1)} KB)
                  </span>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Remove copy-number file"
                    onClick={() => {
                      setCopyNumberFile(null);
                      setCnError('');
                      invalidatePreviews();
                    }}
                  >
                    <Trash2 size={15} />
                  </button>
                </>
              )}
            </div>
            <input
              ref={cnInputRef}
              type="file"
              accept=".csv,.tsv"
              hidden
              onChange={e => handleSelectCopyNumber(e.target.files[0])}
            />
            {cnError && (
              <p className="field-error" role="alert">
                {cnError}
              </p>
            )}
          </div>

          <div className="wizard-subsection">
            <h3>Optional mutation multiplicities</h3>
            <p className="notes-text">
              Map normalized <code>mutationId</code>s to integer multiplicities. Missing multiplicities are not
              defaulted to 1 and may restrict downstream clonal reconstruction.
            </p>
            <div className="mult-editor">
              <input
                aria-label="Mutation ID for multiplicity"
                placeholder="Normalized mutationId"
                value={multDraftId}
                onChange={e => setMultDraftId(e.target.value)}
              />
              <input
                aria-label="Multiplicity integer"
                type="number"
                min="1"
                step="1"
                placeholder="Multiplicity (>=1)"
                value={multDraftVal}
                onChange={e => setMultDraftVal(e.target.value)}
              />
              <Button type="button" className="button-outline button-small" onClick={addMultiplicity}>
                <Plus size={14} /> Add
              </Button>
            </div>
            {multError && (
              <p className="field-error" role="alert">
                {multError}
              </p>
            )}
            {multiplicities.length > 0 && (
              <ul className="mult-list">
                {multiplicities.map(m => (
                  <li key={m.mutationId}>
                    <code>{m.mutationId}</code> → <strong>{m.multiplicity}</strong>
                    <button
                      type="button"
                      aria-label={`Remove ${m.mutationId}`}
                      onClick={() => {
                        setMultiplicities(prev => prev.filter(x => x.mutationId !== m.mutationId));
                        invalidatePreviews();
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <ErrorNotice error={normalizeMutation.error} />

          <div className="wizard-actions">
            <Button type="button" className="button-outline" onClick={() => setStep(1)}>
              <ArrowLeft size={16} /> Back
            </Button>
            <Button
              type="button"
              loading={normalizeMutation.isPending}
              disabled={normalizeMutation.isPending}
              onClick={runNormalization}
            >
              Preview normalized records <ArrowRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* STEP 4: NORMALIZATION PREVIEW */}
      {step === 3 && normalizeResult && (
        <section className="panel wizard-panel">
          <div className="panel-title">
            <div>
              <h2>Step 4 — Normalization preview</h2>
              <p>This preview is stateless and has not persisted a profile to the database.</p>
            </div>
            <Badge tone="green">
              {normalizeResult.profile.sampleMetadata?.[0]?.genomeBuild || 'Build resolved'}
            </Badge>
          </div>

          <div className="dashboard-stats">
            <div className="stat-card">
              <div>
                <span>TOTAL / SELECTED ROWS</span>
                <FileCheck2 size={16} />
              </div>
              <strong>
                {String(normalizeResult.quality?.counts?.selectedRows ?? mutations.length)}
              </strong>
              <p>From {String(normalizeResult.quality?.counts?.totalInputRows ?? '—')} input rows</p>
            </div>
            <div className="stat-card">
              <div>
                <span>ACCEPTED / REJECTED</span>
                <Info size={16} />
              </div>
              <strong>
                {String(normalizeResult.quality?.counts?.acceptedRows ?? mutations.length)} /{' '}
                {String(normalizeResult.quality?.counts?.rejectedRows ?? 0)}
              </strong>
              <p>Duplicates: {String(normalizeResult.quality?.counts?.duplicateRecords ?? 0)}</p>
            </div>
            <div className="stat-card">
              <div>
                <span>COPY-NUMBER SEGMENTS</span>
                <FileCheck2 size={16} />
              </div>
              <strong>{normalizeResult.profile.copyNumberSegments?.length ?? 0}</strong>
              <p>{copyNumberFile ? copyNumberFile.name : 'No copy-number file supplied'}</p>
            </div>
          </div>

          {(normalizeResult.warnings?.length > 0 || normalizeResult.missingColumns?.length > 0) && (
            <div className="info-notice module-notice-warn" role="status">
              <AlertTriangle size={16} />
              <div>
                {normalizeResult.warnings?.map((w, i) => (
                  <div key={i}>
                    <strong>{w.code || 'WARNING'}:</strong> {w.message}
                  </div>
                ))}
                {normalizeResult.missingColumns?.length > 0 && (
                  <div>
                    <strong>Missing optional MAF columns:</strong> {normalizeResult.missingColumns.join(', ')}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>GENE</th>
                  <th>CHR</th>
                  <th>POS</th>
                  <th>REF / ALT</th>
                  <th>TYPE</th>
                  <th>PROTEIN</th>
                  <th>VAF</th>
                  <th>CN</th>
                </tr>
              </thead>
              <tbody>
                {previewSlice.map(m => (
                  <tr key={m.mutationId}>
                    <td>
                      <strong>{m.gene || '—'}</strong>
                      <small className="mut-id-sub">{m.mutationId}</small>
                    </td>
                    <td>{m.chromosome || '—'}</td>
                    <td>{m.position ?? '—'}</td>
                    <td>
                      {m.referenceAllele || '—'} → {m.alternateAllele || '—'}
                    </td>
                    <td>{m.variantType || '—'}</td>
                    <td>{m.proteinChange || '—'}</td>
                    <td>{typeof m.vaf === 'number' ? m.vaf.toFixed(3) : '—'}</td>
                    <td>{typeof m.totalCopyNumber === 'number' ? m.totalCopyNumber : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {previewPages > 1 && (
            <div className="pagination">
              <span>
                Showing {previewSlice.length} of {mutations.length} normalized records (Page {safePage} of {previewPages})
              </span>
              <button type="button" disabled={safePage === 1} onClick={() => setPreviewPage(p => p - 1)}>
                Previous
              </button>
              <button type="button" disabled={safePage === previewPages} onClick={() => setPreviewPage(p => p + 1)}>
                Next
              </button>
            </div>
          )}

          <div className="wizard-actions">
            <Button type="button" className="button-outline" onClick={() => setStep(2)}>
              <ArrowLeft size={16} /> Edit configuration
            </Button>
            <Button type="button" onClick={() => setStep(4)}>
              Review & confirm <ArrowRight size={16} />
            </Button>
          </div>
        </section>
      )}

      {/* STEP 5: REVIEW & CONFIRMATION */}
      {step === 4 && normalizeResult && (
        <section className="panel wizard-panel">
          <div className="panel-title">
            <div>
              <h2>Step 5 — Review & confirm persistence</h2>
              <p>
                The backend will re-normalize the original file with these exact options when persisting the profile.
              </p>
            </div>
            <Badge tone="amber">Ready to persist</Badge>
          </div>

          <dl className="meta-grid">
            <div>
              <dt>Research case</dt>
              <dd>{researchCase.displayLabel}</dd>
            </div>
            <div>
              <dt>Mutation file</dt>
              <dd>{mutationFile?.name}</dd>
            </div>
            <div>
              <dt>Copy-number file</dt>
              <dd>{copyNumberFile ? copyNumberFile.name : 'None'}</dd>
            </div>
            <div>
              <dt>Selected sample</dt>
              <dd>
                <code>{selectedSample}</code>
              </dd>
            </div>
            <div>
              <dt>Detected vs resolved build</dt>
              <dd>
                Detected: {inspectResult?.genomeBuildDeclarations?.join(', ') || 'None'} · Resolved:{' '}
                <strong>{normalizeResult.profile.sampleMetadata?.[0]?.genomeBuild || 'Unspecified'}</strong>
              </dd>
            </div>
            <div>
              <dt>Tumour purity</dt>
              <dd>
                {purityPercentToFraction(watchedValues.tumourPurityPercent) !== null
                  ? `${watchedValues.tumourPurityPercent}% (fraction ${purityPercentToFraction(watchedValues.tumourPurityPercent)})`
                  : 'Not provided (null)'}
              </dd>
            </div>
            <div>
              <dt>Normalized mutations</dt>
              <dd>{mutations.length}</dd>
            </div>
            <div>
              <dt>Configured multiplicities</dt>
              <dd>{Object.keys(currentOptions.metadata?.metadata?.clonality?.mutationMultiplicities || {}).length}</dd>
            </div>
          </dl>

          <ScientificLimitationNote title="Data & normalization limitations">
            Normalized records reflect syntactic normalization only, not reference-aware left alignment or independent
            biological validation. Persisting this profile does not automatically launch an analysis.
          </ScientificLimitationNote>

          <ErrorNotice error={quickError || uploadMutation.error} />

          <div className="wizard-actions">
            <Button
              type="button"
              className="button-outline"
              disabled={uploadMutation.isPending || quickRunning}
              onClick={() => setStep(3)}
            >
              <ArrowLeft size={16} /> Back to preview
            </Button>
            <Button
              type="button"
              className="button-outline"
              loading={uploadMutation.isPending && !quickRunning}
              disabled={uploadMutation.isPending || quickRunning}
              onClick={() => handlePersist({ launchAll: false })}
            >
              Persist genomic profile <ArrowRight size={16} />
            </Button>
            <Button
              type="button"
              loading={quickRunning}
              disabled={uploadMutation.isPending || quickRunning}
              onClick={() => handlePersist({ launchAll: true })}
            >
              Persist &amp; run all modules <ArrowRight size={16} />
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
