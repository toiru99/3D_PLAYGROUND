// Body-scale kinematics. Internal poses stay in character space for the
// existing full-body, cloth and hair solvers. Only the root lives in the room.
import {add,sub,mul,undo,rotate,around,between,dot,cross,unit,slerp,blend,follow,mirror} from '../model/body/web/rules.js'
import {trackDuration} from './tracks.mjs'
import {Way} from '../model/body/web/way.js'
import {Mocap} from '../model/body/web/mocap.js'
import {sweep,blocking} from './world.mjs'
import {hands,axis} from './contract.mjs'
export const I=[0,0,0,1],Y=[0,1,0],zero=[0,0,0]
export const rad=Math.PI/180
export const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,n))
export const yawQ=deg=>around(Y,deg)
export const scale=(p,w)=>p.map(x=>x*w),len=v=>Math.hypot(...v)
export const smooth=x=>{x=clamp(x);return x*x*(3-2*x)}
export const ease=x=>{x=clamp(x);return x*x*x*(10+x*(6*x-15))}
export const normal=d=>((d+180)%360+360)%360-180
export const named=(ref,ctx)=>ref?.at??ctx.world.entities[ref?.target]?.at
export const local=(actor,v)=>rotate(yawQ(-actor.yaw),sub(v,actor.position))
export const worldAt=(actor,v)=>add(actor.position,rotate(yawQ(actor.yaw),v))
export const raw=p=>({...p,bones:{...p.bones},hips:[...(p.hips??zero)],clothContact:true,senseGround:true})
export const placed=(j,p)=>j.rig.place(j.rig.solve(p))
export function angle(j,p,n,i,value,relative=false){
  const old=j.read(p,n),a=old.slice(),bounds=j.rig.json.limits[n][axis[i]]
  a[i]=clamp(relative?old[i]+value:value,...bounds)
  j.write(p,n,a,old)
}
export function angles(j,p,n,values){
  const old=j.read(p,n),a=old.map((v,i)=>values[axis[i]]??v)
  j.write(p,n,a,old)
}
const rel=(parent,q)=>mul(undo(parent),q)
// During a standing weight shift, the knee rotates about its anatomical
// axis. Solve its flexion from the *bind vectors*, which already include
// a small pre-bend, before aiming the whole leg at the planted ankle.
// Clamping a free pole solution after the fact would move a planted foot.
export function plantLeg(j,p,side,foot){
  const a=side+'UpperLeg',b=side+'LowerLeg',c=side+'Foot'
  const at=placed(j,p),A=at[a],B=at[b],C=at[c],parent=at[j.rig.at[a].parent]
  const dir=sub(foot.p,A.p)
  const u=rotate(undo(A.q),sub(B.p,A.p)),v=rotate(undo(B.q),sub(C.p,B.p))
  const axis=rotate(j.frame(b),[1,0,0])
  const common=dot(u,axis)*dot(v,axis)
  const cos=dot(u,v)-common,sin=dot(u,cross(axis,v))
  const required=(dot(dir,dir)-dot(u,u)-dot(v,v))*.5-common
  const radius=Math.hypot(cos,sin)
  if(radius<1e-7)return
  const theta=(Math.atan2(sin,cos)+Math.acos(clamp(required/radius,-1,1)))/rad
  const hinge=around(axis,clamp(theta,...j.rig.json.limits[b].x))
  const vector=rotate(A.q,add(u,rotate(hinge,v)))
  const top=mul(between(vector,dir),A.q),shin=mul(top,hinge)
  p.bones[a]=rel(parent.q,top)
  p.bones[b]=hinge
  const shoe=j.rig.json.shoes?.[c]?.turn
  p.bones[c]=mul(rel(shin,foot.q),shoe?undo(shoe):I)
  for(const name of [a,c]){
    const angles=j.read(p,name),bounds=j.rig.json.limits[name]
    const limited=angles.map((v,i)=>clamp(v,...bounds['xyz'[i]]))
    if(limited.some((v,i)=>Math.abs(angles[i]-v)>.001))j.write(p,name,limited,angles)
  }
}
// Two-bone inverse kinematics on constant-length bones. Bend the elbow/knee in
// its natural plane; preserve wrist/sole orientation unless a caller overrides it.
export function limb(j,p,side,kind,target,pole,rotation,weight=1){
  const arm=kind==='Arm',a=side+'Upper'+kind,b=side+'Lower'+kind,c=side+(arm?'Hand':'Foot')
  const at=placed(j,p),A=at[a],B=at[b],C=at[c],base=at[j.rig.at[a].parent]
  const v=sub(target,A.p),l=len(v)
  if(l<1e-7||weight<=0)return
  const dir=unit(v),u=len(sub(B.p,A.p)),w=len(sub(C.p,B.p))
  const d=clamp(l,Math.abs(u-w)+.002,u+w-.00005),along=(u*u+d*d-w*w)/(2*d)
  const reject=t=>sub(t,scale(dir,dot(t,dir)))
  const proj=reject(sub(B.p,A.p)),bias=reject(pole)
  let n=unit(add(proj,scale(bias,arm?.27:.08)))
  if(len(n)<.01)n=unit(reject([side==='left'?1:-1,0,0]))
  const elbow=add(scale(dir,along),scale(n,Math.sqrt(Math.max(0,u*u-along*along))))
  const upper=mul(between(sub(B.p,A.p),elbow),A.q)
  const lower=mul(between(sub(C.p,B.p),sub(scale(dir,d),elbow)),B.q)
  p.bones[a]=slerp(p.bones[a]??I,rel(base.q,upper),weight)
  p.bones[b]=slerp(p.bones[b]??I,rel(upper,lower),weight)
  if(rotation){
    // place() includes the shoe last. Remove the bind rotation exactly once
    // when converting the planted sole back to an anatomical ankle target.
    const shoe=j.rig.json.shoes?.[c]?.turn
    const q=rel(lower,rotation)
    p.bones[c]=slerp(p.bones[c]??I,shoe?mul(q,undo(shoe)):q,weight)
  }
  const keys=rotation?[a,b,c]:[a,b]
  for(const k of keys){
    const value=j.read(p,k),bounds=j.rig.json.limits[k]
    const limited=value.map((v,i)=>clamp(v,...bounds[axis[i]]))
    if(limited.some((v,i)=>Math.abs(value[i]-v)>.001))j.write(p,k,limited,value)
  }
}
export function route(j,from,to,seconds,tempo){
  const way=new Way(j,from)
  way.to(to,0)
  while(way.last.plan)way.think(way.last.next)
  const a=way.last.via?way.last.from.t0:way.last.t0,span=way.last.t0+way.last.T-a
  const duration=Math.max(.12,seconds??(span*.001/tempo))
  return {duration,at:t=>raw(t>=duration?to:way.at(a+span*clamp(t/duration)))}
}
// Travel distance follows a bounded acceleration / cruise / braking profile.
// Sample the *existing* grounded clip by travelled metres, including its small
// lateral drift, and subtract exactly that root displacement from the local pose.
export function travel(length,speed){
  const ramp=Math.min(.42,Math.sqrt(length/2.7),speed/2.7)
  const peak=Math.min(speed,Math.sqrt(length*2.7)),flat=length/Math.max(peak,.00001)-ramp
  const duration=length>0?2*ramp+flat:0
  const easeIn=t=>peak*t*t/(2*Math.max(ramp,.00001))
  const at=t=>t<=0?0:t>=duration?length:t<ramp?easeIn(t):t<ramp+flat?peak*(t-ramp/2):length-easeIn(duration-t)
  return {duration,at}
}

