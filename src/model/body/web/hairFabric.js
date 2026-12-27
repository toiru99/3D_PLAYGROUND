// Tangent-depth field of the *posed* bodice. The inclined view covers the
// shoulder and the lapels in a single, continuous sheet. Rebuild after
// tailoring: animated lace and the small button meshes contribute too.
import { add, sub, rotate, undo, dot } from './rules.js'
const dx=.003, W=162,H=215, mid=W/2
const atlas=new WeakMap()
const layers=/^(jacket|collar|collar_trim|collar_lace|blouse|chest_bow|buttons|blouse_buttons|jacket_finish|skirt|skirt_lace)$/

const identity=m=>m.elements.every((n,i)=>n===+(i%5===0))
// The fitted GLBs use world-space bind coordinates. Read those buffers
// in the same order and double precision as Three's getVertexPosition,
// keeping the inverse bind and current joint transforms separate. Other
// bind frames or interleaved/normalized inputs use the engine path.
function posed(m){
  if(!m.isSkinnedMesh||!identity(m.bindMatrix)||!identity(m.bindMatrixInverse)||!identity(m.matrixWorld))return
  const g=m.geometry,{position,skinIndex,skinWeight}=g.attributes
  const morphs=g.morphAttributes.position||[]
  if(morphs.length&&(!g.morphTargetsRelative||!m.morphTargetInfluences))return
  if([position,skinIndex,skinWeight,...morphs].some(a=>a.normalized||a.isInterleavedBufferAttribute))return
  const p=position.array,W=skinWeight.array,I=skinIndex.array
  const {bones,boneInverses}=m.skeleton,active=[],weights=[]
  for(let i=0;i<morphs.length;i++){
    const d=m.morphTargetInfluences[i]
    if(d){active.push(morphs[i].array);weights.push(d)}
  }
  return (i,v)=>{
    const j=3*i
    let x=0,y=0,z=0,X=0,Y=0,Z=0
    for(let k=0;k<active.length;k++){
      const a=active[k],d=weights[k]
      x+=a[j]*d;y+=a[j+1]*d;z+=a[j+2]*d
    }
    x+=p[j];y+=p[j+1];z+=p[j+2]
    for(let k=i*4;k<i*4+4;k++){
      const d=W[k]
      if(!d)continue
      const id=I[k],a=boneInverses[id].elements,b=bones[id].matrixWorld.elements
      const u=a[0]*x+a[4]*y+a[8]*z+a[12]
      const l=a[1]*x+a[5]*y+a[9]*z+a[13]
      const h=a[2]*x+a[6]*y+a[10]*z+a[14]
      X+=(b[0]*u+b[4]*l+b[8]*h+b[12])*d
      Y+=(b[1]*u+b[5]*l+b[9]*h+b[13])*d
      Z+=(b[2]*u+b[6]*l+b[10]*h+b[14])*d
    }
    return v.set(X,Y,Z)
  }
}

