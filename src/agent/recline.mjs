import {add,sub,mul,undo,rotate,around,blend,slerp} from '../model/body/web/rules.js'
import {raw,placed,angle,limb,scale,ease,smooth,clamp,normal,yawQ,shoeProfiles,I} from './motor.mjs'
import {sockDepth,hasShoe} from './socks.mjs'
import {seatInterval} from './supports.mjs'
import {bedding} from './bedding.mjs'
const X=[1,0,0]
const mix=(a,b,k)=>a.map((x,i)=>x+(b[i]-x)*k)
const step=(a,b,t)=>smooth((t-a)/(b-a))
const sides=['left','right']
// Rotate the pelvis and trunk into the surface frame. Lift the feet before
// crossing the edge, then lower the shoulders and finally the head onto it.
// The inverse transfer uses the same support track and can be interrupted.
export function restPlan(a,ctx,mode){
  const down=mode==='lie',s=a.support,b=s?.lounge
  const from=raw(a.base),invalid=reason=>({duration:.17,error:reason,at:()=>raw(from)})
  if(!s||!b||a.supportProgress<.99)return invalid('long_surface_required')
  if(down&&a.recumbent>=.999||!down&&!a.recumbent)return invalid('already_'+mode)
  if(!a.recumbent)a.upright=from
  const start=a.recumbent||0,end=down?1:0
  const duration=(.21+Math.abs(end-start)*3.18)/a.style.tempo
  const Home=raw(a.upright),j=a.j,relaxed=raw(a.poses.drawing)
  const h=s.height-s.sink+seatInterval
  const home=placed(j,Home)
  const standing=j.rig.at.hips.pos[1]
  const first=normal(b.yaw-s.yaw)>0?'left':'right'
  const heel=shoeProfiles(a.f)
  a.transfer=down?'reclining':'sitting_up'
  const at=u=>{
    const pivot=step(.322,.694,u),lower=step(.43,.984,u)
    const reach=step(.0,.241,u)*(1-step(.651,.942,u))
    const curl=step(.104,.368,u)*(1-step(.591,.893,u))
    const elevate=Math.sin(Math.PI*pivot)
    const base=mix(s.at,b.at,pivot)
    a.position=[base[0],0,base[2]]
    a.yaw=normal(s.yaw+normal(b.yaw-s.yaw)*pivot)
    a.recumbent=u
    if(u<.00001)return raw(Home)
    const pose=raw(blend(Home,relaxed,lower,j.rig.arm))
    pose.hips[1]=h-standing+.034*elevate
    pose.hips[2]*=1-lower
    const tilt=-((b.pillow?94.4:98)*lower+13*curl)
    pose.bones.hips=slerp(Home.bones.hips??I,around(X,tilt),step(0,.15,u))
    angle(j,pose,'spine',0,3.8*lower-7*reach)
    angle(j,pose,'chest',0,5.5*lower-6*reach)
    angle(j,pose,'upperChest',0,1.4*lower)
    angle(j,pose,'neck',0,(b.pillow?14:2)*lower+8*reach)
    angle(j,pose,'head',0,(b.pillow?8:1)*lower+6*reach)
    angle(j,pose,'head',1,8*lower*(first==='left'?1:-1))
    const skeleton=placed(j,pose),baseH=skeleton.hips
    const torsoArm=step(.685,1,u)
    for(const side of sides){
      const sign=side==='left'?1:-1,lead=side===first
      const rise=step(lead?.014:.074,lead?.313:.368,u)
      const extend=step(lead?.55:.607,lead?.92:.97,u)
      const F=home[side+'Foot']
      const q=slerp(F.q,mul(around(X,-77),a.j.rig.json.shoes[side+'Foot'].turn),step(.131,.853,u))
      const foot=mix(F.p,[sign*.078,baseH.p[1]+.136,.587],rise)
      const turn=a.j.rig.json.shoes[side+'Foot'].turn
      const depth=hasShoe(a,side)?heel(side,q):sockDepth(side,mul(q,undo(turn)))
      const restY=s.height+depth+(b.runner?.021:-.004)
      // Settle in extension with a small amount of passive knee flexion.
      // The support sets the heel height. Solve the longitudinal ankle
      // distance from bone lengths instead of shortening one shin in view.
      const [socket,knee,ankle]=['UpperLeg','LowerLeg','Foot'].map(part=>skeleton[side+part].p)
      const femur=Math.hypot(...sub(knee,socket)),tibia=Math.hypot(...sub(ankle,knee))
      const flex=(lead?8:12)*Math.PI/180
      const span2=femur*femur+tibia*tibia+2*femur*tibia*Math.cos(flex)
      const lateral=sign*(lead?.088:.072)
      const forward=socket[2]+Math.sqrt(Math.max(.01,span2-(lateral-socket[0])**2-(restY-socket[1])**2))
      const target=mix(foot,[lateral,restY,forward],extend)
      const w=step(.02,.31,u)
      limb(j,pose,side,'Leg',target,[sign*.028,1,.25],q,w)
      // Supporting hand lands beside the pelvis, then the forearm relaxes
      // across the cardigan. Relaxing and propping use the same elbow solve.
      const free=mix(home[side+'Hand'].p,[sign*.233,h-.032,-.181],step(.006,.27,u))
      const rest=lead?[sign*.229,s.height+.042,.029]:[sign*.207,s.height+.038,.027]
      const hand=mix(free,rest,torsoArm)
      const R=mul(around([0,0,1],-sign*22),around([1,0,0],lead?-70:-75))
      limb(j,pose,side,'Arm',hand,[sign*1.14,-.89,.29],slerp(home[side+'Hand'].q,R,torsoArm),step(.012,.38,u))
    }
    pose.floorWeight=0;pose.floorTrack=0
    return pose
  }
  return {duration,at:t=>{
    const u=clamp((t-.15)/(duration-.15))
    const p=at(start+(end-start)*u)
    return t<.15?raw(blend(from,p,smooth(t/.15),j.rig.arm)):p
  }}
}
export function restInfo(a){
  if(!a.recumbent||!a.support?.lounge)return null
  const {hips,head,leftFoot,rightFoot}=a.f.placed,b=a.support.lounge
  const above=head.p[1]-hips.p[1],length=Math.hypot(...sub(head.p,hips.p))
  const tilt=Math.asin(clamp(above/Math.max(.01,length),-1,1))*180/Math.PI
  const kneeHeight=Math.min(leftFoot.p[1],rightFoot.p[1])
  const offset=Math.hypot(a.position[0]-b.at[0],a.position[2]-b.at[2])
  const error=Math.abs(normal(a.yaw-b.yaw)),floor=b.at[1]
  const baseGap=hips.p[1]-seatInterval-(floor-a.support.sink)
  const points=bedding(a)?.points
  const supported=['head','back','heelL','heelR'].every(n=>points?.[n]?.touching)
  const clear=points&&Object.values(points).every(q=>q.gapMm>=-5)
  const aligned=!!clear&&supported&&Math.abs(tilt)<18&&error<7&&offset<.062&&kneeHeight>=floor-.004&&Math.abs(baseGap)<.018
  return {aligned,points,object:a.support.object,headHeight:head.p[1],torsoDeg:Math.round(tilt),footHeight:kneeHeight,
    headingError:error,offCenterCm:Math.round(100*offset),seatOffsetMm:Math.round(1000*baseGap)}
}
