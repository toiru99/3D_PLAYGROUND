// Correct the contact patch in the frame shared by the loaded thigh and
// calf. The rig's press helpers move the backs of the legs toward the
// bones. Without lateral flow a deep bend loses a third of the calf.
import {dot,cross,unit,add,sub,rotate} from './rules.js'
import {moveVertex,readVertices,shade} from './materialFrame.js'
const cache=new WeakMap()
const smooth=t=>t<0?0:t>1?1:t*t*(3-2*t)
const cap=t=>Math.max(0,1-t*t)**2
const sides=['left','right']
function create(figure){
  const parts=[]
  for(const m of figure.outfit.scene.children){
    if(!m.isSkinnedMesh||!/^(stockings|skin_shapes|leg_lace|leg_ribbons)(_mesh)?$/.test(m.name))continue
    const g=m.geometry.attributes,p=g.position,points=[]
    const knee=figure.rig.at.leftLowerLeg.pos
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),t=knee[1]-p.getY(i)
      if(t<-.344||t>.324)continue
      const side=+(x<0),sign=side?-1:1
      const band=cap((t-.116)/.151)*smooth(t/.060)
      const roll=cap((t-.052)/.070)*smooth(t/.038)
      const lateral=x-sign*(knee[0]+.010*smooth(t/.101))
      const thigh=smooth((-t-.029)/.042)*smooth((t+.256)/.093)
      const across=x-sign*(knee[0]+.013*smooth(-t/.190))
      points.push({i,t,side,p:[0,0,0],lateral,band,roll,thigh,across})
    }
    if(!points.length)continue
    const part={m,points,p,base:new Float32Array(p.array.length)}
    if(m.name.startsWith('stockings')){
      part.normal=g.normal
      part.raw=new Float32Array(p.array.length)
      part.prev=new Float32Array(p.array.length)
      part.next=new Float32Array(p.array.length)
    }
    parts.push(part)
  }
  return {parts,changed:false}
}
export function bindCalves(figure){cache.set(figure,create(figure))}
export function restoreCalves(figure){
  const s=cache.get(figure)
  if(!s?.changed)return
  for(const {p,base,normal,raw} of s.parts){
    p.array.set(base)
    p.needsUpdate=true
    if(normal){normal.array.set(raw);normal.needsUpdate=true}
  }
  s.changed=false
}
function frame(figure,side){
  const {placed:P,rig}=figure
  const knee=P[side+'LowerLeg'].p,thigh=P[side+'UpperLeg']
  const down=unit(sub(P[side+'Foot'].p,knee))
  const flex=Math.acos(Math.max(-1,Math.min(1,dot(down,unit(rotate(thigh.q,rig.rest[side+'Foot']))))))*180/Math.PI
  if(flex<38)return null
  const up=unit(sub(thigh.p,knee)),D=unit(add(up,down)),N=unit(sub(up,down))
  const X=unit(cross(D,N)),F=unit(cross(down,X))
  const press=P[side+'LowerLegPress']
  const load=press?Math.min(1,Math.hypot(...sub(press.p,knee))/.337):0
  const quad=P[side+'UpperLegPress']
  const pressure=quad?Math.min(1,Math.hypot(...sub(quad.p,knee))/.301):0
  const tissue=.19*smooth((flex-63)/53)+.81*pressure
  const A=unit(cross(X,up))
  const weight=load*smooth((N[1]-.32)/.56)*smooth((flex-124)/18)
  return {knee,D,N,X,F,A,tissue,load,weight,active:smooth((flex-92)/22),bend:smooth((flex-38)/58),flex}
}
export function calfContact(figure){
  const frames=sides.map(side=>frame(figure,side))
  if(!frames[0]&&!frames[1])return
  let state=cache.get(figure)
  if(!state){state=create(figure);cache.set(figure,state)}
  for(const part of state.parts){
    const {m,points,p,base}=part
    base.set(p.array)
    readVertices(m,points)
    for(const {i,t,side,p:world,lateral,band,roll,thigh,across} of points){
      const frame=frames[side]
      if(!frame)continue
      const {knee,D,N,X,F,A,tissue,load,active,bend,weight}=frame
      const r=sub(world,knee),axial=dot(D,r),h=dot(N,r)
      // Share the pressure between both soft surfaces. The posterior
      // crease is a continuous strip, so the gap tapers to zero there.
      const calf=t>0,sign=calf?-1:1
      // The belly of the calf can widen under compression. The Achilles
      // tendon should not balloon when the top of the shin is squeezed.
      const flex=load*band*(1-.88*load*smooth((t-.112)/.131))
      // Settle the back of the loaded thigh over the calf. Normal load
      // vanishes on a vertical or inverted leg. Both soft surfaces retain
      // the same unilateral stop even in the deepest part of a fold.
      const settle=weight*cap((axial-.233)/.120)*smooth((.315-axial)/.05)
      const arch=.006*load*cap((axial-.118)/.158)
      const plane=arch-.0062*settle*smooth((axial-.171)/.073)
      const contact=active*smooth((axial-.008)/.025)*smooth((.326-axial)/.035)
      const margin=.00040*smooth(Math.abs(t)/.026)
      const front=calf?(.015*flex+.0028*roll*bend)*smooth((.002-h)/.037):0
      const slide=calf?(arch+.004*roll*bend+.0032*settle)*smooth((.04+h)/.040)*smooth(t/.033):
        -.020*settle*smooth((.101-h)/.064)
      // The same fold also compresses the hamstrings. Redistribute the
      // loaded band in the femoral frame, keeping the patella and the
      // narrow medial gap clear. Use the same field on trim and fabric.
      const spread=tissue*thigh
      const upper=.0065*spread*smooth((dot(A,r)+.017)/.058)
      const outer=smooth((.016+(side?-1:1)*across)/.035)
      const lateralFlow=((.13-.025*cap((t-.108)/.125))*flex+.040*roll*bend)*lateral+spread*(.065+.065*outer)*across
      const gap=sign*(h+slide+front*dot(F,N)+upper*dot(A,N)+lateralFlow*dot(X,N)-plane)-margin
      // A rounded unilateral limit keeps velocity continuous at first touch.
      const amount=gap>=.005?0:gap<-.005?-gap:(.005-gap)**2/.020
      const move=slide+sign*amount*contact
      if(Math.abs(move)+Math.abs(lateralFlow)+Math.abs(front)+upper<1e-7)continue
      moveVertex(m,i,move*N[0]+front*F[0]+upper*A[0]+lateralFlow*X[0],
        move*N[1]+front*F[1]+upper*A[1]+lateralFlow*X[1],
        move*N[2]+front*F[2]+upper*A[2]+lateralFlow*X[2])
    }
    if(part.normal)shade(part)
    p.needsUpdate=true
  }
  state.changed=true
}
