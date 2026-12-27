// Continuous contact between a moving guide span and a moving capsule.
// Positions are metres. Time in firstContact runs from 0 to 1 on a substep.
import { dot, sub } from './rules.js'
const clamp=t=>Math.max(0,Math.min(1,t))
const lerp=(a,b,t)=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
const length=p=>Math.sqrt(dot(p,p))
const tolerance=1e-6

// A,B are the new positions of guide endpoints a,b. c,C supply the old
// and new positions of the other segment. r is the sum of both radii.
// Scalar arithmetic in the advancement loop keeps non-hits allocation free.
export function firstContact(a,b,A,B,c,C,r) {
  const ax=A[0]-a[0],ay=A[1]-a[1],az=A[2]-a[2]
  const bx=B[0]-b[0],by=B[1]-b[1],bz=B[2]-b[2]
  const px=C.a[0]-c.a[0],py=C.a[1]-c.a[1],pz=C.a[2]-c.a[2]
  const qx=C.b[0]-c.b[0],qy=C.b[1]-c.b[1],qz=C.b[2]-c.b[2]
  const x0=a[0]-c.a[0],y0=a[1]-c.a[1],z0=a[2]-c.a[2]
  const ux0=b[0]-a[0],uy0=b[1]-a[1],uz0=b[2]-a[2]
  const vx0=c.b[0]-c.a[0],vy0=c.b[1]-c.a[1],vz0=c.b[2]-c.a[2]
  let time=0
  // Nearly tangential contacts of two rotating axes can need more than
  // 32 advances. Most separated pairs exit after the first plane test.
  for(let k=0;k<192;k++) {
    const x=x0+time*(ax-px),y=y0+time*(ay-py),z=z0+time*(az-pz)
    const ux=ux0+time*(bx-ax),uy=uy0+time*(by-ay),uz=uz0+time*(bz-az)
    const vx=vx0+time*(qx-px),vy=vy0+time*(qy-py),vz=vz0+time*(qz-pz)
    const uu=ux*ux+uy*uy+uz*uz,uv=ux*vx+uy*vy+uz*vz,vv=vx*vx+vy*vy+vz*vz
    const ur=ux*x+uy*y+uz*z,vr=vx*x+vy*y+vz*z,det=uu*vv-uv*uv
    // Finite segments, including parallel axes and collapsed spheres.
    let s=det>1e-12*uu*vv?clamp((uv*vr-vv*ur)/det):0
    let t=vv>1e-16?(vr+uv*s)/vv:0
    if(t<=0 || t>=1){
      t=clamp(t)
      s=uu>1e-16?clamp((uv*t-ur)/uu):0
    }
    const dx=x+s*ux-t*vx,dy=y+s*uy-t*vy,dz=z+s*uz-t*vz
    const d=Math.sqrt(dx*dx+dy*dy+dz*dz),gap=d-r
    if(gap<=tolerance) {
      const rx=ax+s*(bx-ax)-px-t*(qx-px),ry=ay+s*(by-ay)-py-t*(qy-py),rz=az+s*(bz-az)-pz-t*(qz-pz)
      // The plane normal is undefined only at initial coincidence.
      const speed=d>1e-10?0:Math.sqrt(rx*rx+ry*ry+rz*rz)
      if(d<=1e-10 && speed<=1e-10)return null
      const nx=speed?-rx/speed:dx/d,ny=speed?-ry/speed:dy/d,nz=speed?-rz/speed:dz/d
      const inward=-(rx*nx+ry*ny+rz*nz)
      if(inward<=1e-9)return null
      // An edge already touching may slide. Only oppose its new inward
      // travel; the ordinary distance projection handles initial overlap.
      return {time,s,t,n:[nx,ny,nz],rel:[rx,ry,rz],inward,initial:gap< -tolerance}
    }
    // The closest-point normal separates the full segments. No point
    // pair can close the gap faster than the fastest endpoint pair.
    // Common factor d cancels when using the unnormalised direction.
    const closing=Math.max(px*dx+py*dy+pz*dz,qx*dx+qy*dy+qz*dz)-
      Math.min(ax*dx+ay*dy+az*dz,bx*dx+by*dy+bz*dz)
    if(closing<=0)return null
    time+=gap*d/closing
    if(time>1)return null
  }
  return null
}

