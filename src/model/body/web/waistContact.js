// Unilateral hand / skirt contact. Work after skinning and after the knee
// and lap passes. A moving local chart keeps the pressure footprint on the
// pleats, including the lace, the turns of the hems and the yoke. No pose
// names, finger offsets or changes to the recorded motion.
import {sub,rotate,undo,mul,around,dot,cross,unit,slerp,size} from './rules.js'
import {depth,setPlane,belowPlane,finishLining,layers} from './layers.js'
import {pleats,foldedLayers} from './pleats.js'
import {measureLap} from './legContact.js'
import {stopHand,reskinArms} from './armSupport.js'
import {colliders} from './colliders.js'
import {moveVertex,shade} from './materialFrame.js'
import {CUFF_EDGE} from './tailoring.js'
import {sheet,append,read,tree,box,refit,collect,copyWorld,project,required,separated,projectedGap,leafFaces,ContactGrid,SurfaceIndex} from './contactGeometry.js'
const cache=new WeakMap()
const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
const RAD=180/Math.PI
const min=Math.min,max=Math.max

function backing(cloth,body){
  // Both thighs move across the waist seam. Preselect only by material
  // height, then query in the current deformed frame on every update.
  for(const p of cloth.points){
    p.xyz[0]=p.rest[0];p.xyz[1]=p.rest[1];p.xyz[2]=p.rest[2]
  }
  const pairs=[]
  for(const a of cloth.faces){
    box(a)
    if(a.V<.815||a.v>.989||a[0].m.name.startsWith('skirt_lace'))continue
    const x=a.u+a.U,z=a.d+a.D-.035
    pairs.push({a,dir:unit([x,.065,1.32*z])})
  }
  const shell=new Set()
  for(const {a} of pairs)for(let k=0;k<3;k++)shell.add(a[k])
  const faces=body.faces.filter(t=>max(t[0].rest[1],t[1].rest[1],t[2].rest[1])>.701)
  const inner=new Set()
  for(const b of faces)for(let k=0;k<3;k++)inner.add(b[k])
  // The long diagonal of a lining triangle can start at the waist
  // and end at the knee. Keep its whole material interval, including
  // the part below the leg trim. Vertex order must not decide contact.
  const knee=body.faces.filter(q=>min(q[0].rest[1],q[1].rest[1],q[2].rest[1])<.725&&
    /^(stockings|leg_lace|leg_ribbons|skin_shapes)(_mesh)?$/.test(q[0].m.name))
  const front=cloth.faces.filter(q=>q.D>-.043&&q.v<.924)
  const knees=knee.length?tree(knee):null
  const legs=body.faces.filter(q=>/^(stockings|leg_lace|leg_ribbons|skin_shapes)(_mesh)?$/.test(q[0].m.name))
  const legSurface=legs.length?new SurfaceIndex(tree(legs)):null
  return {pairs,tree:new SurfaceIndex(tree(faces)),shell:[...shell],inner:[...inner],front,knees,legSurface,
    kneeIndex:knees&&new SurfaceIndex(knees)}
}
// The support solve requires overlap in both directions. If one
// triangle lies entirely beyond the other's plane by more than the
// cloth thickness, no unit direction can satisfy both tests. This
// bound works on steep folds even before the thigh normal is known.
const facePlane=new Float64Array(5)
function faceBounds(a,pad){
  const p=a[0].xyz,q=a[1].xyz,r=a[2].xyz
  const u=q[0]-p[0],v=q[1]-p[1],w=q[2]-p[2]
  const h=r[0]-p[0],j=r[1]-p[1],k=r[2]-p[2]
  const x=facePlane[0]=v*k-w*j,y=facePlane[1]=w*h-u*k,z=facePlane[2]=u*j-v*h
  const mid=x*p[0]+y*p[1]+z*p[2],gap=pad*Math.sqrt(x*x+y*y+z*z)+1e-12
  facePlane[3]=mid-gap;facePlane[4]=mid+gap
}
function outsideFace(b){
  const x=facePlane[0],y=facePlane[1],z=facePlane[2],lo=facePlane[3],hi=facePlane[4]
  const p=b[0].xyz,q=b[1].xyz,r=b[2].xyz
  const a1=x*p[0]+y*p[1]+z*p[2],a2=x*q[0]+y*q[1]+z*q[2],a3=x*r[0]+y*r[1]+z*r[2]
  return a1<lo&&a2<lo&&a3<lo||a1>hi&&a2>hi&&a3>hi
}
// Final lining closure can use up the clearance left by a raised thigh.
// The leg and the turned edge can both be steep, so use the outward
// direction from the actual leg segment instead of the hip's radial axis.
function thighNormal(b,placed){
  if(b.at===placed.hips)return b.normal
  b.at=placed.hips
  const side=b[0].rest[0]>0?'left':'right'
  const k=placed[side+'LowerLeg'].p
  const axis=sub(placed[side+'UpperLeg'].p,k)
  const delta=b[0].xyz.map((x,j)=>(x+b[1].xyz[j]+b[2].xyz[j])/3-k[j])
  const along=max(0,min(1,dot(delta,axis)/dot(axis,axis)))
  return b.normal=unit(delta.map((x,j)=>x-along*axis[j]))
}
function kneeSupport(state,placed,loads,adjacent){
  const {front,knees}=state.backing
  if(!knees||Math.max(placed.leftLowerLeg.p[1]-placed.leftUpperLeg.p[1],
    placed.rightLowerLeg.p[1]-placed.rightUpperLeg.p[1])<-.28)return
  if(state.backing.pose!==placed)state.backing.kneeIndex.fit()
  for(const a of front){
    box(a)
    adjacent.length=0
    state.backing.kneeIndex.collect(a,.0011,adjacent)
    if(!adjacent.length)continue
    let gap=0,normal
    faceBounds(a,.001001)
    for(const b of adjacent){
      if(outsideFace(b))continue
      const n=thighNormal(b,placed)
      const d=depth(a,b,n,.001)
      if(d>gap&&depth(b,a,n,.001)>0){gap=d;normal=n}
    }
    if(gap>1e-6){
      const lift=min(.014,gap+.00025)
      loads.push({a,n:normal,gap:lift,r2:.0036+100*lift*lift})
    }
  }
}
// A moving support can push *out* even after the hand is gone. Transfer
// that force through the full panel stack so the turned seam and the
// pressure footprint stay continuous across both tiers.
function supportFacing(state,hip,placed){
  const {pairs,tree,shell,inner}=state.backing
  const raised=max(placed.leftLowerLeg.p[1]-placed.leftUpperLeg.p[1],
    placed.rightLowerLeg.p[1]-placed.rightUpperLeg.p[1])>=-.28
  copyWorld(raised?state.cloth.points:shell)
  // Only the cloth moves while we alternate lining and leg support.
  if(state.backing.pose!==placed){
    copyWorld(raised?state.body.points:inner)
    tree.fit()
  }
  const loads=[],adjacent=[]
  for(const {a,dir} of pairs){
    box(a)
    adjacent.length=0
    tree.collect(a,.0012,adjacent)
    if(!adjacent.length)continue
    const n=rotate(hip.q,dir),planar=setPlane(a,n,-.00085001)
    let gap=0,normal=n
    faceBounds(a,.000851)
    for(const b of adjacent){
      if(outsideFace(b))continue
      // On a raised leg the radial direction of the standing waistband
      // becomes tangent to the thigh. Use the actual femur to find the
      // normal instead of sliding the lining along the whole thigh.
      const t=b[0],side=t.rest[0]>0?'left':'right'
      const leg=t.m.name.startsWith('skin_shapes')&&t.rest[1]<.81&&
        placed[side+'LowerLeg'].p[1]>placed[side+'UpperLeg'].p[1]-.28
      if(!leg&&planar&&belowPlane(b))continue
      const direction=leg?thighNormal(b,placed):n
      const d=depth(a,b,direction,.00085)
      if(d>gap&&depth(b,a,direction,.00085)>0){gap=d;normal=direction}
    }
    if(gap>1e-6){
      // A loaded lining spans several short pleat rows. Enlarge the
      // contact patch with the deflection to limit the curvature across
      // those long triangles. Keep a flat region over the point of support.
      const lift=min(.012,gap+.0001)
      loads.push({a,n:normal,gap:lift,r2:.0036+100*lift*lift})
    }
  }
  kneeSupport(state,placed,loads,adjacent)
  state.backing.pose=placed
  if(!loads.length)return 0
  // Cover the interior of every loaded triangle, including the long
  // diagonals of the lining. For a broad contact, pulling only the three
  // vertices through the pleats would leave the shell behind the lining.
  for(const load of loads){
    const {a}=load
    const low=load.low=[],high=load.high=[]
    for(let i=0;i<3;i++){
      low[i]=min(a[0].rest[i],a[1].rest[i],a[2].rest[i])
      high[i]=max(a[0].rest[i],a[1].rest[i],a[2].rest[i])
    }
  }
  let maxPush=0
  for(const pt of state.cloth.points){
    const [x,y,z]=pt.rest
    if(y<.63)continue
    let u=0,v=0,w=0
    for(const {low,high,n,gap,r2} of loads){
      const dx=max(0,low[0]-x,x-high[0]),dy=max(0,low[1]-y,y-high[1])
      const dz=max(0,low[2]-z,z-high[2])
      const d=dx*dx+dy*dy+dz*dz
      const radius=r2+.0036
      if(d>=radius)continue
      const demand=gap*smooth((radius-d)/(radius-.001225))
      const shift=demand-(u*n[0]+v*n[1]+w*n[2])
      if(shift>1e-7){u+=n[0]*shift;v+=n[1]*shift;w+=n[2]*shift}
    }
    const t=Math.sqrt(u*u+v*v+w*w)
    if(t<1e-6)continue
    if(!moveVertex(pt.m,pt.i,u,v,w))continue
    pt.p[0]+=u;pt.p[1]+=v;pt.p[2]+=w
    maxPush=max(maxPush,t)
  }
  for(const {m} of state.cloth.parts)m.geometry.attributes.position.needsUpdate=true
  return maxPush*1000
}
// The lowest lace can reach the floor before a folded shoe does. Spread
// the reaction through the edge with a monotone height map. This keeps
// the ordering of inner and outer vertices through the contact band.
function floorCloth(cloth,H,shift){
  if(!Number.isFinite(shift)||H.p[1]+shift>.49)return 0
  let peak=0
  for(const v of cloth.points){
    const h=v.p[1]+shift-.0007
    if(h>.033)continue
    const d=.0052*Math.log1p(Math.exp(-h/.0052))
    if(d<1e-6)continue
    const x=v.p[0]-H.p[0],z=v.p[2]-H.p[2]
    const r=.48*d/Math.max(.07,Math.hypot(x,z))
    if(!moveVertex(v.m,v.i,x*r,d,z*r))continue
    v.p[0]+=x*r;v.p[1]+=d;v.p[2]+=z*r
    peak=max(peak,d)
  }
  if(peak)for(const {m} of cloth.parts)m.geometry.attributes.position.needsUpdate=true
  return peak*1000
}
// Piping around the ruffle has finite width. A depth margin at the
// centreline alone misses a grazing contact at the side of the cord.
// Sweep the bounding cross section of the thread along the same 26
// stitches as the render mesh. This works for every twist of its frame.
function bindPiping(hand){
  const part=hand.parts.find(p=>p.m.name.startsWith('sleeve_ends'))
  if(!part)return
  const {radius:r,count}=CUFF_EDGE
  const vertices=new Map(part.points.map(p=>[p.i,p]))
  const base=CUFF_EDGE.starts.find(i=>vertices.has(i))
  if(base===undefined)return
  const offsets=[[-r,-r],[r,-r],[r,r],[-r,r]]
  const rings=Array.from({length:count},(_,i)=>offsets.map(([x,y])=>
    ({m:part.m,center:vertices.get(base+i),x,y,xyz:[0,0,0]})))
  const tri=(a,b,c)=>hand.faces.push({0:a,1:b,2:c,margin:r+.00045,u:0,U:0,v:0,V:0,d:0,D:0})
  for(let i=0;i<count;i++){
    const a=rings[i],b=rings[(i+1)%count]
    tri(a[0],a[1],a[2]);tri(a[0],a[2],a[3])
    for(let j=0;j<4;j++){
      const k=(j+1)%4
      tri(a[j],a[k],b[k]);tri(a[j],b[k],b[j])
    }
  }
  hand.piping=rings.flat()
}
function prepare(figure){
  const cloth=sheet(),body=sheet(),feet=sheet(),coat=sheet()
  const arms=[1,-1].map(sign=>({sign,name:sign>0?'left':'right',hand:sheet(),loaded:false}))
  for(const m of figure.outfit.scene.children){
    if(!m.isSkinnedMesh)continue
    const key=m.name.replace(/_mesh$/,'')
    if(key==='skirt'||key==='skirt_lace')append(cloth,m,()=>true)
    else if(['shoes','buckles','shoe_straps'].includes(key))append(feet,m,()=>true)
    else if(['belt','belt_buckle','brief','brief_bow','skin_shapes','stockings','leg_lace','leg_ribbons'].includes(key)){
      append(body,m,(i,p)=>p.getY(i)<1.047&&p.getY(i)>.40)
    }else if(['cuffs','sleeve_ends','skin','jacket'].includes(key)){
      const g=m.geometry.attributes,I=g.skinIndex.array,W=g.skinWeight.array
      if(key==='jacket'){
        const p=g.position
        let end=p.count
        while(end&&p.getX(end-1)<0)end--
        const core=2*end-p.count
        append(coat,m,(i,p)=>i<core&&p.getY(i)<1.167)
      }
      const arm=m.skeleton.bones.map(b=>/Hand|LowerArm|Thumb|Index|Middle|Ring|Little/.test(b.name))
      for(const {sign,hand} of arms)append(hand,m,(i,p)=>{
        if(sign*p.getX(i)<=0||p.getY(i)>1.12)return false
        if(key==='cuffs'||key==='sleeve_ends')return true
        let w=0
        for(let j=4*i;j<4*i+4;j++)if(arm[I[j]])w+=W[j]
        return w>.25
      },key==='sleeve_ends'?.0021:key==='skin'?.001:.0015)
    }
  }
  cloth.grid=new ContactGrid(cloth)
  body.tree=tree(body.faces)
  coat.grid=new ContactGrid(coat)
  feet.tree=tree(feet.faces)
  const shading=cloth.parts.map(({m,points})=>{
    const {position:p,normal}=m.geometry.attributes
    const buf=()=>new Float32Array(p.array.length)
    return {m,points,p,normal,base:buf(),raw:buf(),prev:buf(),next:buf()}
  })
  const rear=cloth.faces.filter(a=>[a[0],a[1],a[2]].some(v=>v.rest[1]<.878&&v.rest[2]<-.019))
  const heelLift=new Float32Array(cloth.points.length)
  const welded=[]
  for(const {m,points} of cloth.parts){
    const byPosition=new Map()
    for(const p of points){
      p.longTier=p.i>=(m.name.startsWith('skirt_lace')?1095:2091)
      const key=p.rest.join(',')
      if(!byPosition.has(key))byPosition.set(key,[])
      byPosition.get(key).push(p)
    }
    for(const row of byPosition.values())if(row.length>1)welded.push(row)
  }
  for(const arm of arms){
    bindPiping(arm.hand)
    arm.memory=new Float32Array(cloth.points.length)
    arm.freeSurface=new Float64Array(cloth.points.length)
    const digits=arm.digits=new Map()
    for(const {m,points} of arm.hand.parts)if(m.name.startsWith('skin')){
      const {skinIndex:I,skinWeight:W}=m.geometry.attributes
      for(const p of points){
        let w=0,part
        for(let j=p.i*4;j<p.i*4+4;j++)if(W.array[j]>w){
          w=W.array[j];part=m.skeleton.bones[I.array[j]].name
        }
        const match=part.match(/Hand|Thumb|Index|Middle|Ring|Little/)
        if(!match)continue
        if(!digits.has(match[0]))digits.set(match[0],[])
        digits.get(match[0]).push(p)
      }
    }
  }
  return {cloth,body,arms,coat,feet,rear,heelLift,shading,welded,backing:backing(cloth,body),field:new Float32Array(G*G),work:new Float32Array(G*G),map:new Float32Array(R*R)}
}

