// Pose-space adjustment. Sweep the tied locks around the head before the
// corresponding upper arm enters their rest position. Distances in drawing px.
const mm = .0008787
function smooth(x) { x=Math.max(0,Math.min(1,x)); return x*x*(3-2*x) }
function prepare(mesh) {
  const geom = mesh.geometry, base = geom.attributes.position.array.slice(), lifted = base.slice()
  const sign = mesh.name.includes('_L') ? 1 : -1
  const bow = mesh.name.includes('bow'), angle=.955*sign
  const co = Math.cos(angle), si = Math.sin(angle)
  for (let i=0; i<base.length; i+=3) {
    const x=base[i]/mm, z=base[i+2]/mm, v=1973.65-base[i+1]/mm
    // The tip keeps its curl, while the root circles the temple with the bow.
    const k=smooth((v-350)/198)
    let X=co*x-si*z, Z=si*x+co*z
    if (bow) { X=sign*(139+.59*(X*sign-139)); Z=92+.58*(Z-80) }
    else { X=sign*(147+.86*(X*sign-147)); Z+=19 }
    lifted[i]=mm*(X*(1-k)+(.92*x+2*sign)*k)
    lifted[i+2]=mm*(Z*(1-k)+(151+.75*(z-92))*k)
  }
  const target = geom.clone()
  target.attributes.position.array.set(lifted)
  target.computeVertexNormals()
  if (target.attributes.tangent && target.attributes.uv && target.index) target.computeTangents()
  const attrs = ['position','normal','tangent'].filter(n=>geom.attributes[n]).map(n=>[geom.attributes[n],geom.attributes[n].array.slice(),target.attributes[n].array])
  let previous=0
  return placed=>{
    const side=sign>0?'left':'right', a=placed[side+'UpperArm'].p,b=placed[side+'LowerArm'].p
    const cos=(b[1]-a[1])/Math.max(1e-6,Math.hypot(...a.map((v,j)=>v-b[j])))
    const w=smooth((cos-.08)/.68)
    if (Math.abs(w-previous)<1e-6) return
    previous=w
    for (const [attr,start,end] of attrs) {
      const arr=attr.array
      for(let j=0;j<arr.length;j++) arr[j]=start[j]+w*(end[j]-start[j])
      attr.needsUpdate=true
    }
  }
}
export function moveLocks(scene,placed) {
  if (!scene.userData.sweep) {
    const parts=[]
    scene.traverse(m=>{ if (m.isMesh && m.name.startsWith('tails_')) parts.push(prepare(m)) })
    scene.userData.sweep=parts
  }
  for (const update of scene.userData.sweep) update(placed)
}
