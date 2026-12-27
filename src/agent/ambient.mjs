// Dynamic contact from articulated body and the shoes left behind.
// Four world-space receiver layers (floor / seat / pillow / desk).
// No depth comparison with the orbit lens or contact colour on the socks.
import * as T from 'three'
import {worldAt,yawQ} from './motor.mjs'
import {rotate,add} from '../model/body/web/rules.js'
const heights=[0,.443,.54,.802]
export function ambient(){
  const w=320,h=280,unit=w/6.4
  const data=new Uint8Array(w*h*4)
  const texture=new T.DataTexture(data,w,h,T.RGBAFormat,T.UnsignedByteType)
  texture.magFilter=texture.minFilter=T.LinearFilter
  texture.needsUpdate=true
  // Small, close-to-floor penumbrae need more precision than the
  // room-sized 20 mm texels. Four anchors follow each sole, parked or worn.
  const soles=Array.from({length:16},()=>new T.Vector4(0,0,0,0))
  let soleCount=0
  const stamp=(p,r,albedo=1)=>{
    const strength=albedo*Math.max(0,1-Math.max(0,p[1])/.055)**2
    if(strength>.005&&p[1]>-.015&&soleCount<soles.length)soles[soleCount++].set(p[0],p[2],r,strength)
  }
  let previous=null
  const fill=(u,v,size,amount,k)=>{
    if(amount<.004)return
    const x=(u+3.2)*unit-.5,y=(v+2.8)*unit-.5
    const r=Math.max(1.9,size*unit),R=1/(r*r)
    const x1=Math.min(w-1,Math.floor(x+r)),x0=Math.max(0,Math.ceil(x-r))
    const y1=Math.min(h-1,Math.floor(y+r))
    for(let j=Math.max(0,Math.ceil(y-r));j<=y1;j++){
      const d=1-(j-y)*(j-y)*R
      let o=4*(j*w+x0)+k
      for(let i=x0;i<=x1;i++,o+=4){
        const a=d-(i-x)*(i-x)*R
        if(a>0){
          const old=data[o]
          data[o]=old+Math.round((255-old)*amount*a*a)
        }
      }
    }
  }
  const sphere=(v,r,density=1,softening=.034)=>{
    const bottom=v[1]-r
    for(let k=0;k<4;k++){
      const dz=bottom-heights[k]
      if(dz<-.086||dz>.54)continue
      const z=Math.max(0,dz)
      const load=r/(r+z*1.86)
      const alpha=density*load*Math.min(1,(.54-z)*4)*Math.min(1,(dz+.086)/.037)
      const penumbra=.56*z
      fill(v[0]+penumbra*.20,v[2]+penumbra*.42,r*1.78+softening+penumbra,alpha*.452,k)
      if(dz<.13)fill(v[0],v[2],r*1.09+softening*.78+.12*z,alpha*.28,k)
    }
  }
  const mid=(a,b,t=.5)=>a.map((v,i)=>v+(b[i]-v)*t)
  const refresh=(draw,placed,world,hair)=>{
    if(previous===placed)return
    previous=placed
    soleCount=0;data.fill(0)
    const point=n=>worldAt(draw,placed[n].p)
    const pelvis=point('hips'),head=point('head'),torso=point('chest')
    fill(pelvis[0]+.062,pelvis[2]+.041,.544,.25,0)
    sphere(head,.129)
    sphere(mid(head,torso,.23),.106,.61)
    sphere(torso,.116,.93)
    sphere(mid(pelvis,torso),.129,.96)
    sphere(pelvis,.123)
    for(const side of ['left','right']){
      const curl=hair?.[side]?.footprint
      if(curl)for(let i=0;i<curl.length;i++){
        const q=curl[i],p=worldAt(draw,q.slice(0,3)),r=Math.max(.003,q[3])
        if(p[1]<.707){
          // Scatter a soft, tapered series of receivers on the same
          // physical bed layers as the head, never on the character.
          const fade=Math.min(1,r/.011)*Math.min(1,(.707-p[1])/.086)
          sphere(p,r,1.01*fade,.017)
          // Tips share the diffuse halo but cast a short local shadow
          // based on their actual clearance above the mattress.
          if(i>9){
            const h=Math.max(0,p[1]-r-.464)
            const q=Math.min(1,Math.max(0,1-h/.056))
            if(q>0)fill(p[0],p[2],.033+r,.39*q*q*fade,1)
          }
        }
      }
      const shoulder=point(side+'UpperArm'),elbow=point(side+'LowerArm'),wrist=point(side+'Hand')
      sphere(shoulder,.082,.88)
      sphere(mid(shoulder,elbow),.058)
      sphere(elbow,.051)
      sphere(mid(elbow,wrist),.048)
      sphere(wrist,.044)
      sphere(point(side+'MiddleProximal'),.027,.94)
      const hip=point(side+'UpperLeg'),knee=point(side+'LowerLeg')
      sphere(hip,.096,.68)
      sphere(mid(hip,knee,.4),.086,.77)
      sphere(mid(hip,knee,.78),.077,.7)
      sphere(knee,.057,.79)
      const ankle=point(side+'Foot')
      sphere(mid(knee,ankle),.049,.91)
      const shoe=draw.footwear?.[side]
      const shoeShade=(pos,angle,base)=>{
        for(const [y,z,r] of [[-.085,-.016,.046],[-.083,.039,.03],[-.086,.09,.043],[-.09,.137,.042]]){
          const v=rotate(yawQ(angle),[0,y,z])
          const centre=base?add(pos,v):worldAt(draw,add(placed[side+'Foot'].p,rotate(placed[side+'Foot'].q,[0,y+.034,z])))
          sphere(centre,r,.92)
          stamp([centre[0],centre[1]-r,centre[2]],r+.001,z===.039?.41:.84)
        }
      }
      if(shoe){
        if(shoe.ankle)shoeShade(shoe.ankle,shoe.yaw,true)
        const foot=placed[side+'Foot'],sign=side==='left'?1:-1
        for(const [x,y,z,r] of [[0,-.068,-.014,.033],[.004,-.062,.04,.033],[.003,-.068,.094,.04],[-.004,-.065,.133,.032]]){
          const sample=v=>worldAt(draw,add(foot.p,rotate(foot.q,[sign*x,v,z])))
          sphere(sample(y+.031),.031,.88)
          stamp(sample(y),r)
        }
      }else{
        sphere(ankle,.064,.85)
        if(ankle[1]<.203)shoeShade(ankle,draw.yaw,true)
        else shoeShade(ankle,draw.yaw,false)
      }
    }
    for(let j=soleCount;j<soles.length;j++)soles[j].w=0
    const cup=world?.entities?.mug
    if(cup)sphere(cup.at,.061,.87)
    texture.needsUpdate=true
  }
  return {texture,soles,refresh}
}
