// Legacy SOMA takes were transferred onto a relaxed bind. The arm and hand
// already carry the T-pose conversion, but the clavicle was copied as if
// the destination were horizontal. Re-express its endpoint in the ribcage
// frame. Keep the full humerus orientation and both link lengths.
//
// Direction vectors (centimetres) from NVIDIA Kimodo, standard T-pose,
// kimodo/assets/skeletons/somaskel77/somaskel77_standard_tpose.bvh,
// offsets of LeftArm and RightArm relative to their Shoulder.
import {between,mul,undo,rotate,sound,share,mirror,collar} from './rules.js'
const bone={left:[14.919846,0,-5.502326],right:[-15.037196,0,-5.545604]}
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
const space='character-clavicle-1'

// Contact holds in previously baked imports mix source keys with a
// character-space chair pose. Recover the fraction retained by finish.py.
// A hold belongs to the target rig and must not be bound twice.
function strength(data,k,frame){
  if(Number.isFinite(frame.somaWeight))return Math.min(1,Math.max(0,frame.somaWeight))
  const toChair=data.take==='sit_down'
  if(!toChair&&data.take!=='stand_up')return 1
  const n=data.frames.length
  if(!((toChair&&n===49)||(!toChair&&n===54)))return 1
  const t=(toChair?k:n-1-k)/(n-10)
  return 1-smooth((t-.46)/.54)
}

function clavicle(rig,s,source,combined){
  const bind=rig.rest[s+'UpperArm']
  const axis=rotate(source,bone[s])
  const reflect=s==='left'?q=>q:mirror
  const rest=reflect(collar(reflect(combined),rig.arm))
  // Measure elevation and forward swing about the sternum. Keep normal
  // scapular follow when the arm is lifting. The jacket cannot pull the
  // resting shoulder into the same protraction as the source skeleton.
  const initial=rotate(rest,bind)
  const up=d=>Math.atan2(d[1],Math.hypot(d[0],d[2]))
  const front=d=>Math.atan2(d[2],Math.abs(d[0]))
  // Offsets in radians for the resting shoulder line of this rig.
  // Keep continuous derivatives at both ends of the range.
  const gain=(x,k)=>k*Math.tanh(x/k)
  const e=up(initial)+gain(.8*(up(axis)-up(initial)-.08),.139)
  const a=front(initial)+gain(.52*(front(axis)-front(initial)-.115),.112)
  const cos=Math.cos(e)
  const dir=[Math.sign(bind[0])*cos*Math.cos(a),Math.sin(e),cos*Math.sin(a)]
  return between(bind,dir)
}

export function bindSoma(rig,data){
  if(!data||data.source!=='Kimodo-SOMA-RP-v1.1'||data.shoulderSpace||!Array.isArray(data.frames))return data
  const frames=data.frames.map((frame,k)=>{
    if(!frame?.bones)return frame
    const w=strength(data,k,frame)
    if(w<1e-6)return frame
    let bones
    for(const s of Object.keys(bone)){
      const c=s+'Shoulder',a=s+'UpperArm'
      const q=frame.bones[c],p=frame.bones[a]
      if(!rig.rest[c]||!rig.rest[a]||!Array.isArray(q)||!Array.isArray(p)||
         q.length!==4||p.length!==4||!q.every(Number.isFinite)||!p.every(Number.isFinite))continue
      const original=sound(q),combined=mul(original,sound(p))
      const reference=w===1?original:share(original,1/w)
      const target=clavicle(rig,s,reference,combined)
      const next=w===1?target:share(target,w)
      bones??={...frame.bones}
      bones[c]=next
      bones[a]=sound(mul(undo(next),combined))
    }
    return bones?{...frame,bones}:frame
  })
  return {...data,frames,shoulderSpace:space}
}
