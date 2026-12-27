import * as T from 'three'
import {runnerRise,pillowRise,welt} from './bedding.mjs'
import {furnishings} from './space.mjs'
import {pad,springSurface} from './upholstery.mjs'
const pi=Math.PI
// Solid wood frame, upholstered headboard, soft piping and a stitched runner.
// The top dimensions also drive site extraction, the mattress and pillow.
export function bed({put,box,bar,ball,cyl,ring,batch}){
  const bed=furnishings.bed,top=bed.top,[x,y,z]=top.at,[w,d]=top.size
  const cream=0xffeedc,linen=0xf4dece,maple=0xb87955,edge=0x945947,copper=0xd99a68,sage=0x91a8a0,teal=0x55746e
  const rod=(a,b,r,c)=>bar(a,b,r,c)
  const pipe=(pts,r,c)=>{
    const v=pts.map(p=>new T.Vector3(...p))
    const path=new T.CatmullRomCurve3(v)
    put(new T.TubeGeometry(path,pts.length*2,r,6,false),c,[0,0,0])
  }
  for(const i of [-1,1])for(const j of [-1,1]){
    const a=x+i*(w/2-.061),b=z+j*(d/2-.057)
    cyl(a,.097,b,.046,.194,maple,.034,null,16)
    cyl(a,.035,b,.041,.019,0xc09459,.04)
    cyl(a,.146,b,.053,.025,edge,.05)
  }
  box(x,.216,z,w+.069,.154,d+.045,maple,.035)
  box(x,.286,z,w+.072,.042,d+.057,copper,.014)
  box(x,.19,z,w+.079,.012,d+.058,edge,.005)
  for(const side of [-1,1]){
    const b=z+side*(d/2+.029)
    for(const offset of [-.57,0,.57])box(x+offset,.232,b,.537,.064,.018,0xd3996f,.011)
  }
  batch('oakBed')
  const ax=x-w/2-.044
  for(const i of [-1,1]){
    const b=z+i*(d/2-.021)
    cyl(ax,.494,b,.045,.956,maple,.049)
    cyl(ax,.968,b,.048,.035,copper)
    ball(ax,1.011,b,.054,.059,.054,maple)
    ring(ax,.938,b,.043,.008,copper,[pi/2,0,0])
  }
  box(ax,.61,z,.082,.663,d-.064,maple,.046)
  const curve=t=>.928+.118*Math.cos(t*pi*.5)
  for(let i=0;i<32;i++){
    const t=(i+.5)/16-1,b=z+t*.492
    box(ax,(curve(t)+.875)/2,b,.084,curve(t)-.87,.032,maple,.005)
  }
  pipe(Array.from({length:21},(_,i)=>[ax+.012,curve(i/10-1),z+(i-10)*.05]),.032,copper)
  box(ax+.049,.661,z,.068,.477,.934,sage,.034)
  for(let j=-2;j<=2;j++){
    const b=z+j*.178
    put(pad(.066,.446,.181,.032),j%2===0?0xa4b7a7:0xa8b9ad,[ax+.083,.671,b])
    for(const h of [.582,.78]){
      ball(ax+.115,h,b,.012,.019,.019,teal)
      ball(ax+.121,h,b,.012,.016,.016,0xc5d0bb)
    }
  }
  // A sewn flange and two rows of piping continue around each corner.
  for(const h of [.323,.386]){
    for(const j of [-1,1])box(x,h,z+j*d*.499,w-.089,.011,.013,0xd6b9af,.005)
    for(const i of [-1,1])box(x+i*w*.499,h,z,.014,.011,d-.092,0xd6b9af,.005)
  }
  batch('headboard')
  put(pad(w,.175,d,.075),0xfff1e5,[x,y-.0875,z])
  const mattress=batch('mattress')
  const deform=springSurface(mattress,y,y-.174)
  // Raised edge of the linen pillow and slightly irregular duvet folds.
  const px=x-.768
  const puff=(u,v)=>{
    const f=Math.max(Math.abs(u),Math.abs(v))/((u**8+v**8)**.125||1)
    return [u*.223*f,v*.378*f]
  }
  const clothPoint=(a,b,h=0)=>[px+a,y+pillowRise(a,b)+h,z+b]
  const n=30,m=44
  for(const top of [true,false]){
    const vs=[],ix=[]
    for(let i=0;i<=n;i++)for(let j=0;j<=m;j++){
      const u=Math.sin(pi*(i/n-.5)),v=Math.sin(pi*(j/m-.5))
      const [a,b]=puff(u,v)
      const k=vs.length/3
      vs.push(...(top?clothPoint(a,b):[px+a,y+welt(a,b)*Math.max(u*u,v*v)**3,z+b]))
      if(i*j)ix.push(k-m-2,k-m-1,k,k-m-2,k,k-1)
    }
    if(!top)ix.reverse()
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(vs,3))
    geo.setIndex(ix);geo.computeVertexNormals()
    put(geo,top?cream:0xeccdbc,[0,0,0])
  }
  const path=[]
  for(let i=0;i<=96;i++){
    const t=pi*i/48,u=Math.cos(t),v=Math.sin(t),r=(u**8+v**8)**.125
    const a=.223*u/r,b=.378*v/r
    path.push([px+a,y+welt(a,b),z+b])
  }
  pipe(path,.0045,0xd9b298)
  for(const sign of [-1,1]){
    for(const [h,r] of [[0,.0015],[.012,.0021]]){
      pipe(Array.from({length:33},(_,i)=>clothPoint(.195*Math.sin(pi*(i/32-.5)),sign*(.249+h),.0009)),r,0xc89275)
    }
    for(let i=-1;i<=1;i++){
      const a=.044*i,b=sign*(.295+.007*i*i)
      for(let j=0;j<5;j++){
        const ang=2*pi*j/5
        ball(...clothPoint(a+.009*Math.sin(ang),b+.009*Math.cos(ang),.0014),.005,.0025,.0084,0xe0a483,[.4*sign,ang,0])
      }
      ball(...clothPoint(a,b,.0025),.0044,.003,.0044,0xc88557)
    }
  }
  const pillow=batch('pillow')
  const pillowLoad=springSurface(pillow,.555,y,(a,h,b)=>{
    const top=pillowRise(a-px,b-z)
    return Math.min(1,Math.max(0,(h-y)/Math.max(.001,top-.004)))
  })
  // The foot throw curves around both edges. A gridded surface gives the
  // rolled overhang a striped woven pattern and a small scalloped fringe.
  const nx=36,nz=54,verts=[],uv=[],idx=[]
  const sheet=(i,j)=>{
    const u=i/nx,t=j/nz,b=t*2-1
    const fold=Math.max(0,Math.abs(b)-.73)/.27,h=fold*pi/2
    const q=fold?(.477+.127*Math.sin(h)):.477*Math.abs(b)/.73
    return [x+.572+u*.47+.011*Math.sin(7.2*t)+fold*.012*Math.cos(u*12),
      y+runnerRise(u,t),
      z+Math.sign(b)*(q+.008*fold*Math.sin(22*u+7*fold))]
  }
  for(let i=0;i<=nx;i++)for(let j=0;j<=nz;j++){
    const k=verts.length/3
    verts.push(...sheet(i,j));uv.push(i/nx,j/nz)
    if(i*j)idx.push(k-nz-2,k-nz-1,k,k-nz-2,k,k-1)
  }
  const cloth=new T.BufferGeometry()
  cloth.setAttribute('position',new T.Float32BufferAttribute(verts,3))
  cloth.setIndex(idx);cloth.computeVertexNormals()
  put(cloth,0xd79885,[0,0,0])
  for(const i of [0,2,3,6,30,33,34,36]){
    const pts=Array.from({length:nz+1},(_,k)=>sheet(i,k))
    pipe(pts,[3,33].includes(i)?.006:.0035,0xffe6cb)
  }
  for(const j of [0,nz])for(let i=0;i<=nx;i++){
    const v=sheet(i,j)
    const end=[v[0]+.012*Math.sin(i*3),v[1]-.062-.01*Math.cos(i*2.7),v[2]]
    rod(v,end,.0036,0xffe8c9)
    if(i%3===0)ball(...end,.008,.015,.008,0xe7bd98)
  }
  const runner=batch('coralRunner')
  const footLoad=springSurface(runner,y+.028,y-.045)
  return {meshes:[mattress,pillow,runner],update(seat,hip,contact){
    const using=seat?.object==='bed'?seat:null
    const loads=using?contact:null
    deform(using,hip,loads?.bed)
    pillowLoad(null,hip,loads?.pillow)
    footLoad(null,hip,loads?.runner)
  }}
}
