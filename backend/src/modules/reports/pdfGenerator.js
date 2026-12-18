import { Buffer } from 'node:buffer';

const plain = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/α/g, 'alpha').replace(/β/g, 'beta').replace(/γ/g, 'gamma').replace(/[^\x20-\x7E\n]/g, '?');
const escape = value => plain(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
const safeLink = value => { try { const url = new URL(value); return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null; } catch { return null; } };
const rows = value => Array.isArray(value) ? value : [];

export function oncologyReportLines(payload) {
  const { result = {}, case: info = {}, moduleStates = [], literature, clinicalReport, mutations, tumorResearch } = payload;
  const lines = [];
  const add = (text = '', href = null) => lines.push({ text: String(text), href: safeLink(href) });
  const heading = text => { add(); lines.push({ text, heading: true, href: null }); };
  const limited = (items, limit, render) => {
    rows(items).slice(0, limit).forEach(render);
    if (items?.length > limit) add(`${items.length - limit} additional rows omitted from this section. Full data remain available in the analysis JSON.`);
  };
  const warnings = artifact => rows(artifact?.warnings).forEach(w => add(`Limitation: ${w.message || w}`));
  const sources = artifact => rows(artifact?.provenance?.sources).forEach(s => add(`Source: ${s.database || s.name || s.source || 'Reference'} ${s.datasetVersion || s.version || ''} ${s.url || ''}`, s.url));
  add('HELIXA | Oncology Research Report');
  add('Research use only - not a clinical recommendation');
  add(`Analysis ID: ${result.analysisId || 'N/A'} | Status: ${payload.runStatus || result.status || 'N/A'}`);
  add(`Case: ${info.displayLabel || info.caseId || 'N/A'} | Cancer: ${info.cancerType || 'Not specified'}`);
  add(`Profile: ${result.profileId || 'N/A'} | Generated: ${payload.generatedAt || 'Not recorded'}`);
  add(`Mutations: ${result.mutationOverview?.mutationCount ?? 'Unknown'} | Genome builds: ${rows(result.mutationOverview?.genomeBuilds).join(', ') || 'Not recorded'}`);
  heading('1. Mutation profile');
  if (!mutations) add('Mutation details are unavailable in this report.');
  else {
    add(`Showing ${mutations.items.length} of ${mutations.pagination?.total ?? mutations.items.length} mutations. Missing annotations remain unknown.`);
    mutations.items.forEach(m => add(`${m.gene || 'Gene unknown'} | ${m.proteinChange || 'Protein change unknown'} | ${m.chromosome}:${m.position} ${m.referenceAllele}>${m.alternateAllele} | ${m.consequence || 'Consequence unknown'} | VAF ${m.vaf ?? 'unknown'}`));
  }
  heading('2. Curated clinical evidence (CIViC)');
  add(`Module status: ${result.clinicalEvidence?.status || 'NOT_REQUESTED'} | Detailed report: ${clinicalReport?.status || 'not saved'}`);
  if (clinicalReport) limited(clinicalReport.results, 100, outcome => {
    add(`${outcome.gene} ${outcome.variant?.name || ''}: ${outcome.status}`);
    rows(outcome.warnings).forEach(w => add(`  Context: ${w}`));
    limited([...rows(outcome.evidence), ...rows(outcome.assertions)], 25, evidence => {
      add(`  ${evidence.evidenceType || 'Evidence'} | Level ${evidence.evidenceLevel || 'unspecified'} | ${evidence.evidenceDirection || 'unspecified'} | ${evidence.significance || 'unspecified'}`);
      add(`  Cancer: ${evidence.disease?.name || 'Not specified'} | Therapies: ${rows(evidence.therapies).map(t => t.name).join(', ') || 'Not specified'}`);
      add(`  ${evidence.description || 'No statement supplied'}`);
      add(`  Match context: ${evidence.match?.directlyApplicable ? 'Rule-based context match' : 'Requires context review'}`);
      rows(evidence.match?.reasons).forEach(reason => add(`  ${reason}`));
      if (evidence.publication?.retracted) add('  RETRACTED PUBLICATION - do not treat as supporting evidence.');
      if (evidence.url) add(`  CIViC: ${evidence.url}`, evidence.url);
      if (evidence.publication?.url) add(`  Publication: ${evidence.publication.url}`, evidence.publication.url);
    });
  });
  else if (rows(result.clinicalEvidence?.data).length) limited(result.clinicalEvidence.data, 100, evidence => { add(evidence.summary); add(evidence.sourceUrl, evidence.sourceUrl); });
  else add('No curated evidence artifact is available. This is not evidence of lack of benefit.');
  rows(clinicalReport?.unresolved).forEach(m => add(`Unresolved mutation ${m.mutationId}: ${m.reason}`));
  warnings(result.clinicalEvidence);
  heading('3. Additional literature (PubMed)');
  if (!literature) add('No PubMed search has been saved. Use Search PubMed before exporting to include literature.');
  else {
    add(`Search status: ${literature.status} | Retrieved: ${literature.generatedAt || 'not recorded'} | Omitted search groups: ${literature.omittedGroups || 0}`);
    for (const group of literature.results || []) {
      add(`Search context: ${group.gene} ${group.proteinChange || '(gene-level search)'} | ${group.cancerType || 'Cancer unspecified'}`);
      add(`Search status: ${group.status || 'not recorded'} | Hits: ${group.total ?? 'unavailable'}`);
      for (const paper of group.papers || []) {
        add(`PMID ${paper.pmid}: ${paper.title}`);
        add(`${paper.journal || ''} | ${paper.publicationDate || 'Date unknown'} | ${rows(paper.publicationTypes).join(', ')}`);
        if (paper.retracted) add('RETRACTED PUBLICATION - do not treat as supporting evidence.');
        const confidence = paper.confidence;
        if (confidence) {
          add(`Evidence confidence: ${confidence.overall.label} [${confidence.version}]`);
          add(`Context coverage: ${confidence.context.matched}/${confidence.context.required} checks verified; ${confidence.context.provided} terms supplied. Not a truth percentage.`);
          add(`Study type: ${confidence.study.types.join(', ') || 'not identified from metadata'}`);
          add(confidence.study.explanation);
          add(confidence.context.explanation);
          add(`Integrity: ${confidence.integrity.status} - ${confidence.integrity.explanation}`, confidence.integrity.sourceUrl);
          confidence.integrity.notices.forEach(n => add(`Notice: ${n.type} PMID ${n.pmid || 'not supplied'}`, n.url));
          add(`Consistency: ${confidence.consistency.explanation}`);
          confidence.limitations.forEach(note => add(note));
        }
        const summary = paper.summary;
        if (!summary || summary.status === 'abstract_unavailable') add('No abstract summary is available.');
        for (const claim of summary?.claims || []) {
          add(`${claim.category}: ${claim.text}`);
          for (const id of claim.citationIds) {
            const passage = summary.passages.find(p => p.id === id);
            if (passage) add(`  Supporting passage [${id}], ${passage.section}: "${passage.quote}"`, passage.sourceUrl);
          }
        }
        for (const check of summary?.contextChecks || []) add(`${check.label}: ${check.searchedTerm || 'not specified'} - ${check.status}`);
        for (const limitation of summary?.limitations || []) add(`Limitation: ${limitation}`);
        add(`PubMed: ${paper.url}`, paper.url);
      }
    }
    rows(literature.limitations).forEach(l => add(`Limitation: ${l}`));
  }
  heading('4. Pathway findings');
  add(`Module status: ${result.pathways?.status || 'NOT_REQUESTED'}`);
  limited(result.pathways?.data?.pathways, 50, p => add(`${p.name} (${p.pathwayId}) | score: ${p.disruptionScore ?? 'not supplied'} | metric: ${p.metricDefinition} | genes: ${rows(p.affectedGenes).join(', ')}`));
  warnings(result.pathways); sources(result.pathways);
  const reactome = tumorResearch?.data?.stages?.reactome_enrichment;
  if (reactome) {
    add(`Tumour research Reactome stage: ${reactome.status}`);
    // Preserve the stage's supplied metric names instead of reinterpreting enrichment as disruption.
    const data = reactome.data;
    add(`Reactome tested pathways: ${data?.testedPathways ?? 'not available'} | Background: ${data?.backgroundMode ?? 'not specified'}`);
    limited(data?.pathways, 50, p => {
      add(`${p.name || p.pathwayId} | p-value: ${p.pValue ?? 'not available'} | BH q-value: ${p.qValue ?? 'not available'}`);
      if (p.pathwayId) add(`Reactome: https://reactome.org/content/detail/${encodeURIComponent(p.pathwayId)}`, `https://reactome.org/content/detail/${encodeURIComponent(p.pathwayId)}`);
    });
    rows(reactome.reasons).forEach(r => add(`Stage limitation: ${r}`));
    sources(tumorResearch);
  }
  heading('5. Cancer cohort comparison');
  const cohort = result.cohortComparison;
  add(`Module status: ${cohort?.status || 'NOT_REQUESTED'} | Metric: ${cohort?.data?.metric || 'Not available'}`);
  limited(cohort?.data?.comparisons, 50, c => add(`${c.cohortId}: ${c.value ?? 'unavailable'}`));
  limited(cohort?.data?.datasets, 10, d => {
    add(`Dataset: ${d.datasetId} | version: ${d.version} | eligible patients: ${d.eligiblePatientCount} | coverage: ${d.coverageScope}`);
    limited(d.cancerGroups, 30, g => add(`  ${g.cancerType || 'Unspecified cancer'} | patients: ${g.patientCount} | mean Jaccard: ${g.meanJaccard}`));
    add(`Dataset source: ${d.sourceUrl}`, d.sourceUrl);
  });
  warnings(cohort); sources(cohort);
  heading('6. Module execution and limitations');
  moduleStates.forEach(m => add(`${m.module}: ${m.status}${m.skipReason ? ` (${m.skipReason})` : ''}${m.errors?.length ? ` - ${m.errors.map(e => e.message).join('; ')}` : ''}`));
  rows(payload.limitations).forEach(l => add(l));
  add('Cohort similarity and pathway enrichment are descriptive research results, not diagnoses or treatment-response probabilities.');
  heading('7. Evidence & Reference Provenance');
  sources(result);
  if (!rows(result.provenance?.sources).length) add('No external provenance sources recorded in the aggregate artifact. See section-specific links.');
  if (lines.length) lines[0].heading = true;
  return lines;
}

// Paginated PDF with wrapped content, clickable HTTP(S) citations and valid byte offsets.
export function buildOncologyReportPdf(payload) {
  const wrapped = oncologyReportLines(payload).flatMap(line => {
    const words = plain(line.text).split(/\s+/), output = []; let text = '';
    for (const word of words) {
      if (text.length + word.length + 1 > 84 && text) { output.push({ ...line, text }); text = ''; }
      for (let i = 0; i < word.length; i += 84) {
        const part = word.slice(i, i + 84);
        if (i > 0) { output.push({ ...line, text }); text = ''; }
        text += `${text ? ' ' : ''}${part}`;
      }
    }
    output.push({ ...line, text }); return output;
  });
  const pages = [];
  for (let start = 0; start < wrapped.length;) {
    let end = Math.min(start + 48, wrapped.length);
    // Keep a section heading with the first content row on the next page.
    if (end < wrapped.length && wrapped[end - 1].heading) {
      end--;
      if (end > start && !wrapped[end - 1].text) end--;
    }
    pages.push(wrapped.slice(start, end)); start = end;
  }
  const objects = [], put = value => { objects.push(value); return objects.length; };
  const catalog = put(''), tree = put(''), font = put('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  const bold = put('<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>');
  const kids = pages.map((page, index) => {
    const operations = ['q 0.12 0.35 0.60 rg 0 775 612 17 re f Q', 'BT', '/F1 10 Tf', '48 748 Td', '14 TL'];
    page.forEach((line, n) => operations.push(`${n ? 'T* ' : ''}${line.heading ? '/F2 11 Tf 0.12 0.35 0.60 rg' : '/F1 10 Tf 0 0 0 rg'} (${escape(line.text)}) Tj`));
    operations.push('ET', `BT /F1 9 Tf 48 34 Td (HELIXA - Research only | Page ${index + 1} of ${pages.length}) Tj ET`);
    const stream = operations.join('\n');
    const content = put(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    const links = page.flatMap((line, n) => line.href ? [put(`<< /Type /Annot /Subtype /Link /Rect [48 ${745 - n * 14} 565 ${759 - n * 14}] /Border [0 0 0] /A << /S /URI /URI (${escape(line.href)}) >> >>`)] : []);
    return put(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R /F2 ${bold} 0 R >> >> /Annots [${links.map(id => `${id} 0 R`).join(' ')}] >>`);
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${kids.map(id => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
