export const MAX_UPLOAD_BYTES = 32 * 1024 * 1024; // 32 MiB (backend INGESTION_MAX_FILE_BYTES)

export const FULL_ANALYSIS_MODULES = [
  'annotations',
  'clinicalEvidence',
  'clonalEvolution',
  'cohortComparison',
  'tumorResearch',
  'knowledgeGraph',
  'resistanceForecast',
];

export const DEFAULT_DRUG_IDS = ['drug:vemurafenib', 'drug:trametinib'];

export const DEFAULT_RESEARCH_METADATA = {
  tumourPurityPercent: '80',
  ploidy: '',
  sequencingType: 'WGS',
  sampleType: 'PRIMARY',
  med03Provenance: 'Uploaded mutation file via Helix workspace (default research configuration — edit if different)',
  med03Annotation: 'MAF column annotations / Ensembl VEP',
  med03Somatic: true,
  med03Complete: true,
  med03Assay: '',
  med03CallableGenes: '',
};

/**
 * Builds a full 7-module analysis launch payload for a normalized single-sample profile.
 * Explicit run-scoped defaults (diploid CN=2 when missing, multiplicity=1, default drug panel)
 * are only supplied when mathematically consistent and never mutate the persisted profile.
 */
export function buildAutoAnalysisPayload(profile, { drugIds = DEFAULT_DRUG_IDS } = {}) {
  const parameters = {
    tumorResearch: { network: true },
    resistanceForecast: { drugIds: [...drugIds] },
  };
  const samples = profile?.sampleMetadata || [];
  const mutations = profile?.mutations || [];
  const segments = profile?.copyNumberSegments || [];

  if (samples.length === 1 && mutations.length > 0) {
    const sample = samples[0];
    const purity = sample.tumourPurity;
    const storedMults = sample.metadata?.clonality?.mutationMultiplicities || {};
    if (Number.isFinite(purity) && purity > 0 && purity <= 1) {
      const mutationInputs = {};
      let feasible = true;
      let needsCommonMult = false;
      for (const m of mutations) {
        const autosomal = /^(?:[1-9]|1[0-9]|2[0-2])$/.test(m.chromosome);
        const passFilter = !m.filters?.length || m.filters.join(',') === 'PASS';
        const validVaf = Number.isFinite(m.vaf) && m.vaf >= 0 && m.vaf <= 1;
        if (!autosomal || !passFilter || !validVaf) {
          feasible = false;
          break;
        }
        const covering = segments.filter(
          s =>
            s.sampleId === m.sampleId &&
            s.genomeBuild === m.genomeBuild &&
            s.chromosome === m.chromosome &&
            s.startPosition <= m.position &&
            s.endPosition >= m.endPosition,
        );
        let cn = Number.isFinite(m.totalCopyNumber) && m.totalCopyNumber > 0
          ? m.totalCopyNumber
          : covering.length === 1 && Number.isFinite(covering[0].totalCopyNumber) && covering[0].totalCopyNumber > 0
            ? covering[0].totalCopyNumber
            : null;
        if (cn === null) {
          if (covering.length > 1) {
            feasible = false;
            break;
          }
          cn = 2;
          mutationInputs[m.mutationId] = { totalCopyNumber: cn };
        }
        const mult = Number.isFinite(storedMults[m.mutationId]) && storedMults[m.mutationId] > 0
          ? storedMults[m.mutationId]
          : 1;
        if (!Number.isFinite(storedMults[m.mutationId])) needsCommonMult = true;
        const ccf = (m.vaf * (purity * cn + (1 - purity) * 2)) / (purity * mult);
        if (!(mult <= cn && ccf >= 0 && ccf <= 1)) {
          feasible = false;
          break;
        }
      }
      if (feasible) {
        const clonal = {};
        if (needsCommonMult) clonal.mutationMultiplicity = 1;
        if (Object.keys(mutationInputs).length > 0) clonal.mutationInputs = mutationInputs;
        if (Object.keys(clonal).length > 0) parameters.clonalEvolution = clonal;
      }
    }
  }

  return {
    modules: [...FULL_ANALYSIS_MODULES],
    parameters,
    independentRerun: true,
  };
}

