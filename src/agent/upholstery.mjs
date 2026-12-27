import * as T from 'three'
import {seatInterval} from './supports.mjs'
const ramp=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
export function pad(w,h,d,r){
  // A grid across the entire seat, including its flat part. A rounded box
  // with only bevel segments has no internal vertices to carry a load.
  const g=new T.BoxGeometry(w,h,d,Math.ceil(w/.032),Math.max(3,Math.ceil(h/.034)),Math.ceil(d/.032))
  const p=g.attributes.position,n=g.attributes.normal
  const half=new T.Vector3(w/2-r,h/2-r,d/2-r)
  const a=new T.Vector3(),b=a.clone(),u=a.clone()
  for(let i=0;i<p.count;i++){
    a.fromBufferAttribute(p,i)
    b.copy(a)
    for(const k of ['x','y','z'])b[k]=Math.max(-half[k],Math.min(half[k],b[k]))
    u.subVectors(a,b).normalize()
    p.setXYZ(i,b.x+u.x*r,b.y+u.y*r,b.z+u.z*r)
    n.setXYZ(i,u.x,u.y,u.z)
  }
  return g
}
// Compress the local support using the measured hip load. A broad plateau
// under the seat smoothly falls off at the edge and at the fixed base.
export function springSurface(mesh,topY,baseY,flex){
  const {position:p,color:c}=mesh.geometry.attributes,rest=p.array.slice(),tint=c?.array.slice()
  const factor=new Float32Array(p.count)
  for(let i=0;i<p.count;i++){
    const y=rest[3*i+1]
    factor[i]=flex?flex(rest[3*i],y,rest[3*i+2]):ramp(baseY,topY-.02,y)
  }
  // The room uses unindexed triangles so UVs, colours and crease normals
  // can differ even at the same position. A point needs one pressure solve.
  // Keep a linked list of its copies; never weld the actual render geometry.
  const cells=new Map(),duplicates=new Map(),next=new Int32Array(p.count)
  const grid=x=>Math.floor(x*12),key=(x,z)=>x*65536+z
  const bits=new Uint32Array(rest.buffer,rest.byteOffset,rest.length)
  for(let i=0;i<p.count;i++){
    if(factor[i]<=0)continue
    const a=3*i
    let hash=Math.imul(bits[a],73856093)^Math.imul(bits[a+1],19349663)^Math.imul(bits[a+2],83492791)
    let index=duplicates.get(hash)
    while(index!==undefined&&(rest[index*3]!==rest[a]||rest[index*3+1]!==rest[a+1]||rest[index*3+2]!==rest[a+2])){
      index=duplicates.get(hash=hash+1|0)
    }
    if(index!==undefined){
      next[i]=next[index];next[index]=i
      continue
    }
    duplicates.set(hash,i);next[i]=-1
    const id=key(grid(rest[a]),grid(rest[a+2]))
    let cell=cells.get(id)
    if(!cell){
      cell={indices:[],parts:[],supported:false,active:false}
      cells.set(id,cell)
    }
    cell.indices.push(i)
  }
  duplicates.clear()
  const tiles=[...cells.values()]
  const old=new Float64Array(p.count)
  function cover(x,z,w,d,part){
    const maxX=grid(x+w),maxZ=grid(z+d)
    for(let ix=grid(x-w);ix<=maxX;ix++)for(let iz=grid(z-d);iz<=maxZ;iz++){
      const tile=cells.get(key(ix,iz))
      if(!tile)continue
      if(part)tile.parts.push(part)
      else tile.supported=true
    }
  }
  let prev=null
  return (seat,hip,loads=[])=>{
    const depression=seat?Math.max(0,Math.min(seat.sink,topY+seatInterval-hip[1])):0
    if(!depression&&!prev&&!loads.length)return
    if(prev&&loads.length===prev.loads?.length&&loads.every((p,i)=>Math.abs(p.depth-prev.loads[i].depth)+Math.abs(p.x-prev.loads[i].x)+Math.abs(p.z-prev.loads[i].z)<.00021)&&Math.abs(depression-prev.v)<.00005&&Math.abs(hip[0]-prev.x)+Math.abs(hip[2]-prev.z)<.0003)return
    const cs=Math.cos((seat?.yaw??0)*Math.PI/180),sn=Math.sin((seat?.yaw??0)*Math.PI/180)
    const x=hip[0],z=hip[2]
    if(depression)cover(x,z,.38,.38,null)
    for(const part of loads)cover(part.x,part.z,part.w*1.7,part.d*1.7,part)
    let dirty=false
    for(const tile of tiles){
      const {indices,parts,supported}=tile,active=supported||parts.length>0
      // One last pass over a formerly loaded tile lets its foam recover.
      if(!active&&!tile.active)continue
      tile.active=active
      for(let k=0;k<indices.length;k++){
        const i=indices[k],offset=i*3
        const px=rest[offset],y=rest[offset+1],pz=rest[offset+2]
        let push=0
        if(supported){
          const a=px-x,b=pz-z
          const xx=a*cs-b*sn,zz=b*cs+a*sn
          const radius=Math.hypot(xx/.193,(zz-.018)/.202)
          push=depression*(1-ramp(.68,1.76,radius))
        }
        for(let j=0;j<parts.length;j++){
          const part=parts[j]
          if(push>=part.depth)continue
          const du=px-part.x,dv=pz-part.z
          if(Math.abs(du)>part.w*1.7||Math.abs(dv)>part.d*1.7)continue
          const q=(du/part.w)**2+(dv/part.d)**2
          push=Math.max(push,part.depth*(1-ramp(.08,2.62,q)))
        }
        const sink=(flex?Math.min(push,Math.max(0,y-baseY-.001)):push)*factor[i]
        if(sink===old[i])continue
        dirty=true;old[i]=sink
        const tintScale=1-7.7*sink
        for(let j=i;j>=0;j=next[j]){
          p.setY(j,y-sink)
          if(c)c.setXYZ(j,tint[j*3]*tintScale,tint[j*3+1]*tintScale,tint[j*3+2]*tintScale)
        }
      }
      tile.supported=false;parts.length=0
    }
    prev=depression||loads.length?{x,z,v:depression,loads}:null
    if(!dirty)return
    p.needsUpdate=true
    if(c)c.needsUpdate=true
    else mesh.geometry.computeVertexNormals()
  }
}
