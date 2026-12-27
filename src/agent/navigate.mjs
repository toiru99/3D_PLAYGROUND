import {sweep,blocking,radius} from './world.mjs'
import {clearance} from './supports.mjs'
import {inside,fixed,contactRadius,furnishings} from './space.mjs'

const p3=([x,z])=>[x,0,z]
const p2=([x,,z])=>[x,z]
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])
export function openSpace(world,p,pad=.008){
  if(!p||p.length!==3||p.some(x=>!Number.isFinite(x)))return false
  if(world.layout==='room'&&!inside(p,radius+pad))return false
  for(const [id,e] of Object.entries(world.entities)){
    if(!e.solid)continue
    if(clearance(p,id,e)<radius+pad)return false
  }
  return true
}
// First test the whole segment analytically. Only build a search graph if an
// obstacle lies between the endpoints. Every edge and shortcut, including
// snapped endpoints, must clear the same swept footprint as the motion driver.
export function pathBetween(world,start,goal){
  const pass=(a,b)=>!sweep(world.entities,a,b,world.layout).hit
  if(!openSpace(world,goal,0))return null
  if(pass(start,goal))return [goal]
  if(world.layout!=='room')return null
  const queue=[],seen=new Map(),stride=.165
  const cost=(p,g)=>g+dist(p,goal)
  const offer=(x,z,g,parent)=>{
    const key=x+1000*z,prev=seen.get(key)
    if(prev?.g<=g)return
    const p=[x*stride,0,z*stride]
    if(!openSpace(world,p)||!pass(parent.p,p))return
    const node={key,x,z,g,p,parent,f:cost(p,g)}
    seen.set(key,node);queue.push(node)
  }
  const root={p:start}
  const xx=Math.round(start[0]/stride),zz=Math.round(start[2]/stride)
  for(let x=xx-1;x<=xx+1;x++)for(let z=zz-1;z<=zz+1;z++)
    offer(x,z,dist(start,[x*stride,0,z*stride]),root)
  while(queue.length){
    let best=0
    for(let k=1;k<queue.length;k++)if(queue[k].f<queue[best].f)best=k
    const v=queue.splice(best,1)[0]
    if(v!==seen.get(v.key))continue
    if(pass(v.p,goal)){
      const path=[goal]
      for(let node=v;node.parent;node=node.parent)path.unshift(node.p)
      const out=[]
      for(let anchor=start,j=0;j<path.length;){
        let i=path.length-1
        while(i>j&&!pass(anchor,path[i]))i--
        out.push(path[i]);anchor=path[i];j=i+1
      }
      return out
    }
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)
      if(i||j)offer(v.x+i,v.z+j,v.g+stride*Math.hypot(i,j),v)
  }
  return null
}
export function route(state,destination,speed=1.02,orient=false){
  const {world,body}=state
  const start=body.position
  let p,e
  if(typeof destination==='string'){
    e=world.entities[destination]
    if(!e||!Object.hasOwn(world.entities,destination))return null
    if(fixed(e,destination))p=p3(furnishings[destination].stand)
    else{
      const d=dist(e.at,start),k=Math.min(1,Math.max(.67,e.solid?blocking(e)+.09:0)/Math.max(d,.001))
      p=[e.at[0]*(1-k)+start[0]*k,0,e.at[2]*(1-k)+start[2]*k]
    }
  }else if(Array.isArray(destination)&&destination.length===2)p=p3(destination)
  else return null
  let path=pathBetween(world,start,p)
  // An added prop may occupy a familiar stopping point. Find a nearby place
  // on the same side of the object, never change an explicit floor coordinate.
  if(!path&&e&&!openSpace(world,p)){
    const candidates=[]
    for(const radius of [.21,.37,.54,.71])for(let j=0;j<12;j++){
      const t=j*Math.PI/6
      const q=[p[0]+radius*Math.cos(t),0,p[2]+radius*Math.sin(t)]
      if(!openSpace(world,q))continue
      if(dist(q,e.at)<Math.min(.5,.75*dist(p,e.at)))continue
      const cost=radius+.26*dist(q,start)+.31*Math.abs(dist(q,e.at)-dist(p,e.at))
      candidates.push({q,cost})
    }
    for(const {q} of candidates.sort((a,b)=>a.cost-b.cost)){
      path=pathBetween(world,start,q)
      if(path)break
    }
  }
  if(!path||path.length>15)return null
  let here=start
  const steps=[]
  for(const next of path){
    if(dist(here,next)<.012)continue
    steps.push({move:{to:p2(next),speed},blend:.42,gaze:e&&orient?{target:destination,head:.51,torso:.11}:null})
    here=next
  }
  if(e&&orient){
    const target=destination
    steps.push({turn:{target,rate:134},gaze:{target,head:.76,torso:.18},duration:.61})
  }
  if(!steps.length)steps.push({duration:.15})
  return steps
}
export function trip(state,where,id,speed=1.02){
  const steps=route(state,where,speed,true)
  if(!steps)return null
  steps[0].release=['hands','joints','pelvis']
  const goal=typeof where==='string'?state.world.entities[where].name+' 쪽으로 이동':'지정한 위치로 이동'
  return {version:1,id,ifRevision:state.revision,actor:{goal},steps}
}
const sights=['window','journal','books','clock','picture','plant','painting','shelf','cushion','listener','lamp','rug','door']
const clamp=n=>Math.max(.1,Math.min(1,n))
export function chooseVisit(state,id,random=Math.random){
  const {actor,world,body,eyes}=state
  const recent=actor.memory.visited
  const seen=Array.isArray(recent)?recent.slice(-5):[]
  const ranked=sights.filter(k=>world.entities[k]&&!seen.includes(k)).map(k=>{
    const e=world.entities[k],goal=fixed(e,k)?p3(furnishings[k].stand):e.at
    const d=dist(body.position,goal)
    const attention=eyes?.inFrame?.includes(k)?.54:.26
    const rest=(k==='cushion'||k==='rug'||k==='window')&&actor.energy<.39
    const score=(random()*.9+.12)*(rest?2.3:1)*(attention+.5)/(1+Math.abs(d-1.72)*.57)
    return {k,d,score}
  }).sort((a,b)=>b.score-a.score)
  for(const {k,d} of ranked){
    const plan=trip(state,k,id,.74+actor.energy*.35)
    if(!plan)continue
    const {steps}=plan
    const rest=k==='cushion'||k==='window'||k==='rug'
    const thought={journal:'노트 살펴보기',lamp:'조명 확인하기',window:'창밖 내다보기',books:'읽을 책 고르기',clock:'시간 확인하기',plant:'화분 살펴보기',listener:'상대와 눈 맞추기',rug:'잠시 쉬기'}
    plan.actor={goal:thought[k]??world.entities[k].name+' 살펴보기',
      energy:clamp(actor.energy+(rest?.21:-.021*d)),memory:{visited:[...seen,k].slice(-5),attention:k}}
    const expression=k==='listener'||k==='window'?'smile':rest?'relaxed':'neutral'
    Object.assign(steps[0],{face:{preset:'smile',strength:.16},style:{sway:.52,breath:.71,blink:1},release:['hands','joints','pelvis']})
    const side=random()>.5?'left':'right'
    steps.push({duration:1.23+1.48*random(),blend:.56,pose:'drawing',gaze:{target:k,head:.81,torso:.15},
      face:{preset:expression,strength:rest?.29:.47,values:{browLiftLeft:.12,browLiftRight:.1}},
      hands:{[side]:{grip:.13+random()*.1}},joints:{head:{z:(random()-.5)*9}}})
    const there=world.entities[k].at
    steps.push({duration:1.02+1.84*random(),blend:.51,gaze:{at:[there[0]+(random()-.5)*.31,there[1]+.09,there[2]],head:.69},
      release:['joints','hands'],face:{preset:'smile',strength:.26}})
    return {plan,target:k}
  }
  return null
}
