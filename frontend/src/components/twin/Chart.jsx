import {useEffect,useRef,useState} from 'react'
import {sample} from './model'
import Plotly from 'plotly.js-cartesian-dist-min'

export default function Chart({model,day,selected,choose,seek}){
  const el=useRef(null)
  const [mode,setMode]=useState('Fishplot')
  useEffect(()=>{
    const node=el.current
    const {times,rows,totals}=model
    const peak=Math.max(...totals)
    const base=totals.map(v=>(peak-v)/2)
    const traces=mode==='Burden'?[{x:times,y:totals,line:{color:'#a3edce'},name:'Total',mode:'lines+markers'}]:
      rows.map((c,index)=>{
        const low=[...base]
        const y=c.values.map((v,i)=>mode==='Fishplot'?(base[i]+=v):totals[i]?100*v/totals[i]:0)
        const fish=mode==='Fishplot'
        return {name:c.cloneId,meta:index,x:fish?[...times,...times.slice().reverse()]:times,
          y:fish?[...y,...low.reverse()]:y,mode:'lines',fill:fish?'toself':'none',
          hoveron:fish?'fills':'points',line:{color:c.color,width:fish?1:2},fillcolor:c.color,
          opacity:!selected||c.cloneId===selected?1:.28}
      })
    Plotly.newPlot(node,traces,{margin:{l:43,r:18,b:28,t:8},showlegend:false,
      font:{color:'#6d8259',size:11},paper_bgcolor:'transparent',plot_bgcolor:'transparent',
      xaxis:{fixedrange:true,range:[0,model.end],ticksuffix:'d',gridcolor:'#dce5d0'},
      yaxis:{fixedrange:true,range:mode==='Fishplot'?[0,peak]:undefined,visible:mode!=='Fishplot',rangemode:'tozero',ticksuffix:mode==='Composition'?'%':'',gridcolor:'#dce5d0'}},
      {displayModeBar:false,responsive:true})
    node.on('plotly_click',e=>{
      if(mode==='Fishplot')return
      const point=e.points[0]
      if(mode!=='Burden')choose(rows[point.curveNumber].cloneId)
      if(Number.isFinite(point.x))seek(point.x)
    })
    const observer=new ResizeObserver(()=>Plotly.Plots.resize(node).catch(()=>{}))
    observer.observe(node)
    return ()=>{observer.disconnect();Plotly.purge(node)}
  },[mode,model,selected,choose,seek])
  function fishClick(event){
    if(mode!=='Fishplot')return
    const rect=event.currentTarget.getBoundingClientRect()
    const time=(event.clientX-rect.left-43)/(rect.width-61)*model.end
    if(time<0||time>model.end)return
    const frame=sample(model,time)
    let offset=(1-(event.clientY-rect.top-8)/(rect.height-36))*Math.max(...model.totals)
    offset-=(Math.max(...model.totals)-frame.total)/2
    if(offset<0)return
    for(const [i,value] of frame.amounts.entries()){
      offset-=value
      if(offset<=0 && value>0){choose(model.rows[i].cloneId);seek(time);return}
    }
  }
  return <div><div className="tt-row">{['Fishplot','Composition','Burden'].map(m=>
    <button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m}</button>)}
    <small>{mode==='Fishplot'?'Band width shows relative burden':mode==='Burden'?'Total relative burden':'Share of modeled cells'}</small></div>
    <div className="tt-plot" onClick={fishClick}><div ref={el} style={{height:160}}/><div className="tt-mark"><i style={{left:day/model.end*100+'%'}}/></div></div></div>
}
