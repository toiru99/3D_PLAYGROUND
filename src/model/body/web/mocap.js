import {bindSoma} from './somaBinding.js'
// Retargeted motion in this character's local XYZW convention, before the
// shoe pitch in Rig.solve(). Time in seconds, root displacements in metres.
//   const m = new Mocap(figure, data, {fadeIn:.3, fadeOut:.35})
//   figure.pose(m.at(elapsedSeconds), dt)
// sample(t) samples clip time alone. at(t) includes both transitions.
// Pass a Figure for exact fitted soles, or a Rig for neutral ankle heights.
import { add, sub, dot, unit, mul, undo, rotate, between, slerp, sound } from './rules.js'
import { Joints } from './joints.js'
import { Way } from './way.js'
import { heelRoll } from './soleTransfer.js'

const I=[0,0,0,1], ZERO=[0,0,0], SIDES=['left','right']
const length=v=>Math.hypot(...v)
const scale=(v,k)=>v.map(x=>x*k)
const lerp=(a,b,u)=>add(a,scale(sub(b,a),u))
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x))
const ease=x=>{const t=clamp(x);return t*t*(3-2*t)}
const mod=(i,n)=>((i%n)+n)%n
const finite=x=>{if(!Number.isFinite(x))throw TypeError('Expected finite seconds or distance');return x}
function vector(x,size,label){
  if(x?.length!==size||!Array.from(x).every(Number.isFinite))throw TypeError('Invalid '+label)
  return Array.from(x)
}
function readPose(frame){
  if(!frame||typeof frame!=='object')throw TypeError('Invalid mocap frame')
  const bones={}
  for(const [n,q] of Object.entries(frame.bones??{}))bones[n]=sound(vector(q,4,n))
  return {bones,hips:vector(frame.hips??ZERO,3,'hips'),clothContact:true}
}
function interpolate(a,b,u){
  const bones={}
  for(const n of new Set([...Object.keys(a.bones),...Object.keys(b.bones)]))
    bones[n]=slerp(a.bones[n]??I,b.bones[n]??I,u)
  return {bones,hips:lerp(a.hips,b.hips,u),clothContact:true}
}
function translated(p,d){return {...p,hips:add(p.hips,d)}}

// Rigid shoe vertices in the ankle frame with the fixed shoe pitch baked
// into their rest offsets. This matches footContact.js without solving or
// mutating the full character rig during interpolation.
function prepareLeg(rig,figure,s){
  const [upper,lower,foot]=['UpperLeg','LowerLeg','Foot'].map(n=>s+n)
  if(![upper,lower,foot].every(n=>rig.rest[n]))throw Error('Incomplete leg '+s)
  const sole=[],q=rig.json.shoes?.[foot]?.turn??I
  figure?.outfit?.scene.traverse(m=>{
    if(!m.isSkinnedMesh||!/^shoes(_mesh)?$/.test(m.name))return
    const p=m.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      if((s==='left')!==(p.getX(i)>0))continue
      const local=sub([p.getX(i),p.getY(i),p.getZ(i)],rig.at[foot].pos)
      sole.push(...rotate(q,local))
    }
  })
  return {s,upper,lower,foot,rest:rig.rest,sole,heel:rig.at[foot].pos[1],
    a:length(rig.rest[lower]),b:length(rig.rest[foot])}
}
function ankleHeight(leg,[x,y,z,w]){
  if(!leg.sole.length)return leg.heel
  const a=2*(x*y+z*w),b=1-2*(x*x+z*z),c=2*(y*z-x*w)
  let height=0
  for(let i=0;i<leg.sole.length;i+=3)
    height=Math.max(height,-a*leg.sole[i]-b*leg.sole[i+1]-c*leg.sole[i+2])
  return height
}
function forward({rest,upper,lower,foot},{bones,hips}){
  const root=bones.hips??I
  const thigh=mul(root,bones[upper]??I),shin=mul(thigh,bones[lower]??I)
  const h=add(add(rest.hips,hips),rotate(root,rest[upper]))
  const k=add(h,rotate(thigh,rest[lower]))
  const p=add(k,rotate(shin,rest[foot]))
  return {root,thigh,shin,h,k,p,q:mul(shin,bones[foot]??I)}
}
function yaw(q){
  const [x,,z]=rotate(q,[0,0,1])
  const half=.5*Math.atan2(x,z)
  return [0,Math.sin(half),0,Math.cos(half)]
}