// An upturned heel can catch the back of a flounce on the way past the
// knee. Measure the entire projected triangle (not just three vertices).
// Carry the lift through both tiers and lace in material coordinates.
function hemSupport(state,P,dt){
  const {cloth,feet,rear,heelLift}=state
  let raised=false
  const H=P.hips.p
  const decay=dt>0?Math.exp(-dt*12):0
  let loads=[],angle=(state.heelAngle||0)*decay
  const [hx,,hz]=rotate(P.hips.q,[0,0,1]),l=Math.hypot(hx,hz)
  const front=l>.1?[hx/l,0,hz/l]:[0,0,1],right=[front[2],0,-front[0]]
  if(Math.max(P.leftFoot.p[1],P.rightFoot.p[1])>H[1]-.42){
    read(feet)
    function contact(theta){
      const c=Math.cos(theta),s=Math.sin(theta),x=front[0],z=front[2]
      const v=[x*c,s,z*c],n=[-x*s,c,-z*s]
      project(feet,H,right,v,n)
      project(cloth,H,right,v,n,false)
      const cells=[]
      let peak=0
      for(const a of rear){
        box(a)
        if(a.d>feet.tree.D+.003)continue
        const gap=required(a,feet.tree,.0025,0)
        if(gap<=1e-6)continue
        peak=max(peak,gap)
        if(gap>.116)continue
        const lift=Math.min(.077,gap+.0005),reach=1+.48*smooth(lift/.055)
        for(let i=0;i<3;i++)cells.push({v:a[i].rest,tier:a[i].longTier,gap:lift,reach})
      }
      return {peak,cells}
    }
    const vertical=contact(0)
    if(vertical.cells.length){
      // When the heel comes up *inside* a skirt the free edge can
      // bend outward as well as up. Compare support in both directions
      // and refit along the chosen normal before applying any force.
      const side=contact(.97)
      const t=smooth((vertical.peak/(side.peak+.0001)-.46)/.78)
      angle=.97*t
      const along=t===1?side:t===0?vertical:contact(angle)
      if(!along.cells.length||along.peak>vertical.peak+.014){angle=0;loads=vertical.cells}
      else loads=along.cells
    }
  }
  if(!loads.length&&!state.heelRaised)return 0
  state.heelAngle=angle
  const c=Math.cos(angle),s=Math.sin(angle)
  loads.sort((a,b)=>b.gap-a.gap)
  let peak=0
  for(let i=0;i<cloth.points.length;i++){
    const p=cloth.points[i],[x,y,z]=p.rest
    if(y>.997||z>.053)continue
    let d=0
    for(const {v,gap,reach,tier} of loads){
      if(gap<=d)break
      // Greater lift pulls on a longer run of pleats. Limit the slope
      // so the underside of a folded hem cannot invert into its neighbour.
      const r=(((x-v[0])/.112)**2+((y-v[1])/.166)**2+((z-v[2])/.128)**2)/(reach*reach)
      // Only the struck panel takes the direct load. The short flounce
      // drapes over it under its own weight; layers() resolves its stop.
      const force=tier===p.longTier?gap:max(.38*gap,gap-(.012-.006*s))
      if(r<1)d=max(d,force*smooth((1-r)/.86))
    }
    d=max(d*smooth((.997-y)/.099)*smooth((.053-z)/.067),heelLift[i]*decay)
    heelLift[i]=d
    if(d<=.00001)continue
    const dx=-s*front[0]*d,dy=c*d,dz=-s*front[2]*d
    if(moveVertex(p.m,p.i,dx,dy,dz)){
      p.p[0]+=dx;p.p[1]+=dy;p.p[2]+=dz
      peak=max(peak,d);raised=true
    }
  }
  state.heelRaised=raised
  if(raised)for(const {m} of cloth.parts)m.geometry.attributes.position.needsUpdate=true
  return 1000*peak
}

