import {useMemo,useState} from 'react'
import {ReactFlow,Background,Controls,Handle,Position,useNodesState,useEdgesState,addEdge} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {candidates,compile,DEFAULT_HYPOTHETICAL_GROWTH,suggestCloneKillRate} from './experiment'

function Node({data}){
 return <div style={{padding:12,background:'#fff',border:'1px solid #93c5f5',borderRadius:8,minWidth:160,color:'#183c61'}}>
 <Handle type="target" position={Position.Left}/><strong>{data.label}</strong><small style={{display:'block'}}>{data.kind==='drug'?data.start+'–'+data.end+' days':'Hypothetical additive loss'}</small><Handle type="source" position={Position.Right}/></div>
}
const nodeTypes={lab:Node}
const initial=[{id:'tumor',position:{x:0,y:25},data:{kind:'tumor',label:'Tumor populations'}},
 {id:'plan',position:{x:290,y:120},data:{kind:'plan',label:'Treatment combination / sequence'}},
 {id:'output',position:{x:600,y:120},data:{kind:'output',label:'3D simulation output'}}].map(n=>({...n,type:'lab',deletable:false}))
const links=[{id:'tumor-plan',source:'tumor',target:'plan'},{id:'plan-output',source:'plan',target:'output'}]
const DEFAULT_GROWTH=String(DEFAULT_HYPOTHETICAL_GROWTH)
function nextExperimentName(preferred,scenarios={}){
 const base=(preferred||'Experiment 1').trim()||'Experiment 1'
 if(!(base in scenarios))return base
 const stem=base.replace(/\s+\d+$/,'')
 let n=2
 while(`${stem} ${n}` in scenarios)n+=1
 return `${stem} ${n}`
}
function nextSlotForDrug(nodes,drugId,duration){
 const same=nodes.filter(n=>n.data.kind==='drug'&&n.data.drug===drugId)
 if(!same.length)return {start:0,end:duration,splitId:null}
 const last=same.reduce((a,b)=>(b.data.end>a.data.end?b:a),same[0])
 if(last.data.end<duration)return {start:last.data.end,end:duration,splitId:null}
 if(last.data.end-last.data.start>=2){
  const mid=Math.floor((last.data.start+last.data.end)/2)
  return {start:mid,end:last.data.end,splitId:last.id,splitEnd:mid}
 }
 return {start:0,end:duration,splitId:null}
}
export default function Whiteboard({data,demo,run,busy,scenarios={},onDirty}){
 const library=useMemo(()=>demo?Object.keys(Object.values(data.scenarios)[0]?.scenarioConfiguration.drugKillRatesPerDay??{}).map(id=>({id,name:id.replace(/^(?:civic:therapy:|drug:)/i,''),evidence:[],targets:[],diseases:[],bestLevel:null,evidenceCount:0,directlyApplicable:false,summary:'',kind:'Synthetic hypothetical'})):candidates(data),[data,demo])
 const mutationsById=useMemo(()=>new Map((data.mutations??[]).map(m=>[m.mutationId,m])),[data.mutations])
 const demoKills=useMemo(()=>demo?Object.values(data.scenarios)[0]?.scenarioConfiguration?.drugKillRatesPerDay??{}:{},[demo,data.scenarios])
 const nameOf=useMemo(()=>id=>library.find(d=>d.id===id)?.name||id.replace(/^(?:civic:therapy:|drug:)/i,''),[library])
 const [query,search]=useState('')
 const [contextFilter,setContextFilter]=useState('all')
 const [nodes,setNodes,onNodes]=useNodesState(initial),[edges,setEdges,onEdges]=useEdgesState(links)
 const [selected,select]=useState(null),[duration,setDuration]=useState(42)
 const [growth,setGrowth]=useState({}),[kills,setKills]=useState({})
 const [label,setLabel]=useState('Experiment 1')
 const [stale,dirty]=useState(false),[error,setError]=useState('')
 const node=nodes.find(n=>n.id===selected&&n.data.kind==='drug')
 const hasMatched=library.some(d=>d.directlyApplicable)
 const filtered=useMemo(()=>{
  const q=query.trim().toLowerCase()
  return library.filter(d=>{
   if(contextFilter==='matched'&&!d.directlyApplicable) return false
   if(!q) return true
   return [d.name,d.id,...(d.targets??[]),...(d.diseases??[])].join(' ').toLowerCase().includes(q)
  })
 },[library,query,contextFilter])
 const activeDrugs=[...new Set(nodes.filter(n=>n.data.kind==='drug').map(n=>n.data.drug))]
 function change(){dirty(true);onDirty()}
 function suggestFor(drugId,clone){
  if(demo && demoKills[drugId]?.[clone.cloneId]!=null){
   return {rate:String(demoKills[drugId][clone.cloneId]),rationale:'Synthetic default'}
  }
  const drug=library.find(d=>d.id===drugId)
  return suggestCloneKillRate(drug,clone,mutationsById)
 }
 function fillDefaults(targetDrugs=activeDrugs,overwrite=false){
  setGrowth(g=>{
   const next={...g}
   for(const c of data.clones)if(overwrite||next[c.cloneId]===''||next[c.cloneId]==null)next[c.cloneId]=DEFAULT_GROWTH
   return next
  })
  setKills(k=>{
   const next={...k}
   for(const drugId of targetDrugs){
    const row={...(next[drugId]??{})}
    for(const c of data.clones){
     if(overwrite||row[c.cloneId]===''||row[c.cloneId]==null){
      row[c.cloneId]=suggestFor(drugId,c).rate
     }
    }
    next[drugId]=row
   }
   return next
  })
 }
 function cloneNetSummary(cloneId){
  const g=Number(growth[cloneId])
  if(growth[cloneId]===''||growth[cloneId]==null||!Number.isFinite(g))return null
  let totalKill=0
  for(const d of activeDrugs){
   const v=Number(kills[d]?.[cloneId])
   if(kills[d]?.[cloneId]===''||kills[d]?.[cloneId]==null||!Number.isFinite(v))return null
   totalKill+=v
  }
  return g-totalKill
 }
 function add(id){
  const item=library.find(d=>d.id===id)
  if(!item)return
  const key='drug-'+globalThis.crypto.randomUUID()
  const slot=nextSlotForDrug(nodes,id,duration)
  setNodes(n=>{
   const base=slot.splitId?n.map(x=>x.id===slot.splitId?{...x,data:{...x.data,end:slot.splitEnd}}:x):n
   return [...base,{id:key,type:'lab',position:{x:40,y:130+(base.length-3)*95},data:{kind:'drug',drug:id,label:item.name,start:slot.start,end:slot.end}}]
  })
  setEdges(e=>[...e,{id:key+'-plan',source:key,target:'plan'}])
  fillDefaults([...activeDrugs,id])
  select(key);change()
 }
 function update(k,v){setNodes(ns=>ns.map(n=>n.id===selected?{...n,data:{...n.data,[k]:v}}:n));change()}
 let config,reason
 try{config=compile(nodes,edges,data.clones,duration,growth,kills)}catch(e){reason=e.message}
 async function execute(){
  setError('')
  const runLabel=nextExperimentName(label,scenarios)
  try{
   await run(runLabel,config)
   setLabel(nextExperimentName(runLabel,{...scenarios,[runLabel]:true}))
   dirty(false)
  }catch(e){setError(e.message)}
 }
 return <details open className="tt-plan"><summary>Drug experimentation whiteboard · {library.length} {demo?'synthetic':'CIViC-mapped'} candidate{library.length===1?'':'s'}</summary>
 <p>Therapies below are mapped directly from this case&apos;s CIViC evidence report (matched context first, ranked by evidence level). Simulation rates remain caller-supplied hypothetical assumptions; clinical safety is not evaluated.</p>
 <div className="wb-layout"><aside>
 <div className="wb-search-bar">
  <input aria-label="Search drugs" placeholder="Search drug, gene, or cancer…" value={query} onChange={e=>search(e.target.value)}/>
  {!demo&&hasMatched&&<div className="wb-filter-row" role="group" aria-label="Drug evidence filter">
   <button type="button" aria-pressed={contextFilter==='all'} onClick={()=>setContextFilter('all')}>All ({library.length})</button>
   <button type="button" aria-pressed={contextFilter==='matched'} onClick={()=>setContextFilter('matched')}>Matched ({library.filter(d=>d.directlyApplicable).length})</button>
  </div>}
 </div>
 {filtered.slice(0,40).map(d=><article className="wb-drug-card" draggable key={d.id}
  onDragStart={e=>e.dataTransfer.setData('application/drug',d.id)}>
  <div className="wb-drug-head">
   <b>{d.name}</b>
   {d.bestLevel&&<span className={`wb-chip ${d.directlyApplicable?'wb-chip-matched':'wb-chip-cross'}`}>Lvl {d.bestLevel}</span>}
  </div>
  <p className="wb-drug-meta">
   {d.targets?.length?d.targets.slice(0,3).join(', '):d.kind}
   {d.evidenceCount>0?` · ${d.evidenceCount} CIViC record${d.evidenceCount===1?'':'s'}`:''}
   {d.directlyApplicable?' · Matched':d.evidenceCount>0?' · Cross-context':''}
  </p>
  {d.summary&&<p className="wb-drug-summary">{d.summary}</p>}
  <button type="button" onClick={()=>add(d.id)}>+ Add {d.name}</button></article>)}
 {filtered.length>40&&<p className="wb-drug-meta">Showing top 40 of {filtered.length} therapies. Refine search to see more.</p>}
 {!filtered.length&&<p>{library.length?'No drugs match your filter.':'No CIViC-mapped therapies in this analysis. Run clinical evidence first.'}</p>}
 </aside><div className="wb-canvas" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();add(e.dataTransfer.getData('application/drug'))}}>
 <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView
 onNodesChange={onNodes}
 onEdgesChange={onEdges}
 onConnect={c=>{setEdges(e=>addEdge(c,e));change()}}
 onNodeClick={(_,n)=>{select(n.id);if(n.id==='output')document.querySelector('.tt-stage')?.scrollIntoView({behavior:'smooth'})}}>
 <Background color="#bfd3e8" gap={20}/><Controls/></ReactFlow>
 <div className="wb-zone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.stopPropagation();e.preventDefault();add(e.dataTransfer.getData('application/drug'))}}>Drop CIViC therapies here to combine · or click + Add</div></div></div>
 <div className="wb-toolbar">
 <label>Experiment <input value={label} onChange={e=>{setLabel(e.target.value);change()}}/></label>
 <label>Duration (days) <input type="number" min="1" max="3650" value={duration} onChange={e=>{setDuration(+e.target.value);change()}}/></label>
 <button type="button" onClick={()=>{fillDefaults(activeDrugs,true);change()}}>Reset to CIViC defaults</button>
 <button type="button" onClick={()=>{setNodes(initial);setEdges(links);select(null);change()}}>Reset experiment</button>
 </div>
 {node&&<div className="wb-toolbar"><strong>{nameOf(node.data.drug)}</strong>
 <label>Replace <select value={node.data.drug} onChange={e=>{const id=e.target.value;setNodes(ns=>ns.map(n=>n.id===selected?{...n,data:{...n.data,drug:id,label:nameOf(id)}}:n));fillDefaults([id]);change()}}>{library.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
 {['start','end'].map(k=><label key={k}>{k==='start'?'Start day':'End day'} <input type="number" value={node.data[k]} onChange={e=>update(k,+e.target.value)}/></label>)}
 <button type="button" onClick={()=>{setNodes(n=>n.filter(n=>n.id!==selected));setEdges(es=>es.filter(e=>e.source!==selected&&e.target!==selected));select(null);change()}}>Remove</button></div>}
 <div className="wb-rates-wrap"><table className="wb-rates-table">
 <thead><tr><th>Clone</th><th>Growth / day</th>{activeDrugs.map(d=><th key={d}>{nameOf(d)} kill / day</th>)}{activeDrugs.length>0&&<th>Net / day (all active)</th>}</tr></thead>
 <tbody>{data.clones.map(c=>{
  const net=cloneNetSummary(c.cloneId)
  return <tr key={c.cloneId}>
  <td><strong>{c.cloneId}</strong></td>
  <td><input aria-label={'Growth '+c.cloneId} type="number" step="any" placeholder={DEFAULT_GROWTH} value={growth[c.cloneId]??''} onChange={e=>{setGrowth(g=>({...g,[c.cloneId]:e.target.value}));change()}}/></td>
  {activeDrugs.map(d=>{
   const hint=suggestFor(d,c)
   return <td key={d}><div className="wb-rate-cell"><input aria-label={`${nameOf(d)} kill ${c.cloneId}`} type="number" step="any" placeholder={hint.rate} value={kills[d]?.[c.cloneId]??''} onChange={e=>{setKills(k=>({...k,[d]:{...k[d],[c.cloneId]:e.target.value}}));change()}}/><small className={`wb-rationale ${hint.rationale.includes('Resistant')?'wb-rat-res':hint.rationale.includes('Sensitive')?'wb-rat-sen':''}`}>{hint.rationale}</small></div></td>
  })}
  {activeDrugs.length>0&&<td className="wb-net-cell">{net===null?'—':<span className={net<-1e-6?'wb-net-down':net>1e-6?'wb-net-up':''}>{net>0?'+':''}{net.toFixed(3)}/d {net<-1e-6?'↓ shrinks':net>1e-6?'↑ grows':'→ flat'}</span>}</td>}
 </tr>})}</tbody></table></div>
 {activeDrugs.length>0&&<p className="wb-rate-note">Illustrative default rates are differentiated per clone from CIViC target/direction overlap (editable hypothetical assumptions, not calibrated clinical pharmacology).</p>}
 <div className="wb-footer">
  <p>{reason||'Ready — illustrative hypothetical rates (editable above). Click Simulate & play to animate.'} {stale&&reason&&'· Previous results belong to an earlier configuration.'}</p>
  <button type="button" disabled={!config||busy||!label.trim()} onClick={execute}>{busy?'Simulating…':'Simulate & play'}</button>
 </div>
 {demo&&<p>Synthetic runs require the existing Python clonal service on port 8002. Saved scenarios remain available offline.</p>}
 {error&&<p role="alert">{error}</p>}
 </details>
}
