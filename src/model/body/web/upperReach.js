// Arms vs fixed hair, face, lapels and chest. All coordinates are in metres.
// Use shoulder rotation and elbow extension so that cuffs, hands and fingers
// follow the same arc as their bones. Skin weights and limb lengths stay intact.
import { between, add, sub, mul, undo, rotate, around, dot, cross, unit, size } from './rules.js'
const I=[0,0,0,1], digits=['Thumb','Index','Middle','Ring','Little']
const lerp=(a,b,t)=>a.map((v,i)=>v+t*(b[i]-v))
const norm=a=>Math.sqrt(dot(a,a))
const smooth=x=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t)}
const skull=['head',0,1.492,.019,.127]
// Front envelope through the centre of the chin, lips and nose on the
// neutral mesh, sampled every 5 mm, with a 1–2 mm clearance. Use the
// head's own frame. Blend back to the broad cheek guard off-centre.
export const chinProfile=[105,108,110,111,113,116,118,120,124,125,126,130,134,136,136,136,136,136]
function chinGuard(v,r,rig,w){
  const d=add(rig.at.head.pos,rotate(undo(w.head.q),sub(v,w.head.p)))
  const f=(d[1]-1.375)*200
  if(f<=0||f>=chinProfile.length-1||d[2]<=.08||Math.abs(d[0])>=.053)return
  const weight=smooth(f/3)*smooth((chinProfile.length-1-f)/3)*smooth((.053-Math.abs(d[0]))/.026)*smooth((d[2]-.08)/.025)
  const i=Math.floor(f),diff=chinProfile[i+1]-chinProfile[i]
  const front=.001*(chinProfile[i]+(f-i)*diff)
  const slope=(chinProfile[Math.min(i+1,chinProfile.length-1)]-chinProfile[Math.max(0,i-1)])*.1
  const norm=Math.hypot(1,slope)
  return {weight,depth:(front-d[2])/norm+r,normal:rotate(w.head.q,[0,-slope/norm,1/norm])}
}
const locks={}
const obstacles=[
  ['head',0,1.539,.016,.134],skull,
  ['head',0,1.439,.053,.094],['head',0,1.401,.060,.066],
  ['neck',0,1.357,.002,.055],
  ['upperChest',0,1.226,.076,.072],['upperChest',0,1.168,.069,.078],
]
for(const s of [1,-1]){
  // The tied portion cannot slide through the skull when an upper sleeve
  // lifts. Let the shoulder yield at that contact, leaving the free curl
  // to follow the forearm and wrist.
  const lock=locks[s>0?'left':'right']=['head',s*.091,1.357,.061,.059,true]
  // The rear hair above the ear is wider than the skull proxy. The
  // scalloped cuff has to roll over it before it reaches the tied lock.
  obstacles.push(['head',s*.094,1.504,-.034,.040],
    ['head',s*.108,1.432,-.044,.034],
    ['head',s*.102,1.401,.012,.023],
    lock,
    ['head',s*.089,1.447,.083,.045,true])
  obstacles.push(['upperChest',s*.060,1.223,.051,.080],['upperChest',s*.061,1.16,.053,.081],
    ['upperChest',s*.051,1.247,.001,.076],['chest',s*.057,1.098,.042,.078],
    ['chest',s*.049,1.078,.013,.068],
    // The lower front of the fitted jacket below the ribcage.
    ['chest',s*.041,1.034,.061,.064])
}
// Offline IK uses the same skin and wardrobe envelopes as real-time contact.
export function reachVolumes(){return obstacles.map(v=>v.slice())}
// Keep the clavicle length and requested humerus direction on overhead reaches.
// A changing head-space blend formerly pulled the raised acromion down again.
// Use a smooth elevation stop in the clavicle's parent frame. Its derivative
// goes from 1 to 0 without reversing, even while the head turns independently.
export function shoulderRoom(rig,pose,turn){
  let bones
  for(const side of ['left','right']){
    const key=side+'Shoulder',arm=side+'UpperArm'
    const rest=sub(rig.at[arm].pos,rig.at[key].pos)
    const axis=rotate(turn[key],rest)
    const stop=.007, width=.024
    if(axis[1]<=stop-width)continue
    const u=Math.min(1,(axis[1]-stop+width)/(2*width))
    const lift=stop-width*(1-u)*(1-u)
    const dir=Math.hypot(axis[0],axis[2])>1e-7?axis:rest
    const ratio=Math.sqrt(Math.max(0,dot(rest,rest)-lift*lift))/Math.hypot(dir[0],dir[2])
    const goal=[dir[0]*ratio,lift,dir[2]*ratio]
    const q=mul(between(axis,goal),turn[key])
    bones??={...pose.bones}
    bones[key]=q
    bones[arm]=mul(undo(q),mul(turn[key],turn[arm]))
  }
  return bones?{...pose,bones}:pose
}
export function upperReach(rig,turn,w) {
  const barriers=obstacles.map(([bone,x,y,z,r,distal])=>{
    const b=w[bone]
    return [add(b.p,rotate(b.q,sub([x,y,z],rig.at[bone].pos))),r,bone==='head'||bone==='neck',distal,bone==='head'&&x===0]
  })
  const center=barriers[obstacles.indexOf(skull)][0]
  let result=null
  for(const side of ['left','right']){
    const a=side+'UpperArm', b=side+'LowerArm', parent=side+'Shoulder'
    const shoulder=w[a].p, elbow=w[b].p, wrist=w[side+'Hand'].p
    const bend=size(turn[b]), handBelow=dot(sub(wrist,shoulder),rotate(w.upperChest.q,[0,1,0]))
    const t=Math.max(0,Math.min(1,Math.max((handBelow+.425)/.06,bend/24)))
    const active=t*t*(3-2*t)
    if(!active)continue
    const zReach=rotate(undo(w.upperChest.q),sub(wrist,shoulder))[2]
    const overhead=smooth((handBelow-.24)/.14)*smooth((zReach-.115)/.048)
    // A hand approaching from the front can roll around the lock.
    // When a wrist settles into the hair, preserve the local contact
    // surface. Allow 15% compression and fade over one cuff radius.
    const [root,radius]=barriers[obstacles.indexOf(locks[side])]
    const offset=sub(wrist,root)
    const front=rotate(undo(w.head.q),offset)[2]
    const free=Math.max(smooth(2*front/radius-1),smooth((norm(offset)-.85*radius)/.040))
    const points=[]
    for(const t of [.19,.36,.53,.7,.86,1])
      points.push([lerp(shoulder,elbow,t),.042-.010*overhead,false,t>.75])
    for(const t of [.15,.33,.51,.66,.80,.93,1])
      points.push([lerp(elbow,wrist,t),t>.6?.049:.051,true,true])
    for(const digit of digits){
      const n=side+digit
      points.push([w[n+'Proximal'].p,.015,true,true],[w[n+'Distal'].p,.012,true,true],[rig.tip(n+'Distal',w),.012,true,true])
    }
    // The hinge is aligned to this rig's mirrored elbow flexion axis.
    const axis=rotate(w[a].q,unit(rig.json.poses.elbow90.bones[side+'LowerArm'].slice(0,3)))
    let q=I,ext=0
    for(let pass=0;pass<10;pass++){
      const e=add(shoulder,rotate(q,sub(elbow,shoulder)))
      const u=rotate(q,axis), distal=ext?mul(q,around(axis,-ext)):q
      let rx=0,ry=0,rz=0,re=0,total=0
      for(const [p,r,lower,chest] of points) {
        const v=lower?add(e,rotate(distal,sub(p,elbow))):add(shoulder,rotate(q,sub(p,shoulder)))
        let chin
        for(const [o,R,head,distalOnly,centerHead] of barriers) {
          if(distalOnly&&!lower)continue
          if(!head&&!chest)continue
          const x=v[0]-o[0],y=v[1]-o[1],z=v[2]-o[2],d2=x*x+y*y+z*z
          if(d2>=(R+r)**2)continue
          const d=Math.sqrt(d2)||.0001
          // A padded sleeve can yield before it transmits a force to the
          // humerus. Measure from the original surface, never per iteration.
          const pad=!head&&r>.029?0.014*Math.tanh(0.58*Math.max(0,R+r-norm(sub(p,o)))/0.014):0
          let deep=R+r-d-pad,n=[x/d,y/d,z/d]
          if(centerHead&&r<.02){
            if(chin===undefined)chin=chinGuard(v,r,rig,w)??null
            if(chin&&chin.depth<deep){
              deep+=(chin.depth-deep)*chin.weight
              if(deep<=0)continue
              n=unit(lerp(n,chin.normal,chin.weight))
            }
          }
          if(deep<=0)continue
          // The small hair volumes overlap the skull. Near a volume centre
          // its radial normal flips: adjacent fingers can request opposite
          // elbow turns. Follow the enclosing head normal for a deep contact,
          // preserving the actual surface normal at first touch.
          if(distalOnly&&free){
            const outward=unit(sub(v,center))
            n=unit(lerp(n,outward,free*smooth(2*deep/R)))
          }
          const g=cross(sub(v,shoulder),n), h=lower?-dot(cross(sub(v,e),n),u):0
          const lift=(h>0&&ext<bend&&ext<21||h<0&&ext>0)?h:0
          const wt=deep*deep
          const step=wt*deep/(dot(g,g)+lift*lift+.0008)
          rx+=g[0]*step;ry+=g[1]*step;rz+=g[2]*step;re+=lift*step;total+=wt
        }
      }
      if(total<1e-9)break
      const delta=[rx,ry,rz],mag=norm(delta)
      if(mag>0)q=mul(around(delta,Math.min(6,mag/total*60)),q)
      ext=Math.max(0,Math.min(bend,21,ext+Math.min(6,60*re/total)))
      if(size(q)>26){q=around(q.slice(0,3),26);break}
    }
    if(q===I&&!ext)continue
    if(active<1){q=around(q.slice(0,3),size(q)*active);ext*=active}
    result??={}
    result[parent]=turn[parent]
    result[a]=mul(mul(undo(w[parent].q),q),w[a].q)
    if(ext)result[b]=mul(around(rotate(undo(w[a].q),axis),-ext),turn[b])
  }
  return result
}