// A fine depth map predicts the pressure and gives the exact solver a
// starting angle. It never decides final clearance. In particular a thin
// trim or the edge of a fast moving finger can pass between grid points.
const R=216,S=1/.003
function envelope(cloth,g,hand){
  g.fill(-1)
  const faces=cloth.faces
  // Each trial arm rotation preserves this coordinate exactly. Retain
  // the two neighbouring bilinear samples even on cell boundaries.
  let lbound=Infinity,rbound=-Infinity
  for(const p of hand.points){
    const x=p.xyz[0]
    lbound=min(lbound,x);rbound=max(rbound,x)
  }
  lbound-=.00301;rbound+=.00301
  for(let i=0;i<faces.length;i++){
    const q=faces[i],a=q[0].xyz,b=q[1].xyz,c=q[2].xyz
    if(max(a[2],b[2],c[2])<0||min(a[0],b[0],c[0])>rbound||max(a[0],b[0],c[0])<lbound)continue
    const x=S*a[0]+R/2,y=S*a[1]+R/2,l=S*b[0]+R/2,h=S*b[1]+R/2,p=S*c[0]+R/2,r=S*c[1]+R/2
    const X=l-x,Y=h-y,U=p-x,V=r-y,det=X*V-Y*U
    if(Math.abs(det)<1e-8)continue
    const lo=max(0,Math.ceil(min(x,l,p))),hi=min(R-1,Math.floor(max(x,l,p)))
    const top=max(0,Math.ceil(min(y,h,r))),end=min(R-1,Math.floor(max(y,h,r)))
    const du=V/det,dv=-Y/det,da=b[2]-a[2],db=c[2]-a[2]
    for(let v=top;v<=end;v++){
      let t=((lo-x)*V-(v-y)*U)/det,s=((v-y)*X-(lo-x)*Y)/det
      for(let k=v*R+lo,last=v*R+hi;k<=last;k++,t+=du,s+=dv){
        if(t>=0&&s>=0&&t+s<=1){
          const z=a[2]+da*t+db*s
          if(z>g[k])g[k]=z
        }
      }
    }
  }
}
function predictor(hand,g,O,angle,field){
  const s=Math.sin(angle),c=Math.cos(angle)
  let need=0,mm=0
  for(const p of hand.points){
    const u=p.xyz[0],y=p.baseV-O[1],z=p.baseD-O[2]
    const v=O[1]+c*y+s*z,d=O[2]+c*z-s*y
    const x=u*S+R/2,h=v*S+R/2,a=Math.floor(x),b=Math.floor(h)
    if(a<0||b<0||a>=R-1||b>=R-1)continue
    const k=b*R+a,t=x-a,l=h-b
    const A=g[k],B=g[k+1],C=g[k+R],D=g[k+R+1]
    const depth=(1-l)*(A+t*(B-A))+l*(C+t*(D-C))
    const q=depth+p.margin-d
    if(q<=0)continue
    need=max(need,q/max(.12,O[1]-v))
    mm=max(mm,q*1000)
    if(field)field.add(u,v,q)
  }
  return {need,mm}
}
// The wrist is a compliant joint. When the edge of the palm lands first,
// the torque of the loaded pads turns it toward the contact surface. Find
// the small rotation that equalises the normal travel of the palm and
// fingers. The arm takes the remaining common translation in reaction().
function palmTorque(arm,map,W){
  const samples=[]
  let peak=0
  for(const [key,verts] of arm.digits){
    let d=-1,x=0,y=0
    for(const p of verts){
      const [u,v,z]=p.xyz,U=u*S+R/2,V=v*S+R/2,i=Math.floor(U),j=Math.floor(V)
      if(i<0||j<0||i>=R-1||j>=R-1)continue
      const k=i+j*R,a=U-i,b=V-j
      const h=(1-b)*((1-a)*map[k]+a*map[k+1])+b*((1-a)*map[k+R]+a*map[k+1+R])
      const depth=h+p.margin-z
      if(depth>d){d=depth;x=W[1]-v;y=u-W[0]}
    }
    if(d<=0)continue
    peak=max(peak,d)
    samples.push({key,x,y,d,w:(key==='Hand'?2.5:1)*smooth(d/.011)})
  }
  if(peak<.009||samples.length<3)return null
  let x=0,y=0,d=0,w=0
  for(const q of samples){x+=q.w*q.x;y+=q.w*q.y;d+=q.w*q.d;w+=q.w}
  x/=w;y/=w;d/=w
  let a=.00072,b=0,c=.00072,u=0,v=0
  for(const q of samples){
    const h=q.x-x,k=q.y-y,t=q.d-d
    a+=q.w*h*h;b+=q.w*h*k;c+=q.w*k*k
    u+=q.w*t*h;v+=q.w*t*k
  }
  const det=a*c-b*b,A=(c*u-b*v)/det,B=(a*v-b*u)/det
  const l=Math.hypot(A,B),angle=.24*Math.tanh(l/.24)*smooth((peak-.009)/.020)
  return l>.0001?{x:A/l,y:B/l,angle,peak,samples}:null
}

