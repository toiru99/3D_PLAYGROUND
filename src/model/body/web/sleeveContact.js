// Side panel vs upper sleeve. The armhole itself is sewn, so test only
// free material. Work in the moving chest frame and displace the sleeve
// normally in world space, then map back through its blended skin matrix.
import {depth} from './layers.js'
import {sub,rotate,undo,dot,cross} from './rules.js'
const cache=new WeakMap()
const smooth=x=>x<0?0:x>1?1:x*x*(3-2*x)
function prepare(figure){
  const m=figure.outfit.scene.children.find(o=>o.name.replace(/_mesh$/,'')==='jacket')
  if(!m?.isSkinnedMesh || m.geometry.attributes.position.count!==4060)return
  const g=m.geometry,p=g.attributes.position,idx=g.index.array
  const sides=[1,-1].map(sign=>{
    const name=sign===1?'left':'right',sleeve=[],body=[],verts=[],seam=new Map()
    const points=[]
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
      if(sign*x<.037 || (i<2076 && y<.925) || y>1.26)continue
      const key=[x,y,z,i<2076].join(',')
      let v=seam.get(key)
      if(!v){
        v={i,ids:[],xyz:[0,0,0],rest:[x,y,z],near:[],push:0}
        seam.set(key,v);points.push(v)
      }
      v.ids.push(3*i);verts[i]=v
    }
    for(let j=0;j<idx.length;j+=3){
      const a=verts[idx[j]],b=verts[idx[j+1]],c=verts[idx[j+2]]
      if(!a||!b||!c)continue
      const q=[a,b,c]
      if(a.i<2076)body.push(q)
      else if(q.some(v=>v.rest[1]<1.17))sleeve.push(q)
    }
    const cloth=points.filter(v=>v.i>=2076)
    for(const a of cloth)for(const b of cloth){
      const v=sub(a.rest,b.rest),d=dot(v,v)
      if(d<.038**2)a.near.push([b,smooth((.038-Math.sqrt(d))/.033)])
    }
    return {name,sign,points,sleeve,body:tree(body),cloth}
  })
  return {sides,m,p,vec:m.position.clone()}
}
function bounds(q){
  const a=q[0].xyz,b=q[1].xyz,c=q[2].xyz
  for(let k=0;k<3;k++){
    q.lo[k]=Math.min(a[k],b[k],c[k])
    q.hi[k]=Math.max(a[k],b[k],c[k])
  }
}
function box(q){
  if(!q.lo){q.lo=[0,0,0];q.hi=[0,0,0]}
  bounds(q)
}
function tree(faces){
  if(faces.length<=8)return {faces,lo:[],hi:[]}
  const span=[0,1,2].map(k=>{
    const a=faces.map(f=>f[0].rest[k])
    return Math.max(...a)-Math.min(...a)
  })
  const k=span.indexOf(Math.max(...span)),m=faces.length>>1
  faces.sort((a,b)=>a[0].rest[k]-b[0].rest[k])
  return {lo:[],hi:[],children:[tree(faces.slice(0,m)),tree(faces.slice(m))]}
}
function refit(t){
  const list=t.children||t.faces
  if(t.children)for(const c of list)refit(c)
  else for(const f of list)box(f)
  for(let i=0;i<3;i++){
    let lo=1e6,hi=-1e6
    for(const b of list){lo=Math.min(lo,b.lo[i]);hi=Math.max(hi,b.hi[i])}
    t.lo[i]=lo;t.hi[i]=hi
  }
}
const away=(q,b)=>q.lo[0]>b.hi[0]+.002||q.hi[0]<b.lo[0]-.002||
  q.lo[1]>b.hi[1]+.002||q.hi[1]<b.lo[1]-.002||q.lo[2]>b.hi[2]+.002||q.hi[2]<b.lo[2]-.002
