import { clinicalReportStore } from '../evidence/evidence.reports.js';
import { assertInput } from '../profiles/persistence.errors.js';

function num(value, digits = 3) {
  return typeof value === 'number' && Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

function summarizeModules(run) {
  if (!run?.slots?.length) return { completed: [], failed: [], pending: [] };
  return {
    completed: run.slots.filter((s) => s.status === 'COMPLETED').map((s) => s.moduleId),
    failed: run.slots.filter((s) => s.status === 'FAILED').map((s) => s.moduleId),
    pending: run.slots
      .filter((s) => !['COMPLETED', 'FAILED', 'CANCELLED', 'SKIPPED'].includes(s.status))
      .map((s) => s.moduleId),
  };
}

function formatMutationLine(m) {
  const loc = m.chromosome && m.position ? `chr${m.chromosome}:${m.position}` : 'position unknown';
  const ref = m.payload?.referenceAllele ?? m.referenceAllele;
  const alt = m.payload?.alternateAllele ?? m.alternateAllele;
  const alleles = ref && alt ? ` ${ref}>${alt}` : '';
  const protein = m.payload?.proteinChange ? ` (${m.payload.proteinChange})` : '';
  const consequence = m.payload?.consequence ? `, consequence: ${m.payload.consequence}` : '';
  const vaf = num(m.vaf);
  const vafText = vaf !== null ? `, VAF ${vaf}` : '';
  const cn = num(m.totalCopyNumber, 2);
  const cnText = cn !== null ? `, CN ${cn}` : '';
  return `${m.gene || 'UNANNOTATED'}${protein} at ${loc}${alleles} [${m.variantType || 'SNV'}${consequence}${vafText}${cnText}]`;
}

function addArtifactChunks(chunks, moduleId, artifact, analysisId) {
  const data = artifact?.data;
  if (!data) return;

  if (moduleId === 'annotations' && Array.isArray(data)) {
    const annotated = data.slice(0, 60);
    const lines = annotated.map((a) => {
      const genes = a.geneIdentifiers?.join(', ') || 'unmapped';
      const cons = a.variantConsequences?.join(', ') || 'unspecified';
      const prot = a.proteinAnnotations?.map((p) => p.change).filter(Boolean).join(', ');
      return `${a.mutationId}: genes=[${genes}], consequences=[${cons}]${prot ? `, protein=[${prot}]` : ''}`;
    });
    chunks.push({
      chunkId: `module:annotations:${analysisId}`,
      category: 'annotations',
      title: `Variant Annotations (${data.length} records)`,
      text: `Ensembl VEP annotations for ${data.length} variants. ${lines.join(' | ')}`,
      tags: ['annotation', 'vep', 'consequence', 'protein', 'transcript'],
      metadata: { analysisId, moduleId, count: data.length },
    });
    return;
  }

  if (moduleId === 'signatures' && typeof data === 'object') {
    const weights = (data.signatureWeights || [])
      .slice(0, 10)
      .map((w) => `${w.signatureId}: ${num(w.weight ?? w.exposure, 4)}`)
      .join(', ');
    const cosine = num(data.cosineSimilarity, 4);
    const reconErr = num(data.reconstructionError, 4);
    chunks.push({
      chunkId: `module:signatures:${analysisId}`,
      category: 'signatures',
      title: 'COSMIC Mutational Signatures',
      text: [
        `Mutational signature decomposition (${data.referenceSignatureVersion || 'COSMIC'}, genome ${data.genomeBuild || 'unknown'}).`,
        `Detected signatures: ${data.detectedSignatureIds?.join(', ') || 'none above threshold'}.`,
        weights ? `Signature weights: ${weights}.` : null,
        cosine !== null ? `Reconstruction cosine similarity: ${cosine}.` : null,
        reconErr !== null ? `Reconstruction L2 residual: ${reconErr}.` : null,
      ]
        .filter(Boolean)
        .join(' '),
      tags: ['signatures', 'cosmic', 'sbs96', 'mutational', ...(data.detectedSignatureIds || [])],
      metadata: { analysisId, moduleId, detectedSignatureIds: data.detectedSignatureIds || [] },
    });
    return;
  }

  if (moduleId === 'pathways' && typeof data === 'object') {
    const pathways = (data.pathways || []).slice(0, 12);
    const lines = pathways.map((p) => {
      const genes = (p.affectedGenes || []).slice(0, 8).join(', ');
      return `${p.name || p.pathwayId} (${p.pathwayId}, score=${num(p.disruptionScore ?? p.score, 4)}${genes ? `, genes: ${genes}` : ''})`;
    });
    chunks.push({
      chunkId: `module:pathways:${analysisId}`,
      category: 'pathways',
      title: `Disrupted Biological Pathways (${data.pathways?.length ?? pathways.length})`,
      text: `Network propagation pathway disruption (${data.metricDefinition || 'PageRank score'}, graph ${data.graphVersion || 'STRING/Reactome'}). Top disrupted pathways: ${lines.join(' | ') || 'None met propagation criteria.'}`,
      tags: [
        'pathways',
        'reactome',
        'string',
        'network',
        'disruption',
        ...pathways.flatMap((p) => p.affectedGenes || []).slice(0, 20),
      ],
      metadata: { analysisId, moduleId, count: data.pathways?.length ?? 0 },
    });
    return;
  }

  if (moduleId === 'clonalEvolution' && typeof data === 'object') {
    const clones = data.clones || [];
    const lines = clones.map(
      (c) =>
        `${c.cloneId} (${c.classification || 'SUBCLONE'}, CCF=${num(c.cellularPrevalence, 3)}, parent=${c.parentCloneId || 'root'}, mutations=${c.mutationIds?.length ?? c.mutations?.length ?? 'n/a'})`
    );
    chunks.push({
      chunkId: `module:clonalEvolution:${analysisId}`,
      category: 'clonality',
      title: `Clonal Population & Phylogeny (${clones.length} clones)`,
      text: `Clonal reconstruction identified ${clones.length} population(s): ${lines.join(' | ') || 'None'}. ${data.uncertaintySummary || ''}`.trim(),
      tags: ['clonality', 'phylogeny', 'subclone', 'trunk', 'branch', 'evolution', 'ccf'],
      metadata: { analysisId, moduleId, cloneCount: clones.length },
    });
    return;
  }

  if (moduleId === 'resistanceForecast' && typeof data === 'object') {
    const entries = (data.matrix || data.entries || data.forecasts || []).slice(0, 30);
    const lines = entries.map(
      (r) =>
        `${r.drugName || r.drugId} vs ${r.cloneId}: score=${r.score ?? r.resistanceScore ?? 'unknown'} (${r.status || r.confidence || 'uncalibrated'}${r.evidenceIds?.length ? `, evidence=${r.evidenceIds.join(',')}` : ''})`
    );
    chunks.push({
      chunkId: `module:resistanceForecast:${analysisId}`,
      category: 'resistance',
      title: `Clone-Level Drug Resistance Forecast (${entries.length} entries)`,
      text: `Research drug resistance matrix across clones: ${lines.join(' | ') || 'No drug entries evaluated.'}`,
      tags: ['resistance', 'drug', 'sensitivity', 'therapy', ...entries.map((e) => e.drugName || e.drugId).filter(Boolean)],
      metadata: { analysisId, moduleId, count: entries.length },
    });
    return;
  }

  if (moduleId === 'prediction' && typeof data === 'object') {
    const topFeatures = (data.topFeatures || data.featureContributions || [])
      .slice(0, 8)
      .map((f) => `${f.feature || f.gene}: ${num(f.weight ?? f.value ?? f.contribution, 3)}`)
      .join(', ');
    chunks.push({
      chunkId: `module:prediction:${analysisId}`,
      category: 'prediction',
      title: `Predictive Research Classifier (${data.modelVersion || 'model'})`,
      text: [
        `Predicted research class/label: ${data.predictedLabel ?? data.prediction ?? 'unspecified'}.`,
        typeof data.probability === 'number' ? `Score/probability: ${num(data.probability, 4)}.` : null,
        typeof data.score === 'number' ? `Research score: ${num(data.score, 4)}.` : null,
        topFeatures ? `Key features: ${topFeatures}.` : null,
        'Research classifier output only; not a clinical diagnostic call.',
      ]
        .filter(Boolean)
        .join(' '),
      tags: ['prediction', 'subtype', 'ml', 'classifier', 'score'],
      metadata: { analysisId, moduleId },
    });
    return;
  }

  if (moduleId === 'cohortComparison' && typeof data === 'object') {
    const ds = (data.datasets || data.comparisons || []).slice(0, 8);
    const lines = ds.map(
      (d) =>
        `${d.datasetId} (patients=${d.eligiblePatientCount ?? 'n/a'}, overlappingGenes=${(d.overlappingGenes || []).slice(0, 6).join(', ') || 'none'})`
    );
    chunks.push({
      chunkId: `module:cohortComparison:${analysisId}`,
      category: 'cohorts',
      title: `Cohort Overlap Comparison (${ds.length} datasets)`,
      text: `Descriptive gene-symbol comparison against imported public cancer cohorts: ${lines.join(' | ') || JSON.stringify(data).slice(0, 500)}`,
      tags: ['cohort', 'tcga', 'cbioportal', 'similar', 'overlap'],
      metadata: { analysisId, moduleId },
    });
    return;
  }

  if (moduleId === 'clinicalEvidence') {
    const records = Array.isArray(data) ? data : data.records || data.evidence || [];
    if (!records.length) {
      chunks.push({
        chunkId: `module:clinicalEvidence:${analysisId}`,
        category: 'evidence',
        title: 'Clinical Evidence Summary (0 records)',
        text: 'Clinical evidence lookup completed with 0 matching CIViC evidence items for this profile.',
        tags: ['evidence', 'civic', 'therapy', 'drug'],
        metadata: { analysisId, moduleId, count: 0 },
      });
      return;
    }

    for (let idx = 0; idx < Math.min(records.length, 30); idx += 1) {
      const ev = records[idx];
      const therapies = (ev.therapies || []).map((t) => t.name || t).filter(Boolean).join(', ');
      const disease = ev.disease?.name || ev.disease || 'unspecified cancer';
      const pmid = ev.publication?.pmid ? `PMID:${ev.publication.pmid}` : '';
      chunks.push({
        chunkId: `evidence:${analysisId}:${idx}`,
        category: 'evidence',
        title: `CIViC Evidence · ${ev.gene || ev.mutationId || 'Variant'}${therapies ? ` (${therapies})` : ''}`,
        text: [
          `Gene/Mutation: ${ev.gene || ev.mutationId || 'unknown'}.`,
          `Level ${ev.evidenceLevel || 'n/a'} ${ev.evidenceType || ''} (${ev.evidenceDirection || ''} ${ev.significance || ''}) in ${disease}.`,
          therapies ? `Therapies: ${therapies}.` : null,
          ev.description || '',
          pmid ? `Source: ${pmid}.` : null,
        ]
          .filter(Boolean)
          .join(' '),
        tags: [
          'evidence',
          'civic',
          'drug',
          'therapy',
          ev.gene,
          ...(ev.therapies || []).map((t) => t.name || t),
        ].filter(Boolean),
        metadata: { analysisId, moduleId, evidenceId: ev.id ?? idx, url: ev.url ?? null },
      });
    }
  }
}

function buildSuggestedPrompts(caseDoc, genes, moduleSummary, evidenceCount) {
  const prompts = [];
  const label = caseDoc.displayLabel || caseDoc.caseId;
  prompts.push(`Summarize the overall genomic findings for ${label}.`);

  if (genes.length > 0) {
    prompts.push(`What mutations were detected in ${genes.slice(0, 3).join(', ')} and what are their allele frequencies (VAF)?`);
  }
  if (evidenceCount > 0 || moduleSummary.completed.includes('resistanceForecast')) {
    prompts.push('What drug sensitivity, resistance signals, or CIViC evidence apply to this case?');
  }
  if (moduleSummary.completed.includes('pathways')) {
    prompts.push('Which biological pathways are most disrupted in this tumour?');
  }
  if (moduleSummary.completed.includes('signatures')) {
    prompts.push('Which COSMIC mutational signatures were detected and how strong is the fit?');
  }
  if (moduleSummary.completed.includes('clonalEvolution')) {
    prompts.push('How are tumour subclones structured in this case?');
  }
  prompts.push('What data gaps or unrun analyses should I be aware of for this case?');
  return prompts.slice(0, 5);
}

export async function buildCaseRagContext({
  caseId,
  ownerId,
  analysisId = null,
  persistence,
  analysisSvc,
}) {
  const caseDoc = await persistence.Case.findOne({ caseId, ownerId }).lean();
  assertInput(caseDoc, 'Resource not found', 404, 'NOT_FOUND');

  const profiles = await persistence.MutationProfile.find({ caseId })
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  const activeProfile = profiles.find((p) => p.status === 'READY') ?? profiles[0] ?? null;

  const mutations = activeProfile
    ? await persistence.Mutation.find({ profileId: activeProfile.profileId })
        .sort({ ordinal: 1 })
        .limit(400)
        .lean()
    : [];

  let selectedRun = null;
  if (analysisId) {
    const requested = await analysisSvc.models.AnalysisRun.findOne({ analysisId, caseId }).lean();
    assertInput(requested, 'Analysis not found for this case', 404, 'NOT_FOUND');
    selectedRun = requested;
  } else {
    selectedRun = await analysisSvc.models.AnalysisRun.findOne({ caseId })
      .sort({ createdAt: -1 })
      .lean();
  }

  const moduleSummary = summarizeModules(selectedRun);
  const chunks = [];

  chunks.push({
    chunkId: `case:overview:${caseDoc.caseId}`,
    category: 'overview',
    title: `Case Overview · ${caseDoc.displayLabel}`,
    text: [
      `Case "${caseDoc.displayLabel}" (${caseDoc.caseId}), status: ${caseDoc.status}.`,
      `Cancer type: ${caseDoc.cancerType || 'unspecified'}.`,
      caseDoc.researchNotes ? `Research notes: ${caseDoc.researchNotes}.` : null,
      `Profiles uploaded: ${profiles.length}.`,
      activeProfile
        ? `Active profile ${activeProfile.profileId} (${activeProfile.genomeBuild}, ${activeProfile.mutationCount} mutations, ${activeProfile.segmentCount} copy-number segments, status ${activeProfile.status}).`
        : 'No mutation profile uploaded yet.',
      selectedRun
        ? `Selected analysis ${selectedRun.analysisId} is ${selectedRun.status}. Completed modules: ${moduleSummary.completed.join(', ') || 'none'}. Failed modules: ${moduleSummary.failed.join(', ') || 'none'}.`
        : 'No analysis run launched yet for this case.',
    ]
      .filter(Boolean)
      .join(' '),
    tags: ['overview', 'case', 'summary', caseDoc.cancerType, caseDoc.displayLabel].filter(Boolean),
    metadata: { caseId: caseDoc.caseId, status: caseDoc.status },
  });

  if (activeProfile) {
    const sample = activeProfile.sampleMetadata?.[0] || null;
    const purity = sample?.tumourPurity ?? null;
    const warnings = (activeProfile.validationWarnings || []).slice(0, 5).map((w) => w.message || w.code).filter(Boolean);
    chunks.push({
      chunkId: `profile:quality:${activeProfile.profileId}`,
      category: 'quality',
      title: `Profile Quality & Readiness (${activeProfile.genomeBuild})`,
      text: [
        `Profile ${activeProfile.profileId} on ${activeProfile.genomeBuild}: ${activeProfile.mutationCount} mutations, ${activeProfile.segmentCount} copy-number segments.`,
        purity !== null ? `Sample tumour purity: ${purity}.` : 'Tumour purity not supplied.',
        `Quality metrics: ${JSON.stringify(activeProfile.dataQuality || {})}.`,
        `Module readiness: ${JSON.stringify(activeProfile.readiness || {})}.`,
        warnings.length ? `Validation warnings: ${warnings.join('; ')}.` : null,
      ]
        .filter(Boolean)
        .join(' '),
      tags: ['quality', 'readiness', 'purity', 'vcf', 'maf', activeProfile.genomeBuild],
      metadata: { profileId: activeProfile.profileId },
    });
  }

  const byGene = new Map();
  for (const m of mutations) {
    const geneKey = m.gene || 'UNANNOTATED';
    if (!byGene.has(geneKey)) byGene.set(geneKey, []);
    byGene.get(geneKey).push(m);
  }

  const rankedGenes = [...byGene.entries()]
    .sort((a, b) => {
      if (a[0] === 'UNANNOTATED') return 1;
      if (b[0] === 'UNANNOTATED') return -1;
      return b[1].length - a[1].length;
    })
    .slice(0, 40);

  for (const [geneKey, list] of rankedGenes) {
    const sampleLines = list.slice(0, 8).map(formatMutationLine);
    chunks.push({
      chunkId: `gene:${activeProfile?.profileId || caseId}:${geneKey}`,
      category: 'mutation',
      title: `${geneKey} Mutations (${list.length})`,
      text: `Gene ${geneKey} has ${list.length} recorded variant(s) in ${caseDoc.displayLabel}: ${sampleLines.join('; ')}.`,
      tags: ['mutation', 'variant', 'gene', 'vaf', geneKey.toLowerCase()],
      metadata: { gene: geneKey, count: list.length },
    });
  }

  let evidenceCount = 0;
  if (selectedRun) {
    for (const slot of selectedRun.slots || []) {
      if (slot.status !== 'COMPLETED' || !slot.artifactId) continue;
      try {
        const artifact = await analysisSvc.readArtifact(slot.artifactId);
        addArtifactChunks(chunks, slot.moduleId, artifact, selectedRun.analysisId);
        if (slot.moduleId === 'clinicalEvidence') {
          const data = artifact?.data;
          evidenceCount = Array.isArray(data) ? data.length : data?.records?.length || data?.evidence?.length || 0;
        }
      } catch {
        // Skip unreadable artifact without crashing assistant context build
      }
    }

    if (moduleSummary.completed.includes('clinicalEvidence')) {
      try {
        const report = await clinicalReportStore(analysisSvc.models.AnalysisRun.db).read(selectedRun.analysisId);
        if (report?.results?.length) {
          const actionable = report.results
            .filter((r) => r.evidence?.length || r.therapies?.length)
            .slice(0, 12)
            .map(
              (r) =>
                `${r.gene || r.mutationId}: ${(r.evidence || [])
                  .slice(0, 3)
                  .map((e) => `${e.significance || e.evidenceType} (${(e.therapies || []).map((t) => t.name || t).join(', ') || 'n/a'}, level ${e.evidenceLevel || 'n/a'})`)
                  .join('; ')}`
            );
          if (actionable.length) {
            chunks.push({
              chunkId: `clinicalReport:${selectedRun.analysisId}`,
              category: 'evidence',
              title: `Detailed Clinical Evidence Sidecar (${report.results.length} variants)`,
              text: `Clinical report summary (${report.status}): ${actionable.join(' | ')}`,
              tags: ['evidence', 'civic', 'report', 'therapy', 'drug'],
              metadata: { analysisId: selectedRun.analysisId },
            });
          }
        }
      } catch {
        // Sidecar optional
      }
    }
  }

  const annotatedGenes = [...byGene.keys()].filter((g) => g !== 'UNANNOTATED');
  const categoryCounts = {};
  for (const ch of chunks) {
    categoryCounts[ch.category] = (categoryCounts[ch.category] || 0) + 1;
  }

  return {
    caseDoc,
    activeProfile,
    selectedRun,
    moduleSummary,
    genes: annotatedGenes,
    chunks,
    summary: {
      caseId: caseDoc.caseId,
      displayLabel: caseDoc.displayLabel,
      cancerType: caseDoc.cancerType || null,
      status: caseDoc.status,
      profileId: activeProfile?.profileId || null,
      genomeBuild: activeProfile?.genomeBuild || null,
      mutationCount: activeProfile?.mutationCount ?? 0,
      analysisId: selectedRun?.analysisId || null,
      analysisStatus: selectedRun?.status || null,
      completedModules: moduleSummary.completed,
      failedModules: moduleSummary.failed,
      totalIndexedChunks: chunks.length,
      categoryCounts,
    },
    suggestedPrompts: buildSuggestedPrompts(caseDoc, annotatedGenes, moduleSummary, evidenceCount),
  };
}
