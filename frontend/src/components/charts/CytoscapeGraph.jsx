import { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';

const DEFAULT_LAYOUT = { name: 'cose', animate: false };
const EMPTY_STYLES = [];
const BASE_STYLES = [
  { selector: 'node', style: { 'background-color': '#298ff0', label: 'data(label)', color: '#416488', 'font-size': 10, 'font-family': 'Helvetica Neue, Arial, sans-serif', 'text-valign': 'bottom', 'text-margin-y': 4, width: 24, height: 24 } },
  { selector: 'edge', style: { width: 1.5, 'line-color': '#a1bad3', 'target-arrow-color': '#a1bad3', 'target-arrow-shape': 'triangle', 'curve-style': 'bezier', label: 'data(relationship)', 'font-size': 8, color: '#7892ac' } },
  { selector: ':selected', style: { 'border-width': 3, 'border-color': '#66a8e8', 'line-color': '#298ff0' } },
];

export default function CytoscapeGraph({ elements, layout = DEFAULT_LAYOUT, styleSheet = EMPTY_STYLES, height = 420, onSelectNode, onSelectEdge, cyRef: externalRef }) {
  const containerRef = useRef(null);
  const instanceRef = useRef(null);
  const callbacks = useRef({});
  const layoutKey = JSON.stringify(layout);
  const styleKey = JSON.stringify(styleSheet);

  useEffect(() => { callbacks.current = { onSelectNode, onSelectEdge }; }, [onSelectNode, onSelectEdge]);
  useEffect(() => {
    if (!containerRef.current) return undefined;
    const cy = cytoscape({ container: containerRef.current, elements: [], layout: { name: 'preset' }, style: BASE_STYLES });
    instanceRef.current = cy;
    if (externalRef) externalRef.current = cy;
    cy.on('tap', 'node', event => callbacks.current.onSelectNode?.(event.target.data()));
    cy.on('tap', 'edge', event => callbacks.current.onSelectEdge?.(event.target.data()));
    const resize = new ResizeObserver(() => cy.resize());
    resize.observe(containerRef.current);
    return () => {
      resize.disconnect();
      if (externalRef?.current === cy) externalRef.current = null;
      instanceRef.current = null;
      cy.destroy();
    };
  }, [externalRef]);

  useEffect(() => {
    const cy = instanceRef.current;
    if (!cy) return;
    cy.batch(() => { cy.elements().remove(); cy.add(elements); });
  }, [elements, externalRef]);
  useEffect(() => {
    instanceRef.current?.style([...BASE_STYLES, ...JSON.parse(styleKey)]);
  }, [styleKey, externalRef]);
  useEffect(() => {
    const options = JSON.parse(layoutKey);
    const running = instanceRef.current?.layout({ animate: false, ...(options.name === 'cose' ? { numIter: 500 } : {}), ...options });
    running?.run();
    return () => { running?.stop(); };
  }, [elements, layoutKey, externalRef]);

  return <div ref={containerRef} className="cy-container" style={{ height }} role="img" aria-label="Interactive biological graph" />;
}
