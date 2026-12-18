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
            'background-color': '#298ff0',
            label: 'data(label)',
            color: '#183c61',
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
            'line-color': '#93c5f5',
            'target-arrow-color': '#93c5f5',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            label: 'data(relationship)',
            'font-size': 8,
            color: '#526c89',
          },
        },
        {
          selector: ':selected',
          style: {
            'border-width': 3,
            'border-color': '#176ab5',
            'line-color': '#298ff0',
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
