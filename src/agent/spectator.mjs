import * as T from 'three'
import {contactRadius} from './space.mjs'
// Third-person cutaway for an orbit camera that can leave the room. The
// observer looks through a furnishing only when it blocks an on-screen body
// sample. No camera, object, solver or agent-visible transform is moved.
// Restore this transient visibility mask before each camera pass.
export function spectator(room){
  const hidden=new Set()
  const byName=new Map(room.children.map(o=>[o.name,o]))
  const obstructions=[]
  function add(blockers,all=blockers,label){
    const pieces=ids=>ids.split(' ').map(name=>byName.get(name)).filter(Boolean)
    const members=pieces(all)
    const boxes=pieces(blockers).map(o=>{
      const g=o.geometry
      if(!g.boundingBox)g.computeBoundingBox()
      o.updateMatrix()
      const broad=g.boundingBox.clone().applyMatrix4(o.matrix).expandByScalar(.016)
      if(g.userData.solids?.length)broad.solids=g.userData.solids.map(b=>b.clone().applyMatrix4(o.matrix).expandByScalar(.008))
      return broad
    })
    obstructions.push({members,boxes,label})
  }
  add('plant')
  add('shelf')
  add('bookcase')
  add('center')
  add('sideboard','sideboard side-tray','sideboard')
  add('desk reading-lamp','desk reading-lamp lampLight switch-cap tea-settings journal-and-pencil diary-notes diary-cover tape diary-print diary-paper','desk')
  add('sofaFrame sofaBase seatPads','sofaFrame sofaBase seatPads','sofa')
  add('oakBed headboard mattress pillow','oakBed headboard mattress pillow coralRunner','bed')
  const up=new T.Vector3(0,1,0),sample=new T.Vector3(),projected=new T.Vector3()
  const ray=new T.Ray(),hit=new T.Vector3(),focus=new T.Vector3()
  const mug=byName.get('celadon')
  const landmarks=['head','chest','hips','leftLowerLeg','rightLowerLeg','leftFoot','rightFoot','leftHand','rightHand','leftShin','rightShin']
  const hide=o=>{if(o?.visible){hidden.add(o);o.visible=false}}
  function restore(){
    for(const o of hidden)o.visible=true
    hidden.clear()
  }
  function frame(camera,draw,placed,support,world){
    const yaw=draw.yaw*Math.PI/180
    const origin=focus.fromArray(draw.position)
    ray.origin.copy(camera.position).add(origin)
    for(const name of landmarks){
      if(name.endsWith('Shin')){
        const side=name.slice(0,-4),ankle=placed[side+'Foot'],knee=placed[side+'LowerLeg']
        if(!knee||!ankle)continue
        sample.fromArray(ankle.p).lerp(hit.fromArray(knee.p),.55)
      }else{
        if(!placed[name])continue
        sample.fromArray(placed[name].p)
      }
      sample.applyAxisAngle(up,yaw)
      projected.copy(sample).project(camera)
      if(Math.abs(projected.x)>1.09||Math.abs(projected.y)>1.09||Math.abs(projected.z)>1)continue
      sample.add(origin)
      const distance=ray.direction.subVectors(sample,ray.origin).length()
      if(distance<.18)continue
      ray.direction.multiplyScalar(1/distance)
      for(const {boxes,members,label} of obstructions){
        if(!members[0]?.visible)continue
        // Under load retain the seat, mattress and frame. Only a backboard
        // between the lens and the performer can be cut away in this case.
        if(label&&label===support?.object){
          if(label==='bed'&&ray.origin.x<boxes[1].max.x&&ray.intersectBox(boxes[1],hit))hide(byName.get('headboard'))
          if(label==='sofa'&&ray.origin.z<-2.244&&ray.intersectBox(boxes[0],hit))hide(byName.get('sofaFrame'))
          continue
        }
        // In reach, a hand or shin can legitimately disappear behind
        // a piece of furniture. Keep the tabletop and its objects together.
        const fb=label&&world?.entities?.[label]?.facts?.footprint
        if(fb&&contactRadius(draw.position,fb)<.55){
          // Near a resting place the observer can be behind the whole
          // furnishing. Once the performer stands, the proximity of their
          // feet to the sofa does not make it an occupied seat. Protect
          // the focussed body, without removing a table from an active hand.
          const couch=label==='sofa'||label==='bed'
          const central=Math.max(Math.abs(projected.x),Math.abs(projected.y))<.74
          if(!couch||!central||name.endsWith('Hand'))continue
        }
        for(const box of boxes){
          if(!box.containsPoint(ray.origin)){
            if(!ray.intersectBox(box,hit)||hit.distanceTo(ray.origin)>distance-.111)continue
          }
          if(box.solids&&!box.solids.some(b=>b.containsPoint(ray.origin)||
            ray.intersectBox(b,hit)&&hit.distanceTo(ray.origin)<distance-.111))continue
          for(const piece of members)hide(piece)
          const facts=world?.entities?.mug?.facts
          if(!facts?.carried&&(label==='sideboard'&&facts?.rest==='tray'||label==='desk'&&facts?.rest==='mat'))hide(mug)
          break
        }
      }
    }
  }
  return {frame,restore}
}
