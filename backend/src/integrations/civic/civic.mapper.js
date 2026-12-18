import { providerBundleSchema } from '../../modules/evidence/evidence.schema.js';
import { CivicError } from './civic.client.js';

const base = 'https://civicdb.org';
export function civicUrl(link) {
  if (typeof link !== 'string' || !link) throw new CivicError('PROVIDER_SCHEMA_ERROR', 'Missing CIViC source link.');
  const url = new URL(link, base);
  if (url.protocol !== 'https:' || url.hostname !== 'civicdb.org') {
    throw new CivicError('PROVIDER_SCHEMA_ERROR', 'Unexpected CIViC source link.');
  }
  return url.href;
}
const stringOrNull = (value) => value == null ? null : String(value);

function context(record) {
  const profile = record.molecularProfile;
  return {
    id: record.id, url: civicUrl(record.link), status: record.status,
    significance: record.significance ?? null, variantOrigin: record.variantOrigin ?? null,
    therapyInteractionType: record.therapyInteractionType ?? null,
    disease: record.disease ? {
      id: record.disease.id, name: record.disease.name,
      displayName: record.disease.displayName ?? null,
      ontologyId: record.disease.doid == null ? null : `DOID:${String(record.disease.doid).replace(/^DOID:/i, '')}`,
      aliases: record.disease.diseaseAliases ?? [],
    } : null,
    therapies: (record.therapies ?? []).map((therapy) => ({
      id: therapy.id, name: therapy.name, ncitId: stringOrNull(therapy.ncitId), aliases: therapy.therapyAliases ?? [],
    })),
    molecularProfile: {
      id: profile.id, name: profile.name, url: civicUrl(profile.link),
      isComplex: profile.isComplex,
      variants: profile.variants.map(({ id, name }) => ({ id, name })),
    },
  };
}

export function mapBundle(variant, records, retrievedAt = new Date().toISOString()) {
  try {
    const mapped = {
      variant: {
        id: variant.id, gene: variant.feature?.name, name: variant.name, url: civicUrl(variant.link),
        aliases: variant.variantAliases ?? [], hgvsDescriptions: variant.hgvsDescriptions ?? [],
      },
      evidence: records.evidence.filter((item) => item.status === 'ACCEPTED').map((item) => ({
        ...context(item), evidenceType: item.evidenceType ?? null, evidenceLevel: item.evidenceLevel ?? null,
        evidenceDirection: item.evidenceDirection ?? null, evidenceRating: item.evidenceRating ?? null,
        description: item.description ?? null,
        publication: {
          id: item.source.id, title: item.source.title ?? null, sourceType: item.source.sourceType ?? null,
          citationId: stringOrNull(item.source.citationId),
          pmid: item.source.sourceType === 'PUBMED' ? stringOrNull(item.source.citationId) : null,
          pmcId: stringOrNull(item.source.pmcId), ascoAbstractId: stringOrNull(item.source.ascoAbstractId),
          url: item.source.sourceUrl || civicUrl(item.source.link), civicUrl: civicUrl(item.source.link),
          year: item.source.publicationYear ?? null, retracted: item.source.retracted ?? null,
        },
      })),
      assertions: records.assertions.filter((item) => item.status === 'ACCEPTED').map((item) => ({
        ...context(item), assertionType: item.assertionType ?? null,
        assertionDirection: item.assertionDirection ?? null, ampLevel: item.ampLevel ?? null,
        summary: item.summary ?? null, description: item.description ?? null,
        evidenceIds: item.evidenceItems.map((evidence) => evidence.id),
      })),
      retrievedAt,
    };
    return providerBundleSchema.parse(mapped);
  } catch (error) {
    if (error instanceof CivicError) throw error;
    throw new CivicError('PROVIDER_SCHEMA_ERROR', 'CIViC records did not satisfy the evidence contract.');
  }
}