// Torques from a loaded cuff must reach the elbow as well as the shoulder.
// Integrate the first moment over the contacting patches in world space.
// Use the inverse bending stiffness of a hanging arm. Once the elbow is
// carrying the hand or the thigh supports it the other contact modes take
// over. The final triangle projection still tests the displaced hand.
function hangingLoad(figure,solution,arm,map,n,blend,base){
  const s=arm.name,P=figure.placed,rig=figure.rig
  const A=s+'UpperArm',B=s+'LowerArm',C=s+'Hand'
  const O=P[A].p,E=P[B].p,W=P[C].p
  const down=dot(sub(O,W),rotate(P.upperChest.q,[0,1,0]))
  const gain=blend*smooth((down-.347)/.051)*smooth((E[1]-W[1]-.103)/.069)
  if(gain<.0001)return false
  const centre=[0,0,0]
  let sum=0,deep=0,contact=0
  for(const p of arm.hand.points){
    const [x,y,z]=p.xyz,a=x*S+R/2,b=y*S+R/2,i=Math.floor(a),j=Math.floor(b)
    if(i<0||j<0||i>=R-1||j>=R-1)continue
    const k=i+j*R,u=a-i,v=b-j
    const h=(1-v)*(map[k]*(1-u)+map[k+1]*u)+v*(map[k+R]*(1-u)+map[k+1+R]*u)
    const depth=h-z-.016
    contact=max(contact,depth+.016)
    if(depth<=0)continue
    const w=depth*depth
    for(let d=0;d<3;d++)centre[d]+=w*p.p[d]
    sum+=w;deep=max(deep,depth)
  }
  if(contact<.0001)return false
  const cp=sum>1e-9?centre.map(x=>x/sum):W
  const roll=unit(sub(E,O))
  const hinge=unit(rig.json.poses.elbow90.bones[B].slice(0,3)).map(x=>-x)
  const outward=rotate(P[A].q,hinge)
  const j0=cross(sub(cp,O),n),j1=cross(sub(cp,E),n)
  const h=max(0,dot(outward,j1)),t=dot(roll,j0)
  const k=11,r=8
  const strain=gain*deep*smooth(deep/.014)/(.015+dot(j0,j0)+k*h*h+r*t*t)
  const straighten=min(max(0,size(solution.turn[B])-5),16*Math.tanh(strain*h*k*RAD/16))
  const swivel=15*Math.tanh(strain*t*r*RAD/15)
  // With the wrist bearing against the skirt, the arm is free to
  // swivel about the shoulder-to-wrist line. Only the component of
  // gravity tangent to this circle can lower the elbow. Keep the wrist
  // centre fixed and counter-roll the palm to allow surface friction.
  const axis=unit(sub(W,O)),g=[0,-1,0],e=sub(E,O)
  const torque=dot(axis,cross(e,g))
  const lift=dot(e,g)-dot(e,axis)*dot(g,axis)
  const grip=gain*smooth(contact/.023)
  // Solve the equilibrium by bracketing, including a near-straight
  // elbow. A fixed-point iteration may flip on opposite torques.
  const sign=Math.sign(torque)
  let lo=0,hi=.826
  for(let i=0;i<14;i++){
    const x=(lo+hi)/2
    const a=Math.abs(torque)*Math.cos(x)-max(0,lift)*Math.sin(x)
    if(x<.826*Math.tanh(grip*a/.0115))lo=x
    else hi=x
  }
  const phi=sign*lo
  if(straighten+Math.abs(swivel)+Math.abs(phi)*RAD<.01)return false
  base[A]=solution.turn[A];base[B]=solution.turn[B]
  const q=around(rotate(undo(P[A].q),axis),phi*RAD)
  solution.turn[A]=mul(mul(base[A],q),around(rig.rest[B],swivel))
  solution.turn[B]=mul(around(hinge,straighten),base[B])
  if(Math.abs(phi)>.0001){
    base[C]=solution.turn[C]
    solution.turn[C]=mul(around(rotate(undo(P[B].q),axis),-phi*RAD*.65),base[C])
  }
  return true
}
export function wristContact(figure,solution,dt=0){
  const base={}
  const state=cache.get(figure),P=figure.placed,H=P.hips,inv=undo(H.q)
  if(!state)return
  const report=figure.motion.wristLoad={}
  let changed=false,loaded=false
  for(const arm of state.arms){
    const {name,sign,hand}=arm
    const key=name+'Hand',local=n=>rotate(inv,sub(P[name+n].p,H.p))
    const wrist=local('Hand'),knuckle=local('MiddleProximal')
    const x=sign*(.38*wrist[0]+.62*knuckle[0]),z=.38*wrist[2]+.62*knuckle[2]
    const side=smooth((x-.054)/.046)*smooth((.302-x)/.052)
    const inReach=side*smooth((.234-wrist[1])/.07)*smooth((wrist[1]+.154)/.08)*smooth((.206-Math.abs(z))/.059)
    // As the thigh takes the hand, roll off the waist torque over
    // the length of the palm. Both contact charts share the same wrist.
    const free=1-smooth((local('LowerLeg')[2]-.07)/.19)*smooth((z-.042)/.11)
    if(inReach*free<=0)continue
    const h=unit(rotate(H.q,[-z*1.25,0,sign*x]))
    const n=unit(rotate(H.q,[sign*x,0,z*1.25]))
    const v=unit(cross(h,n)),r=sub(P[key].p,H.p)
    if(!loaded){read(state.cloth);loaded=true}
    project(state.cloth,H.p,h,v,n,false)
    read(hand);project(hand,H.p,h,v,n)
    envelope(state.cloth,state.map,hand)
    if(hangingLoad(figure,solution,arm,state.map,n,inReach*free,base)){
      if(!changed)figure.finalPose={...figure.finalPose,bones:{...figure.finalPose.bones}}
      changed=true
    }
    const torque=palmTorque(arm,state.map,[dot(r,h),dot(r,v)])
    if(!torque)continue
    const k=.88
    const angle=torque.angle*RAD*free*inReach*.56*Math.hypot(torque.x,k*torque.y)
    if(angle<.01)continue
    const axis=h.map((val,j)=>val*torque.x+v[j]*k*torque.y)
    const q=around(rotate(undo(P[name+'LowerArm'].q),axis),angle)
    const incoming=solution.turn[key]
    base[key]??=incoming
    solution.turn[key]=stopHand(figure.rig,key,mul(q,incoming),incoming)
    if(!changed)figure.finalPose={...figure.finalPose,bones:{...figure.finalPose.bones}}
    figure.finalPose.bones[key]=solution.turn[key]
    // Fingertips loading before the heel of the hand apply a flexion
    // moment at the wrist. Share it at the knuckles in proportion to
    // each pad's load. A passing cuff or a lone finger exerts no grip.
    const palm=torque.samples.find(q=>q.key==='Hand')
    const pads=torque.samples.filter(q=>q.key!=='Hand'&&q.key!=='Thumb')
    if(palm&&pads.length>=2){
      const normal=rotate(undo(P[key].q),n)
      const leverage=free*inReach*smooth((palm.d-.004)/.022)*smooth((sign*normal[0]-.42)/.43)
      const load=max(0,torque.peak-palm.d)
      const bend=leverage*.102*Math.tanh(load/.024)
      if(bend>.00001){
        solution.turn[key]=stopHand(figure.rig,key,mul(solution.turn[key],around([0,0,1],-sign*bend*RAD)),incoming)
        figure.finalPose.bones[key]=solution.turn[key]
        for(const pad of pads){
          const digit=name+pad.key+'Proximal'
          const contact=smooth(pad.d/.020)
          const finger=contact*min(.18,1.28*bend+leverage*.21*max(0,pad.d-palm.d)/.057)
          const q=around([0,0,1],sign*finger*RAD)
          base[digit]=solution.turn[digit]
          solution.turn[digit]=stopHand(figure.rig,digit,mul(q,solution.turn[digit]),solution.turn[digit])
          figure.finalPose.bones[digit]=solution.turn[digit]
        }
      }
    }
    const ix=Math.round(dot(r,h)*S+R/2),iy=Math.round(dot(r,v)*S+R/2)
    const rim=state.map[iy*R+ix]+.042-dot(r,n)
    const weight=free*inReach*smooth((rim-.002)/.016)*smooth((torque.peak-.012)/.016)
    report[name]={angle,weight,out:rotate(undo(P[key].q),n)}
    changed=true
  }
  // A rolling contact moves from the wrist to individual pads. A
  // disappearing contact sample must release torque, not instantaneously
  // add its full opposite to the next frame. Dampen only the additional
  // joint deflection. The arm / cloth separation below is still exact.
  const prior=dt>0&&figure.motion.padTurns
  if(prior||changed){
    const I=[0,0,0,1],response={}
    if(!changed)figure.finalPose={...figure.finalPose,bones:{...figure.finalPose.bones}}
    for(const key of new Set([...Object.keys(base),...Object.keys(prior||{})])){
      const free=base[key]||solution.turn[key]
      const target=base[key]?mul(undo(free),solution.turn[key]):I
      const start=prior?.[key]||I
      const turn=size(mul(undo(start),target))
      const strength=dt>0&&turn>.00001?min(1,78*dt/turn,max(1-Math.exp(-dt/.055),12*dt/turn)):1
      const delta=strength===1?target:slerp(start,target,strength)
      if(delta!==I)response[key]=delta
      solution.turn[key]=figure.finalPose.bones[key]=stopHand(figure.rig,key,mul(free,delta),free)
    }
    figure.motion.padTurns=Object.keys(response).length?response:null
    changed=true
  }else figure.motion.padTurns=null
  if(changed){
    reskinArms(figure,solution)
    figure.motion.capsules=colliders(figure.rig,figure.placed)
  }
}

