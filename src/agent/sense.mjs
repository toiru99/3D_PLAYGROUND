// Sensors read the solved skeleton. They never infer success from a pose name.
// Coordinates are in the actor's floor frame, +x toward her own left.
import {sockDepth} from './socks.mjs'
import {shoeProfiles,worldAt,local,rad,len,clamp} from './motor.mjs'
import {add,sub,rotate,dot,unit} from '../model/body/web/rules.js'
const sides=['left','right']
const keys=['head','hips','leftPalm','rightPalm','leftElbow','rightElbow','leftKnee','rightKnee','leftFoot','rightFoot']
const mix=(a,b,w)=>a.map((v,k)=>v+(b[k]-v)*w)
const cm=v=>Math.round(100*v)
const dist=(a,b)=>len(sub(a,b))
const angle=(a,b,c)=>Math.round(Math.acos(clamp(dot(unit(sub(a,b)),unit(sub(c,b))),-1,1))/rad)
export function sense(a,detail=true){
  const rig=a.f.placed,shoe=shoeProfiles(a.f)
  const P=n=>rig[n].p
  const p={head:P('head'),hips:P('hips')}
  const angles={},sole={},root=rig.head
  for(const side of sides){
    const at=n=>P(side+n),foot=rig[side+'Foot']
    const palm=mix(at('Hand'),at('MiddleProximal'),.68)
    p[side+'Palm']=palm
    p[side+'Elbow']=at('LowerArm')
    p[side+'Knee']=at('LowerLeg')
    p[side+'Foot']=foot.p
    sole[side]=foot.p[1]-(a.f.inSocks?.includes(side)?sockDepth:shoe)(side,foot.q)
    if(detail){
      angles[side+'Knee']=180-angle(at('UpperLeg'),at('LowerLeg'),at('Foot'))
      angles[side+'Elbow']=180-angle(at('UpperArm'),at('LowerArm'),at('Hand'))
      p[side+'Shoulder']=at('UpperArm')
      p[side+'Index']=a.f.rig.tip(side+'IndexDistal',rig)
    }
  }
  // Fingertip landmarks are measured on the solved finger chains. These
  // distances are between tip landmarks and differ from skin clearance.
  const end=(side,d)=>a.f.rig.tip(side+d+'Distal',rig)
  const mm=(x,y)=>Math.round(dist(x,y)*1000)
  const span=d=>mm(end('left',d),end('right',d))
  const pads={index:span('Index'),middle:span('Middle'),thumb:span('Thumb')}
  const curl={}
  for(const side of sides){
    const tip=end(side,'Index')
    const u=P(side+'IndexProximal'),m=P(side+'IndexIntermediate'),f=P(side+'IndexDistal')
    curl[side]=Math.round(100*clamp((1-dist(u,tip)/(dist(u,m)+dist(m,f)+dist(f,tip)))/.58))
    if(detail){
      pads[side+'Pinch']=mm(end(side,'Thumb'),tip)
      p[side+'Thumb']=end(side,'Thumb')
    }
  }
  const forward=rotate(root.q,[0,0,1])
  const points=Object.fromEntries(Object.entries(p).map(([k,v])=>[k,v.map(cm)]))
  return {cm:points,soleCm:{left:cm(sole.left),right:cm(sole.right)},
    tipsMm:pads,indexCurlPct:curl,
    signedSoleMm:Object.fromEntries(sides.map(k=>[k,Math.round(sole[k]*1000)])),
    feetOnFloor:sides.filter(s=>sole[s]>=-.003&&sole[s]<.015),bendDeg:angles,
    headPitch:Math.round(-Math.asin(clamp(forward[1],-1,1))/rad),
    headYaw:Math.round(Math.atan2(forward[0],forward[2])/rad)}
}
export function summarizeBody(b){
  const {cm:p,soleCm:s,feetOnFloor,gaze,headYaw,headPitch,bendDeg}=b
  const close=Object.fromEntries(Object.entries(b.tipsMm??{}).filter(([,v])=>v<=50))
  return {cm:p,...(Object.keys(close).length?{nearTipMarksMm:close}:{}),soleGapCm:[s.left,s.right],feetOnFloor,headYaw,headPitch,bendDeg,gaze}
}
export function startTrace(a){
  const s=sense(a,false)
  return {start:s,peak:{},frames:0,ranges:{},touching:Math.min(s.tipsMm.index,s.tipsMm.middle)<25,joins:0}
}
export function trace(a,t,s=sense(a,false)){
  t.frames++
  const b=t.start
  const gap=Math.min(s.tipsMm.index,s.tipsMm.middle)
  if(gap>62)t.touching=false
  if(!t.touching&&gap<25){t.joins++;t.touching=true}
  const channel=(k,v)=>{
    const q=t.ranges[k]??={min:v,max:v}
    q.min=Math.min(q.min,v);q.max=Math.max(q.max,v)
  }
  channel('headPitch',s.headPitch);channel('headYaw',s.headYaw)
  channel('fingertipGapMm',gap)
  for(const side of sides)channel(side+'IndexCurlPct',s.indexCurlPct[side])
  for(const k of keys){
    const v=s.cm[k],y=v[1],d=Math.round(dist(v,b.cm[k]))
    const e=t.peak[k]??={low:y,high:y,travelCm:0}
    e.low=Math.min(y,e.low);e.high=Math.max(y,e.high)
    e.travelCm=Math.max(e.travelCm,d)
  }
  for(const k of sides){
    const key=k+'Sole'
    t.peak[key]=Math.max(t.peak[key]??0,s.soleCm[k])
  }
}
export function finishTrace(a,t){
  const s=sense(a)
  trace(a,t,s)
  const change={}
  for(const k of keys){
    const v=s.cm[k],u=t.start.cm[k],r=t.peak[k]
    if(r.travelCm>=3)change[k]={start:u,end:v,peakY:r.high,minY:r.low,travelCm:r.travelCm}
  }
  const ranges={}
  for(const [k,{min,max}] of Object.entries(t.ranges)){
    if(k==='fingertipGapMm'?min>=50:max-min<(k.endsWith('Pct')?28:8))continue
    ranges[k]=[min,max]
  }
  if(t.joins)ranges.handClosures=t.joins
  return {samples:t.frames,changesCm:change,...(Object.keys(ranges).length?{ranges}:{}),solePeakCm:[t.peak.leftSole,t.peak.rightSole],soleEndCm:[s.soleCm.left,s.soleCm.right]}
}
export function signals(state){
  const b=state.body,s=b.senses,p=s.cm,t=state.contact.seat
  const a={heading:Math.round(b.yaw),rootX:cm(b.position[0]),rootZ:cm(b.position[2]),headYaw:s.headYaw,headPitch:s.headPitch,
    handsApart:Math.round(dist(p.leftPalm,p.rightPalm)),headY:p.head[1],hipsY:p.hips[1],
    feetDown:s.feetOnFloor.length,seated:t?.loaded?1:0}
  for(const k of sides){
    a[k+'Sole']=s.soleCm[k]
    for(const part of ['Palm','Knee','Elbow','Foot','Index']){
      const n=k+part
      for(const [i,c] of ['X','Y','Z'].entries())a[n+c]=p[n][i]
    }
    for(const part of ['Elbow','Knee'])a[k+part+'Bend']=s.bendDeg[k+part]
    a[k+'OverHead']=p[k+'Palm'][1]-p.head[1]
  }
  return a
}
// Predicate measurements include extrema for transient clips and end values
// for held targets, so a wave and a sustained raised arm are distinguishable.
export function changed(before,after,steps){
  const a=signals(before),b=signals(after),c={}
  for(const [k,n] of Object.entries(b)){
    if(!Number.isFinite(n)||!Number.isFinite(a[k]))continue
    if(Math.abs(n-a[k])>=(['feetDown','seated'].includes(k)?1:3))c[k]=[a[k],n]
  }
  const peaks={}
  for(const step of steps){
    const effect=step.effect
    if(!effect)continue
    for(const k of ['headPitch','headYaw']){
      const range=effect.ranges?.[k]
      if(range&&range[1]>Math.max(a[k],b[k])+4)peaks[k]=Math.max(peaks[k]??-180,range[1])
    }
    for(const [part,e] of Object.entries(effect.changesCm)){
      const k=part+'Y'
      if(e.peakY>=Math.max(a[k]??0,b[k]??0)+4)peaks[k]=Math.max(peaks[k]??0,e.peakY)
    }
    sides.forEach((side,i)=>{
      const k=side+'Sole',v=effect.solePeakCm[i]
      if(v>=Math.max(a[k],b[k])+3)peaks[k]=Math.max(peaks[k]??0,v)
    })
  }
  return {changed:c,peaks}
}
