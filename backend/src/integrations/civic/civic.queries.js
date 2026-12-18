// Fields verified against CIViC's public GraphQL schema. Keep provider queries here.
const pageInfo = 'pageInfo { hasNextPage endCursor }';
const variantFields = `id name deprecated link
  ... on GeneVariant { variantAliases hgvsDescriptions feature { name } }`;
const profileFields = `id name link isComplex variants { id name }`;
const contextFields = `id link status significance variantOrigin therapyInteractionType
  disease { id name displayName doid diseaseAliases }
  therapies { id name ncitId therapyAliases }
  molecularProfile { ${profileFields} }`;

export const SEARCH_VARIANTS = `query ClinicalVariants($gene: String!, $name: String!, $after: String) {
  gene(entrezSymbol: $gene) {
    name variants(name: $name, first: 100, after: $after) {
      nodes { ${variantFields} } ${pageInfo}
    }
  }
}`;

export const GET_VARIANT = `query ClinicalVariant($id: Int!) {
  variant(id: $id) { ${variantFields} }
}`;

export const GET_EVIDENCE = `query ClinicalEvidence($id: Int!, $after: String) {
  evidenceItems(variantId: $id, status: ACCEPTED, first: 100, after: $after) {
    nodes {
      ${contextFields}
      evidenceType evidenceLevel evidenceDirection evidenceRating description
      source {
        id title sourceType citationId sourceUrl link pmcId ascoAbstractId
        publicationYear retracted
      }
    }
    ${pageInfo}
  }
}`;

export const GET_ASSERTIONS = `query ClinicalAssertions($id: Int!, $after: String) {
  assertions(variantId: $id, status: ACCEPTED, first: 100, after: $after) {
    nodes {
      ${contextFields}
      assertionType assertionDirection ampLevel summary description
      evidenceItems { id link }
    }
    ${pageInfo}
  }
}`;

export const GET_RECORDS = `query ClinicalRecords($id: Int!) {
  evidenceItems(variantId: $id, status: ACCEPTED, first: 100) {
    nodes {
      ${contextFields}
      evidenceType evidenceLevel evidenceDirection evidenceRating description
      source {
        id title sourceType citationId sourceUrl link pmcId ascoAbstractId
        publicationYear retracted
      }
    }
    ${pageInfo}
  }
  assertions(variantId: $id, status: ACCEPTED, first: 100) {
    nodes {
      ${contextFields}
      assertionType assertionDirection ampLevel summary description
      evidenceItems { id link }
    }
    ${pageInfo}
  }
}`;
