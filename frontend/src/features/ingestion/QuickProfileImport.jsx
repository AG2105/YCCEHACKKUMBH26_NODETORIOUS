import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button, ErrorNotice } from '../../components/ui';
import { useInspectFileMutation, useUploadProfileMutation } from '../../lib/query/hooks';
import { validateMutationFile, validateCopyNumberFile } from './ingestionUtils';

export default function QuickProfileImport({ researchCase, onPersisted }) {
  const [file, setFile] = useState(null), [inspection, setInspection] = useState(null);
  const [sample, setSample] = useState(''), [build, setBuild] = useState(''), [error, setError] = useState(null);
  const inspect = useInspectFileMutation(), upload = useUploadProfileMutation(researchCase.caseId);
  const [somatic, setSomatic] = useState(false), [provenance, setProvenance] = useState('');
  const [assay, setAssay] = useState(''), [companion, setCompanion] = useState(null);
  const [analyze, setAnalyze] = useState(true), [continuing, setContinuing] = useState(false);
  const saved = useRef(null);
  useEffect(() => { saved.current = null; }, [somatic, provenance, assay, companion, sample, build]);
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function select(next) {
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    saved.current = null; setFile(null); setInspection(null); setSample(''); setBuild(''); setError(null);
    if (!next) return;
    const invalid = await validateMutationFile(next);
    if (abort.signal.aborted) return;
    if (invalid) { setError(new Error(invalid)); return; }
    setFile(next);
    try {
      const data = await inspect.mutateAsync({ file: next, signal: abort.signal });
      if (abort.signal.aborted) return;
      setInspection(data);
      if (data.sampleIds.length === 1) setSample(data.sampleIds[0]);
    } catch (err) { if (!abort.signal.aborted) setError(err); }
  }
  const declared = [...new Set(inspection?.genomeBuildDeclarations || [])].filter(Boolean);
  const detected = declared.length === 1 && /^(GRCh3[78]|hg(?:19|38)|3[78])$/i.test(declared[0]);
  const ready = inspection && sample && (detected || build) && (!somatic || provenance.trim()) && !upload.isPending && !continuing;
  async function submit() {
    if (!ready || !file) return;
    setError(null);
    try {
      setContinuing(true);
      const response = saved.current || await upload.mutateAsync({ file, copyNumberFile: companion, options: { selectedSample: sample, ...(!detected ? { genomeBuild: build } : {}), ...((somatic || assay || researchCase.cancerType) ? { metadata: { ...(assay ? { sequencingType: assay } : {}), ...(researchCase.cancerType ? { cancerType: researchCase.cancerType } : {}), ...(somatic ? { metadata: { med03: { somaticOnly: true, provenance: provenance.trim() } } } : {}) } } : {}) } });
      saved.current = response;
      await onPersisted(response, { analyze });
    } catch (err) { setError(err); } finally { setContinuing(false); }
  }
  const autoStarted = useRef(null);
  const startAutomatically = useEffectEvent(submit);
  useEffect(() => {
    if (analyze && ready && !error && declared.length <= 1 && autoStarted.current !== file) {
      autoStarted.current = file;
      startAutomatically();
    }
  }, [analyze, ready, error, declared.length, file]);
  return <section className="panel compact-panel quick-profile-import">
    <h2>Upload your mutation file</h2>
    <p>Choose a MAF or VCF. With an unambiguous sample and build, upload starts analysis and opens every visualizer automatically. Supply optional context before choosing the file.</p>
    <label>Mutation file<input type="file" accept=".maf,.maf.gz,.vcf,.vcf.gz" disabled={upload.isPending || continuing} onChange={event => select(event.target.files[0])} /></label>
    <ErrorNotice error={error} />
    {inspect.isPending && <p role="status">Checking file and detecting its settings…</p>}
    {inspection && <>
      <p><strong>{file?.name}</strong> · {inspection.sourceRows} rows · {inspection.format}</p>
      {inspection.sampleIds.length === 1 ? <p>Sample detected: <strong>{sample}</strong></p> : <label>Which sample should be imported?<select aria-label="Sample to import" value={sample} onChange={event => setSample(event.target.value)}><option value="">Choose a sample</option>{inspection.sampleIds.map(id => <option key={id} value={id}>{id}</option>)}</select></label>}
      {detected ? <p>Genome build detected: <strong>{declared[0]}</strong></p> : <label>Genome build <small>{declared.length > 1 ? 'The file contains conflicting build declarations. Use advanced import to resolve them.' : 'This file does not declare its build. Select the build used to produce it.'}</small><select aria-label="Genome build" value={build} onChange={event => setBuild(event.target.value)}><option value="">Choose the known build</option><option value="GRCh38">GRCh38</option><option value="GRCh37">GRCh37</option></select></label>}
      {!!inspection.diagnostics?.length && <p className="field-error">{inspection.diagnostics.length} file issues detected. Import will validate each record and report rejected rows.</p>}
    </>}
    <section><h3>Scientific context</h3><p>Only confirm facts established by your data source. Without somatic-call provenance, the research stages remain unavailable.</p>
      <label><span><input type="checkbox" checked={somatic} onChange={event => setSomatic(event.target.checked)} /> I confirm these are verified somatic tumour calls</span></label>
      {somatic && <label>Source of the somatic calls<input aria-label="Somatic call source" value={provenance} onChange={event => setProvenance(event.target.value)} placeholder="Caller/report or laboratory provenance" required /><small>Required for the signatures/pathway research pipeline. This is an attestation, not something inferred from the file.</small></label>}
      <label>Known sequencing assay<select aria-label="Sequencing assay" value={assay} onChange={event => setAssay(event.target.value)}><option value="">Not supplied</option><option value="WGS">Whole-genome (WGS)</option><option value="WES">Whole-exome (WES)</option><option value="PANEL">Gene panel</option></select></label>
      </section>
    <details><summary>Optional companion data</summary><label>Optional copy-number file<input type="file" accept=".csv,.tsv" onChange={async event => { const file = event.target.files[0]; const invalid = await validateCopyNumberFile(file); if (invalid) setError(new Error(invalid)); else { setCompanion(file || null); setError(null); } }} /></label>
    </details>
    <p>Cancer context is inherited from <strong>{researchCase.cancerType || 'the case (not specified)'}</strong>. No purity, ploidy, or copy-number values are invented.</p>
    <label><span><input type="checkbox" checked={analyze} onChange={event => setAnalyze(event.target.checked)} /> Analyze after import</span></label>
    <Button disabled={!ready || declared.length > 1} loading={upload.isPending || continuing} onClick={submit}>{analyze ? 'Analyze' : 'Import and continue'}</Button>
    <p className="table-note">Need copy-number data, tumour measurements, or scientific provenance? Use Advanced import below.</p>
  </section>;
}
