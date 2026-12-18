import { Buffer } from 'node:buffer';

function escapePdfText(text) {
  return String(text ?? '')
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Build a minimal, valid single-page PDF 1.4 buffer for an Oncology Board Report.
 */
export function buildOncologyReportPdf(payload) {
  const { result, case: caseInfo, runStatus, moduleStates = [] } = payload;

  const lines = [
    'MED-03 Oncology Board Research Report (Research Use Only)',
    `Analysis ID: ${result?.analysisId ?? 'N/A'}   Status: ${runStatus ?? result?.status ?? 'N/A'}`,
    `Case ID: ${caseInfo?.caseId ?? 'N/A'}   Cancer Type: ${caseInfo?.cancerType ?? 'N/A'}`,
    `Profile ID: ${result?.profileId ?? 'N/A'}   Mutations: ${result?.mutationOverview?.mutationCount ?? 0}`,
    `Genome Builds: ${(result?.mutationOverview?.genomeBuilds ?? []).join(', ') || 'N/A'}`,
    '------------------------------------------------------------------------',
    'Module Execution Summary:',
    ...moduleStates.map(
      (m) => `  - ${m.module}: ${m.status}${m.reusedFrom ? ` (reused from ${m.reusedFrom})` : ''}`
    ),
    '------------------------------------------------------------------------',
    'Evidence & Reference Provenance:',
    ...((result?.provenance?.sources ?? []).slice(0, 12).map(
      (s) => `  - ${s.name ?? s.source ?? 'source'} (${s.version ?? 'unversioned'})`
    )),
  ];

  if ((result?.provenance?.sources ?? []).length === 0) {
    lines.push('  - No external provenance sources recorded');
  }

  const textOps = ['BT', '/F1 10 Tf', '50 760 Td', '14 TL'];
  for (let i = 0; i < lines.length && i < 48; i++) {
    const escaped = escapePdfText(lines[i].slice(0, 95));
    textOps.push(i === 0 ? `(${escaped}) Tj` : `T* (${escaped}) Tj`);
  }
  textOps.push('ET');
  const streamContent = textOps.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}
