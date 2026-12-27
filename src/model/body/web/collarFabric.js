// The fall, braid and lace share the same patch over each shoulder. Work
// from the sewn pattern on every frame so a fast arm change is reversible.
import { dot, rotate, sub, unit } from './rules.js'

const cache = new WeakMap()
const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x*x*(3-2*x)

// The light collar has three closed tapes. Its two top rails are followed
// by the underside and the four edge strips. Move coincident seam copies
// together, retaining a thin rounded highlight above the cloth.
function braid(g, out) {
  const f = g.index.array, p = g.attributes.position.array
  const moved = new Map(), key = i => p[i]+','+p[i+1]+','+p[i+2]
  let start = 0
  for (let band = 0; band < 3; band++) {
    let count = 1
    while (start+count*6 < f.length && f[start+count*6] === f[start+count*6-1]) count++
    if (count < 4 || start+(4*count+2)*6 > f.length) return
    for (let j=0; j<=count; j++) {
      const end = j===count, i = start+6*(j-end), h = i+6*count
      const a = 3*f[i+(end?5:0)], b = 3*f[i+(end?2:1)]
      const c = 3*f[h+(end?0:5)], d = 3*f[h+(end?1:2)]
      for (const [x,y,z,t] of [[a,b,c,1],[b,a,d,1],[c,d,a,-1],[d,c,b,-1]]) {
        const q = []
        for(let k=0;k<3;k++) q.push(p[x+k]+.18*(p[y+k]-p[x+k])+
          (t===1?.37:-.12)*(p[x+k]-p[z+k]))
        moved.set(key(x),q)
      }
    }
    start += (4*count+2)*6
  }
  for (let i=0; i<p.length; i+=3) {
    const pos = moved.get(key(i))
    if(pos)out.set(pos,i)
  }
}

// The flounce has a continuous sewn rail and three free rows. A rounded
// outer scallop and two staggered lines of eyelets follow its grain.
function lace(g, out) {
  const p = g.attributes.position, f = g.index.array, n = f.length/18
  if (p.count !== 4*(n+1)) return
  const rgba = new Float32Array(4*p.count).fill(1)
  for(let j=0;j<=n;j++) {
    const i = 6*Math.min(j,n-1), end = j===n
    const root = 3*f[i+12*n+(end?2:1)]
    const scallop = Math.sin(Math.PI*(j%12)/12)
    for(let row=0;row<3;row++) {
      const id = f[i+6*n*row+(end?5:0)], t = 1-row/3
      const width = .55+.14*scallop+.047*(j%2)
      for(let k=0;k<3;k++) {
        const d = p.array[id*3+k]-p.array[root+k]
        out[id*3+k] = p.array[root+k]+width*d+g.attributes.normal.array[id*3+k]*(.00065*t)
      }
      const hole = row===1 && j%2 || row===2 && j%4===0
      if(hole && j>6 && j<n-6)rgba[4*id+3]=0
      const shade = row===0 ? .74 : hole ? .70 : .94
      rgba.fill(shade,4*id,4*id+3)
    }
  }
  return new p.constructor(rgba,4)
}

function prepare(figure) {
  const parts = []
  figure.outfit.scene.traverse(m=>{
    const name=m.name.replace(/_mesh$/,'')
    if(!m.isSkinnedMesh || !['collar','collar_trim','collar_lace','blouse','chest_bow'].includes(name))return
    const g=m.geometry, p=g.attributes.position, rest=p.array.slice(), base=rest.slice(), normal=g.attributes.normal.array.slice()
    const part={m,g,p,rest,base,normal,changes:[],enabled:false}
    if(name==='collar_trim')braid(g,base)
    if(name==='collar_lace'){
      part.lace=lace(g,base)
      part.original=m.material
      part.material=m.material.clone()
      part.material.vertexColors=true
      part.material.alphaTest=.48
    }
    for(let i=0;i<base.length;i+=3) {
      const x=rest[i],a=Math.abs(x),s=x>0?1:-1,y=rest[i+1],z=rest[i+2]
      if(name==='chest_bow') {
        base[i]+=(x-.0018)*.053*smooth((a-.002)/.013)
        base[i+2]+=.0015
      } else if (name==='blouse') {
        const neck=smooth((y-1.286)/.012)*smooth((.039-a)/.017)*smooth((z-.026)/.023)
        base[i+1]+=.0045*neck
        base[i+2]+=.0012*neck*Math.cos(440*x)
      } else {
        // The side darts of the fitted jacket curve out beneath the V.
        const front = smooth((a-.032)/.032)*smooth((z-.028)/.03)*smooth((y-1.186)/.035)*smooth((1.307-y)/.048)
        const rear = smooth((a-.102)/.032)*smooth((-z-.010)/.027)*smooth((y-1.223)/.042)
        const point = smooth((.051-a)/.028)*smooth((1.224-y)/.023)*smooth((z-.104)/.017)
        const roll = smooth((.089-a)/.040)*smooth((y-1.256)/.031)*smooth((z-.019)/.026)
        base[i+2]+=.007*front-.0035*rear+.004*point+.004*roll
        base[i+1]+=.0025*front+.002*rear
        const lift = smooth((a-.044)/.036)*smooth((y-1.225)/.058)
        const fold = smooth((a-.040)/.084)*smooth((1.33-y)/.067)*smooth((y-1.19)/.045)*smooth((z-.004)/.041)
        if(!lift && !fold)continue
        const crown = smooth((.088-Math.abs(z))/.072)
        const t = Math.max(0,(a-.046)/.114)
        part.changes.push([i,s,lift*crown,t,fold])
      }
    }
    part.chest=m.skeleton.bones.findIndex(b=>b.name==='upperChest')
    parts.push(part)
  })
  return parts
}

