// Interaction affordances are capabilities advertised by observed entities.
// All contact poses are retargeted in metres. No dialogue string, object ID
// or display name determines an action, an arrival, or its confirmation.
import {add,sub,rotate,mul,undo,slerp,blend,between,unit,dot} from '../model/body/web/rules.js'
import {local,worldAt,normal,yawQ,placed,limb,angle,scale,raw,clamp,smooth,ease,len,I} from './motor.mjs'
import {distance} from './supports.mjs'
import {hasShoe} from './socks.mjs'
import {handleMotion,steadyGrip,withdraw} from './cup-motion.mjs'
import {sipPlan,drink,finishSip} from './sip.mjs'
import {graspFrame,grip,sipCount,holdVector} from './vessel.mjs'
import {fingers} from './contract.mjs'

export const skills={
  person:['pat','high_five','hold_hands','hug','offer'],
  button:['press'],curtain:['open','close'],book:['page','open','close'],cup:['take','sip'],coaster:['place']
}
const handleOffset=grip
const signOf=hand=>hand==='left'?1:-1
const sq=(v)=>v*v
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const mix=(a,b,w)=>a.map((x,i)=>x+(b[i]-x)*w)
const isVec=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)
export function station(e,hand='right'){
  const type=e?.kind==='person'?'person':e?.facts?.interaction
  if(!Object.hasOwn(skills,type))return null
  const f=e.facts??{},yaw=normal((e.yaw??180)+180)
  const sign=signOf(hand)
  const center=isVec(f.handle)?f.handle:e.at
  const lifted=type==='coaster'||type==='cup'
  const at=lifted?add(center,rotate(yawQ(yaw),f.gripTurn?rotate(f.gripTurn,handleOffset(hand)):holdVector(handleOffset(hand),f.tilt??0,f.spin??0))):center
  // Pick a vantage with the required contact just in front of the
  // chosen shoulder. A person is represented by a body around the eye
  // marker, so facing, stature and shoulder width survive relocation.
  const personal=type==='person'
  const reach=personal?clamp((e.radius??.20)+.323,.51,.79):lifted?.434:.473
  const dx=personal?0:sign*(lifted?.143:.178)
  const shift=rotate(yawQ(yaw),[-dx,0,-reach])
  const stand=[at[0]+shift[0],at[2]+shift[2]]
  return {type,yaw,stand,center,at:at.slice(),use:skills[type],hand}
}
export function choices(e,world,held){
  const st=station(e)
  if(!st)return null
  const {type,yaw,stand,use}=st
  const actions=use.filter(k=>{
    if(type==='curtain')return k===(world.facts[e.facts.stateKey]===false?'open':'close')
    if(k==='sip')return !!held&&!!e.facts?.carried&&sipCount(e)>0
    if(k==='take')return !held&&!e.facts?.carried
    if(k==='open'&&world.facts[e.facts?.stateKey]>0)return false
    if(['close','page'].includes(k)&&world.facts[e.facts?.stateKey]===0)return false
    if(k==='offer'||k==='place')return !!held
    if(k==='hug')return !held
    return true
  })
  const v=e.facts?.stateKey
  const status=v&&Object.hasOwn(world.facts,v)?world.facts[v]:e.facts?.state
  return {use:actions,yaw,stand,status:status??e.facts?.rest}
}
export function palmPoint(P,side){
  return mix(P[side+'Hand'].p,P[side+'MiddleProximal'].p,.68)
}
const armInfo=new WeakMap()
function palmAxes(a,side){
  let axes=armInfo.get(a)
  if(!axes)armInfo.set(a,axes={})
  if(axes[side])return axes[side]
  const get=n=>a.j.rig.at[side+n].pos
  const offset=scale(sub(get('MiddleProximal'),get('Hand')),.68)
  const span=sub(get('IndexProximal'),get('LittleProximal'))
  return axes[side]={offset,forward:unit(offset),normal:unit(scale(cross(offset,span),signOf(side)))}
}
// Orient a palm, solve its shoulder/elbow chain, measure the wrist after
// joint limits, then use the residual to refine the grasp point.
export function alignHand(a,p,side,target,axis,normal,pole){
  const j=a.j,basis=palmAxes(a,side)
  const aim=unit(axis),palm=unit(sub(normal,scale(aim,dot(normal,aim))))
  const r=between(basis.forward,aim)
  const n=rotate(r,basis.normal)
  const q=mul(between(n,palm),r)
  let wrist=sub(target,rotate(q,basis.offset))
  const hint=pole??[signOf(side)*.52,-.72,-.54]
  const start=raw(p)
  for(let k=0;k<3;k++){
    if(k){
      const residual=sub(target,palmPoint(placed(j,p),side))
      if(len(residual)<.003)break
      wrist=add(wrist,scale(residual,.92))
      for(const part of ['UpperArm','LowerArm','Hand'])p.bones[side+part]=start.bones[side+part]??I
    }
    limb(j,p,side,'Arm',wrist,hint,q)
  }
}
function curl(a,p,side,amount,spread=0){
  for(const [i,k] of fingers.entries()){
    const b=side+k[0].toUpperCase()+k.slice(1)
    const first=i===0?'Metacarpal':'Proximal'
    for(const n of [first,'Intermediate','Distal']){
      if(i===0&&n==='Intermediate')continue
      const name=b+n
      const flat=a.poses.flat.bones[name]??I
      const open=spread>0?slerp(flat,a.poses.spread.bones[name]??flat,spread):flat
      p.bones[name]=slerp(open,a.poses.fist.bones[name]??I,Array.isArray(amount)?amount[i]:amount)
    }
  }
}
function handsFor(spec,st){
  const kind=spec.kind,hand=spec.hand??'right',sign=signOf(hand)
  const palm=(side,x,y,z,d,n,g)=>({side,offset:[x,y,z],axis:d,normal:n,curl:g})
  if(kind==='hug'){
    return [1,-1].map((s,i)=>palm(i?'right':'left',s*.212,-.162-i*.027,-.142,[-s*.43,.456,.83],[-s,.248,-.13],[.22,.076,.091,.13,.158]))
  }
  if(kind==='pat')return [palm(hand,sign*.142,-.177,-.17,[-sign*.58,.01,.83],[0,-1,0],.14)]
  if(kind==='high_five')return [palm(hand,sign*.165,-.072,-.235,[0,1,.16],[0,0,1],0)]
  if(kind==='hold_hands')return [palm(hand,sign*.154,-.357,-.247,[-sign*.23,.17,1],[-sign,.78,.16],[.18,.32,.418,.484,.455])]
  if(kind==='offer')return [palm(hand,sign*.135,-.331,-.221,[0,-.48,1],[-sign,0,0],.51)]
  if(kind==='press'||st.type==='curtain')return [{...palm(hand,0,.004,0,[0,-.66,1],[0,-1,-.3],[.35,.04,.72,.79,.78]),digit:true}]
  if(kind==='page'||kind==='open'||kind==='close')
    return [{...palm(hand,0,.004,0,[0,-.45,1],[0,-1,-.1],[.22,.1,.13,.26,.36]),digit:true}]
  return [palm(hand,0,0,0,[0,-.25,1],[-sign,0,0],[.45,.47,.52,.55,.56])]
}
export function engage(a,ctx,spec){
  const entity=ctx.world.entities[spec.target]
  const mode=spec.kind,hand=spec.hand??'right',st=station(entity,hand)
  const from=raw(a.held?a.intent:a.base)
  const invalid=(error,info)=>({duration:.15,error,info,at:()=>raw(from)})
  if(!st?.use.includes(mode))return invalid('no_affordance')
  if(mode==='sip')return sipPlan(a,ctx,spec,invalid)
  if(a.support)return invalid('stand_first')
  const gap=distance(st.stand,a.position),yawError=normal(st.yaw-a.yaw)
  if(gap>.056||Math.abs(yawError)>8)return invalid('approach_before_contact',{distanceCm:Math.round(gap*100),yawError})
  if(['place','offer'].includes(mode)&&!a.held)return invalid('empty_hands')
  if(mode==='take'&&a.held)return invalid('hand_busy')
  if(a.held&&(a.held.side!==hand||!['offer','place'].includes(mode)))return invalid('occupied_hand')
  if(!choices(entity,ctx.world,a.held).use.includes(mode))return invalid('unavailable_now')
  const goals=handsFor(spec,st).map(h=>({...h,point:add(st.at,rotate(yawQ(st.yaw),h.offset))}))
  const social=st.type==='person'
  const vessel=['take','offer','place'].includes(mode)
  const beginPosition=vessel?palmPoint(a.f.placed,hand):null
  const seconds={take:1.95,place:1.53,offer:1.22,pat:2.07,hug:1.66,high_five:1.3,hold_hands:1.39,press:1.04,page:1.25,open:1.24,close:1.24}
  const duration=(seconds[mode]??1.31)/a.style.tempo
  const neutral=raw(a.poses.drawing)
  const norm=normal(st.yaw-a.yaw)
  // In socks the solver lowers the root with the heel. Account for that
  // physical change before solving world-space contact.
  const lift=hasShoe(a,'left')||hasShoe(a,'right')?0:.061
  const at=time=>{
    const t=clamp(time/duration)
    const k=ease(t/(mode==='pat'?.386:.745))
    const wave=t<.39||t>.965?0:sq(Math.sin(2*pi*(t-.39)/.575))
    const p=raw(neutral)
    const lean=social?(mode==='hug'?10:mode==='pat'?8:4):clamp((vessel?30:22)+(.984-st.at[1]-lift)*122,13,49)
    angle(a.j,p,'spine',0,.31*lean)
    angle(a.j,p,'chest',0,.38*lean)
    angle(a.j,p,'upperChest',0,.31*lean)
    angle(a.j,p,'neck',0,(social?-.57:.27)*lean)
    angle(a.j,p,'head',0,social?-lean*.22:7)
    const reach=smooth((t-.2)/.625)
    if(social){
      const handSide=signOf(hand)
      const touch=smooth((t-.08)/.71)
      const both=mode==='hug'
      angle(a.j,p,'upperChest',1,(both?1.2:-.86*handSide)*touch)
      angle(a.j,p,'neck',2,(both?-6.6:2.7*handSide)*touch)
      angle(a.j,p,'head',2,(both?-6.3:mode==='high_five'?1.2:3.4*handSide)*touch)
      if(both)angle(a.j,p,'head',1,7.1*touch)
    }
    for(const h of goals){
      if(vessel)continue
      const s=signOf(h.side)
      const pos=local(a,h.point)
      pos[1]+=lift
      if(mode==='pat')pos[1]+=.073*wave
      if(mode==='hug')pos[0]+=s*.148*(1-reach)
      if(mode==='high_five')pos[2]-=.134*(1-smooth((t-.53)/.24))
      if(mode==='press'||st.type==='curtain'||st.type==='coaster'||st.type==='cup')pos[1]+=.122*(1-reach)
      if(st.type==='coaster')pos[1]+=.06*Math.sin(pi*reach)
      if(st.type==='book'){
        pos[0]+=s*.144*(1-reach)
        pos[1]+=.093*Math.sin(pi*reach)
      }
      const phi=yawQ(norm)
      const axis=rotate(phi,h.axis),normal=rotate(phi,h.normal)
      const hint=mode==='hug'?[s*1.1,-.12,.12]:undefined
      const saved=raw(p)
      curl(a,p,h.side,h.curl,mode==='hug'?.34:social?.18:0)
      let target=pos
      if(h.digit){
        // Reach the actual switch/page with the pad of the index finger.
        target=sub(pos,scale(unit(axis),.091))
        for(let retry=0;retry<2;retry++){
          alignHand(a,p,h.side,target,axis,normal,hint)
          const tip=a.j.rig.tip(h.side+'IndexDistal',placed(a.j,p))
          const offset=sub(pos,tip)
          for(const b of ['UpperArm','LowerArm','Hand'])p.bones[h.side+b]=saved.bones[h.side+b]??I
          target=add(target,offset)
        }
      }
      alignHand(a,p,h.side,target,axis,normal,hint)
    }
    return k>=1?p:raw(blend(from,p,k,a.j.rig.arm))
  }
  return {duration,at,goals,st,contact:mode,vessel,beginPosition}
}
const pi=Math.PI
export function contactResult(a,ctx,spec){
  const {plan}=a
  if(plan.error)return {reached:false,reason:plan.error,details:plan.info}
  if(spec.kind==='sip')return finishSip(a,ctx,spec)
  const e=ctx.world.entities[spec.target]
  if(!e)return {reached:false,reason:'missing_target'}
  const st=station(e,spec.hand??'right')
  if(!st||len(sub(st.at,plan.st.at))>.012||Math.abs(normal(st.yaw-plan.st.yaw))>2)return {reached:false,reason:'target_moved'}
  const palms=plan.goals.map(g=>{
    const actual=worldAt(a,g.digit?a.j.rig.tip(g.side+'IndexDistal',a.f.placed):palmPoint(a.f.placed,g.side))
    return {side:g.side,probe:g.digit?'index':'palm',at:actual,target:g.point,errorMm:Math.round(1000*len(sub(actual,g.point)))}
  })
  const errorMm=Math.max(...palms.map(p=>p.errorMm))
  const reached=errorMm<=(plan.vessel?3:st.type==='person'?25:(st.type==='button'||st.type==='curtain')?12:18)
  const r={kind:spec.kind,target:spec.target,hand:spec.hand??'right',palms,reached}
  if(reached){
    const key=e.facts?.stateKey
    if(st.type==='button'&&key&&Object.hasOwn(ctx.world.facts,key))r.value=ctx.world.facts[key]=!ctx.world.facts[key]
    if(st.type==='curtain'&&key&&Object.hasOwn(ctx.world.facts,key))r.value=ctx.world.facts[key]=spec.kind==='open'
    if(st.type==='book'&&key&&Object.hasOwn(ctx.world.facts,key)){
      const prev=ctx.world.facts[key]
      const page=spec.kind==='close'?0:spec.kind==='open'?Math.max(1,prev):prev%4+1
      r.value=ctx.world.facts[key]=page
    }
    if(spec.kind==='take'){
      a.held={id:spec.target,side:r.hand,progress:0,angles:plan.angles}
      e.facts.carried=r.hand
      delete e.facts.rest
      r.holding=spec.target
      placeInHand(a,ctx.world)
    }else if(spec.kind==='place'){
      const obj=ctx.world.entities[a.held.id]
      if(!obj)return {reached:false,reason:'lost_object'}
      delete obj.facts.carried
      delete obj.facts.gripTurn
      delete obj.facts.tilt
      delete obj.facts.spin
      obj.facts.rest=spec.target
      obj.at=st.center.slice()
      obj.yaw=normal(st.yaw-180)
      r.placed=a.held.id
      a.drop={side:r.hand,t:0,center:obj.at.slice(),yaw:st.yaw,angles:plan.angles}
      a.held=null
    }else if(spec.kind==='offer'){
      r.offered=a.held?.id
      a.held.from=palmPoint(a.f.placed,r.hand)
      a.held.progress=0
      a.held.offering=true
      a.held.angles=plan.angles
    }
    ctx.emit('contact',{id:ctx.active.id,...r})
  }
  return {interaction:r,reached,...(reached&&st.type==='curtain'?{settle:1.32}:{}),errorM:errorMm*.001,...(!reached?{reason:'surface_out_of_reach'}:{})}
}

