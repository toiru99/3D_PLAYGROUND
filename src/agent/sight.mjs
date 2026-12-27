import * as T from 'three'
import {rounded,sizeOf} from './world.mjs'
import {fixed,furnishings} from './space.mjs'
import {rad} from './motor.mjs'

const w=480,h=304,fov=65,vec=()=>new T.Vector3(),up=new T.Vector3(0,1,0)
// This anchor represents the interlocutor in the simulated room. It never
// requests a webcam or simulates having a live image of the user.
export function listener(){
  const c=document.createElement('canvas')
  c.width=c.height=192
  const g=c.getContext('2d')
  function dot(x,y,r,color){g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
  dot(96,96,89,'#65483324');dot(96,92,82,'#fffbef');dot(96,92,73,'#64867c')
  dot(96,70,24,'#fffbec')
  g.fillStyle='#fffbec';g.beginPath();g.ellipse(96,129,44,28,0,Math.PI,2*Math.PI);g.fill()
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace
  const point=new T.Sprite(new T.SpriteMaterial({map,depthWrite:false,transparent:true}))
  point.name='listener';point.scale.setScalar(.47);point.visible=false
  return point
}
export function makeSight(stage,f,current,room,point){
  const camera=new T.PerspectiveCamera(fov,w/h,.171,15)
  const target=new T.WebGLRenderTarget(w,h,{samples:2})
  target.texture.colorSpace=T.SRGBColorSpace
  const pix=new Uint8Array(w*h*4),canvas=document.createElement('canvas')
  canvas.width=w;canvas.height=h
  const g=canvas.getContext('2d',{alpha:false}),frame=g.createImageData(w,h)
  const origin=vec(),forward=vec(),base=vec(),p=vec()
  // Test target centres against actual box, seat and sphere extents in the
  // world frame. The full image stays authoritative for partial occlusion.
  const box=new T.Box3(),sphere=new T.Sphere(),ray=new T.Ray(),hit=vec()
  const originW=vec(),pa=vec(),pb=vec(),pc=vec()
  function occluded(id,at,entities){
    const length=pa.fromArray(at).distanceTo(originW)
    if(!length)return false
    for(const [key,e] of Object.entries(entities)){
      if(key===id||!['box','seat','ball'].includes(e.kind))continue
      const [x,y,z]=sizeOf(e),center=pb.fromArray(e.at)
      ray.origin.copy(originW).sub(center).applyAxisAngle(up,-rad*(e.yaw??0))
      ray.direction.copy(pa).sub(originW).normalize().applyAxisAngle(up,-rad*(e.yaw??0))
      let h
      if(e.kind==='ball'){
        const scale=pc.set(2/x,2/y,2/z)
        ray.origin.multiply(scale);ray.direction.multiply(scale).normalize()
        sphere.center.setScalar(0);sphere.radius=1
        h=ray.intersectSphere(sphere,hit)
        if(h){hit.divide(scale);ray.origin.divide(scale)}
      }else{
        box.max.set(x/2,y/2,z/2);box.min.copy(box.max).negate()
        h=ray.intersectBox(box,hit)
      }
      if(h&&ray.origin.distanceTo(hit)<length-.012)return true
    }
    return false
  }
  let number=0
  const candidates=new Map()
  function aim(world){
    // The camera is centred between the two actual eye joints. Averaging
    // the optical axes removes binocular convergence while retaining gaze.
    const {position,yaw}=current()
    base.fromArray(position)
    const l=f.placed.leftEye,r=f.placed.rightEye
    const axis=eye=>vec().set(0,0,1).applyQuaternion(new T.Quaternion(...eye.q))
    origin.fromArray(l.p).lerp(p.fromArray(r.p),.5).applyAxisAngle(up,yaw*rad)
    forward.copy(axis(l)).add(axis(r)).normalize().applyAxisAngle(up,yaw*rad)
    camera.position.copy(origin)
    camera.up.set(0,1,0).applyQuaternion(new T.Quaternion(...f.placed.head.q)).applyAxisAngle(up,yaw*rad)
    camera.lookAt(p.copy(origin).add(forward));camera.updateMatrixWorld()
    originW.copy(origin).add(base)
    const inFrame=[],occludedIds=[]
    candidates.clear()
    for(const [id,e] of Object.entries(world.entities)){
      // An attention point may sit behind the prop's own lampshade,
      // below the front rim or outside the current frame. Also test
      // distinct visible surfaces, using the same lens and obstacles.
      const samples=[e.at]
      if(fixed(e,id)){
        const f=furnishings[id]
        if(f.samples)samples.push(...f.samples)
        if(f.use?.handle)samples.push(f.use.handle)
      }
      const valid=[]
      let inside=false
      for(const pos of samples){
        p.fromArray(pos).sub(base).project(camera)
        if(Math.abs(p.x)>=1||Math.abs(p.y)>=1||Math.abs(p.z)>=1)continue
        inside=true
        if(!occluded(id,pos,world.entities))valid.push(pos)
      }
      if(valid.length){inFrame.push(id);candidates.set(id,valid)}
      else if(inside)occludedIds.push(id)
    }
    return rounded({source:'eyes',width:w,height:h,fovY:fov,position:p.copy(base).add(origin).toArray(),
      direction:forward.toArray(),up:camera.up.toArray(),inFrame,occluded:occludedIds})
  }
  function capture(world){
    const {r}=stage,before=r.getRenderTarget(),shadow=r.shadowMap.enabled,eye=stage.eye
    const lens=aim(world)
    const hidden=[]
    try{
      stage.lab.prepare()
      if(room)room.update(lens.position,world,true)
      const person=world.entities.listener
      if(person){
        point.position.fromArray(person.at).sub(base)
        point.visible=true
      }
      // Only the inside of one's own head is culled. Raised hands, sleeves,
      // room geometry and user-created objects remain in the render.
      for(const mesh of f.meshes)if(mesh.visible&&/^(face|brow_|eye_|lash_|tongue|teeth|mouth)/.test(mesh.name)){
        hidden.push(mesh);mesh.visible=false
      }
      if(room){
        // Include actual furniture surfaces in the observation. The self
        // tolerance allows a marker just inside the surface of its own prop.
        room.room.updateMatrixWorld(true)
        const cast=new T.Raycaster(),surfaces=room.room.children.filter(o=>o.isMesh&&o.visible)
        lens.inFrame=lens.inFrame.filter(id=>{
          const target=world.entities[id]
          const allowance=fixed(target,id)?.097:.012
          for(const pos of candidates.get(id)??[target.at]){
            const d=p.fromArray(pos).sub(base).sub(origin),range=d.length()
            if(range<=allowance+camera.near)return true
            cast.set(origin,d.normalize());cast.near=camera.near;cast.far=range-allowance
            const hits=cast.intersectObjects(surfaces,false)
            if(!hits.length||hits[0].object.userData.entityId===id)return true
          }
          lens.occluded.push(id)
          return false
        })
        if(fixed(world.entities.clock,'clock')&&lens.inFrame.includes('clock')&&room.dial)lens.dial=room.dial
      }
      stage.worldPass.value=false;stage.eye=camera;r.shadowMap.enabled=false
      r.setRenderTarget(target)
      stage.color.draw(stage)
      r.readRenderTargetPixels(target,0,0,w,h,pix)
    }finally{
      for(const m of hidden)m.visible=true
      point.visible=false
      stage.worldPass.value=true;stage.eye=eye;r.shadowMap.enabled=shadow;r.setRenderTarget(before)
      stage.lab.restore()
      if(room)room.update(vec().setFromMatrixPosition(eye.matrixWorld).add(base).toArray(),world)
    }
    for(let y=0;y<h;y++)frame.data.set(pix.subarray((h-1-y)*w*4,(h-y)*w*4),y*w*4)
    g.putImageData(frame,0,0)
    return {...lens,frame:++number,image:canvas.toDataURL('image/jpeg',.88)}
  }
  // A separate, unmirrored front view of the actor, with no furniture,
  // UI or other characters. It cannot leak objects behind her. Its framing
  // and floor are independent of the human's orbit/zoom controls.
  const n=336,bodyTarget=new T.WebGLRenderTarget(n,n,{samples:2})
  bodyTarget.texture.colorSpace=T.SRGBColorSpace
  const bodyCamera=new T.PerspectiveCamera(34,1,.08,9)
  const bodyCanvas=document.createElement('canvas')
  bodyCanvas.width=bodyCanvas.height=n
  const ctx=bodyCanvas.getContext('2d',{alpha:false}),buffer=new Uint8Array(n*n*4),result=ctx.createImageData(n,n)
  function self(){
    const {r,scene}=stage,before=r.getRenderTarget(),shadow=r.shadowMap.enabled,eye=stage.eye
    const hidden=[]
    const draw=current(),back=f.placed.head.p[1]-f.placed.hips.p[1]<.285
    const seat=f.placed.hips.p[1]<.67
    const pivot=(back?new T.Vector3(0,.57,.055):new T.Vector3(0,seat?.631:.89,seat?.11:.045)).applyAxisAngle(up,draw.yaw*rad)
    const offset=(back?new T.Vector3(2.90,1.89,.28):new T.Vector3(seat?1.28:.65,seat?.81:1.08,seat?2.45:3.45)).applyAxisAngle(up,draw.yaw*rad)
    bodyCamera.up.set(0,1,0)
    bodyCamera.position.copy(pivot).add(offset);bodyCamera.lookAt(pivot);bodyCamera.updateMatrixWorld()
    try{
      stage.lab.prepare()
      for(const child of scene.children){
        if(!child.visible||child===f.scene||child.isLight||child===stage.key.target||child===stage.fill.target)continue
        hidden.push(child);child.visible=false
      }
      stage.worldPass.value=false;stage.eye=bodyCamera;r.shadowMap.enabled=false
      r.setRenderTarget(bodyTarget)
      stage.color.draw(stage)
      r.readRenderTargetPixels(bodyTarget,0,0,n,n,buffer)
    }finally{
      for(const o of hidden)o.visible=true
      stage.worldPass.value=true;stage.eye=eye;r.shadowMap.enabled=shadow;r.setRenderTarget(before)
      stage.lab.restore()
    }
    for(let y=0;y<n;y++)result.data.set(buffer.subarray((n-1-y)*n*4,(n-y)*n*4),y*n*4)
    ctx.putImageData(result,0,0)
    return bodyCanvas.toDataURL('image/jpeg',.87)
  }
  return {aim,capture,self,dispose:()=>{target.dispose();bodyTarget.dispose()}}
}
