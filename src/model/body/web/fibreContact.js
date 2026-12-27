// A garment cap can fold past the arm capsule without moving the bone.
// Refit the posed sleeve triangles in the lock's local space. Only the
// narrow, loose parts of a lock need a second constraint after the sweep.
import {sheet,append,read,tree,refit,collect,near,box} from './contactGeometry.js'
import {cross,sub,unit,rotate,undo} from './rules.js'
import {depth} from './layers.js'

const cache=new WeakMap(),margin=.00085
function sleeves(figure){
  const layer=sheet()
  for(const m of figure.outfit.scene.children){
    if(!m.isSkinnedMesh||!/^jacket(_mesh)?$/.test(m.name))continue
    const p=m.geometry.attributes.position
    let end=p.count
    while(end&&p.getX(end-1)<0)end--
    const start=2*end-p.count
    if(start<=0||start>=p.count)continue
    append(layer,m,i=>i>=start)
  }
  if(!layer.points.length)return null
  // A wide strand can bridge both sides of the narrow bow even when
  // none of its vertices touch the fabric depth field. Test its edges.
  const bow=layer.bow=figure.outfit.scene.children.find(m=>m.isSkinnedMesh&&/^chest_bow(_mesh)?$/.test(m.name))
  if(bow)append(layer,bow,()=>true)
  layer.tree=tree(layer.faces)
  return layer
}
function fit(layer,head,origin){
  read(layer)
  const inv=undo(head.q)
  const X=rotate(inv,[1,0,0]),Y=rotate(inv,[0,1,0]),Z=rotate(inv,[0,0,1])
  for(const {p,xyz:v} of layer.points){
    const x=p[0]-head.p[0],y=p[1]-head.p[1],z=p[2]-head.p[2]
    for(let i=0;i<3;i++)v[i]=origin[i]+x*X[i]+y*Y[i]+z*Z[i]
  }
  refit(layer.tree)
}
// Neighbouring triangles along a curl share a short stretch of vertices.
// Test their boxes together so a distant sleeve costs one query per strip.
function strips(h){
  const layers=[],idx=h.index,p=h.attr.position.array
  for(let k=0;k<idx.length;k+=48){
    const faces=[],ids=new Set()
    for(let i=k;i<Math.min(idx.length,k+48);i+=3){
      const a=[]
      for(let j=i;j<i+3;j++){
        const t=3*idx[j]
        ids.add(t)
        a.push({xyz:p.subarray(t,t+3),id:t})
      }
      faces.push(a)
    }
    layers.push({ids:[...ids],faces,u:0,U:0,v:0,V:0,d:0,D:0})
  }
  return layers
}
function pushFibre(h,layer){
  const p=h.attr.position.array
  const rows=h.sleeveStrips??=strips(h)
  const nearFaces=[],loads=new Map()
  let maxPush=0
  for(const r of rows){
    let u=Infinity,v=u,d=u,U=-u,V=-u,D=-u
    for(const i of r.ids){
      const x=p[i],y=p[i+1],z=p[i+2]
      u=Math.min(u,x);v=Math.min(v,y);d=Math.min(d,z)
      U=Math.max(U,x);V=Math.max(V,y);D=Math.max(D,z)
    }
    r.u=u;r.v=v;r.d=d;r.U=U;r.V=V;r.D=D
    nearFaces.length=0
    collect(r,layer.tree,margin,nearFaces)
    if(!nearFaces.length)continue
    for(const a of r.faces){
      box(a)
      for(const b of nearFaces){
        if(!near(a,b,margin))continue
        const ribbon=b[0].m===layer.bow
        if(ribbon&&!layer.bow.visible)continue
        const n=ribbon?layer.outward:unit(cross(sub(b[1].xyz,b[0].xyz),sub(b[2].xyz,b[0].xyz)))
        // Require contact in both directions. This excludes a different
        // wisp on the opposite side of the same arm. Include edge crossings.
        const gap=depth(a,b,n,margin)
        if(!(gap>0)||!(depth(b,a,n,margin)>0))continue
        const force=gap<margin?gap*gap/(2*margin):gap-margin*.5
        for(const {id,xyz} of a)if((loads.get(id)?.force||0)<force)
          loads.set(id,{force,n,x:xyz[0],y:xyz[1],z:xyz[2]})
        maxPush=Math.max(maxPush,force)
      }
    }
  }
  if(!loads.size)return 0
  // Distribute pressure across the strands, including duplicate UV seam
  // positions. A compact smooth falloff leaves the remaining wave intact.
  const width=.017,sites=[...loads.values()]
  for(let i=0;i<p.length;i+=3){
    let strength=0,dir
    for(const q of sites){
      const dx=p[i]-q.x,dy=p[i+1]-q.y,dz=p[i+2]-q.z
      const t=1-(dx*dx+dy*dy+dz*dz)/(width*width)
      if(t>0&&q.force*t*t>strength){strength=q.force*t*t;dir=q.n}
    }
    if(strength){
      p[i]+=strength*dir[0];p[i+1]+=strength*dir[1];p[i+2]+=strength*dir[2]
    }
  }
  return maxPush
}
export function fibreContact(figure,placed,origin){
  if(!figure?.outfit?.scene.visible)return
  if(!cache.has(figure))cache.set(figure,sleeves(figure))
  const layer=cache.get(figure)
  if(!layer||!layer.parts[0].m.visible)return
  const version=layer.parts[0].m.geometry.attributes.position.version
  const bowVersion=layer.bow?.geometry.attributes.position.version
  if(layer.placed!==placed||layer.version!==version||layer.bowVersion!==bowVersion){
    layer.bowVersion=bowVersion
    layer.outward=rotate(undo(placed.head.q),rotate(placed.upperChest.q,[0,.5,Math.sqrt(.75)]))
    fit(layer,placed.head,origin)
    layer.placed=placed;layer.version=version
  }
  return h=>{
    let mm=0
    for(let i=0;i<3;i++){
      const move=pushFibre(h,layer)
      mm+=move*1000
      if(move<.0001)break
    }
    return mm
  }
}
