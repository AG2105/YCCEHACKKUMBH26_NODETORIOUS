const QA_GENES = [
  { gene: 'BRCA2', chrom: 'chr13', basePos: 32339650, ref: 'C', alt: 'T' },
  { gene: 'RAD51C', chrom: 'chr17', basePos: 58709876, ref: 'G', alt: 'A' },
  { gene: 'ESR1', chrom: 'chr6', basePos: 152098791, ref: 'A', alt: 'G' },
  { gene: 'ATM', chrom: 'chr11', basePos: 108236087, ref: 'C', alt: 'A' },
  { gene: 'PALB2', chrom: 'chr16', basePos: 23635370, ref: 'G', alt: 'T' },
  { gene: 'MLH1', chrom: 'chr3', basePos: 37025740, ref: 'T', alt: 'C' },
  { gene: 'TP53', chrom: 'chr17', basePos: 7675088, ref: 'C', alt: 'T' },
  { gene: 'PIK3CA', chrom: 'chr3', basePos: 179234297, ref: 'A', alt: 'G' },
];

function createPrng(seed = 42) {
  let state = (Number(seed) >>> 0) || 1;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function buildRows(count, rand) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const base = QA_GENES[i % QA_GENES.length];
    const pos = base.basePos + i * 17;
    const dp = 50 + Math.floor(rand() * 100);
    const altCount = Math.max(2, Math.floor(dp * (0.06 + rand() * 0.42)));
    const refCount = Math.max(1, dp - altCount);
    const af = Number((altCount / (refCount + altCount)).toFixed(4));

    rows.push({
      gene: base.gene,
      chrom: base.chrom,
      pos,
      ref: base.ref,
      alt: base.alt,
      refCount,
      altCount,
      dp: refCount + altCount,
      af,
    });
  }
  return rows;
}

export function generateSyntheticMutationFile({
  format = 'vcf',
  mode = 'valid',
  faultType = 'mixed',
  count = 8,
  genomeBuild = 'GRCh38',
  sampleId = 'SYNTHETIC_QA_01',
  seed = 42,
} = {}) {
  const fmt = String(format).toLowerCase();
  if (fmt !== 'vcf' && fmt !== 'maf') {
    const err = new Error(`Unsupported format "${format}". Expected "vcf" or "maf".`);
    err.status = 400;
    err.code = 'VALIDATION_ERROR';
    throw err;
  }

  const rand = createPrng(seed);
  const safeCount = Math.min(Math.max(Number(count) || 8, 1), 500);
  const rows = buildRows(safeCount, rand);
  const injectedFaults = [];
  const effectiveBuild = mode === 'error' && faultType === 'unsupported_build' ? 'hg18' : genomeBuild;

  if (mode === 'error') {
    if (faultType === 'unsupported_build') {
      injectedFaults.push('unsupported_genome_build:hg18');
    } else if (faultType === 'missing_header') {
      injectedFaults.push(fmt === 'vcf' ? 'missing_chrom_header' : 'missing_required_columns');
    } else {
      const target = rows[0];
      if (faultType === 'invalid_position' || faultType === 'mixed') {
        target.pos = -5;
        injectedFaults.push('invalid_position:row_1');
      }
      if (faultType === 'same_alleles' || (faultType === 'mixed' && rows.length > 1)) {
        const r = rows[faultType === 'mixed' ? 1 : 0];
        r.alt = r.ref;
        injectedFaults.push(`same_ref_and_alt:row_${faultType === 'mixed' ? 2 : 1}`);
      }
      if (faultType === 'invalid_vaf' || (faultType === 'mixed' && rows.length > 2)) {
        const r = rows[faultType === 'mixed' ? 2 : 0];
        r.af = 1.75;
        r.altCount = r.dp + 25;
        injectedFaults.push(`out_of_range_vaf:row_${faultType === 'mixed' ? 3 : 1}`);
      }
    }
  }

  let content;
  if (fmt === 'vcf') {
    const lines = [
      '##fileformat=VCFv4.2',
      `##reference=${effectiveBuild}`,
      '##FORMAT=<ID=AD,Number=R,Type=Integer,Description="Allelic depths">',
      '##FORMAT=<ID=DP,Number=1,Type=Integer,Description="Depth">',
      '##FORMAT=<ID=AF,Number=A,Type=Float,Description="Sample allele fraction">',
    ];
    if (!(mode === 'error' && faultType === 'missing_header')) {
      lines.push(`#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\t${sampleId}`);
    }
    for (const r of rows) {
      lines.push(
        `${r.chrom}\t${r.pos}\t.\t${r.ref}\t${r.alt}\t60\tPASS\tGENE=${r.gene}\tAD:DP:AF\t${r.refCount},${r.altCount}:${r.dp}:${r.af}`
      );
    }
    content = `${lines.join('\n')}\n`;
  } else {
    const mafBuild = effectiveBuild === 'GRCh38' ? 'hg38' : effectiveBuild === 'GRCh37' ? 'hg19' : effectiveBuild;
    const lines = ['# SYNTHETIC QA DATA'];
    if (!(mode === 'error' && faultType === 'missing_header')) {
      lines.push(
        'Hugo_Symbol\tNCBI_Build\tChromosome\tStart_Position\tEnd_Position\tReference_Allele\tTumor_Seq_Allele2\tTumor_Sample_Barcode\tt_ref_count\tt_alt_count\tt_depth'
      );
    }
    for (const r of rows) {
      lines.push(
        `${r.gene}\t${mafBuild}\t${r.chrom}\t${r.pos}\t${r.pos}\t${r.ref}\t${r.alt}\t${sampleId}\t${r.refCount}\t${r.altCount}\t${r.dp}`
      );
    }
    content = `${lines.join('\n')}\n`;
  }

  return {
    filename: `${sampleId.toLowerCase()}_${mode}.${fmt}`,
    format: fmt,
    mode,
    faultType: mode === 'error' ? faultType : null,
    genomeBuild: effectiveBuild,
    sampleId,
    seed,
    recordCount: rows.length,
    injectedFaults,
    content,
  };
}
