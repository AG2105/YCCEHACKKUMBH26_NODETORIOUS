import {useEffect,useState} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {ArrowRight,ChevronDown,Dna,Menu,X} from 'lucide-react';
import './Landing.css';

const artwork='/images/helixa/';
const team=[{name:'Dr. Sovan Santun',role:'Chief Genomics Officer'},{name:'Dr. Sarul Khan',role:'Clinical Genetics Advisor'},{name:'Dr. Sophia Nguyen',role:'Senior Bioinformatics Scientist'}];
const steps=[{title:'Collect & Prepare',text:'Biological samples are securely collected, registered, and prepared using rigorous laboratory protocols to ensure data quality.'},{title:'Sequence & Analyze',text:'Advanced sequencing technologies and bioinformatics pipelines generate, process, and interpret comprehensive genomic data.'},{title:'Validate & Report',text:'Results undergo quality verification before being delivered through clear, actionable reports for research and clinical applications.'}];
const services=[{title:'DNA Sequencing',text:'High-throughput sequencing services designed to deliver comprehensive genetic information with exceptional accuracy.'},{title:'Genetic Testing',text:'Advanced testing solutions for diagnostics, hereditary screening, and personalized healthcare applications.'},{title:'Bioinformatics Analysis',text:'Transform raw genomic data into meaningful insights through expert interpretation and computational analysis.'}];

function ArrowPill({children,to,href,className=''}){
 const contents=<>{children}<span><ArrowRight size={18} strokeWidth={1.2}/></span></>;
 return to?<Link to={to} className={`helixa-pill ${className}`}>{contents}</Link>:<a href={href} className={`helixa-pill ${className}`}>{contents}</a>;
}
function SectionTag({children}){return <span className="helixa-tag">{children}</span>;}
function HelixaMark(){return <svg viewBox="0 0 48 48" aria-hidden="true"><path d="M0 0h24v24C10.75 24 0 13.25 0 0Z" fill="#a6dcee"/><path d="M24 0h24C48 13.25 37.25 24 24 24Z" fill="#298ef0"/><path d="M24 24v24H0C0 34.75 10.75 24 24 24Z" fill="#298ef0"/><path d="M24 24c13.25 0 24 10.75 24 24H24Z" fill="#a6dcee"/></svg>;}
function SequencingIcon(){return <svg className="helixa-sequencing-icon" viewBox="0 0 120 120" fill="none" aria-hidden="true"><path d="M43 13c0 23 34 25 34 48S43 89 43 108M77 13c0 23-34 25-34 48s34 28 34 47" stroke="currentColor" strokeWidth="9"/><path d="M48 24h24M48 39h24M49 53h23M49 69h23M48 83h24M48 98h24M87 36h15M89 44h18M88 52h14M18 78h15M13 86h20M18 94h15" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/></svg>;}