const shoeCache=new WeakMap()
export function shoeProfiles(f){
  if(shoeCache.has(f))return shoeCache.get(f)
  const shoes={left:[],right:[]}
  f.outfit.scene.traverse(m=>{
    if(!m.isSkinnedMesh||!/^shoes(_mesh)?$/.test(m.name))return
    const p=m.geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const s=p.getX(i)>0?'left':'right',rest=f.rig.at[s+'Foot'].pos
      shoes[s].push(p.getX(i)-rest[0],p.getY(i)-rest[1],p.getZ(i)-rest[2])
    }
  })
  const profile=(side,[x,y,z,w])=>{
    const points=shoes[side]
    const a=2*(x*y+w*z),b=1-2*(x*x+z*z),c=2*(y*z-w*x)
    let low=Infinity
    for(let i=0;i<points.length;i+=3)low=Math.min(low,a*points[i]+b*points[i+1]+c*points[i+2])
    return Number.isFinite(low)?-low:f.rig.at[side+'Foot'].pos[1]
  }
  profile.points=shoes
  shoeCache.set(f,profile);return profile
}

// Choose a passing stance from the existing walk. A cycle can contain more
// than two steps. Contact anchors belong to the actual fitted mocap player.
// Start with the planted foot under the body, finish over another anchor.
// This prevents blending from rest into an arbitrary airborne clip frame.
function stridePlanner(a,play,total){
  const {j}=a,home=raw(a.poses.drawing),standing=placed(j,home)
  const period=play.delta[2]
  const marks=[]
  for(const [k,T] of play.tracks.entries()){
    for(let i=0;i<T.length;i++){
      if(!T[i]||(i&&T[i-1]))continue
      const z=T[i].p[2]
      if(z>=0&&z<period)marks.push({side:hands[k],z})
    }
  }
  marks.sort((a,b)=>a.z-b.z)
  const n=marks.length
  if(!n)throw Error('No ground contacts in walk')
  const sample=d=>raw(play.sample(play.clipDuration*d/period))
  for(const m of marks){
    const p=placed(j,sample(m.z))
    const other=m.side==='left'?'rightFoot':'leftFoot'
    m.score=Math.abs(p[other].p[2]-m.z)+Math.abs(p[other].p[1]-standing[other].p[1])
  }
  let first=marks.reduce((a,b)=>a.score<b.score?a:b)
  const index=marks.indexOf(first)
  const at=i=>{const k=index+i;return {...marks[k%n],z:marks[k%n].z+period*Math.floor(k/n)}}
  const count=Math.max(1,Math.ceil(total/(period/n*1.07)))
  const start=at(0),end=at(count),span=end.z-start.z
  const scaleZ=total/span
  const feet=hands.map(s=>s+'Foot')
  const shoe=shoeProfiles(a.f)

  const arm=j.rig.arm,swingScale=Math.min(1,Math.sqrt(scaleZ))
  const sign=start.side==='left'?1:-1
  const length=len(j.rig.rest.leftLowerLeg)+len(j.rig.rest.leftFoot)
  function step(distance,blendWeight=1,rest=home){
    const phase=distance/scaleZ,travel=start.z+phase
    const key=sample(travel)
    key.hips=sub(key.hips,scale(play.delta,travel/period))
    const src=placed(j,key)
    const pass=Math.cos(phase/span*count*Math.PI)
    key.hips[0]=(.022*sign*pass+.31*key.hips[0])*swingScale
    key.hips[2]*=scaleZ
    // Keep lateral weight shift and the angular arc of the original walk.
    // Map the foot trajectories into the new stride, not just the root.
    const w=clamp(blendWeight)
    const before=w<1?placed(j,rest):null
    const p=w<1?raw(blend(rest,key,w,arm)):key
    const out=placed(j,p)
    const air=hands.map((s,k)=>src[feet[k]].p[1]-shoe(s,src[feet[k]].q))
    const minAir=Math.max(0,Math.min(...air))
    const targets=[]
    for(const [i,s] of hands.entries()){
      const n=feet[i],foot=src[n],neutral=standing[n]
      const lifted=Math.max(0,air[i]-minAir)
      const q=w<1?slerp(before[n].q,foot.q,w):foot.q
      const forward=(s===start.side?1:smooth(phase/.12))*(s===end.side?1:smooth((span-phase)/.16))
      const z=neutral.p[2]+(foot.p[2]-neutral.p[2])*forward*scaleZ
      const x=neutral.p[0]+(i?-1:1)*Math.min(.021,lifted*.21)
      const xy=[x,shoe(s,q)+lifted*swingScale*w,z]
      if(w<1){
        xy[0]=before[n].p[0]*(1-w)+xy[0]*w
        xy[2]=before[n].p[2]*(1-w)+xy[2]*w
      }
      const thigh=out[s+'UpperLeg'].p
      const lateral=(xy[0]-thigh[0])**2+(xy[2]-thigh[2])**2
      const maxH=xy[1]+Math.sqrt(Math.max(.01,(length-.0004)**2-lateral))
      targets.push({s,xy,q,dy:maxH-thigh[1]})
    }
    p.hips[1]+=Math.min(0,...targets.map(a=>a.dy))
    for(const {s,xy,q} of targets)limb(j,p,s,'Leg',xy,[s==='left'?.055:-.055,0,1],q)
    p.floorWeight=1
    return p
  }
  return {step,scaleZ}
}

