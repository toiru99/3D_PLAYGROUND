import {follow,slerp} from '../model/body/web/rules.js'
import {makeSign} from './gestures.mjs'
import {angle,I} from './motor.mjs'
import {owns} from './parts.mjs'

import {trackDuration} from './tracks.mjs'
const library=new WeakMap()
function bank(a){
  if(library.has(a))return library.get(a)
  const entries={}
  for(const name of ['applause_ready','applause_touch','cheer','armsup','behindhead','present_ready','drawing','fist','spread','flat','wave']){
    const clap=name.startsWith('applause_')
    const pose=clap||name==='present_ready'?makeSign(a.j,name,true):a.poses[name]
    if(clap){
      // The palms cross at a slight angle. One hand is vertical while
      // the other approaches from below, leaving room for both cuffs.
      const mate=makeSign(a.j,name+'_mate',true)
      for(const [id,q] of Object.entries(mate.bones))if(id.startsWith('left'))pose.bones[id]=q
    }
    entries[name]=follow(pose.bones,a.j.rig.arm)
  }
  library.set(a,entries);return entries
}
function sampleWave(q,progress,key){
  if(!q)return
  const f=progress*(q.frames.length-1),i=Math.floor(f),j=Math.min(i+1,q.frames.length-1)
  return slerp(q.frames[i].bones[key]??I,q.frames[j].bones[key]??I,f-i)
}
// Evaluate against the current underlying pose, after any existing partial
// controls. At both endpoints there is no override and the same pose returns.
export function performTrack(a,p,step){
  const clip=a.clips[step?.clip]
  if(!clip?.procedural||!a.plan)return
  const k=clip.procedural,T=trackDuration(clip),t=T+(a.elapsed-a.plan.duration)*a.style.tempo
  if(t<1e-7||t>=T-1e-7)return
  const u=t*clip.fps,i=Math.floor(u),j=Math.min(i+1,clip.frames.length-1),h=u-i
  const v={}
  for(const [n,x] of Object.entries(clip.frames[i]))v[n]=x+h*(clip.frames[j][n]-x)
  const clipRegion=step.clipRegion
  const allow=n=>!clipRegion||owns(n,clipRegion)
  const change=(n,axis,x)=>{if(Math.abs(x)>.00001&&allow(n))angle(a.j,p,n,axis,x,true)}
  const b=bank(a)
  function arm(side,w,from,to,f=0){
    if(w<.00001)return
    for(const n of a.order){
      if(!allow(n)||!owns(n,side+'Arm'))continue
      let q=typeof from==='function'?from(n):b[from][n]
      if(to)q=slerp(q??I,b[to][n]??I,f)
      p.bones[n]=slerp(p.bones[n]??I,q??I,w)
    }
  }
  function lean(d){
    change('spine',0,d*.49);change('chest',0,d*.37);change('upperChest',0,d*.14)
  }
  for(const [axis,n] of ['pitch','yaw','roll'].entries())if(v[n]&&k!=='shrug'){
    change('neck',axis,.36*v[n]);change('head',axis,.64*v[n])
  }
  if(v.lean)lean(v.lean)
  if(k==='shrug')change('head',2,-8*v.roll)
  if(k==='stretch'){
    lean(-5*v.reach);change('spine',2,v.tilt);change('neck',0,-8*v.reach)
  }
  for(const side of ['right','left']){
    const s=side==='left'?1:-1
    if(k==='double_wave'){
      const q=a.clips['wave_'+side],progress=s>0?v.b:v.a
      arm(side,v[side],name=>sampleWave(q,progress,name))
    }else if(k==='clap'){
      arm(side,v.weight,'applause_ready','applause_touch',v.close)
    }else if(k==='stretch'){
      const w=v[side]
      arm(side,w,name=>{
        if(/Index|Middle|Little|Thumb|Ring/.test(name))return slerp(b.flat[name]??I,b.spread[name]??I,v.reach*.55)
        return b.armsup[name]
      })
      change(side+'UpperArm',2,s*3.4*w*v.reach)
      change(side+'Hand',1,s*12*w*v.reach)
    }else if(k==='encourage'){
      arm(side,v.weight,'cheer')
      change(side+'UpperArm',0,-13*v.pump*v.weight)
      change(side+'LowerArm',0,5.5*v.pump*v.weight)
      change(side+'Hand',0,5*v.pump*v.weight)
    }else if(k==='beckon'){
      if(side!==(clipRegion==='leftArm'?'left':'right'))continue
      arm(side,v.weight,name=>{
        const q=b.present_ready[name]??I
        if(!/Index|Middle|Little|Thumb|Ring/.test(name))return q
        const w=/Thumb/.test(name)?.25:/Index/.test(name)?1:/Middle/.test(name)?.95:.89
        return slerp(q,b.fist[name]??I,v.curl*w)
      })
      change(side+'UpperArm',0,-12*v.weight)
      change(side+'LowerArm',0,-11*v.weight)
      change(side+'Hand',0,-8*v.curl*v.weight)
    }else if(k==='shrug'){
      arm(side,v.weight,'present_ready')
      change(side+'UpperArm',2,22*s*v.weight)
      change(side+'LowerArm',0,-12*v.weight-4*v.lift)
      change(side+'Shoulder',2,4*s*v.lift)
    }else if(k==='bow_greeting'){
      arm(side,.62*v.settle,'drawing')
      change(side+'UpperArm',0,14*v.settle)
    }
  }
}
