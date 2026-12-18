import {api} from '../../lib/api'
import {normalize} from './model'

export async function loadLive(id,profileId,signal){
  const base='/analyses/'+encodeURIComponent(id)
  const get=path=>api(path,{signal})
  const [{items}, profile, firstPage] = await Promise.all([
    get(base+'/results?limit=50'), get('/profiles/'+profileId), get('/profiles/'+profileId+'/mutations?limit=100&page=1')
  ])
  const read=async name=>{
    if(!items.some(i=>i.moduleId===name))return null
    const {result}=await get(base+'/results/'+name)
    return result.data
  }
  const mutationsPromise = (async () => {
    const total = firstPage.pagination.total
    if (!Number.isInteger(total) || total < 0 || total > 100000) throw Error('Mutation result size is unsupported.')
    const mutations = [...firstPage.items]
    const pages = Math.ceil(total / 100)
    // Bounded parallel paging preserves mutation order and avoids a long serial waterfall.
    for (let page = 2; page <= pages; page += 4) {
      const batches = await Promise.all(Array.from({length:Math.min(4,pages-page+1)},(_,index)=>get('/profiles/'+profileId+'/mutations?limit=100&page='+(page+index))))
      for (const batch of batches) mutations.push(...batch.items)
    }
    if (mutations.length !== total) throw Error('Mutation results were incomplete. Refresh the view to retry.')
    return mutations
  })()
  const [clonal,simulation,resistance,pathways,evidence,mutations]=await Promise.all([
    read('clonalEvolution'),read('simulation'),read('resistanceForecast'),read('pathways'),read('clinicalEvidence'),mutationsPromise])
  if(!clonal)throw Error('This analysis has no completed clonal evolution result. Run clonal evolution first.')
  const clones=clonal.clones.map(c=>({...c,exclusivePopulationFraction:c.exclusivePopulationFraction??
    simulation?.populationTrajectories.find(r=>r.cloneId===c.cloneId)?.values[0]}))
  normalize(clones,simulation)
  return {sample:profile.sampleMetadata?.[0]?.sampleId||profileId,clones,mutations,resistance,
    pathways:pathways?.pathways,evidence,clonal,scenarios:simulation?{'Original run':simulation}:{Baseline:null}}
}

export async function submit(id,configuration,signal){
  const {simulationId}=await api('/analyses/'+encodeURIComponent(id)+'/simulations',{
    method:'POST',body:{configuration},signal})
  const base='/analyses/'+encodeURIComponent(simulationId)
  for(let i=0;i<150;i++){
    const run=await api(base+'/status',{signal})
    if(!['QUEUED','RUNNING'].includes(run.status)){
      const slot=run.modules?.find(m=>m.moduleId==='simulation')
      if(slot && slot.status!=='COMPLETED')throw Error('Simulation unavailable · '+(slot.skipReason||slot.status))
      const {result}=await api(base+'/results/simulation',{signal})
      if(result.data.analysisId!==simulationId)throw Error('Unexpected simulation identity.')
      return result.data
    }
    await new Promise(resolve=>setTimeout(resolve,1500))
  }
  throw Error('Still waiting for the worker. Check the analysis history for '+simulationId)
}
