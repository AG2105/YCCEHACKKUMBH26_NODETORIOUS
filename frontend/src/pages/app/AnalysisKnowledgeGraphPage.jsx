import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Network, RotateCcw, Search } from 'lucide-react';
import { Badge, Button, Empty, SourceLink } from '../../components/ui';
import { ApiErrorState, ModuleStatusNotice, ScientificLimitationNote, SkeletonBlock } from '../../components/common/StateViews';
import LazyCytoscapeGraph from '../../components/charts/LazyCytoscapeGraph';
import { buildKnowledgeGraphElements } from '../../features/science/chartTransforms';
import { useAnalysisKnowledgeGraphQuery } from '../../lib/query/hooks';

const GRAPH_STYLES = [
  {selector:'node',style:{'text-wrap':'ellipsis','text-max-width':110}},
  {selector:'edge',style:{label:''}},
  {selector:'edge:selected',style:{label:'data(relationship)'}},
];

export default function AnalysisKnowledgeGraphPage() {
  const { analysisId } = useParams();
  const { analysis } = useOutletContext() || {};
  const slots = analysis?.slots || analysis?.modules || [];
  const kgSlot = slots.find(s => s.moduleId === 'knowledgeGraph');
  const kgReady = kgSlot?.status === 'COMPLETED';

  const kgQuery = useAnalysisKnowledgeGraphQuery(analysisId, { enabled: kgReady });
  const cyRef = useRef(null);

  const [search, setSearch] = useState('');
  const [hiddenTypes, setHiddenTypes] = useState(new Set());
  const [relFilter, setRelFilter] = useState('');
  const [layoutName, setLayoutName] = useState('auto');
  const [selectedNode, setSelectedNode] = useState(null);
  const [selectedEdge, setSelectedEdge] = useState(null);

  useEffect(() => {
    document.title = 'Knowledge Graph · Helix';
  }, []);

  const rawGraph = useMemo(() => kgQuery.data || { nodes: [], edges: [] }, [kgQuery.data]);
  const effectiveLayout = layoutName === 'auto' ? rawGraph.nodes.length > 120 ? 'grid' : 'cose' : layoutName;
  const allTypes = useMemo(() => [...new Set((rawGraph.nodes || []).map(n => n.type || 'Entity'))], [rawGraph]);
  const allRels = useMemo(() => [...new Set((rawGraph.edges || []).map(e => e.relationship || 'ASSOCIATED'))], [rawGraph]);

  const filteredElements = useMemo(() => {
    const built = buildKnowledgeGraphElements(rawGraph);
    const q = search.trim().toLowerCase();
    const visibleNodes = built.nodes.filter(n => {
      if (hiddenTypes.has(n.data.type)) return false;
      if (q && !`${n.data.label} ${n.data.id}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const visibleIds = new Set(visibleNodes.map(n => n.data.id));
    const visibleEdges = built.edges.filter(e => {
      if (!visibleIds.has(e.data.source) || !visibleIds.has(e.data.target)) return false;
      if (relFilter && e.data.relationship !== relFilter) return false;
      return true;
    });
    return [...visibleNodes, ...visibleEdges];
  }, [rawGraph, hiddenTypes, search, relFilter]);

  function toggleType(t) {
    setHiddenTypes(prev => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  }

  function resetGraph() {
    setSearch('');
    setHiddenTypes(new Set());
    setRelFilter('');
    setSelectedNode(null);
    setSelectedEdge(null);
    cyRef.current?.fit();
  }

  return (
    <div className="page-stack">
      <div className="page-title">
        <div>
          <div className="eyebrow">BIOLOGICAL KNOWLEDGE GRAPH</div>
          <h1>Knowledge Graph</h1>
          <p>Source-grounded entity relationships only. Associations do not imply causality or clinical benefit.</p>
        </div>
        <div className="page-actions">
          <Button className="button-outline button-small" onClick={() => cyRef.current?.fit()}>
            Fit to view
          </Button>
          <Button className="button-outline button-small" onClick={resetGraph}>
            <RotateCcw size={14} /> Reset
          </Button>
        </div>
      </div>

      {!kgSlot ? (
        <ModuleStatusNotice
          status="NOT_REQUESTED"
          code="knowledgeGraph"
          message="Knowledge graph was not requested in this analysis run."
        />
      ) : !kgReady ? (
        <ModuleStatusNotice
          status={kgSlot.status}
          code={`knowledgeGraph (${kgSlot.status})`}
          message={kgSlot.skipReason || 'Knowledge graph artifact is not completed yet.'}
        />
      ) : kgQuery.isLoading ? (
        <SkeletonBlock rows={4} />
      ) : kgQuery.isError ? (
        <ApiErrorState error={kgQuery.error} onRetry={() => kgQuery.refetch()} />
      ) : !rawGraph.nodes?.length ? (
        <Empty icon={Network} title="Empty knowledge graph">
          No entities or relationships were produced for this analysis.
        </Empty>
      ) : (
        <>
          <section className="panel compact-panel">
            <div className="filter-grid">
              <div className="search-input">
                <Search size={15} />
                <input
                  aria-label="Search graph nodes"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search node label or ID…"
                />
              </div>

              <select aria-label="Filter relationship" value={relFilter} onChange={e => setRelFilter(e.target.value)}>
                <option value="">All relationships</option>
                {allRels.map(r => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>

              <select aria-label="Graph layout" value={layoutName} onChange={e => setLayoutName(e.target.value)}>
                <option value="auto">Automatic</option>
                <option value="cose">Force-directed (COSE)</option>
                <option value="breadthfirst">Hierarchical (Breadthfirst)</option>
                <option value="concentric">Concentric</option>
                <option value="grid">Grid</option>
              </select>
            </div>

            <div className="capability-pills">
              {allTypes.map(t => (
                <label key={t} className="checkbox-label">
                  <input type="checkbox" checked={!hiddenTypes.has(t)} onChange={() => toggleType(t)} />
                  <Badge>{t}</Badge>
                </label>
              ))}
            </div>
          </section>

          <section className="panel compact-panel">
            <p className="notes-text">{rawGraph.nodes.length} entities · {rawGraph.edges.length} relationships. Select an entity for its full name; search or filter to focus the graph.</p>
            <LazyCytoscapeGraph
              elements={filteredElements}
              layout={{ name: effectiveLayout, animate: false }}
              cyRef={cyRef}
              styleSheet={GRAPH_STYLES}
              height={440}
              onSelectNode={d => {
                setSelectedNode(d);
                setSelectedEdge(null);
              }}
              onSelectEdge={d => {
                setSelectedEdge(d);
                setSelectedNode(null);
              }}
            />
          </section>

          {(selectedNode || selectedEdge) && (
            <section className="panel compact-panel">
              {selectedNode && (
                <>
                  <div className="eyebrow">SELECTED NODE: {selectedNode.type}</div>
                  <h3>{selectedNode.label}</h3>
                  <p className="notes-text">
                    <code>{selectedNode.id}</code>
                  </p>
                </>
              )}
              {selectedEdge && (
                <>
                  <div className="eyebrow">SELECTED EDGE: {selectedEdge.relationship}</div>
                  <p className="notes-text">
                    {selectedEdge.source} → {selectedEdge.target}
                  </p>
                  {selectedEdge.raw?.supportingEvidenceIds?.length > 0 && (
                    <p className="notes-text">
                      Evidence IDs: {selectedEdge.raw.supportingEvidenceIds.join(', ')}
                    </p>
                  )}
                  {selectedEdge.raw?.provenance?.sources?.map((s, i) => (
                    <span key={i}>{s.url && <SourceLink href={s.url}>{s.database || 'Source'}</SourceLink>}</span>
                  ))}
                </>
              )}
            </section>
          )}
        </>
      )}

      <ScientificLimitationNote title="Graph provenance">
        Edges reflect recorded biological and clinical associations from completed modules; raw STRING PPI edges are
        omitted when not retained in canonical pathway artifacts.
      </ScientificLimitationNote>
    </div>
  );
}
