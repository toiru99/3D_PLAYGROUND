// One colour atlas for printed jackets and gilding. Bindings share the
// furniture batch, depth and shadow passes. The illustration and type
// below are original marks drawn in book space, independent of the camera.
import * as T from 'three'
import {roseColor} from './rose.mjs'
const pi=Math.PI,tau=2*pi
const W=2048,H=1600,S=364,V=316
const editions=[
 ['Salt & Light','TIDELINES',0x426d77,0xf7df9b],
 ['Petal Diary','APRIL',0xb2675c,0xffe4b5],
 ['北の星','NORTH',0x405373,0xf0d49e],
 ['もりの音','FERNS',0x607b60,0xf8e2ac],
 ['The Sea Glass','AQUA',0x80a99c,0xffebc1],
 ['Tea at Four','CAMEO',0xd6985c,0x6e3425],
 ['夜の散歩','LUNA',0x735979,0xffe0bf],
 ['Winter Garden','BOTANY',0xdccdb6,0x496657],
 ['汐風','OCEAN',0x557994,0xf7dfa4],
 ['花便り','CAMELLIA',0xc58787,0xffeac5],
 ['The Atlas','COMPASS',0xb15f48,0xffdb87],
 ['Leaf Study','GROVE',0x4f756f,0xffe4a5],
 ['The Breakwater','MORNING',0x7289a3,0xffecbe],
 ['蜂蜜の庭','SUMMER',0xc99448,0x673a2c],
 ['Short Flights','JOURNEYS',0x768170,0xfbe0aa],
 ['風の鳥','BIRDS',0x44576c,0xeac888],
 ['白い帆','SAILS',0xe0c6a6,0x63523d],
 ['花の輪','GARLAND',0x9b5647,0xffd68e],
 ['Quiet Winter','NOCTURNE',0x857084,0xffedc4],
 ['香草帖','HERBS',0x567960,0xf2deb2]
]
const hex=v=>'#'+v.toString(16).padStart(6,'0')
function image(){
  const page=document.createElement('canvas')
  page.width=W;page.height=H
  const g=page.getContext('2d')
  g.fillStyle='#fff';g.fillRect(0,0,W,H)
  g.textBaseline='middle';g.textAlign='center'
  g.lineCap=g.lineJoin='round'
  const outline=(x,y,w,h,t)=>{g.lineWidth=t;g.strokeRect(x,y,w,h)}
  const disc=(x,y,r,fill=false)=>{
    g.beginPath();g.arc(x,y,r,0,tau);if(fill)g.fill();else g.stroke()
  }
  const type=(text,size,x,y,space,font='Georgia,"Yu Mincho","Malgun Gothic",serif')=>{
    g.font='bold '+size+'px '+font
    g.fillText(text,x,y,space)
  }
  const petal=(x,y,size,turn,filled=true)=>{
    g.save();g.translate(x,y);g.rotate(turn)
    g.beginPath();g.moveTo(0,1)
    g.bezierCurveTo(-.36*size,.37*size,-.29*size,.82*size,0,size)
    g.bezierCurveTo(.39*size,.71*size,.27*size,.34*size,0,1)
    if(filled)g.fill()
    else g.stroke()
    g.restore()
  }
  function emblem(x,y,k,r){
    g.save();g.translate(x,y);g.scale(r/54,r/54);g.lineWidth=3
    if(k%4===0){
      disc(3,-16,17,k!==4)
      for(let i=0;i<4;i++){
        g.beginPath()
        const w=51-i*6
        for(let j=-w;j<=w;j++)g.lineTo(j,10+10*i-5*Math.cos((j-6*i)/12))
        g.stroke()
      }
      g.beginPath();g.moveTo(-37,-24);g.lineTo(-28,-19);g.lineTo(-21,-29);g.stroke()
    }else if(k%4===1){
      for(let i=0;i<8;i++)petal(0,0,i%2?47:40,i*pi/4+k,i%2===0)
      disc(0,0,9,true)
    }else if(k%4===2){
      for(let j=0;j<8;j++){
        g.save();g.rotate(j*pi/4)
        g.beginPath();g.moveTo(-7,7);g.lineTo(0,j%2?28:54);g.lineTo(7,7);g.closePath();g.fill()
        g.restore()
      }
      disc(0,0,10,true);disc(0,0,36)
    }else{
      g.rotate(.38);g.beginPath();g.moveTo(-6,50);g.quadraticCurveTo(5,5,-1,-45);g.stroke()
      for(let j=0;j<4;j++)for(const sign of [-1,1])petal(-1,36-19*j,40-4*j,pi-sign*(1.14-j*.12),k===3||j%2)
    }
    g.restore()
  }
  editions.forEach(([title,press,color,foil],i)=>{
    g.save();g.translate((i%4)*S+9,Math.floor(i/4)*V+8)
    g.fillStyle=hex(roseColor(color))
    g.fillRect(-6,-6,347,312)
    g.fillStyle=g.strokeStyle=hex(foil===0x496657?0x74434b:foil)
    if(i%3!==0){outline(6,7,62,286,2);outline(11,12,52,276,1)}
    for(const y of [24,273]){g.fillRect(1,y,72,3);g.fillRect(1,y+6,72,1.5)}
    emblem(37,56,i,17)
    if(/[\u3000-\u9fff]/u.test(title)) {
      Array.from(title).forEach((letter,n)=>type(letter,22,37,150+28*(n-(title.length-1)*.5),33))
    }else{
      g.save();g.translate(37,150);g.rotate(-pi/2)
      type(title,21,0,1,131)
      g.restore()
    }
    type(['I','II','III','IV','V','VI'][i%6],19,37,246,37)
    g.translate(96,0)
    outline(10,9,210,282,3)
    for(const j of [0,1])for(const k of [0,1]){
      g.save();g.translate(j?212:18,k?282:18);g.scale(j?-1:1,k?-1:1)
      g.beginPath();g.moveTo(0,43);g.quadraticCurveTo(0,0,43,0);g.stroke()
      petal(0,0,19,-pi/4,true);g.restore()
    }
    type(title,24,115,65,171)
    disc(115,157,62);emblem(115,157,i,48)
    type(press,13,115,246,150)
    g.restore()
  })
  // White value is the original leaf pigment. All veins are in the same
  // material as the blade, so their undersides cannot lose the pattern.
  g.save();g.translate(1480,8)
  const width=532,ht=912
  const l=g.createLinearGradient(0,0,width,0)
  for(const [t,a] of [[0,'#fcfce2'],[.038,'#e8efda'],[.18,'#d5e1d6'],[.36,'#eaf2e1'],[.48,'#b1cbc6'],[.501,'#a8c6c1'],[.59,'#deebd9'],[.86,'#e7ede6'],[.97,'#cedbc4'],[1,'#fffee0']])l.addColorStop(t,a)
  g.fillStyle=l;g.fillRect(0,0,width,ht)
  g.translate(width/2,ht);g.scale(1,-1)
  for(const sign of [-1,1]){
    g.save();g.scale(sign,1)
    for(let i=-1;i<12;i++){
      const y=ht*(.045+i*.094),span=116+31*Math.cos(i+sign)
      g.lineWidth=8;g.strokeStyle='#58796635'
      g.beginPath();g.moveTo(2,y-2)
      g.bezierCurveTo(47,y+33,179,y+32,268,y+span);g.stroke()
      g.strokeStyle='#ffffbbbf';g.lineWidth=4
      g.beginPath();g.moveTo(2,y+4)
      g.bezierCurveTo(47,y+39,179,y+38,268,y+span+6);g.stroke()
      g.strokeStyle='#ffffca74';g.lineWidth=2.6
      for(let j=0;j<6;j++){
        const x=j*34+40,h=y+13+.29*x
        g.beginPath();g.moveTo(x,h);g.quadraticCurveTo(x+7,h+22,x+42,h+45);g.stroke()
      }
    }
    g.restore()
  }
  g.fillStyle='#fff7a2';g.beginPath();g.moveTo(-10,0);g.lineTo(.5,ht);g.lineTo(9,0);g.fill()
  g.restore()
  // Neutral texel for the unprinted solids in the same batch.
  const map=new T.CanvasTexture(page)
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  return new T.MeshBasicMaterial({map,vertexColors:true,side:T.DoubleSide})
}
export function library({put,rnd}){
  const material=image()
  function print(g,i,spine){
    const uv=g.attributes.uv
    const x=i%4*S+9+(spine?2:98),y=Math.floor(i/4)*V+10
    for(let j=0;j<uv.count;j++){
      if(!spine&&g.attributes.normal.getX(j)>-.99){uv.setXY(j,.97,.033);continue}
      uv.setXY(j,(x+uv.getX(j)*(spine?70:226))/W,1-(y+(1-uv.getY(j))*296)/H)
    }
    g.userData.print=true
    return g
  }
  // A cover projects beyond a stack of leaves. The spine bends over the
  // signatures, with a small hinge either side and a pair of raised bands.
  function bind(cx,cy,cz,w,h,d,j,theta=0,laid=false){
    const i=(j+editions.length)%editions.length,c=editions[i][2],gold=editions[i][3]
    const t=new T.Matrix4().makeRotationY(theta)
    if(laid)t.multiply(new T.Matrix4().makeRotationZ(-pi/2))
    const panel=(geom,col,x,y,z,light=1)=>{
      geom.translate(x,y,z);geom.applyMatrix4(t)
      return put(geom,col,[cx,cy,cz],null,light)
    }
    const rect=(x,y,z,a,b,d,col,lit)=>panel(new T.BoxGeometry(a,b,d),col,x,y,z,lit)
    const thin=.0037,back=d/2-.007
    rect(0,0,0,w-.008,h-.012,d-.016,i%3===2?0xf2dab6:0xf8e6cb,1.07)
    for(const s of [-1,1]){
      const board=new T.BoxGeometry(thin,h,d-.006)
      panel(s<0&&laid?print(board,i,false):board,s<0&&laid?0xffffff:c,s*(w-thin)*.5,0,-.003,1.085)
      if(laid)rect(s*w*.21,0,-d*.5+.0075,.00097,h-.015,.001,0xc8af85)
    }
    const curve=(height,add)=>{
      const g=new T.PlaneGeometry(w,height,8),p=g.attributes.position
      for(let k=0;k<p.count;k++){
        const u=2*p.getX(k)/w
        p.setZ(k,(.0075+add)*(1-.72*u*u-.28*u**8)+add*.6)
      }
      g.computeVertexNormals();return g
    }
    panel(print(curve(h,0),i,true),0xffffff,0,0,back,1.15)
    rect(0,0,back-.002,w-.006,h-.002,.005,c)
    if(i%2===0)for(const s of [-1,1])panel(curve(.003,.00095),gold,0,s*h*.387,back,1.12)
    if(laid&&i%3===1){
      rect(-.007,h*.29,-d/2+.007,.0016,.009,.049,0xbd553e)
      rect(-.007,h*.29,-d/2-.016,.002,.011,.004,0xf7dfa4)
    }
  }
  function book(x,y,z,k,i){
    const w=.047+k*.026,h=.207+k*.101,d=.176+rnd()*.041
    bind(x+w/2,y+h/2,z,w,h,d,(i*7+5)%editions.length)
    return w+.004
  }
  function stack(x,y,z,n=3,yaw=0){
    for(let i=0;i<n;i++){
      const theta=yaw+(rnd()-.5)*.43,index=Math.floor(rnd()*editions.length)
      bind(x,y+.019+i*.038,z,.038,.245,.17,index+i,theta+(i%3===1?pi:0),true)
    }
  }
  return {book,stack,bind,material}
}

// Sample only inside the painted rectangle, including the mip footprint.
export function foliagePrint(g,uv){
  const sheet=[]
  for(let i=0;i<uv.length;i+=2)sheet.push((1486+uv[i]*520)/W,1-(916-902*uv[i+1])/H)
  g.setAttribute('uv',new T.Float32BufferAttribute(sheet,2))
  g.userData.print=true
  g.userData.leaf=true
  return g
}
