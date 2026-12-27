// Continuous constraints for linearly moving triangular sheets. World
// coordinates in metres, t in [0,1]. All four features can move.
import {firstContact} from './hairSweep.js'
import {dot,sub,cross} from './rules.js'

const lerp=(a,b,t)=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
const plus=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const norm=v=>Math.sqrt(dot(v,v))
const det=(a,b,c)=>a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0])

// Isolate every root on monotone intervals. Just testing the signs at the
// two ends loses the two crossings of a turning triangle.
function roots(a,b,c,d) {
  const points=[0],end=a+b+c+d
  const disc=b*b-3*a*c
  const eps=1e-17
  if(d>eps&&end>eps&&d+c/3>eps&&end-(3*a+2*b+c)/3>eps ||
     d< -eps&&end< -eps&&d+c/3< -eps&&end-(3*a+2*b+c)/3< -eps)return []
  if(disc>0){
    const r=-b-(b>=0?1:-1)*Math.sqrt(disc)
    const s=r/(3*a),t=c/r
    if(s>0&&s<1)points.push(s)
    if(t>0&&t<1)points.push(t)
    if(points.length===3&&s>t){points[1]=t;points[2]=s}
  }
  points.push(1)
  const result=[],evalAt=t=>((a*t+b)*t+c)*t+d
  for(let i=1;i<points.length;i++){
    let l=points[i-1],h=points[i],f=evalAt(l),g=evalAt(h)
    if(Math.abs(f)<=eps)result.push(l)
    if(f*g<0){
      for(let k=0;k<29;k++){
        const m=(l+h)*.5
        if(evalAt(m)*f>0)l=m
        else h=m
      }
      result.push((l+h)*.5)
    }else if(h===1&&Math.abs(g)<=eps)result.push(1)
  }
  return result
}

// Time of impact for a vertex crossing a face, plus material coordinates
// and the contact normal pointing back to its side of approach.
export function pointFace(p,a,b,c,P,A,B,C) {
  const x=sub(p,a),y=sub(b,a),z=sub(c,a)
  const u=sub(sub(P,A),x),v=sub(sub(B,A),y),w=sub(sub(C,A),z)
  const t0=det(x,y,z),t1=det(u,y,z)+det(x,v,z)+det(x,y,w)
  const t2=det(u,v,z)+det(u,y,w)+det(x,v,w),t3=det(u,v,w)
  for(const t of roots(t3,t2,t1,t0)){
    const O=lerp(a,A,t),d=sub(lerp(p,P,t),O),e=sub(lerp(b,B,t),O),f=sub(lerp(c,C,t),O)
    const n=cross(e,f),area=dot(n,n)
    if(area<1e-22)continue
    const s=dot(cross(d,f),n)/area,q=dot(cross(e,d),n)/area
    if(s< -1e-6||q< -1e-6||s+q>1.000001)continue
    const rel=[0,1,2].map(i=>u[i]-s*v[i]-q*w[i])
    const sign=dot(rel,n)>0?-1:1
    const length=Math.sqrt(area)
    for(let i=0;i<3;i++)n[i]*=sign/length
    const inward=-dot(rel,n)
    if(inward>1e-8)return {time:t,n,inward,rel,weight:[1,s+q-1,-s,-q]}
  }
  return null
}

function bounds(a,b,r){
  return [Math.min(a[0],b[0])-r,Math.min(a[1],b[1])-r,Math.min(a[2],b[2])-r,
          Math.max(a[0],b[0])+r,Math.max(a[1],b[1])+r,Math.max(a[2],b[2])+r]
}
const union=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.min(a[2],b[2]),
                   Math.max(a[3],b[3]),Math.max(a[4],b[4]),Math.max(a[5],b[5])]
const apart=(a,b)=>a[0]>b[3]||a[1]>b[4]||a[2]>b[5]||a[3]<b[0]||a[4]<b[1]||a[5]<b[2]

// Unilateral velocity projection. Barycentric weights distribute the normal
// impulse over both pieces, including at an interior edge-edge collision.
function resolve(x,mass,ids,w,hit,thickness,friction){
  const {n,time,inward,rel}=hit
  let total=0
  for(let j=0;j<ids.length;j++)total+=mass[ids[j]]*w[j]*w[j]
  if(total<1e-7)return 0
  const push=(1-time)*inward+thickness
  const tangent=plus(rel,n.map(y=>y*inward))
  const drag=Math.min(1-time,friction*push/(norm(tangent)+1e-12))
  for(let j=0;j<ids.length;j++){
    const id=ids[j],scale=mass[id]*w[j]/total
    for(let k=0;k<3;k++)x[id][k]+=(push*n[k]-drag*tangent[k])*scale
  }
  return push
}

