const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'what', 'which', 'are', 'was', 'were', 'from',
  'about', 'does', 'have', 'has', 'how', 'can', 'you', 'explain', 'tell', 'show', 'case',
  'sample', 'tumor', 'tumour', 'cancer', 'please', 'into', 'more', 'any', 'there', 'they',
]);

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_.:>-]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

export function detectQueryIntent(query) {
  const q = String(query || '').toLowerCase();
  const categories = new Set();
  if (/summary|overview|what is this|general|explain simply|simple terms|tell me about/.test(q)) {
    categories.add('overview');
  }
  if (/drug|therap|treat|resistan|sensitiv|civic|evidence|pmid|trial|medication/.test(q)) {
    categories.add('evidence');
    categories.add('resistance');
  }
  if (/pathway|reactome|network|string|process|signaling|repair/.test(q)) {
    categories.add('pathways');
  }
  if (/signature|cosmic|sbs|mutational pattern|spectrum/.test(q)) {
    categories.add('signatures');
  }
  if (/clone|subclone|phylogen|tree|trunk|branch|evolution|ccf/.test(q)) {
    categories.add('clonality');
  }
  if (/gene|mutation|variant|vaf|allele|protein|missense|nonsense|frameshift|hotspot/.test(q)) {
    categories.add('mutation');
  }
  if (/predict|subtype|basal|classifier|ml|score/.test(q)) {
    categories.add('prediction');
  }
  if (/cohort|similar|tcga|cbioportal|overlap/.test(q)) {
    categories.add('cohorts');
  }
  if (/quality|vcf|maf|missing|readiness|build|purity|warning|gap/.test(q)) {
    categories.add('quality');
    categories.add('overview');
  }
  if (categories.size === 0) categories.add('overview');
  return categories;
}

export function retrieveRelevantChunks(chunks, query, { topK = 6, history = [] } = {}) {
  if (!Array.isArray(chunks) || chunks.length === 0) return [];

  let effectiveQuery = String(query || '');
  // Carry forward salient entity tokens if user asks a short pronoun follow-up ("why?", "what about that drug?")
  if (effectiveQuery.trim().split(/\s+/).length <= 7 && Array.isArray(history) && history.length > 0) {
    const recentText = history
      .slice(-2)
      .map((m) => m.content || '')
      .join(' ');
    const recentEntities = tokenize(recentText).slice(0, 6);
    if (recentEntities.length) {
      effectiveQuery = `${effectiveQuery} ${recentEntities.join(' ')}`;
    }
  }

  const queryTerms = tokenize(effectiveQuery);
  const intents = detectQueryIntent(query);

  // Compute IDF across chunks
  const N = chunks.length;
  const docFreq = new Map();
  const tokenizedDocs = chunks.map((chunk) => {
    const titleTerms = tokenize(chunk.title);
    const tagTerms = (chunk.tags || []).flatMap((t) => tokenize(t));
    const bodyTerms = tokenize(chunk.text);
    const unique = new Set([...titleTerms, ...tagTerms, ...bodyTerms]);
    for (const term of unique) {
      docFreq.set(term, (docFreq.get(term) || 0) + 1);
    }
    return { titleTerms, tagTerms, bodyTerms };
  });

  const scored = chunks.map((chunk, idx) => {
    const doc = tokenizedDocs[idx];
    const bodySet = new Map();
    for (const t of doc.bodyTerms) bodySet.set(t, (bodySet.get(t) || 0) + 1);
    const titleSet = new Set(doc.titleTerms);
    const tagSet = new Set(doc.tagTerms);

    let score = 0;
    const matchedTerms = new Set();

    for (const qTerm of queryTerms) {
      const df = docFreq.get(qTerm) || 0;
      const idf = df > 0 ? Math.log(1 + (N - df + 0.5) / (df + 0.5)) : 0.5;
      const tf = bodySet.get(qTerm) || 0;
      if (tf > 0) {
        score += idf * ((tf * 2.2) / (tf + 1.2));
        matchedTerms.add(qTerm);
      }
      if (titleSet.has(qTerm)) {
        score += idf * 2.4;
        matchedTerms.add(qTerm);
      }
      if (tagSet.has(qTerm)) {
        score += idf * 2.0;
        matchedTerms.add(qTerm);
      }
    }

    if (intents.has(chunk.category)) {
      score += 2.2;
    }
    if (chunk.category === 'overview') {
      score += 0.35;
    }

    return {
      chunk,
      score: Number(score.toFixed(4)),
      matchedTerms: [...matchedTerms],
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}