// Build one stationary support frame for each stance. Choosing an anchor
// from the whole run avoids foot drift, even under seeking or dropped frames.
// Contacts can be [[L,R], ...], [{left, right}, ...] or {left:[],right:[]}.
function contactTrack(m,leg,{contacts,frames},j){
  const n=m.frames.length, raw=m.frames.map(p=>forward(leg,p))
  const confidence=raw.map(({p},i)=>{
    const row=contacts?.[i]??frames[i].contacts
    const v=row?.[j]??row?.[leg.s]??contacts?.[leg.s]?.[i]
    if(v!=null)return clamp(finite(Number(v)))
    if(contacts)return 0
    const first=Math.max(0,i-1),last=Math.min(n-1,i+1)
    const speed=length(sub(raw[last].p,raw[first].p))*m.fps/Math.max(1,last-first)
    const high=p[1]-m.floor-leg.heel
    return (1-ease((high-.014)/.033))*(1-ease((speed-.17)/.38))
  })
  const hard=confidence.map(x=>x>=m.threshold)
  const boundary=m.loop?hard.indexOf(false):-1
  const start=boundary<0?0:boundary, track=new Array(n)
  for(let i=start;i<start+n;){
    if(!hard[i%n]){i++;continue}
    const begin=i
    let sum=0,p=[0,0,0],q=I
    while(i<start+n&&hard[i%n]){
      const k=i%n,w=confidence[k],f=raw[k]
      sum+=w
      p=add(p,scale(add(f.p,scale(m.delta,Math.floor(i/n))),w))
      q=slerp(q,yaw(f.q),w/sum)
      i++
    }
    p=scale(p,1/sum)
    p[1]=m.floor+ankleHeight(leg,q)
    for(let t=begin;t<i;t++)
      track[t%n]={p:sub(p,scale(m.delta,Math.floor(t/n))),q}
  }
  return track
}
function contact(m,j,u){
  const track=m.tracks[j],n=track.length
  function get(i){
    if(!m.loop&&(i<0||i>=n))return null
    const a=track[mod(i,n)]
    return a?{p:add(a.p,scale(m.delta,Math.floor(i/n))),q:a.q,i}:null
  }
  const floor=Math.floor(u),ceil=Math.ceil(u)
  const radius=m.rampFrames
  let a=get(floor),b=get(ceil)
  if(a&&b)return {...a,w:1}
  // Blend into and out of contact on the free side of the boundary.
  // Short swings use at most half their available time at each end.
  for(let k=1;k<=2*radius&&(!a||!b);k++){
    a??=get(floor-k)
    b??=get(ceil+k)
  }
  if(!a&&!b)return null
  const nearest=(!b||a&&u-a.i<b.i-u)?a:b
  const width=a&&b?Math.min(radius,(b.i-a.i)/2):radius
  const w=1-ease(Math.abs(u-nearest.i)/width)
  return w?{...nearest,w}:null
}

