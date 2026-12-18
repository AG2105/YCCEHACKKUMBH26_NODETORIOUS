import {useMemo,useState} from 'react'
import {ReactFlow,Background,Controls,Handle,Position,useNodesState,useEdgesState,addEdge} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {candidates,compile} from './experiment'

function Node({data}){
 return <div style={{padding:12,background:'#172c3b',border:'1px solid #71b8c9',borderRadius:8,minWidth:160,color:'white'}}>
 <Handle type="target" position={Position.Left}/><strong>{data.label}</strong><small style={{display:'block'}}>{data.kind==='drug'?data.start+'–'+data.end+' days':'Hypothetical additive loss'}</small><Handle type="source" position={Position.Right}/></div>
}
const nodeTypes={lab:Node}
const initial=[{id:'tumor',position:{x:0,y:25},data:{kind:'tumor',label:'Tumor populations'}},
 {id:'plan',position:{x:290,y:120},data:{kind:'plan',label:'Treatment combination / sequence'}},
 {id:'output',position:{x:600,y:120},data:{kind:'output',label:'3D simulation output'}}].map(n=>({...n,type:'lab',deletable:false}))
const links=[{id:'tumor-plan',source:'tumor',target:'plan'},{id:'plan-output',source:'plan',target:'output'}]
export default function Whiteboard({data,demo,run,busy,onDirty}){
 const library=useMemo(()=>demo?Object.keys(Object.values(data.scenarios)[0]?.scenarioConfiguration.drugKillRatesPerDay??{}).map(id=>({id,evidence:[],kind:'Synthetic hypothetical'})):candidates(data),[data,demo])
 const [query,search]=useState('')
 const [nodes,setNodes,onNodes]=useNodesState(initial),[edges,setEdges,onEdges]=useEdgesState(links)
 const [selected,select]=useState(null),[duration,setDuration]=useState(42)
 const [growth,setGrowth]=useState({}),[kills,setKills]=useState({})
 const [label,setLabel]=useState('Experiment 1')
 const [stale,dirty]=useState(false),[error,setError]=useState('')
 const node=nodes.find(n=>n.id===selected&&n.data.kind==='drug')
 function change(){dirty(true);onDirty()}
 function add(id){
  if(!library.some(d=>d.id===id))return
  const key='drug-'+globalThis.crypto.randomUUID()
  setNodes(n=>[...n,{id:key,type:'lab',position:{x:40,y:130+(n.length-3)*95},data:{kind:'drug',drug:id,label:id,start:0,end:duration}}])
  setEdges(e=>[...e,{id:key+'-plan',source:key,target:'plan'}]);select(key);change()
 }
 function update(k,v){setNodes(ns=>ns.map(n=>n.id===selected?{...n,data:{...n.data,[k]:v}}:n));change()}
 let config,reason
 try{config=compile(nodes,edges,data.clones,duration,growth,kills)}catch(e){reason=e.message}
 async function execute(){
  setError('')
  try{await run(label,config);dirty(false)}catch(e){setError(e.message)}
 }
 return <details open className="tt-plan"><summary>Drug experimentation whiteboard</summary>
 <p>Hypothetical additive per-day loss. No verified combination-response evidence available. This experiment uses documented hypothetical modeling assumptions. Clinical safety is not evaluated.</p>
 <div className="wb-layout"><aside>
 <label>Search drugs<input value={query} onChange={e=>search(e.target.value)}/></label>
 {library.filter(d=>d.id.toLowerCase().includes(query.toLowerCase())).map(d=><article draggable key={d.id}
 onDragStart={e=>e.dataTransfer.setData('application/drug',d.id)}>
 <b>{d.id}</b><p>{d.kind} · Target / mechanism unavailable</p>
 {d.evidence.map(e=><p key={e.evidenceId}>{e.sourceDatabase} · {e.originalEvidenceLevel||'Level unavailable'} · {e.summary}</p>)}
 <button onClick={()=>add(d.id)}>Add {d.id}</button></article>)}
 {!library.length&&<p>No candidate drugs in this analysis. Run evidence or drug-response analysis first.</p>}
 </aside><div className="wb-canvas" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();add(e.dataTransfer.getData('application/drug'))}}>
 <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView
 onNodesChange={onNodes}
 onEdgesChange={onEdges}
 onConnect={c=>{setEdges(e=>addEdge(c,e));change()}}
 onNodeClick={(_,n)=>{select(n.id);if(n.id==='output')document.querySelector('.tt-stage')?.scrollIntoView({behavior:'smooth'})}}>
 <Background color="#35566b" gap={20}/><Controls/></ReactFlow>
 <div className="wb-zone" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.stopPropagation();e.preventDefault();add(e.dataTransfer.getData('application/drug'))}}>Drop drugs here to combine · or use Add</div></div></div>
 <div className="tt-row">
 <label>Name<input value={label} onChange={e=>{setLabel(e.target.value);change()}}/></label>
 <label>Duration<input type="number" min="1" max="3650" value={duration} onChange={e=>{setDuration(+e.target.value);change()}}/></label>
 <button onClick={()=>{setNodes(initial);setEdges(links);change()}}>Reset experiment</button>
 </div>
 {node&&<div className="tt-row"><strong>{node.data.drug}</strong>
 <label>Replace<select value={node.data.drug} onChange={e=>{update('drug',e.target.value);update('label',e.target.value)}}>{library.map(d=><option key={d.id}>{d.id}</option>)}</select></label>
 {['start','end'].map(k=><label key={k}>{k}<input type="number" value={node.data[k]} onChange={e=>update(k,+e.target.value)}/></label>)}
 <button onClick={()=>{setNodes(n=>n.filter(n=>n.id!==selected));setEdges(es=>es.filter(e=>e.source!==selected&&e.target!==selected));change()}}>Remove drug</button></div>}
 <p>Simultaneous drugs share an interval. Change start/end for sequential therapy or rotation. Required rates remain caller-supplied hypotheses.</p>
 {data.clones.map(c=><div className="tt-row" key={c.cloneId}>{c.cloneId}
 <label>Growth<input aria-label={'Growth '+c.cloneId} type="number" step="any" value={growth[c.cloneId]??''} onChange={e=>{setGrowth(g=>({...g,[c.cloneId]:e.target.value}));change()}}/></label>
 {[...new Set(nodes.filter(n=>n.data.kind==='drug').map(n=>n.data.drug))].map(d=><label key={d}>{d} kill<input type="number" step="any" value={kills[d]?.[c.cloneId]??''}
 onChange={e=>{setKills(k=>({...k,[d]:{...k[d],[c.cloneId]:e.target.value}}));change()}}/></label>)}</div>)}
 <p>{reason||'Valid hypothetical experiment'} {stale&&'· Previous results belong to an earlier configuration.'}</p>
 <button disabled={!config||busy||!label} onClick={execute}>{busy?'Simulating…':'Run Simulation Again'}</button>
 {demo&&<p>Synthetic runs require the existing Python clonal service on port 8002. Saved scenarios remain available offline.</p>}
 {error&&<p role="alert">{error}</p>}
 </details>
}
