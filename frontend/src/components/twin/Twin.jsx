import {useCallback,useEffect,useMemo,useRef,useState,lazy,Suspense} from 'react'
import {useOutletContext,useParams} from 'react-router-dom'
import {useQueryClient} from '@tanstack/react-query'
import {useUserScope} from '../../lib/query/hooks'
import {Vector3} from 'three'
import {Dna,Eye,EyeOff,Maximize,Pause,Play,RotateCcw,Scan,SkipBack,SkipForward,SplitSquareHorizontal} from 'lucide-react'
import {formatBurdenDelta,normalize,sample} from './model'
import {loadLive,submit} from './data'
import Tumor3D from './Tumor3D'
import Whiteboard from './Whiteboard'
import {response} from './experiment'
import Treatment from './Treatment'
import './twin.css'
import './workspace-theme.css'

const Chart=lazy(()=>import('./Chart'))
const pct=x=>x==null?'Unavailable':(100*x).toFixed(1)+'%'
const fmt=x=>x>0&&x<0.001?'<0.001':x.toFixed(3)
const camera=()=>({position:new Vector3(0,0,3.35),target:new Vector3(),leader:'right',take(side){this.leader=side}})
const disclosure='Illustrative 3D representation of inferred tumor populations. Spatial arrangement is simulated, not reconstructed from medical imaging. Treatment trajectories are research simulations and are not clinically validated predictions.'

