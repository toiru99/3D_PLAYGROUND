// Refit a hierarchy of deformed triangles, project it in a local frame
// and measure the signed travel needed to separate the two surfaces.
// Buffers use metres and double precision up to the final GPU upload.
import {depth} from './layers.js'
import {readVertices} from './materialFrame.js'
const min=Math.min,max=Math.max,Z=[0,0,1]
function sheet(){
  return {parts:[],points:[],faces:[]}
}
function append(s,m,keep,margin=0){
  const g=m.geometry,p=g.attributes.position,idx=g.index.array
  const ids=[],points=[],valid=Array.from({length:p.count},(_,i)=>keep(i,p))
  for(let k=0;k<idx.length;k+=3){
    if(!valid[idx[k]]&&!valid[idx[k+1]]&&!valid[idx[k+2]])continue
    const tri={0:null,1:null,2:null,margin,u:0,U:0,v:0,V:0,d:0,D:0}
    for(let j=k;j<k+3;j++){
      const i=idx[j]
      if(!ids[i]){
        const v=ids[i]={i,m,p:[0,0,0],xyz:[0,0,0],rest:[p.getX(i),p.getY(i),p.getZ(i)],margin,
          force:0,demand:0,free:0,cell:0,fx:0,fy:0,baseV:0,baseD:0}
        points.push(v);s.points.push(v)
      }
      tri[j-k]=ids[i]
    }
    s.faces.push(tri)
  }
  if(points.length)s.parts.push({m,points})
}
function read(s){for(const {m,points} of s.parts)readVertices(m,points)}
function tree(faces){
  if(faces.length<=8){
    const points=new Set()
    for(const f of faces){points.add(f[0]);points.add(f[1]);points.add(f[2])}
    return {faces,points:[...points],dirty:true,u:0,U:0,v:0,V:0,d:0,D:0}
  }
  const span=[0,1,2].map(d=>{
    let lo=Infinity,hi=-lo
    for(const f of faces){
      const t=f[0].rest[d]+f[1].rest[d]+f[2].rest[d]
      lo=min(lo,t);hi=max(hi,t)
    }
    return hi-lo
  })
  const d=span.indexOf(max(...span)),mid=faces.length>>1
  const value=t=>t[0].rest[d]+t[1].rest[d]+t[2].rest[d]
  faces.sort((a,b)=>value(a)-value(b))
  return {l:tree(faces.slice(0,mid)),r:tree(faces.slice(mid)),u:0,U:0,v:0,V:0,d:0,D:0}
}
function box(q){
  const a=q[0].xyz,b=q[1].xyz,c=q[2].xyz
  q.u=min(a[0],b[0],c[0]);q.U=max(a[0],b[0],c[0])
  q.v=min(a[1],b[1],c[1]);q.V=max(a[1],b[1],c[1])
  q.d=min(a[2],b[2],c[2]);q.D=max(a[2],b[2],c[2])
}
function refit(t){
  if(t.faces){
    // Most leaves are far from contact. Bound their shared vertices
    // once and evaluate individual triangle boxes only for visited leaves.
    let u=Infinity,v=Infinity,d=Infinity,U=-Infinity,V=-Infinity,D=-Infinity
    for(const p of t.points){
      const q=p.xyz,x=q[0],y=q[1],z=q[2]
      u=min(u,x);U=max(U,x);v=min(v,y);V=max(V,y);d=min(d,z);D=max(D,z)
    }
    t.dirty=true
    t.u=u;t.U=U;t.v=v;t.V=V;t.d=d;t.D=D
  }else{
    const a=t.l,b=t.r
    refit(a);refit(b)
    t.u=min(a.u,b.u);t.U=max(a.U,b.U);t.v=min(a.v,b.v);t.V=max(a.V,b.V)
    t.d=min(a.d,b.d);t.D=max(a.D,b.D)
  }
}
function leafFaces(t){
  if(t.dirty){
    for(const f of t.faces)box(f)
    t.dirty=false
  }
  return t.faces
}
function near(a,b,r){
  return a.u<=b.U+r&&a.U+r>=b.u&&a.v<=b.V+r&&a.V+r>=b.v&&a.d<=b.D+r&&a.D+r>=b.d
}
function collect(a,b,r,list){
  if(!near(a,b,r))return
  if(b.l){collect(a,b.l,r,list);collect(a,b.r,r,list)}
  else for(const tri of leafFaces(b))if(near(a,tri,r))list.push(tri)
}
function copyWorld(verts){
  for(const p of verts){
    p.xyz[0]=p.p[0];p.xyz[1]=p.p[1];p.xyz[2]=p.p[2]
  }
}
function project(s,origin,h,v,n,fit=true){
  for(const a of s.points){
    const p=a.p,r=a.xyz,x=p[0]-origin[0],y=p[1]-origin[1],z=p[2]-origin[2]
    r[0]=x*h[0]+y*h[1]+z*h[2]
    r[1]=x*v[0]+y*v[1]+z*v[2]
    r[2]=x*n[0]+y*n[1]+z*n[2]
    a.baseV=r[1];a.baseD=r[2]
  }
  if(s.tree&&fit)refit(s.tree)
}
function separated(q,b,m){
  return q.u>b.U||q.U<b.u||q.v>b.V||q.V<b.v||q.d>b.D+m
}
// The waist and heel already use coordinates in the contact frame. Reuse
// the signed barycentric distances for containment, separating axes and
// edge intersections instead of projecting both triangles for each test.
const ab=new Float64Array(9),ba=new Float64Array(9)
function bary(A,B,g){
  const p=B[0].xyz,q=B[1].xyz,r=B[2].xyz
  const a=q[0]-p[0],b=q[1]-p[1],c=r[0]-p[0],d=r[1]-p[1]
  const det=a*d-b*c
  if(Math.abs(det)<1e-12)return -1
  const inv=1/det
  let flags=7,outer=0
  for(let i=0;i<3;i++){
    const t=A[i].xyz,x=t[0]-p[0],y=t[1]-p[1]
    const u=(x*d-y*c)*inv,v=(a*y-b*x)*inv,w=1-u-v
    g[3*i]=w;g[3*i+1]=u;g[3*i+2]=v
    const out=+(w< -1e-10)|+(u< -1e-10)<<1|+(v< -1e-10)<<2
    flags&=out
    if(out)outer|=1<<i
  }
  return flags?8:outer
}
function projectedGap(A,B,margin,limit=0){
  const outA=bary(A,B,ab)
  if(outA===8)return 0
  if(outA===-1)return depth(A,B,Z,margin)
  // Distances to the opposite plane are affine over A. Cull a whole
  // tilted face, including all possible edge crossings, in one test.
  const u=B[0].xyz[2],v=B[1].xyz[2],w=B[2].xyz[2]
  const z0=margin+u*ab[0]+v*ab[1]+w*ab[2]-A[0].xyz[2]
  const z1=margin+u*ab[3]+v*ab[4]+w*ab[5]-A[1].xyz[2]
  const z2=margin+u*ab[6]+v*ab[7]+w*ab[8]-A[2].xyz[2]
  if(max(z0,z1,z2)<limit-1e-8)return 0
  const outB=bary(B,A,ba)
  if(outB===8)return 0
  if(outB===-1)return depth(A,B,Z,margin)
  let need=max(0,outA&1?0:z0,outA&2?0:z1,outA&4?0:z2)
  for(let i=0;i<3;i++){
    const k=3*i
    if(!(outB&(1<<i)))need=max(need,margin+B[i].xyz[2]-A[0].xyz[2]*ba[k]-A[1].xyz[2]*ba[k+1]-A[2].xyz[2]*ba[k+2])
  }
  if(!outA||!outB)return need
  for(let i=0;i<3;i++){
    const ii=(i+1)%3,io=(i+2)%3
    for(let j=0;j<3;j++){
      const jo=(j+2)%3,x=ab[3*i+jo],y=ab[3*ii+jo]
      if(x*y>0||x===y)continue
      const jj=(j+1)%3,u=ba[3*j+io],v=ba[3*jj+io]
      if(u*v>0||u===v)continue
      const az=A[i].xyz[2],bz=B[j].xyz[2]
      need=max(need,margin+bz+u/(u-v)*(B[jj].xyz[2]-bz)-az-x/(x-y)*(A[ii].xyz[2]-az))
    }
  }
  return need
}
// Exact overlap in the chart, including the edge/edge case. Facing an
// edge of a knife pleat, no hand vertex need lie inside the other face.
function required(a,t,m,d){
  if(separated(a,t,m-d))return d
  if(t.l){
    const high=t.l.D>t.r.D
    d=required(a,high?t.l:t.r,m,d)
    return required(a,high?t.r:t.l,m,d)
  }
  for(const b of leafFaces(t)){
    if(separated(a,b,m-d))continue
    d=max(d,projectedGap(a,b,m,d))
  }
  return d
}
// A finger tests many small triangles against almost the same patch of
// fabric. Bucket the projected bounding boxes once per arm, including
// long triangles and the outermost cells. All actual distances still
// come from the same unrounded triangle/triangle constraints as required().
// For a tilted triangle its maximum height over a bin can be much
// smaller than the highest corner of the entire triangle. Test each
// cell against the projected edge half-planes, then evaluate the height
// plane at its highest cell corner. Keep an outward roundoff allowance.
// Clamped or edge-on projections fall back to the full rectangle.
const cells=128
function cell(x){return max(0,min(cells-1,Math.floor(x*cells+cells*.5)))}
class ContactGrid{
  constructor(sheet){
    this.faces=sheet.faces
    this.head=new Int32Array(cells*cells)
    this.top=new Float64Array(cells*cells)
    this.index=new Uint32Array(131072)
    this.next=new Int32Array(this.index.length)
    this.ceiling=new Float64Array(this.index.length)
    this.seen=new Int32Array(this.faces.length)
    this.serial=0
  }
  build(lo,hi){
    const {head,top,faces}=this
    let {index,next,ceiling}=this
    head.fill(-1)
    top.fill(-Infinity)
    const w=1/cells,s=w*.5
    let n=0
    for(let i=0;i<faces.length;i++){
      const b=faces[i]
      box(b)
      if(b.u>hi||b.U<lo)continue
      const left=cell(b.u),right=cell(b.U),start=cell(b.v),end=cell(b.V)
      const p=b[0].xyz,q=b[1].xyz,r=b[2].xyz
      const A=q[0]-p[0],B=q[1]-p[1],C=r[0]-p[0],D=r[1]-p[1],det=A*D-B*C
      const flat=Math.abs(det)>1e-11&&left>0&&right<cells-1&&start>0&&end<cells-1
      const hu=flat?((q[2]-p[2])*D-(r[2]-p[2])*B)/det:0
      const hv=flat?(A*(r[2]-p[2])-C*(q[2]-p[2]))/det:0
      const base=flat?p[2]-p[0]*hu-p[1]*hv+(Math.abs(hu)+Math.abs(hv))*(s+1e-9)+1e-8:b.D
      const sign=det<0?-1:1
      const ax=-B*sign,ay=A*sign,dx=D*sign,dy=-C*sign,bx=-ax-dx,by=-ay-dy
      const f0=s*(Math.abs(ax)+Math.abs(ay))-ax*p[0]-ay*p[1]+1e-12
      const f1=s*(Math.abs(bx)+Math.abs(by))-bx*q[0]-by*q[1]+1e-12
      const f2=s*(Math.abs(dx)+Math.abs(dy))-dx*p[0]-dy*p[1]+1e-12
      for(let y=start;y<=end;y++){
        const v=(y+.5)*w-.5
        for(let x=left;x<=right;x++){
          const u=(x+.5)*w-.5
          if(flat&&(ax*u+ay*v+f0<0||bx*u+by*v+f1<0||dx*u+dy*v+f2<0))continue
          if(n===index.length){
            this.index=new Uint32Array(2*n);this.index.set(index);index=this.index
            this.next=new Int32Array(2*n);this.next.set(next);next=this.next
            this.ceiling=new Float64Array(2*n);this.ceiling.set(ceiling);ceiling=this.ceiling
          }
          const k=y*cells+x,z=min(b.D,base+hu*u+hv*v)
          ceiling[n]=z;index[n]=i;next[n]=head[k];head[k]=n++;top[k]=max(top[k],z)
        }
      }
    }
    return this
  }
  required(a,margin,d){
    const {head,top,faces,index,next,ceiling,seen}=this
    if(this.serial>=2147483646){this.serial=0;seen.fill(0)}
    const left=cell(a.u),right=cell(a.U),end=cell(a.V),id=++this.serial
    for(let y=cell(a.v);y<=end;y++)for(let k=y*cells+left,last=y*cells+right;k<=last;k++){
      if(a.d>top[k]+(margin-d))continue
      for(let j=head[k];j!==-1;j=next[j]){
        if(a.d>ceiling[j]+(margin-d))continue
        const i=index[j]
        if(seen[i]===id)continue
        seen[i]=id
        const b=faces[i]
        if(!separated(a,b,margin-d))d=max(d,projectedGap(a,b,margin,d))
      }
    }
    return d
  }
}

