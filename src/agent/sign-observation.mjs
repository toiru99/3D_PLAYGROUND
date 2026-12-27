// Recognize hand shapes from the *solved* bone frames. No command,
// pose name or client-supplied action is treated as sensor evidence.
import {follow,sub,undo,rotate} from '../model/body/web/rules.js'
import {shoulderRoom} from '../model/body/web/upperReach.js'
import {signs} from './gestures.mjs'
const bank=new WeakMap(),I=[0,0,0,1]
const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2])
function features(rig,w,side){
  const u=undo(w.upperChest.q),base=w.upperChest.p
  const point=(p,origin=base)=>{
    const v=rotate(u,sub(p,origin))
    if(side==='left')v[0]=-v[0]
    return v.map(n=>n*1000)
  }
  const wrist=w[side+'Hand'].p
  return {wrist:point(wrist),elbow:point(w[side+'LowerArm'].p),
    fingers:['Thumb','Index','Middle','Ring','Little'].flatMap(s=>{
      const k=side+s+'Distal'
      return [point(w[k].p,wrist),point(rig.tip(k,w),wrist)]
    })}
}
function library(a){
  const rig=a.j.rig
  if(bank.has(rig))return bank.get(rig)
  const templates={}
  for(const key of Object.keys(signs)){
    const spec=a.poses[key]
    if(!spec)continue
    const rotations=follow(spec.bones,rig.arm)
    const turn=Object.fromEntries(rig.bones.map(({name})=>[name,rotations[name]??I]))
    const constrained=shoulderRoom(rig,{bones:rotations},turn)
    const w=rig.place({turn:{...turn,...constrained.bones},shift:rig.rest})
    templates[key]=features(rig,w,'right')
  }
  bank.set(rig,templates)
  return templates
}
export function recognizeHands(a){
  const templates=library(a),out={}
  for(const side of ['left','right']){
    const actual=features(a.j.rig,a.f.placed,side)
    let best=Infinity
    for(const [key,t] of Object.entries(templates)){
      const wrist=distance(actual.wrist,t.wrist),elbow=distance(actual.elbow,t.elbow)
      if(wrist>43||elbow>54)continue
      let sum=0,worst=0
      for(let i=0;i<t.fingers.length;i++){
        const d=distance(actual.fingers[i],t.fingers[i])
        sum+=d*d;worst=Math.max(worst,d)
      }
      const rms=Math.sqrt(sum/t.fingers.length),score=wrist*.23+elbow*.13+rms
      if(score<best&&rms<=11.5&&worst<22){
        best=score;out[side]={id:key,shapeErrorMm:+rms.toFixed(1),wristErrorMm:Math.round(wrist)}
      }
    }
  }
  return out
}
