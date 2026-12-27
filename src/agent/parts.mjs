import {follow,slerp,mirror} from '../model/body/web/rules.js'
import {I,raw,clamp} from './motor.mjs'
const side=/^(left|right)/
const upper=/Shoulder|Arm|Hand|Index|Little|Thumb|Ring|Middle/
const fingers=/Hand|Index|Little|Thumb|Ring|Middle/
const limb=/Leg|Toes|Foot/
export function owns(name,k){
  const prefix=k.match(side)?.[1]
  if(prefix&&!name.startsWith(prefix))return false
  switch(k.replace(side,'').toLowerCase()){
    case 'arm':case 'arms':return upper.test(name)
    case 'hand':case 'hands':return fingers.test(name)
    case 'leg':case 'legs':return limb.test(name)
    case 'head':return /^(neck|head)$/.test(name)
    case 'torso':return /^(spine|chest|upperChest)$/.test(name)
    case 'upper':return upper.test(name)||/^(neck|head|spine|chest|upperChest)$/.test(name)
  }
  return false
}
// A conversation edit replaces only the same region. Preserve earlier,
// disjoint actions (including the opposite arm) until explicitly released.
export function mergeParts(before,patch,names){
  const layers=[...(before??[]),...patch]
  const covered=new Set(),out=[]
  for(let i=layers.length-1;i>=0;i--){
    const spec=layers[i]
    const keys=names.filter(k=>owns(k,spec.region))
    if(!keys.every(k=>covered.has(k)))out.unshift(spec)
    // A second edit to a region replaces its previous weight. Do not
    // stack the same command every time a user repeats a request.
    if((spec.weight??1)===1)for(const k of keys)covered.add(k)
  }
  return out.filter((s,i)=>!out.slice(i+1).some(t=>t.region===s.region))
}
export function applyParts(a,pose,specs){
  for(const {region,pose:key,weight=1,reflect=false} of specs??[]){
    const source=follow(a.poses[key].bones,a.j.rig.arm)
    layer(a,pose,source,region,weight,reflect)
  }
  return pose
}
export function layer(a,pose,bones,region,weight=1,reflect=false){
  for(const name of a.order){
    if(!owns(name,region))continue
    const origin=reflect?name.replace(side,s=>s==='left'?'right':'left'):name
    const q=bones[origin]??I
    pose.bones[name]=slerp(pose.bones[name]??I,reflect?mirror(q):q,weight)
  }
  return pose
}
export function partialPlan(a,plan,mask){
  const rest=raw(a.base)
  return {duration:plan.duration,at(t){
    const p=plan.at(t)
    return layer(a,raw(rest),follow(p.bones,a.j.rig.arm),mask)
  }}
}
