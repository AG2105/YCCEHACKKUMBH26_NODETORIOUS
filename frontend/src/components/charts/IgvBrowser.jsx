import { useEffect, useRef, useState } from 'react';
import igv from 'igv';
import { LoaderCircle } from 'lucide-react';
import { Button, ErrorNotice } from '../ui';
import './IgvBrowser.css';
import igvTheme from './IgvTheme.css?inline';

const trackConfig = tracks => tracks.map((track, index) => ({
  id: `helixa-${index}`, name: track.name, type: 'annotation', color: '#298ff0',
  displayMode: track.displayMode || 'EXPANDED',
  // IGV packs/sorts features in place. Keep the immutable query cache untouched.
  features: track.features.map(feature => ({ ...feature })),
}));

export default function IgvBrowser({ genomeAssembly, locus, tracks, onSelectFeature }) {
  const containerRef = useRef(null);
  const browserRef = useRef(null);
  const latest = useRef({});
  const applied = useRef({});
  const queue = useRef(Promise.resolve());
  const [instance, setInstance] = useState(null);
  const [initError, setInitError] = useState(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => { latest.current = { locus, tracks, onSelectFeature }; }, [locus, tracks, onSelectFeature]);
  useEffect(() => {
    if (!containerRef.current || !genomeAssembly) return undefined;
    let cancelled = false, activeBrowser = null;
    const target = document.createElement('div');
    containerRef.current.appendChild(target);
    async function mount() {
      try {
        setInitError(null);
        setInstance(null);
        const initial = latest.current;
        const browser = await igv.createBrowser(target, { genome: genomeAssembly, locus: initial.locus, tracks: trackConfig(initial.tracks) });
        if (cancelled) { igv.removeBrowser(browser); return; }
        const theme = new CSSStyleSheet();
        theme.replaceSync(igvTheme);
        if (target.shadowRoot) target.shadowRoot.adoptedStyleSheets = [...target.shadowRoot.adoptedStyleSheets, theme];
        activeBrowser = browser;
        browserRef.current = browser;
        applied.current = { tracks: initial.tracks, locus: initial.locus };
        queue.current = Promise.resolve();
        browser.on('trackclick', (_track, data) => {
          if (Array.isArray(data) && data.length) latest.current.onSelectFeature?.(Object.fromEntries(data.filter(item => item?.name).map(item => [item.name, item.value])));
        });
        setInstance(browser);
      } catch (error) {
        target.replaceChildren();
        if (!cancelled) setInitError(error instanceof Error ? error.message : 'Could not load the genome browser.');
      }
    }
    mount();
    return () => {
      cancelled = true;
      if (browserRef.current === activeBrowser) browserRef.current = null;
      if (activeBrowser) igv.removeBrowser(activeBrowser);
      target.remove();
    };
  }, [genomeAssembly, retry]);

  useEffect(() => {
    if (!instance || browserRef.current !== instance) return undefined;
    let cancelled = false;
    queue.current = queue.current.catch(() => {}).then(async () => {
      if (cancelled || browserRef.current !== instance) return;
      try {
        if (applied.current.tracks !== tracks) {
          for (const view of [...instance.trackViews]) if (view.track.id?.startsWith('helixa-')) instance.removeTrack(view.track);
          await instance.loadTrackList(trackConfig(tracks));
          if (browserRef.current !== instance) return;
          applied.current.tracks = tracks;
        }
        if (!cancelled && browserRef.current === instance && locus && applied.current.locus !== locus) {
          await instance.search(locus);
          applied.current.locus = locus;
        }
        if (!cancelled) setInitError(null);
      } catch (error) { if (!cancelled) setInitError(error.message || 'Could not update genomic tracks.'); }
    });
    return () => { cancelled = true; };
  }, [instance, tracks, locus]);

  return <div className="igv-wrap">
    {initError && <><ErrorNotice error={initError} /><Button className="button-outline button-small" onClick={() => setRetry(value => value + 1)}>Retry genome browser</Button></>}
    {!instance && !initError && <div className="inline-loading" role="status"><LoaderCircle size={18} className="spin" /> Loading genomic reference…</div>}
    <div ref={containerRef} className="igv-container" aria-label="IGV Genome Browser" />
  </div>;
}
