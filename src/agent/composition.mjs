import * as T from 'three'
import {normal,rad,smooth,clamp} from './motor.mjs'
const up=new T.Vector3(0,1,0)
const point=a=>new T.Vector3().fromArray(a)
const mix=(a,b,t)=>a+(b-a)*t
const idle={yaw:0,pitch:0,focus:null,weight:0,social:0,hands:[]}

// The orbit camera and the virtual partner camera share attention, not
// transforms. The actual eye and body observations use neither of them.
export function composition(actor,room){
  let old=idle,next=idle,start=0,span=1
  const current=()=>{
    const t=smooth((performance.now()-start)/span)
    if(t>=.999)return next
    return {yaw:normal(old.yaw+normal(next.yaw-old.yaw)*t),pitch:mix(old.pitch,next.pitch,t),
      focus:next.focus&&old.focus?old.focus.clone().lerp(next.focus,t):next.focus??old.focus,
      weight:mix(old.weight,next.weight,t),social:mix(old.social,next.social,t),
      drinking:mix(old.drinking??0,next.drinking??0,t),
      hands:next.hands.length?next.hands:old.hands}
  }
  function set(shot){
    old=current();next=shot;start=performance.now()
    span=clamp(565+Math.abs(next.yaw-old.yaw)*7,600,1380)
  }
  function reset(){old=next=idle;start=0}
  // Pick a three-quarter angle with lines of sight to the active handle
  // and face. The path test includes the furniture, displays and plant pots.
  function angle(st,side){
    const center=point(actor.position)
    const target=point(st.center)
    const h=center.clone();h.y=1.36
    const sight=target.clone();sight.y+=.036
    const hand=point(st.at);hand.y+=.044
    const aim=center.clone().lerp(target,.39);aim.y=.896
    const ray=new T.Ray(),hit=new T.Vector3(),dir=new T.Vector3()
    const candidates=[]
    const pitch=.419,dist=1.43*2.084
    const solids=[]
    for(const o of room.children){
      if(!o.isMesh||o.userData.limit||o.userData.movable||o.name==='floor'||o.name==='ceiling')continue
      const g=o.geometry
      // Room geometry lives in world metres, even when a camera has
      // already cut away that batch. Test a cone around each landmark.
      if(g.userData.solids){
        for(const b of g.userData.solids)solids.push(b.clone().expandByScalar(.029))
      }else{
        if(!g.boundingBox)g.computeBoundingBox()
        o.updateMatrix()
        solids.push(g.boundingBox.clone().applyMatrix4(o.matrix).expandByScalar(.012))
      }
    }
    const check=(eye,object,radius)=>{
      const d=dir.subVectors(object,eye),far=d.length()-radius
      ray.set(eye,d.normalize())
      for(const b of solids){
        if(ray.intersectBox(b,hit)&&hit.distanceTo(eye)<far)return 0
      }
      return 1
    }
    const edge=hand.clone().lerp(center,.24);edge.y=hand.y+.115
    for(const k of [1,-1]){
      for(const a of [60,76,94,112,124]){
        const yaw=normal(st.yaw+(side==='right'?-1:1)*k*a)
        const v=aim.clone().add(new T.Vector3(0,dist*Math.sin(pitch),dist*Math.cos(pitch)).applyAxisAngle(up,yaw*rad))
        const score=5*check(v,sight,.043)+4*check(v,hand,.041)+2*check(v,edge,.05)+2*check(v,h,.16)
          -Math.abs(yaw)*.005+(k===1?.66:0)-Math.abs(a-69)*.019
        candidates.push({yaw,score})
      }
    }
    return candidates.sort((a,b)=>b.score-a.score)[0].yaw
  }
  actor.onPlan=(plan,step)=>{
    if(plan?.contact&&plan.st&&!plan.error){
      if(plan.sip){
        set({yaw:normal(actor.yaw+(plan.side==='right'?-1:1)*(actor.support?33:31)),pitch:actor.support?.269:.111,focus:point(plan.st.center),weight:1,drinking:1,social:0,hands:[]})
        return
      }
      const social=plan.st.type==='person'
      const hands=plan.goals.map(g=>g.side)
      const side=hands[0]
      const oblique=plan.contact==='pat'||plan.contact==='high_five'
      const yaw=social?normal(plan.st.yaw+(side==='right'?1:-1)*(oblique?57:-17)):angle(plan.st,side)
      set({yaw,pitch:social?.077:.419,focus:point(plan.st.center),weight:1,social:+social,hands})
    }else if(step.pose||step.move||step.turn||step.clip||step.shoes||step.rest||step.view||'support' in step){
      if(next!==idle)set(idle)
    }else if(step.release?.includes('body')&&next.social&&['hug','hold_hands','offer'].includes(actor.lastInteraction?.kind))set(idle)
  }
  function orbit(v,draw,ratio){
    const shot=current(),w=shot.weight
    if(!shot.focus||w<=0)return
    const focus=shot.focus.clone().sub(point(draw.position))
    if(Math.hypot(focus.x,focus.z)>1.32)return
    const middle=focus.multiplyScalar(shot.social?.085:.39)
    const drinking=shot.drinking??0
    middle.y=mix(mix(.896,.83,shot.social),shot.focus.y-draw.position[1]-.135,drinking)
    v.mid.lerp(middle,w)
    v.yaw=v.yaw*(1-drinking)+shot.yaw*rad
    v.pitch=mix(v.pitch,shot.pitch,w)
    v.high=mix(v.high,Math.max(mix(mix(2.084,1.964,shot.social),1.025,drinking),mix(1.5,.88,drinking)/ratio),w)
  }
  function partner(cam,draw,P,base){
    const shot=current(),w=shot.social
    if(w<=.001||!shot.hands.length)return
    const h=point(P.head.p).applyAxisAngle(up,draw.yaw*rad)
    const tangent=h.clone().sub(cam.position);tangent.y=0
    if(tangent.length()>1.4||tangent.length()<.2)return
    tangent.normalize()
    // A small lean back avoids an extreme wide lens when hands enter the
    // near field. This affects only the preview at the listener's eye height.
    const lean=(shot.hands.length>1?.188:.094)*w
    cam.position.addScaledVector(tangent,-lean)
    const side=tangent.clone().cross(up)
    // Solve a vertical field of view covering the head and the actual
    // wrist/finger positions. Do not slide the user's eye toward a hand.
    const angles=[],points=[]
    const include=(v,extra=0)=>{
      v.sub(cam.position)
      const z=v.dot(tangent),y=v.y
      if(z<.016)return
      angles.push(Math.atan2(y+extra,z));points.push([v.dot(side),y,z])
    }
    include(h.clone(),.237)
    include(h.clone(),-.255)
    for(const s of shot.hands){
      for(const key of ['Hand','MiddleProximal','IndexDistal','MiddleDistal','RingDistal','LittleDistal']){
        include(point(P[s+key].p).applyAxisAngle(up,draw.yaw*rad),shot.hands.length>1?-.064:-.03)
      }
    }
    const hi=Math.max(...angles),lo=Math.min(...angles)
    const pitch=clamp((hi+lo)*.5,-.554,.14)
    const d=tangent.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(up,Math.sin(pitch))
    const flat=base.clone().sub(cam.position).normalize().lerp(d,w)
    cam.lookAt(flat.add(cam.position))
    let fov=Math.max(hi-pitch,pitch-lo)*2/rad+11
    for(const [x,y,z] of points){
      const distance=z*Math.cos(pitch)+y*Math.sin(pitch)
      fov=Math.max(fov,2*Math.atan2(Math.abs(x)+.04,cam.aspect*distance)/rad+5)
    }
    cam.fov=mix(cam.fov,clamp(fov,70,89),w)
  }
  return {reset,orbit,partner}
}
