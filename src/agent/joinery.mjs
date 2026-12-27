// Co-ordinates are the finished front surface. Cabinet pieces are all
// authored facing +Z, including the pulls, then fitted to the actual case.
import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
const pi=Math.PI,tau=2*pi
const brass=0xe1b062,shine=0xffd796,bronze=0x9e5c2a,edge=0x926347,
  maple=0xd49b68,flax=0xf6cf9b,birch=0xe8b788,walnut=0x784331,ink=0x634941

export function joinery({put}){
  function face(x,y,z,yaw){
    const mat=new T.Matrix4().makeRotationY(yaw)
    function mount(g,u,v,w,color,lit=1){
      put(g.translate(u,v,w).applyMatrix4(mat),color,[x,y,z],null,lit)
    }
    function strip(a,b,d,w,h,l,c,bevel=0,rot=0,lit=1){
      const g=bevel?new RoundedBoxGeometry(w,h,l,1,bevel):new T.BoxGeometry(w,h,l)
      mount(rot?g.rotateZ(rot):g,a,b,d,c,lit)
    }
    const boss=(a,b,d,r,t,c,n=14)=>mount(new T.CylinderGeometry(r,r*.94,t,n).rotateX(pi/2),a,b,d,c)
    const bead=(a,b,d,r,l,c)=>mount(new T.SphereGeometry(1,12,7).scale(r,r,l),a,b,d,c)
    const wire=(points,r,c)=>{
      const curve=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)))
      mount(new T.TubeGeometry(curve,points.length*2,r,7,false),0,0,0,c)
    }
    const rim=(u,v,d,w,h,l,gap,c)=>{
      for(const s of [-1,1]){
        strip(u,v+s*(h-l)*.5,d,w,l,gap,c)
        strip(u+s*(w-l)*.5,v,d,l,h-2*l,gap,c)
      }
    }
    return {mount,strip,boss,bead,wire,rim}
  }
  function drawer(x,y,z,w,h,dir=0){
    const {strip,boss,wire,rim}=face(x,y,z,dir)
    // Chamfered edge, dark kerf, raised inner lip, inset veneer.
    strip(0,0,-.016,w,h,.032,dir?0xe8b788:0xd49b68,.008)
    rim(0,0,.0008,w-.031,h-.031,.005,.002,0xa67553)
    rim(0,0,.0025,w-.039,h-.039,.005,.005,flax)
    strip(0,0,.0005,w-.056,h-.056,.002,birch)
    const gap=w*.156
    for(const sign of [-1,1]){
      const u=sign*gap
      boss(u,.009,.005,.021,.007,bronze)
      boss(u,.009,.009,.017,.004,brass)
      boss(u,.009,.019,.008,.019,bronze)
      boss(u,.009,.029,.011,.009,shine)
    }
    wire([[-gap,.009,.029],[-gap*.89,-.008,.033],[-gap*.7,-.018,.039],
      [0,-.020,.041],[gap*.7,-.018,.039],[gap*.89,-.008,.033],[gap,.009,.029]],.0067,brass)
    strip(0,-.02,.041,gap*1.22,.016,.016,dir?walnut:0x668980,.006)
    for(const k of [-1,1])strip(k*gap*.57,-.02,.041,.005,.017,.017,shine,.003)
  }
  function fileBox(x,y,z,yaw,width,deep,c){
    const {strip,boss,rim}=face(x,y,z,yaw)
    strip(0,0,-deep/2,width,.253,deep,c,.01)
    strip(0,.111,-deep/2+.002,width+.007,.044,deep+.01,c,.007)
    strip(0,.09,.005,width,.005,.004,0x785444)
    strip(0,.069,.001,width-.018,.004,.003,0xcea37c)
    strip(0,.02,.003,.138,.06,.006,bronze,.002)
    strip(0,.02,.008,.122,.045,.005,0xffedcf)
    rim(0,.02,.011,.129,.054,.006,.007,brass)
    for(const s of [-1,1])boss(s*.051,.02,.011,.003,.003,edge,8)
    for(const [v,l] of [[.025,.05],[.014,.035]])strip(0,v,.011,l,.003,.001,0x9c856a)
    strip(0,-.054,.004,.099,.026,.008,0x6d4736,.004)
    strip(0,-.046,.016,.111,.02,.017,0xba7248,.005)
    for(const s of [-1,1])boss(s*.042,-.046,.025,.004,.003,shine,8)
  }
  function entry(){
    const {rim,strip,boss,bead,wire,mount}=face(-3.034,1.043,1.18,pi/2)
    rim(0,0,.0008,.871,2.054,.012,.003,edge)
    for(const y of [-.551,.436]){
      strip(0,y,.003,.731,.768,.011,0xa67553,.005)
      rim(0,y,.017,.718,.755,.032,.026,birch)
      rim(0,y,.031,.72,.757,.007,.005,flax)
      rim(0,y,.027,.669,.706,.013,.017,0xb87955)
      strip(0,y,.01,.637,.675,.023,maple,.011)
      rim(0,y,.022,.62,.657,.006,.005,birch)
    }
    for(const v of [-.74,.013,.76]){
      strip(-.445,v,.014,.019,.124,.024,edge,.006)
      for(const s of [-1,0,1])mount(new T.CylinderGeometry(.009,.009,.029,10),-.437,v+.033*s,.03,brass)
    }
    const u=.36
    strip(u,-.055,.023,.068,.174,.018,bronze,.009)
    strip(u,-.055,.034,.058,.157,.008,brass,.004)
    for(const j of [-.119,.007])boss(u,j,.039,.004,.004,bronze,8)
    boss(u,-.044,.047,.036,.02,bronze,24)
    boss(u,-.044,.057,.029,.006,shine,24)
    boss(u,-.044,.079,.015,.043,brass)
    bead(u,-.044,.097,.021,.022,brass)
    wire([[u,-.044,.096],[u-.029,-.046,.101],[u-.114,-.047,.104],[u-.133,-.038,.1]],.011,brass)
    boss(u,-.09,.04,.007,.005,walnut)
    strip(u,-.099,.04,.008,.019,.004,walnut)
  }
  function base(){
    const {strip}=face(2.692,.39,.35,-pi/2)
    // Keep the tabletop at .773 so the tray and its contact surface match.
    strip(0,.358,-.209,1.305,.05,.496,birch,.011)
    strip(0,.321,-.21,1.306,.022,.487,edge,.005)
    strip(0,-.342,-.216,1.284,.052,.454,0xb7784b,.009)
    strip(0,-.308,-.218,1.289,.013,.456,flax,.003)
    for(const s of [-1,1])strip(.623*s,.003,.005,.021,.61,.017,0xb7784b,.003)
    for(const s of [-1,1])for(const t of [-1,1])strip(.565*s,-.368,-.213+t*.149,.115,.042,.094,walnut,.007)
  }
  return {drawer,fileBox,entry,base,face}
}
