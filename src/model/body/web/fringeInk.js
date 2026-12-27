// Keep a fragment of the *current*, skinned expression visible under
// the fringe. The stencil records coverage only after normal depth tests.
// Hands, sleeves, cheek, far eye and backs of the head can't mark a lash.
import {
  AlwaysStencilFunc,EqualStencilFunc,ReplaceStencilOp,
  Camera,Scene,PlaneGeometry,MeshBasicMaterial,Mesh,Vector3,MathUtils
} from 'three'
export function fringePart(id){
  if(id.startsWith('brow_'))return 1
  if(id.startsWith('lash_'))return 2
  if(id==='hair_bangs')return 4
  return /^hair_side_[LR]$/.test(id)?8:0
}
export function markFringe(m,part){
  if(!part)return m
  Object.assign(m,{stencilWrite:true,stencilWriteMask:part>2?12:3,
    stencilRef:part,stencilFunc:AlwaysStencilFunc,stencilZPass:ReplaceStencilOp})
  return m
}

export class FringeInk {
  constructor(){
    this.dir=new Vector3()
    this.layer=new Scene()
    this.camera=new Camera()
    const tile=new PlaneGeometry(2,2)
    for(const [stencilRef,color] of [[5,0x5c2d2c],[6,0x471a25],[9,0x5c2d2c]]){
      const m=new MeshBasicMaterial({color,transparent:true,depthWrite:false,depthTest:false,
        stencilWrite:true,stencilFunc:EqualStencilFunc,stencilRef,stencilFuncMask:15})
      const quad=new Mesh(tile,m)
      quad.frustumCulled=false
      this.layer.add(quad)
    }
  }
  draw(stage) {
    const {r,eye,figure}=stage,head=figure?.nodes?.head
    if(!head||!figure.hair?.visible||!r.getRenderTarget()?.stencilBuffer)return
    const face=this.dir.set(0,0,1).transformDirection(head.matrixWorld).transformDirection(eye.matrixWorldInverse)
    const k=MathUtils.smoothstep(face.z,.33,.90)
    const color=stage.color.enabled
    const [brows,lashes,temples]=this.layer.children
    const alpha=stage.browVeil??.56
    brows.material.opacity=k*alpha*(color?1:.50)
    lashes.material.opacity=k*(stage.lashVeil??.268)*(color?1:.56)
    // Side locks are opaque to lash tips. Only a trace of the brow
    // continues into the thicker mass that frames the temples.
    temples.material.opacity=k*alpha*(color?.4893:.2268)
    brows.material.color.setHex(color?0x5c2d2c:0x454551)
    temples.material.color.copy(brows.material.color)
    lashes.material.color.setHex(color?0x461920:0x343440)
    const clear=r.autoClear,shadows=r.shadowMap.autoUpdate
    try {
      r.autoClear=false
      r.shadowMap.autoUpdate=false
      if(k>.001)r.render(this.layer,this.camera)
    }finally{
      r.shadowMap.autoUpdate=shadows
      r.autoClear=clear
      r.state.buffers.stencil.setMask(0xff)
    }
  }
}
