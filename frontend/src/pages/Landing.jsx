import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import './Landing.css';
import BlurText from '../components/reactbits/BlurText';
import SpotlightCard from '../components/reactbits/SpotlightCard';
import LandingDetails from '../components/landing/LandingDetails';
import useScrollVideo from '../hooks/useScrollVideo';

const sections = [
  { name: 'Intro', label: 'PURPOSE OF HELIX', title: <>A clearer understanding<br/>of cancer genomics</>, description: <>Every mutation has a story. Explore the biology<br/> behind it, and the evidence that connects it.</>, cta: 'OPEN YOUR WORKSPACE', number: '01', category: 'GENOMIC RESEARCH', headline: <>One workspace for<br/>connected cancer research</>, detail: 'Helix connects genomic profiles, biological annotations and published evidence. Bring your MAF or VCF data, explore the alterations, and follow every finding back to its source.' },
  { name: 'Expertise', label: 'FOLLOW THE EVIDENCE', title: <>Research grounded<br/>in biological context</>, description: <>Connect each alteration to genes, pathways,<br/> protein interactions and published findings.</>, cta: 'EXPLORE THE PLATFORM', number: '02', category: 'BIOLOGICAL CONTEXT', headline: <>From individual variants<br/>to a connected picture</>, detail: 'Explore gene and protein annotations with Ensembl, review CIViC evidence, and investigate pathway and interaction context. Keep original sources and uncertainty visible as you work.' },
  { name: 'Technology', label: 'INSIDE THE WORKSPACE', title: <>Complex genomic data.<br/>Considered interpretation.</>, description: <>Keep your samples, analyses and evidence<br/> connected from the very first file.</>, cta: 'START YOUR FIRST CASE', number: '03', category: 'A TRACEABLE WORKFLOW', headline: <>Your data, organized.<br/>Your evidence, connected.</>, detail: 'Import MAF, VCF or compressed VCF files, review data quality and run available analysis modules. Inspect mutations alongside their biological context and export your findings in a research report.' },
  { name: 'Workflow', label: 'FROM FILE TO FINDING', title: <>Bring your data.<br/>Follow the science.</>, description: <>Create a case, upload a genomic profile,<br/> and explore the questions that matter.</>, cta: 'CREATE A RESEARCH CASE', number: '04', category: 'START WITH A PROFILE', headline: <>An open question.<br/>A clear place to begin.</>, detail: 'Create a case for your research, upload a supported genomic file and inspect its contents. Choose available analyses, review their results and keep a record of the evidence behind your interpretation.' },
  { name: 'Access', label: 'YOUR NEXT QUESTION', title: <>A place for your<br/>next discovery</>, description: <>Return to your research or start a new case.<br/> The next connection starts with your data.</>, cta: 'ENTER THE WORKSPACE', number: '05', category: 'RESEARCH EXPLORATION', headline: <>Genomic complexity.<br/>Human clarity.</>, detail: 'Create an account to organize your cases and genomic profiles, or sign in to continue your research. Helix supports research exploration and is not intended for autonomous treatment decisions.' },
];
export default function Landing() {
  const [active, setActive] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const video = useRef(null);
  const hero = useRef(null);
  const motion = useRef(null);
  useScrollVideo({ videoRef: video, heroRef: hero, motionRef: motion, reducedMotion });
  const section = sections[active];
  useEffect(() => { document.title = 'Helix — Connected cancer genomics'; }, []);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = event => setReducedMotion(event.matches);
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  return <main className="mv-page"><div className="mv-site">
    <div ref={hero} className="mv-frame" id="intro">
      <div className="mv-visual" aria-hidden="true"><div ref={motion} className="mv-motion"><video ref={video} src="/media/helix-dna-scroll.mp4" poster="/media/helix-dna-poster-hd.jpg" muted playsInline preload="auto"/></div></div>
      <header className="mv-header">
        <Link className="mv-brand" to="/" aria-label="Helix home">HELIX<span className="mv-brand-caption">COMPUTATIONAL ONCOLOGY</span></Link>
        <nav className="mv-auth" aria-label="Account navigation">
          <Link className="mv-auth-login" to="/login">Log in</Link>
          <Link className="mv-auth-register" to="/register">Register</Link>
        </nav>
      </header>
      <nav className="mv-index" aria-label="Page sections"><span className="mv-index-track"/><span className="mv-index-point" style={{ top: `${active * 22 + 3}px` }}/>{sections.map((item, index) => <button key={item.name} className={active === index ? 'mv-index-active' : ''} aria-current={active === index ? 'true' : undefined} onClick={() => setActive(index)}>{item.name}</button>)}</nav>
      <section className="mv-copy" key={section.name} aria-live="polite"><p className="mv-eyebrow">{section.label}</p><h1>{section.title}</h1><p className="mv-description">{section.description}</p><Link className="mv-outline" to="/register">{section.cta}</Link></section>

    </div>
      <article className="mv-news" aria-live="polite"><span className="mv-news-number">{section.number}</span><div className="mv-news-title"><span>{section.category}</span><h2>{section.headline}</h2></div><p>{section.detail}</p></article>
    <LandingDetails BlurText={BlurText} SpotlightCard={SpotlightCard}/>
    </div>
  </main>;
}
