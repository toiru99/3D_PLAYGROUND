// A second track behind the outer tiebacks. The folds stack tightly at
// the rail ends, with the lower hem following the leading edge under tension.
import * as T from 'three'
import {furnishings} from './space.mjs'
const tau=2*Math.PI,pi=Math.PI
const clamp=t=>Math.max(0,Math.min(1,t))
const smooth=t=>{const f=clamp(t);return f*f*(3-2*f)}
function muslin(){
  const c=document.createElement('canvas')
  c.width=512;c.height=896
  const g=c.getContext('2d')
  g.fillStyle='#fffaf8';g.fillRect(0,0,512,896)
  for(let i=0;i<512;i+=4){
    g.fillStyle=i%16?'#db98992a':'#ecb6c14a';g.fillRect(i,0,1.25,896)
  }
  for(let i=0;i<896;i+=3){g.fillStyle='#fcffffc1';g.fillRect(0,i,512,.84)}
  for(const y of [21,794,850,879]){
    g.fillStyle='#d87188';g.fillRect(0,y,512,3)
    g.fillStyle='#f4c5cc';g.fillRect(0,y+7,512,4)
  }
  g.strokeStyle='#8a936b';g.lineWidth=2
  for(let i=0;i<9;i++){
    const x=(i+.5)*512/9
    const blossom=(x,y)=>{
      for(let j=0;j<5;j++){
        const a=j*tau/5
        g.fillStyle=i%2?'#d87588':'#eb95ab'
        g.beginPath();g.ellipse(x+6*Math.cos(a),y+6*Math.sin(a),4,2.8,a,0,tau);g.fill()
      }
      g.fillStyle='#b4885c';g.beginPath();g.arc(x,y,2.6,0,tau);g.fill()
    }
    blossom(x,827)
    for(const s of [-1,1]){
      g.fillStyle='#99ab85'
      g.beginPath();g.ellipse(x+18*s,827,7.5,3,s*.5,0,tau);g.fill()
    }
  }
  for(let row=0;row<11;row++)for(let j=0;j<7;j++){
    const x=(j+.25+.5*(row%2))*512/7,y=72+row*65
    g.fillStyle='#c58a907b'
    g.beginPath();g.moveTo(x-3,y);g.lineTo(x,y-5);g.lineTo(x+3,y);g.lineTo(x,y+5);g.fill()
  }
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4
  const m=new T.MeshBasicMaterial({map:t,side:T.DoubleSide,vertexColors:true})
  m.userData.feature='muslin'
  return m
}
export function sheers({room,groups,box,ring,cyl,bar,batch,limit}){
  const [x,y,z]=furnishings.curtain.use.handle
  // Switch on the reachable part of the desk, with a tiny copper sun.
  box(x,.813,z,.114,.037,.089,0xb87955,.012)
  box(x,.829,z,.11,.012,.086,0xe1b062,.004)
  box(x,.835,z,.107,.006,.082,0xffecc9,.003)
  cyl(x,y-.01,z,.029,.007,0x805537,.029,null,18)
  for(const side of [-1,1])for(let n=-1;n<=1;n++)box(x+side*.041,.839,z+.009*n,.012,.002,.003,0xb7784b)
  batch('shade-control',null).userData.entityId='curtain'
  cyl(x,y-.004,z,.026,.008,0x598b80)
  cyl(x,y+.0005,z,.006,.002,0xffd796)
  ring(x,y+.0005,z,.016,.001,0xffd796,[pi/2,0,0])
  for(let j=0;j<8;j++){
    const a=j*tau/8
    bar([x+.009*Math.cos(a),y+.001,z+.009*Math.sin(a)],[x+.013*Math.cos(a),y+.001,z+.013*Math.sin(a)],.001,0xffd796)
  }
  const key=batch('shade-key',null)
  Object.assign(key.userData,{movable:true,entityId:'curtain'})
  box(-1.05,2.764,-2.501,2.026,.019,.02,0xe8b788,.006)
  batch('shade-track',limit)
  const cloth=muslin(),nx=90,ny=17,panels=[]
  for(const side of [-1,1]){
    const g=new T.PlaneGeometry(1,1,nx,ny)
    g.setAttribute('color',new T.BufferAttribute(new Float32Array(g.attributes.position.count*3),3))
    const o=new T.Mesh(g,cloth)
    o.name='sheer-'+side;o.renderOrder=-4
    Object.assign(o.userData,{movable:true,entityId:'curtain',limit})
    room.add(o);groups.push(o);panels.push(o)
  }
  function fit(k,speed){
    for(const [index,o] of panels.entries()){
      const side=index?1:-1
      const {position:p,color:c}=o.geometry.attributes
      for(let j=0;j<=ny;j++){
        const t=j/ny,lag=t*t*(3-2*t)
        const span=.088+.931*clamp(k-.062*speed*lag)
        for(let i=0;i<=nx;i++){
          const u=i/nx,idx=j*(nx+1)+i
          const phi=tau*(u*9+.086*Math.cos(3.6*t+9*u)+.056*t+speed*.12*lag)
          const fold=Math.cos(phi)+.13*Math.cos(phi*2+.43)
          const x=-1.05+side*(1.014-u*span+.003*Math.sin(t*6+u*1.07)*lag)
          const h=2.765-1.738*t+.006*(1-t)*Math.sin(phi)+lag*(.006*fold+.01*Math.abs(speed))
          const z=-2.506+index*.008+.0135*fold+.005*lag*Math.sin(phi*1.7+t)
          p.setXYZ(idx,x,h,z)
          const light=.838+.112*fold+.047*Math.sin(phi)+.066*lag-.083*Math.pow(1-t,6)
          c.setXYZ(idx,light,light*.991,light*.97)
        }
      }
      p.needsUpdate=true;c.needsUpdate=true;o.geometry.computeBoundingSphere()
    }
  }
  let from=0,to=0,at=-10,current=-1
  return (open,time)=>{
    const goal=open?0:1
    if(current<0)from=to=goal
    if(goal!==to){from=current;to=goal;at=time}
    const t=clamp((time-at)/1.23)
    const fraction=from+(to-from)*smooth(t)
    if(fraction!==current){
      fit(fraction,(to-from)*Math.sin(pi*t));current=fraction
      key.position.y=-.0038*current
    }
    return 1-current
  }
}