// The chart's horizontal coordinate is the axis of rotation through the
// humeral head. Only nonzero normal impulses turn the arm. Wrist pose,
// phalange angles and both link lengths remain those of the input.
const tolerance=.000012
function contactGap(a,cloth,torso,knees,candidates,d){
  // Pressure starts at the full loft. Against the skirt the soft skin
  // pad and gathered fabric can compress. The sewn cord retains its core.
  const contact=a[0].center?a.margin:.6*a.margin
  let gap=cloth.grid.required(a,contact,d)
  if(torso&&!a[0].m.name.startsWith('jacket'))gap=torso.required(a,a.margin+.0016,gap)
  // At the free edge of the skirt a finger can touch the stocking
  // directly. Only react to near or intersecting triangles. Projecting
  // every knee in front of a passing wrist would lift the whole arm.
  if(knees&&knees.overlaps(a,a.margin+.0005,gap)){
    candidates.length=0
    knees.collect(a,a.margin+.0005,candidates)
    for(const b of candidates){
      const t=projectedGap(a,b,a.margin+.0005,gap)
      if(t>gap&&projectedGap(b,a,a.margin+.0005)>0)gap=t
    }
  }
  return gap
}
// A single triangle that is still in contact proves a trial step
// blocked. Try the last limiting triangle first. A clear result always
// checks the whole hand, including the seam, cuff and fingertips.
function blockedBy(a,O,s,c,cloth,torso,knees,candidates){
  for(let i=0;i<3;i++){
    const p=a[i],v=p.center||p,y=v.baseV-O[1],z=v.baseD-O[2]
    p.xyz[1]=O[1]+c*y+s*z
    p.xyz[2]=O[2]+c*z-s*y
    if(p.center){p.xyz[0]=v.xyz[0]+p.x;p.xyz[1]+=p.y}
  }
  box(a)
  const lever=max(.12,O[1]-(a.v+a.V)*.5)
  return contactGap(a,cloth,torso,knees,candidates,0)/lever>tolerance
}
function reaction(hand,cloth,O,angle,torso,knees,witness=null){
  const s=Math.sin(angle),c=Math.cos(angle),candidates=[]
  if(witness&&blockedBy(witness,O,s,c,cloth,torso,knees,candidates))return {need:Infinity,witness}
  for(const v of hand.points){
    const y=v.baseV-O[1],z=v.baseD-O[2]
    v.xyz[1]=O[1]+c*y+s*z
    v.xyz[2]=O[2]+c*z-s*y
  }
  if(hand.piping)for(const p of hand.piping){
    const q=p.center.xyz
    p.xyz[0]=q[0]+p.x;p.xyz[1]=q[1]+p.y;p.xyz[2]=q[2]
  }
  let need=0,mm=0,limiter=null
  for(const a of hand.faces){
    box(a)
    const lever=max(.12,O[1]-(a.v+a.V)*.5)
    const d=need*lever
    const gap=contactGap(a,cloth,torso,knees,candidates,d)
    if(gap<=d||gap<1e-6)continue
    need=max(need,gap/lever)
    mm=max(mm,gap)
    limiter=a
    if(witness&&need>tolerance)break
  }
  return {need,mm:1000*mm,witness:limiter}
}