export default function Twin({demo=false}){
  const {analysisId}=useParams()
  const queryClient=useQueryClient()
  const scope=useUserScope()
  const context=useOutletContext()
  const status=context?.analysis.status
  const profile=context?.analysis.profileId||context?.profile?.profileId
  const [state,set]=useState({})
  const key=demo?'demo':analysisId+':'+profile+':'+status
  useEffect(()=>{
    const ctrl=new AbortController()
    if(!demo&&(!profile||['QUEUED','RUNNING'].includes(status)))return
    const task=demo?import('./demo.json').then(m=>m.default):queryClient.fetchQuery({queryKey:['analysis',scope,analysisId,'twin-data',profile],queryFn:({signal})=>loadLive(analysisId,profile,signal),staleTime:Infinity,gcTime:5*60_000,retry:false})
    task.then(data=>{if(!ctrl.signal.aborted)set({key,data})}).catch(e=>{if(!ctrl.signal.aborted)set({key,error:e.message})})
    return ()=>ctrl.abort()
  },[demo,analysisId,profile,status,key,queryClient,scope])
  if(state.key!==key||state.error)return <div className="tt">{state.error||'Waiting for analysis results…'} {!demo&&<p>Use the data source selector above to explore the labeled synthetic example.</p>}</div>
  return <Dashboard key={key} {...{demo,analysisId,status}} data={state.data}/>
}
function Dashboard({data,demo,analysisId,status}){
  const [scenarios,store]=useState(data.scenarios)
  const [name,setName]=useState(Object.keys(scenarios)[0])
  const [compare,setCompare]=useState('')
  const [day,seek]=useState(0)
  const [playing,play]=useState(false)
  const [speed,setSpeed]=useState(1)
  const [selected,choose]=useState(null)
  const [hidden,hide]=useState([])
  const [auto,rotate]=useState(false)
  const [slice,cut]=useState(false)
  const [fov,angle]=useState(40)
  const [manual,quality]=useState(0)
  const [slow,reduce]=useState(false)
  const budget=manual||(slow?800:window.innerWidth<700?1200:2800)
  const [reset,restart]=useState(0)
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [mode,setMode]=useState('Treatment Response')
  const [controls,saveControl]=useState({})
  const [stale,setStale]=useState(false)
  const root=useRef(),sync=useRef(camera()),request=useRef()
  const model=useMemo(()=>normalize(data.clones,scenarios[name]),[data,name,scenarios])
  const before=useMemo(()=>compare&&compare!=='@initial'?normalize(data.clones,scenarios[compare]):model,[data,scenarios,compare,model])
  const frame=sample(model,day)
  const prior=sample(before,!compare||compare==='@initial'?0:day)
  const end=Math.min(model.end,compare&&compare!=='@initial'?before.end:model.end)
  const delta=prior.total?(frame.total/prior.total-1)*100:null
  const stopAt=useCallback(t=>{play(false);seek(t)},[])
  useEffect(()=>()=>request.current?.abort(),[])
  useEffect(()=>{
    if(!playing)return
    let last=performance.now()
    const timer=setInterval(()=>{
      const now=performance.now(),step=(now-last)*speed*end/18000
      last=now
      seek(t=>Math.min(end,t+step))
    },40)
    return ()=>clearInterval(timer)
  },[playing,speed,end])
  useEffect(()=>{
    if(playing&&day>=end){const token=requestAnimationFrame(()=>play(false));return ()=>cancelAnimationFrame(token)}
  },[playing,day,end])
  function change(n){setName(n);stopAt(0);setCompare('');fail('')}
  async function run(label,config){
    if(!label||label in scenarios||label==='@initial')throw Error('Choose a new scenario name.')
    wait(true);fail('');play(false)
    request.current=new AbortController()
    const active=request.current
    try{
      const execute=async configuration=>{
        if(!demo)return submit(analysisId,configuration,active.signal)
        const {exclusivePopulationFractions,...params}=configuration
        const payload={schemaVersion:'1.0.0',analysisId:'synthetic',
          clonalResult:{schemaVersion:'1.0.0',analysisId:'synthetic',
            clones:data.clones.map(c=>({...c,confidence:null,classification:'UNRESOLVED'})),
            reconstructionConfidence:null,alternativeTrees:[],assumptions:['SYNTHETIC'],warnings:[]},
          resistanceResult:{schemaVersion:'1.0.0',analysisId:'synthetic',relationships:[],
            modelVersion:'synthetic',assumptions:['SYNTHETIC'],warnings:[]},...params,researchOnly:true}
        void exclusivePopulationFractions
        const response=await fetch('/twin-engine/simulation/run',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(payload),signal:active.signal})
        if(!response.ok)throw Error('Synthetic engine unavailable or rejected the request. Start the clonal service on port 8002.')
        return response.json()
      }
      const result=await execute(config)
      const control=await execute({...config,hypotheticalTherapySchedule:[],
        scenarioConfiguration:{...config.scenarioConfiguration,drugKillRatesPerDay:{}}})
      if(active.signal.aborted)throw Error('Experiment changed. Rerun the current graph.')
      normalize(data.clones,control)
      saveControl(s=>({...s,[label]:control}))
      setStale(false)
      normalize(data.clones,result)
      store(s=>({...s,[label]:result,[label+' / untreated']:control}));change(label);play(true)
      document.querySelector('.tt-stage')?.scrollIntoView({behavior:'smooth',block:'center'})
    }catch(e){fail(e.message);throw e}finally{wait(false)}
  }
  function resetView(){sync.current=camera();restart(n=>n+1);angle(40);rotate(false)}
  const extent=Math.max(1,Math.cbrt(Math.max(...model.totals)/model.initial),
    compare ? Math.cbrt(Math.max(...before.totals)/before.initial) : 1)
  const untreated=controls[name]||scenarios.Untreated
  const controlModel=useMemo(()=>untreated?normalize(data.clones,untreated):null,[untreated,data])
  const controlFrame=controlModel&&controlModel.end>=day?sample(controlModel,day):null
  const responseRows=model.rows.map((c,i)=>({...c,...response(frame.amounts[i],controlFrame?.amounts[i],c.values[0],day)}))
  const displayModel=mode==='Treatment Response'?{...model,rows:responseRows}:model
  const props={extent,reduce,sync,auto,fov,budget,selected,choose,hidden,slice}
  const index=model.rows.findIndex(c=>c.cloneId===selected)
  const clone=model.rows[index]
  const step=dir=>stopAt(dir>0?Math.min(end,model.times.find(t=>t>day)??end):model.times.findLast(t=>t<day)??0)
  const options=Object.keys(scenarios)
  return <main className="tt" ref={root}>
    <header className="tt-row"><Dna size={30} color="#298ff0"/><div className="tt-grow">
      <small>{demo?'SYNTHETIC DEMO':'LIVE ANALYSIS'} · {data.sample} · {status||'Ready'}</small>
      <h1>Interactive Tumor Digital Twin</h1></div>
      <select aria-label="Scenario" value={name} onChange={e=>change(e.target.value)}>{options.map(n=><option key={n}>{n}</option>)}</select>
      <button title="Compare" aria-pressed={!!compare} onClick={()=>{sync.current.leader='right';setCompare(compare?'':'@initial')}}><SplitSquareHorizontal size={16}/> Compare</button>
      <button title="Fullscreen" onClick={()=>document.fullscreenElement?document.exitFullscreen():root.current.requestFullscreen().catch(()=>fail('Fullscreen unavailable'))}><Maximize size={17}/></button>
    </header>
    <p className="tt-notice">{disclosure} Blue indicates modeled reduction relative to control. It does not indicate healthy cells.</p>
    {data.derivedFromCcf && <p className="tt-notice" role="status"><strong>Illustrative linear-nested fractions:</strong> Exclusive population fractions were not stored with this run, so subclone shares are shown using a linear-nested decomposition of CCF (not uniquely identifiable from single-sample bulk sequencing).</p>}
    <Whiteboard {...{data,demo,run,busy,scenarios}} onDirty={()=>{request.current?.abort();setStale(true);play(false)}}/>
    {stale&&<p role="status">Experiment edited. The tumor still shows the last completed scenario.</p>}
    <div className="tt-row tt-status-bar"><label>Visualization mode<select value={mode} onChange={e=>setMode(e.target.value)}>
      <option>Treatment Response</option><option>Clone Identity</option></select></label>
      {mode==='Treatment Response'&&<small>Red = active / persistent · Blue = at most 50% of untreated · Amber = at most 90% · Slate = unknown. Resistance unavailable.</small>}
      <span className="tt-burden-chip" aria-live="polite">
        Current / initial <strong>{fmt(frame.total)} / {fmt(model.initial)}</strong> · <strong className={frame.total<model.initial-1e-6?'tt-delta-down':frame.total>model.initial+1e-6?'tt-delta-up':''}>{formatBurdenDelta(frame.total,model.initial)}</strong>
        {controlFrame&&<> · Untreated <strong>{fmt(controlFrame.total)}</strong> ({formatBurdenDelta(frame.total,controlFrame.total)})</>}
      </span></div>
    {end>0&&<div className="tt-row tt-quick-play" role="group" aria-label="Quick simulation playback">
      <button type="button" title="Restart" onClick={()=>stopAt(0)}><RotateCcw size={14}/></button>
      <button type="button" className="tt-play" title={playing?'Pause':'Play'} onClick={()=>{if(day>=end)seek(0);play(!playing)}}>{playing?<><Pause size={15}/> Pause</>:<><Play size={15}/> Play</>}</button>
      <strong>Day {day.toFixed(1)} / {end}</strong>
      <input className="tt-grow" type="range" aria-label="Quick simulation day" min="0" max={end} step="any" value={day} onChange={e=>stopAt(+e.target.value)}/>
      <select aria-label="Quick playback speed" value={speed} onChange={e=>setSpeed(+e.target.value)}>{[.5,1,2,4].map(n=><option key={n} value={n}>{n}×</option>)}</select>
    </div>}
    {!demo&&<Treatment {...{data,run:(...args)=>run(...args).catch(()=>{}),busy}}/>}
    {busy&&<p role="status">Running the scenario in the analysis queue…</p>}
    {error&&<p role="alert">{error}</p>}
    {compare&&<div className="tt-row">Compare against <select aria-label="Reference scenario" value={compare} onChange={e=>{setCompare(e.target.value);stopAt(0)}}>
      <option value="@initial">Initial tumor</option>{options.filter(n=>n!==name&&scenarios[n]).map(n=><option key={n}>{n}</option>)}</select>
      Burden change <b>{delta===null?'Unavailable':delta.toFixed(1)+'%'}</b></div>}
    <div className="tt-grid">
      <aside><h2>Populations <small>{model.rows.length}</small></h2><small>Share of modeled burden</small>
        {model.rows.map((c,i)=>{
          const id=c.cloneId,off=hidden.includes(id)
          return <div className="tt-clone" style={{'--tone':c.color}} key={id}>
            <div className="tt-row"><button className="tt-grow" onClick={()=>choose(id)} aria-pressed={id===selected}><i/>{id}<b>{pct(frame.shares[i])}</b></button>
            <button title={(off?'Show ':'Hide ')+id} onClick={()=>hide(off?hidden.filter(k=>k!==id):[...hidden,id])}>{off?<EyeOff size={15}/>:<Eye size={15}/>}</button></div>
            <div className="tt-track"><div style={{width:pct(frame.shares[i])}}/></div>
            <small>{compare
              ? `${fmt(prior.amounts[i])} → ${fmt(frame.amounts[i])} · ${pct(prior.shares[i])} → ${pct(frame.shares[i])}`
              : end>0
                ? `${fmt(c.values[0])} → ${fmt(frame.amounts[i])} (${formatBurdenDelta(frame.amounts[i],c.values[0])})`
                : 'Resistance unknown'}</small>
          </div>
        })}
        <button onClick={()=>{choose(null);hide([])}}>Show all</button>
        <h2>Clonal tree</h2>
        {model.rows.map(c=><div className="tt-edge" key={c.cloneId}>
          {c.parentCloneId?<><button style={{color:model.rows.find(r=>r.cloneId===c.parentCloneId)?.color}} onClick={()=>choose(c.parentCloneId)}>{c.parentCloneId}</button> → </>:<small>No assigned parent </small>}
          <button aria-pressed={selected===c.cloneId} style={{color:c.color}} onClick={()=>choose(c.cloneId)}>{c.cloneId}</button></div>)}
      </aside>
      <div className="tt-stage"><div className="tt-row tt-tools">
        <button title="Reset camera" onClick={resetView}><Scan size={16}/> Reset</button>
        <button aria-pressed={auto} onClick={()=>{sync.current.leader='right';rotate(!auto)}}>Orbit</button>
        <button aria-pressed={slice} onClick={()=>cut(!slice)}>Section</button>
        <label>FOV <input aria-label="Field of view" type="range" min="24" max="75" value={fov} onChange={e=>angle(+e.target.value)}/></label>
        <select aria-label="Cell budget" value={manual} onChange={e=>quality(+e.target.value)}><option value={0}>Auto &middot; {budget} cells</option>{[800,1200,2800,4800].map(n=><option key={n} value={n}>{n} cells</option>)}</select>
      </div>
      <div className="tt-views" key={reset}>
        {compare&&<Tumor3D key="left" {...props} model={before} frame={prior} side="left" label={compare==='@initial'?'Initial':compare}/>}
        <Tumor3D key="right" {...props} model={displayModel} frame={frame} side="right" label={name}/>
      </div>
      <small>Drag to rotate · Scroll or pinch to zoom · Right drag to pan · Representative cells</small></div>
      <aside><h2>Clone inspector</h2>
        {!clone?<><p>Select a cell, population or chart band to inspect its mutations and evidence.</p><h2>Current composition</h2>
        {model.rows.map((c,i)=><button className="tt-summary" key={c.cloneId} style={{color:c.color}} onClick={()=>choose(c.cloneId)}>{c.cloneId} <b>{fmt(frame.amounts[i])}</b></button>)}</>:
        <Inspector key={clone.cloneId} {...{data,clone}} share={frame.shares[index]} isolate={()=>hide(model.rows.filter(c=>c!==clone).map(c=>c.cloneId))}/>}
      </aside>
    </div>
    {end>0?<section className="tt-time">
      <div className="tt-row">
        <button title="Restart" onClick={()=>stopAt(0)}><RotateCcw size={15}/></button>
        <button title="Previous" onClick={()=>step(-1)}><SkipBack size={14}/></button>
        <button className="tt-play" title={playing?'Pause':'Play'} onClick={()=>{if(day>=end)seek(0);play(!playing)}}>{playing?<Pause size={17}/>:<Play size={17}/>}</button>
        <button title="Next" onClick={()=>step(1)}><SkipForward size={14}/></button>
        <strong>Day {day.toFixed(1)} / {end}</strong>
        <input className="tt-grow" type="range" aria-label="Simulation day" min="0" max={end} step="any" value={day} onChange={e=>stopAt(+e.target.value)}/>
        <select aria-label="Playback speed" value={speed} onChange={e=>setSpeed(+e.target.value)}>{[.5,1,2,4].map(n=><option key={n} value={n}>{n}×</option>)}</select>
      </div>
      <div className="tt-row tt-phases">{model.events.length?model.events.map((e,i)=><button key={i} disabled={e.startTime>end} aria-pressed={day>=e.startTime&&day<e.endTime} onClick={()=>stopAt(e.startTime)}>{e.drugId} · {e.startTime}–{e.endTime} d</button>):'No treatment'}</div>
      <Suspense fallback="Loading chart…"><Chart {...{model,day,choose,selected}} seek={stopAt}/></Suspense>
    </section>:<p className="tt-hint">Baseline only (Day 0). Add a CIViC therapy above and click <strong>Simulate &amp; play</strong> to calculate trajectories and animate the tumor.</p>}
    <details><summary>Assumptions & uncertainty</summary>
      {[...new Set([data.clonal,model.result,compare&&before.result].filter(Boolean))].map((r,i)=><div key={i}>
        {r.assumptions?.map(a=><p key={a}>{a}</p>)}{r.warnings?.map((w,j)=><p key={j}>{w.message}</p>)}<p>Uncertainty · {JSON.stringify(r.uncertainty??r.reconstructionConfidence)??'Unavailable'}</p></div>)}</details>
  </main>
}

