// The hand may press the lap, but the elbow is still a hinge. Solve
// bend from the two link lengths, then swivel the elbow plane and share
// axial rotation between the forearm and the wrist. Units are degrees.
import {mul,sub,unit,between,cross,dot,rotate,around,undo,toAngles,toTurn} from './rules.js'
import {Joints} from './joints.js'

// Quarter/swing bones are siblings of the humerus, not its children.
// Rigidly turning the humerus alone leaves half the sleeve in midair.
const dependents=new WeakMap()
export function reskinArms(figure,solution){
  const {rig,nodes}=figure
  if(!dependents.has(rig)){
    const follows=/^(left|right)(UpperArm|LowerArm|Hand|Armpit|Thumb|Index|Middle|Ring|Little)/
    const helpers=(rig.json.helpers||[]).filter(h=>follows.test(h.bone))
    const morphs=(rig.json.morphs||[]).filter(m=>follows.test(m.source))
    const names=rig.bones.map(b=>b.name).filter(n=>follows.test(n))
    dependents.set(rig,{helpers,morphs,names})
  }
  const {helpers,morphs,names}=dependents.get(rig)
  rig.drive(solution,helpers,morphs)
  for(const n of names){
    nodes[n].quaternion.fromArray(solution.turn[n])
    nodes[n].position.fromArray(solution.shift[n])
  }
  for(const {name} of morphs)for(const m of figure.meshes){
    const i=m.morphTargetDictionary?.[name]
    if(i!==undefined)m.morphTargetInfluences[i]=solution.morph[name]
  }
  figure.placed=rig.place(solution)
  figure.scene.updateMatrixWorld(true)
}

const jointSets=new WeakMap()
function controller(rig){
  if(!jointSets.has(rig))jointSets.set(rig,new Joints(rig))
  return jointSets.get(rig)
}
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const rad=180/Math.PI,axes=['x','y','z']
function stop(rig,name,q,source){
  const bounds=rig.json.limits?.[name]
  if(!bounds)return q
  const frame=controller(rig).frame(name)
  const a=toAngles(q,frame),b=source?toAngles(source,frame):[0,0,0]
  let changed=false
  for(let j=0;j<3;j++){
    const range=bounds[axes[j]]
    if(!range)continue
    const v=clamp(a[j],Math.min(range[0],b[j]),Math.max(range[1],b[j]))
    if(Math.abs(a[j]-v)>1e-6){changed=true;a[j]=v}
  }
  return changed?toTurn(a,frame):q
}
export {stop as stopHand}

// Preserve the current forearm roll and palm orientation as a thigh
// descends. Extend the actual elbow hinge, then use the smallest swing
// at the shoulder to follow the falling support. Never stretch either link.
export function extendArm(figure,solution,s,fall,prior,dt){
  const {rig,placed:P,motion}=figure
  const U=s+'UpperArm',L=s+'LowerArm',W=s+'Hand'
  const frame=controller(rig).frame(L),raw=toAngles(solution.turn[L],frame)
  if(raw[0]>-8&&fall>0)return false
  const goal=sub(P[W].p,P[U].p)
  goal[1]-=fall
  const A=rig.rest[L],B=rig.rest[W],target=dot(goal,goal)
  const arm=x=>{
    const b=rotate(toTurn([x,raw[1],raw[2]],frame),B)
    return A.map((a,i)=>a+b[i])
  }
  // Spend only the part of the hinge's angular travel still available
  // after the incoming pose and the existing elastic response.
  const last=toAngles(prior,frame)[0]
  let lo=raw[0],hi=Math.min(-6,lo+11,last+319*dt)
  if(fall<0){
    hi=lo
    lo=Math.max(rig.json.limits[L].x[0]+.4,hi-11,last-319*dt)
  }
  if(hi<=lo+.001)return false
  for(let k=0;k<15;k++){
    const x=(lo+hi)/2,r=arm(x)
    if(dot(r,r)>target)hi=x
    else lo=x
  }
  const lower=toTurn([lo,raw[1],raw[2]],frame)
  const shift=between(rotate(P[U].q,arm(lo)),goal)
  const u=mul(shift,P[U].q),w=mul(undo(mul(u,lower)),P[W].q)
  const turns=[stop(rig,U,mul(undo(P[s+'Shoulder'].q),u),solution.turn[U]),
    lower,stop(rig,W,w,solution.turn[W])]
  for(const [j,n] of [U,L,W].entries()){
    const q=unit(turns[j])
    if(motion.palmTurns?.[n])
      motion.palmTurns[n]=unit(mul(motion.palmTurns[n],mul(undo(solution.turn[n]),q)))
    solution.turn[n]=figure.finalPose.bones[n]=q
  }
  return true
}

