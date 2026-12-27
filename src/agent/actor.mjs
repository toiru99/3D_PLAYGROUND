import {mul,undo,rotate,add,sub,slerp,follow,blend} from '../model/body/web/rules.js'
import {recognizeHands} from './sign-observation.mjs'
import {performTrack} from './social-clips.mjs'
import {extendPoses} from './gestures.mjs'
import {Joints} from '../model/body/web/joints.js'
import {presets} from './moka-face.mjs'
import {expression,mixFace,phonemes} from '../model/body/web/faceShapes.js'
import {defaults,hands,axis,fingers,own,motionSet} from './contract.mjs'
import {basePlan,rad,clamp,angle,angles,normal,yawQ,worldAt,local,scale,zero,len,I,named,ease,smooth,raw,limb,plantLeg,placed} from './motor.mjs'
import {feetState,dressFeet,footwearPlan,initialWear,installSoles} from './socks.mjs'
import {applyParts,partialPlan,mergeParts,owns} from './parts.mjs'
import {measureDrink} from './sip.mjs'
import {engage,contactResult,carry,placeInHand,enterTouch,interruptTouch,supportTouch,currentTouch} from './interaction.mjs'
import {supportHead,bedding} from './bedding.mjs'
import {restPlan,restInfo} from './recline.mjs'
import {balancePlan} from './balance.mjs'
import {seatFeedback,surface} from './supports.mjs'
import {sense,startTrace,trace,finishTrace} from './sense.mjs'
const clone=v=>structuredClone(v)
const faceOf=spec=>{
  const key=presets.find(([k])=>k===spec?.preset)
  const base=Object.fromEntries(Object.entries(key?.[2]??{}).map(([k,x])=>[k,x*(spec?.strength??1)]))
  return expression({...base,...spec?.values})
}
const obj=(list,fn)=>Object.fromEntries(list.map(k=>[k,fn(k)]))
const restControl=()=>({face:null,gaze:null,pelvis:null,parts:null,joints:{},hands:{}})
function control(before,step,names){
  const next=clone(before)
  for(const k of step.release??[])if(own(next,k))next[k]=restControl()[k]
  for(const k of ['gaze','pelvis','face'])if(own(step,k))next[k]=step[k]
  if(step.mergeParts&&step.parts?.length){
    const edited=n=>step.parts.some(x=>owns(n,x.region))
    for(const n of Object.keys(next.joints))if(edited(n))delete next.joints[n]
    for(const side of hands)if(edited(side+'Hand'))delete next.hands[side]
    next.parts=mergeParts(next.parts,step.parts,names)
  }else if(own(step,'parts'))next.parts=step.parts
  for(const k of ['hands','joints']){
    if(step[k]===null)next[k]={}
    for(const [n,vals] of Object.entries(step[k]??{})){
      if(vals===null)delete next[k][n]
      else next[k][n]={...next[k][n],...vals}
    }
  }
  return next
}
// Stable critically damped state, including inherited speed across a new
// intention. Do not reset velocity at each keyframe or on interruption.
function spring(bank,k,target,dt,hz){
  const s=bank[k]??={x:0,v:0},w=2*Math.PI*hz,y=s.x-target,f=Math.exp(-w*dt),c=s.v+w*y
  s.x=target+(y+c*dt)*f
  s.v=(s.v-w*c*dt)*f
  return s.x
}
const fingertip=(a,side)=>a.f.rig.tip(side+'IndexDistal',a.f.placed)
function handTarget(a,side,hand,p,ctx){
  if(!hand?.reach)return
  const ref=named(hand.reach,ctx)
  if(!ref)return
  const to=local(a,ref),sign=side==='left'?1:-1
  const root=placed(a.j,p),shoulder=root[side+'UpperArm']
  const wrist=root[side+'Hand'],knuckle=root[side+'MiddleProximal']
  const extension=Math.max(.02,len(sub(knuckle.p,wrist.p))*.68)
  const v=sub(to,shoulder.p),d=len(v),target=sub(to,scale(v,extension/Math.max(.1,d)))
  limb(a.j,p,side,'Arm',target,[sign*.5,-.9,-.58],null,hand.reach.weight??1)
}
function fingersAt(a,p,side,h){
  if(!h)return
  for(const finger of fingers){
    const grip=h[finger]??h.grip
    if(grip===undefined)continue
    const group=side+finger[0].toUpperCase()+finger.slice(1)
    for(const part of finger==='thumb'?['Metacarpal','Proximal','Distal']:['Proximal','Intermediate','Distal']){
      const k=group+part
      p.bones[k]=slerp(a.poses.flat.bones[k]??I,a.poses.fist.bones[k]??I,grip)
    }
  }
}
function overlay(a,base,c,ctx){
  const p=raw(base)
  if(c.parts)applyParts(a,p,c.parts)
  if(c.pelvis)p.hips=add(p.hips,c.pelvis)
  for(const side of hands){
    handTarget(a,side,c.hands[side],p,ctx)
    fingersAt(a,p,side,c.hands[side])
  }
  // Explicit joint axes win. A specified collar and arm must not depend on
  // property order in the JSON, so collars are written in a final pass.
  for(const n of a.order)if(c.joints[n])angles(a.j,p,n,c.joints[n])
  return p
}
function inertialField(a,dt,from,oldYaw){
  const {bank}=a
  const old=a.velocity,preSpin=a.yawRate
  a.velocity=scale(sub(a.position,from),1/dt)
  a.yawRate=normal(a.yaw-oldYaw)*rad/dt
  const inv=yawQ(-a.yaw),linear=rotate(inv,a.velocity.map((v,k)=>spring(bank,'acc'+k,clamp((v-old[k])/dt,-8,8),dt,3.7)))
  const air=rotate(inv,sub(a.physics.wind,a.velocity))
  const yawAccel=spring(bank,'spin',clamp((a.yawRate-preSpin)/dt,-22,22),dt,3.4)
  return len(air)+len(linear)+Math.abs(a.yawRate)+Math.abs(yawAccel)<1e-4?undefined:{linear,yawRate:a.yawRate,yawAccel,air}
}
// Autonomous motion follows loading, posture, effort, and speech. Feet stay
// anchored in the unshifted stance; gait clips already carry their own sway.
function breathing(a,p,ctx,dt,speaking){
  const {bank,style,j}=a,t=ctx.time,effort=ctx.actor.energy
  const load=spring(bank,'effort',clamp(len(a.velocity)/1.5+Math.abs(a.yawRate)*.14),dt,.42)
  const cadence=.174+.068*effort+.15*load
  a.phase+=dt*cadence*2*Math.PI
  const wave=Math.sin(a.phase)+.17*Math.sin(2*a.phase-.57)
  const weight=clamp(1+Math.min(0,p.hips[1])/.32)
  const effortScale=(.74+.37*effort+.52*load)
  const amp=style.breath*(a.hasClip?.12:1)*effortScale
  const breath=amp*wave
  const quiet=weight*(a.hasClip||a.isMoving?0:1)
  const sway=quiet*style.sway*(.7*Math.sin(.98*t)+.28*Math.sin(1.77*t+.43))
  const accent=spring(bank,'voice',speaking,dt,2.2)
  // Load one side when the body is free to settle. The hip on the
  // unloaded side drops, the upper trunk counterbalances, and both sole
  // frames retain their position and rotation. Never root-shift a hand task.
  const step=ctx.active?.step
  const available=a.pose==='drawing'&&!a.support&&!a.held&&!a.touch&&!a.plan?.error&&
    !a.hasClip&&!a.isMoving&&!a.ctrl.pelvis&&!a.ctrl.parts?.length&&
    !Object.keys(a.ctrl.hands).length&&!Object.keys(a.ctrl.joints).length&&
    !step?.interact&&!step?.shoes&&!step?.rest&&!own(step??{},'support')
  const relaxed=spring(bank,'easeStance',available?weight*(style.relax??0):0,dt,1.67)
  const shiftSide=style.weightSide||Math.tanh(2.2*Math.sin(.5*t+.8)+.42*Math.sin(1.16*t))
  const bias=spring(bank,'balance',shiftSide,dt,.61)*relaxed
  const old=Math.abs(sway)>.0001||relaxed>.0005||amp>.0001?placed(j,p):null
  // Both arms share the motion of the ribcage. As the fingertips approach
  // each other, hand separation is constrained and only the independent
  // pendulum component should fade out. Use the target geometry *before*
  // respiratory motion, so a closed sign never oscillates across a cutoff.
  let armFree=1
  if(old&&len(sub(old.leftHand.p,old.rightHand.p))<.399){
    let near=.2
    for(const digit of ['Index','Middle','Thumb']){
      const tip=side=>j.rig.tip(side+digit+'Distal',old)
      near=Math.min(near,len(sub(tip('left'),tip('right'))))
    }
    armFree=smooth((near-.029)/.076)
  }
  if(old){
    const left=old.leftFoot.p,right=old.rightFoot.p
    const planted=1-smooth((Math.max(left[1],right[1])-.138)/.045)
    const shift=clamp(Math.abs(left[0]-right[0])*.17,.008,.025)*(sway*(1-.65*relaxed)+bias*1.51)*planted
    if(Math.abs(shift)>1e-6||relaxed*planted>.0005){
      const roll=2.04*bias*planted
      p.hips[0]+=shift
      p.hips[1]-=(.0014*Math.abs(sway)+.0045*relaxed)*planted
      angle(j,p,'hips',2,roll,true)
      angle(j,p,'hips',1,2.25*bias*planted,true)
      angle(j,p,'spine',2,-1.57*roll,true)
      angle(j,p,'chest',2,-.36*roll,true)
      angle(j,p,'neck',2,.66*roll,true)
      angle(j,p,'chest',1,-3.85*bias*planted,true)
      for(const side of hands){
        const foot=old[side+'Foot']
        if(relaxed>.0005)plantLeg(j,p,side,foot)
        else limb(j,p,side,'Leg',foot.p,[side==='left'?.1:-.1,0,1],foot.q)
      }
    }
  }
  const nudge=(n,i,val)=>{if(Math.abs(val)>1e-6)angle(j,p,n,i,val,true)}
  nudge('spine',0,-.28*breath)
  nudge('chest',0,-.55*breath)
  nudge('upperChest',0,-.29*breath)
  nudge('spine',2,.91*sway)
  nudge('upperChest',2,-.45*sway)
  nudge('neck',0,.53*breath+.84*accent)
  nudge('head',0,.36*breath+.75*accent)
  nudge('head',2,-.78*sway)
  for(const side of hands){
    const s=side==='left'?1:-1
    nudge(side+'Shoulder',2,armFree*s*(.49*breath+.16*amp*Math.cos(a.phase-.36)))
    nudge(side+'UpperArm',0,armFree*(.54*breath-s*.68*sway))
    nudge(side+'LowerArm',0,armFree*(-s*.86*sway-.28*breath))
    if(relaxed>.0005){
      const loose=armFree*(relaxed-.27*s*bias),flex=loose*(.94+.06*Math.sin(1.83*t+s))
      nudge(side+'UpperArm',0,4.9*loose)
      nudge(side+'LowerArm',0,-11.7*flex)
      nudge(side+'Hand',0,4*loose)
      nudge(side+'Hand',1,s*4.1*loose)
      // Curl from the natural hand bind, not the open flat-hand gesture.
      for(const [i,digit] of ['Thumb','Index','Middle','Ring','Little'].entries()){
        const curl=flex*[.04,.054,.088,.104,.128][i]
        for(const segment of digit==='Thumb'?['Metacarpal','Proximal','Distal']:['Proximal','Intermediate','Distal']){
          const k=side+digit+segment
          p.bones[k]=slerp(p.bones[k]??I,a.poses.fist.bones[k]??I,curl)
        }
      }
    }
  }
  a.rhythm={breath,load,sway,accent,relax:relaxed,weightSide:bias}
}
// A small phrase-level movement, selected by the speaker. Entry and exit
// have zero velocity and return to the actual pose, including seated and lying.
function speakingBeat(a,p,face,ctx){
  const q=ctx.active,k=q?.step.accent
  if(!k||k==='still')return
  const length=Math.max(.32,q.track?.duration??q.duration)
  const t=clamp(((ctx.line?.progress??0)*length||q.elapsed-(q.track?.delay??0))/length)
  const g=smooth(t/.22)*smooth((1-t)/.257),u=Math.PI*t
  const wave=Math.sin(2*u)
  const ease=(n,i,x)=>angle(a.j,p,n,i,x*g,true)
  const free=1-.84*smooth((a.recumbent??0)/.8)
  let pitch=0,yaw=0,roll=0
  if(k==='nod')pitch=6-5*Math.cos(u*4)
  if(k==='shake')yaw=10.4*Math.sin(u*4+.45)
  if(k==='tilt'){roll=9.7+.75*wave;yaw=2.8*wave;pitch=-1.4}
  if(k==='listen'){roll=-5.4;pitch=5.9+2.9*wave}
  if(k==='laugh'){
    pitch=-4.2+3.1*Math.cos(u*6)
    roll=3.5*wave
    for(const key of ['blinkLeft','blinkRight'])face[key]=Math.max(face[key]??0,.76*g)
  }
  if(k==='look_away'){yaw=-15.7;pitch=7;roll=-3.6}
  if(k==='wink'){
    face.blinkRight=Math.max(face.blinkRight??0,smooth((t-.04)/.16)*smooth((.64-t)/.26))
    roll=7;pitch=-3
  }
  if(k==='bow')pitch=16.5
  const bend=k==='bow'&&!a.support&&!a.held&&a.pose!=='interacting'?9.7:0
  if(bend){ease('chest',0,bend*.46);ease('upperChest',0,bend*.54)}
  for(const [n,w] of [['neck',.37],['head',.63]]){
    ease(n,0,pitch*w*free);ease(n,1,yaw*w*(.34+.66*free));ease(n,2,roll*w*free)
  }
}
function aim(a,p,face,ctx,dt){
  const {bank,j}=a,g=a.ctrl.gaze,point=named(g,ctx),target=point?local(a,point):null
  const before=placed(j,p).head
  const localTarget=target?rotate(undo(before.q),sub(target,before.p)):null
  const x=localTarget?.[0]??0,y=(localTarget?.[1]??.059)-.059,z=(localTarget?.[2]??1)-.086
  const yaw=clamp(Math.atan2(x,z)/rad,-82,82),pitch=clamp(-Math.atan2(y,Math.hypot(x,z))/rad,-47,47)
  const seated=smooth(((a.supportProgress??0)-.32)/.68),reclined=smooth((a.recumbent??0)/.8)
  // A loaded pelvis and the shoulder blades resting on bedding resist a
  // trunk twist. Rotate the gaze within the neck's supported range.
  const lead=(g?.head??a.style.follow)*(1-.35*reclined)
  const torso=(g?.torso??.14)*(1-.83*seated)*(1-reclined)
  const yawHead=spring(bank,'headYaw',yaw*lead*(1-torso),dt,2.25)
  const pitchHead=spring(bank,'headPitch',pitch*lead,dt,2.05)
  const body=spring(bank,'bodyYaw',torso*yaw,dt,1.24)
  for(const [k,ratio] of [['chest',.52],['upperChest',.48]])if(Math.abs(body)>.001)angle(j,p,k,1,body*ratio,true)
  for(const [k,ratio] of [['neck',.42],['head',.58]]){
    if(Math.abs(yawHead)>.001)angle(j,p,k,1,yawHead*ratio,true)
    if(Math.abs(pitchHead)>.001)angle(j,p,k,0,pitchHead*ratio,true)
  }
}
function eyes(a,face,ctx,dt){
  const g=a.ctrl.gaze,dst=named(g,ctx),h=a.f.placed.head
  const delta=dst?rotate(undo(h.q),sub(local(a,dst),h.p)):[0,.059,1]
  const [x,y0,z0]=delta,y=y0-.0587,z=z0-.0865,r=Math.hypot(x,z)
  const visible=dst?smooth((z/Math.max(.01,len(delta))+.04)/.54):0
  const horizontal=clamp(Math.atan2(x,Math.max(.01,z))/(14*rad),-1,1)
  const vertical=clamp(-Math.atan2(y,r)/(9*rad),-1,1)
  const w=(g?.eyes??1)*visible
  const direct=a.ctrl.joints.leftEye||a.ctrl.joints.rightEye
  const f=a.ctrl.face?.values??{}
  for(const [k,value] of [['lookX',horizontal],['lookY',vertical],['focus',clamp(.49/Math.max(.1,r)-.12)],['lookOverride',1]]){
    const v=spring(a.bank,'eye_'+k,w*value,dt,8)
    if(!direct&&!own(f,k)&&Math.abs(v)>.001)face[k]=v
    if(direct&&k==='lookOverride')face[k]=0
  }
  a.focus=dst?{at:dst,visible:visible>.05,yawError:Math.atan2(x,z)/rad,pitchError:-Math.atan2(y,r)/rad}:null
}
export class Actor {
  constructor(f,clips){
    this.held=null;this.drop=null;this.f=f;this.footwear=initialWear();installSoles(f);this.j=new Joints(f.rig);this.clips=motionSet(clips);this.poses=extendPoses(this.j)
    this.order=Object.keys(f.rig.json.limits).sort((a,b)=>Number(a.endsWith('Shoulder'))-Number(b.endsWith('Shoulder')))
    this.position=[0,0,0];this.yaw=0;this.velocity=[0,0,0];this.yawRate=0
    this.base=raw(this.poses.drawing);this.pose='drawing'
    this.bank={};this.phase=0;this.blinkTimer=2.24;this.blinkAt=-1
    this.ctrl=restControl();this.prior=this.ctrl;this.face=expression({});this.fromFace=this.face
    this.style=clone(defaults.style);this.physics=clone(defaults.physics);this.appearance=clone(defaults.appearance)
    this.priorPhysics=this.physics
    this.blend=1;this.elapsed=1
    this.intent=this.base;this.focus=null;this.plan=null
  }
  worldChanged(world){
    // Forgotten targets release gracefully, never follow an inherited property.
    for(const c of [this.prior,this.ctrl]){
      const gone=ref=>ref?.target&&!own(world.entities,ref.target)
      if(gone(c.gaze))c.gaze=null
      for(const side of hands)if(gone(c.hands[side]?.reach))c.hands[side].reach=null
    }
    this.sceneChanged?.(world)
  }
  begin(step,ctx){
    this.stopped=false
    interruptTouch(this,step)
    this.trace=startTrace(this)
    this.prior=this.ctrl;this.ctrl=control(this.ctrl,step,this.order)
    this.fromFace=this.baseFace??faceOf(this.prior.face)
    this.priorPhysics=this.actualPhysics??this.physics
    for(const k of ['style','physics','appearance'])this[k]={...(step.release?.includes(k)?defaults[k]:this[k]),...step[k]}
    this.elapsed=0
    this.blend=step.blend??(step.joints||step.hands||step.pelvis ? .52 : .32)
    this.plan=step.interact?engage(this,ctx,step.interact):step.rest?restPlan(this,ctx,step.rest):step.shoes?footwearPlan(this,ctx,step.shoes):own(step,'support')?balancePlan(this,ctx,step.support):basePlan(this,ctx,step)
    if(step.clip&&step.clipRegion&&!this.clips[step.clip].procedural)this.plan=partialPlan(this,this.plan,step.clipRegion)
    if(this.plan?.error)this.ctrl=this.prior
    this.hasClip=!!step.clip;this.isMoving=!!(step.move||step.turn)
    this.onPlan?.(this.plan,step)
    if(step.view)this.onView?.(step.view)
    if(step.pose||step.clip&&!step.clipRegion&&!this.clips[step.clip].procedural||step.move||step.release?.includes('body'))this.pose=step.pose??step.clip??(step.move?'walk_normal':'drawing')
    return Math.max(this.blend,this.plan?.duration??0)
  }
  interrupt(){
    // Freeze the blended pose actually requested this frame, not the target
    // that was still several seconds away. Let cloth and hair dissipate energy.
    this.plan=null;this.hasClip=this.isMoving=false
    this.base=raw(this.intent)
    this.stopped=true;this.touch=null;this.elapsed=this.blend=1
    this.ctrl=restControl()
    const hold=expression(this.baseFace??{})
    for(const k of ['lookX','lookY','focus','lookOverride'])hold[k]=this.face[k]
    this.fromFace=this.baseFace=hold
    this.ctrl.face={values:hold}
    this.prior=this.ctrl
    this.physics=this.priorPhysics=clone(this.actualPhysics??this.physics)
    this.focus=null
    this.bank={}
    this.pose='held'
    if(this.support&&this.transfer)this.transfer='paused'
  }
  tick(dt,ctx,lips){
    this.simTime=ctx.time
    const prev=this.position.slice(),yaw=this.yaw
    this.elapsed+=dt
    const k=ease(this.elapsed/this.blend)
    if(this.plan)this.base=this.plan.at(this.elapsed)
    const p=raw(this.base)
    p.bones=follow(p.bones,this.j.rig.arm)
    const face=this.baseFace=mixFace(this.fromFace,faceOf(this.ctrl.face),k)
    const mouth={...face}
    if(lips)for(const key of phonemes)mouth[key]=lips[key]
    const speaking=phonemes.reduce((n,k)=>n+(lips?.[k]??0),0)
    if(!this.stopped){breathing(this,p,ctx,dt,speaking);aim(this,p,mouth,ctx,dt);speakingBeat(this,p,mouth,ctx);supportHead(this,p)}
    const b=overlay(this,p,this.ctrl,ctx)
    const final=k>.99999?b:raw(blend(overlay(this,p,this.prior,ctx),b,k,this.j.rig.arm))
    if(!this.stopped)performTrack(this,final,ctx.active?.step)
    const prior=this.priorPhysics
    this.actualPhysics=obj(Object.keys(this.physics),key=>{
      if(key==='wind')return prior.wind.map((x,i)=>x+(this.physics.wind[i]-x)*k)
      return prior[key]+(this.physics[key]-prior[key])*k
    })
    const frame=inertialField(this,dt,prev,yaw)
    const m=this.f.motion
    m.fiber={...this.actualPhysics,frame}
    if(this.support){
      // A relaxed arm is allowed to settle under gravity against material
      // already within reach. A commanded hand or gesture stays under control.
      const weight=smooth(((this.supportProgress??0)-.72)/.27)*(1-smooth((this.recumbent??0)/.14))
      const clip=ctx.active?.step?.clip
      m.fiber.passive=hands.map(side=>{
        const held=this.held?.side===side||this.ctrl.hands[side]||this.ctrl.parts?.some(x=>['upper','arms','hands',side+'Arm',side+'Hand'].includes(x.region))||
          Object.keys(this.ctrl.joints).some(n=>n.startsWith(side)&&/(Arm|Hand|Shoulder)/.test(n))
        return clip||this.adjusting||held?0:weight
      })
      const k=this.support.object,e=ctx.world.entities[k],pad=e&&surface(k,e)
      if(pad){
        const delta=(this.yaw-(pad.yaw??0))*rad
        m.fiber.pad={at:local(this,pad.at),w:pad.size[0]/2,d:pad.size[1]/2,cos:Math.cos(delta),sin:Math.sin(delta),
          sink:pad.sink,pillow:pad.pillow??0}
        if(pad.pillow){
          const loads=bedding(this)?.pillow??[]
          // Compliant support, sampled on the last completed simulation
          // frame. Flexible locks never create their own target hollow.
          m.fiber.pad.cushion=loads.filter(p=>! /^(lock|bow)/.test(p.name)).map(p=>{
            const [x,,z]=local(this,[p.x,0,p.z])
            return {x,z,w:p.d,d:p.w,depth:p.depth}
          })
        }
      }
    }
    m.hair=this.actualPhysics.hair;m.skirt=this.actualPhysics.skirt
    supportTouch(this,final,ctx)
    carry(this,final,dt,mouth)
    this.intent=final
    const offload=this.stream?.ready
    const dressed=dressFeet(this,final)
    this.f.inSocks=dressed.socks
    if(!offload)this.f.pose(dressed,dt)
    if(!this.stopped)eyes(this,mouth,ctx,dt)
    this.blinkTimer-=dt*this.style.blink
    // Start a spontaneous blink only when the simulation can play it to
    // completion. Authored winks and closed-eye expressions stay untouched.
    if(this.blinkTimer<=0&&!this.stopped&&(ctx.active||ctx.running||ctx.attending||ctx.settle>.24)){this.blinkTimer=3.36+.82*Math.cos(ctx.time*1.479);this.blinkAt=ctx.time-.035}
    const age=ctx.time-this.blinkAt
    if(!this.stopped&&age>=0&&age<.215&&this.style.blink>0){
      const blink=smooth(age/.081)*smooth((.215-age)/.106)
      for(const key of ['blinkLeft','blinkRight'])if(!own(this.ctrl.face?.values??{},key))mouth[key]=Math.max(blink,mouth[key])
    }
    this.face=expression(mouth)
    if(!offload){
      this.f.face(this.face)
      placeInHand(this,ctx.world)
      measureDrink(this,dt)
      if(this.trace&&ctx.active)trace(this,this.trace)
    }else{
      const tr=this.trace
      return this.stream.send(dressed,dt,!!ctx.active&&ctx.active.elapsed>=ctx.active.duration-1e-8)?.then(()=>{
        placeInHand(this,ctx.world,this.stream?.display??this)
        if(tr&&tr===this.trace)measureDrink(this,dt,this.stream?.drink)
        if(tr&&tr===this.trace&&ctx.active)trace(this,tr,this.stream?.sensors)
      })
    }
  }
  handFeedback(ctx){
    return obj(hands,side=>{
      const point=k=>worldAt(this,this.f.placed[side+k].p)
      const palm=add(scale(point('Hand'),.32),scale(point('MiddleProximal'),.68))
      const target=named(this.ctrl.hands[side]?.reach,ctx)
      const err=target?len(sub(target,palm)):null
      return {palm,indexTip:worldAt(this,fingertip(this,side)),target:target??null,
        errorM:err,reached:err===null?null:err<.055}
    })
  }
  observe(full,ctx){
    const {f,j}=this,m=f.motion,s=f.hair.userData.sweep
    const phys=this.actualPhysics??this.physics
    const points=obj(['head','hips','leftFoot','rightFoot','leftHand','rightHand'],n=>worldAt(this,f.placed[n].p))
    const contact={
      ground:{support:m.soles?.support??0,kneeLoad:m.soles?.kneeLoad??0,groundShiftM:m.soles?.groundShift??0},
      skirt:{compressionMm:(m.lapCompression??0)*1000,palmLoad:m.palmLoad??0,pressMm:obj(hands,side=>m.waist?.[side]?.press??0)},
      hair:obj(hands,side=>{
        const h=s?.[side]
        return h?.tip?{tip:worldAt(this,h.tip),gapMm:h.minGapMm,lagMm:h.lagMm,stretch:h.stretch}:null
      })
    }
    const activeFace=Object.fromEntries(Object.entries(this.face).filter(([,v])=>Math.abs(v)>.002))
    const touch=currentTouch(this,ctx)
    if(touch)contact.touch=touch
    const pose=this.pose==='interacting'&&!touch&&!this.held?.offering&&!ctx.active?.step?.interact?'held':this.pose
    const body={position:this.position,yaw:this.yaw,pose,velocity:this.velocity,yawSpeed:this.yawRate/rad,
      senses:sense(this),feet:feetState(this),gaze:this.ctrl.gaze,focus:this.focus,face:full?this.face:activeFace,hands:this.handFeedback(ctx)}
    const signs=recognizeHands(this)
    if(Object.keys(signs).length)body.signs=signs
    contact.seat=seatFeedback(this,body.senses)
    contact.bed=restInfo(this)
    if(this.lastInteraction)contact.lastInteraction=this.lastInteraction
    const state={body,contact,holding:this.held?{[this.held.side]:this.held.id}:{},style:this.style,appearance:this.appearance,physics:phys}
    if(full){
      body.points=points
      body.rhythm=this.rhythm
      body.requested=this.ctrl
      const az=arr=>Object.fromEntries(axis.map((k,i)=>[k,arr[i]]))
      const actual={bones:obj(this.order,n=>{
        const q=f.nodes[n].quaternion.toArray(),shoe=f.inSocks?.some(s=>n.startsWith(s))?null:f.rig.json.shoes?.[n]?.turn
        return shoe?mul(q,undo(shoe)):q
      })}
      body.joints=obj(this.order,n=>az(j.read(actual,n)))
      body.intentAngles=obj(this.order,n=>az(j.read(this.intent,n)))
      body.pelvis=sub(f.placed.hips.p,f.rig.at.hips.pos)
      state.bones=obj(f.rig.bones.map(b=>b.name),n=>{
        const v=f.placed[n]
        return {parent:f.rig.at[n].parent,position:worldAt(this,v.p),rotation:mul(yawQ(this.yaw),v.q),
          localRotation:f.nodes[n]?.quaternion.toArray()??I,localPosition:f.nodes[n]?.position.toArray()??zero}
      })
      contact.surface={soles:m.soles,skirtMm:m.waist,wrist:m.wristLoad,sleeve:m.sleeveContact,
        fingers:m.fingerLoad,hipSupportMm:m.hipSupportMm,floorClothMm:m.floorClothMm,
        hairSweep:{travelMm:s?.travelMm,substeps:s?.substeps,impacts:s?.impacts,contacts:s?.contacts,
          firstTOI:s?.firstTOI,maxPushMm:s?.maxPushMm},hem:m.cloth.x.map(p=>worldAt(this,p))}
      state.frame=m.fiber?.frame??null
      state.physicsTarget=this.physics
    }
    return state
  }
  finish(ctx){
    const {step}=ctx.active
    const feedback={position:this.position.slice(),yaw:this.yaw,effect:finishTrace(this,this.trace)}
    this.trace=null
    if(step.rest){
      if(this.plan.error){feedback.reached=false;feedback.reason=this.plan.error}
      else{
        this.transfer=null
        feedback.bed=restInfo(this)
        const s=sense(this)
        feedback.seat=seatFeedback(this,s)
        const lies=step.rest==='lie'
        feedback.reached=lies?feedback.bed?.aligned===true:feedback.seat?.loaded===true&&s.feetOnFloor.length===2
        this.pose=feedback.reached?(lies?'lying':'sit'):'held'
        if(!feedback.reached)feedback.reason='posture_incomplete'
        if(!lies)this.upright=null
      }
    }
    if(step.shoes){
      const soles=sense(this)
      this.adjusting=null;feedback.feet=feetState(this)
      feedback.reached=!this.plan.error&&soles.feetOnFloor.length===2&&Object.values(feedback.feet).every(s=>s.shoe===(step.shoes==='off'?'floor':'worn'))
      if(!feedback.reached)feedback.reason=this.plan.error??'foot_not_grounded'
    }
    if(own(step,'support')){
      if(this.plan.error)Object.assign(feedback,{reached:false,reason:this.plan.error,details:this.plan.info})
      else{
        this.transfer=null
        const s=sense(this),seat=seatFeedback(this,s)
        if(step.support){
          feedback.seat=seat
          feedback.reached=seat?.loaded===true&&seat.feetDown===2
          this.pose=feedback.reached?'sit':'held'
          if(!feedback.reached)feedback.reason='load_incomplete'
        }else{
          const landing=Math.hypot(...this.position.map((v,i)=>v-this.support.start[i]))
          const standing=s.cm.hips[1]>=76&&s.feetOnFloor.length===2&&seat.gapMm>180&&landing<.035
          feedback.standing={landingErrorM:landing,hipsYcm:s.cm.hips[1],feet:s.feetOnFloor,gapMm:seat.gapMm}
          feedback.reached=standing
          if(standing){this.support=null;this.pose='drawing'}
          else{feedback.reason='stand_incomplete';this.transfer='paused';this.pose='held'}
        }
      }
    }
    if(step.interact){
      Object.assign(feedback,contactResult(this,ctx,step.interact))
      if(!this.plan.error&&step.interact.kind!=='sip')this.pose='interacting'
      this.lastInteraction=feedback.interaction??null
      enterTouch(this,this.lastInteraction,ctx)
    }
    if(step.hands)feedback.hands=this.handFeedback(ctx)
    if(step.move){
      const at=named(step.move,ctx)??this.plan.target
      const distance=Math.hypot(at[0]-this.position[0],at[2]-this.position[2])
      const errorM=Math.max(0,distance-this.plan.stop)
      const moved=Math.hypot(at[0]-this.plan.target[0],at[2]-this.plan.target[2])>1e-4
      Object.assign(feedback,{blockedBy:this.plan.hit,reached:!this.plan.hit&&errorM<=.025,
        planned:this.plan.planned,startTarget:this.plan.target,actualTarget:at,targetMoved:moved,errorM,stopDistance:this.plan.stop})
      if(moved)ctx.emit('target_moved',{id:ctx.active.id,target:step.move.target,errorM})
      if(this.plan.hit)ctx.emit('blocked',{id:ctx.active.id,by:this.plan.hit,position:this.position})
      this.pose='drawing'
    }
    if(step.hands&&Object.values(feedback.hands).some(h=>h.reached===false))feedback.reached=false
    if(step.clip&&!step.clipRegion&&!this.clips[step.clip].procedural)this.pose=step.clip==='sit_down'?'sit':step.clip==='stand_up'?'drawing':'held'
    this.plan=null;this.hasClip=this.isMoving=false
    return feedback
  }
}
