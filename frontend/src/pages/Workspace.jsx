import { useState, useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Activity, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Database, Dna, FileCheck2, FileUp, FolderOpen, LayoutDashboard, LoaderCircle, LogOut, Menu, Plus, RefreshCw, ShieldCheck, UploadCloud, X } from 'lucide-react';
import { api } from '../lib/api';
import { analysisFailure } from '../lib/analysisStatus';
import { Badge, Brand, Button, Empty, ErrorNotice, SourceLink } from '../components/ui';
import EvidenceBoard from '../components/EvidenceBoard';
export default function Workspace({ user, onLogout }) {
  const [cases,setCases] = useState([]),[total,setTotal]=useState(0),[page,setPage]=useState(1),[selected,setSelected]=useState(null),[profiles,setProfiles]=useState([]),[profileId,setProfileId]=useState('');
  const [caseLoading,setCaseLoading]=useState(true),[profileLoading,setProfileLoading]=useState(false),[error,setError]=useState(null),[modal,setModal]=useState(false),[sidebar,setSidebar]=useState(false),[refresh,setRefresh]=useState(0);
  const [result,setResult]=useState(null),[running,setRunning]=useState(false),[uploading,setUploading]=useState(false),[job,setJob]=useState(null),[notice,setNotice]=useState('');
  const epoch=useRef(0);
  const mounted=useRef(true),  pollRef=useRef(null);
  const location=useLocation(), sources=location.pathname.endsWith('/sources'), evidence=location.pathname.endsWith('/evidence');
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
    epoch.current+=1;setSelected(c);setProfiles([]);setProfileId('');setProfileLoading(true);setResult(null);setJob(null);setError(null);setNotice('');clearTimeout(pollRef.current);
  }
  function chooseProfile(id) { epoch.current+=1;setProfileId(id);setResult(null);setJob(null);setNotice('');clearTimeout(pollRef.current); }
  function created(c) { selectCase(c);setModal(false);setRefresh(v=>v+1); }
  async function upload(file,genomeBuild,selectedSample) {
    if(!file||!selected)return;
    setError(null);setUploading(true);setNotice('');
    const form=new FormData();form.append('file',file);form.append('options',JSON.stringify({genomeBuild,...(selectedSample?{selectedSample}:{})}));
    try {
      const data=await api(`/cases/${selected.caseId}/profiles`,{method:'POST',body:form});
      if(!mounted.current)return;
      setProfiles(previous=>[data.profile,...previous.filter(p=>p.profileId!==data.profile.profileId)]);chooseProfile(data.profile.profileId);
      setNotice(data.duplicate?'Existing matching profile selected.':'Mutation profile imported. Ready for clinical evaluation.');
    } catch(e) { if(mounted.current)setError(e); } finally { if(mounted.current)setUploading(false); }
  }
  async function runPipeline() {
    setRunning(true);setError(null);setResult(null);
    setNotice('Starting a background evaluation. The browser will stay responsive while annotations and evidence are retrieved.');
    try {
      const current=await api(`/profiles/${profileId}/analyses`,{method:'POST',body:{modules:['clinicalEvidence'],independentRerun:true}});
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
      if(mounted.current)setRunning(false);
    }catch(e){if(mounted.current && generation === epoch.current){setError(e);setRunning(false);}}
  }
  async function cancelRun() {
    if(!job)return;
    try {await api(`/analyses/${job.analysisId}/cancel`,{method:'POST'});pollJob(job.analysisId);}catch(e){setError(e);}
  }
  const selectedProfile=profiles.find(p=>p.profileId===profileId), busy=running||uploading;
  return <div className="workspace"><aside className={`sidebar ${sidebar?'sidebar-open':''}`}><Brand light/><button className="team-switch" onClick={()=>setNotice('Cases in this workspace are shared with the research team.')}><span className="team-avatar"><Dna size={17}/></span><span>Research workspace<small>MED-03 · Team environment</small></span><ChevronDown size={14}/></button><span className="sidebar-caption">EXPLORE</span><nav><NavLink to="/workspace" end onClick={()=>setSidebar(false)}><LayoutDashboard size={18}/> Overview</NavLink><NavLink to="/workspace/evidence" onClick={()=>setSidebar(false)}><BookOpen size={18}/> Evidence board</NavLink><NavLink to="/workspace/sources" onClick={()=>setSidebar(false)}><Database size={18}/> Reference sources</NavLink></nav><div className="sidebar-bottom"><div className="research-note"><ShieldCheck size={20}/><strong>Research with context.</strong><p>Trace findings to their sources. Keep uncertainty in view.</p></div><a className="sidebar-help" href="https://docs.civicdb.org" target="_blank" rel="noreferrer"><CircleHelp size={17}/> CIViC documentation <ChevronRight size={14}/></a><div className="user-block"><span className="user-avatar">{user.name?.slice(0,1).toUpperCase()}</span><div><strong>{user.name}</strong><span>{user.email}</span></div><button onClick={onLogout} aria-label="Sign out"><LogOut size={17}/></button></div></div></aside>{sidebar&&<button className="sidebar-scrim" aria-label="Close navigation" onClick={()=>setSidebar(false)}/>}
    <div className="workspace-main"><header className="workspace-header"><button className="mobile-menu" aria-label="Open navigation" onClick={()=>setSidebar(true)}><Menu size={20}/></button><div className="breadcrumb">Workspace <ChevronRight size={14}/><strong>{sources?'Reference sources':evidence?'Evidence board':'Overview'}</strong></div><span className="environment-label"><span className="live-dot"/> RESEARCH ENVIRONMENT</span><span className="header-avatar">{user.name?.slice(0,1).toUpperCase()}</span></header><main className="workspace-content"><div className="page-title"><div><div className="eyebrow">A LITTLE MORE CLARITY, EVERY DAY</div><h1>{sources?'Grounded in the science.':evidence?'Follow the evidence.':`Your research, connected.`}</h1><p>{sources?'The reference sources behind your analysis.':evidence?'Explore findings in their original biological and clinical context.':`Welcome back, ${user.name?.split(' ')[0]}. Let’s find the story in your data.`}</p></div>{!sources&&<Button onClick={()=>setModal(true)} disabled={busy}><Plus size={17}/> New case</Button>}</div>
    <ErrorNotice error={error} onDismiss={()=>setError(null)}/>{notice&&<div className="info-notice" role="status">{running?<LoaderCircle size={16} className="spin"/>:<Activity size={16}/>}<span>{notice}</span></div>}
    {sources?<Sources/>:<><div className="dashboard-stats"><Stat icon={FolderOpen} label="ACTIVE RESEARCH CASES" value={total} sub="In the shared workspace"/><Stat icon={FileCheck2} label="SELECTED PROFILE" value={selectedProfile?selectedProfile.mutationCount:'—'} sub={selectedProfile?'Mutations ready for evaluation':'Select a case to get started'}/><Stat icon={BookOpen} label="CONTEXT-MATCHED EVIDENCE" value={result?result.clinicalEvidence.length:'—'} sub={result?'Source-linked records':'Run a clinical evaluation'}/></div>
    {!evidence&&<section className="panel cases-panel"><div className="panel-title"><div><h2>Research cases <span className="count-pill">{total}</span></h2><p>A starting point for every investigation.</p></div><button className="icon-button" onClick={()=>setRefresh(v=>v+1)} disabled={busy} aria-label="Refresh cases"><RefreshCw size={17}/></button></div>{caseLoading?<div className="inline-loading"><LoaderCircle size={18} className="spin"/> Loading research cases…</div>:!cases.length?<Empty icon={FolderOpen} title="A clean slate for your next discovery">Create your first case, then bring in a mutation profile to start exploring.</Empty>:<div className="table-scroll"><table className="case-table"><thead><tr><th>CASE</th><th>CANCER CONTEXT</th><th>CREATED</th><th>STATUS</th><th/></tr></thead><tbody>{cases.map(c=><tr key={c.caseId} className={selected?.caseId===c.caseId?'selected-row':''}><td><button className="case-name" disabled={busy} onClick={()=>selectCase(c)}><span className="case-folder"><FolderOpen size={17}/></span><span>{c.displayLabel}<small>{c.caseId.slice(0,18)}…</small></span></button></td><td>{c.cancerType||'Not specified'}</td><td>{new Date(c.createdAt).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}</td><td><Badge tone="green">Active</Badge></td><td><button className="icon-button" onClick={()=>selectCase(c)} disabled={busy} aria-label={`Open ${c.displayLabel}`}><ArrowRight size={17}/></button></td></tr>)}</tbody></table></div>}{total>8&&<div className="pagination"><span>Page {page} of {Math.ceil(total/8)}</span><button disabled={page===1||busy} onClick={()=>setPage(page-1)}>Previous</button><button disabled={page*8>=total||busy} onClick={()=>setPage(page+1)}>Next</button></div>}</section>}
    {evidence&&!selected&&cases.length>0&&<label className="case-selector">Research case<select value="" onChange={e=>selectCase(cases.find(c=>c.caseId===e.target.value))}><option value="">Select a case to explore</option>{cases.map(c=><option key={c.caseId} value={c.caseId}>{c.displayLabel}</option>)}</select></label>}
    <section className="pipeline-section"><div className="section-title"><div><span className="eyebrow">YOUR NEXT STEP</span><h2>{selected?selected.displayLabel:'Clinical evidence pipeline'}</h2></div><Badge>ENSEMBL + CIViC</Badge></div><div className="pipeline-steps">{[{title:'Create a case',sub:'Set the cancer context',done:!!selected},{title:'Import a profile',sub:'MAF, VCF or VCF.GZ',done:!!profileId},{title:'Connect the evidence',sub:'Annotate and evaluate',done:!!result}].map((s,i)=><div className={`pipeline-step ${s.done?'step-done':''}`} key={s.title}><span className="step-circle">{s.done?<Check size={15}/>:i+1}</span><div><strong>{s.title}</strong><small>{s.sub}</small></div>{i<2&&<ChevronRight size={17} className="step-arrow"/>}</div>)}</div>
    {!selected?<div className="panel pipeline-empty"><div className="empty-icon"><Dna size={27}/></div><div><h3>Let’s start with a research case.</h3><p>Create a case or open one above to import a profile.</p></div><Button className="button-outline" onClick={()=>setModal(true)}><Plus size={16}/> Create a case</Button></div>:<div className="pipeline-grid"><UploadPanel onUpload={upload} busy={busy} uploading={uploading}/><div className="panel evaluate-panel"><div className="panel-title"><span className="feature-icon"><Dna size={21}/></span><Badge tone={profileId?'green':'neutral'}>{profileId?'Profile ready':'Awaiting profile'}</Badge></div><h3>Make the connections.</h3><p>Resolve missing annotations and retrieve the clinical evidence, with its original context.</p>{profileLoading?<div className="inline-loading"><LoaderCircle size={16} className="spin"/> Loading profiles…</div>:<label>Mutation profile<select aria-label="Mutation profile" value={profileId} disabled={busy} onChange={e=>chooseProfile(e.target.value)}><option value="">Select an imported profile</option>{profiles.map(p=><option value={p.profileId} key={p.profileId}>{p.mutationCount} mutations · {p.genomeBuild} · {new Date(p.createdAt).toLocaleDateString()}</option>)}</select></label>}<Button onClick={runPipeline} loading={running} disabled={!profileId||uploading}>Run clinical pipeline <ArrowRight size={17}/></Button><div className="queue-status"><Clock3 size={15}/> {job?'Analysis status · '+job.status.toLowerCase():'Evaluations run in the background and save their results'}</div><small>Background runs require the analysis worker.</small>{job&&<JobResult job={job} onCancel={cancelRun}/>}</div></div>}</section>
    <EvidenceBoard key={profileId||'none'} result={result}/></>}
    <footer className="workspace-footer"><span>helix. <span>For research exploration.</span></span><span>Grounded in evidence. Open to questions.</span></footer></main></div>{modal&&<CaseModal onClose={()=>setModal(false)} onCreated={created}/>}</div>;
}
function Stat({icon:Icon,label,value,sub}) { return <div className="stat-card"><div><span>{label}</span><Icon size={18}/></div><strong>{value}</strong><p>{sub}</p></div>; }
function UploadPanel({onUpload,busy,uploading}) {
  const [file,setFile]=useState(null),[build,setBuild]=useState('GRCh38'),[sample,setSample]=useState(''),[error,setError]=useState(''),[drag,setDrag]=useState(false);
  const input=useRef(null);
  function select(f){if(!f)return;if(!/\.(maf|vcf|vcf\.gz)$/i.test(f.name)){setError('Choose a .maf, .vcf or .vcf.gz mutation file.');return;}if(f.size>32*1024*1024){setError('Choose a file smaller than 32 MiB.');return;}setError('');setFile(f);}
  return <div className="panel upload-panel"><div className="panel-title"><h3>Bring your data.</h3><FileUp size={19}/></div><p>Start with a permitted mutation profile.</p><div role="button" tabIndex={busy?-1:0} aria-disabled={busy} className={`dropzone ${drag?'dragging':''}`} onClick={()=>!busy&&input.current.click()} onKeyDown={e=>{if(!busy&&['Enter',' '].includes(e.key)){e.preventDefault();input.current.click();}}} onDragOver={e=>{e.preventDefault();if(!busy)setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);if(!busy)select(e.dataTransfer.files[0]);}}><UploadCloud size={28}/><strong>{file?file.name:'Drop a mutation file here'}</strong><span>{file?`${(file.size/1024).toFixed(1)} KB · Click to change`:'or click to browse your files'}</span><small>MAF · VCF · VCF.GZ / up to 32 MiB</small></div><input ref={input} type="file" accept=".maf,.vcf,.gz" hidden onChange={e=>select(e.target.files[0])}/><div className="upload-options"><label>Reference genome<select value={build} disabled={busy} onChange={e=>setBuild(e.target.value)}><option>GRCh38</option><option>GRCh37</option></select></label><label>Sample ID <span>(if multiple)</span><input value={sample} disabled={busy} onChange={e=>setSample(e.target.value)} placeholder="Optional"/></label></div>{error&&<p className="field-error" role="alert">{error}</p>}<Button className="button-outline" disabled={!file||busy} loading={uploading} onClick={()=>onUpload(file,build,sample)}>Import profile <ArrowRight size={16}/></Button></div>;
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
  return <div className="job-result"><Badge tone={job.status==='COMPLETED'?'green':job.status==='FAILED'?'red':'amber'}>{job.status.toLowerCase()}</Badge>{['QUEUED','RUNNING'].includes(job.status)&&<p>{job.status==='QUEUED'?'Waiting for a worker. Start npm run worker on the server.':'Clinical analysis is running.'}</p>}{['QUEUED','RUNNING'].includes(job.status)&&<button onClick={onCancel}>Cancel analysis</button>}{job.status==='COMPLETED'&&<button onClick={load}>Load saved evidence</button>}{job.status==='FAILED'&&<div role="alert"><p><strong>{failure.code}</strong></p><p>{failure.message}</p><small>Analysis ID: {job.analysisId}</small></div>}{saved&&<p>{saved.result.data.length} context-matched records saved. {saved.result.data[0]&&<SourceLink href={saved.result.data[0].sourceUrl}>First source</SourceLink>}</p>}<ErrorNotice error={error}/></div>;
}
function Sources(){return <div className="sources-grid">{[{name:'CIViC',label:'Clinical evidence',text:'Curated molecular-profile findings, therapies, evidence levels, and original publications. Integrated into your clinical pipeline.',url:'https://civicdb.org',status:'Pipeline integration'},{name:'Ensembl',label:'Variant annotation',text:'Gene, transcript, and protein-change enrichment for mutation records with missing annotations.',url:'https://www.ensembl.org',status:'Pipeline integration'},{name:'Reactome',label:'Biological pathways',text:'Pathway memberships and biological context through the reference API. Pathway disruption scoring is a separate analytical module.',url:'https://reactome.org',status:'Reference API available'},{name:'STRING',label:'Protein interactions',text:'Interaction networks for biological exploration. An interaction is not evidence of a clinical treatment response.',url:'https://string-db.org',status:'Reference API available'}].map(s=><article className="panel source-card" key={s.name}><Database size={24}/><Badge tone="green">{s.status}</Badge><h2>{s.name}</h2><strong>{s.label}</strong><p>{s.text}</p><SourceLink href={s.url}>Visit reference source</SourceLink></article>)}</div>;}