// Pressure samples in a 5 mm material neighbourhood. The compact kernel
// spreads the load across connected folds. The two sides and the lap have
// separate fields. Both tiers move together through their thickness.
class Pressure{
  constructor(){this.cells=new Map()}
  add(u,v,d){
    const k=Math.round(u*200)+256*Math.round(v*200)
    const prev=this.cells.get(k)
    if(!prev||prev.d<d)this.cells.set(k,{u,v,d})
  }
  spread(cloth){
    const a=cloth.points
    for(let i=0;i<a.length;i++)a[i].force=0
    if(!this.cells.size)return
    const loads=[...this.cells.values()].sort((a,b)=>b.d-a.d)
    // A fingertip loads its own fold first. A flat palm naturally spans
    // several adjacent cells and develops a larger contact patch.
    // The double waist facing is short and backed. Down at the
    // hem a deeper indentation transmits tension across the return.
    // Keep the pressure falloff wider than the free travel there.
    const radius=.051
    const bins=new Map()
    for(const l of loads){
      const a=Math.floor(l.u/radius),b=Math.floor(l.v/radius)
      for(let j=b-1;j<=b+1;j++)for(let i=a-1;i<=a+1;i++){
        const k=i+64*j
        if(!bins.has(k))bins.set(k,[])
        bins.get(k).push(l)
      }
    }
    for(const pt of a){
      const [x,y,z]=pt.xyz
      if(z<.015)continue
      const near=bins.get(Math.floor(x/radius)+64*Math.floor(y/radius))
      if(!near)continue
      const h=pt.rest[1],free=smooth((.943-h)/.152)
      const patch=.019+.032*smooth((.868-h)/.09)
      let t=0
      for(const l of near){
        if(l.d<=t)break
        const d=(x-l.u)**2+(y-l.v)**2
        if(d<patch*patch)t=max(t,l.d*smooth((1-d/(patch*patch))/.91))
      }
      const slack=(.009+.020*free)*smooth((1.015-h)/.067)
      pt.force=min(slack,t)*smooth((z-.015)/.060)
    }
  }
}

// The backing is the actual inner garment, hip, thigh and stocking. An
// affine displacement along the chart normal preserves projected overlap.
// Limit each triangle by its remaining free travel, not by a hip radius.
function supported(q,body,limit){
  if(limit<=0||separated(q,body,limit+.001))return limit
  if(body.l)return supported(q,body.r,supported(q,body.l,limit))
  for(const b of leafFaces(body)){
    if(separated(q,b,limit+.001))continue
    const d=projectedGap(q,b,limit+.001)
    if(d)limit=max(0,limit-d)
    if(limit===0)break
  }
  return limit
}

// A single pressure field across all thicknesses gives coincident seam
// vertices identical travel. Bound the gradient of its free-travel limit
// so that support at one inner vertex also supports neighbouring pleats.
const G=96,step=.008
function constrain(state){
  const {field:g,work:q,cloth}=state
  g.fill(.03)
  for(const v of cloth.points){
    if(v.demand<.00001)continue
    const x=v.xyz[0]/step+G/2,y=v.xyz[1]/step+G/2
    const u=Math.floor(x),t=Math.floor(y)
    if(u<2||u>=G-3||t<2||t>=G-3){v.demand=0;continue}
    const k=v.cell=u+t*G
    v.fx=x-u;v.fy=y-t
    if(v.free<.03){
      g[k]=min(g[k],v.free);g[k+1]=min(g[k+1],v.free)
      g[k+G]=min(g[k+G],v.free);g[k+1+G]=min(g[k+1+G],v.free)
    }
  }
  const d=.45*step,e=d*1.4142
  for(let i=G+1;i<g.length-G-1;i++)
    g[i]=min(g[i],g[i-1]+d,g[i-G]+d,g[i-G-1]+e,g[i-G+1]+e)
  for(let i=g.length-G-2;i>G;i--)
    g[i]=min(g[i],g[i+1]+d,g[i+G]+d,g[i+G+1]+e,g[i+G-1]+e)
  for(let i=G;i<g.length-G;i++)q[i]=min(g[i],(g[i]*4+g[i+1]+g[i-1]+g[i-G]+g[i+G])*.125)
  for(const v of cloth.points)if(v.demand>=.00001){
    const i=v.cell,x=v.fx,y=v.fy
    const flat=(1-y)*(q[i]+x*(q[i+1]-q[i]))+y*(q[i+G]+x*(q[i+G+1]-q[i+G]))
    // The outside of a fold may take up its own thickness before the
    // fabric inside touches the supporting leg.
    v.free=min(v.free,flat+min(.003,max(0,v.demand-flat)*.8)*smooth((.941-v.rest[1])/.06))
  }
  for(const row of state.welded){
    let d=Infinity
    for(const item of row)d=min(d,item.free,item.demand)
    for(const item of row)item.free=d
  }
}
function boundTravel(state){
  const {cloth,body}=state
  for(const a of cloth.faces){
    const val=max(a[0].demand,a[1].demand,a[2].demand)
    if(val<.00001)continue
    box(a)
    const room=supported(a,body.tree,val)
    if(room>=val)continue
    for(let k=0;k<3;k++)a[k].free=min(a[k].free,room)
  }
  constrain(state)
}
// Clamp both layers before moving either one. Unlike a height field, this
// test includes the interiors of the long lining triangles, the skirt
// facing, the stocking trim and the rapidly rotating thigh underneath.
function boundLap(state,origin,parts){
  const {cloth,body}=state
  read(cloth)
  const center=[origin[0],origin[1],origin[2]+.144]
  const h=[1,0,0],v=[0,0,1],normal=[0,1,0]
  project(body,center,h,v,normal)
  project(cloth,center,h,v,normal,false)
  for(const {m,points} of cloth.parts){
    const press=parts.find(p=>p.m===m)?.press
    for(const pt of points){
      pt.demand=press?.[pt.i]??0
      pt.free=Infinity
    }
  }
  boundTravel(state)
  for(const {m,points} of cloth.parts){
    const press=parts.find(p=>p.m===m)?.press
    if(press)for(const pt of points)press[pt.i]=min(pt.free,pt.demand)
  }
}
function compress(state,arm,n,dt){
  const {cloth}=state,fade=dt>0?Math.exp(-dt*19):0
  for(let i=0;i<cloth.points.length;i++){
    const pt=cloth.points[i]
    pt.demand=max(pt.force,arm.memory[i]*fade)
    pt.free=Infinity
  }
  boundTravel(state)
  let compression=0
  for(let i=0;i<cloth.points.length;i++){
    const v=cloth.points[i]
    arm.freeSurface[i]=v.xyz[2]
    const d=arm.memory[i]=min(v.free,v.demand)
    if(d<.00001)continue
    const x=-n[0]*d,y=-n[1]*d,z=-n[2]*d
    if(!moveVertex(v.m,v.i,x,y,z))continue
    v.p[0]+=x;v.p[1]+=y;v.p[2]+=z
    v.xyz[2]-=d
    compression=max(d,compression)
  }
  if(compression){
    for(const {m} of cloth.parts)m.geometry.attributes.position.needsUpdate=true
  }
  arm.loaded=compression>.00001
  return compression
}

