// Sample the same vertices as the renderer. Posed garment geometry changes
// each frame, so only cache the matrix products, never deformed points.
const systems=new WeakMap()
export function contactReader(mesh,matrix){
  const geometry=mesh.geometry,attr=geometry.attributes
  const morphs=geometry.morphAttributes.position,weights=mesh.morphTargetInfluences
  const active=[]
  if(morphs&&weights)for(let i=0;i<weights.length;i++)if(weights[i])active.push(i)
  const g=attr.position
  if(!mesh.isSkinnedMesh||g.itemSize!==3||g.isInterleavedBufferAttribute||g.normalized||active.length&&!geometry.morphTargetsRelative)
    return (i,v)=>mesh.getVertexPosition(i,v).applyMatrix4(matrix)
  const {skeleton,bindMatrix,bindMatrixInverse}=mesh
  if(!attr.skinIndex||!attr.skinWeight||attr.skinWeight.normalized||attr.skinWeight.isInterleavedBufferAttribute||attr.skinIndex.isInterleavedBufferAttribute)
    return (i,v)=>mesh.getVertexPosition(i,v).applyMatrix4(matrix)
  const I=attr.skinIndex.array,W=attr.skinWeight.array
  let cache=systems.get(skeleton)
  if(!cache){
    cache={transforms:skeleton.bones.map(()=>matrix.clone()),stamps:new Uint32Array(skeleton.bones.length),version:0}
    systems.set(skeleton,cache)
  }
  const {transforms,stamps}=cache,version=++cache.version
  const a=g.array
  return (i,v)=>{
    const k=3*i
    let dx=0,dy=0,dz=0
    for(let j=0;j<active.length;j++){
      const id=active[j],m=morphs[id].array,w=weights[id]
      dx+=w*m[k];dy+=w*m[k+1];dz+=w*m[k+2]
    }
    v.set(a[k]+dx,a[k+1]+dy,a[k+2]+dz).applyMatrix4(bindMatrix)
    const {x,y,z}=v
    let X=0,Y=0,Z=0
    for(let n=4*i;n<4*i+4;n++){
      const w=W[n]
      if(!w)continue
      const bone=I[n]
      if(stamps[bone]!==version){
        stamps[bone]=version
        transforms[bone].multiplyMatrices(skeleton.bones[bone].matrixWorld,skeleton.boneInverses[bone])
      }
      const e=transforms[bone].elements
      X+=(e[0]*x+e[4]*y+e[8]*z+e[12])*w
      Y+=(e[1]*x+e[5]*y+e[9]*z+e[13])*w
      Z+=(e[2]*x+e[6]*y+e[10]*z+e[14])*w
    }
    return v.set(X,Y,Z).applyMatrix4(bindMatrixInverse).applyMatrix4(matrix)
  }
}