// Keep the original bend plane and twists. Transporting the knee pole
// onto the new hip-ankle axis avoids flipping it under lateral hip motion.
function solveLeg(leg,pose,target){
  const {root,thigh,shin,h,k,p}=forward(leg,pose)
  const old=unit(sub(p,h)),axis=unit(sub(target.p,h))
  if(length(axis)<1e-8)return
  const d=clamp(length(sub(target.p,h)),Math.abs(leg.a-leg.b)+1e-7,leg.a+leg.b-1e-7)
  const along=(d*d+leg.a*leg.a-leg.b*leg.b)/(2*d)
  const bend=Math.sqrt(Math.max(0,leg.a*leg.a-along*along))
  const upper=sub(k,h)
  let pole=sub(upper,scale(old,dot(old,upper)))
  if(length(pole)<.001){
    const front=rotate(root,[0,0,1])
    pole=sub(front,scale(old,dot(old,front)))
    if(length(pole)<1e-6)pole=[0,1,0]
  }
  pole=rotate(between(old,axis),unit(pole))
  const nextUpper=add(scale(axis,along),scale(pole,bend))
  const nextLower=sub(scale(axis,d),nextUpper)
  const up=mul(between(upper,nextUpper),thigh)
  const down=mul(between(sub(p,k),nextLower),shin)
  pose.bones[leg.upper]=mul(undo(root),up)
  pose.bones[leg.lower]=mul(undo(up),down)
  pose.bones[leg.foot]=mul(undo(down),target.q)
}
function support(m,pose,targets){
  // Resolve shared pelvis height before solving either leg. Leave both
  // lengths unchanged and limit the correction for unreachable input.
  let drop=0
  for(const [j,leg] of m.legs.entries()){
    const {h,p,q}=forward(leg,pose),t=targets[j]??{p,q}
    const floor=m.floor+ankleHeight(leg,t.q)
    if(t.p[1]<floor){t.p=[t.p[0],floor,t.p[2]];targets[j]=t}
    if(!targets[j])continue
    const [x,y,z]=sub(h,t.p),reach=leg.a+leg.b-.00008
    const height=Math.sqrt(Math.max(0,reach*reach-x*x-z*z))
    drop=Math.max(drop,y-height)
  }
  if(drop>0)pose.hips[1]-=Math.min(m.maxDrop,drop)
  for(const [j,leg] of m.legs.entries()){
    // Keep the free ankle at its original world height if the opposite
    // support forced the pelvis down, retaining the original toe clearance.
    if(!targets[j]&&drop>0){
      const {p,q}=forward(leg,pose)
      p[1]+=Math.min(m.maxDrop,drop)
      targets[j]={p,q}
    }
    if(targets[j])solveLeg(leg,pose,targets[j])
  }
  return pose
}

// Transitions blend the upper body directly. If the starting stance
// differs from the destination stance, step one foot at a time.
function transition(m,a,b,t){
  if(t<=0)return readPose(a)
  if(t>=1)return readPose(b)
  const u=ease(t),pose=interpolate(a,b,u)
  const legs=m.legs.map(leg=>[forward(leg,a),forward(leg,b)])
  // Transfer load from the planted shoe to the shoe that will land.
  // A fixed left-first order can lift the supporting foot while the
  // opposite ankle is already in the air at the start of a recorded step.
  const gaps=legs.map((ends,j)=>ends.map(({p,q})=>Math.max(0,p[1]-m.floor-ankleHeight(m.legs[j],q))))
  const costs=[gaps[1][0]+gaps[0][1],gaps[0][0]+gaps[1][1]]
  const first=costs[0]<=costs[1]?0:1
  const grounded=costs[first]<.012
  if(grounded&&m.floor===0)pose.floorWeight=1
  const targets=legs.map(([from,to],j)=>{
    const d=sub(to.p,from.p),travel=Math.hypot(d[0],d[2])
    const fraction=grounded?ease(2*t-(j===first?0:1)):travel>.018?ease((t-.38*j)/.62):u
    const p=lerp(from.p,to.p,fraction)
    if(travel>.018)p[1]+=Math.min(.04,travel*.32)*Math.sin(Math.PI*fraction)
    return {p,q:slerp(from.q,to.q,fraction)}
  })
  return support(m,pose,targets)
}

// Blending just the ankle targets across a deep fold can carry a shin
// through the opposite calf, or lift the knee through the waist seam.
// When the legs are folded or a cuff passes the head or the other wrist,
// use the support/contact path of the pose gallery. The recorded clip
// itself still starts at its exact frame 0.
function supportedEntry(player,rig){
  const low=player.legs.every(leg=>{
    const {p,h}=forward(leg,player.rest)
    return length(sub(p,h))<.76*(leg.a+leg.b)
  })
  const goal=player.sample(0)
  if(!low&&!heelRoll(rig,player.rest)){
    // Use the raw skeleton for a quick broad phase. This is computed once
    // per clip launch. The full per-frame skin contact pass is independent.
    const approaching=t=>{
      const p=rig.place(rig.solve(t?interpolate(player.rest,goal,t):player.rest))
      const a=p.leftHand.p,b=p.rightHand.p,c=p.head.p
      return length(sub(a,b))<.145||Math.min(length(sub(a,c)),length(sub(b,c)))<.165
    }
    if(![0,.2,.4,.6,.8,1].some(approaching))return
  }
  const way=new Way(new Joints(rig),player.rest)
  way.to(goal,0)
  while(way.last.plan)way.think(way.last.next)
  const w=way.last,first=w.via?w.from.t0:w.t0,duration=w.t0+w.T-first
  player.fadeIn=Math.max(player.fadeIn,duration/1000)
  return t=>({...way.at(first+t*duration),clothContact:true})
}

