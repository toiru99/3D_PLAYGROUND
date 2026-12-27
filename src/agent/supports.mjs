import {fixed,furnishings,contactRadius,inside,floorSweep} from './space.mjs'
const rad=Math.PI/180, normal=d=>((d+180)%360+360)%360-180
export const radius=.265
export const sizeOf=e=>e.size??(e.kind==='seat'?[.46,.43,.44]:e.kind==='box'?[.32,.32,.32]:e.kind==='ball'?[.16,.16,.16]:[.075,.075,.075])
export function blocking(e){
  const [x,,z]=sizeOf(e)
  return radius+(e.radius??(e.kind==='person'?.25:e.kind==='ball'?Math.max(x,z)/2:Math.hypot(x,z)/2))
}
const boxLike=e=>['box','seat'].includes(e.kind)&&!e.radius
const rotate=([x,y,z],deg)=>{
  const c=Math.cos(deg*rad),s=Math.sin(deg*rad)
  return [x*c+z*s,y,z*c-x*s]
}
const local=(p,e)=>rotate(p.map((n,i)=>n-e.at[i]),-(e.yaw||0))
const rect=e=>[0,0,sizeOf(e)[0],sizeOf(e)[2]]
export function clearance(p,id,e){
  const floor=fixed(e,id)&&furnishings[id].floor
  if(floor)return contactRadius(p,floor)
  if(boxLike(e))return contactRadius(local(p,e),rect(e))
  return Math.hypot(p[0]-e.at[0],p[2]-e.at[2])-blocking(e)+radius
}
export function hitBox(from,direction,length,id,e){
  const floor=fixed(e,id)&&furnishings[id].floor
  if(floor)return floorSweep(from,direction,length,floor,radius)
  if(boxLike(e))return floorSweep(local(from,e),rotate(direction,-(e.yaw||0)),length,rect(e),radius)
  return null
}
export function surface(id,e){
  if(fixed(e,id))return furnishings[id].top
  if(!e.solid||!['seat','box'].includes(e.kind))return
  const [x,y,z]=sizeOf(e)
  if(e.at[1]-y/2>.055)return
  const sink=e.kind==='seat'?Math.min(.028,y*.075):0
  return {at:[e.at[0],e.at[1]+y/2,e.at[2]],size:[x,z],yaw:e.yaw||0,sink}
}
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a.at(-1)-b.at(-1))
// Fit an oriented support patch, lower legs, a floor access disc and a
// standing envelope to EACH edge. No names or preselected orientations.
export function availableSites(world,only){
  const sites=[]
  const all=Object.entries(world.entities)
  for(const [id,e] of all){
    if(only&&!only.has(id))continue
    const top=surface(id,e)
    if(!top)continue
    const [cx,y,cz]=top.at,h=y-top.sink
    if(h<.32||h>.46)continue
    const clear=(p,r,excludeOwn=false)=>{
      if(world.layout==='room'&&!inside(p,r))return false
      for(const [k,v] of all){
        if(!v.solid||k===id&&excludeOwn)continue
        if(clearance(p,k,v)<r)return false
      }
      return true
    }
    for(let edge=0;edge<4;edge++){
      const w=top.size[edge%2],d=top.size[1-edge%2]
      if(w<.392||d<.354)continue
      const yaw=normal((top.yaw||0)+90*edge)
      const seatDepth=Math.min(.215,d-.157)
      const offset=(x,z)=>{
        const [X,,Z]=rotate([x,0,z+d/2],yaw)
        return [cx+X,0,cz+Z]
      }
      const span=(w-.417)/2,count=Math.min(5,Math.max(0,Math.floor(span/.167)))
      const step=count?Math.min(.206,span/count):0
      for(let j=-count;j<=count;j++){
        const x=j*step,at=offset(x,-seatDepth),access=offset(x,.324),ankle=offset(x,.363-seatDepth),knee=offset(x,.183)
        if(!clear(access,radius+.006)||!clear(at,.232,true)||!clear(ankle,.145,true)||!clear(knee,.157,true))continue
        if(top.stops?.some(rect=>contactRadius(at,rect)<.184||contactRadius(ankle,rect)<.182||contactRadius(knee,rect)<.178))continue
        const stand=[access[0],access[2]]
        at[1]=y
        const key='s'+edge+'_'+(j+5)+'_'+id
        let lounge=null
        if(w>=1.865&&d>=.74&&Math.abs(x)<.285){
          const yawHead=normal((top.yaw??0)+(edge%2?180:90)+(top.pillow===1?180:0))
          const centre=rotate([0,0,-.094],yawHead)
          const hip=[cx+centre[0],y,cz+centre[2]]
          const head=rotate([0,0,-.57],yawHead),feet=rotate([0,0,.92],yawHead)
          if([hip,hip.map((a,i)=>a+head[i]),hip.map((a,i)=>a+feet[i])].every(p=>clear(p,.286,true)))
            lounge={yaw:yawHead,at:hip,pillow:!!top.pillow,runner:top.runner??0,span:[d,w]}
        }
        sites.push({key,object:id,at,stand,yaw,height:y,sink:top.sink,footOffset:.363,...(lounge?{lounge}:{})})
      }
    }
  }
  return sites
}
export function readySite(world,actor,key){
  const site=availableSites(world).find(s=>s.key===key)
  if(!site)return {error:'site_blocked'}
  const gap=distance(actor.position,site.stand),angle=Math.abs(normal(actor.yaw-site.yaw))
  if(gap>.057)return {error:'approach_required',gap,site}
  if(angle>4)return {error:'heading_required',angle,site}
  return {site}
}
export const seatInterval=.119
// Independently recompute contact using the *solved* hip, knee and shoe
// locations. No state is inferred from the completion of a sit animation.
export function seatFeedback(actor,senses){
  const seat=actor.support
  if(!seat)return null
  const rig=actor.f.placed,foot=rig.hips.p
  const [dx,,dz]=rotate(foot,actor.yaw)
  const height=foot[1]+actor.position[1]-seatInterval
  const [x,y,z]=seat.at
  const offset=Math.hypot(actor.position[0]+dx-x,actor.position[2]+dz-z)
  const heading=Math.abs(normal(actor.yaw-seat.yaw)),residual=height-y+seat.sink
  const depression=Math.min(seat.sink,Math.max(0,y-height))
  const feet=senses.feetOnFloor.length
  return {site:seat.key,object:seat.object,phase:actor.transfer??'rest',loaded:offset<=.057&&Math.abs(residual)<.019&&Math.abs(height-y+depression)<.008&&heading<6,
    supportPoint:[x,y-depression,z],offCenterCm:Math.round(offset*100),gapMm:Math.round((height-y+depression)*1000),settleErrorMm:Math.round(residual*1000),headingError:heading,
    compressionMm:Math.round(depression*1000),feetDown:feet}
}
