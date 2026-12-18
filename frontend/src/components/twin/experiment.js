export function candidates(data){
  const rows=new Map()
  for(const e of data.evidence??[])for(const id of e.therapyIds??[]){
    const entry=rows.get(id)??{id,evidence:[],kind:'Evidence linked'}
    entry.evidence.push(e);rows.set(id,entry)
  }
  for(const r of data.resistance?.relationships??[]){
    if(!rows.has(r.drugId))rows.set(r.drugId,{id:r.drugId,evidence:[],kind:'Analysis response'})
  }
  return [...rows.values()]
}
export function compile(nodes,edges,clones,duration,growth,kills){
  if(!Number.isInteger(duration)||duration<1||duration>3650)throw Error('Duration must be 1–3650 days.')
  const byId=new Map(nodes.map(n=>[n.id,n]))
  const seen=new Set(),visiting=new Set()
  function visit(id){
    if(visiting.has(id))throw Error('Circular graph. Remove the loop.')
    if(seen.has(id))return
    if(!byId.has(id))throw Error('Unknown node connection.')
    visiting.add(id)
    edges.filter(e=>e.source===id).forEach(e=>visit(e.target))
    visiting.delete(id);seen.add(id)
  }
  nodes.forEach(n=>visit(n.id))
  const drugs=nodes.filter(n=>n.data.kind==='drug')
  if(!drugs.length)throw Error('Add at least one drug.')
  const incoming=id=>edges.filter(e=>e.target===id).map(e=>e.source)
  if(!incoming('output').includes('plan')||!incoming('plan').includes('tumor'))throw Error('Connect tumor and treatment plan to simulation output.')
  const phase=[]
  drugs.forEach(n=>{
    if(!incoming('plan').includes(n.id))throw Error('Connect every drug to the treatment plan.')
    if(edges.some(e=>e.source===n.id&&e.target!=='plan'))throw Error('Drugs must connect to the treatment plan.')
    const {drug,start,end}=n.data
    if(!drug||!Number.isFinite(start)||!Number.isFinite(end)||start<0||start>=end||end>duration)throw Error('Each drug needs a valid interval within the duration.')
    if(phase.some(p=>p.drugId===drug&&start<p.endTime&&end>p.startTime))throw Error('Duplicate drug in an overlapping phase.')
    phase.push({drugId:drug,startTime:start,endTime:end,exposure:null,exposureUnit:null})
  })
  if(edges.some(e=>!(e.source==='tumor'&&e.target==='plan')&&!(e.source==='plan'&&e.target==='output')&&!drugs.some(n=>n.id===e.source&&e.target==='plan')))throw Error('Unsupported connection.')
  const rates={}
  const number=(v,signed)=>{
    if(v===''||v==null||!Number.isFinite(Number(v))||Number(v)>10||Number(v)<(signed?-10:0))throw Error('Supply explicit numeric rates for every clone (per day, maximum 10).')
    return Number(v)
  }
  const g=Object.fromEntries(clones.map(c=>[c.cloneId,number(growth[c.cloneId],true)]))
  for(const p of phase)rates[p.drugId]=Object.fromEntries(clones.map(c=>[c.cloneId,number(kills[p.drugId]?.[c.cloneId],false)]))
  return {timeUnit:'days',timePoints:Array.from({length:duration+1},(_,i)=>i),
    exclusivePopulationFractions:Object.fromEntries(clones.map(c=>[c.cloneId,c.exclusivePopulationFraction])),
    hypotheticalTherapySchedule:phase,scenarioConfiguration:{parameterProvenance:'hypothetical',netGrowthRatesPerDay:g,drugKillRatesPerDay:rates}}
}
export function response(amount,control,initial,time){
  if(!time)return {color:'#EF4444',label:'Active baseline'}
  if(control==null||control<=0)return {color:'#64748B',label:'Unknown'}
  const ratio=amount/control
  if(ratio<=.5)return {color:'#2273c5',label:'Modeled response (≤50% of control)'}
  if(ratio<=.9)return {color:'#F59E0B',label:'Partial response (≤90% of control)'}
  return {color:'#EF4444',label:amount>initial?'Persistent / growing':'No demonstrated response'}
}