export async function validateMutationFile(file) {
  if (!file) return 'Select a mutation file.';
  if (!/\.(maf(?:\.gz)?|vcf|vcf\.gz)$/i.test(file.name)) {
    return 'Unsupported file extension. Choose a .maf, .maf.gz, .vcf, or .vcf.gz mutation file.';
  }
  if (file.size === 0) {
    return 'The selected file is empty (0 bytes).';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'File exceeds the 32 MiB upload limit.';
  }

  const headSlice = file.slice(0, 8192);
  const buffer = await headSlice.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const endsWithGz = /\.gz$/i.test(file.name);

  if (endsWithGz && !isGzip) {
    return 'File ends with .gz but does not have valid gzip magic bytes.';
  }
  if (!endsWithGz && isGzip) {
    return 'File contains gzip binary data; use .maf.gz or .vcf.gz or provide uncompressed text.';
  }

  if (!endsWithGz) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (/\.vcf$/i.test(file.name) && !/^##fileformat=VCFv4\./m.test(text)) {
      return 'VCF file is missing the required ##fileformat=VCFv4.x header.';
    }
    if (/\.maf$/i.test(file.name)) {
      const headerLine = text.split(/\r?\n/).find(line => line.trim() && !line.startsWith('#')) || '';
      const cols = headerLine.split('\t');
      if (!cols.some(column => /^Start_[Pp]osition$/.test(column)) || !cols.includes('Reference_Allele')) {
        return 'MAF file header must include tab-separated Start_Position and Reference_Allele columns.';
      }
    }
  }

  return '';
}

export async function validateCopyNumberFile(file) {
  if (!file) return '';
  if (!/\.(csv|tsv)$/i.test(file.name)) {
    return 'Copy-number files must use .csv or .tsv format.';
  }
  if (file.size === 0) {
    return 'Copy-number file is empty (0 bytes).';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'Copy-number file exceeds the 32 MiB upload limit.';
  }
  const buffer = await file.slice(0, 4096).arrayBuffer();
  const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer).replace(/^\uFEFF/, '');
  const headerLine = text.split(/\r?\n/).find(line => line.trim() && !line.startsWith('#')) || '';
  if (!/^sample_id[,\t]/.test(headerLine)) {
    return 'Copy-number file header must start with sample_id (comma- or tab-separated).';
  }
  return '';
}

/**
 * Converts a percentage input (0-100) to backend fraction [0, 1], or null when blank.
 */
export function purityPercentToFraction(raw) {
  if (raw === '' || raw === null || raw === undefined) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    throw new Error('Tumour purity must be between 0% and 100%.');
  }
  return Math.round((num / 100) * 10000) / 10000;
}

/**
 * Builds the strict `options` payload accepted by /ingestion/normalize and /cases/:caseId/profiles.
 */
export function buildIngestionOptions({ caseId, selectedSample, configValues, multiplicities }) {
  const metadata = {};
  const purity = purityPercentToFraction(configValues.tumourPurityPercent);
  if (purity !== null) metadata.tumourPurity = purity;

  if (configValues.ploidy !== '' && configValues.ploidy !== undefined) {
    const ploidy = Number(configValues.ploidy);
    if (Number.isFinite(ploidy) && ploidy >= 0) metadata.ploidy = ploidy;
  }
  if (configValues.sequencingType) metadata.sequencingType = configValues.sequencingType;
  if (configValues.sampleType) metadata.sampleType = configValues.sampleType;
  if (configValues.cancerType?.trim()) metadata.cancerType = configValues.cancerType.trim();

  const validMults = {};
  for (const row of multiplicities || []) {
    const id = row.mutationId?.trim();
    const val = Number(row.multiplicity);
    if (id && Number.isInteger(val) && val >= 1) {
      validMults[id] = val;
    }
  }
  if (Object.keys(validMults).length > 0) {
    metadata.metadata = {
      clonality: {
        mutationMultiplicities: validMults,
      },
    };
  }
  if (configValues.med03Provenance?.trim()) {
    const callableGenes = [...new Set((configValues.med03CallableGenes || '').split(/[\s,]+/).filter(Boolean))];
    metadata.metadata = { ...metadata.metadata, med03: {
      provenance: configValues.med03Provenance.trim(),
      somaticOnly: configValues.med03Somatic === true,
      reportComplete: configValues.med03Complete === true,
      annotationSource: configValues.med03Annotation?.trim() || null,
      assay: configValues.med03Assay?.trim() || null,
      callableGenes,
      ...(callableGenes.length ? { pathwayUniverse: callableGenes } : {}),
    } };
  }

  const options = {};
  if (selectedSample) options.selectedSample = selectedSample;
  if (configValues.genomeBuild) options.genomeBuild = configValues.genomeBuild;
  if (caseId && Object.keys(metadata).length > 0) {
    options.caseId = caseId;
    options.metadata = {
      ...metadata,
      ...(selectedSample ? { sampleId: selectedSample } : {}),
      ...(configValues.genomeBuild ? { genomeBuild: configValues.genomeBuild } : {}),
      caseId,
    };
  } else if (Object.keys(metadata).length > 0) {
    options.metadata = metadata;
  }

  return options;
}