// For a displacement below half a walking step there is no full swing
// cycle to retime. Transfer the weight and take two closing steps, promoting
// one foot at a time and solving the same constant-length legs in world space.
function smallSteps(a,total){
  const j=a.j,rest=raw(a.poses.drawing),stand=placed(j,rest)
  const strength=Math.min(1,Math.sqrt(total/.31))
  const length=len(j.rig.rest.leftLowerLeg)+len(j.rig.rest.leftFoot)
  function step(distance,w=1,from=rest){
    const t=clamp(distance/total),wave=Math.sin(t*2*Math.PI)
    const p=raw(w===1?rest:blend(from,rest,w,j.rig.arm))
    const progress=smooth(t),load=wave*strength
    p.hips[0]+=.026*load*w
    p.hips[2]+=total*(progress-t)
    p.hips[1]-=.0095*Math.sin(Math.PI*t)**2*strength
    angle(j,p,'hips',1,6*load,true)
    angle(j,p,'upperChest',1,-4*load,true)
    for(const [i,s] of hands.entries()){
      angle(j,p,s+'UpperArm',0,(i?-1:1)*6.5*load,true)
    }
    const source=placed(j,p)
    const targets=hands.map((s,i)=>{
      const u=clamp(2*t-(i?0:1)),lift=Math.sin(Math.PI*u)**2*strength
      const foot=stand[s+'Foot'],pt=foot.p.slice()
      pt[2]+=total*smooth(u)-distance;pt[1]+=.045*lift
      pt[0]+=lift*(i?-.009:.009)
      const thigh=source[s+'UpperLeg'].p
      const lateral=(pt[0]-thigh[0])**2+(pt[2]-thigh[2])**2
      const dy=pt[1]+Math.sqrt(Math.max(.01,(length-.00015)**2-lateral))-thigh[1]
      return {s,pt,rotation:foot.q,dy}
    })
    p.hips[1]+=Math.min(0,...targets.map(a=>a.dy))
    for(const {s,pt,rotation} of targets)limb(j,p,s,'Leg',pt,[0,0,1],rotation)
    p.floorWeight=1
    return p
  }
  return {step,scaleZ:total/.89}
}
export function walkPlan(a,ctx,spec){
  const at=a.position.slice(),e=ctx.world.entities[spec.target]
  const [x,z]=spec.to??[e.at[0],e.at[2]]
  const delta=[x-at[0],0,z-at[2]],dist=len(delta)
  const stop=spec.stopDistance??(e?Math.max(.74,e.solid?blocking(e)+.04:0):0)
  const planned=Math.max(0,dist-stop),dir=unit(delta)
  const result=sweep(ctx.world.entities,at,add(at,scale(dir,planned)),ctx.world.layout)
  const total=result.distance
  const target=dist>1e-5?Math.atan2(dir[0],dir[2])/rad:a.yaw
  const turn=pivot(a,target,146*a.style.tempo)
  const short=total<.405
  const stride=total>.001?(short?smallSteps(a,total):stridePlanner(a,new Mocap(a.f,a.clips.walk_normal,{loop:true}),total)):null
  const speed=Math.min(spec.speed??clamp(1.08*a.style.tempo,.35,1.7),short?clamp(total*1.48,.085,.54):Math.max(.35,(stride?.scaleZ??1)*1.65))
  const curve=travel(total,speed)
  const out=raw(a.poses.drawing),enter=total>.001?(short?.16:.245):0,exit=total>.001?(short?.095:.26):0
  const t0=turn.duration+enter,duration=t0+curve.duration+exit
  const initial=turn.end
  const arm=a.j.rig.arm
  const plan={duration,hit:result.hit,total,planned,stop,target:e?.at.slice()??[x,0,z],
    at(t){
      if(t<turn.duration)return turn.at(t)
      a.yaw=normal(target)
      if(total<=.001)return raw(initial)
      const distance=curve.at(t-t0)
      const goal=add(at,scale(dir,distance))
      // World edits may place an obstacle after the step was scheduled.
      const sweepNow=sweep(ctx.world.entities,a.position,goal,ctx.world.layout)
      if(!plan.frozen&&sweepNow.hit){
        plan.hit=sweepNow.hit
        a.position=add(a.position,scale(dir,sweepNow.distance))
        plan.frozen={at:t,pose:raw(a.base)}
      }
      if(plan.frozen)return raw(blend(plan.frozen.pose,out,smooth((t-plan.frozen.at)/exit),arm))
      a.position=goal
      if(t<t0)return stride.step(0,smooth((t-turn.duration)/enter),initial)
      if(t>=t0+curve.duration)return stride.step(total,1-smooth((t-t0-curve.duration)/exit),out)
      return stride.step(distance)
    }}
  return plan
}
// Alternating support: turn in small steps. The stance foot is fixed in room
// space while its partner follows an arc and gets height only on the swing.
export function pivot(a,target,rate){
  const start=a.yaw,d=normal(target-start),from=raw(a.base),j=a.j
  const count=Math.max(1,Math.ceil(Math.abs(d)/43)),time=Math.max(.32,Math.abs(d)/(count*rate)*1.35)
  const duration=Math.abs(d)<.08?0:count*time
  const rest=placed(j,from)
  const canStep=Math.abs(d)>7&&rest.hips.p[1]>.69&&hands.every(s=>rest[s+'Foot'].p[1]<.16)
  const end=raw(from)
  const at=t=>{
    if(!duration||t>=duration){a.yaw=normal(target);return raw(end)}
    const f=t/time,k=Math.min(count-1,Math.floor(f)),phase=f-k
    const yaw=start+(k+smooth(phase))*d/count
    a.yaw=normal(yaw)
    const p=raw(from)
    const side0=d>0?'left':'right',s=side0==='left'?1:-1
    const weight=Math.sin(phase*2*Math.PI)
    const strength=clamp(Math.abs(d)/30)
    if(canStep){
      p.hips[0]-=.026*s*weight*strength
      p.hips[1]-=.014*strength*Math.sin(Math.PI*phase)**2
      for(const side of hands){
        const foot=rest[side+'Foot'],u=clamp(phase*2-(side===side0?0:1))
        const q=yawQ(start+(k+smooth(u))*d/count-yaw)
        const point=rotate(q,foot.p)
        point[1]+=.048*strength*Math.sin(Math.PI*u)**2
        limb(j,p,side,'Leg',point,[side==='left'?.1:-.1,0,1],mul(q,foot.q))
      }
    }
    angle(j,p,'chest',1,4*s*Math.sin(phase*2*Math.PI)*strength,true)
    angle(j,p,'head',1,9*s*Math.sin(phase*Math.PI)*strength,true)
    return p
  }
  return {duration,at,end}
}
export function basePlan(a,ctx,step){
  const speed=a.style.tempo
  if(step.move)return walkPlan(a,ctx,step.move)
  let base
  if(a.clips[step.clip]?.procedural){
    const rest=raw(a.base)
    base={duration:trackDuration(a.clips[step.clip])/speed,at:()=>raw(rest)}
  }else if(step.clip){
    const n=step.clip,clip=a.clips[n],loop=!!clip.loopDelta
    if(n==='turn_left_90'&&!step.turn)return pivot(a,a.yaw+90,112*speed)
    const fadeIn=step.blend??(.49/speed)
    const player=new Mocap(a.f,clip,{loop,rest:a.base,fadeIn:fadeIn*speed,fadeOut:.52,
      contactEntry:true,endPose:n==='sit_down'?a.poses.sit:n==='stand_up'?a.poses.drawing:a.base})
    if(loop){
      const hold=Math.max(player.clipDuration,(step.duration??0)*speed-player.fadeIn-player.fadeOut)
      player.stop(player.fadeIn+hold)
      player.endPose.hips=add(a.base.hips??zero,scale(clip.loopDelta,hold/player.clipDuration))
    }
    const duration=player.duration/speed
    base={duration,at(t){
      const time=t*speed,p=raw(player.at(time))
      if(loop)p.hips=sub(p.hips,scale(clip.loopDelta,clamp(time-player.fadeIn,0,player.stopTime-player.fadeIn)/player.clipDuration))
      return p
    }}
  }else if(step.pose||step.release?.includes('body')){
    base=route(a.j,a.base,raw(a.poses[step.pose??'drawing']),step.blend,speed)
  }
  if(step.turn){
    const p=named(step.turn,ctx)
    const target=step.turn.yaw??Math.atan2(p[0]-a.position[0],p[2]-a.position[2])/rad
    const turn=pivot(a,target,step.turn.rate??138*speed)
    if(!base)return turn
    return {duration:turn.duration+base.duration,at(t){if(t<turn.duration)return turn.at(t);a.yaw=normal(target);return base.at(t-turn.duration)}}
  }
  return base
}
