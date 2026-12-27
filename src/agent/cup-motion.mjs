// The serving hand follows a common grip from approach, finger threading,
// lift and presentation through to landing and withdrawal. Re-solve after
// breathing and head tracking; those offsets must not open a grasp.
import {placed,clamp,ease,smooth,local,yawQ,raw,normal} from './motor.mjs'
import {add,sub,rotate,slerp} from '../model/body/web/rules.js'
import {armGrip} from './grasp.mjs'
import {aperture} from './grip-path.mjs'
import {grip,gripAxes,graspCurl} from './vessel.mjs'
import {hasShoe} from './socks.mjs'

const blend=(a,b,k)=>a.map((x,i)=>x+k*(b[i]-x))
const initial=(a,side)=>['UpperArm','LowerArm','Hand'].flatMap(n=>a.j.read(a.intent,side+n))
const lift=a=>hasShoe(a,'left')||hasShoe(a,'right')?0:.061
function update(a,p,side,base,open,yaw,hand,curl,w=1){
  const {offset,forward,inward,curl:bend}=aperture(side,open)
  const q=yawQ(yaw)
  const goal=add(base,rotate(q,offset))
  const prior=w<.999?{...p.bones}:null
  hand.angles??=initial(a,side)
  armGrip(a.j,p,side,placed(a.j,p),goal,rotate(q,forward),rotate(q,inward),hand)
  curl(a,p,side,bend)
  if(prior)for(const key of Object.keys(p.bones)){
    if(!key.startsWith(side)||!/(Arm|Hand|Shoulder|Index|Little|Middle|Ring|Thumb)/.test(key))continue
    p.bones[key]=slerp(prior[key]??[0,0,0,1],p.bones[key],w)
  }
}
export function handleMotion(a,p,curl){
  const plan=a.plan,side=plan.goals[0].side
  const t=clamp(a.elapsed/plan.duration)
  const yaw=normal(plan.st.yaw-a.yaw)
  const offset=rotate(yawQ(yaw),grip(side))
  let center=sub(local(a,plan.goals[0].point),offset)
  center[1]+=lift(a)
  if(plan.contact==='take'){
    const k=ease(t/.545)
    const open=1-ease((t-.548)/.447)
    center[1]+=.095*(1-smooth((t-.33)/.204))
    update(a,p,side,center,open,yaw,plan,curl,k)
    return
  }
  const k=ease(t/.89)
  const prev=plan.beginPosition
  const from=prev.slice()
  from[1]+=lift(a)
  const at=blend(sub(from,grip(side)),center,k)
  at[1]+=Math.sin(Math.PI*k)*(plan.contact==='place'?.088:.019)
  update(a,p,side,at,0,yaw*k,plan,curl)
}
export function withdraw(a,p,dt,curl){
  const d=a.drop
  d.t+=dt
  const t=clamp(d.t/.6)
  const c=local(a,d.center)
  c[1]+=lift(a)
  if(d.t>.4)c[1]+=.054*smooth((d.t-.4)/.2)
  update(a,p,d.side,c,ease(t),normal(d.yaw-a.yaw),d,curl)
  // Hand off the clear forearm to the next gesture without teleporting it.
  for(const [key,q] of Object.entries(p.bones))if(key.startsWith(d.side)&&/(Arm|Hand|Shoulder|Index|Little|Middle|Ring|Thumb)/.test(key))a.base.bones[key]=q
  if(t>=1)a.drop=null
}
export function steadyGrip(a,p,goal,curl){
  const hand=a.held,side=hand.side
  hand.angles??=initial(a,side)
  const [fw,pa]=gripAxes(side==='left'?1:-1,hand.tilt??0,hand.spin??0)
  armGrip(a.j,p,side,placed(a.j,p),goal,fw,pa,hand)
  curl(a,p,side,graspCurl)
}
