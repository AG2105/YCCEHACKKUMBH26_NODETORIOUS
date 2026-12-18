/**
 * Reproducible offline reference builder for STRING (human PPIs, taxon 9606)
 * and Reactome (human gene-to-pathway mappings and pathway hierarchy).
 *
 * Usage:
 *   node reference/networks/scripts/build-reference-networks.mjs [--min-score=700] [--skip-download]
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NETWORKS_DIR = path.resolve(__dirname, '..');
const RAW_DIR = path.join(NETWORKS_DIR, 'raw');
const GENERATED_DIR = path.join(NETWORKS_DIR, 'generated');

export const SOURCES = {
  stringInfo: {
    filename: '9606.protein.info.v12.0.txt.gz',
    url: 'https://stringdb-downloads.org/download/protein.info.v12.0/9606.protein.info.v12.0.txt.gz',
    version: 'STRING v12.0',
  },
  stringLinks: {
    filename: '9606.protein.links.detailed.v12.0.txt.gz',
    url: 'https://stringdb-downloads.org/download/protein.links.detailed.v12.0/9606.protein.links.detailed.v12.0.txt.gz',
    version: 'STRING v12.0',
  },
  reactomePathways: {
    filename: 'ReactomePathways.txt',
    url: 'https://reactome.org/download/current/ReactomePathways.txt',
    version: 'Reactome current',
  },
  reactomeRelations: {
    filename: 'ReactomePathwaysRelation.txt',
    url: 'https://reactome.org/download/current/ReactomePathwaysRelation.txt',
    version: 'Reactome current',
  },
  reactomeGmtZip: {
    filename: 'ReactomePathways.gmt.zip',
    url: 'https://reactome.org/download/current/ReactomePathways.gmt.zip',
    version: 'Reactome current',
  },
};

function parseArgs(argv) {
  const opts = { minScore: 700, skipDownload: false };
  for (const arg of argv) {
    if (arg.startsWith('--min-score=')) {
      const val = Number(arg.split('=')[1]);
      if (Number.isFinite(val) && val >= 0 && val <= 1000) opts.minScore = val;
    } else if (arg === '--skip-download') {
      opts.skipDownload = true;
    }
  }
  return opts;
}

async function downloadFile(url, destPath) {
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(destPath));
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * Extract the single .gmt entry from a standard ZIP archive without external deps.
 * Supports Store (method 0) and Deflate (method 8) local file headers.
 */
export function extractFirstZipEntry(zipBuffer) {
  const sig = zipBuffer.readUInt32LE(0);
  if (sig !== 0x04034b50) {
    throw new Error('Invalid ZIP header in ReactomePathways.gmt.zip');
  }
  const compressionMethod = zipBuffer.readUInt16LE(8);
  const compressedSize = zipBuffer.readUInt32LE(18);
  const fileNameLen = zipBuffer.readUInt16LE(26);
  const extraLen = zipBuffer.readUInt16LE(28);
  const dataStart = 30 + fileNameLen + extraLen;
  const payload = zipBuffer.subarray(dataStart, dataStart + compressedSize);

  if (compressionMethod === 0) return payload.toString('utf8');
  if (compressionMethod === 8) return zlib.inflateRawSync(payload).toString('utf8');
  throw new Error(`Unsupported ZIP compression method: ${compressionMethod}`);
}

/**
 * Parse STRING protein.info TSV lines into Map<stringId, { geneSymbol, proteinSize, annotation }>.
 */
export function parseStringProteinInfo(text) {
  const map = new Map();
  const lines = text.split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split('\t');
    const stringId = parts[0];
    const preferredName = parts[1];
    if (stringId && preferredName) {
      map.set(stringId, preferredName);
    }
  }
  return map;
}

/**
 * Parse STRING protein.links.detailed space-delimited lines, filtering by minCombinedScore
 * and deduplicating undirected edges (A-B === B-A).
 */