export default function Landing(){
 const navigate=useNavigate();
 const [search,setSearch]=useState(''),[category,setCategory]=useState('General'),[menuOpen,setMenuOpen]=useState(false),[newsletterNotice,setNewsletterNotice]=useState('');
 useEffect(()=>{document.title='HELIXA — Transform DNA Into Discoveries';},[]);
 function explore(event){event.preventDefault();const target=category==='Drug intelligence'?'/app/drugs':category==='Clinical evidence'?'/app/cases':'/app/cohorts';navigate(`${target}${search.trim()?`?search=${encodeURIComponent(search.trim())}`:''}`);}
 return <div className="helixa-page" id="home">
  <main>
   <section className="helixa-hero" aria-labelledby="helixa-title">
    <img className="helixa-hero-image" src={`${artwork}hero-dna.jpg`} alt="" fetchPriority="high"/>
    <header className="helixa-nav">
     <a className="helixa-wordmark" href="#home" aria-label="Helixa home">HELIXA</a>
     <nav aria-label="Main navigation" className={menuOpen?'is-open':''}>
      {[['Home','#home'],['Features','#services'],['Product','#about'],['Support','#contact'],['Pricing','#services']].map(([label,href])=><a key={label} href={href} onClick={()=>setMenuOpen(false)}>{label}</a>)}
     </nav>
     <div className="helixa-auth-actions"><Link to="/login" className="helixa-login">Log in</Link><ArrowPill to="/register">Sign up</ArrowPill></div>
     <button className="helixa-menu" type="button" aria-label={menuOpen?'Close menu':'Open menu'} aria-expanded={menuOpen} onClick={()=>setMenuOpen(!menuOpen)}>{menuOpen?<X/>:<Menu/>}</button>
    </header>
    <div className="helixa-hero-copy">
     <h1 id="helixa-title">Transform DNA<br/>Into Discoveries</h1>
     <form className="helixa-search" onSubmit={explore} role="search">
      <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search here..." aria-label="Search genomic research"/>
      <div className="helixa-search-category"><select aria-label="Research category" value={category} onChange={e=>setCategory(e.target.value)}><option>General</option><option>Genomics</option><option>Clinical evidence</option><option>Drug intelligence</option></select><ChevronDown size={13}/></div>
      <button type="submit" aria-label="Explore research"><ArrowRight size={18} strokeWidth={1.2}/></button>
     </form>
     <p>Use advanced sequencing, bioinformatics, and precise<br className="helixa-desktop-break"/> genomic analysis to turn complex genetic data</p>
    </div>
    <div className="helixa-hero-stats">
     <div className="helixa-stat"><strong>12k+</strong><p>Confirmed by thorough<br/>and strict quality checks</p></div>
     <div className="helixa-stat"><strong>17k+</strong><p>Verified with complete<br/>DNA data points</p></div>
     <div className="helixa-accuracy"><span className="helixa-avatar" aria-hidden="true"/><div><strong>99.8% Sequencing Accuracy</strong><p>Confirmed by thorough and strict quality checks</p></div></div>
    </div>
   </section>

   <section className="helixa-about" id="about" aria-labelledby="helixa-about-title">
    <div className="helixa-about-art"><SectionTag>About Us</SectionTag><img src={`${artwork}about-dna.jpg`} alt="Blue DNA double helix fading into a white background" loading="lazy"/></div>
    <div className="helixa-about-copy"><h2 id="helixa-about-title">At Helixa, we turn DNA<br className="helixa-desktop-break"/> sequencing and <span>genomic data<br className="helixa-desktop-break"/> into insights, helping researchers<br className="helixa-desktop-break"/> and healthcare innovate.</span></h2><p>Delivering precision genomics solutions that transform complex genetic information into meaningful discoveries, enabling researchers, healthcare providers, and organizations to make confident decisions, accelerate innovation, and advance scientific understanding through accurate sequencing and expert analysis.</p></div>
   </section>

   <section className="helixa-services" id="services" aria-labelledby="helixa-services-title">
    <div className="helixa-section-heading"><div><SectionTag>Our Services</SectionTag><h2 id="helixa-services-title">Precision Solutions For<br/>Modern Genomics</h2></div><p>From sequencing and genetic testing to bioinformatics analysis, our laboratory delivers accurate data and actionable insights for research and healthcare.</p></div>
    <div className="helixa-services-grid">{services.map((service,index)=><article className={`helixa-service ${index===0?'helixa-service-featured':''}`} key={service.title}><div className="helixa-service-content"><h3>{service.title}</h3><div className="helixa-service-icon">{index===0?<SequencingIcon/>:<Dna size={100} strokeWidth={1.9}/>}</div><p>{service.text}</p></div></article>)}</div>
   </section>

   <section className="helixa-process" id="process" aria-labelledby="helixa-process-title">
    <img className="helixa-process-image" src={`${artwork}process-dna.jpg`} alt="" loading="lazy"/>
    <div className="helixa-section-heading"><div><SectionTag>Our Process</SectionTag><h2 id="helixa-process-title">From Sample To<br/>Scientific Insight</h2></div><p>A streamlined workflow designed to deliver accurate genomic analysis, reliable results, and actionable insights at every stage.</p></div>
    <ol className="helixa-steps">{steps.map((step,index)=><li className={`helixa-step helixa-step-${index+1}`} key={step.title}><div className="helixa-step-card"><div><h3>{step.title}</h3><span>0{index+1}</span></div><p>{step.text}</p></div><span className="helixa-step-connector" aria-hidden="true"/></li>)}</ol>
   </section>

   <section className="helixa-team" id="team" aria-labelledby="helixa-team-title">
    <div className="helixa-section-heading"><div><SectionTag>Our Teams</SectionTag><h2 id="helixa-team-title">Experts Behind<br/>Every Discovery</h2></div><p>Our multidisciplinary team combines expertise in genomics, molecular biology, and bioinformatics to deliver accurate results and meaningful scientific insights.</p></div>
    <div className="helixa-team-grid">{team.map((person,index)=><article className="helixa-person" key={person.name}><div className={`helixa-portrait helixa-portrait-${index}`} role="img" aria-label={`Illustrative portrait for ${person.name}`}/><h3>{person.name}</h3><p>{person.role}</p></article>)}</div>
   </section>

   <section className="helixa-cta" aria-labelledby="helixa-cta-title"><img src={`${artwork}cell-background.jpg`} alt="" loading="lazy"/><div><h2 id="helixa-cta-title">Unlock The Power Of Your DNA</h2><p>Partner with Helixa to transform complex genomic data into accurate insights,<br className="helixa-desktop-break"/> meaningful discoveries, and confident scientific decisions.</p><ArrowPill to="/register">Get Started</ArrowPill></div></section>
  </main>

  <footer className="helixa-footer" id="contact">
   <div className="helixa-footer-top"><div className="helixa-footer-brand"><a href="#home" aria-label="Helixa home"><HelixaMark/> <span>HELIXA</span></a><p>Transforming DNA sequencing and genomic data into reliable insights that accelerate research, innovation, and scientific discovery.</p></div><form className="helixa-newsletter" onSubmit={event=>{event.preventDefault();setNewsletterNotice('Newsletter sign-ups are coming soon. Explore our research workspace to get started.');}}><label htmlFor="helixa-newsletter-email">Stay Connected</label><input id="helixa-newsletter-email" type="email" placeholder="Enter your email" autoComplete="email" required/><p>Subscribe to receive the latest updates in genomics research, breakthroughs, and laboratory innovations.</p><button className="helixa-newsletter-submit" type="submit" aria-label="Subscribe to updates">Subscribe</button>{newsletterNotice&&<p role="status">{newsletterNotice}</p>}</form></div>
   <div className="helixa-footer-links">
    <div><h3>Navigation</h3><a href="#home">Navigation</a><a href="#about">About Us</a><a href="#services">Our Services</a><a href="#process">Our Process</a><a href="#team">Our Team</a></div>
    <div><h3>Services</h3><a href="#services">DNA Sequencing</a><a href="#services">Genetic Testing</a><a href="#services">Bioinformatics Analysis</a><a href="#process">Sample Processing</a><a href="#contact">Research Support</a></div>
    <div><h3>Resources</h3><Link to="/app/cohorts">Research Library</Link><Link to="/app/cases">Case Studies</Link><a href="https://docs.civicdb.org" target="_blank" rel="noreferrer">Documentation</a><a href="#process">FAQs</a><Link to="/app/settings">Privacy Policy</Link></div>
    <div><h3>Social</h3><a href="https://www.facebook.com" target="_blank" rel="noreferrer">Facebook</a><a href="https://x.com" target="_blank" rel="noreferrer">Twitter/X</a><a href="https://www.instagram.com" target="_blank" rel="noreferrer">Instagram</a></div>
   </div>
   <div className="helixa-footer-bottom"><p>© 2026 Helixa . All Rights Reserved.</p><a href="#home">Helixa</a></div>
  </footer>
 </div>;
}