// Both incident triangles use the same half-cell samples. Rasterize each
// undirected edge of the pleats and lace once, preserving UV splits.
function edgeIndex(faces,n){
  const seen=new Set(),edges=[]
  for(let i=0;i<faces.length;i+=3)for(let j=0;j<3;j++){
    const a=faces[i+j],b=faces[i+(j+1)%3]
    const key=Math.min(a,b)*n+Math.max(a,b)
    if(a>=n||b>=n||seen.has(key))continue
    seen.add(key);edges.push(3*a,3*b)
  }
  return new Uint32Array(edges)
}
function create(figure){
  const cloth=[]
  const set=new Set([...figure.meshes,figure.tailor?.mesh])
  for(const m of set){
    if(!m)continue
    const name=m.name.replace(/_mesh$/,'')
    if(!layers.test(name)) continue
    const g=m.geometry, p=g.attributes.position
    let n=p.count
    if(name==='jacket_finish')n=figure.tailor.panelCount
    if(name==='jacket'){
      // The last two islands are sleeves, swept separately by hairSweep.
      let end=n
      while(end && p.getX(end-1)<0)end--
      n=2*end-n
    }
    const lap=name.startsWith('skirt'),faces=g.index.array
    cloth.push({m,n,lap,xyz:new Float32Array(n*3),faces,edges:lap?edgeIndex(faces,n):null})
  }
  return {cloth,values:new Float32Array(W*H),rim:new Float32Array(W*H),v:figure.scene.position.clone()}
}
export function fabric(figure,placed,rig){
  if(!figure?.outfit?.scene.visible)return
  if(!atlas.has(figure))atlas.set(figure,create(figure))
  const state=atlas.get(figure)
  const {cloth,values,rim,v}=state
  // Figure.pose assigns a fresh placed object every time skin, sleeves,
  // collar or skirt is solved. Only the fibre-only tail of an idle pose
  // reuses this field. Refit if a panel was hidden between updates.
  if(state.placed===placed&&cloth.every(item=>item.visible===item.m.visible&&item.version===item.m.geometry.attributes.position.version))
    return state.surface
  for(const item of cloth){
    item.visible=item.m.visible
    item.version=item.m.geometry.attributes.position.version
  }
  const chest=placed.upperChest, ref=rig.at.upperChest.pos
  const u=rotate(chest.q,[1,0,0]),t=rotate(chest.q,[0,.8660254,-.5]),normal=rotate(chest.q,[0,.5,.8660254])
  const o=add(chest.p,rotate(chest.q,sub([0,1.2,0],ref)))
  const U=mid-dot(u,o)/dx,V=152-dot(t,o)/dx,D=-dot(normal,o)
  values.fill(-1)
  const knees=Math.max(placed.leftLowerLeg.p[1],placed.rightLowerLeg.p[1])
  const raised=knees>=chest.p[1]-.45
  if(raised)rim.fill(-1)
  // A steep lace edge can cross an entire grid cell without touching its
  // centre. Capture both endpoints and all half-cell steps along each
  // projected edge. Only use this conservative raster for the loose fibres.
  function edge(x,y,z,X,Y,Z){
    if(Math.max(y,Y)<0||Math.min(y,Y)>=H||Math.max(x,X)<0||Math.min(x,X)>=W)return
    const n=Math.max(1,Math.ceil(2*Math.max(Math.abs(x-X),Math.abs(y-Y))))
    for(let j=0;j<=n;j++){
      const a=Math.round(x+(X-x)*j/n),b=Math.round(y+(Y-y)*j/n)
      if(a<0||a>=W||b<0||b>=H)continue
      const k=b*W+a
      rim[k]=Math.max(rim[k],z+(Z-z)*j/n)
    }
  }
  for(const {m,n,xyz,faces,lap,edges} of cloth){
    if(lap&&knees<chest.p[1]-.45)continue
    if(!m.visible)continue
    const sample=posed(m)
    for(let i=0,j=0;i<n;i++,j+=3){
      const {x,y,z}=sample?sample(i,v):m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld)
      const a=U+(x*u[0]+y*u[1]+z*u[2])/dx, b=V+(x*t[0]+y*t[1]+z*t[2])/dx
      const d=D+x*normal[0]+y*normal[1]+z*normal[2]
      xyz[j]=a; xyz[j+1]=b; xyz[j+2]=d
      const at=Math.round(b)*W+Math.round(a)
      if(a>=0&&a<W-1&&b>=0&&b<H-1&&values[at]<d)values[at]=d
    }
    if(edges)for(let k=0;k<edges.length;k+=2){
      const i=edges[k],j=edges[k+1]
      edge(xyz[i],xyz[i+1],xyz[i+2],xyz[j],xyz[j+1],xyz[j+2])
    }
    for(let k=0;k<faces.length;k+=3){
      const i=3*faces[k],j=3*faces[k+1],l=3*faces[k+2]
      if(i>=xyz.length||j>=xyz.length||l>=xyz.length)continue
      const x=xyz[i],y=xyz[i+1],z=xyz[i+2],X=xyz[j],Y=xyz[j+1],a=xyz[l],b=xyz[l+1]
      const low=Math.max(1,Math.ceil(Math.min(x,X,a))),high=Math.min(W-2,Math.max(x,X,a))
      const bottom=Math.max(1,Math.ceil(Math.min(y,Y,b))),top=Math.min(H-2,Math.max(y,Y,b))
      const det=(X-x)*(b-y)-(Y-y)*(a-x)
      if(Math.abs(det)<1e-6)continue
      for(let r=bottom;r<=top;r++) for(let c=low;c<=high;c++){
        const f=((c-x)*(b-y)-(r-y)*(a-x))/det,g=((r-y)*(X-x)-(c-x)*(Y-y))/det
        if(f<0||g<0||f+g>1)continue
        const depth=z+f*(xyz[j+2]-z)+g*(xyz[l+2]-z)
        const at=r*W+c
        if(depth>values[at])values[at]=depth
      }
    }
  }
  // Maximal support over a finite footprint, with a spherical falloff.
  function sample(x,y,r,field=values){
    let z=-1
    const n=r/dx,lo=Math.max(0,Math.ceil(x-n)),hi=Math.min(W-1,x+n)
    for(let b=Math.max(0,Math.ceil(y-n));b<=Math.min(H-1,y+n);b++){
      const h=n*n-(y-b)*(y-b)
      for(let a=lo;a<=hi;a++){
        const d=field[W*b+a]
        if(d+r<=z)continue
        const rr=h-(a-x)*(a-x)
        if(rr>0)z=Math.max(z,d+Math.sqrt(rr)*dx)
      }
    }
    return z
  }
  // The front depth alone is ambiguous near a shoulder silhouette.
  // Compare its separating distance with the boundary of the *same*
  // posed cloth along the transverse axis. A lock arriving along the
  // edge slides round it instead of being thrown across the full depth.
  const pad=figure.motion?.fiber?.pad
  // The hanging reach of the curl defines when a support and a shoulder
  // can constrain it simultaneously. Preserve the front-sheet solution
  // for free hair where the lateral shortcut would bypass the lapel.
  const bearing=pad&&placed.head.p[1]-pad.at[1]<.701
  const rows=new Map()
  function sideClearance(x,y,r,push){
    if(!bearing||push<.005||Math.abs(x-mid)*dx<.047)return null
    const n=r/dx,lo=Math.max(0,Math.ceil(y-n)),hi=Math.min(H-1,y+n)
    const sign=x>mid?1:-1
    let sweep=-Infinity
    for(let b=lo;b<=hi;b++){
      const key=sign>0?b:~b
      let limit=rows.get(key)
      if(limit===undefined){
        limit=sign>0?W-1:0
        while(sign*(limit-mid)>0&&values[b*W+limit]<=-.99)limit-=sign
        rows.set(key,limit)
      }
      const v=n*n-(y-b)*(y-b)
      if(v>0)sweep=Math.max(sweep,sign*(limit-x)+Math.sqrt(v))
    }
    const d=(sweep+.12)*dx
    return d>=0&&d<push*.84?d*sign:null
  }
  function press(p,r){
    const x=U+dot(p,u)/dx,y=V+dot(p,t)/dx,z=D+dot(p,normal)
    const push=sample(x,y,r)-z
    const side=sideClearance(x,y,r,push)
    if(side!==null){
      for(let j=0;j<3;j++)p[j]+=u[j]*side
      return 0
    }
    if(push>0)for(let j=0;j<3;j++)p[j]+=normal[j]*push
    return push
  }
  const head=placed.head, inv=undo(head.q)
  const origin=rig.at.head.pos, A=rotate(inv,u),B=rotate(inv,t),C=rotate(inv,normal)
  const offset=sub(head.p,rotate(head.q,origin))
  const X=U+dot(offset,u)/dx,Y=V+dot(offset,t)/dx,Z=D+dot(offset,normal)
  function resolve(h){
    const arr=h.attr.position.array
    let minGap=Infinity,near=0,maxPush=0
    for(let i=0;i<arr.length;i+=3){
      const x=arr[i],y=arr[i+1],z=arr[i+2]
      if(h.idx[i/3]<2)continue
      const a=X+(x*A[0]+y*A[1]+z*A[2])/dx,b=Y+(x*B[0]+y*B[1]+z*B[2])/dx
      if(b<0||b>=H||a<0||a>=W)continue
      const d=Z+x*C[0]+y*C[1]+z*C[2]
      // Lace on the lapel and pleated hem have steeper local gradients
      // than the smooth wool panel. Bound spans across the trim separately.
      const depth=sample(a,b,b<102?.0075:b>112?.0063:.0044)
      const gap=d-(raised&&h.idx[i/3]>=9?Math.max(depth,sample(a,b,.008,rim)):depth)
      if(gap<.001)near++
      minGap=Math.min(minGap,gap)
      if(gap>=0)continue
      maxPush=Math.max(maxPush,-gap)
      const side=sideClearance(a,b,.008,-gap)
      if(side!==null){
        arr[i]+=side*A[0];arr[i+1]+=side*A[1];arr[i+2]+=side*A[2]
      }else{
        arr[i]-=gap*C[0];arr[i+1]-=gap*C[1];arr[i+2]-=gap*C[2]
      }
    }
    return {near,maxPushMm:maxPush*1000,minGapMm:Math.max(0,minGap)*1000}
  }
  state.placed=placed
  return state.surface={press,resolve,normal}
}