// One set of interpolated rigid endpoints serves both locks. Substeps
// constrain bending and inertia, while the sweep tests the entire interval.
export function sweepFrame(prev,caps,dt) {
  const valid=prev?.length===caps.length && dt>0 && dt<=.5 &&
    caps.every((c,i)=>c.bone===prev[i].bone && c.kind===prev[i].kind)
  const active=[]
  let travel=0
  if(valid)for(let j=0;j<caps.length;j++){
    const c=caps[j]
    if(c.kind!=='arm' && c.kind!=='hand')continue
    active.push(j)
    travel=Math.max(travel,length(sub(c.a,prev[j].a)),length(sub(c.b,prev[j].b)))
  }
  const count=valid?Math.max(1,Math.min(24,Math.ceil(Math.max(dt*120,travel/.026)))):0
  const stats={substeps:count,travelMm:travel*1000,candidates:0,contacts:0,impacts:0,firstTOI:null,maxPushMm:0}
  const intervals=[]
  function interval(from,to,start,scale) {
    const bounds=active.map(j=>{
      const a=from[j].a,b=from[j].b,A=to[j].a,B=to[j].b
      return {j,x:Math.min(a[0],b[0],A[0],B[0]),X:Math.max(a[0],b[0],A[0],B[0]),
        y:Math.min(a[1],b[1],A[1],B[1]),Y:Math.max(a[1],b[1],A[1],B[1]),
        z:Math.min(a[2],b[2],A[2],B[2]),Z:Math.max(a[2],b[2],A[2],B[2])}
    })
    return {from,to,start,scale,bounds,stats}
  }
  let from=prev
  for(let k=1;k<=count;k++){
    const to=k===count?caps:caps.map((c,i)=>{
      const a=lerp(prev[i].a,c.a,k/count),b=lerp(prev[i].b,c.b,k/count),axis=sub(b,a)
      return {a,b,kind:c.kind,axis,inv:1/Math.max(1e-12,dot(axis,axis))}
    })
    intervals.push(interval(from,to,(k-1)/count,1/count))
    from=to
  }
  return {intervals,whole:valid?interval(prev,caps,0,1):null,stats}
}

export function sweepChain(old,x,limits,interval) {
  if(!interval)return
  const {bounds,stats,from,to}=interval
  for(let i=1;i<x.length;i++){
    const a=old[i-1],b=old[i],A=x[i-1],B=x[i]
    for(const c of bounds) {
      const j=c.j
      const r=Math.min(limits[i-1][j],limits[i][j])
      if(r<=0 || Math.max(a[0],b[0],A[0],B[0])+r<c.x || Math.min(a[0],b[0],A[0],B[0])-r>c.X ||
        Math.max(a[1],b[1],A[1],B[1])+r<c.y || Math.min(a[1],b[1],A[1],B[1])-r>c.Y ||
        Math.max(a[2],b[2],A[2],B[2])+r<c.z || Math.min(a[2],b[2],A[2],B[2])-r>c.Z)continue
      stats.candidates++
      const hit=firstContact(a,b,A,B,from[j],to[j],r)
      if(!hit)continue
      const {time,s,n,rel,inward,initial}=hit
      const w=i===1?0:1-s,den=w*w+s*s
      if(den<.01)continue // the hair tie is fixed to the head
      const push=(1-time)*inward
      if(push<tolerance)continue
      // Remove closing velocity in the collider frame and transfer a
      // Coulomb-limited share of tangential travel to the sliding strand.
      const tangent=[rel[0]+n[0]*inward,rel[1]+n[1]*inward,rel[2]+n[2]*inward]
      const drag=Math.min(1-time,.12*push/Math.max(1e-9,length(tangent)))
      for(let k=0;k<3;k++) {
        const offset=(push*n[k]-drag*tangent[k])/den
        A[k]+=w*offset;B[k]+=s*offset
      }
      stats.contacts++
      stats.maxPushMm=Math.max(stats.maxPushMm,push*1000)
      if(!initial && time>0){
        stats.impacts++
        const t=interval.start+time*interval.scale
        stats.firstTOI=stats.firstTOI===null?t:Math.min(t,stats.firstTOI)
      }
    }
  }
}
