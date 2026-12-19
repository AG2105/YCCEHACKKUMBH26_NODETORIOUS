const LEVEL_RANK = { A: 0, B: 1, C: 2, D: 3, E: 4 };

export function candidates(data){
  const rows=new Map()
  const ensure=(id,name)=>{
    if(!rows.has(id)){
      rows.set(id,{
        id,
        name:name||id.replace(/^(?:civic:therapy:|drug:)/i,''),
        kind:'CIViC mapped',
        evidence:[],
        targets:new Set(),
        diseases:new Set(),
        levels:new Set(),
        directlyApplicable:false,
        sourceUrl:null,
      })
    }
    const entry=rows.get(id)
    if(name && entry.name===id.replace(/^(?:civic:therapy:|drug:)/i,'')) entry.name=name
    return entry
  }

  for(const outcome of data.clinicalReport?.results??[]){
    const target=outcome.gene
      ? `${outcome.gene}${outcome.variant?.name ? ` ${outcome.variant.name}` : ''}`
      : null
    const records=[...(outcome.evidence??[]),...(outcome.assertions??[])]
    for(const item of records){
      if(item.publication?.retracted) continue
      const therapies=Array.isArray(item.therapies)?item.therapies:[]
      for(const therapy of therapies){
        if(!therapy?.id && !therapy?.name) continue
        const id=therapy.id ? `civic:therapy:${therapy.id}` : `civic:therapy:${String(therapy.name).toLowerCase().replace(/[^a-z0-9]+/g,'-')}`
        const entry=ensure(id,therapy.name)
        entry.kind=item.match?.directlyApplicable ? 'CIViC context-matched' : 'CIViC cross-context'
        if(item.match?.directlyApplicable) entry.directlyApplicable=true
        if(target) entry.targets.add(target)
        if(item.disease?.displayName||item.disease?.name) entry.diseases.add(item.disease.displayName||item.disease.name)
        if(item.evidenceLevel) entry.levels.add(item.evidenceLevel)
        if(!entry.sourceUrl && item.url) entry.sourceUrl=item.url
        entry.evidence.push({
          evidenceId:`civic:${item.id}`,
          sourceDatabase:'CIViC',
          mutationIds:outcome.mutationId?[outcome.mutationId]:[],
          gene:outcome.gene||null,
          originalEvidenceLevel:item.evidenceLevel||null,
          evidenceDirection:item.evidenceDirection||item.assertionDirection||null,
          evidenceType:item.evidenceType||item.assertionType||null,
          significance:item.significance||null,
          summary:item.description||'',
          directlyApplicable:Boolean(item.match?.directlyApplicable),
          disease:item.disease?.displayName||item.disease?.name||null,
          url:item.url||null,
        })
      }
    }
  }

  if(!rows.size){
    for(const e of data.evidence??[]){
      for(const id of e.therapyIds??[]){
        const entry=ensure(id,null)
        entry.kind='CIViC context-matched'
        entry.directlyApplicable=true
        if(e.cancerType) entry.diseases.add(e.cancerType)
        if(e.originalEvidenceLevel) entry.levels.add(e.originalEvidenceLevel)
        if(!entry.sourceUrl && e.sourceUrl) entry.sourceUrl=e.sourceUrl
        entry.evidence.push(e)
      }
    }
  }

  if(!rows.size){
    for(const r of data.resistance?.relationships??[]){
      if(!rows.has(r.drugId)){
        rows.set(r.drugId,{
          id:r.drugId,
          name:r.drugId.replace(/^(?:civic:therapy:|drug:)/i,''),
          evidence:[],
          kind:'Analysis response',
          targets:new Set(),
          diseases:new Set(),
          levels:new Set(),
          directlyApplicable:false,
          sourceUrl:null,
        })
      }
    }
  }

  return [...rows.values()]
    .map(entry=>{
      const sortedLevels=[...entry.levels].sort((a,b)=>(LEVEL_RANK[a]??9)-(LEVEL_RANK[b]??9))
      const top=entry.evidence.find(e=>e.directlyApplicable&&e.summary)||entry.evidence.find(e=>e.summary)||null
      return {
        id:entry.id,
        name:entry.name,
        kind:entry.kind,
        directlyApplicable:entry.directlyApplicable,
        targets:[...entry.targets],
        diseases:[...entry.diseases],
        bestLevel:sortedLevels[0]||null,
        evidenceCount:entry.evidence.length,
        summary:top?.summary||'',
        sourceUrl:entry.sourceUrl||top?.url||null,
        evidence:entry.evidence,
      }
    })
    .sort((a,b)=>{
      if(a.directlyApplicable!==b.directlyApplicable) return a.directlyApplicable?-1:1
      const la=LEVEL_RANK[a.bestLevel]??9, lb=LEVEL_RANK[b.bestLevel]??9
      if(la!==lb) return la-lb
      return b.evidenceCount-a.evidenceCount || a.name.localeCompare(b.name)
    })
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
export const DEFAULT_HYPOTHETICAL_GROWTH = 0.018

function cloneMutationContext(clone, mutationsById) {
  const mutationIds = new Set(clone?.mutationIds ?? [])
  const genes = new Set()
  for (const id of mutationIds) {
    const gene = mutationsById?.get(id)?.gene
    if (gene) genes.add(String(gene).toUpperCase())
  }
  return { mutationIds, genes }
}

function recordMatchesClone(record, context) {
  if ((record.mutationIds ?? []).some(id => context.mutationIds.has(id))) return 2
  if (record.gene && context.genes.has(String(record.gene).toUpperCase())) return 1
  return 0
}

export function suggestCloneKillRate(drug, clone, mutationsById) {
  const evidence = drug?.evidence ?? []
  if (!evidence.length) {
    return { rate: '0.012', rationale: 'No CIViC direction' }
  }
  const context = cloneMutationContext(clone, mutationsById)
  const matches = evidence
    .map(rec => ({ rec, specificity: recordMatchesClone(rec, context) }))
    .filter(item => item.specificity > 0)
  if (!matches.length) {
    return { rate: '0.002', rationale: 'Untargeted' }
  }
  matches.sort((a, b) => {
    if (a.rec.directlyApplicable !== b.rec.directlyApplicable) return a.rec.directlyApplicable ? -1 : 1
    if (a.specificity !== b.specificity) return b.specificity - a.specificity
    return (LEVEL_RANK[a.rec.originalEvidenceLevel] ?? 9) - (LEVEL_RANK[b.rec.originalEvidenceLevel] ?? 9)
  })
  const best = matches[0].rec
  const sig = String(best.significance ?? '').toUpperCase()
  const dir = String(best.evidenceDirection ?? '').toUpperCase()
  const isSensitive = sig.includes('SENSITIV') || sig.includes('RESPONSE')
  const isResistant = sig.includes('RESIST') || sig.includes('REDUCED')
  const doesNotSupport = dir === 'DOES_NOT_SUPPORT'
  const highLevel = best.originalEvidenceLevel === 'A' || best.originalEvidenceLevel === 'B'

  if ((isResistant && !doesNotSupport) || (isSensitive && doesNotSupport)) {
    return { rate: '0.000', rationale: 'Resistant (CIViC)' }
  }
  if (isSensitive && !doesNotSupport) {
    if (best.directlyApplicable) {
      return {
        rate: highLevel ? '0.045' : '0.036',
        rationale: `Sensitive · Lvl ${best.originalEvidenceLevel || '?'}`,
      }
    }
    return { rate: '0.028', rationale: 'Cross-ctx sensitive' }
  }
  if (isResistant && doesNotSupport) {
    return { rate: '0.016', rationale: 'Uncertain (CIViC)' }
  }
  return { rate: '0.022', rationale: 'Target match' }
}

export function response(amount,control,initial,time){
  if(!time)return {color:'#EF4444',label:'Active baseline'}
  if(control==null||control<=0)return {color:'#64748B',label:'Unknown'}
  const ratio=amount/control
  if(ratio<=.5)return {color:'#2273c5',label:'Modeled response (≤50% of control)'}
  if(ratio<=.9)return {color:'#F59E0B',label:'Partial response (≤90% of control)'}
  return {color:'#EF4444',label:amount>initial?'Persistent / growing':'No demonstrated response'}
}