// The sleeve compresses a broad flat collar into a narrow turn when the
// arm goes overhead. Keep a continuous roll from neck to shoulder in the
// upper-chest frame. Invert the existing weighted bone transform so that
// the renderer, exported vertices and collision tests see the same shape.
function shape(part,left,right) {
  const {m,g,p,changes,base}=part
  m.skeleton.update()
  const M=m.skeleton.boneMatrices, h=part.chest*16
  const I=g.attributes.skinIndex.array,W=g.attributes.skinWeight.array
  const active=[]
  for(const [i,w] of m.morphTargetInfluences.entries())if(w)active.push([g.morphAttributes.position[i].array,w])
  for(const [i,s,lift,t,fold] of changes){
    const arm=s>0?left:right
    const swing=arm.fold*fold
    p.array[i]-=s*.024*swing
    p.array[i+1]+=.006*swing
    p.array[i+2]+=.010*swing
    const weight=arm.up*lift*(.97-.38*smooth((t-.50)/.49))
    if(!weight)continue
    let a=0,b=0,c=0,d=0,e=0,f=0,g0=0,h0=0,k=0,tx=0,ty=0,tz=0
    for(let j=i/3*4;j<i/3*4+4;j++){
      const w=W[j],n=I[j]*16
      if(!w)continue
      a+=M[n]*w;b+=M[n+4]*w;c+=M[n+8]*w;tx+=M[n+12]*w
      d+=M[n+1]*w;e+=M[n+5]*w;f+=M[n+9]*w;ty+=M[n+13]*w
      g0+=M[n+2]*w;h0+=M[n+6]*w;k+=M[n+10]*w;tz+=M[n+14]*w
    }
    const det=a*(e*k-f*h0)-b*(d*k-f*g0)+c*(d*h0-e*g0)
    if(Math.abs(det)<.02)continue

    const front=Math.tanh((base[i+2]+.006)*42)
    const x=base[i]-s*(.066-.006*front*front)*t
    const y=base[i+1]+(.068+.022*front*front)*t-.004*4*t*(1-t)+.004
    const z=base[i+2]+(.007+.029*front)*t
    const X=M[h]*x+M[h+4]*y+M[h+8]*z+M[h+12]-tx
    const Y=M[h+1]*x+M[h+5]*y+M[h+9]*z+M[h+13]-ty
    const Z=M[h+2]*x+M[h+6]*y+M[h+10]*z+M[h+14]-tz
    let dx=((e*k-f*h0)*X+(c*h0-b*k)*Y+(b*f-c*e)*Z)/det-base[i]
    let dy=((f*g0-d*k)*X+(a*k-c*g0)*Y+(c*d-a*f)*Z)/det-base[i+1]
    let dz=((d*h0-e*g0)*X+(b*g0-a*h0)*Y+(a*e-b*d)*Z)/det-base[i+2]
    for(const [q,w] of active){dx-=q[i]*w;dy-=q[i+1]*w;dz-=q[i+2]*w}
    p.array[i]+=weight*dx
    p.array[i+1]+=weight*dy
    p.array[i+2]+=weight*dz
  }
}

export function collarFabric(figure, enabled) {
  if(!figure.outfit?.scene.visible)return
  if(!cache.has(figure))cache.set(figure,prepare(figure))
  const w=figure.placed, up=rotate(w.upperChest.q,[0,1,0])
  const front=rotate(w.upperChest.q,[0,0,1]), sideway=rotate(w.upperChest.q,[1,0,0])
  const amount=side=>{
    const arm=unit(sub(w[side+'LowerArm'].p,w[side+'UpperArm'].p))
    const lateral=dot(arm,sideway)*(side==='left'?1:-1)
    return {up:smooth((dot(arm,up)-.25)/.65),fold:smooth((dot(arm,front)-.40)/.36)*smooth((.46-lateral)/.39)}
  }
  const left=amount('left'),right=amount('right')
  const moved=!!(left.up||right.up||left.fold||right.fold)
  for(const part of cache.get(figure)) {
    const {m,g,p,rest,normal,base,changes}=part
    if(part.enabled===enabled && (!enabled || !changes.length || !moved && !part.moved))continue
    if(part.lace && part.enabled!==enabled) {
      if(enabled)g.setAttribute('color',part.lace)
      else g.deleteAttribute('color')
      m.material=enabled?part.material:part.original
    }
    part.enabled=enabled;part.moved=moved
    p.array.set(enabled?base:rest)
    if(enabled){
      if(changes.length && moved)shape(part,left,right)
      g.computeVertexNormals()
    } else {
      g.attributes.normal.array.set(normal)
      g.attributes.normal.needsUpdate=true
    }
    p.needsUpdate=true
  }
}
