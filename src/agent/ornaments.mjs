// Curved silk, scallops and a soft toy. Every surface is merged into the
// matching wall or furnishing batch. They share the room's shadow bake.
import * as T from 'three'
const pi=Math.PI,tau=pi*2
const sugar=0xfff8f1,pink=0xf7829d,rouge=0xc45574,cocoa=0x693d3c,gilt=0xe1b062
export function atelier({put,box,ball,bar,cyl,ring}){
  const line=(points,width,c,count=points.length)=>{
    const spline=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    put(new T.TubeGeometry(spline,count,width,5,false),c,[0,0,0])
  }
  function sheet(rows,cols,at,color){
    const grid=[],index=[]
    for(let i=0;i<=rows;i++)for(let j=0;j<=cols;j++){
      grid.push(...at(i/rows,j/cols))
      const k=i*(cols+1)+j,a=k-cols-1
      if(i&&j)index.push(a-1,k-1,k,a-1,k,a)
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(grid,3))
    g.setIndex(index);g.computeVertexNormals()
    put(g,color,[0,0,0])
  }
  function bow(x,y,z,width,angle=0,dyed=pink,trim=rouge){
    const a=Math.sin(angle),b=Math.cos(angle)
    const point=(u,v,w)=>[x+width*(u*b-v*a),y+width*(u*a+v*b),z+w*width]
    for(const s of [-1,1]){
      const band=(t,v)=>{
        const curl=Math.sin(t*pi),lobe=Math.sin(t*tau)
        const u=.036+.45*curl,swell=.065+.116*curl
        const height=.155*curl+(2*v-1)*swell+.013*Math.cos(v*pi*2)*curl
        return point(s*(u-.036*(2*v-1)*curl),height,.032+.143*lobe+.022*Math.cos(v*tau)*curl)
      }
      const end=(u,v)=>{
        const t=u*(1-.145*(1-Math.abs(v*2-1)))
        return point(s*(.037+.263*t+.028*Math.sin(pi*t)+(v-.5)*(.131+.079*t)),
          -.415*t+.106*(v-.5)*t,-.041+.052*Math.sin(1.7*pi*t)-.016*Math.cos(pi*2*v))
      }
      sheet(14,6,band,dyed)
      sheet(7,6,end,dyed)
      for(const v of [0,1]){
        line(Array.from({length:12},(_,j)=>band(j/11,v)),width*.012,trim)
        line(Array.from({length:7},(_,j)=>end(j/6,v)),width*.011,trim)
      }
      line(Array.from({length:7},(_,j)=>end(1,j/6)),width*.01,trim)
      line([band(.03,.64),band(.106,.73),band(.185,.72),band(.222,.654)],width*.008,0xffc8cf,7)
    }
    box(x,y,z+.08*width,.196*width,.212*width,.23*width,trim,.075*width,[0,0,angle])
    ball(x,y,z+.153*width,width*.085,width*.083,width*.081,dyed)
    ball(...point(-.023,.024,.217),width*.024,width*.021,width*.018,sugar)
  }
  function fringe(x,y,z,r,count){
    const f=pi*r/count
    const at=(u,v)=>{
      const t=tau*v,w=.5+.5*Math.cos(t*count)
      const rad=r+f*(.022+.076*w+u*.237)
      return [x+rad*Math.sin(t),y+.006-f*u*(.55+.46*w),z+rad*Math.cos(t)]
    }
    sheet(3,count*6,at,sugar)
    line(Array.from({length:count*6+1},(_,j)=>at(1,j/(count*6))),.0026,rouge)
    ring(x,y+.003,z,r+.003,.005,gilt,[pi/2,0,0])
  }
  function valance(){
    // Two overlapping draped swags over the moving, sheer inner panels.
    for(const s of [-1,1]){
      const x=-1.05+.516*s
      const silk=(v,u,hem=0)=>{
        const t=Math.sin(u*pi),fold=Math.cos(6*pi*v+1.36*u*tau)
        const drape=.089+.189*t
        return [x+(u-.5)*1.047,2.799-v*drape+.009*fold-hem,
          -2.281+.047*t+.011*fold+.029*Math.sin(v*pi)]
      }
      sheet(18,27,silk,0xf0c599)
      sheet(2,60,(v,u)=>silk(1,u,v*(.042+.014*Math.cos(tau*10*u))),sugar)
      for(const v of [.08,.92,1])line(Array.from({length:28},(_,i)=>silk(v,i/27)),.0055,v===1?rouge:sugar)
      bow(-1.05+s*.99,1.419,-2.278,.237,s*.09)
    }
    bow(-1.05,2.71,-2.181,.306,-.04,0xd75f83,0x98435f)
  }
  function moulding(){
    for(let j=0;j<9;j++){
      const x=(j-4)*.704
      for(const s of [-1,1]){
        box(x+s*.291,.383,-2.74,.021,.496,.023,0xf4d6d4,.006)
        box(x,.383+s*.24,-2.74,.599,.021,.023,0xf4d6d4,.006)
      }
    }
    for(const y of [.649,.766,2.908])box(0,y,-2.739,6.4,.01,.018,0xcd8e81,.003)
    for(const y of [.631,.787,2.929])box(0,y,-2.73,6.4,.023,.031,0xfff8ed,.004)
  }
  const star=(x,y,z,r,phase)=>{
    const rim=Array.from({length:10},(_,i)=>{
      const t=i*pi/5+phase,m=r*(i%2?.51:1)
      return [m*Math.sin(t),m*Math.cos(t),0]
    })
    const coords=[]
    for(let i=0;i<10;i++)coords.push(0,0,r*.34,...rim[(i+1)%10],...rim[i])
    const points=new T.BufferGeometry()
    points.setAttribute('position',new T.Float32BufferAttribute(coords,3))
    points.computeVertexNormals()
    put(points,0xffd796,[x,y,z],null,1.32)
  }
  function garland(){
    const points=[[.099,2.683],[1.199,2.531],[2.513,2.761],[3.189,2.52]]
    for(let i=0;i<points.length-1;i++){
      const [x,y]=points[i],[x1,y1]=points[i+1],span=x1-x
      const at=t=>[x+t*span,y+(y1-y)*t-.113*span*4*t*(1-t),-2.693+.048*Math.sin(pi*t)]
      line(Array.from({length:11},(_,j)=>at(j/10)),.0039,0xbf8274,19)
      const n=Math.round(span*7)
      for(let j=0;j<n;j++){
        const t=(j+.5)/n
        const [u,v,w]=at(t)
        if(j%3===1){
          const h=.055+.023*Math.sin(12*t)
          bar([u,v,w],[u,v-h,w],.0027,gilt)
          star(u,v-h-.029,w,.045,Math.sin(7*t+i)*.38)
        }else{
          ball(u,v,w,.016,.017,.016,j%2===1?0xffe7aa:0xfba1b0)
        }
      }
    }
  }
  // The wall faces -Z. Keep the mobile against the panelling, clear of
  // the pillow and outside the swept volume of the seated character.
  function nightWall(){
    for(let j=0;j<9;j++){
      const x=(j-4)*.704
      for(const s of [-1,1]){
        box(x+s*.291,.383,2.742,.021,.496,.023,0xf4d6d4,.006)
        box(x,.383+s*.24,2.742,.599,.021,.023,0xf4d6d4,.006)
      }
    }
    for(const [y,h,col] of [[.668,.011,0xcd8e81],[.649,.026,sugar],[.755,.018,sugar],[.775,.009,0xd9a19c]]){
      box(0,y,2.717,6.4,h,.022,col,.004)
    }
    const x=-2.56,z=2.659
    const curve=t=>[x-.335*t,1.685+.093*t*t,z-.012*Math.cos(t*pi)]
    line(Array.from({length:19},(_,i)=>curve(i/9-1)),.0047,0xbc7573)
    for(let i=-2;i<=2;i++){
      const k=Math.abs(i),top=curve(i*.466)
      const h=[.089,.235,.181][k]
      const foot=[top[0],top[1]-h,top[2]]
      bar(top,foot,.0031,0xd99872)
      for(let j=0;j<4;j++){
        const t=j/4
        ball(top[0],top[1]-t*h,top[2],.0095,.01,.0095,j%2?pink:0xfff0bf)
      }
      if(k){
        star(foot[0],foot[1]-.049,foot[2],k===1?.061:.042,.247*i)
        const q=foot[1]-.093
        bar([foot[0],q,foot[2]],[foot[0],q-.048,foot[2]],.0025,0xd9a389)
        ball(foot[0],q-.049,foot[2],.013,.018,.013,0xf08ca5)
      }else{
        const shape=new T.Shape()
        shape.moveTo(.067,.104)
        shape.bezierCurveTo(-.058,.165,-.172,.043,-.107,-.068)
        shape.bezierCurveTo(-.073,-.13,.029,-.15,.092,-.074)
        shape.bezierCurveTo(-.044,-.105,-.071,.069,.067,.104)
        const moon=new T.ExtrudeGeometry(shape,{depth:.035,bevelThickness:.0055,bevelSize:.005,bevelSegments:3,curveSegments:18})
        const y=foot[1]-.12
        put(moon,0xffd590,[x,y,foot[2]+.02],[0,pi,.13],1.27)
        star(x-.064,y+.011,foot[2],.042,.15)
        line([[x+.083,y+.049,z-.037],[x+.098,y+.002,z-.037],[x+.073,y-.064,z-.037]],.0038,sugar,12)
        ball(x+.049,y-.064,z-.037,.023,.009,.007,0xffa599)
        ball(x+.073,y-.032,z-.037,.006,.009,.006,cocoa)
      }
    }
    for(const s of [-1,1]){
      const [u,v,w]=curve(s)
      bar([u,v,2.788],[u,v,w],.011,0xc18375)
      ball(u,v,w,.022,.019,.018,pink)
    }
  }
  function rabbit(x,y,z,size){
    const spot=(u,v,w)=>[x+u*size,y+v*size,z+w*size]
    const orb=(u,v,w,a,b,d,c,tilt=0)=>ball(...spot(u,v,w),size*a,size*b,size*d,c,[0,0,tilt])
    const fur=0xfffaf5
    orb(0,.286,0,.29,.271,.251,fur)
    orb(0,.659,0,.366,.326,.267,fur)
    for(const s of [-1,1]){
      const tilt=.3*s
      orb(.334*s,.537,-.011,.135,.331,.109,fur,tilt)
      orb(.344*s,.506,.069,.082,.247,.043,0xffd0d6,tilt)
      orb(.166*s,.118,.137,.149,.125,.133,fur)
      orb(.153*s,.108,.245,.083,.063,.029,0xffd3dd)
      orb(.153*s,.694,.245,.051,.068,.025,0x54252a)
      orb(.153*s,.67,.262,.036,.034,.015,0xbb6637)
      orb(.153*s-.011,.718,.271,.02,.019,.011,0xfffdf9)
      orb(.153*s+.019,.679,.277,.008,.008,.006,0xffedbe)
      orb(.205*s,.594,.222,.063,.027,.013,0xff9ca9,tilt*.45)
      line([spot(0,.605,.269),spot(.032*s,.582,.26),spot(.058*s,.601,.259)],size*.0068,cocoa,6)
      orb(.197*s,.317,.196,.082,.131,.092,fur,.73*s)
    }
    orb(0,.625,.265,.031,.02,.016,0xce6e7e)
    bow(...spot(-.227,.892,.18),size*.492,.38)
    orb(0,.262,.272,.152,.153,.122,0xe54959)
    for(let i=0;i<5;i++){
      const a=tau*i/5
      orb(.095*Math.sin(a),.384,.272+.084*Math.cos(a),.043,.036,.063,0x79a275,.9*Math.sin(a))
      orb(.107*Math.sin(a),.266+.089*Math.cos(a),.362,.011,.019,.012,0xffd674)
    }
  }
  return {bow,rabbit,valance,garland,moulding,fringe,nightWall}
}
