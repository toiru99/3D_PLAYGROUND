// Metres in the actor's floor frame. +Z is forward. Positive tilt moves
// the open rim towards the face. Inner radii come from the lathe profile.
import {add,sub,rotate,undo,unit,cross,dot,between,around,mul} from '../model/body/web/rules.js'
import {clamp,yawQ} from './motor.mjs'

export const lining=[[.002,-.042],[.033,-.031],[.038,-.013],[.039,.028],[.041,.042],[.044,.048]]
export const porcelain=[[.029,-.053],[.03,-.047],[.037,-.035],[.041,-.027],[.044,-.003],[.0435,.031],[.047,.043],[.047,.048]]
export const handle=[[.041,.039,0],[.057,.039,0],[.07,.039,0],[.0771,.0361,0],[.08,.029,0],[.08,.010,0],[.08,-.01,0],[.08,-.029,0],[.0771,-.0361,0],[.07,-.039,0],[.052,-.039,0],[.032,-.039,0]]
export const handleRadius=.00635
export const rim=[0,.0494,-.0461]
export const capacity=24
// Fit with the five loaded fingers (grip-fit.py), not a point inside
// the handle. FK locks the palm plane to this local frame.
export const grip=side=>[(side==='left'?1:-1)*.1018,0,-.01429]
export const graspCurl=[.8766,.8145,.8419,.8411,.6571]
export const holdVector=(v,tilt,spin=0)=>tipPoint(rotate(yawQ(spin),v),tilt)
export const gripAxes=(sign,tilt=0,spin=0)=>[[-.0046*sign,.0102,.9999],[-.9886*sign,-.1504,-.003]].map(v=>holdVector(v,tilt,spin))
export const mouth=P=>add(P.head.p,rotate(P.head.q,[0,.0037,.11485]))
export function tipPoint([x,y,z],tilt){
  const c=Math.cos(tilt),s=Math.sin(tilt)
  return [x,y*c+z*s,z*c-y*s]
}
export const fromGrip=(p,k,side,spin=0)=>sub(p,holdVector(grip(side),k,spin))
export const toRim=(p,k,side,spin=0)=>add(fromGrip(p,k,side,spin),tipPoint(rim,k))
export const sipCount=e=>clamp(e?.facts?.portions??0,0,capacity)

function radius(y){
  for(let j=1;j<lining.length;j++){
    const [r0,a]=lining[j-1],[r1,b]=lining[j]
    if(y<=b)return r0+(r1-r0)*clamp((y-a)/(b-a))
  }
  return .044
}
// Volume of horizontal slices bounded by the plane of the tea. The
// circular-segment formula is exact within each slice. A small table avoids
// integrating it again per pixel or per physics substep.
const sections=88,height=.090/sections
const slices=Array.from({length:sections},(_,i)=>{
  const y=-.042+(i+.5)*height
  return [y,radius(y)]
})
export function volume(level,tangent){
  let v=0
  for(const [y,r] of slices){
    if(y>=level+tangent*r)break
    if(y<=level-tangent*r)v+=Math.PI*r*r
    else{
      const u=(y-level)/(r*tangent)
      v+=r*r*(Math.acos(u)-u*Math.sqrt(1-u*u))
    }
  }
  return v*height
}
export const full=volume(.033,0)
function search(lo,hi,test){
  for(let k=0;k<15;k++){
    const m=(lo+hi)*.5
    if(test(m))hi=m
    else lo=m
  }
  return (lo+hi)*.5
}
export const fillAngle=portions=>{
  const target=full*portions/capacity
  return search(.015,1.40,q=>volume(.048-.044*Math.tan(q),Math.tan(q))<=target)
}
export const brim=Array.from({length:capacity+1},(_,i)=>i?fillAngle(i):1.399)
const levels=new Map()
export function liquidLevel(portions,tilt){
  const tangent=Math.tan(tilt),limit=.048-.044*tangent
  if(portions<.01)return -.056
  const target=full*portions/capacity
  if(volume(limit,tangent)<=target)return limit
  const key=Math.round(portions*1000)*10000+Math.round(tilt*1600)
  let value=levels.get(key)
  if(value==null){
    value=search(-.105,limit,u=>volume(u,tangent)>target)
    if(levels.size>=384)levels.clear()
    levels.set(key,value)
  }
  return Math.min(value,limit)
}
// Trace the intersection of the liquid plane with the interior, even
// when the high side has run dry and the cup axis leaves the liquid.
export function surfaceLine(q,level,tilt){
  const t=Math.tan(tilt),sn=Math.sin(q),cs=Math.cos(q)
  const offset=level<-.038?Math.min(.032,(-.029-level)/Math.max(.001,t)):0
  const dist=search(0,.123,d=>{
    const z=offset+sn*d,y=level+z*t
    return y<-.042||y>.048||Math.hypot(cs*d,z)>radius(y)+.00028
  })
  const z=offset+sn*dist
  return [cs*dist,level+z*t,z]
}

// Recover orientation from solved palm landmarks. Re-evaluate on interpolated
// frames too: rigid attachment must not rely on the requested bone angles.
export function graspFrame(P,side){
  const s=side==='left'?1:-1
  const p=n=>P[side+n].p
  const fw=unit(sub(p('MiddleProximal'),p('Hand')))
  const inward=unit(cross(fw,sub(p('IndexProximal'),p('LittleProximal')))).map(v=>s*v)
  const [x,y]=gripAxes(s)
  const align=between(unit(x),fw)
  const up=rotate(align,unit(y))
  const phi=Math.atan2(dot(fw,cross(up,inward)),dot(up,inward))*180/Math.PI
  const turn=mul(around(fw,phi),align)
  const hand=p('Hand').map((u,i)=>.32*u+.68*p('MiddleProximal')[i])
  const at=sub(hand,rotate(turn,grip(side)))
  const vertical=rotate(undo(turn),[0,1,0])
  const tilt=Math.acos(clamp(vertical[1],-1,1))
  const spin=tilt<.00005?0:Math.atan2(-vertical[0],vertical[2])*180/Math.PI
  return {at,turn,tilt,spin}
}
export function lipContact(P,side){
  const {at,turn,tilt}=graspFrame(P,side)
  const target=mouth(P)
  const [x,,z]=rotate(undo(turn),sub(target,at))
  const scale=Math.abs(rim[2])/Math.max(.000001,Math.hypot(x,z))
  const nearest=add(at,rotate(turn,[x*scale,rim[1],z*scale]))
  return {at:nearest,target,tilt,side,probe:'rim',errorMm:Math.round(Math.hypot(...sub(nearest,target))*1000)}
}
