import { useState, useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Activity, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Database, Dna, FileCheck2, FileUp, FolderOpen, LayoutDashboard, LoaderCircle, LogOut, Menu, Plus, RefreshCw, ShieldCheck, UploadCloud, X } from 'lucide-react';
import { api } from '../lib/api';
import { analysisFailure } from '../lib/analysisStatus';
import { Badge, Brand, Button, Empty, ErrorNotice, SourceLink } from '../components/ui';
import EvidenceBoard from '../components/EvidenceBoard';
import CohortComparison from '../components/CohortComparison';
import ResearchLibrary from './ResearchLibrary';
export default function Workspace({ user, onLogout }) {
  const [cases,setCases] = useState([]),[total,setTotal]=useState(0),[page,setPage]=useState(1),[selected,setSelected]=useState(null),[profiles,setProfiles]=useState([]),[profileId,setProfileId]=useState('');
  const [caseLoading,setCaseLoading]=useState(true),[profileLoading,setProfileLoading]=useState(false),[error,setError]=useState(null),[modal,setModal]=useState(false),[sidebar,setSidebar]=useState(false),[refresh,setRefresh]=useState(0);
  const [result,setResult]=useState(null),[cohortComparison,setCohortComparison]=useState(null),[running,setRunning]=useState(false),[uploading,setUploading]=useState(false),[job,setJob]=useState(null),[notice,setNotice]=useState('');
  const epoch=useRef(0);
  const mounted=useRef(true),  pollRef=useRef(null);
  const location=useLocation(), libraryType=location.pathname.endsWith('/drugs')?'drugs':location.pathname.endsWith('/cohorts')?'cohorts':null, sources=location.pathname.endsWith('/sources'), evidence=location.pathname.endsWith('/evidence');
  useEffect(()=>{document.title='Research workspace · Helix';mounted.current=true;return()=>{mounted.current=false;clearTimeout(pollRef.current);};},[]);
  useEffect(()=>{
    const controller=new AbortController();
    api(`/cases?page=${page}&limit=8`,{signal:controller.signal}).then(data=>{setCases(data.items);setTotal(data.pagination.total);}).catch(e=>{if(e.name!=='AbortError')setError(e);}).finally(()=>{if(!controller.signal.aborted)setCaseLoading(false);});
    return()=>controller.abort();
  },[page,refresh]);
  useEffect(()=>{
    if(!selected)return;
    const controller=new AbortController();
    api(`/cases/${selected.caseId}/profiles?limit=100`,{signal:controller.signal}).then(data=>{setProfiles(data.items);setProfileId(data.items[0]?.profileId||'');}).catch(e=>{if(e.name!=='AbortError')setError(e);}).finally(()=>{if(!controller.signal.aborted)setProfileLoading(false);});
    return()=>controller.abort();
  },[selected,refresh]);
  function selectCase(c) {
    if(running||uploading)return;
    epoch.current+=1;setSelected(c);setProfiles([]);setProfileId('');setProfileLoading(true);setResult(null);setCohortComparison(null);setJob(null);setError(null);setNotice('');clearTimeout(pollRef.current);
  }
  function chooseProfile(id) { epoch.current+=1;setProfileId(id);setResult(null);setCohortComparison(null);setJob(null);setNotice('');clearTimeout(pollRef.current); }
  function created(c) { selectCase(c);setModal(false);setRefresh(v=>v+1); }
  async function upload(file,genomeBuild,selectedSample,copyNumberFile,metadataFile) {
    if(!file||!selected)return;
    setError(null);setUploading(true);setNotice('');
    try {
      let metadata;
      if(metadataFile){
        try{metadata=JSON.parse(await metadataFile.text());}catch{throw new Error('Clonal metadata file must contain valid JSON.');}
        if(!metadata||typeof metadata!=='object'||Array.isArray(metadata))throw new Error('Clonal metadata must be a JSON object.');
        const multiplicities=metadata.metadata?.clonality?.mutationMultiplicities;
        if(!Number.isFinite(metadata.tumourPurity)||metadata.tumourPurity<=0||metadata.tumourPurity>1)throw new Error('Clonal metadata must include tumourPurity as a fraction greater than 0 and at most 1.');
        if(!multiplicities||typeof multiplicities!=='object'||Array.isArray(multiplicities)||!Object.keys(multiplicities).length||Object.values(multiplicities).some(value=>!Number.isFinite(value)||value<=0))throw new Error('Clonal metadata must include positive mutationMultiplicities keyed by mutation ID.');
        if(!copyNumberFile)throw new Error('Upload the matching copy-number CSV/TSV with clonal metadata.');
      }
      const form=new FormData();form.append('file',file);if(copyNumberFile)form.append('copyNumber',copyNumberFile);
      form.append('options',JSON.stringify({genomeBuild,...(selectedSample?{selectedSample}:{}),...(metadata?{metadata}:{})}));
      const data=await api(`/cases/${selected.caseId}/profiles`,{method:'POST',body:form});
      if(!mounted.current)return;
      setProfiles(previous=>[data.profile,...previous.filter(p=>p.profileId!==data.profile.profileId)]);chooseProfile(data.profile.profileId);
      setNotice(data.duplicate?'Existing matching profile selected.':'Mutation profile imported. Ready for research evaluation.');
    } catch(e) { if(mounted.current)setError(e); } finally { if(mounted.current)setUploading(false); }
  }
  async function runPipeline() {
    setRunning(true);setError(null);setResult(null);setCohortComparison(null);
    setNotice('Starting a background research evaluation. The browser will stay responsive while annotations, evidence and cohort comparisons run.');
    try {
      const current=await api(`/profiles/${profileId}/analyses`,{method:'POST',body:{modules:['clinicalEvidence','cohortComparison'],independentRerun:true}});
      if(!mounted.current)return;setJob(current);pollJob(current.analysisId);
    } catch(e) {if(mounted.current){setError(e);setRunning(false);}}
  }
  async function pollJob(id, generation = epoch.current) {
    try {
      const current=await api(`/analyses/${id}/status`);
      if(!mounted.current || generation !== epoch.current)return;setJob(current);
      if(['QUEUED','RUNNING'].includes(current.status)) {
        setNotice(current.status==='QUEUED'?'Evaluation queued. Start the analysis worker if this status does not change.':'Evaluation is running in the background. Retrieving annotations and source evidence…');
        pollRef.current=setTimeout(()=>pollJob(id,generation),2500);return;
      }
      try {
        const report=await api(`/analyses/${id}/clinical-evidence`);
        if(!mounted.current || generation !== epoch.current)return;
        setResult(report);setNotice(report.status==='complete'?'Evaluation returned. Review each finding’s context and source.':'Some sources or annotations were unavailable. Review mutation outcomes.');
      } catch(e) {
        if(e.status!==404 && e.status!==409)throw e;
        setNotice(current.status==='CANCELLED'?'Evaluation cancelled.':current.status==='COMPLETED'?'Analysis completed. The detailed report is unavailable for this older run; its saved evidence can be loaded below.':analysisFailure(current).message);
      }
      const cohortModule=current.modules?.find(module=>module.moduleId==='cohortComparison');
      if(cohortModule?.status==='COMPLETED'){
        try {
          const artifact=await api(`/analyses/${id}/results/cohortComparison`);
          if(mounted.current&&generation===epoch.current)setCohortComparison(artifact.result);
        } catch(e) {if(e.status!==404)throw e;}
      } else if(mounted.current&&generation===epoch.current) {
        setCohortComparison(null);
      }
      if(mounted.current)setRunning(false);
    }catch(e){if(mounted.current && generation === epoch.current){setError(e);setRunning(false);}}
  }
  async function cancelRun() {
    if(!job)return;
    try {await api(`/analyses/${job.analysisId}/cancel`,{method:'POST'});pollJob(job.analysisId);}catch(e){setError(e);}
  }
  const selectedProfile=profiles.find(p=>p.profileId===profileId), busy=running||uploading;
  return <div className="workspace"><aside className={`sidebar ${sidebar?'sidebar-open':''}`}><Brand light/><button className="team-switch" onClick={()=>setNotice('Cases in this workspace belong to your account.')}><span className="team-avatar"><Dna size={17}/></span><span>Research workspace<small>MED-03 · Research environment</small></span><ChevronDown size={14}/></button><span className="sidebar-caption">EXPLORE</span><nav><NavLink to="/workspace" end onClick={()=>setSidebar(false)}><LayoutDashboard size={18}/> Overview</NavLink><NavLink to="/workspace/evidence" onClick={()=>setSidebar(false)}><BookOpen size={18}/> Evidence board</NavLink><NavLink to="/workspace/drugs" onClick={()=>setSidebar(false)}><Database size={18}/> Drug intelligence</NavLink><NavLink to="/workspace/cohorts" onClick={()=>setSidebar(false)}><FolderOpen size={18}/> Cancer cohorts</NavLink><NavLink to="/workspace/sources" onClick={()=>setSidebar(false)}><Database size={18}/> Reference sources</NavLink></nav><div className="sidebar-bottom"><div className="research-note"><ShieldCheck size={20}/><strong>Research with context.</strong><p>Trace findings to their sources. Keep uncertainty in view.</p></div><a className="sidebar-help" href="https://docs.civicdb.org" target="_blank" rel="noreferrer"><CircleHelp size={17}/> CIViC documentation <ChevronRight size={14}/></a><div className="user-block"><span className="user-avatar">{user.name?.slice(0,1).toUpperCase()}</span><div><strong>{user.name}</strong><span>{user.email}</span></div><button onClick={onLogout} aria-label="Sign out"><LogOut size={17}/></button></div></div></aside>{sidebar&&<button className="sidebar-scrim" aria-label="Close navigation" onClick={()=>setSidebar(false)}/>}
    <div className="workspace-main"><header className="workspace-header"><button className="mobile-menu" aria-label="Open navigation" onClick={()=>setSidebar(true)}><Menu size={20}/></button><div className="breadcrumb">Workspace <ChevronRight size={14}/><strong>{libraryType==='drugs'?'Drug intelligence':libraryType==='cohorts'?'Cancer cohorts':sources?'Reference sources':evidence?'Evidence board':'Overview'}</strong></div><span className="environment-label"><span className="live-dot"/> RESEARCH ENVIRONMENT</span><span className="header-avatar">{user.name?.slice(0,1).toUpperCase()}</span></header><main className="workspace-content"><div className="page-title"><div><div className="eyebrow">A LITTLE MORE CLARITY, EVERY DAY</div><h1>{libraryType==='drugs'?'Drug intelligence.':libraryType==='cohorts'?'Cancer cohorts.':sources?'Grounded in the science.':evidence?'Follow the evidence.':`Your research, connected.`}</h1><p>{libraryType?'Explore versioned reference data, with its original context and provenance.':sources?'The reference sources behind your analysis.':evidence?'Explore findings in their original biological and clinical context.':`Welcome back, ${user.name?.split(' ')[0]}. Let’s find the story in your data.`}</p></div>{!sources&&!libraryType&&<Button onClick={()=>setModal(true)} disabled={busy}><Plus size={17}/> New case</Button>}</div>
    <ErrorNotice error={error} onDismiss={()=>setError(null)}/>{notice&&<div className="info-notice" role="status">{running?<LoaderCircle size={16} className="spin"/>:<Activity size={16}/>}<span>{notice}</span></div>}
    {sources?<Sources/>:libraryType?<ResearchLibrary key={libraryType} kind={libraryType}/>:<><div className="dashboard-stats"><Stat icon={FolderOpen} label="ACTIVE RESEARCH CASES" value={total} sub="In your research workspace"/><Stat icon={FileCheck2} label="SELECTED PROFILE" value={selectedProfile?selectedProfile.mutationCount:'—'} sub={selectedProfile?'Mutations ready for evaluation':'Select a case to get started'}/><Stat icon={BookOpen} label="CONTEXT-MATCHED EVIDENCE" value={result?result.clinicalEvidence.length:'—'} sub={result?'Source-linked records':'Run a clinical evaluation'}/></div>
    {!evidence&&<section className="panel cases-panel"><div className="panel-title"><div><h2>Research cases <span className="count-pill">{total}</span></h2><p>A starting point for every investigation.</p></div><button className="icon-button" onClick={()=>setRefresh(v=>v+1)} disabled={busy} aria-label="Refresh cases"><RefreshCw size={17}/></button></div>{caseLoading?<div className="inline-loading"><LoaderCircle size={18} className="spin"/> Loading research cases…</div>:!cases.length?<Empty icon={FolderOpen} title="A clean slate for your next discovery">Create your first case, then bring in a mutation profile to start exploring.</Empty>:<div className="table-scroll"><table className="case-table"><thead><tr><th>CASE</th><th>CANCER CONTEXT</th><th>CREATED</th><th>STATUS</th><th/></tr></thead><tbody>{cases.map(c=><tr key={c.caseId} className={selected?.caseId===c.caseId?'selected-row':''}><td><button className="case-name" disabled={busy} onClick={()=>selectCase(c)}><span className="case-folder"><FolderOpen size={17}/></span><span>{c.displayLabel}<small>{c.caseId.slice(0,18)}…</small></span></button></td><td>{c.cancerType||'Not specified'}</td><td>{new Date(c.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}</td><td><Badge tone="green">Active</Badge></td><td><button className="icon-button" onClick={()=>selectCase(c)} disabled={busy} aria-label={`Open ${c.displayLabel}`}><ArrowRight size={17}/></button></td></tr>)}</tbody></table></div>}{total>8&&<div className="pagination"><span>Page {page} of {Math.ceil(total/8)}</span><button disabled={page===1||busy} onClick={()=>setPage(page-1)}>Previous</button><button disabled={page*8>=total||busy} onClick={()=>setPage(page+1)}>Next</button></div>}</section>}
    {evidence&&!selected&&cases.length>0&&<label className="case-selector">Research case<select value="" onChange={e=>selectCase(cases.find(c=>c.caseId===e.target.value))}><option value="">Select a case to explore</option>{cases.map(c=><option key={c.caseId} value={c.caseId}>{c.displayLabel}</option>)}</select></label>}
    <section className="pipeline-section"><div className="section-title"><div><span className="eyebrow">YOUR NEXT STEP</span><h2>{selected?selected.displayLabel:'Research analysis pipeline'}</h2></div><Badge>ENSEMBL + CIViC + COHORTS</Badge></div><div className="pipeline-steps">{[{title:'Create a case',sub:'Set the research context',done:!!selected},{title:'Import a profile',sub:'MAF, VCF or VCF.GZ',done:!!profileId},{title:'Compare research context',sub:'Evidence and cohort metrics',done:!!result||!!cohortComparison}].map((s,i)=><div className={`pipeline-step ${s.done?'step-done':''}`} key={s.title}><span className="step-circle">{s.done?<Check size={15}/>:i+1}</span><div><strong>{s.title}</strong><small>{s.sub}</small></div>{i<2&&<ChevronRight size={17} className="step-arrow"/>}</div>)}</div>
    {!selected?<div className="panel pipeline-empty"><div className="empty-icon"><Dna size={27}/></div><div><h3>Let’s start with a research case.</h3><p>Create a case or open one above to import a profile.</p></div><Button className="button-outline" onClick={()=>setModal(true)}><Plus size={16}/> Create a case</Button></div>:<div className="pipeline-grid"><UploadPanel onUpload={upload} busy={busy} uploading={uploading}/><div className="panel evaluate-panel"><div className="panel-title"><span className="feature-icon"><Dna size={21}/></span><Badge tone={profileId?'green':'neutral'}>{profileId?'Profile ready':'Awaiting profile'}</Badge></div><h3>Make the connections.</h3><p>Review source-linked evidence and descriptive comparisons to installed public cohorts.</p>{profileLoading?<div className="inline-loading"><LoaderCircle size={16} className="spin"/> Loading profiles…</div>:<label>Mutation profile<select aria-label="Mutation profile" value={profileId} disabled={busy} onChange={e=>chooseProfile(e.target.value)}><option value="">Select an imported profile</option>{profiles.map(p=><option value={p.profileId} key={p.profileId}>{p.mutationCount} mutations · {p.genomeBuild} · {new Date(p.createdAt).toLocaleDateString()}</option>)}</select></label>}<Button onClick={runPipeline} loading={running} disabled={!profileId||uploading}>Run research analysis <ArrowRight size={17}/></Button><div className="queue-status"><Clock3 size={15}/> {job?'Analysis status · '+job.status.toLowerCase():'Comparisons use imported reference cohorts when available'}</div><small>Background runs require the analysis worker. Cohort comparisons are not diagnostic.</small>{job&&<JobResult job={job} onCancel={cancelRun}/>}</div></div>}</section>
    <EvidenceBoard key={profileId||'none'} result={result}/>{job&&!['QUEUED','RUNNING'].includes(job.status)&&<CohortComparison result={cohortComparison} moduleState={job.modules?.find(module=>module.moduleId==='cohortComparison')}/>}</>}
    <footer className="workspace-footer"><span>helix. <span>For research exploration.</span></span><span>Grounded in evidence. Open to questions.</span></footer></main></div>{modal&&<CaseModal onClose={()=>setModal(false)} onCreated={created}/>}</div>;
}
function Stat({icon:Icon,label,value,sub}) { return <div className="stat-card"><div><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><p>{sub}</p></div>; }
function UploadPanel({onUpload,busy,uploading}) {
  const [file,setFile]=useState(null),[copyNumberFile,setCopyNumberFile]=useState(null),[metadataFile,setMetadataFile]=useState(null),[build,setBuild]=useState('GRCh38'),[sample,setSample]=useState(''),[error,setError]=useState(''),[drag,setDrag]=useState(false);
  const input=useRef(null);
  function select(f){if(!f)return;if(!/\.(maf|vcf|vcf\.gz)$/i.test(f.name)){setError('Choose a .maf, .vcf or .vcf.gz mutation file.');return;}if(f.size>32*1024*1024){setError('Choose a file smaller than 32 MiB.');return;}setError('');setFile(f);}
  function selectCopyNumber(f){if(!f)return;if(!/\.(csv|tsv)$/i.test(f.name)){setError('Choose a .csv or .tsv copy-number file.');return;}if(f.size>32*1024*1024){setError('Choose a copy-number file smaller than 32 MiB.');return;}setError('');setCopyNumberFile(f);}
  function selectMetadata(f){if(!f)return;if(!/\.json$/i.test(f.name)){setError('Choose a .json clonal metadata file.');return;}if(f.size>32*1024){setError('Choose a clonal metadata file smaller than 32 KiB.');return;}setError('');setMetadataFile(f);}
  return <div className="panel upload-panel"><div className="panel-title"><h3>Bring your data.</h3><FileUp size={19}/></div><p>Start with a permitted mutation profile.</p><div role="button" tabIndex={busy?-1:0} aria-disabled={busy} className={`dropzone ${drag?'dragging':''}`} onClick={()=>!busy&&input.current.click()} onKeyDown={e=>{if(!busy&&['Enter',' '].includes(e.key)){e.preventDefault();input.current.click();}}} onDragOver={e=>{e.preventDefault();if(!busy)setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);if(!busy)select(e.dataTransfer.files[0]);}}><UploadCloud size={28}/><strong>{file?file.name:'Drop a mutation file here'}</strong><span>{file?`${(file.size/1024).toFixed(1)} KB · Click to change`:'or click to browse your files'}</span><small>MAF · VCF · VCF.GZ / up to 32 MiB</small></div><input ref={input} aria-label="Mutation file" type="file" accept=".maf,.vcf,.gz" hidden onChange={e=>select(e.target.files[0])}/><div className="upload-options"><label>Reference genome<select value={build} disabled={busy} onChange={e=>setBuild(e.target.value)}><option>GRCh38</option><option>GRCh37</option></select></label><label>Sample ID <span>(if multiple)</span><input value={sample} disabled={busy} onChange={e=>setSample(e.target.value)} placeholder="Optional"/></label></div><div className="upload-options"><label>Copy-number segments <span>(optional CSV/TSV)</span><input aria-label="Copy-number segments file" type="file" accept=".csv,.tsv" disabled={busy} onChange={e=>selectCopyNumber(e.target.files[0])}/></label><label>Clonal sample metadata <span>(optional JSON)</span><input aria-label="Clonal metadata file" type="file" accept=".json" disabled={busy} onChange={e=>selectMetadata(e.target.files[0])}/></label></div>{error&&<p className="field-error" role="alert">{error}</p>}<Button className="button-outline" disabled={!file||busy} loading={uploading} onClick={()=>onUpload(file,build,sample,copyNumberFile,metadataFile)}>Import profile <ArrowRight size={16}/></Button></div>;
}
function CaseModal({onClose,onCreated}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState(null); const dialog=useRef(null);
  useEffect(()=>{dialog.current.showModal();const d=dialog.current;return()=>d.close();},[]);
  async function submit(e){e.preventDefault();setBusy(true);setError(null);const values=Object.fromEntries(new FormData(e.currentTarget));try{onCreated(await api('/cases',{method:'POST',body:{...values,cancerType:values.cancerType||null,researchNotes:values.researchNotes||null}}));}catch(err){setError(err);setBusy(false);}}
  return <dialog className="case-modal" ref={dialog} onCancel={e=>{if(busy)e.preventDefault();else onClose();}}><div className="modal-top"><span className="empty-icon"><FolderOpen size={23}/></span><button className="icon-button" onClick={onClose} disabled={busy} aria-label="Close dialog"><X size={20}/></button></div><h2>A new starting point.</h2><p>Create a case to organize your profiles and findings.</p><ErrorNotice error={error}/><form onSubmit={submit}><label>Case label<input name="displayLabel" placeholder="e.g. Lung research cohort · 001" required maxLength={120} autoFocus/></label><label>Cancer context<input name="cancerType" placeholder="e.g. lung adenocarcinoma" maxLength={120}/></label><label>Research notes <span>(optional)</span><textarea name="researchNotes" placeholder="A little context for your team…" maxLength={2000}/></label><div className="modal-actions"><Button type="button" className="button-outline" onClick={onClose} disabled={busy}>Cancel</Button><Button loading={busy}>Create case <ArrowRight size={16}/></Button></div></form></dialog>;
}
function JobResult({job,onCancel}) {
  const [saved,setSaved]=useState(null),[error,setError]=useState(null);
  const failure=analysisFailure(job);
  async function load(){try{setSaved(await api(`/analyses/${job.analysisId}/results/clinicalEvidence`));}catch(e){setError(e);}}
  return <div className="job-result"><Badge tone={job.status==='COMPLETED'?'green':job.status==='FAILED'?'red':'amber'}>{job.status.toLowerCase()}</Badge>{['QUEUED','RUNNING'].includes(job.status)&&<p>{job.status==='QUEUED'?'Waiting for a worker. Start npm run worker on the server.':'Research analyses are running.'}</p>}{job.status==='PARTIALLY_COMPLETED'&&<p>Some requested research modules were unavailable. Review each module state and its reason below.</p>}{['QUEUED','RUNNING'].includes(job.status)&&<button onClick={onCancel}>Cancel analysis</button>}{['COMPLETED','PARTIALLY_COMPLETED'].includes(job.status)&&<button onClick={load}>Load saved evidence</button>}{job.status==='FAILED'&&<div role="alert"><p><strong>{failure.code}</strong></p><p>{failure.message}</p><small>Analysis ID: {job.analysisId}</small></div>}{saved&&<p>{saved.result.data.length} context-matched records saved. {saved.result.data[0]&&<SourceLink href={saved.result.data[0].sourceUrl}>First source</SourceLink>}</p>}<ErrorNotice error={error}/></div>;
}
function Sources(){return <div className="sources-grid">{[{name:'CIViC',label:'Clinical evidence',text:'Curated molecular-profile findings, therapies, evidence levels, and original publications. Integrated into your clinical pipeline.',url:'https://civicdb.org',status:'Pipeline integration'},{name:'Ensembl',label:'Variant annotation',text:'Gene, transcript, and protein-change enrichment for mutation records with missing annotations.',url:'https://www.ensembl.org',status:'Pipeline integration'},{name:'Reactome',label:'Biological pathways',text:'Pathway memberships and biological context through the reference API. Pathway disruption scoring is a separate analytical module.',url:'https://reactome.org',status:'Reference API available'},{name:'STRING',label:'Protein interactions',text:'Interaction networks for biological exploration. An interaction is not evidence of a clinical treatment response.',url:'https://string-db.org',status:'Reference API available'}].map(s=><article className="panel source-card" key={s.name}><Database size={24}/><Badge tone="green">{s.status}</Badge><h2>{s.name}</h2><strong>{s.label}</strong><p>{s.text}</p><SourceLink href={s.url}>Visit reference source</SourceLink></article>)}</div>;}