export function parseStringLinks(text, idToGene, minCombinedScore = 700) {
  const edges = [];
  const seenPairs = new Set();
  const activeGenes = new Map();
  const lines = text.split(/\r?\n/);

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 10) continue;

    const protein1 = parts[0];
    const protein2 = parts[1];
    const experimental = Number(parts[6]);
    const database = Number(parts[7]);
    const combinedScore = Number(parts[9]);

    if (!Number.isFinite(combinedScore) || combinedScore < minCombinedScore) continue;

    const gene1 = idToGene.get(protein1);
    const gene2 = idToGene.get(protein2);
    if (!gene1 || !gene2 || gene1 === gene2) continue;

    const [a, b] = gene1 < gene2 ? [gene1, gene2] : [gene2, gene1];
    const pairKey = `${a}\0${b}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    activeGenes.set(gene1, protein1);
    activeGenes.set(gene2, protein2);

    edges.push({
      sourceGene: a,
      targetGene: b,
      combinedScore,
      normalizedWeight: Number((combinedScore / 1000).toFixed(4)),
      experimentalScore: Number.isFinite(experimental) ? experimental : null,
      databaseScore: Number.isFinite(database) ? database : null,
    });
  }

  return { edges, activeGenes };
}

/**
 * Parse ReactomePathways.txt (Homo sapiens only) and ReactomePathwaysRelation.txt.
 */
export function parseReactomeMetadata(pathwaysText, relationsText) {
  const humanPathways = new Map();
  for (const rawLine of pathwaysText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const [pathwayId, name, species] = line.split('\t');
    if (species === 'Homo sapiens' && pathwayId?.startsWith('R-HSA-')) {
      humanPathways.set(pathwayId, {
        pathwayId,
        name: name || pathwayId,
        parentPathwayIds: [],
      });
    }
  }

  for (const rawLine of relationsText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const [parentId, childId] = line.split('\t');
    if (humanPathways.has(parentId) && humanPathways.has(childId)) {
      humanPathways.get(childId).parentPathwayIds.push(parentId);
    }
  }

  const resolveTopLevel = (pathwayId, visited = new Set()) => {
    if (visited.has(pathwayId)) return pathwayId;
    visited.add(pathwayId);
    const entry = humanPathways.get(pathwayId);
    if (!entry || entry.parentPathwayIds.length === 0) return pathwayId;
    return resolveTopLevel(entry.parentPathwayIds[0], visited);
  };

  for (const [id, entry] of humanPathways.entries()) {
    const topId = resolveTopLevel(id);
    entry.topLevelPathwayId = topId;
    entry.topLevelPathwayName = humanPathways.get(topId)?.name ?? null;
  }

  return humanPathways;
}

/**
 * Parse ReactomePathways.gmt text into pathways + geneToPathways map.
 */
export function parseReactomeGmt(gmtText, humanPathways) {
  const geneToPathways = {};
  const pathways = [];

  for (const rawLine of gmtText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 3) continue;

    const name = cols[0];
    const pathwayId = cols[1];
    if (!pathwayId.startsWith('R-HSA-')) continue;

    const genes = [...new Set(cols.slice(2).map((g) => g.trim()).filter(Boolean))];
    const meta = humanPathways.get(pathwayId);

    pathways.push({
      pathwayId,
      name: meta?.name ?? name,
      topLevelPathwayId: meta?.topLevelPathwayId ?? pathwayId,
      topLevelPathwayName: meta?.topLevelPathwayName ?? name,
      parentPathwayIds: meta?.parentPathwayIds ?? [],
      genes,
    });

    for (const gene of genes) {
      if (!geneToPathways[gene]) geneToPathways[gene] = [];
      if (!geneToPathways[gene].includes(pathwayId)) {
        geneToPathways[gene].push(pathwayId);
      }
    }
  }

  return { pathways, geneToPathways };
}

/**
 * Build the PathwayNetworkHandover payload from parsed STRING and Reactome inputs.
 */
export function buildHandoverPayload({
  stringInfoText,
  stringLinksText,
  reactomePathwaysText,
  reactomeRelationsText,
  reactomeGmtText,
  minCombinedScore = 700,
  datasetVersion = 'string-v12.0_reactome-current',
}) {
  const idToGene = parseStringProteinInfo(stringInfoText);
  const { edges, activeGenes } = parseStringLinks(stringLinksText, idToGene, minCombinedScore);
  const humanPathways = parseReactomeMetadata(reactomePathwaysText, reactomeRelationsText);
  const { pathways, geneToPathways } = parseReactomeGmt(reactomeGmtText, humanPathways);

  const nodes = Array.from(activeGenes.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([geneSymbol, stringId]) => ({
      geneSymbol,
      stringId,
      uniprotId: null,
      ensemblGeneId: null,
      ensemblProteinId: /^9606\.ENSP[0-9]+$/.test(stringId??'') ? stringId.slice(5) : null,
    }));

  return {
    contractVersion: '1.0.0',
    datasetVersion,
    speciesTaxonId: 9606,
    minCombinedScore,
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
    geneToPathways,
    pathways,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.mkdirSync(GENERATED_DIR, { recursive: true });

  const filePaths = {};
  for (const [key, src] of Object.entries(SOURCES)) {
    const dest = path.join(RAW_DIR, src.filename);
    filePaths[key] = dest;
    if (!opts.skipDownload && !fs.existsSync(dest)) {
      console.log(`Downloading ${src.filename}...`);
      await downloadFile(src.url, dest);
    } else if (!fs.existsSync(dest)) {
      throw new Error(`Missing raw file with --skip-download: ${dest}`);
    }
  }

  console.log('Decompressing and parsing STRING + Reactome datasets...');
  const stringInfoText = zlib.gunzipSync(fs.readFileSync(filePaths.stringInfo)).toString('utf8');
  const stringLinksText = zlib.gunzipSync(fs.readFileSync(filePaths.stringLinks)).toString('utf8');
  const reactomePathwaysText = fs.readFileSync(filePaths.reactomePathways, 'utf8');
  const reactomeRelationsText = fs.readFileSync(filePaths.reactomeRelations, 'utf8');
  const reactomeGmtText = extractFirstZipEntry(fs.readFileSync(filePaths.reactomeGmtZip));

  const payload = buildHandoverPayload({
    stringInfoText,
    stringLinksText,
    reactomePathwaysText,
    reactomeRelationsText,
    reactomeGmtText,
    minCombinedScore: opts.minScore,
  });

  const outPath = path.join(GENERATED_DIR, 'string-reactome-human.v1.json');
  fs.writeFileSync(outPath, JSON.stringify(payload), 'utf8');

  const manifest = {
    contractVersion: '1.0.0',
    datasetVersion: payload.datasetVersion,
    speciesTaxonId: 9606,
    minCombinedScore: opts.minScore,
    generatedAt: payload.generatedAt,
    counts: {
      nodes: payload.nodes.length,
      edges: payload.edges.length,
      pathways: payload.pathways.length,
      mappedGenes: Object.keys(payload.geneToPathways).length,
    },
    sources: Object.fromEntries(
      Object.entries(SOURCES).map(([k, s]) => [
        k,
        {
          version: s.version,
          url: s.url,
          filename: s.filename,
          sha256: sha256File(filePaths[k]),
        },
      ])
    ),
    outputFile: 'generated/string-reactome-human.v1.json',
    outputSha256: sha256File(outPath),
  };

  const manifestPath = path.join(NETWORKS_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(`Built ${outPath} (${manifest.counts.nodes} nodes, ${manifest.counts.edges} edges, ${manifest.counts.pathways} pathways)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