export class Mocap {
  constructor(figureOrRig,data,options={}){
    const figure=figureOrRig?.rig?figureOrRig:null
    const rig=figure?.rig??figureOrRig
    if(!rig?.rest?.hips)throw TypeError('Expected Figure or Rig')
    if(!Array.isArray(data?.frames)||!data.frames.length||!(finite(data.fps)>0))
      throw TypeError('Expected nonempty frames and positive fps')
    data=this.clipData=bindSoma(rig,data)
    this.fps=data.fps
    this.frames=data.frames.map(readPose)
    this.loop=options.loop??data.loop??false
    this.delta=this.loop?vector(options.loopDelta??data.loopDelta??ZERO,3,'loopDelta'):ZERO
    if(this.delta[1]!==0)throw TypeError('loopDelta must be horizontal')
    this.floor=finite(options.floor??0)
    this.maxDrop=clamp(finite(options.maxDrop??.10),0,.30)
    this.threshold=clamp(finite(options.threshold??.5),.001,1)
    this.rampFrames=clamp(finite(options.contactBlend??.085)*this.fps,1,this.frames.length)
    this.legs=SIDES.map(s=>prepareLeg(rig,figure,s))
    this.tracks=this.legs.map((leg,j)=>contactTrack(this,leg,data,j))
    this.fadeIn=Math.max(0,finite(options.fadeIn??0))
    this.fadeOut=Math.max(0,finite(options.fadeOut??0))
    this.rest=readPose(options.rest??{})
    if(options.contactEntry&&options.rest?.senseGround)this.rest.senseGround=true
    this.endPose=options.endPose?readPose(options.endPose):null
    this.clipDuration=(this.frames.length-(this.loop?0:1))/this.fps
    if(options.contactEntry&&this.fadeIn>0&&this.floor===0&&figure?.outfit?.scene.visible)
      this.entry=supportedEntry(this,rig)
    this.stopTime=this.loop?Infinity:this.fadeIn+this.clipDuration
  }
  get duration(){return this.stopTime+this.fadeOut}
  sample(seconds){
    const n=this.frames.length
    const u=clamp(finite(seconds)*this.fps,0,this.loop?Infinity:n-1)
    const i=Math.floor(u)
    const frame=k=>translated(this.frames[k%n],scale(this.delta,Math.floor(k/n)))
    const pose=interpolate(frame(i),frame(i+1),u-i)
    let stance=0
    const targets=this.legs.map((leg,j)=>{
      const hit=contact(this,j,u)
      if(!hit)return null
      stance=Math.max(stance,hit.w)
      const raw=forward(leg,pose)
      return {p:lerp(raw.p,hit.p,hit.w),q:slerp(raw.q,hit.q,hit.w)}
    })
    if(this.floor===0&&stance>0){
      // Confidence dips between heel strike and toe-off. When both
      // contact windows are present and a shoe is still within a sole
      // thickness of the floor, transfer support without a small hop.
      if(stance<1&&targets[0]&&targets[1]){
        const height=Math.min(...targets.map(({p,q},j)=>p[1]-ankleHeight(this.legs[j],q)))
        stance=Math.max(stance,1-ease((height-.008)/.01))
      }
      pose.floorWeight=stance
    }
    return support(this,pose,targets)
  }
  playing(seconds){
    if(this.entry&&seconds<this.fadeIn)return this.entry(seconds/this.fadeIn)
    if(seconds<this.fadeIn)return transition(this,this.rest,this.sample(0),seconds/this.fadeIn)
    return this.sample(seconds-this.fadeIn)
  }
  at(seconds){
    const t=Math.max(0,finite(seconds))
    if(t<=this.stopTime||!this.fadeOut)return this.playing(Math.min(t,this.stopTime))
    const last=this.playing(this.stopTime)
    const end=this.endPose??{...this.rest,hips:[last.hips[0],this.rest.hips[1],last.hips[2]]}
    return t>=this.duration?readPose(end):transition(this,last,end,(t-this.stopTime)/this.fadeOut)
  }
  stop(seconds){
    this.stopTime=clamp(finite(seconds),0,this.stopTime)
    return this.duration
  }
}
