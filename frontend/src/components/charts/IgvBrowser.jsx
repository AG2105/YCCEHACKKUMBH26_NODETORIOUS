import { useEffect, useRef, useState } from 'react';
import igv from 'igv';
import { ErrorNotice } from '../ui';

export default function IgvBrowser({ genomeAssembly, locus, tracks, onSelectFeature }) {
  const containerRef = useRef(null);
  const browserRef = useRef(null);
  const [initError, setInitError] = useState(null);

  useEffect(() => {
    if (!containerRef.current || !genomeAssembly) return undefined;
    let cancelled = false;
    let activeBrowser = null;

    async function mount() {
      try {
        setInitError(null);
        const browser = await igv.createBrowser(containerRef.current, {
          genome: genomeAssembly,
          locus,
          tracks: tracks.map(t => ({
            name: t.name,
            type: 'annotation',
            sourceType: 'custom',
            displayMode: t.displayMode || 'EXPANDED',
            features: t.features,
          })),
        });
        if (cancelled) {
          igv.removeBrowser(browser);
          return;
        }
        activeBrowser = browser;
        browserRef.current = browser;
        if (onSelectFeature) {
          browser.on('trackclick', (_track, popoverData) => {
            if (Array.isArray(popoverData) && popoverData.length > 0) {
              const obj = Object.fromEntries(
                popoverData.filter(d => d && d.name).map(d => [d.name, d.value]),
              );
              onSelectFeature(obj);
            }
          });
        }
      } catch (err) {
        if (!cancelled) {
          setInitError(err instanceof Error ? err.message : 'Failed to initialize IGV.js viewer.');
        }
      }
    }

    mount();

    return () => {
      cancelled = true;
      if (activeBrowser) {
        igv.removeBrowser(activeBrowser);
      } else if (browserRef.current) {
        igv.removeBrowser(browserRef.current);
      }
      browserRef.current = null;
    };
  }, [genomeAssembly, locus, tracks, onSelectFeature]);

  return (
    <div className="igv-wrap">
      {initError && <ErrorNotice error={initError} />}
      <div ref={containerRef} className="igv-container" aria-label="IGV Genome Browser" />
    </div>
  );
}