function query(q,t,n){
  if(away(q,t))return 0
  if(t.children)return Math.max(query(q,t.children[0],n),query(q,t.children[1],n))
  let gap=0
  for(const b of t.faces)if(!away(q,b))gap=Math.max(gap,depth(q,b,n,.0016))
  return gap
}
function displace(m,p,v,n,w){
  const {skinWeight:W,skinIndex:I}=m.geometry.attributes,M=m.skeleton.boneMatrices
  const x=[0,0,0],y=[0,0,0],z=[0,0,0]
  for(let j=4*v.i;j<4*v.i+4;j++){
    const k=16*I.array[j],s=W.array[j]
    for(let i=0;i<3;i++){x[i]+=s*M[k+i];y[i]+=s*M[k+4+i];z[i]+=s*M[k+8+i]}
  }
  const a=cross(y,z),d=dot(x,a)
  if(Math.abs(d)<.15)return
  const offset=[dot(a,n),dot(cross(z,x),n),dot(cross(x,y),n)]
  for(const j of v.ids)for(let k=0;k<3;k++)p.array[j+k]+=w*offset[k]/d
}
export function sleeveContact(figure,dt){
  let state=cache.get(figure)
  if(!state){state=prepare(figure);if(!state)return;cache.set(figure,state)}
  const {m,p,sides,vec}=state,P=figure.placed,C=P.upperChest
  const decay=dt>0?Math.exp(-dt*30):0
  const stats=figure.motion.sleeveContact={contacts:0,mm:0}
  m.skeleton.update()
  for(const {name,sign,points,sleeve,body,cloth} of sides){
    const [x,y,z]=rotate(undo(C.q),sub(P[name+'LowerArm'].p,C.p))
    // When the upper arm swings ahead of the chest, the inner elbow
    // can catch the front of the jacket rather than the side panel.
    // The wrist can already be across the bodice while the elbow is
    // beside it. Find the nearest point along the whole forearm in
    // transverse section. Follow that radial normal around the jacket.
    const [wx,,wz]=rotate(undo(C.q),sub(P[name+'Hand'].p,C.p))
    const dx=sign*(wx-x),dz=wz-z,ex=sign*x-.048,ez=z-.038
    const t=Math.min(1,Math.max(0,-(dx*ex+dz*ez)/(dx*dx+dz*dz+.0001)))
    const theta=Math.atan2(Math.max(0,ez+dz*t),Math.max(.005,ex+dx*t))
    const a=Math.max(smooth((z-.095)/.075)*1.12,Math.min(1.30,theta)*smooth(t/.28))
    const front=a/1.12
    const n=rotate(C.q,[sign*Math.cos(a),0,Math.sin(a)])
    if(y<-.055+front*.12 && sign*x<.32 && sign*x>.04 && Math.abs(z)<.32){
      for(const v of points)m.getVertexPosition(v.i,vec).applyMatrix4(m.matrixWorld).toArray(v.xyz)
      refit(body)
      for(const q of sleeve){
        if(y>=-.055 && q.every(v=>v.rest[1]>=1.158))continue
        box(q)
        // Include the whole exit segment. At the deepest part of a
        // contact the triangles can already be farther apart than
        // the small gap used for the broad phase.
        for(let k=0;k<3;k++){
          const step=.019*n[k]
          q.lo[k]+=Math.min(0,step)
          q.hi[k]+=Math.max(0,step)
        }
        const push=query(q,body,n)
        if(push>0){
          stats.contacts++
          for(const a of q)for(const [b,w] of a.near)b.push=Math.max(b.push,w*push)
        }
      }
    }
    for(const v of cloth){
      const w=v.hold=Math.min(.019,Math.max(v.push,(v.hold||0)*decay))
      v.push=0
      if(w<1e-6)continue
      stats.mm=Math.max(stats.mm,1000*w)
      displace(m,p,v,n,w)
    }
  }
  if(stats.mm>0)p.needsUpdate=true
}
