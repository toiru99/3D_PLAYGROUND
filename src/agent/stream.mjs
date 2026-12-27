import {layout,pack,unpack} from './packet.mjs'
import {normal,clamp} from './motor.mjs'
import {expression,phonemes,mixFace} from '../model/body/web/faceShapes.js'
import {syllable} from './speech.mjs'
// The simulation outputs two complete solved surfaces. Presentation interpolates
// local quaternions, local deformed vertices, and root travel on the same clock.
// Lip shapes sample the audio clock independently of outfit solve throughput.
export function startStream(actor,source,signal){
  if(new URLSearchParams(location.search).get('sync')==='1'||!window.Worker)return null
  const f=actor.f,bind=layout(f),worker=new Worker('./agent/physics.js?v='+window.__bundleId)
  const track={ready:false,pending:false,solverMs:0,frames:0,presented:0,display:{position:actor.position.slice(),yaw:actor.yaw}}
  let counter=0,job=null,recycle,prior,next=pack(f,bind)
  let time=0,interval=72,active=false,w0=1,lastArrival=0,cadence=65,deviation=9,tail
  // Up to one partly presented frame can be retained if the worker
  // finishes early. Never predict positions beyond a solved contact.
  function releaseTail(){
    if(tail){recycle=tail.prev.geo.buffer;tail=null}
  }
  next.position=actor.position.slice();next.yaw=actor.yaw;next.face=actor.face;next.footwear={...actor.footwear}
  const fallback=err=>{
    if(track.failed)return
    track.failed=String(err)
    console.warn('Local solver fallback',track.failed)
    worker.terminate();track.pending=false;track.ready=false;active=false
    actor.stream=null;actor.solve=null
    if(job){
      f.pose(job.pose,job.dt)
      f.face(actor.face)
      job.resolve();job=null
    }
    signal?.(track.failed)
  }
  const timer=setTimeout(()=>fallback('worker startup timeout'),22000)
  worker.onerror=event=>fallback(event.message)
  worker.onmessage=({data:d})=>{
    if(d.type==='error'){fallback(d.message+' '+d.stack);return}
    if(d.type==='ready'){
      clearTimeout(timer)
      if(d.signature!==bind.signature){
        const a=d.signature.split('|'),b=bind.signature.split('|'),index=a.findIndex((v,i)=>v!==b[i])
        fallback('different layout '+index+' '+a[index]+' '+b[index])
        return
      }
      track.ready=true
      return
    }
    if(d.type!=='frame'||!job||d.index!==job.index)return
    try{
      const {resolve,position,yaw,face,done}=job
      const now=performance.now()
      releaseTail()
      const remaining=active&&!done?clamp(time+interval-now,0,Math.min(32,cadence*.44)):0
      if(remaining>1.5){
        tail={prev:prior,first:now,from:clamp((now-time)/interval)}
      }else if(prior)recycle=prior.geo.buffer
      prior=next;next=d.frame
      next.position=position;next.yaw=yaw;next.face=face;next.footwear=job.footwear
      track.drink=next.drink
      track.solverMs=d.ms;track.frames++;track.sensors=next.sensors
      const gap=now-lastArrival
      const observed=gap<185&&gap>d.ms-.6?gap:clamp(d.ms+4,16,148)
      lastArrival=now
      if(gap>=185){cadence=observed;deviation=7}
      deviation=.72*deviation+.28*Math.min(28,Math.abs(cadence-observed))
      cadence=.62*cadence+.38*observed
      interval=clamp(cadence+.74*deviation-remaining*.55,16,145)
      time=now+remaining
      active=true;w0=-1
      Object.assign(f.motion,next.motion)
      f.hair.userData.sweep=next.hair
      track.pending=false
      job=null
      if(done)track.present(now+interval+1)
      resolve()
    }catch(err){fallback(err.message)}
  }
  track.send=(pose,dt,done)=>{
    if(!track.ready||track.pending)return
    return new Promise(resolve=>{
      const index=++counter
      const buffer=recycle;recycle=undefined
      const sip=actor.plan?.sip?{side:actor.held.side}:null
      job={index,pose,dt,resolve,footwear:{...actor.footwear},position:actor.position.slice(),yaw:actor.yaw,face:actor.face,done}
      track.pending=true
      worker.postMessage({type:'pose',index,dt,pose,sip,fiber:f.motion.fiber,buffer},buffer?[buffer]:[])
    })
  }
  track.present=(now,ctx,voice)=>{
    let face
    if(active){
      if(now>=time)releaseTail()
      const a=tail?tail.prev:prior,b=tail?prior:next
      const w=tail?tail.from+(1-tail.from)*clamp((now-tail.first)/(time-tail.first)):clamp((now-time)/interval)
      const displayWeight=tail?w-1:w
      if(displayWeight!==w0){
        unpack(f,bind,a,b,w)
        track.display.position=a.position.map((x,i)=>x+w*(b.position[i]-x))
        track.display.yaw=a.yaw+w*normal(b.yaw-a.yaw)
        track.display.footwear=w>=.34?b.footwear:a.footwear
        w0=displayWeight;track.presented++
      }
      face=mixFace(a.face,b.face,w)
      if(!tail&&w>=1)active=false
    }
    if(ctx?.line?.playback==='playing'&&voice.elapsed()!=null){
      const t=voice.elapsed()
      const {weights}=syllable(ctx.active.track,t)
      face??={...actor.face}
      for(const key of phonemes)face[key]=weights[key]
    }
    if(face)f.face(expression(face))
  }
  track.active=()=>active
  track.reset=()=>{
    if(!track.ready)return
    releaseTail();active=false;lastArrival=0
    next=pack(f,bind);next.position=actor.position.slice();next.yaw=actor.yaw;next.face=actor.face
  }
  track.close=()=>{clearTimeout(timer);worker.terminate()}
  // GLTFLoader has copied its embedded buffers. Transfer their original
  // backing stores to the solver instead of downloading three models again.
  worker.postMessage({type:'init',source},Object.values(source.files))
  return track
}