// The lining queries the same two body trees for thousands of cells
// every step. Preorder plus subtree end offsets lets a miss jump to
// the next candidate without recursion. Leaves preserve original face
// order so equal-depth contacts use the same material normal.
export class SurfaceIndex{
  constructor(root){
    const after=[],leaves=[],faces=[],starts=[]
    function visit(t){
      const i=after.length
      after.push(0)
      starts.push(faces.length)
      leaves.push(t.faces?t.points:null)
      if(t.faces)faces.push(...t.faces)
      else{visit(t.l);visit(t.r)}
      after[i]=after.length
    }
    visit(root)
    starts.push(faces.length)
    this.last=Int32Array.from(after)
    this.start=Int32Array.from(starts)
    this.leaves=leaves
    this.faces=faces
    this.bounds=new Float64Array(6*after.length)
    this.triangles=new Float64Array(6*faces.length)
    this.ready=new Uint8Array(after.length)
  }
  fit(){
    const {last,leaves,bounds:b}=this
    this.ready.fill(0)
    for(let i=last.length-1;i>=0;i--){
      const k=i*6,list=leaves[i]
      if(list){
        let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity
        for(let j=0;j<list.length;j++){
          const p=list[j].xyz,u=p[0],v=p[1],d=p[2]
          x=min(x,u);y=min(y,v);z=min(z,d)
          X=max(X,u);Y=max(Y,v);Z=max(Z,d)
        }
        b[k]=x;b[k+1]=X;b[k+2]=y;b[k+3]=Y;b[k+4]=z;b[k+5]=Z
      }else{
        const l=k+6,r=last[i+1]*6
        b[k]=min(b[l],b[r]);b[k+1]=max(b[l+1],b[r+1])
        b[k+2]=min(b[l+2],b[r+2]);b[k+3]=max(b[l+3],b[r+3])
        b[k+4]=min(b[l+4],b[r+4]);b[k+5]=max(b[l+5],b[r+5])
      }
    }
  }
  // The arm rotates around the chart's u-axis during contact. The
  // body does not move between angle trials. Project conservative leaf
  // bounds once, so clear fingers need no per-trial tree traversal.
  depthRange(lo,hi){
    const {bounds:b,leaves}=this
    const top=this.maxDepth??=new Float64Array(cells*cells)
    const bottom=this.minDepth??=new Float64Array(cells*cells)
    top.fill(-Infinity);bottom.fill(Infinity)
    for(let i=0;i<leaves.length;i++){
      if(!leaves[i])continue
      const k=6*i
      if(b[k]>hi||b[k+1]<lo)continue
      const left=cell(b[k]),right=cell(b[k+1]),end=cell(b[k+3]),z=b[k+4],Z=b[k+5]
      for(let y=cell(b[k+2]);y<=end;y++)for(let p=y*cells+left,last=y*cells+right;p<=last;p++){
        bottom[p]=min(bottom[p],z);top[p]=max(top[p],Z)
      }
    }
  }
  overlaps(a,margin,needed){
    const top=this.maxDepth,bottom=this.minDepth
    const left=cell(a.u),right=cell(a.U),end=cell(a.V)
    const z=a.d+(needed-margin)-1e-8,Z=a.D+margin+1e-8
    for(let y=cell(a.v);y<=end;y++)for(let p=y*cells+left,last=y*cells+right;p<=last;p++){
      if(z<=top[p]&&Z>=bottom[p])return true
    }
    return false
  }
  fill(i){
    const {faces,start,triangles:b}=this
    for(let j=start[i];j<start[i+1];j++){
      const k=6*j,t=faces[j],p=t[0].xyz,q=t[1].xyz,r=t[2].xyz
      b[k]=min(p[0],q[0],r[0]);b[k+1]=max(p[0],q[0],r[0])
      b[k+2]=min(p[1],q[1],r[1]);b[k+3]=max(p[1],q[1],r[1])
      b[k+4]=min(p[2],q[2],r[2]);b[k+5]=max(p[2],q[2],r[2])
    }
    this.ready[i]=1
  }
  collect(a,r,out){
    const {bounds:b,triangles:t,faces,start,last,ready}=this
    const x=a.u,X=a.U+r,y=a.v,Y=a.V+r,z=a.d,Z=a.D+r
    for(let i=0;i<last.length;){
      const k=6*i
      if(X<b[k]||x>b[k+1]+r||Y<b[k+2]||y>b[k+3]+r||Z<b[k+4]||z>b[k+5]+r){i=last[i];continue}
      if(start[i]!==start[i+1]){
        if(!ready[i])this.fill(i)
        for(let j=start[i];j<start[i+1];j++){
          const l=j*6
          if(X<t[l]||x>t[l+1]+r||Y<t[l+2]||y>t[l+3]+r||Z<t[l+4]||z>t[l+5]+r)continue
          out.push(faces[j])
        }
      }
      i++
    }
  }
}

export {ContactGrid}
export {sheet,append,read,tree,box,refit,leafFaces,near,collect,copyWorld,project,separated,required,projectedGap}
