import {slerp} from '../model/body/web/rules.js'
// Transfer only dynamic geometry. Rest meshes and the facial layers are static
// or owned by the display thread. All indices, UVs and material bindings stay.
const dynamic=/^(tails_|hair_bangs|skin_mesh|skin_shapes_mesh|stockings|leg_lace|leg_ribbons|skirt|jacket|cuffs|sleeve_ends|brief|blouse|collar|belt|buttons|chest_bow)/
const attrs=['position','normal','tangent','clothLoad']
export function layout(f){
  const chunks=[],seen=new Set(),list=[]
  let count=0
  f.scene.traverse(o=>{
    if(!o.isMesh||!dynamic.test(o.name))return
    for(const k of attrs){
      const attr=o.geometry.getAttribute(k)
      if(!attr||seen.has(attr))continue
      seen.add(attr)
      if(attr.isInterleavedBufferAttribute)throw Error('Interleaved '+o.name)
      // Head vertices on skin and face share a sculpted seam. Their cheek,
      // jaw, lid and phoneme warps belong to the expression renderer, which
      // runs on the display thread. Never overwrite one side with bind data.
      const add=(i,j)=>{
        const start=i*attr.itemSize,end=count+(j-i)*attr.itemSize
        chunks.push({key:o.name+'.'+k,attr,begin:count,end,start})
        list.push(o.name+'.'+k+'@'+start+'='+(end-count));count=end
      }
      if(o.name.startsWith('skin')){
        const p=o.geometry.attributes.position
        let start=null
        for(let i=0;i<=p.count;i++){
          const body=i<p.count&&p.getY(i)<1.34
          if(body&&start==null)start=i
          if(!body&&start!=null){add(start,i);start=null}
        }
      }else add(0,attr.count)
    }
  })
  const bones=f.rig.bones.map(b=>b.name),morphs=[]
  const activeShapes=new Set(f.rig.json.morphs.map(m=>m.name))
  for(const mesh of f.meshes)if(mesh.morphTargetInfluences){
    for(const [key,index] of Object.entries(mesh.morphTargetDictionary)){
      if(activeShapes.has(key)){
        list.push(mesh.name+'.'+key);morphs.push({mesh,index})
      }
    }
  }
  return {chunks,bones,morphs,count,signature:list.join('|')}
}
export function pack(f,b,buf){
  const {chunks,count,bones,morphs}=b
  const geo=buf&&buf.byteLength===count*4?new Float32Array(buf):new Float32Array(count)
  for(const {attr,begin,end,start} of chunks)geo.set(attr.array.subarray(start,start+end-begin),begin)
  const q=new Float32Array(bones.length*7),mix=new Float32Array(morphs.length)
  for(let i=0;i<bones.length;i++){
    const node=f.nodes[bones[i]]
    node.position.toArray(q,7*i)
    node.quaternion.toArray(q,7*i+3)
  }
  for(let i=0;i<mix.length;i++)mix[i]=morphs[i].mesh.morphTargetInfluences[morphs[i].index]
  const m=f.motion
  const motion={cloth:{x:m.cloth.x},soles:m.soles,lapCompression:m.lapCompression,palmLoad:m.palmLoad,
    waist:m.waist,wristLoad:m.wristLoad,sleeveContact:m.sleeveContact,fingerLoad:m.fingerLoad,
    hipSupportMm:m.hipSupportMm,floorClothMm:m.floorClothMm}
  return {q,mix,geo,motion,hair:f.hair.userData.sweep}
}
export function unpack(f,b,prev,next,w){
  const A=prev.geo,B=next.geo
  for(const {attr,begin,end,start} of b.chunks){
    const v=attr.array
    if(w>=.99999)v.set(B.subarray(begin,end),start)
    else for(let k=begin;k<end;k++)v[start+k-begin]=A[k]+(B[k]-A[k])*w
    attr.needsUpdate=true
  }
  const turn={},shift={}
  for(let i=0;i<b.bones.length;i++){
    const n=b.bones[i],o=i*7,nd=f.nodes[n]
    const x=prev.q,y=next.q
    const p=shift[n]=[0,1,2].map(k=>x[o+k]+(y[o+k]-x[o+k])*w)
    const a=[x[o+3],x[o+4],x[o+5],x[o+6]],c=[y[o+3],y[o+4],y[o+5],y[o+6]]
    const q=turn[n]=w>=.99999?c:slerp(a,c,w)
    nd.position.fromArray(p);nd.quaternion.fromArray(q)
  }
  for(let i=0;i<b.morphs.length;i++){
    const {mesh,index}=b.morphs[i]
    mesh.morphTargetInfluences[index]=prev.mix[i]+w*(next.mix[i]-prev.mix[i])
  }
  f.placed=f.rig.place({turn,shift})
  f.expressionRig?.gaze(turn)
  f.scene.updateMatrixWorld(true)
}