export class SheetSweep {
  constructor(faces,mass,thickness=.0016){
    this.faces=faces
    this.mass=mass
    this.thickness=thickness
    const edges=new Map(),adj=Array.from(mass,(_,i)=>new Set([i]))
    for(const f of faces)for(let k=0;k<3;k++){
      const a=f[k],b=f[(k+1)%3],key=Math.min(a,b)*mass.length+Math.max(a,b)
      edges.set(key,[a,b]);adj[a].add(b);adj[b].add(a)
    }
    this.edges=[...edges.values()]
    // Neighbouring edges belong to the same piece of material. Never
    // suppress a possible opposing pleat just because it is on this mesh.
    this.points=faces.map(f=>Array.from(mass,(_,i)=>i).filter(i=>!f.some(k=>adj[i].has(k))))
    this.others=this.edges.map(([i,j],p)=>this.edges.map((_,k)=>k).filter(k=>{
      const [a,b]=this.edges[k]
      return k>p&&!adj[i].has(a)&&!adj[i].has(b)&&!adj[j].has(a)&&!adj[j].has(b)
    }))
    this.reset()
  }
  reset(){
    this.stats={steps:0,vf:0,ee:0,body:0,earliest:1,maxMm:0}
  }
  solve(old,x,priorCaps=[],caps=[]){
    const {edges,faces,mass,thickness:r,stats}=this
    stats.steps++
    const record=(name,hit,push)=>{
      if(!push)return
      stats[name]++
      stats.maxMm=Math.max(stats.maxMm,push*1000)
      stats.earliest=Math.min(stats.earliest,hit.time)
    }
    const vertices=x.map((q,i)=>bounds(old[i],q,r*.5))
    const boxes=edges.map(([i,j])=>union(vertices[i],vertices[j]))
    for(let i=0;i<faces.length;i++){
      const [a,b,c]=faces[i],box=union(union(vertices[a],vertices[b]),vertices[c])
      for(const j of this.points[i]){
        if(apart(box,vertices[j]))continue
        const hit=pointFace(old[j],old[a],old[b],old[c],x[j],x[a],x[b],x[c])
        if(hit)record('vf',hit,resolve(x,mass,[j,a,b,c],hit.weight,hit,r,.13))
      }
    }
    for(let k=0;k<edges.length;k++){
      const [a,b]=edges[k]
      for(const l of this.others[k]){
        if(apart(boxes[k],boxes[l]))continue
        const [c,d]=edges[l]
        const hit=firstContact(old[a],old[b],x[a],x[b],{a:old[c],b:old[d]},{a:x[c],b:x[d]},r)
        if(!hit)continue
        const {s,t}=hit
        record('ee',hit,resolve(x,mass,[a,b,c,d],[1-s,s,t-1,-t],hit,0,.13))
      }
    }
    for(let i=0;i<caps.length;i++){
      const from=priorCaps[i],to=caps[i]
      if(!from||from.bone!==to.bone)continue
      const radius=to.r+r
      const box=union(bounds(from.a,to.a,radius),bounds(from.b,to.b,radius))
      // A narrow tip can cross a large face without ever meeting its
      // edges. Apply the reaction to the free nodes at the impact point.
      // Edge contacts below cover the area within one radius of a seam.
      for(const [a,b,c] of faces){
        if(apart(box,union(union(vertices[a],vertices[b]),vertices[c])))continue
        if(!mass[a]&&!mass[b]&&!mass[c])continue
        for(const end of ['a','b']){
          const hit=pointFace(from[end],old[a],old[b],old[c],to[end],x[a],x[b],x[c])
          if(!hit)continue
          const F=[a,b,c].map(i=>lerp(old[i],x[i],hit.time))
          const twiceArea=norm(cross(sub(F[1],F[0]),sub(F[2],F[0])))
          if(F.some((p,i)=>-hit.weight[i+1]*twiceArea<=radius*norm(sub(F[(i+1)%3],F[(i+2)%3]))))continue
          record('body',hit,resolve(x,mass,[a,b,c],hit.weight.slice(1),hit,radius,.11))
        }
      }
      for(let k=0;k<edges.length;k++){
        if(apart(box,boxes[k]))continue
        const [a,b]=edges[k]
        if(!mass[a]&&!mass[b])continue
        const hit=firstContact(old[a],old[b],x[a],x[b],from,to,radius)
        // Rest intersections of the fitted body capsules are managed by
        // the calibrated drape. Don't turn them into an impulse every step.
        if(!hit||hit.initial)continue
        record('body',hit,resolve(x,mass,[a,b],[1-hit.s,hit.s],hit,0,.11))
      }
    }
  }
}
