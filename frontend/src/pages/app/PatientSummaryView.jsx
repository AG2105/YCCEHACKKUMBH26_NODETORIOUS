import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, Dna, HelpCircle, Printer, ShieldAlert } from 'lucide-react';
import { Badge, Button } from '../../components/ui';
import { ScientificLimitationNote } from '../../components/common/StateViews';
import {
  useAnalysisModuleResultQuery,
  useProfileMutationsQuery,
} from '../../lib/query/hooks';

export default function PatientSummaryView({ analysisId, analysis, profile }) {
  const mutationsQuery = useProfileMutationsQuery(analysis?.profileId, { page: 1, limit: 20 });

  const slots = analysis?.slots || analysis?.modules || [];
  const isCompleted = id => slots.find(s => s.moduleId === id)?.status === 'COMPLETED';

  const sigQuery = useAnalysisModuleResultQuery(analysisId, 'signatures', { enabled: isCompleted('signatures') });
  const pathQuery = useAnalysisModuleResultQuery(analysisId, 'pathways', { enabled: isCompleted('pathways') });
  const tumorQuery = useAnalysisModuleResultQuery(analysisId, 'tumorResearch', { enabled: isCompleted('tumorResearch') });
  const cloneQuery = useAnalysisModuleResultQuery(analysisId, 'clonalEvolution', { enabled: isCompleted('clonalEvolution') });
  const evQuery = useAnalysisModuleResultQuery(analysisId, 'clinicalEvidence', { enabled: isCompleted('clinicalEvidence') });

  const mutations = mutationsQuery.data?.items || [];
  const uniqueGenes = [...new Set(mutations.map(m => m.gene).filter(Boolean))];
  const tumorStages = tumorQuery.data?.result?.data?.stages;
  const legacyPathways = pathQuery.data?.result?.data?.pathways || [];
  const pathways = legacyPathways.length ? legacyPathways : (tumorStages?.reactome_enrichment?.data?.pathways || []);
  const topPathways = pathways.slice(0, 4).map(p => p.name || p.pathwayId);
  const legacySigIds = sigQuery.data?.result?.data?.detectedSignatureIds || [];
  const tumorSigIds = [tumorStages?.sbs96_activities?.data, tumorStages?.id83_activities?.data]
    .flatMap(fit => {
      if (!fit) return [];
      const rows = fit.signatures ?? Object.entries(fit.attributedCounts ?? {}).map(([signatureId, attributedMutationCount]) => ({ signatureId, attributedMutationCount }));
      return rows.filter(row => row.attributedMutationCount > 0).map(row => row.signatureId);
    });
  const sigIds = legacySigIds.length ? legacySigIds : tumorSigIds;
  const clones = cloneQuery.data?.result?.data?.clones || [];
  const evidenceItems = evQuery.data?.result?.data || [];

  const questions = [
    uniqueGenes.length > 0
      ? `My test mentions changes in ${uniqueGenes.slice(0, 3).join(', ')}. Could you explain what these genes do and whether they affect my care plan?`
      : 'Could you walk me through the main genetic findings from this sample?',
    topPathways.length > 0
      ? `The report highlights the "${topPathways[0]}" cell process. How does that relate to my diagnosis?`
      : 'Are any key cell repair or growth pathways affected in my sample?',
    clones.length > 1
      ? `It notes ${clones.length} distinct groups of tumour cells. Does having multiple cell groups change how we monitor things over time?`
      : null,
    evidenceItems.length > 0
      ? 'Are there targeted therapies or clinical trials linked to these genetic findings that we should discuss?'
      : 'Would genetic counseling or clinical trial screening be helpful for me?',
  ].filter(Boolean);

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">PLAIN-LANGUAGE EDUCATIONAL GUIDE</div>
          <h1>Your Genomic Summary</h1>
          <p>
            A simplified overview of your sample&apos;s results designed to help you prepare questions for your
            oncologist.
          </p>
        </div>
        <div className="page-actions">
          <Button className="button-outline button-small" onClick={() => window.print()}>
            <Printer size={15} /> Print 1-page summary
          </Button>
          {analysis?.profileId && (
            <Link to={`/app/profiles/${analysis.profileId}/proteins`} className="button button-small">
              <Dna size={15} /> View protein region
            </Link>
          )}
        </div>
      </div>

      <div className="dashboard-stats">
        <div className="stat-card">
          <div>
            <span>1. WHAT WAS FOUND</span>
            <Dna size={17} />
          </div>
          <strong>{profile?.mutationCount ?? mutations.length ?? '—'} changes</strong>
          <p>
            {uniqueGenes.length > 0
              ? `Genes noted: ${uniqueGenes.slice(0, 4).join(', ')}${uniqueGenes.length > 4 ? '…' : ''}`
              : 'DNA changes compared against a standard human reference.'}
          </p>
        </div>

        <div className="stat-card">
          <div>
            <span>2. BODY PROCESSES AFFECTED</span>
            <CheckCircle2 size={17} />
          </div>
          <strong>{topPathways.length > 0 ? `${pathways.length} processes` : sigIds.length ? `${sigIds.length} patterns` : 'Pending'}</strong>
          <p>
            {topPathways.length > 0
              ? `Top process: ${topPathways[0]}`
              : sigIds.length > 0
                ? 'DNA pattern analysis completed.'
                : 'Pathway and pattern summaries appear once those checks run.'}
          </p>
        </div>

        <div className="stat-card">
          <div>
            <span>3. CELL GROUPS</span>
            <BookOpen size={17} />
          </div>
          <strong>{clones.length > 0 ? `${clones.length} group${clones.length === 1 ? '' : 's'}` : 'Not run'}</strong>
          <p>
            {clones.length > 1
              ? 'Main group plus smaller secondary cell populations detected.'
              : clones.length === 1
                ? 'One primary cell population detected.'
                : 'Cell group analysis was not included in this run.'}
          </p>
        </div>
      </div>

      <section className="panel compact-panel">
        <div className="panel-title">
          <div>
            <h2>What these results mean in plain terms</h2>
            <p>Technical scores, drug-resistance simulations, and raw statistical charts are hidden in Patient Guide mode.</p>
          </div>
          <Badge tone="green">Educational View</Badge>
        </div>
        <ul className="plain-list">
          <li>
            <strong>Genes &amp; Proteins:</strong>{' '}
            {uniqueGenes.length > 0
              ? `Changes were observed in ${uniqueGenes.slice(0, 6).join(', ')}. Genes act like instruction manuals for proteins that control cell growth and DNA repair.`
              : 'No specific named genes were highlighted in the loaded preview.'}
          </li>
          <li>
            <strong>Biological Processes:</strong>{' '}
            {topPathways.length > 0
              ? `Your changes group around ${topPathways.join(', ')}.`
              : 'Pathway results are not available for this run. Open the analysis overview to review missing data or service requirements.'}
          </li>
          <li>
            <strong>DNA Pattern Clues:</strong>{' '}
            {sigIds.length > 0
              ? `Detected ${sigIds.length} mutational pattern(s) (${sigIds.slice(0, 3).join(', ')}), which reflect how DNA changes accumulated over time.`
              : 'DNA pattern clues are available once the Signatures check runs.'}
          </li>
          <li>
            <strong>Published Research Notes:</strong>{' '}
            {evidenceItems.length > 0
              ? `${evidenceItems.length} published research entry/entries were linked for your doctor to review.`
              : 'No published research notes were linked in this run.'}
          </li>
        </ul>
      </section>

      <section className="panel compact-panel">
        <div className="panel-title">
          <div>
            <h2>Questions to ask your oncologist</h2>
            <p>Bring this checklist to your next appointment.</p>
          </div>
          <HelpCircle size={18} />
        </div>
        <ul className="plain-list">
          {questions.map((q, idx) => (
            <li key={idx}>{q}</li>
          ))}
        </ul>
      </section>

      <ScientificLimitationNote title="Educational summary only — not medical advice">
        <ShieldAlert size={14} style={{ display: 'inline', marginRight: 6 }} />
        This plain-language guide is for educational understanding only. It is not a medical diagnosis and does not
        recommend or prescribe any treatment. Always review genomic reports with a qualified oncologist or genetic
        counselor.
      </ScientificLimitationNote>
    </div>
  );
}
