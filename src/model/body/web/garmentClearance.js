// Two small bind-space corrections to keep the layers in order. Restoring
// from the saved coordinates at every update also allows an exact A/B switch.
import { sub, rotate, undo } from './rules.js'
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
export class GarmentClearance {
  constructor(scene) {
    this.parts=[]
    scene.traverse(o=>{
      if(!o.isMesh)return
      const name=o.name.replace(/_mesh$/,'')
      if(!['brief','skirt','skirt_lace','cuffs','sleeve_ends'].includes(name))return
      const attr=o.geometry.attributes.position, rest=attr.array.slice(), changes=[], front=[]
      for(let i=0;i<rest.length;i+=3){
        const x=rest[i], y=rest[i+1], z=rest[i+2], r=Math.abs(x), sign=x>0?1:-1
        if(name==='brief'){
          // Both elastic edges follow the original rig. Ease the side
          // and back panels only. The front and its ribbon stay together.
          const seam=o.geometry.attributes.uv
          const d=seam.getX(i/3),waist=seam.getY(i/3)
          const w=smooth((y-.794)/.064)*smooth(waist/20)*smooth(d/16)*(1-smooth((z-.024)/.029))
          const back=smooth((.033-z)/.061)
          if(w)changes.push([i,0,-(.076+.036*back)*x*w,(.021-z)*(.12+.063*back)*w])
        } else if(name.startsWith('skirt')){
          // As the spine tilts back, give the front pleats space over
          // the waist, tapering the response out at both sewn edges.
          const give=smooth((z-.035)/.057)*smooth((y-.783)/.075)*smooth((.990-y)/.055)
          if(give)front.push([i+2,give])
        }
      }
      this.parts.push({attr,rest,changes,front})
    })
  }
  set(placed,enabled){
    const hips=placed.hips
    const chest=rotate(undo(hips.q),sub(placed.chest.p,hips.p))
    const arch=enabled?Math.min(.009,Math.max(0,.01335-chest[2])*.50):0
    for(const {attr,rest,changes,front} of this.parts){
      attr.array.set(rest)
      for(const [i,side,dx,dz] of changes) {
        const t=+enabled
        attr.array[i]=rest[i]+dx*t;attr.array[i+2]=rest[i+2]+dz*t
      }
      if(arch)for(const [i,w] of front)attr.array[i]+=w*arch
      attr.needsUpdate=true
    }
  }
}
