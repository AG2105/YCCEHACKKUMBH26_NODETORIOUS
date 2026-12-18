import { detectQueryIntent } from './ragRetriever.js';

function formatCitationList(retrieved) {
  return retrieved.map((item, idx) => ({
    index: idx + 1,
    chunkId: item.chunk.chunkId,
    category: item.chunk.category,
    title: item.chunk.title,
    score: item.score,
    matchedTerms: item.matchedTerms,
    snippet: item.chunk.text.length > 320 ? `${item.chunk.text.slice(0, 317)}...` : item.chunk.text,
    metadata: item.chunk.metadata || {},
  }));
}

function buildDeterministicRagAnswer({ query, context, retrieved, role }) {
  const isPatient = role === 'patient';
  const intents = detectQueryIntent(query);
  const citations = formatCitationList(retrieved);
  const byCategory = new Map();
  retrieved.forEach((item, idx) => {
    const cat = item.chunk.category;
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push({ ...item.chunk, refIndex: idx + 1 });
  });

  const { summary } = context;
  const parts = [];

  if (isPatient) {
    parts.push(
      `Here is a plain-language summary based on the indexed records for **${summary.displayLabel}**${summary.cancerType ? ` (${summary.cancerType})` : ''}:`
    );
  } else {
    parts.push(
      `Grounded synthesis for **${summary.displayLabel}** (${summary.caseId}${summary.cancerType ? ` · ${summary.cancerType}` : ''}):`
    );
  }

  // Highlight relevant retrieved chunks directly with inline citation indices
  const primaryFindings = retrieved.slice(0, 4).map((item, idx) => {
    const ref = idx + 1;
    if (isPatient && item.chunk.category === 'mutation') {
      const gene = item.chunk.metadata?.gene || 'A gene';
      const count = item.chunk.metadata?.count ?? 1;
      return `- **${gene}**: ${count} DNA change(s) were noted in this sample. ${item.chunk.text} [${ref}]`;
    }
    return `- **${item.chunk.title}**: ${item.chunk.text} [${ref}]`;
  });

  if (primaryFindings.length) {
    parts.push(primaryFindings.join('\n'));
  }

  // Explicitly report missing/unrun modules if user asked about them so nothing is fabricated
  const missingNotes = [];
  if ((intents.has('signatures')) && !summary.completedModules.includes('signatures')) {
    missingNotes.push('COSMIC mutational signature analysis has not completed for this case yet.');
  }
  if ((intents.has('pathways')) && !summary.completedModules.includes('pathways')) {
    missingNotes.push('Pathway propagation has not completed for this case yet.');
  }
  if ((intents.has('clonality')) && !summary.completedModules.includes('clonalEvolution')) {
    missingNotes.push('Clonal reconstruction has not completed for this case yet.');
  }
  if ((intents.has('resistance') || intents.has('evidence')) &&
      !summary.completedModules.includes('resistanceForecast') &&
      !summary.completedModules.includes('clinicalEvidence')) {
    missingNotes.push('Neither CIViC clinical evidence nor clonal resistance forecasting has completed for this case yet.');
  }
  if (intents.has('prediction') && !summary.completedModules.includes('prediction')) {
    missingNotes.push('Predictive ML classification has not completed for this case yet.');
  }
  if (summary.mutationCount === 0) {
    missingNotes.push('No mutation profile has been uploaded for this case yet—upload a VCF or MAF file to populate variant, pathway, and evidence context.');
  }

  if (missingNotes.length) {
    parts.push(`\n**Data coverage note:** ${missingNotes.join(' ')}`);
  }

  if (isPatient) {
    parts.push(
      '\n*Educational guide only — please review these findings and any therapy questions with your oncology team.*'
    );
  } else {
    parts.push(
      '\n*Research exploration synthesis derived strictly from retrieved case chunks; unrun or missing fields remain uncalibrated.*'
    );
  }

  return {
    answer: parts.join('\n\n'),
    citations,
    responderMode: 'grounded-rag',
  };
}

const FALLBACK_GEMINI_MODELS = [
  'gemini-3.1-flash-lite-preview',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
];

async function callGeminiModel({ apiKey, model, prompt, timeoutMs }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await globalThis.fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: globalThis.AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 2048 },
    }),
  });
  if (!res.ok) return null;
  const json = await res.json();
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const text = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
  return text || null;
}

async function tryGeminiSynthesis({ query, context, retrieved, role, history }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const citations = formatCitationList(retrieved);
  const contextBlock = citations
    .map((c) => `[${c.index}] (${c.title}): ${retrieved[c.index - 1].chunk.text}`)
    .join('\n\n');

  const roleInstruction =
    role === 'patient'
      ? 'Respond in clear, compassionate, plain language suitable for a patient preparing questions for their doctor. Avoid unexplained jargon and include a brief educational disclaimer.'
      : 'Respond concisely in rigorous computational-oncology research language, preserving exact gene symbols, VAFs, pathway scores, evidence levels, and explicit data gaps.';

  const historyText = (history || [])
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const prompt = [
    `You are Helix Case Assistant answering questions strictly from the retrieved context for case "${context.summary.displayLabel}" (${context.summary.caseId}).`,
    roleInstruction,
    'Rules: Only state facts present in the RETRIEVED CONTEXT below. Cite facts inline using [1], [2], etc. If the requested analysis module has not run or data is absent, state that explicitly.',
    historyText ? `RECENT CONVERSATION:\n${historyText}` : null,
    `RETRIEVED CONTEXT:\n${contextBlock}`,
    `USER QUESTION:\n${query}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const configured = (process.env.GEMINI_MODEL || '').trim();
  const candidates = [...new Set([configured, ...FALLBACK_GEMINI_MODELS].filter(Boolean))];
  const configuredTimeoutMs = Number(process.env.GEMINI_TIMEOUT_MS);

  for (let i = 0; i < candidates.length; i += 1) {
    const model = candidates[i];
    const timeoutMs = Number.isFinite(configuredTimeoutMs) && configuredTimeoutMs > 0
      ? configuredTimeoutMs
      : i === 0 && candidates.length > 1
        ? 12000
        : 20000;
    try {
      const text = await callGeminiModel({ apiKey, model, prompt, timeoutMs });
      if (text) {
        return {
          answer: text,
          citations,
          responderMode: `gemini-rag:${model}`,
        };
      }
    } catch {
      // Try next healthy Gemini model in fallback chain
    }
  }
  return null;
}

export async function generateRagResponse({ query, context, retrieved, role = 'patient', history = [] }) {
  try {
    const llmResult = await tryGeminiSynthesis({ query, context, retrieved, role, history });
    if (llmResult) return llmResult;
  } catch {
    // Fall back gracefully to deterministic local grounded RAG responder
  }
  return buildDeterministicRagAnswer({ query, context, retrieved, role });
}
