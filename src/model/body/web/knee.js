// A small pose-space corrective in the bind coordinates shared by the skin
// and stockings. Two smooth fields are evaluated once per vertex. A single
// scalar per leg then follows the actual amount of bending, never the pose ID.
import {dot,rotate,undo,mul,unit} from './rules.js'

const cache=new WeakMap()
function field(x,y,z,k){
  const bell=t=>Math.exp(-t*t)
  const edge=Math.max(0,1-(y/.114)**2)
  const cap=edge*edge*bell((y+.005)/.073)
  const width=x+.0015*Math.tanh(y/.035)
  // A fuller rounded condyle in extension, with lateral expansion under
  // load. Retain room at the inner knee and the authored rear skin fold.
  const lateral=width*cap*(.035+.035*k)*(.86+.14*Math.tanh(x/.022))
  const u=Math.min(1,Math.max(0,(z-.003)/.038))
  const front=cap*u*u*(3-2*u)
  // The measured 145-degree bend loses 4.8 mm of sagittal depth. Replace
  // it on the anterior surface and let the patella glide toward the shin.
  return [lateral,-.0022*k*front,(.0012+.00505*k)*front]
}

function build(geometry,centre){
  const {position:p,normal:n}=geometry.attributes
  const sides=[[],[]]
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),sign=x>0?1:-1
    const a=Math.abs(x)-centre[0],b=y-centre[1],c=z-centre[2]
    if(Math.abs(b)>=.114||Math.abs(a)>.08||Math.abs(c)>.095)continue
    const normal=[sign*n.getX(i),n.getY(i),n.getZ(i)]
    // First-order inverse transpose of this smooth displacement, so split
    // normals match at material seams. Keep all authored smoothing details.
    function endpoint(k){
      const d=field(a,b,c,k),h=.0001
      const grad=v=>dot(normal,v.map((x,j)=>(x-d[j])/h))
      const m=unit([normal[0]-grad(field(a+h,b,c,k)),normal[1]-grad(field(a,b+h,c,k)),
                    normal[2]-grad(field(a,b,c+h,k))])
      return [x+sign*d[0],y+d[1],z+d[2],sign*m[0],m[1],m[2]]
    }
    const start=endpoint(0),end=endpoint(1)
    sides[+(sign<0)].push({i,start,delta:end.map((v,j)=>v-start[j])})
  }
  return {sides,last:[-1,-1]}
}

export function shapeKnees(figure){
  if(!figure.motion)return
  const {placed,rig}=figure
  const flex=['left','right'].map(side=>{
    const a=placed[side+'UpperLeg'],b=placed[side+'LowerLeg']
    const shin=unit(rig.rest[side+'Foot'])
    // Ankle-vector separation ignores twist around the tibia.
    const cos=dot(shin,rotate(mul(undo(a.q),b.q),shin))
    return Math.max(0,Math.min(1,(1-cos)/1.82))
  })
  for(const mesh of figure.meshes){
    if(!mesh.visible||!/^(stockings|skin|skin_shapes)(_mesh)?$/.test(mesh.name))continue
    const g=mesh.geometry
    if(!cache.has(g))cache.set(g,build(g,rig.at.leftLowerLeg.pos))
    const {sides,last}=cache.get(g),{position:p,normal:n}=g.attributes
    for(let j=0;j<2;j++){
      const k=flex[j]
      if(Math.abs(k-last[j])<1e-5)continue
      last[j]=k
      for(const {i,start:v,delta:d} of sides[j]){
        p.setXYZ(i,v[0]+d[0]*k,v[1]+d[1]*k,v[2]+d[2]*k)
        const x=v[3]+d[3]*k,y=v[4]+d[4]*k,z=v[5]+d[5]*k
        const len=Math.hypot(x,y,z)||1
        n.setXYZ(i,x/len,y/len,z/len)
      }
      if(sides[j].length)p.needsUpdate=n.needsUpdate=true
    }
  }
}
