// The waistband is anchored to the spine. Its lower seam follows the hips.
// During a deep forward bend the two intermediate rows can exchange order.
// Keep their spacing along the local panel while leaving both seams fixed.
// GarmentClearance.set restores the bind positions before each frame.
const cache=new WeakMap()
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)

function prepare(figure){
  const mesh=figure.outfit.scene.children.find(m=>m.isSkinnedMesh && m.name.replace(/_mesh$/,'')==='skirt')
  if(!mesh)return null
  const g=mesh.geometry, {position:p,skinIndex:si,skinWeight:sw}=g.attributes
  const idx=g.index.array, columns=[]
  // skirt.yoke(false) has 56 columns. Only rows 2 and 3 are adjusted.
  // Both lie above the turned hem, which has separate shading vertices.
  const rest=figure.clearance.parts.find(r=>r.attr===p)?.rest||p.array
  for(let k=0;k<56;k++){
    const ids=[1,2,3,4].map(row=>idx[(row*56+k)*6])
    if(ids.some(i=>i>=336))return null
    const gap=(i,j)=>Math.hypot(...[0,1,2].map(d=>rest[3*ids[i]+d]-rest[3*ids[j]+d]))
    const first=gap(0,1),middle=gap(1,2),last=gap(2,3)
    const total=first+middle+last
    columns.push({ids,middle,total,u:first/total,v:(first+middle)/total})
  }
  return {mesh,p,si:si.array,sw:sw.array,columns,points:[0,1,2,3].map(()=>mesh.position.clone())}
}

// Convert the desired deformed offset to a coordinate offset before skinning.
// Only the linear part is needed because the input is a difference vector.
// The garment is bound in model space with identity bind matrices.
function shift(s,i,x,y,z){
  const M=s.mesh.skeleton.boneMatrices
  let a=0,b=0,c=0,d=0,e=0,f=0,g=0,h=0,k=0
  for(let j=4*i;j<4*i+4;j++){
    const w=s.sw[j],t=16*s.si[j]
    if(!w)continue
    a+=w*M[t];b+=w*M[t+4];c+=w*M[t+8]
    d+=w*M[t+1];e+=w*M[t+5];f+=w*M[t+9]
    g+=w*M[t+2];h+=w*M[t+6];k+=w*M[t+10]
  }
  const det=a*(e*k-f*h)+b*(f*g-d*k)+c*(d*h-e*g)
  if(Math.abs(det)<.10)return
  const r=s.p.array
  r[3*i]+=((e*k-f*h)*x+(c*h-b*k)*y+(b*f-c*e)*z)/det
  r[3*i+1]+=((f*g-d*k)*x+(a*k-c*g)*y+(c*d-a*f)*z)/det
  r[3*i+2]+=((d*h-e*g)*x+(b*g-a*h)*y+(a*e-b*d)*z)/det
}

export function yoke(figure,enabled){
  if(!enabled||!figure.outfit?.scene.visible)return
  if(!cache.has(figure))cache.set(figure,prepare(figure))
  const s=cache.get(figure)
  if(!s)return
  let changed=false
  const [a,b,c,d]=s.points
  for(const {ids,middle,total,u,v} of s.columns){
    for(let i=0;i<4;i++)s.mesh.getVertexPosition(ids[i],s.points[i])
    const x=d.x-a.x,y=d.y-a.y,z=d.z-a.z
    const length=Math.sqrt(x*x+y*y+z*z)
    if(length<.005)continue
    const relative=((c.x-b.x)*x+(c.y-b.y)*y+(c.z-b.z)*z)/(middle*length)
    const pressure=smooth((.55-relative)/.43)*smooth((length/total-.20)/.28)
    if(!pressure)continue
    if(!changed){s.mesh.skeleton.update();changed=true}
    shift(s,ids[1],(a.x+x*u-b.x)*pressure,(a.y+y*u-b.y)*pressure,(a.z+z*u-b.z)*pressure)
    shift(s,ids[2],(a.x+x*v-c.x)*pressure,(a.y+y*v-c.y)*pressure,(a.z+z*v-c.z)*pressure)
  }
  if(changed)s.p.needsUpdate=true
}