export function bindWaist(figure){cache.set(figure,prepare(figure))}
export function restoreClothNormals(figure){
  const s=cache.get(figure)
  if(!s?.shaded)return
  for(const {normal,raw,m} of s.shading){
    normal.array.set(raw);normal.needsUpdate=true
    const depth=m.geometry.attributes.clothLoad
    if(depth){depth.array.fill(0);depth.needsUpdate=true}
  }
  s.shaded=false
}
// A facing, stiff pleat or the leg can return some of the travel.
// Measure actual inward movement on the finished surface in its own
// load direction, so light and the inspector see the same displacement.
function measuredPress(arm,cloth){
  const {memory,freeSurface}=arm
  let peak=0
  for(let i=0;i<memory.length;i++){
    if(memory[i]<1e-5)continue
    const v=cloth.points[i]
    const d=min(memory[i],freeSurface[i]-v.xyz[2])
    if(d<=0)continue
    peak=max(peak,d)
    const load=v.m.geometry.attributes.clothLoad
    if(load)load.array[v.i]=max(load.array[v.i],d)
  }
  for(const {m} of cloth.parts){
    const load=m.geometry.attributes.clothLoad
    if(load)load.needsUpdate=true
  }
  return 1000*peak
}
export function waistContact(figure,solution,dt,finish){
  let state=cache.get(figure)
  if(!state){state=prepare(figure);cache.set(figure,state)}
  const {body,cloth,arms,coat}=state,H=figure.placed.hips,inv=undo(H.q)
  let P=figure.placed
  const report=figure.motion.waist={},incoming=P
  for(const part of state.shading)part.base.set(part.p.array)
  const local=n=>rotate(inv,sub(P[n].p,H.p))
  let changed=false,readCloth=false,readBody=false
  if(state.heelRaised||max(P.leftFoot.p[1],P.rightFoot.p[1])>H.p[1]-.42){
    read(cloth);readCloth=true
    figure.motion.heelLift=hemSupport(state,P,dt)
  }else figure.motion.heelLift=0
  // A raised leg changes the unloaded surface and the resting elbow.
  // Fit each palm first, so the oblique pass cannot press the skirt a
  // second time at the wrist's free (possibly buried) location.
  const seated=max(...['left','right'].map(s=>local(s+'LowerLeg')[2]))>.07
  if(seated){
    read(body);readBody=true
    finish(parts=>boundLap(state,H.p,parts))
    P=figure.placed
    readCloth=false
  }
  const loads=[]
  for(const arm of arms){
    const {sign,name,hand}=arm
    const wrist=local(name+'Hand'),knuckle=local(name+'MiddleProximal')
    const shoulder=name+'UpperArm',parent=name+'Shoulder'
    const x=sign*(.38*wrist[0]+.62*knuckle[0]),z=.38*wrist[2]+.62*knuckle[2]
    const knee=local(name+'LowerLeg')
    const high=smooth((knee[2]-.070)/.19)
    // Follow the rounded edge of a raised thigh. The side of the hem
    // reacts laterally even when the other hand still rests on the lap.
    const free=rotate(inv,sub(incoming[name+'Hand'].p,H.p))
    // A rising thigh can pass beside a retracting arm. As the wrist
    // unloads, the outside of the fold takes that contact laterally.
    const withdrawal=smooth((.143-free[2])/.078)*smooth((.055-free[1])/.058)
    const outer=smooth((sign*(free[0]-knee[0])+.012)/.052)
    const edge=high*outer*smooth((knee[1]+.155)/.155)*withdrawal
    const flank=max(edge,high*smooth((x-sign*knee[0]-.048)/.092)*smooth((z-.036)/.077))
    // As the wrist rolls up the front of the jacket, its two possible
    // supports have different normals. Blend from the raised knee toward
    // the waist through a cuff-width band in the pelvis frame.
    const onCoat=smooth((wrist[1]-.008)/.081)*smooth((.217-wrist[2])/.093)
    const lap=high*smooth((z-.082)/.070)*(1-flank)*(1-onCoat)
    const reach=.345+.15*high
    if(wrist[1]>reach||wrist[1]<-.34||x<.018||x>.35||Math.abs(z)>reach){
      if(arm.loaded){arm.memory.fill(0);arm.loaded=false}
      continue
    }
    if(!readCloth){read(cloth);readCloth=true}
    const ahead=z*1.25*(1-.68*flank-.18*edge)
    let h=unit(rotate(H.q,[-ahead,0,sign*max(.045,x)]))
    const up=.22*lap+.58*smooth((lap-.72)/.28)
    let n=unit(rotate(H.q,[sign*max(.045,x),up,ahead]))
    // On the top of a raised thigh the load is vertical, even on a
    // tilted pelvis. Use the same normal for the reaction and the arm
    // lever from the shoulder to the hand. A radial chart can rotate a
    // fingertip sideways into the next fold before clearing the first.
    const slot=sign>0?0:1,target=figure.motion.palmTargets?.[slot]
    // The thigh still carries the hand while it slips across one
    // palm width. A narrow cutoff flips the shoulder lever mid-slide.
    const residual=target?Math.hypot(...sub(P[name+'Hand'].p,target)):Infinity
    const normalLoad=smooth((lap-.80)/.20)*smooth(((figure.motion.palmWeights?.[slot]||0)-.81)/.18)*
      smooth((.070-residual)/.054)*smooth((knee[1]+.13)/.14)
    if(normalLoad>0){
      const r=sub(P[name+'MiddleProximal'].p,P[shoulder].p)
      const arm=cross(r,[0,1,0])
      const t=normalLoad*smooth((Math.hypot(...arm)-.048)/.068)
      const axis=unit(arm)
      n=unit(n.map((p,i)=>p*(1-t)+(i===1?t:0)))
      const blend=h.map((p,i)=>p*(1-t)+axis[i]*t)
      h=unit(cross(n,cross(blend,n)))
    }
    const v=unit(cross(h,n))
    const o=sub(P[shoulder].p,H.p),O=[dot(o,h),dot(o,v),dot(o,n)]
    if(lap>.999){
      if(arm.loaded){arm.memory.fill(0);arm.loaded=false}
      loads.push({name,hand,shoulder,parent,trial:{need:0,mm:0},press:0,O,h,v,n,onLap:true})
      continue
    }
    read(hand)
    project(hand,H.p,h,v,n);project(cloth,H.p,h,v,n,false)
    envelope(cloth,state.map,hand)
    const trial=predictor(hand,state.map,O,0)
    if(!trial.need&&!arm.loaded){
      loads.push({name,hand,shoulder,parent,trial,press:0,O,h,v,n})
      continue
    }
    if(!readBody){read(body);readBody=true}
    project(body,H.p,h,v,n)
    // Predict the pressure footprint after taking up travel beyond the
    // available slack. Solve the residual contact against the deformed
    // triangles, which may still be supported by the leg.
    const field=new Pressure()
    const estimate=max(0,trial.need-.012/max(.20,O[1]-wrist[1]))
    predictor(hand,state.map,O,estimate,field)
    field.spread(cloth)
    const press=compress(state,arm,n,dt)
    loads.push({name,hand,shoulder,parent,trial,press,O,h,v,n})
  }
  if(!readBody)read(body)
  if(!seated)finish(parts=>boundLap(state,H.p,parts))
  else if(loads.some(a=>a.press)){
    foldedLayers(figure,0,true)
    finishLining(figure,true)
  }
  read(cloth)
  figure.motion.hipSupportMm=supportFacing(state,H,P)
  figure.motion.floorClothMm=floorCloth(cloth,H,figure.motion.soles?.groundShift)
  // The lining and floor can load the return after the two tiers have
  // separated. Close it again before testing the arm against the skirt.
  // Do not advance the previous frame's spring memory twice.
  if((figure.motion.hipSupportMm||figure.motion.floorClothMm)&&pleats(figure,0,null,true))read(cloth)
  // A thigh can squeeze the lining against a pleat even with both hands
  // away from the lap. Recheck the displaced lining before releasing it.
  // A steep fold can shorten the motion normal to the lining even
  // when neither the hand nor the backing reached it. The first pass
  // allows 0.66 mm for that loss. Refit once it reaches that allowance.
  const folded=figure.motion.layers?.lining?.saturated
  if(folded||figure.motion.lapCompression||figure.motion.hipSupportMm&&figure.motion.layers?.lining?.changed){
    let push=figure.motion.hipSupportMm
    for(let pass=0;pass<3;pass++){
      const closed=finishLining(figure,true)
      if(!closed&&push<.65)break
      if(closed)read(cloth)
      push=supportFacing(state,H,P)
      figure.motion.hipSupportMm=max(figure.motion.hipSupportMm,push)
      if(!push)break
      if(pleats(figure,0,null,true))read(cloth)
    }
  }
  // The leg acts on two tiers with different triangle lengths. Transfer
  // any remaining load back through the outer flounce, then test the
  // hand on this final surface. Do not integrate inertia a second time.
  if(figure.motion.hipSupportMm||figure.motion.floorClothMm){
    const upper=layers(figure,0,true,true)
    if(upper){pleats(figure,0,upper,true);read(cloth)}
  }
  figure.motion.lapCompression=measureLap(figure,cloth)
  if(figure.motion.heelLift||figure.motion.floorClothMm||figure.motion.lapCompression||loads.some(a=>a.press>0)){
    for(const part of state.shading)shade(part,.76)
    state.shaded=true
  }
  if(!loads.length)return
  for(const {name,hand,shoulder,parent,trial,press,O,h,v,n,onLap} of loads){
    if(onLap||figure.placed!==P){
      read(hand)
      project(hand,H.p,h,v,n)
    }
    project(cloth,H.p,h,v,n,false)
    let minU=Infinity,maxU=-Infinity
    for(const p of hand.points){minU=min(minU,p.xyz[0]);maxU=max(maxU,p.xyz[0])}
    if(hand.piping){minU-=CUFF_EDGE.radius;maxU+=CUFF_EDGE.radius}
    cloth.grid.build(minU,maxU)
    const measured=press?measuredPress(arms[name==='left'?0:1],cloth):0
    let angle=0
    // A raster sample can be a whole pleat above a fingertip. Start at
    // zero and take only the reaction from the displaced triangles.
    let torso
    if(!onLap&&local(name+'Hand')[1]>.029&&n[1]<.56){
      read(coat)
      project(coat,H.p,h,v,n,false)
      torso=coat.grid.build(minU,maxU)
    }
    let knees
    // A hand leaving the hem can still brush the trim or thigh above
    // the knee. Cull by distance to the entire femur, then test the
    // actual surface, including the trim, in the same contact chart.
    if(state.backing.legSurface&&['left','right'].some(s=>{
      const a=P[s+'UpperLeg'].p,axis=sub(P[s+'LowerLeg'].p,a)
      const rel=sub(P[name+'Hand'].p,a)
      const t=max(0,min(1,dot(rel,axis)/dot(axis,axis)))
      return Math.hypot(...rel.map((x,i)=>x-t*axis[i]))<.342
    })){
      knees=state.backing.legSurface
      project(body,H.p,h,v,n,false)
      knees.fit();knees.depthRange(minU,maxU)
    }
    let hit=reaction(hand,cloth,O,0,torso,knees)
    // A contact on the edge of a fold can slip off before the normal
    // travel reaches the full height of that fold. Bracket separation
    // on the displaced geometry and keep the first contact on release.
    let blocked=0,witness=null
    for(let step=0;step<26&&hit.need>tolerance&&angle<.80;step++){
      blocked=angle;witness=hit.witness
      // At grazing incidence a fingertip can move almost parallel to a
      // raised lace edge. Once the regular iterations stall, bracket
      // clearance with an expanding step and bisect back to contact.
      const advance=step<14?0:min(.025,.0006*2**(step-14))
      angle=min(.80,angle+max(advance,hit.need*.985))
      hit=reaction(hand,cloth,O,angle,torso,knees)
    }
    if(hit.need<=tolerance)for(let k=0;k<9&&angle-blocked>.00045;k++){
      const next=(blocked+angle)*.5
      const test=reaction(hand,cloth,O,next,torso,knees,witness)
      if(test.need>tolerance){blocked=next;witness=test.witness}
      else{angle=next;hit=test}
    }
    report[name]={demand:trial.mm,applied:1000*press,press:measured,reaction:angle*RAD,remaining:hit.mm}
    if(!angle)continue
    const axis=rotate(undo(P[parent].q),h)
    const pre=solution.turn[shoulder]
    solution.turn[shoulder]=mul(around(axis,angle*RAD),pre)
    // Contact with a taut patch produces a shoulder impulse after the
    // soft solve. Carry its elastic rotation into the next substep, or the
    // pressure vanishes instantly when the blocking triangle changes.
    const history=figure.motion.palmTurns
    if(history?.[shoulder]){
      const response=mul(undo(pre),solution.turn[shoulder])
      history[shoulder]=unit(mul(history[shoulder],response))
    }
    if(!changed)figure.finalPose={...figure.finalPose,bones:{...figure.finalPose.bones}}
    figure.finalPose.bones[parent]=solution.turn[parent]
    figure.finalPose.bones[shoulder]=solution.turn[shoulder]
    changed=true
  }
  if(changed){
    reskinArms(figure,solution)
    figure.motion.capsules=colliders(figure.rig,figure.placed)
  }
}
