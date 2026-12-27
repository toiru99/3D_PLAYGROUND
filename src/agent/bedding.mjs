// The same rest surfaces are used by the render mesh, soft supports and
// independent completion checks. Signed gaps are positive above a surface.
import {worldAt,rad,shoeProfiles,clamp,smooth,placed} from './motor.mjs'
import {contactReader} from './surface-read.mjs'
import {knit,hasShoe} from './socks.mjs'
import {rotate,add,sub,undo,mul,dot,cross,around} from '../model/body/web/rules.js'
const parts=new WeakMap(),reports=new WeakMap(),skulls=new WeakMap(),pi=Math.PI
const mm=x=>Math.round(x*1000)
export const runnerRise=(u,t)=>{
  const e=.011*Math.sin(31*t+u*2.9)+.008*Math.sin(37*u+Math.sin(20*t))+.004*Math.cos(u*26+t*9)
  const fold=Math.max(0,Math.abs(t*2-1)-.73)/.27
  return .028+e*(.29+.7*fold)+.006*Math.sin(u*2*pi)-.22*fold**2.24
}
import {pillowRise} from '../model/body/web/padField.js'
export {pillowRise,welt} from '../model/body/web/padField.js'
function backPoints(f,a,patch){
  let objects=parts.get(f)
  if(!objects){
    objects=[]
    f.scene.traverse(o=>{
      if(!o.isMesh)return
      if(/^(skirt|stockings|leg_lace|leg_ribbons)/.test(o.name))objects.push([o,'hem'])
      else if(/^hair_back_[LR]/.test(o.name))objects.push([o,'head'])
      else if(/^(jacket|collar)(_mesh)?$/.test(o.name))objects.push([o,'back'])
      else if(/^cuffs/.test(o.name))objects.push([o,'cuff'])
      else if(/^tails_/.test(o.name))objects.push([o,(o.name.includes('bow')?'bow':'lock')+(o.name.includes('_L')?'L':'R')])
    })
    parts.set(f,objects)
  }
  const v=f.scene.position.clone(),toLocal=f.scene.matrixWorld.clone().invert(),m=toLocal.clone()
  const lowest={},s=a.support,b=s.lounge
  const axis=(b.yaw-a.yaw)*rad
  const sn=Math.sin(axis),cs=Math.cos(axis)
  const mid=.768-.094+(a.position[0]-b.at[0])*Math.sin(b.yaw*rad)+(a.position[2]-b.at[2])*Math.cos(b.yaw*rad)
  let margin=Infinity
  const gaps={}
  const loadLocal=()=>{
    if(v.y>s.height+.0014||v.y<s.height-.106)return
    const across=v.x*cs-v.z*sn
    const along=v.x*sn+v.z*cs+mid-.768
    if(Math.abs(along)>b.span[1]*.5||Math.abs(across)>b.span[0]*.5)return
    const pos=worldAt(a,v.toArray())
    const cell=Math.floor(pos[0]/.068)*2048+Math.floor(pos[2]/.068)
    const depth=Math.min(s.sink*1.72,s.height+.0015-pos[1])
    if(depth>0&&(patch.get(cell)?.depth??0)<depth)patch.set(cell,{name:'fold',x:pos[0],z:pos[2],w:.095,d:.095,depth})
  }
  for(const [mesh,type] of objects){
    const p=mesh.geometry.attributes.position
    m.multiplyMatrices(toLocal,mesh.matrixWorld)
    const read=contactReader(mesh,m)
    // The pelvis compresses the main pad. A fold under the hip can
    // additionally load a smaller local area as the torso pivots.
    if(type==='hem'){
      for(let i=0;i<p.count;i+=3){
        read(i,v)
        loadLocal()
      }
      continue
    }
    const tied=/^(bow|lock)/.test(type)
    if(tied&&!b.pillow)continue
    for(let i=0;i<p.count;i+=tied?(type.startsWith('bow')?1:5):type==='head'?4:2){
      read(i,v)
      if(type==='back'||type==='cuff')loadLocal()
      const side=v.x<0?'R':'L'
      if(tied){
        if(v.y>s.height+.108||v.y<s.height-.045)continue
        const x=v.x*sn+v.z*cs+mid,z=v.x*cs-v.z*sn
        if((x/.223)**8+(z/.378)**8>1)continue
        const d=v.y-pillowRise(x,z)
        if(d<(gaps[type]??Infinity)){gaps[type]=d;lowest[type]=v.toArray()}
        continue
      }
      let key=type
      if(type==='back'){
        // A collar lies under the sloping edge. It has a distinct pressure
        // patch from the shoulder blades, even when the head turns away.
        if(b.pillow&&v.y<s.height+.12){
          const along=v.x*sn+v.z*cs+mid,lat=v.x*cs-v.z*sn
          if(along>.06&&along<.223&&Math.abs(lat)<.31){
            const d=v.y-pillowRise(along,lat)
            if(d<margin){margin=d;lowest.collar=v.toArray()}
          }
        }
        if(Math.abs(v.x)>.126){
          if(v.z<-.385||v.z>.025)continue
          key='arm'+side
        }else if(v.z<-.41||v.z>-.241)continue
        else if(Math.abs(v.x)>.04){
          const back='scapula'+side
          if(!lowest[back]||lowest[back][1]>v.y)lowest[back]=v.toArray()
        }
      }else if(type==='cuff')key+=side
      if(!lowest[key]||lowest[key][1]>v.y)lowest[key]=v.toArray()
    }
  }
  return lowest
}
function heels(a,feet){
  const points=shoeProfiles(a.f).points
  for(const [k,side] of ['left','right'].entries()){
    const bone=a.f.placed[side+'Foot']
    const cloud=hasShoe(a,side)?points[side]:knit[side].points
    const [x,y,z,w]=bone.q
    const X=2*(x*y+w*z),Y=1-2*(x*x+z*z),Z=2*(y*z-w*x)
    let best=Infinity,at=0
    for(let i=0;i<cloud.length;i+=3){
      const h=X*cloud[i]+Y*cloud[i+1]+Z*cloud[i+2]
      if(h<best){best=h;at=i}
    }
    feet['heel'+(k?'R':'L')]=add(bone.p,rotate(bone.q,[cloud[at],cloud[at+1],cloud[at+2]]))
  }
}
export function bedding(a,frame=a){
  const s=a.support,b=s?.lounge
  if(!b||!(a.recumbent>0||a.supportProgress>.94))return null
  const {f}=a,old=reports.get(f)
  if(old&&old.rig===f.placed&&old.seat===s&&old.yaw===frame.yaw&&old.position===frame.position&&old.feet===frame.footwear)return old.report
  // An interpolated frame carries its own pelvis, stance and shoe transfer.
  if(frame!==a)a={f,support:s,position:frame.position,yaw:frame.yaw,footwear:frame.footwear}
  const patch=new Map(),raw=backPoints(f,a,patch)
  heels(a,raw)
  const c=Math.cos(b.yaw*rad),t=Math.sin(b.yaw*rad)
  const points={},bed=[],pillow=[],runner=[]
  for(const [name,p] of Object.entries(raw)){
    const world=worldAt(a,p),dx=world[0]-b.at[0],dz=world[2]-b.at[2]
    const lat=dx*c-dz*t,z=dx*t+dz*c-.094
    const onBed=Math.abs(lat)<(b.span?.[0]??1.09)*.5-.027&&Math.abs(z)<(b.span?.[1]??2.076)*.5-.019
    const onPillow=onBed&&b.pillow&&((z+.768)/.223)**8+(lat/.378)**8<=1
    const onThrow=onBed&&b.runner&&z>=.565&&z<=1.04
    const surface=onPillow?'pillow':onThrow?'runner':'mattress'
    let h=s.height,press=bed,cap=s.sink*.77,w=.099,d=.119
    if(onPillow){
      const rise=pillowRise(z+.768,lat)
      h+=rise
      const edge=name==='collar'||/^(bow|lock)/.test(name),bow=name.startsWith('bow')
      press=pillow;cap=Math.min(.042,Math.max(0,rise-.01));w=bow?.045:edge?.058:.16;d=bow?.052:edge?.095:.134
    }else if(onThrow){
      const t=.5-.73*lat/.954,u=clamp((z-.572-.011*Math.sin(7.2*t))/.47)
      h+=runnerRise(u,t)
      press=runner;cap=.019;w=.074;d=.088
    }
    const drop=onBed?clamp(h-world[1]+.001,0,cap):0
    const residual=world[1]-h+drop
    const touching=onBed&&residual>=-.005&&residual<.012
    if(drop>0)press.push({name,x:world[0],z:world[2],depth:drop,w,d})
    points[name]={gapMm:mm(residual),loadMm:mm(drop),heightMm:mm(world[1]),onBed,surface,touching}
  }
  bed.push(...patch.values())
  const report={points,bed,pillow,runner}
  reports.set(f,{rig:f.placed,seat:s,yaw:a.yaw,position:a.position,feet:a.footwear,report})
  return report
}

