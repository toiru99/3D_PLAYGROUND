import {foliagePrint} from './library-art.mjs'
import * as T from 'three'
const tau=Math.PI*2,pi=Math.PI
const v=(...args)=>new T.Vector3(...args)
const leaves=[0x467764,0x6d9256,0x7daa6b,0x578568,0x668a57,0x356d5c,0x759d75,0x8aa456]
const stemPaint=0x668041
const up=v(0,1,0)
const terracotta=0xb5794c
const rim=[pi/2,0,0]
// Each leaf gets a continuous crease, twisting lamina, raised pale midrib
// and a gradient of new growth. All foliage shares the wall's draw call.
function blade(put,start,dir,length,width,rise,droop,twist,color,kind='pothos'){
  const big=kind==='ficus',uv=[]
  const ps=[],shade=[],index=[],nx=kind==='fern'?4:big?10:8,ny=big?14:8
  const tangent=v(-dir.z,0,dir.x)
  for(let j=0;j<=ny;j++){
    const t=j/ny,l=t*length
    const w=width*(big?Math.pow(Math.sin(pi*Math.pow(t,.86)),.71)*(1-.15*Math.cos(t*pi*1.9)):kind==='pothos'?Math.pow(Math.sin(pi*Math.pow(t,.72)),.74):Math.pow(Math.sin(pi*t),.68))*(1-.1*t)+.00009
    const a=big?twist*(.5+.59*Math.sin(t*pi))+.31*Math.sin(t*pi*1.23):Math.sin(t*pi)*twist
    const centre=start.clone().addScaledVector(dir,l)
    centre.y+=length*(rise*t-droop*t*t-(big?.17*t**5:0))
    if(big)centre.addScaledVector(tangent,twist*width*.72*t*t)
    for(let i=0;i<=nx;i++){
      const u=(i/nx-.5)*2,d=Math.abs(u)
      const ribs=kind==='fern'?0:d*.09*Math.cos(17*t+u)
      const p=centre.clone().addScaledVector(tangent,w*u*(1+ribs))
      p.addScaledVector(dir,d*w*(kind==='pothos'?-.375*(1-t)**2+.036:.078))
      uv.push(.5+.5*u,t)
      p.y+=w*(.445*d-.33*d*d+u*a+.045*d*Math.cos(23*t+u))
      ps.push(p.x,p.y,p.z)
      const mid=Math.max(0,1-6*d)
      shade.push(.72+.32*t+.17*d+.073*u+.23*mid+.045*Math.sin(t*36+Math.abs(u)*2))
      if(i&&j){
        const q=j*(nx+1)+i,r=q-nx-1
        index.push(r-1,q,q-1,r-1,r,q)
      }
    }
  }
  const geom=new T.BufferGeometry()
  geom.setIndex(index);geom.setAttribute('position',new T.Float32BufferAttribute(ps,3))
  geom.setAttribute('intensity',new T.Float32BufferAttribute(shade,1))
  geom.computeVertexNormals()
  put(foliagePrint(geom,uv),color,[0,0,0],null,1.12)
}
export function botanical({put,cyl,ring,bar,ball,rnd}){
  function vessel(x,y,z,k,c,flute){
    const scale=p=>p.map(([w,h])=>new T.Vector2(w*k,h*k))
    // Glazed earthenware profile with lip and matching saucer.
    const outer=[[.095,.015],[.104,.021],[.107,.043],[.125,.077],[.142,.171],[.143,.215],[.14,.225],[.148,.237],[.147,.243],[.14,.249],[.127,.249],[.122,.235],[.127,.208]]
    put(new T.LatheGeometry(scale(outer),36),c,[x,y,z])
    cyl(x,y+.014*k,z,.154*k,.018*k,c,.137*k)
    ring(x,y+.023*k,z,.151*k,.008*k,c,rim)
    ring(x,y+.231*k,z,.141*k,.0035*k,0xeec185,rim)
    ring(x,y+.062*k,z,.116*k,.003*k,terracotta,rim)
    if(flute){
      for(const [t,w] of [[.143,.14],[.157,.1415],[.174,.143]])ring(x,y+t*k,z,w*k,.003*k,0xe8c399,rim)
    }else{
      for(let j=0;j<21;j++){
        const a=j/21*tau
        ball(x+Math.sin(a)*.143*k,y+.19*k,z+Math.cos(a)*.143*k,.007*k,.012*k,.007*k,0xdcb372)
      }
    }
    cyl(x,y+.222*k,z,.128*k,.012*k,0x5b4237)
    for(let i=0;i<17;i++){
      const a=tau*rnd(),r=Math.sqrt(rnd())*.113*k
      cyl(x+Math.cos(a)*r,y+.23*k,z+Math.sin(a)*r,.009*k,.006*k,(i%2?0xac8660:0x825840),.015*k,null,6)
    }
  }
  function plant(x,y,z,k,paint=0xfff0dd,kind='pothos'){
    vessel(x,y,z,k,paint,kind==='tree'||kind==='flowers')
    const point=(r,y0,a)=>v(x+r*k*Math.cos(a),y+y0*k,z+r*k*Math.sin(a))
    const dir=a=>v(Math.cos(a),0,Math.sin(a))
    const stalk=(a,b,r,col)=>bar(a.toArray(),b.toArray(),k*r,col)
    if(kind==='tree'){
      // Upright central leader and two lateral branches. Young upper leaves
      // gather light, older lower ones bend with their own weight.
      const base=point(-.035,.22,1)
      // Generate the branches independently of the positions of the
      // smaller flowers and props. Growth proceeds in a spiral from
      // shaded mature leaves toward lighter new buds at each tip.
      let seed=4338
      const r=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
      const fan=[[0,12,1.062,.8,.053],[1,9,.84,2.59,.133],[2,9,.715,-.85,.141],[3,7,.793,.611,.138]]
      for(const [arm,count,high,a0,reach] of fan){
        const nodes=[base.clone()]
        for(let j=0;j<count;j++){
          const f=(j+1)/count
          const tip=point(Math.sin(1.58*f)*reach-.012,.22+(high-.22)*f,a0+Math.sin(6*f)*.28)
          nodes.push(tip)
          if(!arm&&j<4||arm>0&&j<1)continue
          const dark=arm%2===0?0:2
          const young=j===count-1
          const a=j*2.398+a0+.36*r()
          const root=tip.clone().addScaledVector(dir(a),(.033+.038*r())*k).addScaledVector(up,k*(young?.039:.027))
          const stemStart=tip.clone().lerp(root,.57).addScaledVector(up,.007*k)
          stalk(tip,stemStart,.0039,stemPaint)
          stalk(stemStart,root,.003,stemPaint)
          const length=(young?.136:.172)+.041*r()
          const slope=.62+.48*f+.23*r()
          const color=young?0x94ad61:leaves[(j*3+arm*5+dark)%8]
          blade(put,root,dir(a),k*length,k*length*(.305+.083*r()),slope,young?.7:1.01+.34*r(),1.51*r()-.74,color,'ficus')
          if(young){
            const to=tip.clone().addScaledVector(up,.049*k)
            stalk(tip,to,.003,stemPaint)
            blade(put,to,dir(a+2.07),.084*k,.025*k,1.37,.78,r()-.5,0xabc364,'ficus')
          }
        }
        const branch=new T.CatmullRomCurve3(nodes)
        const n=count*2
        const stem=new T.TubeGeometry(branch,n,(arm?.009:.013)*k,8,false)
        const pos=stem.attributes.position,shade=[]
        for(let i=0;i<=n;i++){
          const center=branch.getPointAt(i/n)
          for(let j=0;j<=8;j++){
            const t=i*9+j
            const p=v().fromBufferAttribute(pos,t).lerp(center,.72*i/n)
            pos.setXYZ(t,p.x,p.y,p.z);shade.push(.98+.16*Math.cos(4*pi*j/8)+.12*i/n)
          }
        }
        stem.setAttribute('intensity',new T.Float32BufferAttribute(shade,1))
        stem.computeVertexNormals()
        put(stem,0x8a5a41,[0,0,0])
      }
      return
    }
    const count=kind==='flowers'?17:kind==='fern'?26:22
    for(let j=0;j<count;j++){
      const a=j*2.399+.26*rnd(),i=j/count
      const base=point(.04*rnd(),.22,a)
      const h=.274+.375*i+.093*rnd(),r=.025+(.17+.049*rnd())*(1-i)
      const m=point(r*.42,.24+(h-.22)*.71,a+.042)
      const root=point(r,h,a)
      stalk(base,m,.0055,stemPaint);stalk(m,root,.0044,stemPaint)
      const long=kind==='fern'
      const span=long?.165+rnd()*.12:.118+rnd()*.081
      blade(put,root,dir(a),span*k,k*span*(long?.165:.36),.6+1.04*i+.18*rnd(),1.14-.24*i,rnd()-.45,leaves[j%8],kind)
      if(kind==='flowers'&&j%2===1){
        const c=point(r+.034,.667+.201*rnd(),a)
        stalk(m,c,.0052,stemPaint)
        const axis=v(Math.cos(a)*.47,.68,.58+.43*Math.sin(a)).normalize()
        const bx=v().crossVectors(axis,up).normalize(),by=v().crossVectors(bx,axis).normalize()
        for(let p=0;p<8;p++){
          const t=p*tau/8
          const u=bx.clone().multiplyScalar(Math.cos(t)).addScaledVector(by,Math.sin(t))
          const petal=c.clone().addScaledVector(u,.04*k)
          const geo=new T.SphereGeometry(1,6,4).scale(.025*k,.046*k,.021*k).applyQuaternion(new T.Quaternion().setFromUnitVectors(up,u))
          put(geo,j%3?0xfff6df:0xff9672,petal.toArray(),null,1.21)
        }
        const centre=c.clone().addScaledVector(axis,.019*k)
        ball(...centre.toArray(),.022*k,.022*k,.022*k,0xffbe55)
      }
    }
    if(kind==='vine'){
      for(const sign of [-1,1]){
        let p=point(.06,.244,-pi/2+sign*.55)
        for(let i=0;i<13;i++){
          const t=i/12,s=sign*(.052+.026*Math.sin(9*t)+.164*t)
          const p1=v(x+s*k,y+(.317-.93*t)*k,z-(.35+.083*t)*k)
          stalk(p,p1,.004,stemPaint)
          const a=-pi/2+1.21*sign*(i%2?-1:1)
          blade(put,p1,dir(a),.125*k,.058*k,.24,.97,rnd()-.5,leaves[(i+4)%8])
          p=p1
        }
      }
    }
  }
  return plant
}
