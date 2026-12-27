import {springSurface,pad} from './upholstery.mjs'
import {lightRoom,markWorld} from './lighting.mjs'
import {makeShoes} from './shoes-view.mjs'
import {bedding} from './bedding.mjs'
import {loadArt} from './gallery.mjs'
import {placeInHand} from './interaction.mjs'
import {study} from './room.mjs'
import {makeSight,listener} from './sight.mjs'
import {fixed} from './space.mjs'
import {startStream} from './stream.mjs'
import * as T from 'three'
import {composition} from './composition.mjs'
import {download,prefetch} from './download.mjs'
import {Stage} from '../model/body/web/stage.js'
import {Figure} from '../model/body/web/figure.js'
import {Motion} from '../model/body/web/motion.js'
import {Tailoring} from '../model/body/web/tailoring.js'
import {Actor} from './actor.mjs'
import {rad,worldAt} from './motor.mjs'
import {sizeOf} from './world.mjs'
import {makeContract} from './contract.mjs'

function softShadow(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=96
  const g=canvas.getContext('2d'),r=g.createRadialGradient(48,48,2,48,48,48)
  r.addColorStop(0,'#39262f60');r.addColorStop(.45,'#49344228');r.addColorStop(1,'#483b4300')
  g.fillStyle=r;g.fillRect(0,0,96,96)
  const texture=new T.CanvasTexture(canvas)
  texture.colorSpace=T.SRGBColorSpace
  const mesh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false}))
  mesh.rotation.x=-Math.PI/2
  return mesh
}
function entities(root,world){
  for(const o of root.children.slice()){root.remove(o);o.geometry.dispose();o.material.dispose()}
  for(const [id,e] of Object.entries(world.entities)){
    if(fixed(e,id))continue
    const isBall=e.kind==='ball',block=e.kind==='box'||e.kind==='seat'
    const geo=e.kind==='seat'?pad(...sizeOf(e),Math.min(.029,Math.min(...sizeOf(e))*.32)):block?new T.BoxGeometry(1,1,1):isBall?new T.SphereGeometry(.5,32,22):new T.RingGeometry(.056,.061,48)
    const color=e.color??(isBall?0x91abe1:block?0xb3a6a0:0x8385aa)
    const mat=block||isBall?new T.MeshStandardMaterial({color,roughness:.61}):new T.MeshBasicMaterial({color,side:T.DoubleSide})
    const o=new T.Mesh(geo,mat)
    o.position.fromArray(e.at)
    if(block||isBall){
      if(e.kind==='seat'){
        geo.rotateY((e.yaw??0)*rad);geo.translate(...e.at);o.position.set(0,0,0)
        const h=sizeOf(e)[1]
        const press=springSurface(o,e.at[1]+h*.5,e.at[1]+h*.15)
        o.userData.load=(seat,hip)=>press(seat?.object===id?seat:null,hip)
      }else{o.scale.fromArray(sizeOf(e));o.rotation.y=(e.yaw??0)*rad}
      o.castShadow=true;o.receiveShadow=true
    }else if(e.kind==='person'){
      // World participants are anchors, not extra unrigged character meshes.
      o.position.y=.002;o.rotation.x=-Math.PI/2;o.scale.setScalar(2.8)
    }else o.scale.setScalar(.47)
    root.add(o)
  }
}
export async function createScene(canvas,manual,progress=()=>{}){
  progress(.045)
  const withRoom=true
  const downloads=prefetch(),art=loadArt()
  const yieldPage=()=>globalThis.scheduler?.yield?.()??new Promise(resolve=>setTimeout(resolve,0))
  const stage=new Stage(canvas,manual,()=>({...boxes.whole,high:withRoom?3.32:1.995}))
  stage.minHeight=.48
  stage.key.shadow.mapSize.set(1024,1024)
  stage.r.shadowMap.autoUpdate=false
  stage.r.shadowMap.needsUpdate=true
  canvas.addEventListener('webglcontextrestored',()=>{stage.r.shadowMap.needsUpdate=true;stage.draw()})
  const windowLight=lightRoom(stage)
  const {body,outfit,hair,clips,rig,suit,textures,files}=await download(progress,art,stage.color.ready,downloads)
  const f=new Figure(body,rig)
  stage.dress(outfit.scene,true);f.wear(outfit,suit);f.motion=new Motion();stage.show(f)
  f.tailor=new Tailoring(f,T);stage.color.register(f.tailor.mesh)
  f.hair=stage.dress(hair.scene);f.nodes.head.add(f.hair);f.hair.position.fromArray(f.rig.at.head.pos).negate()
  stage.color.enabled=true
  progress(.8)
  await yieldPage()
  const props=new T.Group(),grid=new T.GridHelper(12,48,0x93869c,0x9993ac)
  grid.visible=false;grid.material.transparent=true;grid.material.opacity=.36;grid.material.depthWrite=false
  const studyRoom=withRoom?study(textures,stage.r,()=>a.simTime??0):null,point=listener(),cam=new T.PerspectiveCamera()
  if(studyRoom){markWorld(studyRoom.room,stage.worldPass);stage.scene.add(studyRoom.room)}
  stage.scene.add(grid,props,point)
  const shadows=withRoom?[]:[softShadow(),softShadow(),softShadow()]
  if(shadows.length)stage.scene.add(...shadows)
  progress(.83)
  await yieldPage()
  const a=new Actor(f,clips),contract=makeContract(f.rig.json,clips)
  f.pose(a.base,0);f.face({})
  progress(.85)
  const shoes=makeShoes(stage,a)
  a.stream=startStream(a,{files,rig,suit})
  const compose=studyRoom?composition(a,studyRoom.room):null
  let partner=false,follow=true,view='whole',fixed=[0,.88,0],initialQ=new T.Quaternion()
  const boxes={whole:{mid:[0,.732,0],high:2.25,wide:.955},upper:{mid:[0,1.13,.04],high:1.37,wide:.825},close:{mid:[0,1.448,.06],high:.576,wide:.57}}
  function setView(key,animate=true){
    if(!boxes[key])return
    if(!partner)compose?.reset()
    partner=false;view=key;follow=true;stage.own=false
    stage.box={...boxes[key]}
    if(animate){stage.fit(stage.box);stage.look?.('front')}
    else {stage.view.pitch=stage.view.yaw=0;stage.there();stage.draw()}
  }
  a.onView=spec=>{
    partner=false
    delete stage.movers.fit;delete stage.movers.look
    if(spec.follow!==undefined)follow=spec.follow
    if(spec.center){fixed=spec.center.slice();if(spec.follow===undefined)follow=false}
    if(follow&&spec.center)stage.view.mid.fromArray(spec.center)
    if(spec.height)stage.view.high=spec.height
    if(spec.yaw!==undefined)stage.view.yaw=spec.yaw*rad
    if(spec.pitch!==undefined)stage.view.pitch=spec.pitch*rad
    stage.own=true;manual()
  }
  let world
  a.sceneChanged=next=>{if(world!==next){entities(props,next);if(studyRoom)markWorld(props,stage.worldPass)}world=next}
  const current=()=>a.stream?.ready?a.stream.display:a
  const sight=makeSight(stage,f,current,studyRoom,point)
  const pointerAt=(u,v)=>{
    const origin=new T.Vector3().setFromMatrixPosition(stage.eye.matrixWorld)
    const ray=new T.Ray(origin,new T.Vector3(2*u-1,1-2*v,.5).unproject(stage.eye).sub(origin).normalize())
    const p=ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),0),new T.Vector3())
    if(!p)return null
    return p.add(new T.Vector3(...current().position)).toArray()
  }
  const room=new T.Color(0xffede9)
  stage.captureBackground=room
  const oldCenter=new T.Vector3()
  let shadowBones=null,shadowYaw=NaN
  // Reframe from the settled skeleton. Manual orbit, panning, zooming
  // or an explicit camera command all take priority.
  const rememberFrame=()=>{
    if(!studyRoom)return
    stage.own=true
    if(partner){partner=false;manual()}
  }
  canvas.addEventListener('wheel',rememberFrame,{capture:true,passive:true})
  canvas.addEventListener('pointermove',e=>{if(e.buttons)rememberFrame()},{capture:true})
  canvas.addEventListener('keydown',e=>{if(e.key.startsWith('Arrow'))rememberFrame()},{capture:true})
  function frameBody(){
    if(!studyRoom||stage.own||!follow||stage.movers.fit||stage.movers.look)return
    const b=boxes[view],v=stage.view
    const seated=T.MathUtils.smoothstep(a.supportProgress??0,0,1),rest=T.MathUtils.smoothstep(a.recumbent??0,.27,.925)
    const head=f.placed.head.p,torso=f.placed.upperChest.p,draw=current()
    const eyeTarget=new T.Vector3(...head).add(new T.Vector3(0,.038,.025))
    if(view==='upper')eyeTarget.lerp(new T.Vector3(...torso),.52)
    if(view!=='whole'){
      eyeTarget.applyAxisAngle(new T.Vector3(0,1,0),draw.yaw*rad)
      v.mid.fromArray(b.mid).lerp(eyeTarget,Math.min(1,seated+.035))
    }else v.mid.set(0,b.mid[1]-.211*seated+.101*rest,0)
    v.high=Math.max(b.high-seated*(1-rest)*(view==='whole'?.325:0)-rest*(view==='whole'?.397:0),b.wide/stage.ratio)
    if(view==='whole'){
      const h=Math.max(325,stage.canvas.clientHeight)
      const reserve=Math.min(.287,(h<550?83:145)/h)
      const extra=Math.max(0,1.697/(.916-reserve)-2.25)
      v.high+=extra
      v.mid.y-=.403*extra
    }
    v.pitch=.048+.137*seated+.321*rest
    const facing=a.support?.yaw??0
    const sway=Math.abs(facing)>165?153:facing*.73
    v.yaw=(sway*seated+rest*(158-sway))*rad
    if(view==='whole'&&!rest)compose?.orbit(v,draw,stage.ratio)
  }
  stage.lab={
    budget:2750000,density:2.05,ink:.85,worldLayer:!!studyRoom,
    camera(){
      frameBody()
      // Never let an orbit go through the floor or the lower bed frame.
      stage.view.pitch=T.MathUtils.clamp(stage.view.pitch,.015,1.126)
      if(!follow)stage.view.mid.fromArray(fixed).sub(new T.Vector3(...a.position))
    },aim(){
      if(!studyRoom){windowLight();return}
      const v=stage.view,distance=Math.max(1.36,1.43*v.high)
      const back=stage.axes(v)[2]
      cam.position.copy(v.mid).addScaledVector(back,distance);cam.lookAt(v.mid)
      cam.near=.065;cam.far=23
      cam.fov=2*Math.atan(v.high/(distance*2))/rad;cam.aspect=stage.ratio
      const eye=world?.entities?.listener?.at
      if(partner&&eye){
        const draw=current()
        const h=new T.Vector3(...f.placed.head.p).applyAxisAngle(new T.Vector3(0,1,0),draw.yaw*rad)
        cam.position.fromArray(eye).sub(new T.Vector3(...draw.position))
        const dist=Math.max(.24,cam.position.distanceTo(h))
        h.y-=Math.min(.51,.173*dist)
        cam.lookAt(h)
        cam.fov=40+40*(1-T.MathUtils.smoothstep(dist,.4,2.65))
        compose?.partner(cam,draw,f.placed,h)
        cam.near=.045
      }else if((a.recumbent??0)>.4&&stage.own){
        const length=Math.abs(Math.cos(v.yaw-(current().yaw??0)*rad))
        const elev=Math.min(1,((a.recumbent??0)-.4)/.34)
        const pitch=Math.max(v.pitch,elev*(.32+.483*length**5))
        cam.position.copy(v.mid).addScaledVector(stage.axes({...v,pitch})[2],distance)
        cam.lookAt(v.mid)
      }
      cam.updateProjectionMatrix();cam.updateMatrixWorld()
      for(const k of ['matrixWorld','matrixWorldInverse','projectionMatrix','projectionMatrixInverse'])stage.eye[k].copy(cam[k])
      stage.distance=partner?Math.max(.22,cam.position.length()):distance;stage.depthRange=[cam.near,cam.far];windowLight()
    },
    prepare(){
      const {appearance}=a
      stage.color.enabled=appearance.color
      stage.irisLook={simple:0,amber:1,ice:2}[appearance.iris]
      for(const k of ['browVeil','lashVeil','irisDepth'])stage[k]=appearance[k]
      // Floating origin keeps shadow and clip ranges precise even far from (0,0).
      const draw=a.stream?.ready?a.stream.display:a
      if(f.placed!==shadowBones||draw.yaw!==shadowYaw){
        stage.r.shadowMap.needsUpdate=true;shadowBones=f.placed;shadowYaw=draw.yaw
      }
      initialQ.copy(f.scene.quaternion)
      shoes.update(draw)
      if(world&&a.held)placeInHand(a,world,draw)
      f.scene.rotation.y=draw.yaw*rad
      f.scene.updateMatrixWorld(true)
      props.position.fromArray(draw.position).negate()
      grid.position.set(-(draw.position[0]%1),0,-(draw.position[2]%1))
      oldCenter.fromArray(draw.position)
      const hip=worldAt(draw,f.placed.hips.p)
      for(const o of props.children)o.userData.load?.(a.support,hip)
      if(studyRoom){
        studyRoom.contact.refresh(draw,f.placed,world,f.hair.userData.sweep)
        studyRoom.load(a.support,hip,bedding(a,draw))
        studyRoom.room.position.copy(props.position)
        studyRoom.update(cam.position.clone().add(oldCenter).toArray(),world)
        if(!partner)studyRoom.observer.frame(cam,draw,f.placed,a.support,world)
      }
      if(!studyRoom)for(const [i,k] of ['hips','leftFoot','rightFoot'].entries()){
        const o=shadows[i]
        o.position.fromArray(worldAt(draw,f.placed[k].p)).sub(oldCenter)
        const y=o.position.y
        o.position.y=i?.002:.001
        o.scale.set(i?.19:.79,i?.34:.56,1)
        o.rotation.z=draw.yaw*rad
        o.material.opacity=i?Math.max(0,.98-(y-.128)*5):.45
      }
    },
    restore(){
      f.scene.quaternion.copy(initialQ);f.scene.updateMatrixWorld(true)
    }
  }
  setView('whole',false)
  // Submit the character and room shaders together. Waiting on the GPU
  // program queue frees the main thread for the loading screen and input.
  stage.lab.camera();stage.lab.aim();stage.lab.prepare()
  let ready
  try{
    stage.r.setRenderTarget(stage.finish.target)
    ready=Promise.all([stage.color.draw(stage,true),
      stage.r.compileAsync(stage.finish.fringe.layer,stage.finish.fringe.camera),
      stage.r.compileAsync(stage.finish.scene,stage.finish.camera)])
  }finally{
    stage.r.setRenderTarget(null)
    stage.lab.restore()
  }
  const linking=Promise.all([ready,stage.r.compileAsync(stage.finish.resolve.scene,stage.finish.camera)])
  const maps=new Set(Object.values(textures))
  stage.scene.traverse(o=>{
    const m=o.material
    if(m?.map)maps.add(m.map)
    if(m?.normalMap)maps.add(m.normalMap)
  })
  let upload=performance.now()
  for(const map of maps){
    stage.r.initTexture(map)
    if(performance.now()-upload>35){
      await yieldPage()
      upload=performance.now()
    }
  }
  await linking
  // Some drivers reflect all uniforms synchronously on the first draw
  // even after asynchronous linking. Prime in short, interruptible batches.
  const shaders=stage.r.info.programs?.slice()??[]
  let stamp=performance.now()
  for(let i=0;i<shaders.length;i++){
    shaders[i].getUniforms?.()
    if(performance.now()-stamp>42){
      progress(.87+.09*(i+1)/shaders.length)
      await yieldPage()
      stamp=performance.now()
    }
  }
  progress(.97)
  await yieldPage()
  stage.preparing=false
  const resize=stage.size.bind(stage)
  stage.size=()=>{
    stage.resizing=true
    try{resize()}finally{stage.resizing=false}
  }
  stage.size()
  let quality=2
  // Change the pixel budget independently of contact accuracy. Return to
  // supersampling as soon as movement stops and a still image is requested.
  const qualityFor=value=>{
    if(quality===value)return
    quality=value
    stage.lab.budget=[470000,1050000,2750000][value]
    stage.lab.density=[1.11,1.6,2.05][value]
    stage.size()
  }
  const partnerView=()=>{const on=!partner&&!!world?.entities?.listener;if(!on)setView('whole');partner=on;stage.draw();return on}
  const viewState=()=>({partner,yaw:stage.view.yaw/rad,pitch:stage.view.pitch/rad,height:stage.view.high,
    center:follow?stage.view.mid.toArray():fixed,follow,grid:grid.visible})
  return {stage,a,grid,contract,partnerView,setView,viewState,qualityFor,withRoom,sight,pointerAt}
}
