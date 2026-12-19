const valid = n => Number.isFinite(n) && n >= 0
const close = (a,b) => Math.abs(a-b) <= 1e-7 * Math.max(a,b,1e-12)
const palette = ['#62baff','#4895e2','#bd93ff','#ff996e','#ffd766','#ff789c']
export function normalize(clones, result) {
  if (!clones?.length || new Set(clones.map(c=>c.cloneId)).size !== clones.length ||
      clones.some(c=>!c.cloneId || !valid(c.exclusivePopulationFraction))) {
    throw Error('Distinct clones with exclusive population fractions are required. CCF cannot substitute for them.')
  }
  const initial = clones.reduce((a,c)=>a+c.exclusivePopulationFraction,0)
  if (!(initial>0 && initial<=1.000001)) throw Error('Invalid initial population mass.')
  const times = result?.timePoints ?? [0]
  if (result && (result.timeUnit!=='days'|| result.populationUnit!=='relative_burden' ||
    result.populationTrajectories?.length!==clones.length || result.totalTumourBurden?.length!==times.length ||
    times.length<2 || times[0]!==0 || times.some((t,i)=>!valid(t)||(i && t<=times[i-1]))))
    throw Error('Unsupported simulation units, populations or time grid.')
  const rows = clones.map((c,i)=>{
    const values = result ? result.populationTrajectories.find(p=>p.cloneId===c.cloneId)?.values : [c.exclusivePopulationFraction]
    if(values?.length!==times.length || values.some(v=>!valid(v)) || !close(values[0],c.exclusivePopulationFraction))
      throw Error('Clone identity or initial conditions differ from this analysis.')
    const hue = (i * 137.508) % 360
    const chartHue = hue >= 55 && hue <= 175 ? hue + 150 : hue
    return {...c,values,color:palette[i]??'hsl('+chartHue+',80%,68%)'}
  })
  const totals = times.map((_,i)=>rows.reduce((n,c)=>n+c.values[i],0))
  if(result && totals.some((n,i)=>!valid(result.totalTumourBurden[i])||!close(n,result.totalTumourBurden[i])))
    throw Error('Total burden does not match the modeled populations.')
  return {rows, times, totals, initial, end:times.at(-1), events:result?.hypotheticalTherapySchedule??[],result}
}
export function sample(model,day) {
  const {times,rows,initial}=model
  const t=Math.max(0,Math.min(day,model.end))
  let a=0,b=times.length-1
  while(b-a>1){const m=(a+b)>>1;if(times[m]<=t)a=m;else b=m}
  const p=b===a?0:(t-times[a])/(times[b]-times[a])
  const amounts=rows.map(({values:v})=>v[a]*(1-p)+v[b]*p)
  const total=amounts.reduce((n,x)=>n+x,0)
  return {day:t,total,amounts,scale:Math.cbrt(total/initial),shares:amounts.map(v=>total?v/total:0)}
}
export function formatBurdenDelta(current, baseline) {
  if (!Number.isFinite(current) || !Number.isFinite(baseline) || baseline <= 0) return 'Unavailable'
  const pct = (current / baseline - 1) * 100
  if (Math.abs(pct) < 0.05) return '0.0%'
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`
}

export function allocate(shares,budget){
  const counts=shares.map(v=>Math.floor(v*budget))
  if(!shares.some(Boolean))return counts
  const order=shares.map((v,i)=>({i,f:v*budget-counts[i]})).sort((a,b)=>b.f-a.f)
  const remaining=budget-counts.reduce((a,b)=>a+b,0)
  for(let k=0;k<remaining;k++)counts[order[k].i]++
  return counts
}

// A jittered close-packed lattice, carved into lobes. Sorting by a warped
// azimuth gives adjacent territories whose boundaries move with population.
export function sites(budget,seed=731){
  let s=seed
  function rand(){s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296}
  const size=Math.ceil(Math.cbrt(budget)*.91)
  const cells=[]
  for(let i=-size;i<=size;i++)for(let j=-size;j<=size;j++)for(let k=-size;k<=size;k++){
    if((i+j+k)%2)continue
    const [x,y,z]=[i,j,k].map(v=>(v+.38*(rand()-.5))/size)
    const d=Math.hypot(x,y,z)||1
    const wave=.12*Math.sin(4*x/d+2*y/d)*Math.cos(5*z/d)+.08*Math.cos(6*y/d-3*z/d)+.06*Math.sin(10*x+9*y+3*z)
    const rank=d/(1+wave)
    const angle=Math.atan2(y+.13*Math.cos(7*x+3*z),x+.12*Math.sin(8*y-4*z))+.36*Math.sin(5*z)+.18*Math.sin(11*x+9*y)
    cells.push({x:x*1.13,y,z,angle,rank,r:(.77+.26*rand())/size,tint:.7+.42*rand()})
  }
  return cells.sort((a,b)=>a.rank-b.rank).slice(0,budget).sort((a,b)=>a.angle-b.angle)
}
