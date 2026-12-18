import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button, ErrorNotice } from '../ui';

export default function MolstarViewer({ structureUrl, format = 'mmcif', structureId }) {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const [initError, setInitError] = useState(null);

  useEffect(() => {
    if (!containerRef.current || !structureUrl) return undefined;
    let cancelled = false;
    let activeViewer = null;

    async function mount() {
      try {
        setInitError(null);
        await import('molstar/build/viewer/molstar.css');
        const mod = await import('molstar/build/viewer/molstar.js');
        const Viewer = mod.Viewer || window.molstar?.Viewer;
        if (!Viewer) {
          throw new Error('Mol* Viewer constructor unavailable.');
        }
        if (cancelled || !containerRef.current) return;

        const viewer = await Viewer.create(containerRef.current, {
          layoutIsExpanded: false,
          layoutShowControls: false,
          layoutShowRemoteState: false,
          layoutShowSequence: true,
          layoutShowLog: false,
          viewportShowExpand: true,
          viewportShowSelectionMode: false,
          viewportShowAnimation: false,
        });

        if (cancelled) {
          viewer.dispose();
          return;
        }
        activeViewer = viewer;
        viewerRef.current = viewer;

        await viewer.loadStructureFromUrl(structureUrl, format === 'mmcif' ? 'mmcif' : 'pdb', false);
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : 'Could not load 3D structure in Mol*.');
        }
      }
    }

    mount();

    return () => {
      cancelled = true;
      if (activeViewer) {
        activeViewer.dispose();
      } else if (viewerRef.current) {
        viewerRef.current.dispose();
      }
      viewerRef.current = null;
    };
  }, [structureUrl, format]);

  return (
    <div className="molstar-wrap">
      <div className="panel-title" style={{ marginBottom: 10 }}>
        <span>
          3D Structure: <code>{structureId || '—'}</code> ({format})
        </span>
        <Button
          type="button"
          className="button-outline button-small"
          onClick={() => viewerRef.current?.plugin?.canvas3d?.requestCameraReset()}
        >
          <RotateCcw size={14} /> Reset camera
        </Button>
      </div>
      {initError && <ErrorNotice error={initError} />}
      <div ref={containerRef} className="molstar-container" aria-label="Mol* 3D Protein Structure Viewer" />
    </div>
  );
}
