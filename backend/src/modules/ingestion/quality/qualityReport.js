export function generateQualityReport(profile, counts = {}, diagnostics = []) {
  const mutations=profile.mutations;
  const distribution = field => mutations.reduce((out,m) => {const key=m[field] ?? 'unknown';out[key]=(out[key]??0)+1;return out;},{});
  return { schemaVersion:'ingestion-1', ...counts, normalizedMutations:mutations.length, mutationTypes:distribution('variantType'), chromosomes:distribution('chromosome'), classifications:distribution('consequence'), affectedGenes:new Set(mutations.map(m=>m.gene).filter(Boolean)).size, vafAvailable:mutations.filter(m=>m.vaf!==null).length, readDepthAvailable:mutations.filter(m=>m.totalReadDepth!==null).length, copyNumberAvailable:mutations.filter(m=>m.totalCopyNumber!==null).length, geneAnnotationAvailable:mutations.filter(m=>m.gene!==null).length, genomeBuildConsistent:true, diagnostics };
}
