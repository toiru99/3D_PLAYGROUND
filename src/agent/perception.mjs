import {summarizeBody,signals,changed} from './sense.mjs'
import {normal,rad,local,worldAt} from './motor.mjs'
import {choices,station} from './interaction.mjs'
import {fixed} from './space.mjs'
import {surface,distance} from './supports.mjs'
const cm=v=>Math.round(100*v)
const point=v=>v.map(cm)
const positions=(b,v)=>[point(v),Math.round(normal(Math.atan2(v[0]-b.position[0],v[2]-b.position[2])/rad-b.yaw)),cm(distance(b.position,v))]
const trim=(s,n)=>typeof s==='string'?[...s].slice(0,n).join(''):undefined
export const protocol='moka-observe-3'
export function readings(s){
  const c=s.contact,b=s.body
  const extra={lying:c.bed?.aligned?1:0,shoesOn:Object.values(b.feet).filter(x=>x.shoe==='worn').length,
    standing:!c.seat&&!c.bed&&b.senses.cm.hips[1]>72&&b.senses.feetOnFloor.length>=1?1:0}
  return {...signals(s),...extra}
}
// A room starts unknown. Only unobstructed camera centres are written to
// episodic memory, never live coordinates for an object outside the frustum.
export class Perception{
  constructor(){this.reset()}
  reset(){this.dial=null;this.touched=null;this.known=new Map();this.places=new Map();this.frame=0;this.notes=[]}
  see(s,camera){
    if(this.layout!==s.world.layout){this.reset();this.layout=s.world.layout}
    this.frame=camera.frame??this.frame+1
    const visible=new Set(camera.inFrame)
    if(visible.has('clock')&&camera.dial)this.dial={time:camera.dial,frame:this.frame}
    const touched=s.contact.lastInteraction
    const changed=JSON.stringify(touched)!==this.touched
    this.touched=JSON.stringify(touched)
    // Feeling the object in a hand or finishing a placement also updates
    // proprioception. Never refresh an occluded object just because it exists.
    const ids=new Set([...visible,...Object.values(s.holding??{})])
    if(changed&&touched?.reached){
      if(touched.target)ids.add(touched.target)
      if(touched.placed)ids.add(touched.placed)
    }
    for(const id of ids){
      const e=s.world.entities[id]
      if(!e)continue
      const keep={at:e.at.slice(),name:trim(e.name??id,30),kind:e.kind,frame:this.frame,static:fixed(e,id),solid:e.solid}
      if(e.size)keep.size=point(e.size)
      if(e.facts?.interaction)keep.interaction=trim(e.facts.interaction,40)
      if(station(e)){
        const key=e.facts?.stateKey
        keep.touch={entity:structuredClone(e),state:key?{[key]:s.world.facts[key]}:{}}
      }
      this.known.delete(id);this.known.set(id,keep)
      for(const [k,value] of this.places)if(value.object===id)this.places.delete(k)
      for(const item of s.supports.filter(x=>x.object===id))this.places.set(item.key,structuredClone(item))
    }
    while(this.known.size>28)this.known.delete(this.known.keys().next().value)
    if(s.contact.seat){
      const item=s.supports.find(i=>i.key===s.contact.seat.site)
      if(item)this.places.set(item.key,structuredClone(item))
    }
    return this
  }
  write(line){
    const fact=trim(line?.remember,60)?.trim()
    if(!fact||this.notes.includes(fact))return
    this.notes=[...this.notes,fact].slice(-7)
  }
  snapshot(s,log,input,turn,feedback){
    const b=s.body,c=s.contact,seen=new Set(s.eyes.inFrame)
    const entities={},memory={},contacts={}
    const carrying=Object.keys(s.holding??{})[0]
    for(const [id,e] of [...this.known].reverse()){
      if(seen.has(id))entities[id]=[e.name,...positions(b,e.at),...(e.interaction?[e.interaction]:[])]
      else if(Object.keys(memory).length<12||e.touch||Array.from(this.places.values()).some(p=>p.object===id))memory[id]=[e.name,point(e.at)]
      if(e.touch){
        const {entity,state}=e.touch
        const caps=choices(entity,{facts:state},!!carrying)
        const use=carrying?caps.use.filter(k=>k==='offer'||k==='place'):caps.use
        if(entity.facts?.carried){
          if(s.holding?.[carrying]===id)contacts[id]={kind:'cup',use:caps.use.filter(k=>k==='sip'),gap:0,turn:0,status:entity.facts.portions??null}
          continue
        }
        const st=station(entity,carrying??'right')
        const gap=cm(distance(b.position,st.stand)),turn=Math.round(normal(st.yaw-b.yaw))
        contacts[id]={kind:st.type,use,status:caps.status,gap,turn,...(!seen.has(id)?{memory:true}:{})}
      }
    }
    const offered={}
    for(const [key,r] of this.places){
      if(!entities[r.object]&&!memory[r.object]&&c.seat?.site!==key)continue
      const conflict=Object.hasOwn(entities,key)||Object.hasOwn(memory,key)
      if(conflict)continue
      const dest=point(r.stand),gap=cm(distance(b.position,r.stand)),diff=Math.round(normal(b.yaw-r.yaw))
      const value={on:r.object,entry:dest,yaw:Math.round(r.yaw),height:cm(r.height),gap,turn:diff===0?0:-diff}
      if(r.lounge)value.long=true
      if(c.seat?.site===key)value.here=true
      offered[key]=value
    }
    // A seat where clothing was actually left remains relevant even
    // after many other surfaces have been observed. This comes only
    // from the actor's own transfer records, never an invisible object.
    const parked=new Set(Object.values(b.feet).map(v=>v.origin).filter(Boolean))
    const sites=Object.fromEntries(Object.entries(offered)
      .sort(([i,x],[j,y])=>Number(!!y.here)-Number(!!x.here)||Number(parked.has(j))-Number(parked.has(i))||Number(!!y.long)-Number(!!x.long)||x.gap-y.gap).slice(0,10))
    const posture=c.bed?.aligned?'lying':c.seat?.loaded?'seated':c.seat?'transferring':b.pose
    const senses=summarizeBody(b.senses)
    const kit=Object.fromEntries(Object.entries(b.feet).map(([k,v])=>[k,v.shoe==='worn'?'worn':{shoeAt:point(v.ankle),site:v.origin}]))
    const last=(turn.log??[]).slice(-4)
    const scans=turn.scans?.slice(-7)
    const history=log.filter(x=>x.turnId!==turn.id).slice(-7).map(x=>({user:trim(x.user,160),ko:trim(x.ko,106),
      cut:x.status==='interrupted'?trim(x.spoken,34):undefined,act:x.motion?.join(',')||undefined,result:x.verified?.outcome??x.status}))
    const snapshot={protocol,world:{name:s.world.name,entities,remembered:memory,sites,contacts,
      ...(this.dial&&(seen.has('clock')||memory.clock)&&this.frame-this.dial.frame<=6?
        {dial:{...this.dial,visible:seen.has('clock')}}:{})},
      eyes:{frame:this.frame,at:point(s.eyes.position),dir:s.eyes.direction.map(x=>+x.toFixed(2))},
      self:{name:s.actor.name,root:point([b.position[0],b.position[2]]),yaw:Math.round(b.yaw),posture,
        support:c.seat?{id:c.seat.site,loaded:c.seat.loaded,compressionMm:c.seat.compressionMm,grounded:c.seat.feetDown}:null,
        recline:c.bed?{ok:c.bed.aligned,angle:c.bed.torsoDeg}:null,feet:kit,socks:'on',gaze:b.gaze?.target??'free',
        ...senses,...(b.signs?{handShapes:b.signs}:{}),grips:b.grips,holding:s.holding??{},...(c.touch?{touch:c.touch}:{}),energyPct:Math.round(100*s.actor.energy)},
      turn:{step:turn.line,left:turn.limit-turn.line,completed:turn.completed,closing:turn.closing||undefined,prior:last,headingsSeen:scans,autonomous:turn.autonomous||undefined},
      feedback:feedback??null,notes:this.notes,history,user:input}
    return snapshot
  }
}
// A numerical target chosen by a planner is independent of whether the
// movement happened. Never turn a failed reach or blocked path into success.
// Each decision may be far away in time from the next. Retain measured
// displacement even after the next gesture has returned to a resting pose.
// The partner's position must be sensed or remembered, never read through a wall.
export function travelRecord(from,to,seen){
  const dx=to[0]-from[0],dz=to[1]-from[1]
  const travelled=Math.round(Math.hypot(dx,dz))
  if(travelled<2)return
  const listener=seen.world.entities?.listener?.[1]??seen.world.remembered?.listener?.[1]
  const distance=p=>Math.round(Math.hypot(listener[0]-p[0],listener[2]-p[1]))
  return {movedCm:travelled,from,to,...(listener?{partnerDistanceCm:[distance(from),distance(to)]}:{})}
}
export function advisoryMiss(f){
  return f?.outcome==='missed'&&f.moved===true&&!!f.tests?.length&&
    f.tests.some(t=>!t.passed)&&!f.reason&&!f.interaction&&!f.targetErrorCm&&
    !Object.values(f.reaches??{}).some(t=>!t.hit)
}
export function verifyAction(state,end,receipt,criteria,camera){
  const before=readings(state),actual=readings(end),steps=receipt.steps??[]
  const {changed:delta,peaks}=changed(state,end,steps)
  for(const k of ['standing','lying','shoesOn'])if(before[k]!==actual[k])delta[k]=[before[k],actual[k]]
  const tests=criteria.map(x=>{
    const bv=actual[x.read],v=x.op==='peak'?(Math.max(peaks[x.read]??bv,bv)):bv
    const passed=x.op==='lte'?v<=x.value:x.op==='eq'?v===x.value:x.op==='near'?Math.abs(v-x.value)<=4:v>=x.value
    return {...x,measured:v,passed}
  })
  const touches=steps.filter(x=>x.interaction).map(x=>{
    const {palms,...info}=x.interaction
    return {...info,errorMm:palms.map(p=>p.errorMm)}
  })
  const failure=steps.find(x=>x.reached===false||x.blockedBy)
  let outcome=receipt.outcome==='completed'?'executed':receipt.outcome
  if(outcome==='executed'&&(tests.length||touches.length))outcome=tests.every(x=>x.passed)?'verified':'missed'
  const compact=Object.fromEntries(Object.entries(delta).filter(([k])=>/Palm|Foot|Sole|Yaw|Pitch|Down|hipsY|^heading|^root|standing|lying|seated|shoesOn/.test(k)))
  const hand=steps.findLast(x=>x.hands)
  const reaches=hand?Object.fromEntries(Object.entries(hand.hands).filter(([,h])=>h.target).map(([k,h])=>[k,{errorCm:cm(h.errorM),hit:h.reached}])):undefined
  const ranges=steps.map(q=>q.effect?.ranges).filter(Boolean)
  const moved=steps.some(q=>q.effect&&Object.keys(q.effect.changesCm).length)||Object.keys(delta).length||ranges.some(r=>r.handClosures||Object.keys(r).some(k=>k!=='fingertipGapMm'))
  return {outcome,tests,changed:compact,peaks,...(end.body.signs?{handShapes:end.body.signs}:{}),...(ranges.length?{ranges}:{}),visible:camera.inFrame,reaches,moved:!!moved,grounded:end.body.senses.feetOnFloor,
    reason:failure?.reason??failure?.blockedBy,targetErrorCm:failure?.errorM==null?undefined:cm(failure.errorM),
    ...(touches.length?{interaction:touches.at(-1),...(touches.length>1?{contacts:touches}:{})}:{})}
}