// The vessel is constrained to the solved palm throughout carry and
// locomotion. The same handle geometry is
// used when placing on another surface, even if that surface is rotated.
export function placeInHand(a,world,draw=a){
  const held=a.held
  if(!held)return
  const thing=world.entities[held.id]
  if(!thing)return
  const point=palmPoint(a.f.placed,held.side)
  if(!held.from)held.from=point.slice()
  const pose=graspFrame(a.f.placed,held.side)
  thing.at=worldAt(draw,pose.at)
  thing.facts.gripTurn=pose.turn
  thing.facts.spin=pose.spin
  thing.facts.tilt=pose.tilt
  thing.yaw=normal(draw.yaw-180)
}
export function carry(a,p,dt,face){
  const held=a.held
  if(a.stopped)return
  if(a.drop&&!a.held)return withdraw(a,p,dt,curl)
  if(a.plan?.vessel)return handleMotion(a,p,curl)
  if(held&&a.plan?.sip)return drink(a,p,curl,face)
  if(held){
    held.tilt=Math.max(0,(held.tilt??0)-dt*2.6)
    held.spin=(held.spin??0)*Math.exp(-8*dt)
  }
  if(!held||a.stopped||a.plan?.contact||a.plan?.error)return
  if(held.offering&&a.pose==='interacting'){
    const at=held.from.slice()
    if(!hasShoe(a,held.side))at[1]+=.061
    return steadyGrip(a,p,at,curl)
  }
  held.offering=false
  const side=held.side,s=signOf(side)
  const k=ease(held.progress=clamp((held.progress??0)+dt/.78))
  const from=held.from??palmPoint(placed(a.j,p),side)
  const H=hasShoe(a,side)?0:.061
  const shoulder=placed(a.j,p)[side+'UpperArm'].p
  const at=[s*.236,a.support?shoulder[1]-.20:Math.max(.913+H,shoulder[1]-.255),.308]
  const goal=mix(add(from,[0,H,0]),at,k)
  goal[1]+=.062*Math.sin(pi*k)
  steadyGrip(a,p,goal,curl)
}

