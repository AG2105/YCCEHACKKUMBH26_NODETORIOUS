import { requestJson, BoundedCache } from '../../clients/http.js';
const UNIPROT_API_BASE = 'https://rest.uniprot.org/uniprotkb';

const DOMAIN_FEATURE_TYPES = new Set(['Domain', 'Region', 'Zinc finger', 'Motif', 'Active site', 'Binding site']);

export class UniProtClient {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.cache = new BoundedCache();
  }

  async fetchByGeneSymbol(geneSymbol, {signal}={}) {
    const clean = String(geneSymbol ?? '').trim().toUpperCase();
    if (!clean) return null;

    if (this.cache.has(clean)) {
      return this.cache.get(clean);
    }

    const params = new globalThis.URLSearchParams({
      query: `(gene_exact:${clean}) AND (organism_id:9606) AND (reviewed:true)`,
      format: 'json',
      size: '1',
    });

    const url = `${UNIPROT_API_BASE}/search?${params.toString()}`;
    {
      let data;
      try { data=await requestJson(url,{provider:'UniProt',fetchImpl:this.fetchImpl,timeoutMs:this.timeoutMs,retries:1,signal,headers:{Accept:'application/json'}}); }
      catch(error) { if(error.status===404)return null;throw error; }
      if(!Array.isArray(data?.results))throw new Error('Invalid UniProt response');
      const entry=data.results[0];
      if(entry&&!entry.primaryAccession)throw new Error('Invalid UniProt accession');
      if (!entry) return null;

      const normalized = this._normalizeEntry(entry, clean);
      this.cache.set(clean, normalized);
      return normalized;
    }
  }

  _normalizeEntry(entry, geneSymbol) {
    const uniprotAccession = entry.primaryAccession ?? null;
    const proteinName =
      entry.proteinDescription?.recommendedName?.fullName?.value ??
      entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ??
      null;

    const sequence = entry.sequence?.value ?? null;
    const sequenceLength = entry.sequence?.length ?? (sequence ? sequence.length : null);

    const domains = [];
    for (const feat of entry.features ?? []) {
      if (!DOMAIN_FEATURE_TYPES.has(feat.type)) continue;
      const start = Number(feat.location?.start?.value);
      const end = Number(feat.location?.end?.value);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) continue;

      domains.push({
        name: feat.description || feat.type,
        start,
        end,
        source: `UniProt/${feat.type}`,
        description: feat.description ?? null,
      });
    }

    const pdbIds = [];
    for (const xref of entry.uniProtKBCrossReferences ?? []) {
      if (xref.database === 'PDB' && xref.id) {
        pdbIds.push(xref.id);
      }
    }

    return {
      geneSymbol,
      ensemblMappings:(entry.uniProtKBCrossReferences??[]).filter(x=>x.database==='Ensembl').map(x=>({transcriptId:x.id,geneId:x.properties?.find(p=>p.key==='GeneId')?.value?.split('.')[0]??null,proteinId:x.properties?.find(p=>p.key==='ProteinId')?.value?.split('.')[0]??null})).filter(x=>/^ENSG[0-9]+$/.test(x.geneId??'')&&/^ENSP[0-9]+$/.test(x.proteinId??'')),
      uniprotAccession,
      proteinName,
      sequenceLength,
      sequence,
      domains,
      pdbIds: [...new Set(pdbIds)],
    };
  }
}
