// A tied wave. The knot and the parting stay on the original head. Each broad
// lock is swept about a common transported frame. Transverse coordinates and
// longitudinal material coordinates are independent of the simulated strain.
import { add, sub, dot, cross, unit, rotate, between } from './rules.js'
export const roll=[
 [98,1464,-60,7],[112,1441,-57,16],[125,1410,-51,24],[131,1387,-30,28],
 [133,1369,0,30],[130,1353,34,31],[121,1335,64,31],[107,1315,82,29],
 [93,1290,92,26],[90,1266,97,24],[97,1243,96,23],[110,1223,90,21],
 [119,1202,84,19],[115,1180,80,17],[101,1161,78,14],[87,1142,81,11],
 [86,1126,85,7],[101,1120,90,.5]
]
const scale=(p,x)=>p.map(k=>k*x), pi=Math.PI
const smooth=t=>t<0?0:t>1?1:t*t*(3-2*t)
const blend=(a,b,t)=>add(a,scale(sub(b,a),t))
function sample(u){
  const i=Math.min(roll.length-2,Math.floor(u)),v=u-i
  const [a,b,c,d]=[-1,0,1,2].map(k=>roll[Math.max(0,Math.min(roll.length-1,i+k))])
  return b.map((x,k)=>x+.5*v*(c[k]-a[k]+v*(2*a[k]-5*x+4*c[k]-d[k]+v*(3*(x-c[k])+d[k]-a[k]))))
}
function build(m,sign){
  const pos=[],idx=[],uv=[],s=[],ripple=[],seams=[]
  const g=m.geometry, A=g.attributes.position.constructor
  const rings=85, frames=[]
  let last=[0,-1,0],right=[1,0,0]
  for(let i=0;i<=rings;i++){
    const u=i*17/rings, p=sample(u)
    const z=unit(sub(sample(Math.min(17,u+.02)),sample(Math.max(0,u-.02))))
    right=unit(rotate(between(last,z),right))
    frames.push({p:p.slice(0,3),r:p[3],a:right,b:cross(z,right)})
    last=z
  }
  // Three overlapping lobes retain a connected silhouette through a turn.
  // Fine ribbons emerge tangentially from inside a crease.
  function sweep(id,w,n,start,end,loose=0){
    const base=s.length, d=2*pi/n
    for(let i=start;i<=end;i++){
      const {p,a,b,r}=frames[i],t=i/rings,u=(i-start)/(end-start)
      const angle=.82+id*2*pi/3+sign*.11+2*pi*(.98*t+1.03*t*t)+.12*Math.sin(13*t+id*.8)
      const e=add(scale(a,Math.cos(angle)),scale(b,Math.sin(angle)))
      const f=add(scale(a,-Math.sin(angle)),scale(b,Math.cos(angle)))
      const curl=smooth((t-.66)/.29)
      let h=.48+.31*curl+.046*Math.sin(16*t+id)
      if(loose)h=.48+loose*Math.sin(pi*u)**1.5
      // The two shorter locks lose fibres before the longer one. Gradual
      // taper keeps the last ring from folding straight back into the axis
      // when contact separates the lobes at the tip.
      const side=!loose&&id!==0
      const fin=side?smooth(1-(end-i)/(id===1?16:19)):0
      const radius=loose?Math.min(2.4,r*.12)*Math.sin(pi*u)**.68:r*w*(1+.07*Math.sin(t*13+id*3))*(1-.968*fin)
      const center=add(p,scale(e,r*h*(1-.40*fin)))
      const tip=(i===start||i===end)
      const c=tip&&!(side&&i===end)?blend(center,p,loose?.25:.9):center
      for(let j=0;j<=n;j++){
        const ang=d*j, f1=Math.cos(ang),f2=Math.sin(ang)
        const fold=1-.1*Math.exp(-20*(1-Math.cos(ang+.34+.37*Math.sin(7*t))))+.042*Math.cos(3*ang+3*t)
        const rad=tip?.018:radius*fold
        const q=add(add(c,scale(e,rad*f1*(loose?.62:.88))),scale(f,rad*f2*1.05))
        pos.push(sign*q[0]*.001,q[1]*.001,q[2]*.001)
        uv.push(.004+j/n*.491,.008+.982*t)
        s.push(t*17)
        ripple.push((loose?1.45:1)*Math.sin(id*2*pi/3+.8)*smooth((t-.12)/.67))
        if(j&&i>start){
          const k=s.length-1,l=k-n-1
          if(sign===1)idx.push(l-1,l,k,l-1,k,k-1)
          else idx.push(l-1,k,l,l-1,k-1,k)
        }
      }
      seams.push([s.length-1-n,s.length-1])
    }
    for(let j=1;j<n-1;j++){
      const k=base+(end-start)*(n+1)
      if(sign===1)idx.push(base,base+j+1,base+j,k,k+j,k+j+1)
      else idx.push(base,base+j,base+j+1,k,k+j+1,k+j)
    }
  }
  sweep(0,.68,16,0,85);sweep(1,.605,14,0,82);sweep(2,.61,14,0,79)
  sweep(.51,.12,6,6,44,.86);sweep(1.55,.12,6,23,71,.84);sweep(2.46,.12,6,45,84,.9)
  g.setAttribute('position',new A(new Float32Array(pos),3))
  g.setAttribute('uv',new A(new Float32Array(uv),2))
  g.deleteAttribute('normal');g.deleteAttribute('tangent')
  g.setIndex(idx);g.computeVertexNormals()
  const normal=g.attributes.normal.array
  for(const [l,r] of seams){
    const n=unit(add(normal.slice(3*l,3*l+3),normal.slice(3*r,3*r+3)))
    normal.set(n,l*3);normal.set(n,r*3)
  }
  g.computeTangents()
  g.computeBoundingBox();g.computeBoundingSphere()
  m.userData.quads=Math.floor(idx.length/6)
  g.userData.roll={s:new Float32Array(s),ripple:new Float32Array(ripple)}
}
export function groomRoll(scene){
  scene.traverse(m=>{
    if(m.isMesh && m.name.startsWith('tails_tail_')&&!m.geometry.userData.roll)
      build(m,m.name.includes('_L')?1:-1)
  })
}
