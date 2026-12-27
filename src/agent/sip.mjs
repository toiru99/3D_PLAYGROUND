// The cup remains attached to the solved grip from pickup to placement.
// The rim constraint moves with the head; liquid changes only on contact.
import {raw,angle,placed,worldAt,clamp,rad,smooth} from './motor.mjs'
import {add,sub} from '../model/body/web/rules.js'
import {armGrip} from './grasp.mjs'
import {grip,holdVector,gripAxes,graspCurl,mouth,rim,brim,sipCount,tipPoint,lipContact} from './vessel.mjs'
const mix=(a,b,u)=>a.map((v,i)=>v+u*(b[i]-v))
const point=(P,side)=>mix(P[side+'Hand'].p,P[side+'MiddleProximal'].p,.68)
export function sipPlan(a,ctx,spec,invalid){
  const vessel=ctx.world.entities[spec.target]
  if(a.held?.id!==spec.target||!vessel?.facts?.carried)return invalid('take_first')
  if(a.recumbent>.015||a.transfer)return invalid('sit_upright_first')
  const quantity=sipCount(vessel)
  if(!Number.isInteger(quantity)||quantity<=0)return invalid('empty_cup')
  const side=a.held.side
  if(spec.hand&&spec.hand!==side)return invalid('choose_carrying_hand',side)
  const start=raw(a.base)
  const height=brim[quantity],end=brim[quantity-1]
  const initial=point(a.f.placed,side)
  const duration=3.44/Math.max(.77,Math.min(1.17,a.style.tempo))
  const out={duration,side,sip:true,contact:'sip',quantity,frames:0,best:null,seconds:0,longest:0,initial,
    maxTilt:0,goals:[{side}],st:{type:'drink',center:worldAt(a,mouth(a.f.placed)),yaw:a.yaw}}
  a.held.offering=false
  out.at=t=>{
    const u=clamp(t/duration),p=raw(start)
    const rise=smooth((u-.04)/.337)*(1-smooth((u-.716)/.27))
    const tiltIn=smooth((u-.35)/.102),tiltOut=1-smooth((u-.632)/.092)
    const drinking=smooth((u-.452)/.18)
    const tilt=tiltIn*tiltOut*(height+(end-height)*drinking)
    // The eyes follow the rim. The chin inclines as the cup comes up, then
    // lifts for a vessel with little tea. The trunk stays over its support.
    const bend=8.6*rise-(tilt/rad)*.41
    angle(a.j,p,'neck',0,bend*.47,true)
    angle(a.j,p,'head',0,bend*.53,true)
    angle(a.j,p,'upperChest',0,2.3*rise,true)
    out.state={u,tilt,rise,drinking,closed:smooth((u-.379)/.106)*(1-smooth((u-.636)/.105))}
    return p
  }
  return out
}
export function drink(a,p,curl,mouthFace){
  const plan=a.plan,{u,tilt,rise:k,closed}=plan.state
  const side=plan.side,sign=side==='left'?1:-1,H=placed(a.j,p)
  const base=H[side+'UpperArm'].p
  const lip=mouth(H)
  const spin=-sign*39*smooth(k/.83)
  const held=add(sub(lip,tipPoint(rim,tilt)),holdVector(grip(side),tilt,spin))
  const rest=[sign*.236,base[1]-.255,.308]
  const init=plan.initial.slice()
  init[1]+=H.head.p[1]-a.f.placed.head.p[1]
  const from=mix(init,rest,smooth((u-.05)/.225))
  const goal=mix(from,held,k)
  goal[2]+=.027*Math.sin(Math.PI*k)
  goal[1]+=.008*Math.sin(Math.PI*k)
  const [axis,inward]=gripAxes(sign,tilt,spin)
  if(!plan.angles){
    const start=raw(a.intent)
    plan.angles=['UpperArm','LowerArm','Hand'].flatMap(n=>a.j.read(start,side+n))
  }
  armGrip(a.j,p,side,H,goal,axis,inward,plan)
  curl(a,p,side,graspCurl)
  a.held.spin=spin
  a.held.tilt=tilt
  if(mouthFace){
    mouthFace.blinkLeft=Math.max(mouthFace.blinkLeft??0,.85*closed)
    mouthFace.blinkRight=Math.max(mouthFace.blinkRight??0,.85*closed)
    mouthFace.ou=.14*closed
    mouthFace.lookY=-.29*k
  }
}
// Positions are from the post-solve frame, not requested joint angles.
export const senseDrink=lipContact
export function measureDrink(a,dt,probe){
  const plan=a.plan
  if(!plan?.sip)return
  const {side,state:{u}}=plan
  if(u<.38||u>.73)return
  const hit=probe??senseDrink(a.f.placed,side)
  const tilt=hit.tilt
  plan.frames++
  plan.maxTilt=Math.max(plan.maxTilt,tilt)
  if(hit.errorMm<=7&&tilt>=brim[plan.quantity]-.008){
    plan.seconds+=dt
    plan.longest=Math.max(plan.longest,plan.seconds)
    if(!plan.best||plan.best.errorMm>=hit.errorMm)plan.best=hit
  }else plan.seconds=0
  plan.last=hit
}
export function finishSip(a,ctx,spec){
  const plan=a.plan,e=ctx.world.entities[spec.target]
  if(plan.error||!e||a.held?.id!==spec.target)return {reached:false,reason:plan.error??'lost_object'}
  const p=plan.best??plan.last??senseDrink(a.f.placed,plan.side)
  const reached=!!plan.best&&plan.longest>=.21&&plan.maxTilt>brim[plan.quantity]-.005&&sipCount(e)===plan.quantity
  const rimProbe={...p,at:worldAt(a,p.at),target:worldAt(a,p.target)}
  const item={kind:'sip',hand:plan.side,target:spec.target,palms:[rimProbe],reached,
    contactMs:Math.round(1000*plan.longest),tiltDeg:Math.round(plan.maxTilt/rad)}
  a.held.spin=0
  a.held.tilt=0
  a.held.progress=1
  a.held.angles=plan.angles
  a.held.from=point(a.f.placed,plan.side)
  if(reached){
    item.value=e.facts.portions=plan.quantity-1
    ctx.emit('contact',{id:ctx.active.id,...item})
  }
  return {interaction:item,reached,errorM:p.errorMm*.001,...(!reached?{reason:'rim_out_of_reach'}:{})}
}