// Contact is sampled from the actual back of the hairstyle in skull space.
// It moves with the head rather than the tips of the two flexible tails.
function skull(f){
  let samples=skulls.get(f)
  if(samples)return samples
  const h=f.placed?.head
  if(!h)return null
  const pts=[],v=f.scene.position.clone(),base=f.scene.matrixWorld.clone().invert()
  f.scene.traverse(o=>{
    if(!o.isMesh||!/^hair_back_[LR]/.test(o.name))return
    const m=base.clone().multiply(o.matrixWorld)
    for(let i=0;i<o.geometry.attributes.position.count;i+=4){
      o.getVertexPosition(i,v).applyMatrix4(m)
      pts.push(...rotate(undo(h.q),sub(v.toArray(),h.p)))
    }
  })
  if(!pts.length)return null
  samples=new Float32Array(pts)
  skulls.set(f,samples)
  return samples
}
function lowest(samples,h,n){
  const [x,y,z]=rotate(undo(h.q),n)
  let k=0,min=Infinity
  for(let i=0;i<samples.length;i+=3){
    const g=samples[i]*x+samples[i+1]*y+samples[i+2]*z
    if(g<min){min=g;k=i}
  }
  return add(h.p,rotate(h.q,[samples[k],samples[k+1],samples[k+2]]))
}
function turnJoint(j,p,P,name,g,radians){
  const parent=j.rig.at[name].parent
  const q=mul(around(g,clamp(radians/rad,-9.5,9.5)),P[name].q)
  p.bones[name]=mul(undo(P[parent].q),q)
  const a=j.read(p,name),lim=j.rig.json.limits[name]
  const safe=a.map((v,i)=>clamp(v,...lim['xyz'[i]]))
  if(safe.some((v,i)=>Math.abs(v-a[i])>1e-6))j.write(p,name,safe,a)
}
// Project only the passive head/neck motors against the compliant support.
// The generalized contact torques are r x n at each joint. Explicit joint,
// pose-region and hand commands keep their own priority in the outer layer.
export function supportHead(a,p){
  a.headSupport=null
  const s=a.support,b=s?.lounge
  if(!b||!(a.recumbent>.88))return
  const samples=skull(a.f)
  if(!samples)return
  const w=smooth((a.recumbent-.88)/.099)
  const depth=b.pillow?.042:s.sink*.77
  const tilt=b.pillow?.078:0
  const delta=(b.yaw-a.yaw)*rad
  const n=[tilt*Math.sin(delta),1,tilt*Math.cos(delta)]
  const off=(a.position[0]-b.at[0])*Math.sin(b.yaw*rad)+(a.position[2]-b.at[2])*Math.cos(b.yaw*rad)-.094
  const height=s.height-a.position[1]+(b.pillow?.093-tilt*(off+.768):0)
  const {j}=a
  let target,first
  for(let i=0;i<=6;i++){
    const P=placed(j,p),q=lowest(samples,P.head,n),gap=dot(n,q)-height
    if(i===0){
      first=gap
      const preload=depth*.595,span=depth*.269
      const eq=-preload+span*Math.tanh((gap+preload)/span)
      target=gap+w*(eq-gap)
    }
    const correction=target-gap
    a.headSupport={fromMm:mm(first),gapMm:mm(gap),iterations:i}
    if(Math.abs(correction)<.00065||i===6)return
    const forces=['neck','head'].map((key,k)=>{
      const arm=sub(q,P[key].p),g=cross(arm,n)
      return {key,g,norm:Math.sqrt(dot(g,g)),mobility:k?.52:1}
    })
    const total=forces.reduce((v,f)=>v+f.mobility*f.norm**2,.00003)
    for(const f of forces)if(f.norm>.0002)turnJoint(j,p,P,f.key,f.g,correction*f.norm*f.mobility/total)
  }
}
