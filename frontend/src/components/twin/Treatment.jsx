import {useState} from 'react'

export default function Treatment({data,run,busy}){
  const ids=data.clones.map(c=>c.cloneId)
  const initial=Object.values(data.scenarios)[0]?.scenarioConfiguration
  const [phases,setPhases]=useState([{drug:'',start:0,end:30}])
  const [duration,setDuration]=useState(30)
  const [error,setError]=useState('')
  const agents=[...new Set(phases.map(p=>p.drug.trim()).filter(Boolean))]
  function send(event){
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    const rates=name=>Object.fromEntries(ids.map((id,i)=>[id,Number(form.get(name+i))]))
    if(phases.some(p=>p.drug.trim() && (p.end<=p.start||p.end>duration)))return setError('Check interval start and end days.')
    if(!agents.length && !data.resistance?.relationships?.length)return setError('Untreated reruns require a parent analysis with drug-response results.')
    setError('')
    run(form.get('name').trim(),{
      timeUnit:'days',timePoints:Array.from({length:duration+1},(_,i)=>i),
      hypotheticalTherapySchedule:phases.filter(p=>p.drug.trim()).map(p=>({
        drugId:p.drug.trim(),startTime:p.start,endTime:p.end,exposure:null,exposureUnit:null})),
      exclusivePopulationFractions:Object.fromEntries(data.clones.map(c=>[c.cloneId,c.exclusivePopulationFraction])),
      scenarioConfiguration:{parameterProvenance:'hypothetical',netGrowthRatesPerDay:rates('g'),
        drugKillRatesPerDay:Object.fromEntries(agents.map((a,i)=>[a,rates('d'+i+'-')]))}
    })
  }
  return <details className="tt-plan"><summary>Configure hypothetical treatment</summary>
    <form onSubmit={send}>
      <label>Scenario <input name="name" required placeholder="Scenario name"/></label>
      <label>Duration (days) <input type="number" required min="1" max="3650" value={duration} onChange={e=>setDuration(+e.target.value)}/></label>
      <p>Leave therapy blank for untreated intervals. Add phases to switch or repeat therapies. Rates are hypothetical per day.</p>
      {phases.map((p,i)=><div key={i}>{['drug','start','end'].map(key=><label key={key}>{key} <input type={key==='drug'?'text':'number'} min="0" required={key!=='drug'} value={p[key]}
        onChange={e=>setPhases(phases.map((v,j)=>j===i?{...v,[key]:key==='drug'?e.target.value:+e.target.value}:v))}/></label>)}
        <button type="button" onClick={()=>setPhases(phases.filter((_,j)=>i!==j))}>Remove</button></div>)}
      <button type="button" onClick={()=>setPhases([...phases,{drug:'',start:phases.at(-1)?.end||0,end:duration}])}>+ Add phase</button>
      {ids.map((id,i)=><div key={id}>{id} <label>Growth <input name={'g'+i} type="number" step="any" min="-10" max="10" required defaultValue={initial?.netGrowthRatesPerDay?.[id]}/></label>
        {agents.map((a,k)=><label key={a}>{a} kill <input type="number" step="any" min="0" max="10" required name={'d'+k+'-'+i} defaultValue={initial?.drugKillRatesPerDay?.[a]?.[id]}/></label>)}</div>)}
      <button disabled={busy}>Run simulation</button> {error}
    </form></details>
}