function Inspector({data,clone,share,isolate}){
  const id=clone.cloneId
  const mutations=useMemo(()=>{
    const lookup=new Map(data.mutations.map(m=>[m.mutationId,m]))
    return clone.mutationIds.map(key=>lookup.get(key)||{mutationId:key})
  },[clone,data])
  const genes=new Set(mutations.map(m=>m.gene).filter(Boolean))
  const paths=data.pathways?.filter(p=>p.mutationContributions?.some(m=>clone.mutationIds.includes(m.mutationId)))
  const rows=data.resistance?.relationships?.filter(r=>r.cloneId===id)
  return <><h3 style={{color:clone.color}}>{clone.name||id}</h3><button onClick={isolate}>Isolate clone</button>
    <p>Parent · {clone.parentCloneId||'Unassigned'}<br/>Current share · {pct(share)}<br/>Initial exclusive · {pct(clone.exclusivePopulationFraction)}<br/>CCF · {pct(clone.cellularPrevalence)}<br/>Assignment confidence · {pct(clone.confidence)}</p>
    <h3>Mutations · {mutations.length}</h3><p>{[...genes].join(', ')||'Genes unavailable'}</p>
    <div className="tt-table"><table><thead><tr><th>Mutation</th><th>VAF</th><th>CN</th></tr></thead><tbody>{mutations.map(m=><tr key={m.mutationId}><td className="tt-mut-cell" style={{color:clone.color}} title={m.mutationId}><strong>{m.gene||'Variant'}</strong>{m.proteinChange?` ${m.proteinChange}`:''}<small>{m.mutationId.replace(/^mutation:/,'').slice(0,10)}</small></td><td className="tt-num">{pct(m.vaf)}</td><td className="tt-num">{m.totalCopyNumber??'—'}</td></tr>)}</tbody></table></div>
    <h3>Pathways</h3>{paths?.map(p=>p.pathwayId).join(', ')||'Unavailable'}
    {data.evidence?.filter(e=>e.molecularProfile?.mutationIds?.some(m=>clone.mutationIds.includes(m))).map(e=>
      <article key={e.evidenceId}>{e.sourceDatabase} &middot; {e.sourceRecordId}<p>{e.summary}</p>{e.evidenceDirection}</article>)}
    <h3>Drug response</h3>Resistance unknown
    {rows?.length?rows.map((r,i)=><article key={i}>{r.drugId} · {r.status}<p>{r.score??'Unavailable'} {r.metricDefinition}</p>
      {r.uncertainty&&<p>{r.uncertainty.method} · {r.uncertainty.lower}–{r.uncertainty.upper}</p>}
      Sources · {r.supportingEvidenceIds?.join(', ')||'Unavailable'}
      {data.evidence?.filter(e=>r.supportingEvidenceIds?.includes(e.evidenceId)).map(e=><p key={e.evidenceId}>{e.sourceDatabase} {e.sourceRecordId} &middot; {e.summary}</p>)}</article>):<p>Evidence unavailable</p>}
  </>
}
