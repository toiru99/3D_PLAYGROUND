// Open ankle, closed knit sole in ankle-local metres. All sole queries use the
// same samples as the rendered sock, including the rounded toe and heel.
import {sub,add,rotate,mul,undo,slerp,around} from '../model/body/web/rules.js'
import {len,clamp,smooth,raw,placed,limb,shoeProfiles,scale,worldAt,local,angle,I,normal,rad,ease,yawQ} from './motor.mjs'
// A single open course of stitches joins the calf. Short rows change the
// front height over the instep independently of the rounded heel. z and y
// start at the heel and end at the toe. Measurements in ankle-local mm.
const courses=[ // back, front, heel y, instep y, toe y, width at heel, waist, ball
  [-36,33,8,8,9,24,24,25],
  [-37,43,1,-.4,.2,24.7,25,25.8],
  [-39.5,57,-7.5,-9,-10,25,25.7,27],
  [-43,75,-17,-19,-19.9,26.2,27.5,30],
  [-46,102,-25,-27,-27.6,27.4,28.8,34.7],
  [-48,130,-34,-34,-33.4,28.1,30,37],
  [-48.5,149,-45,-42,-38,28.3,30.8,38],
  [-46.5,158,-54,-49.5,-43.4,28.1,30.9,38],
  [-43.2,161,-60,-56,-50.4,26.8,29.6,36.8],
  [-38.7,156,-64,-60.1,-57.7,24.7,26.2,33],
  [-31,147,-67,-62.4,-63,21.9,22.6,29.7],
  [-19,130,-68,-63.2,-66.1,16,18,22.2],
  [-6,117,-68,-63.4,-67.8,10.1,11.4,14.4],
  [8,105,-67.8,-63.5,-68,5,6,8],
]
export const courseSize=40
export const seam={left:1160,right:2720}
const segments=courseSize,subdivisions=2,count=(courses.length-1)*subdivisions+1
function curve(a,b,c,d,u){return b+.5*u*((c-a)+u*((2*a-5*b+4*c-d)+u*(-a+3*b-3*c+d)))}
const mix=(a,b,t)=>a+(b-a)*t
const roundEnd=(d,r)=>Math.sqrt(Math.max(0,1-Math.max(0,1-d/r)**2))
function sock(sign){
  const points=[],faces=[],colors=[]
  const face=(i,j,k)=>sign===1?faces.push(i,j,k):faces.push(i,k,j)
  for(let i=0;i<count;i++){
    const t=i/subdivisions,k=Math.min(courses.length-2,Math.floor(t))
    const [back,front,h,m,l,heel,waist,ball]=courses[k].map((_,j)=>curve(courses[Math.max(0,k-1)][j],courses[k][j],courses[k+1][j],courses[Math.min(courses.length-1,k+2)][j],t-k))
    for(let j=0;j<segments;j++){
      const a=2*Math.PI*j/segments,c=Math.cos(a),s=Math.sin(a),u=(1-c)*.5
      const z=mix(back,front,u)
      const mid=smooth((z+11)/62),toe=smooth((z-42)/54)
      const w=mix(mix(heel,waist,mid),ball,toe)
      const width=w*roundEnd(z-back,Math.min(.5*(front-back),heel*1.26))*roundEnd(front-z,Math.min(.5*(front-back),ball*1.19))
      const centre=mix(0,4.1,mid)-11.4*smooth((z-96)/66)*smooth((t-3)/4)
      const x=centre+(j===0||j===segments/2?0:-Math.sign(s)*width)
      const arch=Math.exp(-(((z-44)/31)**2))*smooth((t-6)/5)
      let y=mix(mix(h,m,mid),l,toe)
      // Inside of the arch lifts and narrows into the heel. Outside
      // fibres still follow the lower load-bearing longitudinal arc.
      y+=arch*(.9+5.9*smooth((-x+1)/24))
      // Share the same nearly planar bearing surface at heel and ball.
      y=Math.max(y,-68+2.2*smooth((z-11)/33)*(1-smooth((z-44)/42)))
      points.push((x+2.6*arch*smooth((-x+2)/24))*sign*.001,y*.001,z*.001)
      const value=.982-.017*smooth((t-8)/3)
      colors.push(value,value,value)
      if(i>0){
        const d=i*segments+j,e=i*segments+(j+1)%segments
        face(d-segments,d,e-segments);face(e-segments,d,e)
      }
    }
  }
  // Bridge the two banks of the sole with short triangles. No fan over
  // the arch, so the centre of the heel and ball remain load-bearing.
  const start=(count-1)*segments,at=j=>start+(j+segments)%segments
  for(let j=0;j<segments/2;j++){
    if(j)face(at(j),at(-j),at(j+1))
    if(j+1<segments/2)face(at(j+1),at(-j),at(-j-1))
  }
  return {points:new Float32Array(points),colors:new Float32Array(colors),faces}
}
const sides=['left','right']
export const knit={left:sock(1),right:sock(-1)}
export function installSoles(f){
  f.sockSoles=sides.map(s=>knit[s].points)
}
export function sockDepth(side,q){
  const v=knit[side].points,[x,y,z,w]=q
  const a=2*(x*y+w*z),b=1-2*(x*x+z*z),c=2*(y*z-w*x)
  let min=Infinity
  for(let i=0;i<v.length;i+=3)min=Math.min(min,v[i]*a+v[i+1]*b+v[i+2]*c)
  return -min
}
export const initialWear=()=>({left:null,right:null})
export const hasShoe=(a,s)=>!a.footwear?.[s]
export const feetState=a=>Object.fromEntries(sides.map(s=>[s,{shoe:hasShoe(a,s)?'worn':'floor',sock:'on',...(a.footwear?.[s]??{})}]))
// Rig authoring, joint limits and imported clips use the dressed rest frame.
// Retarget the ankle pivot to the knit sole before running any cloth pass.
export function dressFeet(a,source){
  const off=sides.filter(s=>!hasShoe(a,s))
  if(!off.length)return source
  const p=raw(source),orig=placed(a.j,p),shoes=a.j.rig.json.shoes
  p.socks=off
  const shoe=shoeProfiles(a.f),lo=[],targets=[]
  for(const side of sides){
    const foot=side+'Foot',before=orig[foot],flat=mul(before.q,undo(shoes[foot].turn))
    const old=shoe(side,before.q),bare=sockDepth(side,flat),dy=hasShoe(a,side)?0:bare-old
    const gap=before.p[1]-old
    lo.push({dy,gap})
    targets.push({side,foot,before,dy,gap})
  }
  if(a.recumbent>.315)return p
  // Full weight on the feet lowers the whole body by the lost heel height.
  // In a chair the seat owns the pelvis and each knee absorbs its own change.
  const transfer=1-smooth(((a.supportProgress??0)-.36)/.42)
  const knee=Math.min(orig.leftLowerLeg.p[1],orig.rightLowerLeg.p[1])
  const weight=smooth((knee-.128)/.24)*transfer
  const down=clamp(Math.min(...lo.map(l=>l.gap))-Math.min(...lo.map(l=>l.gap-l.dy)),-.077,.031)*weight
  p.hips[1]+=down
  for(const {side,foot,before,dy,gap} of targets){
    let delta=dy-down
    if(Math.abs(delta)<.0003)continue
    const t=before.p.slice()
    t[1]+=down+delta*(1-smooth((gap-.045)/.18))
    if(a.adjusting?.side===side&&a.adjusting.rise>0)t[1]+=a.adjusting.rise
    // IK here solves the original command rotation. The rig applies the
    // footwear change only in the subsequent physically dressed solve.
    const mode=p.socks;delete p.socks
    limb(a.j,p,side,'Leg',t,[side==='left'?-.21:.21,0,1],before.q)
    p.socks=mode
  }
  return p
}
const track=(t,a,b)=>smooth((t-a)/(b-a))
export function shoeInReach(body,side,ankle){
  const [x,,z]=local(body,ankle),sign=side==='left'?1:-1
  return x*sign>=.08&&z>=.18&&z<=.6&&Math.abs(x)<=.43
}
export const parkedOffset=side=>[side==='left'?.253:-.253,0,.444]
function access(a,side){
  const parked=a.footwear[side]
  if(parked)return local(a,parked.ankle)
  const spread=rotate(yawQ(a.yaw),parkedOffset(side))
  return local(a,add(a.position,[spread[0],a.j.rig.at[side+'Foot'].pos[1],spread[2]]))
}
// Sit, extend each shoe to its parking spot, release at the strap, withdraw
// the foot back through the opening, and return it to the floor. Reverse
// the same transfer to put a parked pair back on. Each foot has its own state.
export function footwearPlan(a,ctx,mode){
  const from=raw(a.base)
  const fail=reason=>({duration:.15,error:reason,at:()=>raw(from)})
  if(!a.support||a.transfer||a.recumbent||a.supportProgress<.995)return fail('need_stable_seat')
  const off=mode==='off',order=(off?sides:[...sides].reverse()).filter(s=>hasShoe(a,s)===off)
  if(!order.length)return fail('already_'+mode)
  const start=placed(a.j,from),shoe=shoeProfiles(a.f),placements={}
  for(const side of order){
    const spot=access(a,side),sign=side==='left'?1:-1
    if(!off&&!shoeInReach(a,side,a.footwear[side].ankle))return fail('shoes_out_of_reach')
    const foot=side+'Foot',binding=a.j.rig.json.shoes[foot].turn
    const angle=off?sign*9:normal(a.footwear[side].yaw-a.yaw)
    const r=mul(yawQ(angle),binding)
    spot[1]=shoe(side,r)
    placements[side]={spot,r,where:{ankle:worldAt(a,spot),yaw:normal(a.yaw+angle),origin:a.support.key}}
  }
  const speed=a.style.tempo,seconds=2.24/speed,duration=seconds*order.length
  return {duration,at:t=>{
    const index=Math.min(order.length-1,Math.floor(t/seconds)),side=order[index]
    const sign=side==='left'?1:-1,foot=side+'Foot',q=raw(from)
    const u=clamp(t/seconds-index),v=off?u:1-u
    const {spot,r}=placements[side]
    const slide=track(v,.036,.337),back=track(v,.47,.894)
    const unload=track(v,.338,.515)
    const lift=.028*Math.sin(Math.PI*slide)**2+.135*unload*(1-back)+.026*Math.sin(Math.PI*back)**2
    const away=track(v,.355,.581)*(1-back)
    const reach=track(v,.01,.287)*(1-track(v,.61,.966))
    const f=start[foot],w=slide*(1-back)
    const rot=slerp(f.q,r,w)
    const pos=f.p.map((x,i)=>x+(spot[i]-x)*w)
    pos[0]-=sign*.032*away;pos[1]=shoe(side,rot)+lift;pos[2]-=.065*away
    for(let i=0;i<order.length;i++){
      const k=order[i],detached=i<index?off:i>index?!off:v>=.338
      a.footwear[k]=detached?placements[k].where:null
    }
    a.adjusting={side,phase:v,mode}
    if(v<.001||v>=.999){
      if(t>=duration)a.adjusting=null
      return raw(from)
    }
    angle(a.j,q,'spine',0,20*reach,true);angle(a.j,q,'chest',0,16*reach,true)
    angle(a.j,q,'upperChest',0,12*reach,true);angle(a.j,q,'neck',0,9*reach,true)
    angle(a.j,q,'spine',2,-sign*10*reach,true)
    angle(a.j,q,'chest',1,sign*13*reach,true)
    limb(a.j,q,side,'Leg',pos,[sign*.37,0,1],rot,smooth(w/.16))
    const hand=[spot[0]+sign*.017,Math.max(.168,pos[1]+.036),spot[2]+.043]
    limb(a.j,q,side,'Arm',hand,[sign*.83,-.45,-.3],null,reach)
    const free=side==='left'?'right':'left'
    limb(a.j,q,free,'Arm',[-sign*.167,.62,.148],[-sign*.78,-.26,-.74],null,reach*.88)
    q.floorWeight=1;q.floorTrack=0
    if(t>=duration)a.adjusting=null
    return q
  }}
}
