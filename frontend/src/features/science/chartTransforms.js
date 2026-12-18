export function buildClonalTreeElements(clones = []) {
  const ids = new Set(clones.map(c => c.cloneId));
  const nodes = clones.map(c => ({
    data: {
      id: c.cloneId,
      label: `${c.cloneId} (CCF ${(c.cellularPrevalence * 100).toFixed(0)}%)`,
      classification: c.classification || 'CLONE',
    },
  }));
  const edges = clones
    .filter(c => c.parentCloneId && ids.has(c.parentCloneId))
    .map(c => ({
      data: {
        id: `${c.parentCloneId}->${c.cloneId}`,
        source: c.parentCloneId,
        target: c.cloneId,
        relationship: 'PARENT_OF',
      },
    }));
  return [...nodes, ...edges];
}

export function buildResistanceHeatmap(relationships = []) {
  const clones = [...new Set(relationships.map(r => r.cloneId))];
  const drugs = [...new Set(relationships.map(r => r.drugId))];
  const lookup = new Map(relationships.map(r => [`${r.cloneId}::${r.drugId}`, r]));

  const z = clones.map(c =>
    drugs.map(d => {
      const row = lookup.get(`${c}::${d}`);
      if (!row || row.status !== 'SUPPORTED' || typeof row.score !== 'number') return null;
      return row.score;
    }),
  );

  const text = clones.map(c =>
    drugs.map(d => {
      const row = lookup.get(`${c}::${d}`);
      if (!row) return 'MISSING';
      if (row.status !== 'SUPPORTED' || typeof row.score !== 'number') return `${row.status} (null)`;
      return `${row.score.toFixed(3)} (${row.status})`;
    }),
  );

  return { clones, drugs, z, text };
}

/**
 * Derives relative clone composition fractions from simulation trajectories only when totalTumourBurden > 0.
 */
export function computeRelativeFractions(populationTrajectories = [], totalTumourBurden = []) {
  return populationTrajectories.map(traj => ({
    cloneId: traj.cloneId,
    values: (traj.values || []).map((val, idx) => {
      const total = totalTumourBurden[idx];
      if (typeof total !== 'number' || total <= 0 || typeof val !== 'number') return null;
      return val / total;
    }),
  }));
}

export function buildKnowledgeGraphElements(graph = { nodes: [], edges: [] }) {
  const nodes = (graph.nodes || []).map(n => ({
    data: {
      id: n.id,
      type: n.type || 'Entity',
      label: n.label || n.id,
      raw: n,
    },
  }));
  const edges = (graph.edges || []).map((e, idx) => ({
    data: {
      id: e.id || `edge-${idx}`,
      source: e.source,
      target: e.target,
      relationship: e.relationship || 'ASSOCIATED',
      raw: e,
    },
  }));
  return { nodes, edges };
}

// Canonical v1 spectra are channel maps, in mutation-count units.
export function spectrumRows(spectrum) {
  if (Array.isArray(spectrum)) return spectrum;
  if (!spectrum || typeof spectrum !== 'object') return [];
  const channels = ['C>A', 'C>G', 'C>T', 'T>A', 'T>C', 'T>G'].flatMap(change =>
    ['A', 'C', 'G', 'T'].flatMap(left => ['A', 'C', 'G', 'T'].map(right => `${left}[${change}]${right}`)));
  return channels.filter(channel => Object.hasOwn(spectrum, channel)).map(channel => ({ channel, count: spectrum[channel] }));
}
