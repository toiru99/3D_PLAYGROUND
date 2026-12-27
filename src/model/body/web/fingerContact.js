// Two independent hands. When the opposing digits touch, turn the two
// wrists under the contact torques. Keep the authored curl and arm path.
import {add,sub,dot,cross,unit,rotate,around,mul,undo,size} from './rules.js'
import {reskinArms} from './armSupport.js'
import {readVertices} from './materialFrame.js'
import {colliders} from './colliders.js'

// Padded radii in metres, measured perpendicular to this rig's phalanges.
// The final sphere is inset by the pad radius: the bone tip is on the skin.
const digits=[
  ['Thumb', .010,.008,.0072],
  ['Index', .010,.008,.0078],
  ['Middle',.010,.007,.0066],
  ['Ring',  .009,.007,.0064],
  ['Little',.008,.006,.0058]
]
const identity=[0,0,0,1]
function pads(rig,P,side){
  const o=P[side+'Hand'].p,points=[]
  for(const [digit,r0,r1,r2] of digits){
    const id=side+digit
    const a=P[id+(digit==='Thumb'?'Metacarpal':'Proximal')].p
    const b=P[id+(digit==='Thumb'?'Proximal':'Intermediate')].p
    const c=P[id+'Distal'].p,d=rig.tip(id+'Distal',P)
    function span(A,B,ra,rb,last){
      const delta=sub(B,A),len=Math.hypot(...delta)
      const end=last?Math.max(0,1-(rb-.0008)/len):1
      const count=Math.max(1,Math.ceil(len*end/.006))
      for(let j=0;j<count+(last?1:0);j++){
        const u=j/count
        const r=ra+(rb-ra)*u+.00055
        const v=delta.map((x,i)=>x*u*end+A[i]-o[i])
        points.push({v,r,p:add(o,v)})
      }
    }
    span(a,b,r0,r1,false)
    span(b,c,r1,r2,false)
    span(c,d,r2,r2,true)
  }
  return {o,points,q:identity}
}
// A fingertip can reach the opposing sleeve while the wrists are still
// far apart. The wrapped cuff and the loose forearm have different radii.
// Apply the load before cloth/torso contacts, so the sleeve can still
// compress against the bodice and the hand can land on the lap.
export function opposingSleeves(figure,pose){
  const P=figure.placed,d=sub(P.leftHand.p,P.rightHand.p)
  figure.motion.crossLoad=0
  figure.motion.sleeveImpulse=null
  if(dot(d,d)>.42**2)return pose
  function arm(side){
    const pivot=P[side+'UpperArm'].p
    const wrist=P[side+'Hand'].p,elbow=P[side+'LowerArm'].p
    const cloud=pads(figure.rig,P,side).points
    for(const c of cloud)c.v=sub(c.p,pivot)
    // Sample both cloth tubes so the crossing order is determined
    // by their nearest surface normals, even with the fingers clear.
    // Include the end of the frill and the rounded elbow.
    for(let i=-1;i<=18;i++){
      const t=i/18
      const p=wrist.map((x,k)=>x+t*(elbow[k]-x))
      const r=.042+.007*Math.max(0,Math.min(1,(t-.18)/.3))
      cloud.push({v:sub(p,pivot),r,tube:true})
    }
    return {pivot,cloud,wrist:sub(wrist,pivot),elbow:sub(elbow,pivot),side,q:identity}
  }
  const arms=[arm('left'),arm('right')]
  for(let i=0;i<9;i++){
    let depth=.00006,hand,target,g,h,mass
    for(let j=0;j<2;j++){
      const A=arms[j],B=arms[1-j]
      const W=rotate(B.q,B.wrist),E=rotate(B.q,B.elbow)
      const span=sub(E,W),dist=Math.sqrt(dot(span,span)),axis=unit(span)
      const pivot=sub(B.pivot,A.pivot),base=add(pivot,W),el2=dot(E,E)
      for(const c of A.cloud){
        const x=i?rotate(A.q,c.v):c.v
        // A folded finger can wrap around the opposite biceps above
        // the elbow. Its lever differs from the forearm lever.
        const xp=x[0]-pivot[0],yp=x[1]-pivot[1],zp=x[2]-pivot[2]
        const wgt=Math.max(.22,Math.min(1,(xp*E[0]+yp*E[1]+zp*E[2])/el2))
        const ux=xp-E[0]*wgt,uy=yp-E[1]*wgt,uz=zp-E[2]*wgt
        const range=c.r+.048+.004*(1-wgt)
        const d2=ux*ux+uy*uy+uz*uz
        if(range>depth&&d2<(range-depth)**2){
          const n=unit([ux,uy,uz])
          depth=range-Math.sqrt(d2);hand=A;target=B;mass=c.tube?1:.64
          g=cross(x,n)
          h=cross(n,E.map(a=>a*wgt))
        }
        const dx=x[0]-base[0],dy=x[1]-base[1],dz=x[2]-base[2]
        const t=Math.max(-.012,Math.min(dist,dx*axis[0]+dy*axis[1]+dz*axis[2]))
        const u=dx-t*axis[0],v=dy-t*axis[1],w=dz-t*axis[2]
        const r=c.r+.041+.007*Math.max(0,Math.min(1,(t-.04)/.06))
        const sq=u*u+v*v+w*w
        if(r<=depth||sq>=(r-depth)**2)continue
        const n=unit([u,v,w])
        depth=r-Math.sqrt(sq);hand=A;target=B;mass=c.tube?1:.64
        g=cross(x,n)
        h=cross(n,axis.map((a,k)=>W[k]+a*t))
      }
    }
    if(!hand)break
    const impulse=depth/(dot(g,g)+mass*dot(h,h)+.00018)
    const twist=(a,t,mass)=>{
      const angle=Math.min(2.5,Math.hypot(...t)*mass*impulse*180/Math.PI)
      const q=mul(around(t,angle),a.q)
      a.q=size(q)>8?around(q.slice(0,3),8):q
    }
    twist(hand,g,1)
    twist(target,h,mass)
  }
  if(arms[0].q===identity)return pose
  figure.motion.sleeveImpulse=arms.map(({side,q})=>({side,q}))
  const bones={...pose.bones}
  for(const {side,q} of arms){
    const key=side+'UpperArm'
    figure.motion.crossLoad=Math.max(figure.motion.crossLoad,size(q))
    bones[key]=mul(undo(P[side+'Shoulder'].q),mul(q,P[key].q))
  }
  return {...pose,bones}
}
function turn(hand,axis,factor){
  const angle=Math.min(2.4,Math.hypot(...axis)*factor*180/Math.PI)
  let q=mul(around(axis,angle),hand.q)
  if(size(q)>7)q=around(q.slice(0,3),7)
  hand.q=q
  for(const p of hand.points)p.p=add(hand.o,rotate(q,p.v))
}
// The inset pad samples are conservative, especially for a bent last
// phalanx. A separating plane in the *skinned* geometry certifies that
// even the outline of a curved fingertip is clear. Only read this geometry
// after broad-phase contact, once per solve. No changes to skin weights.
const charts=new WeakMap()
function pairGeometry(figure){
  const m=figure.meshes.find(t=>t.isSkinnedMesh&&/^skin(_mesh)?$/.test(t.name))
  if(!m)return null
  let pair=charts.get(m)
  if(!pair){
    const {position,skinWeight,skinIndex}=m.geometry.attributes
    const mask=m.skeleton.bones.map(b=>/^(left|right)(Hand|Index|Middle|Ring|Little|Thumb)/.test(b.name)?(b.name.startsWith('left')?1:-1):0)
    const points=[],L=[],R=[]
    for(let i=0;i<position.count;i++){
      let w=0
      for(let j=i*4;j<i*4+4;j++)w+=mask[skinIndex.array[j]]*skinWeight.array[j]
      if(Math.abs(w)<.18)continue
      const t={i,p:[0,0,0]}
      points.push(t)
      if(w>0)L.push(t.p);else R.push(t.p)
    }
    if(!L.length||!R.length)return null
    charts.set(m,pair={points,L,R})
  }
  readVertices(m,pair.points)
  return pair
}
function innerBound(points,hand,n){
  // Project the original skin along the inverse-rotated normal. The
  // wrist is the rotation pivot for every phalanx through this solve.
  const u=hand.q===identity?n:rotate(undo(hand.q),n)
  let a=Infinity
  for(let i=0;i<points.length;i++){
    const p=points[i]
    a=Math.min(a,p[0]*u[0]+p[1]*u[1]+p[2]*u[2])
  }
  return a+dot(hand.o,n)-dot(hand.o,u)
}
const skinGap=(pair,L,R,n)=>innerBound(pair.L,L,n)+innerBound(pair.R,R,n.map(v=>-v))
export function fingerContact(figure,solution){
  const P=figure.placed,d=sub(P.leftHand.p,P.rightHand.p)
  figure.motion.fingerLoad=0
  if(dot(d,d)>.324**2)return
  const L=pads(figure.rig,P,'left'),R=pads(figure.rig,P,'right')
  const width=Math.hypot(...d),across=width>1e-5?unit(d):null
  let pair
  for(let step=0;step<10;step++){
    let depth=0,A,B
    for(const a of L.points)for(const b of R.points){
      const x=a.p[0]-b.p[0],y=a.p[1]-b.p[1],z=a.p[2]-b.p[2]
      const range=a.r+b.r-depth,sq=x*x+y*y+z*z
      if(range<=0||sq>=range*range)continue
      depth=a.r+b.r-Math.sqrt(sq);A=a.p;B=b.p
    }
    if(depth<.00002)break
    const n=unit(sub(A,B)),g=cross(sub(A,L.o),n),h=cross(n,sub(B,R.o))
    if(!step)pair=pairGeometry(figure)
    // Test both the wrist axis and current impact normal. If the hands
    // cross, neither is a valid separator and the full pad solve applies.
    const gap=()=>Math.max(across?skinGap(pair,L,R,across):-Infinity,skinGap(pair,L,R,n))
    const guard=.00018
    if(pair&&gap()>=guard-1e-6)break
    const startL=L.q,startR=R.q
    const stepRad=depth/(dot(g,g)+dot(h,h)+.0001)
    turn(L,g,stepRad)
    turn(R,h,stepRad)
    if(pair&&gap()>guard+.00008){
      let lo=0,hi=1
      for(let i=0;i<7;i++){
        const w=(lo+hi)*.5
        L.q=startL;R.q=startR
        turn(L,g,stepRad*w);turn(R,h,stepRad*w)
        if(gap()>=guard)hi=w;else lo=w
      }
      L.q=startL;R.q=startR
      turn(L,g,stepRad*hi);turn(R,h,stepRad*hi)
      break
    }
  }
  if(L.q===identity)return
  figure.motion.fingerLoad=Math.max(size(L.q),size(R.q))
  const bones={...figure.finalPose.bones}
  for(const [side,hand] of [['left',L],['right',R]]){
    const k=side+'Hand'
    bones[k]=solution.turn[k]=mul(undo(P[side+'LowerArm'].q),mul(hand.q,P[k].q))
  }
  figure.finalPose={...figure.finalPose,bones}
  reskinArms(figure,solution)
  figure.motion.capsules=colliders(figure.rig,figure.placed)
}
