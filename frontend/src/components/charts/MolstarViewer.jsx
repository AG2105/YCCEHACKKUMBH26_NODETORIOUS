import { useEffect, useRef, useState } from 'react';
import { Box, LoaderCircle, MousePointer2, RotateCcw } from 'lucide-react';
import { Badge, Button, ErrorNotice } from '../ui';
import './MolstarViewer.css';
import { useQueryClient } from '@tanstack/react-query';
import { useUserScope } from '../../lib/query/hooks';
import { fetchStructureText } from './structureData';

export default function MolstarViewer({ structureUrl, format = 'mmcif', structureId }) {
  const queryClient = useQueryClient();
  const scope = useUserScope();
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const [initError, setInitError] = useState(null);
  const [ready, setReady] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!containerRef.current || !structureUrl) return undefined;
    let cancelled = false;
    let activeViewer = null;
    // A separate target prevents a late initialization from overwriting the next structure.
    const target = document.createElement('div');
    target.style.position = 'absolute';
    target.style.inset = '0';
    containerRef.current.appendChild(target);

    function dispose() {
      if (activeViewer) {
        if (viewerRef.current === activeViewer) viewerRef.current = null;
        activeViewer.dispose();
        activeViewer = null;
      }
      target.remove();
    }

    async function mount() {
      try {
        setInitError(null);
        setReady(false);
        const [module, structureData] = await Promise.all([
          import('molstar/lib/apps/viewer/app.js'),
          queryClient.fetchQuery({
            queryKey: ['protein-structure', scope, structureUrl],
            queryFn: ({ signal }) => fetchStructureText(structureUrl, signal),
            staleTime: 5 * 60_000, gcTime: 5 * 60_000, retry: false,
          }),
          import('molstar/build/viewer/molstar.css'),
        ]);
        const { Viewer } = module;
        if (cancelled) return;

        const viewer = await Viewer.create(target, {
          viewportBackgroundColor: '#f5f8fc',
          layoutIsExpanded: false,
          layoutShowControls: false,
          layoutShowRemoteState: false,
          layoutShowSequence: true,
          layoutShowLog: false,
          viewportShowExpand: true,
          viewportShowSelectionMode: false,
          viewportShowAnimation: false,
        });
        activeViewer = viewer;
        if (cancelled) {
          dispose();
          return;
        }
        viewerRef.current = viewer;
        await viewer.loadStructureFromData(structureData, format === 'mmcif' ? 'mmcif' : 'pdb');
        if (cancelled) return;
        // Mol* state actions can resolve after recording a download/parse error.
        if (!viewer.plugin.managers.structure.hierarchy.current.structures.length) {
          throw new Error('The structure could not be loaded. Check the structure source or retry.');
        }
        setReady(true);
      } catch (err) {
        dispose();
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : 'Could not load the 3D structure.');
        }
      }
    }

    mount();
    return () => {
      cancelled = true;
      dispose();
    };
  }, [structureUrl, format, retry, queryClient, scope]);

  return (
    <div className="molstar-wrap">
      <div className="protein-viewer-toolbar">
        <div className="protein-viewer-heading">
          <span className="feature-icon"><Box size={18} /></span>
          <div><h3>3D structure</h3><p><code>{structureId || '—'}</code><span>Interactive protein view</span></p></div>
          <Badge>{format.toUpperCase()}</Badge>
        </div>
        <Button
          type="button"
          className="button-outline button-small"
          disabled={!ready || Boolean(initError)}
          onClick={() => viewerRef.current?.plugin?.canvas3d?.requestCameraReset()}
        >
          <RotateCcw size={14} /> Reset camera
        </Button>
      </div>
      {initError ? <div className="protein-viewer-error">
        <ErrorNotice error={initError} />
        <Button type="button" className="button-outline button-small" onClick={() => { queryClient.removeQueries({ queryKey: ['protein-structure', scope, structureUrl], exact: true }); setInitError(null); setReady(false); setRetry(value => value + 1); }}>
          Retry 3D viewer
        </Button>
      </div> : null}
      <div className="protein-viewer-stage" hidden={Boolean(initError)}>
      {!ready && !initError && <div className="protein-viewer-loading" role="status"><LoaderCircle size={22} className="spin" /><span>Loading 3D structure…</span></div>}
      <div ref={containerRef} className="molstar-container" style={{ display: initError ? 'none' : undefined }} aria-busy={!ready && !initError} aria-label="Mol* 3D Protein Structure Viewer" />
      </div>
      {!initError && <div className="protein-viewer-footer"><MousePointer2 size={13} /><span>Drag to rotate · Scroll to zoom</span><span>Reference structure</span></div>}
    </div>
  );
}