// Continuous touch is a separate observation from the most recent action.
// Keep a measured grip only while it remains in the reach envelope. The
// contact cannot drag the actor across the room or fight a new arm command.
const persistentKinds=new Set(['hold_hands','hug'])
export function enterTouch(a,hit,ctx){
  if(!hit?.reached||!persistentKinds.has(hit.kind))return
  const target=ctx.world.entities[hit.target]
  const st=station(target,hit.hand)
  if(st?.type==='person')a.touch={spec:{kind:hit.kind,target:hit.target,hand:hit.hand},origin:st.at.slice(),yaw:st.yaw}
}
export function interruptTouch(a,step){
  if(!a.touch)return
  const {kind,hand}=a.touch.spec
  const sides=kind==='hug'?['left','right']:[hand]
  const blocked=sides.some(s=>step.hands?.[s]||step.parts?.some(x=>['upper','arms','hands',s+'Hand',s+'Arm'].includes(x.region))||
    Object.keys(step.joints??{}).some(k=>k.startsWith(s)&&/(Arm|Hand|Shoulder)/.test(k)))
  if(blocked||step.release?.includes('body')||step.interact||step.move||step.turn||step.shoes||
    step.clip||step.pose||step.rest||step.support!==undefined||step.pelvis)a.touch=null
}
function contactsFor(a,ctx){
  if(!a.touch)return
  const {spec,origin,yaw}=a.touch
  const st=station(ctx.world.entities[spec.target],spec.hand)
  if(st?.type!=='person'||len(sub(origin,st.at))>.035||Math.abs(normal(st.yaw-yaw))>5)return
  return handsFor(spec,st).map(h=>({...h,point:add(st.at,rotate(yawQ(st.yaw),h.offset)),q:yawQ(normal(st.yaw-a.yaw))}))
}
export function supportTouch(a,p,ctx){
  if(!a.touch||a.stopped)return
  const goals=contactsFor(a,ctx)
  if(!goals){a.touch=null;return}
  for(const h of goals){
    const target=local(a,h.point)
    if(!hasShoe(a,'left')&&!hasShoe(a,'right'))target[1]+=.061
    const error=len(sub(target,palmPoint(placed(a.j,p),h.side)))
    if(error>.082){a.touch=null;return}
    if(error<.002)continue
    // Keep the existing elbow plane and the original wrist orientation.
    // Solving from a fresh pole here would rotate an already bent arm.
    const start=raw(p),pose=placed(a.j,p)
    const wrist=pose[h.side+'Hand']
    const residual=sub(target,palmPoint(pose,h.side))
    limb(a.j,p,h.side,'Arm',add(wrist.p,residual),[0,0,0],wrist.q)
    const k=.94*smooth((error-.0015)/.006)
    for(const joint of ['UpperArm','LowerArm','Hand']){
      const name=h.side+joint
      p.bones[name]=slerp(start.bones[name]??I,p.bones[name]??I,k)
    }
  }
}
export function currentTouch(a,ctx){
  const goals=contactsFor(a,ctx)
  if(!goals)return
  const errorMm=goals.map(h=>Math.round(1000*len(sub(h.point,worldAt(a,palmPoint(a.f.placed,h.side))))))
  if(errorMm.some(n=>n>25||!Number.isFinite(n)))return
  return {kind:a.touch.spec.kind,target:a.touch.spec.target,sides:goals.map(h=>h.side),errorMm}
}
