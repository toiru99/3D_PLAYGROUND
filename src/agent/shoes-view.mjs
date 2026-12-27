import * as T from 'three'
import {knit,courseSize,seam} from './socks.mjs'
import {yawQ} from './motor.mjs'
// The shoe-filling last in the asset and the unshod knit are alternate
// continuations of exactly the same ankle loop. Keep the original dressed
// indices and create the other three combinations just once.
export function ankleCourses(stock){
  const g=stock.geometry,raw=g.index
  const state=[raw],first=seam.left+courseSize,last=seam.right+courseSize
  if(!raw||g.attributes.position.count<last+360)throw Error('Stocking topology changed')
  const part=i=>i>=first&&i<first+360?1:i>=last&&i<last+360?2:0
  for(let mask=1;mask<=3;mask++){
    const ids=[]
    for(let j=0;j<raw.count;j+=3){
      const a=raw.getX(j),b=raw.getX(j+1),c=raw.getX(j+2)
      if(!((part(a)|part(b)|part(c))&mask))ids.push(a,b,c)
    }
    state.push(new T.BufferAttribute(new raw.array.constructor(ids),1))
  }
  return mask=>{if(g.index!==state[mask])g.setIndex(state[mask])}
}
export function makeKnit(stock,side,offset){
  const {points,faces,colors}=knit[side]
  const g=new T.BufferGeometry(),data=stock.geometry.attributes
  const p=new T.BufferAttribute(points.slice(),3),N=p.count
  const skinIndex=new T.Uint16BufferAttribute(new Uint16Array(N*4),4)
  const skinWeight=new T.Float32BufferAttribute(new Float32Array(N*4),4)
  const ankle=stock.skeleton.bones.findIndex(b=>b.name===side+'Foot')
  if(ankle<0)throw Error('Missing '+side+'Foot')
  for(let i=0;i<N;i++){
    const j=i%courseSize,src=seam[side]+j,row=Math.floor(i/courseSize)
    const t=Math.min(1,row/6),u=1-t*t*(3-2*t)
    const A=data.position,first=3*j
    // Match bind positions and all four influences on the seam. Taper
    // through three courses into the rigid foot used by the sole solver.
    const component=(k,v)=>points[i*3+k]+offset[k]+u*(v-offset[k]-points[first+k])
    p.setXYZ(i,component(0,A.getX(src)),component(1,A.getY(src)),component(2,A.getZ(src)))
    let joint=-1,spare=-1
    for(let k=0;k<4;k++){
      const b=data.skinIndex.getComponent(src,k),w=data.skinWeight.getComponent(src,k)
      if(b===ankle)joint=k
      if(w===0)spare=k
      skinIndex.setComponent(i,k,b)
      skinWeight.setComponent(i,k,w*u)
    }
    if(joint<0)joint=spare
    if(joint<0)throw Error('No spare skin influence')
    skinIndex.setComponent(i,joint,ankle)
    skinWeight.setComponent(i,joint,skinWeight.getComponent(i,joint)+1-u)
  }
  g.setAttribute('position',p);g.setAttribute('color',new T.BufferAttribute(colors,3))
  g.setAttribute('skinIndex',skinIndex);g.setAttribute('skinWeight',skinWeight)
  g.setIndex(faces);g.computeVertexNormals()
  for(let j=0;j<courseSize;j++)g.attributes.normal.copyAt(j,data.normal,seam[side]+j)
  g.setAttribute('uv',new T.BufferAttribute(new Float32Array(N*2),2))
  const sock=new T.SkinnedMesh(g,stock.material)
  sock.bindMode=stock.bindMode
  sock.bind(stock.skeleton,stock.bindMatrix)
  sock.name=side+'Knit';sock.castShadow=true;sock.receiveShadow=true
  sock.frustumCulled=false;sock.visible=false
  sock.position.copy(stock.position);sock.quaternion.copy(stock.quaternion);sock.scale.copy(stock.scale)
  stock.parent.add(sock)
  return sock
}
// Keep the original authored shoes, straps and buckles. They are rigidly
// weighted to one ankle each. Split by the actual triangle's binding so the
// SAME object can change parent from a moving ankle to the room floor.
export function makeShoes(stage,a){
  const {f}=a,parts=f.meshes.filter(m=>/^(shoes|shoe_straps|buckles)(_mesh)?$/.test(m.name)&&m.visible)
  const stock=f.meshes.find(m=>m.name==='stockings_mesh'),courses=ankleCourses(stock)
  const left=new T.Group(),right=new T.Group()
  const racks={left,right},socks={}
  const floor=new T.Group();stage.scene.add(floor)
  for(const side of ['left','right']){
    const pivot=racks[side],bone=f.nodes[side+'Foot'],offset=f.rig.at[side+'Foot'].pos
    pivot.name=side+'Shoe'
    bone.add(pivot)
    const sock=socks[side]=makeKnit(stock,side,offset)
    sock.name='stockings_mesh';stage.color.register(sock);sock.name=side+'Knit'
    for(const m of parts){
      const geom=m.geometry,attr=geom.attributes,tri=geom.index,idx=i=>tri?tri.getX(i):i
      const indices=[]
      for(let i=0;i<(tri?.count??attr.position.count);i+=3){
        const k=idx(i),which=m.skeleton.bones[attr.skinIndex.getX(k)].name
        if(!which.startsWith(side))continue
        indices.push(k,idx(i+1),idx(i+2))
      }
      if(!indices.length)continue
      const mesh=geom.clone()
      mesh.deleteAttribute('skinIndex');mesh.deleteAttribute('skinWeight')
      mesh.setIndex(indices)
      const o=new T.Mesh(mesh,m.material)
      o.position.fromArray(offset).negate()
      o.name=m.name;o.castShadow=o.receiveShadow=true;o.frustumCulled=false
      stage.color.register(o);pivot.add(o)
    }
  }
  if(!left.children.length||!right.children.length)throw Error('Missing shoe triangles')
  for(const part of parts)part.visible=false
  function update(draw){
    const wear=draw.footwear??a.footwear
    courses((wear.left?1:0)|(wear.right?2:0))
    floor.position.fromArray(draw.position).negate()
    for(const side of ['left','right']){
      const pivot=racks[side],bone=f.nodes[side+'Foot']
      const placed=(draw.footwear??a.footwear)[side]
      if(placed){
        if(pivot.parent!==floor)floor.add(pivot)
        pivot.position.fromArray(placed.ankle)
        pivot.quaternion.fromArray(yawQ(placed.yaw)).multiply(new T.Quaternion(...a.j.rig.json.shoes[side+'Foot'].turn))
        socks[side].visible=true
      }else{
        if(pivot.parent!==bone)bone.add(pivot)
        pivot.position.set(0,0,0);pivot.quaternion.identity()
        socks[side].visible=false
      }
    }
  }
  return {update,racks,floor}
}