// One circle of possible elbow positions meets a prescribed wrist. On
// this circle flexion is constant. Set it in the actual relaxed bind
// frame, which is neither straight nor world-axis aligned.
export function supportChain(rig,P,side,elbow,wrist,hand){
  const j=controller(rig),U=side+'UpperArm',L=side+'LowerArm',W=side+'Hand'
  const parent=P[side+'Shoulder'].q,O=P[U].p,u=unit(sub(elbow,O)),v=unit(sub(wrist,elbow))
  const A=unit(rig.rest[L]),B=unit(rig.rest[W])
  const lowerFrame=j.frame(L),handFrame=j.frame(W),armFrame=j.frame(U)
  const free=mul(undo(P[U].q),P[L].q),raw=toAngles(free,lowerFrame)
  const limit=rig.json.limits[L],cap=rig.json.limits[W],range=rig.json.limits[U]
  const twist=clamp(raw[1],...limit.y),splay=clamp(raw[2],...limit.z)
  const target=dot(u,v)
  let lo=limit.x[0],hi=0
  for(let i=0;i<18;i++){
    const x=(lo+hi)*.5
    const estimate=dot(A,rotate(toTurn([x,0,splay],lowerFrame),B))
    if(estimate<target)lo=x
    else hi=x
  }
  const bend=(lo+hi)*.5
  const q=between(A,u),b=rotate(q,rotate(toTurn([bend,0,splay],lowerFrame),B))
  const turn=rad*Math.atan2(dot(cross(b,v),u),dot(b,v)-dot(b,u)*dot(v,u))
  const zero=mul(around(u,turn),q),axis=unit(sub(wrist,O))
  // A common swivel leaves the wrist exactly fixed. Varying local Y
  // twist also preserves the wrist, as its axis is the forearm itself.
  function sample(a,t){
    const upper=mul(around(axis,a),zero),lower=toTurn([bend,t,splay],lowerFrame)
    const palm=mul(undo(mul(upper,lower)),hand)
    const h=toAngles(palm,handFrame),r=toAngles(mul(undo(parent),upper),armFrame)
    return {upper,lower,palm,h,r}
  }
  // Small damped least-squares solve on the two free angles. Prefer
  // the outside elbow pole and the authored twist while both are legal.
  let a=0,t=twist,candidate=sample(a,t)
  for(let pass=0;pass<6;pass++){
    const p=candidate
    const violations=[]
    for(const [field,allowed] of [['h',cap],['r',range]]){
      for(let i=0;i<3;i++){
        const pair=allowed[axes[i]],x=p[field][i]
        const e=x-clamp(x,pair[0]+.75,pair[1]-.75)
        if(Math.abs(e)>.05)violations.push([field,i,e])
      }
    }
    if(!violations.length)break
    const ds=.1,m=sample(a+ds,t),n=sample(a,t+ds)
    let aa=.025,at=0,tt=.023,da=-a*aa,dt=(twist-t)*tt
    for(const [k,i,e] of violations){
      const A=(m[k][i]-p[k][i])/ds,B=(n[k][i]-p[k][i])/ds
      aa+=A*A;at+=A*B;tt+=B*B;da-=A*e;dt-=B*e
    }
    const det=aa*tt-at*at
    const next=clamp(t+clamp((aa*dt-at*da)/det,-13,13),...limit.y)
    a=clamp(a+clamp((da-at*(next-t))/aa,-12,12),-42,42)
    t=next;candidate=sample(a,t)
  }
  return [mul(undo(parent),candidate.upper),candidate.lower,
    stop(rig,W,candidate.palm,mul(undo(P[L].q),P[W].q))]
}
