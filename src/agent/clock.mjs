import * as T from 'three'
const pi=Math.PI,tau=pi*2
const x=1.84,y=2.065
const brass=0xe1b062,beech=0xd49b68,walnut=0x784331,ink=0x453639
export function clockTime(date){
  const m=date.getMinutes(),h=date.getHours()%12
  return {hour:-(h+m/60)*tau/12,minute:-m*tau/60,read:(h||12)+':'+String(m).padStart(2,'0')}
}
// Enamel dial. Keep the ticks and lettering on a single curved wood case
// and give the hands their own local pivots above the enamel.
function enamel(){
  const c=document.createElement('canvas')
  c.width=c.height=640
  const g=c.getContext('2d');g.translate(320,320)
  const paper=g.createRadialGradient(0,0,100,0,0,320)
  paper.addColorStop(0,'#f8ebd7');paper.addColorStop(.82,'#fcf0dd');paper.addColorStop(1,'#c89969')
  g.fillStyle=paper;g.fillRect(-320,-320,640,640)
  g.textAlign='center';g.textBaseline='middle'
  for(const [r,w] of [[300,2],[249,2],[161,2],[151,1]]){
    g.lineWidth=w;g.strokeStyle='#bb8b59'
    g.beginPath();g.arc(0,0,r,0,tau);g.stroke()
  }
  for(let i=0;i<60;i++){
    const a=i*tau/60
    g.fillStyle='#553f39';g.save();g.rotate(a)
    if(i%5)g.fillRect(-1.5,-289,3,15)
    else{
      g.fillRect(-4,-294,8,33)
      g.fillStyle='#daa15b';g.fillRect(-2,-292,4,26)
      g.fillStyle='#553f39'
    }
    g.restore()
    if(i%5===0){
      g.font=(i%15?'normal 58px Georgia,serif':'bold 63px Georgia,serif')
      g.fillText(i/5||12,207*Math.sin(a),-207*Math.cos(a)+2)
    }
  }
  g.fillStyle='#557668'
  g.font='18px Georgia,serif';g.fillText('M O R I',0,-73)
  for(const side of [-1,1]){
    g.save();g.scale(side,1);g.strokeStyle='#6d8269';g.lineWidth=3
    g.beginPath();g.moveTo(-6,108);g.quadraticCurveTo(55,97,81,60);g.stroke()
    for(let i=0;i<4;i++){
      g.fillStyle=i%2?'#a3b591':'#7c967a'
      g.beginPath();g.ellipse(16+i*17,92-4*i-i*i*1.5,13,5,1.24-i*.39,0,tau);g.fill()
      g.beginPath();g.ellipse(24+i*17,111-4*i-i*i*1.5,11,4,.31-i*.19,0,tau);g.fill()
    }
    g.restore()
  }
  const tex=new T.CanvasTexture(c)
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4
  return tex
}
export function wallClock({room,groups,put,ball,cyl,ring,batch,limit}){
  const mount=-2.737
  cyl(x,y,mount,.265,.091,walnut,.265,[pi/2,0,0],56)
  const shape=[[.245,.032],[.245,.06],[.251,.072],[.262,.079],[.274,.079],[.287,.07],[.297,.048],[.3,.012],[.297,-.025],[.285,-.034],[.264,-.037]]
  const wood=new T.LatheGeometry(shape.map(p=>new T.Vector2(...p)),64).rotateX(pi/2)
  put(wood,beech,[x,y,mount])
  for(const [r,h,t,c] of [[.294,.052,.005,walnut],[.245,.061,.004,brass],[.265,.079,.003,brass],[.281,.075,.003,walnut]])
    ring(x,y,mount+h,r,t,c)
  cyl(x,y,-2.665,.017,.043,walnut,.021,[pi/2,0,0],22)
  ball(x,y,-2.638,.013,.013,.008,brass)
  batch('clockCase',limit)
  const dial=new T.Mesh(new T.CircleGeometry(.247,80),new T.MeshBasicMaterial({map:enamel(),color:0xf2f2ff}))
  dial.position.set(x,y,-2.687)
  dial.name='clockFace';dial.userData.limit=limit;dial.userData.entityId='clock'
  room.add(dial);groups.push(dial)
  function hand(name,r,length,z,color){
    const path=new T.Shape()
    path.moveTo(-.6*r,-.035);path.lineTo(-r,length*.68)
    path.lineTo(0,length);path.lineTo(r,length*.68);path.lineTo(.6*r,-.035);path.closePath()
    put(new T.ExtrudeGeometry(path,{depth:.002,bevelThickness:.0006,bevelSize:.0006,bevelSegments:1}),color,[x,y,z],null,1.28)
    cyl(x,y-.035,z,.009,.004,color,.009,[pi/2,0,0],12)
    const o=batch(name,limit)
    o.geometry.translate(-x,-y,-z);o.position.set(x,y,z)
    o.userData.movable=true;o.userData.entityId='clock'
    return o
  }
  const hour=hand('hour',.009,.129,-2.67,ink)
  const minute=hand('minute',.0057,.216,-2.66,0x855033)
  let shown
  // Update with rendering, without running a room-wide animation at rest.
  return ()=>{
    const t=clockTime(new Date())
    if(shown!==t.read){
      hour.rotation.z=t.hour;minute.rotation.z=t.minute;shown=t.read
    }
    return shown
  }
}
