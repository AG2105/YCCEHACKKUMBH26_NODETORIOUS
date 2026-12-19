import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { OrbitControls, AdaptiveDpr } from '@react-three/drei'
import { Color, Object3D } from 'three'
import { allocate, sites } from './model'
import ErrorBoundary from '../common/ErrorBoundary'

function surface(shader){
  shader.vertexShader='varying vec3 localCell;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
    localCell = position;
    float ripple = sin(position.x*7.)*sin(position.y*6.+2.)*cos(position.z*9.);
    vec3 transformed = position * (1.+.085*ripple);
  `)
  shader.fragmentShader='varying vec3 localCell;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    float grain = sin(36.*localCell.y+sin(localCell.x*19.))*sin(29.*localCell.z);
    float rim = pow(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))),2.);
    diffuseColor.rgb *= .92+.08*grain+.5*rim;
  `)
}
function Cells({extent,model,frame,budget,hidden,selected,choose,slice}){
  const mesh=useRef()
  const points=useMemo(()=>sites(budget),[budget])
  const counts=allocate(frame.shares,budget)
  const key=counts.join(',')
  const ids=useMemo(()=>{
    const indices=[]
    key.split(',').forEach((n,i)=>{for(let j=0;j<Number(n);j++)indices.push(i)})
    return indices
  },[key])
  useLayoutEffect(()=>{
    const obj=new Object3D(), color=new Color(), target=mesh.current
    target.userData.clones=[]
    let count=0
    ids.forEach((i,k)=>{
      const cell=points[k], clone=model.rows[i]
      if(hidden.includes(clone.cloneId)||(slice && cell.z>0))return
      obj.position.set(cell.x,cell.y,cell.z)
      obj.rotation.set(cell.x*21,cell.y*13,cell.z*31)
      obj.scale.set(cell.r,cell.r*.91,cell.r*1.06)
      obj.updateMatrix()
      target.setMatrixAt(count,obj.matrix)
      color.set(clone.color).multiplyScalar(cell.tint*(!selected?1:selected===clone.cloneId?1.35:.16))
      target.setColorAt(count,color)
      target.userData.clones.push(clone.cloneId)
      count++
    })
    target.count=count
    target.instanceMatrix.needsUpdate=true
    if(target.instanceColor)target.instanceColor.needsUpdate=true
    target.computeBoundingSphere()
  },[ids,points,model,hidden,selected,slice])
  return <instancedMesh key={budget} ref={mesh} args={[undefined,undefined,budget]} scale={frame.scale/extent}
    onClick={e=>{if(e.delta<5){e.stopPropagation();choose(e.object.userData.clones[e.instanceId])}}}>
    <icosahedronGeometry args={[1,budget<=2800?1:2]}/>
    {budget<=800?<meshPhongMaterial shininess={18}/>:<meshStandardMaterial roughness={.48} onBeforeCompile={surface}/>}
  </instancedMesh>
}
function Camera({sync,side,auto,fov,onFps}){
  const ref=useRef(), stats=useRef([0,0])
  useFrame(({camera,gl},dt)=>{
    const c=ref.current
    if(!c)return
    if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix()}
    const state=sync.current
    if(state.leader===side){
      state.position.copy(camera.position);state.target.copy(c.target)
    }else{
      camera.position.copy(state.position);c.target.copy(state.target);camera.lookAt(c.target)
    }
    const pose=camera.matrixWorld.elements.join(',')
    if(gl.domElement.dataset.pose!==pose)gl.domElement.dataset.pose=pose
    const bucket=stats.current
    bucket[0]+=dt;bucket[1]++
    if(bucket[0]>=1){onFps(Math.round(bucket[1]/bucket[0]));bucket.fill(0)}
  })
  return <OrbitControls ref={ref} makeDefault enableDamping={false} autoRotate={auto&&side==='right'}
    autoRotateSpeed={.8} minDistance={.4} maxDistance={100}
    onStart={()=>{sync.current.take(side)}}/>
}
function supported(){
  try{
    const gl=document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return !!gl
  }catch{return false}
}
export default function Tumor3D({label,frame,auto,side,sync,fov,...props}){
  const [available,setAvailable]=useState(supported)
  const [fps,setFps]=useState(0)
  return <section className="tt-view" aria-label={label}>
    <div className="tt-caption">{label} · Day {frame.day.toFixed(1)}<strong>{frame.total>0&&frame.total<0.001?'<0.001':frame.total.toFixed(3)} <small>relative burden</small></strong></div>
    {!frame.total?<div className="tt-center">No remaining modeled burden</div>:!available?
    <div className="tt-center">WebGL 2 unavailable. Explore the population charts below.</div>:
    <ErrorBoundary><Canvas gl={{antialias:false,alpha:true}} camera={{position:[0,0,3.35],fov:40,near:.01,far:200}} dpr={props.budget<=800 ? .7 : props.budget<=1200 ? 1 : [1,1.6]}
      onCreated={({gl})=>gl.domElement.addEventListener('webglcontextlost',()=>setAvailable(false),{once:true})}>
      <hemisphereLight intensity={1.45} color="#d6eeff" groundColor="#49315e"/>
      <directionalLight position={[-3,5,4]} intensity={3.1}/>
      <directionalLight position={[3,2,-3]} color="#a2deff" intensity={4}/>
      <directionalLight position={[0,-4,1]} color="#bc9aff" intensity={.9}/>
      <Cells {...props} frame={frame}/>
      <Camera {...{sync,side,fov}} auto={auto} onFps={n=>{setFps(n);if(n<19&&fps>0&&fps<19)props.reduce(true)}}/>
      {props.budget>1200&&<AdaptiveDpr/>}
    </Canvas></ErrorBoundary>}
    <small className="tt-fps">{fps>0&&available&&frame.total>0?fps+' FPS':''}</small>
  </section>
}
