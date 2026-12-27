// Refine the forearm capsule impulse against the posed hand and actual
// cuff. A broad capsule can otherwise leave a fingertip a centimetre
// away from a cuff where the sleeve has narrowed or bent.
import {add,sub,dot,cross,rotate,undo,mul,share,size} from './rules.js'
import {sheet,append,tree,read,box,collect} from './contactGeometry.js'
import {reskinArms} from './armSupport.js'
import {colliders} from './colliders.js'
const cache=new WeakMap()
const min=Math.min,max=Math.max

function prepare(figure){
  const parts=[sheet(),sheet()]
  for(const m of figure.outfit.scene.children){
    if(!m.isSkinnedMesh)continue
    const key=m.name.replace(/_mesh$/,'')
    if(!['skin','skin_shapes','cuffs','sleeve_ends','jacket'].includes(key))continue
    const {position:p,skinIndex:I,skinWeight:W}=m.geometry.attributes
    let end=p.count
    if(key==='jacket')while(end&&p.getX(end-1)<0)end--
    const split=2*end-p.count
    const arm=m.skeleton.bones.map(b=>/Hand|LowerArm|Thumb|Index|Middle|Ring|Little/.test(b.name))
    for(const j of [0,1])append(parts[j],m,i=>{
      if((p.getX(i)<0)!==!!j)return false
      if(key==='jacket')return i>=split&&p.getY(i)<1.16
      if(!key.startsWith('skin'))return true
      let w=0
      for(let k=4*i;k<4*i+4;k++)if(arm[I.array[k]])w+=W.array[k]
      return w>.29
    },key==='sleeve_ends'?.001:0)
  }
  if(parts[1].faces.length)parts[1].tree=tree(parts[1].faces)
  cache.set(figure,parts)
  return parts
}

function sweptBox(f){
  box(f)
  const a=f[0].p,b=f[1].p,c=f[2].p
  f.u=min(f.u,a[0],b[0],c[0]);f.U=max(f.U,a[0],b[0],c[0])
  f.v=min(f.v,a[1],b[1],c[1]);f.V=max(f.V,a[1],b[1],c[1])
  f.d=min(f.d,a[2],b[2],c[2]);f.D=max(f.D,a[2],b[2],c[2])
}
function refit(t){
  if(t.l){refit(t.l);refit(t.r)}
  t.dirty=false
  t.u=t.v=t.d=Infinity;t.U=t.V=t.D=-Infinity
  for(const f of t.faces||[t.l,t.r]){
    t.u=min(t.u,f.u);t.v=min(t.v,f.v);t.d=min(t.d,f.d)
    t.U=max(t.U,f.U);t.V=max(t.V,f.V);t.D=max(t.D,f.D)
  }
}

// Time until the last separating projection closes. In each direction
// min(linear motion) is concave and max is convex. The chord between the
// endpoint interval bounds therefore encloses every intermediate triangle.
// The caller adds the maximum arc-to-chord deviation for each arm.
export function sweepLimit(a,b,margin,limit=1){
  let start=0
  function axis(n){
    const l=dot(n,n)
    if(l<1e-24)return false
    const d=margin*Math.sqrt(l)
    const x=dot(n,a[0].p),y=dot(n,a[1].p),z=dot(n,a[2].p)
    const u=dot(n,b[0].p),v=dot(n,b[1].p),w=dot(n,b[2].p)
    const A=min(x,y,z)-max(u,v,w),B=min(u,v,w)-max(x,y,z)
    if(A<=d&&B<=d)return false
    const X=dot(n,a[0].xyz),Y=dot(n,a[1].xyz),Z=dot(n,a[2].xyz)
    const U=dot(n,b[0].xyz),V=dot(n,b[1].xyz),W=dot(n,b[2].xyz)
    const finish=A>d?min(X,Y,Z)-max(U,V,W):min(U,V,W)-max(X,Y,Z)
    if(finish>=d)return true
    const gap=max(A,B)
    start=max(start,(gap-d)/(gap-finish))
    return start>=limit
  }
  const edges=t=>[sub(t[1].p,t[0].p),sub(t[2].p,t[1].p),sub(t[0].p,t[2].p)]
  const r=edges(a),s=edges(b)
  const n=cross(r[0],r[1]),m=cross(s[0],s[1])
  if(axis(n)||axis(m))return limit
  for(const x of r)for(const y of s)if(axis(cross(x,y)))return limit
  // In a coplanar pair the edge cross products can all point along
  // the face normal, so also bound separation in the face plane.
  for(const x of r)if(axis(cross(n,x)))return limit
  for(const y of s)if(axis(cross(m,y)))return limit
  return start
}

export function releaseSleeves(figure,solution){
  const {motion,placed:P}=figure,loads=motion.sleeveImpulse
  if(!loads||!motion.crossLoad)return
  const parts=cache.get(figure)??prepare(figure)
  if(!parts[1].tree)return
  let margin=.00125
  for(let j=0;j<2;j++){
    const {side,q}=loads[j],s=parts[j],pivot=P[side+'UpperArm'].p,reverse=undo(q)
    read(s)
    let radius=0
    for(const v of s.points){
      const r=sub(v.p,pivot)
      radius=max(radius,dot(r,r))
      const z=add(pivot,rotate(reverse,r))
      v.xyz[0]=z[0];v.xyz[1]=z[1];v.xyz[2]=z[2]
    }
    margin+=Math.sqrt(radius)*(size(q)*Math.PI/180)**2/8
    for(const f of s.faces)sweptBox(f)
  }
  const [A,B]=parts,near=[]
  refit(B.tree)
  let limit=1
  for(const a of A.faces){
    near.length=0
    collect(a,B.tree,margin+a.margin+.001,near)
    for(const b of near){
      limit=sweepLimit(a,b,margin+a.margin+b.margin,limit)
      if(limit<.0001)return
    }
  }
  const bones={...figure.finalPose.bones}
  for(const {side,q} of loads){
    const key=side+'UpperArm',release=share(undo(q),limit)
    bones[key]=solution.turn[key]=mul(undo(P[side+'Shoulder'].q),mul(release,P[key].q))
    bones[side+'Shoulder']=solution.turn[side+'Shoulder']
  }
  motion.crossLoad*=1-limit
  figure.finalPose={...figure.finalPose,bones}
  reskinArms(figure,solution)
  motion.capsules=colliders(figure.rig,figure.placed)
}
