// Transfer weight between an oriented support surface and planted feet.
// Endpoint selection (including facing) is a decision by the controller.
// This motor has no knowledge of furniture names or dialogue.
import {raw,placed,limb,angle,clamp,smooth,ease,scale,normal,yawQ,shoeProfiles,rad} from './motor.mjs'
import {rotate,add,sub,blend,slerp} from '../model/body/web/rules.js'
import {readySite,seatInterval} from './supports.mjs'
const sides=['left','right']
const lerp=(x,y,t)=>x.map((v,i)=>v+(y[i]-v)*t)
function transfer(a,s){
  const {j}=a
  const stand=raw(a.poses.drawing),fold=raw(a.poses.sit),A=placed(j,stand),B=placed(j,fold)
  const footY=shoeProfiles(a.f),fwd=rotate(yawQ(s.yaw),[0,0,1])
  const floor=[s.at[0],0,s.at[2]],line=add(floor,scale(fwd,s.footOffset))
  const begin=s.start,planar=rotate(yawQ(-s.yaw),sub(line,begin))
  const drop=s.height-s.sink+seatInterval-B.hips.p[1]
  const legs=Math.hypot(...j.rig.rest.leftLowerLeg)+Math.hypot(...j.rig.rest.leftFoot)
  fold.hips[1]+=drop
  const solve=(q,targets)=>{
    const joints=placed(j,q)
    let lower=0
    for(const {side,t} of targets){
      const b=joints[side+'UpperLeg'].p
      const max=t[1]+Math.sqrt(Math.max(.014,(legs-.00016)**2-(b[0]-t[0])**2-(b[2]-t[2])**2))
      lower=Math.min(lower,max-b[1])
    }
    q.hips[1]+=lower
    for(const {side,t,r} of targets)limb(j,q,side,'Leg',t,[side==='left'?-.53:.53,0,1],r)
    q.floorWeight=1;q.floorTrack=0
    return q
  }
  return phase=>{
    const backing=clamp(phase/.354),bend=clamp((phase-.354)/.646)
    const w=smooth(backing),load=ease(bend)
    const settle=clamp((bend-.735)/.265)
    const root=lerp(lerp(begin,line,w),floor,ease(Math.pow(bend,1.025)))
    a.position=root
    a.yaw=normal(s.startYaw+normal(s.yaw-s.startYaw)*w)
    a.supportProgress=phase
    const q=raw(blend(stand,fold,load,j.rig.arm))
    const shift=Math.sin(2*Math.PI*backing),lean=Math.sin(Math.PI*bend)**2
    q.hips[0]+=.028*shift
    q.hips[1]-=.014*shift*shift+.019*lean
    q.hips[1]+=.006*Math.sin(2*Math.PI*settle)*Math.sin(Math.PI*settle)
    angle(j,q,'spine',0,11*lean,true);angle(j,q,'chest',0,7*lean,true)
    angle(j,q,'neck',0,-7*lean,true)
    angle(j,q,'hips',1,-3.5*shift,true);angle(j,q,'chest',1,3*shift,true)
    const targets=sides.map((side,i)=>{
      const foot=side+'Foot',from=A[foot],to=B[foot],u=clamp(2*backing-i)
      const k=smooth(u),lift=Math.sin(Math.PI*u)**2
      const r=slerp(from.q,to.q,k)
      const t=[from.p[0]+(to.p[0]-from.p[0])*.27*k+planar[0]*(k-w),
        footY(side,r)+.037*lift,from.p[2]*(1-k)+planar[2]*(k-w)+s.footOffset*ease(Math.pow(bend,1.025))]
      angle(j,q,side+'UpperArm',0,(i?-1:1)*5*shift-9*lean,true)
      return {side,t,r}
    })
    return solve(q,targets)
  }
}
export function balancePlan(a,ctx,spec){
  const from=raw(a.base),sit=!!spec
  const invalid=(reason,info)=>({duration:.15,error:reason,info,at:()=>raw(from)})
  if(a.recumbent)return invalid('sit_up_required')
  if(sit){
    if(a.support)return invalid('already_supported')
    const found=readySite(ctx.world,a,spec.site)
    if(found.error)return invalid(found.error,found)
    a.support={...found.site,start:a.position.slice(),startYaw:a.yaw}
    a.supportProgress=0
  }else if(!a.support)return invalid('no_support')
  a.transfer=sit?'loading':'rising'
  const at=transfer(a,a.support),start=a.supportProgress??1,end=sit?1:0
  const travel=Math.abs(end-start)*2.41/a.style.tempo
  const pre=sit?(a.pose==='drawing'?.09:.62):.21
  const duration=pre+travel
  return {duration,at:t=>{
    const k=clamp((t-pre)/Math.max(.001,travel))
    const target=at(start+(end-start)*k)
    return t<pre?raw(blend(from,target,ease(t/pre),a.j.rig.arm)):target
  }}
}
