import { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';

export default function CytoscapeGraph({
  elements,
  layout = { name: 'cose', animate: false },
  styleSheet = [],
  height = 420,
  onSelectNode,
  onSelectEdge,
  cyRef: externalRef,
}) {
  const containerRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const cy = cytoscape({
      container: containerRef.current,
      elements,
      layout,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': '#284e3a',
            label: 'data(label)',
            color: '#263c2e',
            'font-size': 10,
            'text-valign': 'bottom',
            'text-margin-y': 4,
            width: 24,
            height: 24,
          },
        },
        {
          selector: 'edge',
          style: {
            width: 1.5,
            'line-color': '#9bb186',
            'target-arrow-color': '#9bb186',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            label: 'data(relationship)',
            'font-size': 8,
            color: '#738562',
          },
        },
        {
          selector: ':selected',
          style: {
            'border-width': 3,
            'border-color': '#94b472',
            'line-color': '#284e3a',
          },
        },
        ...styleSheet,
      ],
    });

    if (onSelectNode) {
      cy.on('tap', 'node', evt => onSelectNode(evt.target.data()));
    }
    if (onSelectEdge) {
      cy.on('tap', 'edge', evt => onSelectEdge(evt.target.data()));
    }
    if (externalRef) {
      externalRef.current = cy;
    }

    return () => {
      if (externalRef) externalRef.current = null;
      cy.destroy();
    };
  }, [elements, layout, styleSheet, onSelectNode, onSelectEdge, externalRef]);

  return <div ref={containerRef} className="cy-container" style={{ height }} />;
}
