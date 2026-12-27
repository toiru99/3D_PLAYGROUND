import * as T from 'three'
const pi=Math.PI,tau=2*pi
function meshSurface(put,px,py,point,c,brightness=1){
  const p=[],f=[],tint=[]
  for(let j=0;j<=py;j++)for(let i=0;i<=px;i++){
    const k=p.length/3,x=i/px,y=j/py
    p.push(...point(x,y))
    tint.push(typeof brightness==='function'?brightness(x,y):brightness)
    if(i&&j)f.push(k-px-2,k-px-1,k,k-px-2,k,k-1)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('intensity',new T.Float32BufferAttribute(tint,1))
  geo.setIndex(f);geo.computeVertexNormals()
  put(geo,c,[0,0,0])
}
export function softGoods({put,box,bar,ball,ring,rnd}){
  const tube=(pts,r,c,n=pts.length)=>{
    const curve=new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(...p)))
    put(new T.TubeGeometry(curve,n,r,5,false),c,[0,0,0])
  }
  // Two cloth shells sewn around a single welt. The outer edges pinch
  // inward and each button pulls a shallow dimple through both panels.
  function cushion(x,y,z,w,h,d,tilt,base,thread,embroider=true){
    const q=new T.Quaternion().setFromEuler(new T.Euler(-.212,tilt*.34,tilt))
    const transform=(a,b,c)=>{
      const point=new T.Vector3(a,b,c).applyQuaternion(q).add(new T.Vector3(x,y,z))
      if(embroider){
        const h=point.y-.4505
        // Two soft foams share the compression. Broaden the low edge
        // slightly and change continuously from the seam to the free shell.
        const loss=.5*(Math.hypot(h,.018)-h)
        point.y+=.85*loss-.0046
        point.x+=a*loss*.84
        point.z+=c*loss*1.74
      }
      return point.toArray()
    }
    const coord=(u,v,dir=1,lift=0)=>{
      const r=u*u+v*v,t=1-Math.max(Math.abs(u),Math.abs(v))
      const fold=.026*Math.cos(34*(u*.53+v*.82)+Math.sin(8*v))*Math.exp(-7*t)
      const body=Math.pow(Math.max(0,(1-u*u)*(1-v*v)),.48)
      const tuft=embroider?.263:.146
      const depth=body*(1.015-.065*r-tuft*Math.exp(-r*24)+fold+.021*Math.sin(u*8+v*3.2)*Math.sin(v*9.2))
      const taper=1-.072*(u*u*v*v)
      return transform(w*.5*u*(1-.062*v*v)*taper,h*.5*v*(1-.071*u*u)*taper,d*.5*dir*depth+lift)
    }
    for(const s of [1,-1]){
      const point=(u,v)=>coord((u*2-1)*s,2*v-1,s)
      meshSurface(put,embroider?25:31,23,point,base,(u,v)=>{
        const r=4*((u-.5)**2+(v-.5)**2)
        return 1.06-.155*r-.18*Math.exp(-r*18)+.026*Math.cos(7*u+5*v)*Math.sin(12*v)
      })
    }
    for(const k of [0,1])for(const s of [-1,1]){
      const path=Array.from({length:19},(_,i)=>k===0?coord(s,i/9-1):coord(i/9-1,s))
      tube(path,.0043,thread,24)
      if(embroider){
        for(let j=0;j<13;j++){
          const u=-.77+j*.117,at=(t)=>k?coord(t,s*.822,1,.004):coord(s*.822,t,1,.004)
          bar(at(u),at(u+.059),.00143,thread)
        }
      }
    }
    const center=coord(0,0,1,.004)
    ball(...center,embroider?.021:.018,.019,.009,thread,[-.175,0,tilt])
    if(embroider){
      for(let j=0;j<8;j++){
        const a=tau*j/8
        const path=[]
        for(let k=0;k<=8;k++){
          const t=k*.125,r=.112+.226*Math.sin(t*pi)
          const theta=a+.208*Math.sin(t*tau)
          path.push(coord(r*Math.cos(theta),r*Math.sin(theta),1,.003))
        }
        tube(path,.0024,thread,10)
      }
      for(const s of [-1,1]){
        const c=coord(s*.032,0,1,.014)
        ball(...c,.0028,.0028,.0026,0x876043)
      }
    }
  }
  function armrest(x,z){
    // Moulded end with piping following the curved outside.
    const y=.434,w=.185,h=.567,d=.807,r=.078
    box(x,y,z,w,h,d,0x94ac9b,r)
    for(const sign of [-1,1]){
      const a=x+sign*(w/2-.014)
      const path=[[a,.248,z+.348],[a,.589,z+.347],[a,.655,z+.302],[a,.685,z+.225],[a,.685,z-.318]]
      tube(path,.0043,0xafc3ac)
    }
    const front=[]
    for(let i=0;i<=36;i++){
      const a=tau*i/36,u=Math.cos(a),v=Math.sin(a)
      const dx=Math.sign(u)*Math.pow(Math.abs(u),.61)*.061,dy=Math.sign(v)*Math.pow(Math.abs(v),.29)*.246
      const b=Math.hypot(Math.max(Math.abs(dx)-.0145,0),Math.max(Math.abs(dy)-.205,0))
      front.push([x+dx,y+dy,z+.327+Math.sqrt(r*r-b*b)])
    }
    tube(front,.0034,0xbcc9b0,46)
  }
  function throwOver(x){
    const c=0xc47a6d,ivory=0xffdbb9
    const panel=(u,v,offset=0)=>{
      const x0=x+(u-.5)*.326+.003*Math.cos(4.91*v+u*3)
      const fold=.005*Math.sin(23*u+v*3)+.009*Math.cos(39*u+Math.sin(v*4.7))
      const t=(v-.464)/.143
      if(t<=0)return [x0,.458+fold*.32+.002*Math.sin(v*31)+offset,-2.07+.63*v]
      const turn=pi*.5*Math.min(1,t)
      const r=.081+fold*.38+offset
      return [x0,.378+r*Math.cos(turn)-Math.max(0,v-.607)*(.656+.023*Math.cos(17*u)),
        -1.779+r*Math.sin(turn)+Math.max(0,v-.607)*.021]
    }
    const stripe=(a,b,col,up=.002)=>meshSurface(put,34,3,(u,v)=>panel(u,a+(b-a)*v,up),col,1.113)
    meshSurface(put,36,32,panel,c,(u,v)=>.994+.057*Math.sin(25*u)*Math.cos(v*5))
    for(const v of [.176,.197,.229,.738,.771,.856,.891,.941])stripe(v,v+.009,ivory)
    stripe(.902,.926,0xfbd2a6,.003)
    for(let i=0;i<8;i++){
      const t=.029+i*.126
      meshSurface(put,2,32,(u,v)=>panel(t+.009*u,v,.0017),0xdfa794)
    }
    for(let i=0;i<25;i++){
      const u=i/24,a=panel(u,1),b=[a[0]+.009*Math.cos(i),a[1]-.043-rnd()*.012,a[2]+.008*Math.sin(6*u)]
      tube([a,[a[0]+.003*Math.sin(i),a[1]-.021,a[2]+.003],b],.0026,ivory,4)
      if(i%2===0)ball(a[0],a[1]-.011,a[2],.005,.007,.005,ivory)
    }
  }
  return {cushion,armrest,throwOver,tube}
}
