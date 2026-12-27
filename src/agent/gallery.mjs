// Original prints and view, rendered as part of the 3D room. The atlas uses
// a two-pixel inset plus a matt so the neighbouring paintings never bleed in.
import * as T from 'three'
const tau=Math.PI*2,pi=Math.PI
const clamp=T.MathUtils.clamp
const maple=0xd59864,walnut=0x784331,birch=0xf6cf9b,polish=0xb17c4b,ivory=0xfff2db,brass=0xc38437
export async function loadArt(){
  const loader=new T.TextureLoader()
  const get=async key=>{
    const tex=await loader.loadAsync('./agent/art/'+key+'.webp?v='+window.__bundleId)
    tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4
    return tex
  }
  const [coast,prints]=await Promise.all([get('coast'),get('postcards')])
  return {coast,prints}
}
// A curtain panel is one textile surface. Its seams, woven stripes and
// valance share the same fold function, shrinking under the braided cord.
function drape(side,put,bar,ball,ring,box){
  const x=-1.05+side*.973
  const fold=(u,v)=>{
    const t=v-.775
    const cinch=Math.exp(-280*t*t)
    const b=clamp(t*6,0,1),hem=b*b*(3-2*b)
    const g=1-Math.pow(1-clamp(v/.77,0,1),2)
    const span=.402-.193*g-.092*cinch+.14*hem
    const p=u*5.4*tau+.5*Math.sin(3*v+u*2.4)-.2
    const ripple=Math.cos(p)+.16*Math.sin(2*p+.3)
    return [x+side*((u-.5)*span-.138+.135*g+.02*cinch),
      2.802-1.752*v+.019*(1-v)*Math.cos(u*tau*6)+.024*hem*(.62*ripple-u),
      -2.399+.036*g+(.043+.016*(1-v)-.026*cinch+.012*hem)*ripple + .004*Math.sin(p*2.54+v*13)]
  }
  const surface=(a,b,c,d,ySegments,xSegments,offset,paint,lit)=>{
    const ps=[],idx=[]
    for(let i=0;i<=ySegments;i++){
      const v=c+(d-c)*i/ySegments
      for(let j=0;j<=xSegments;j++){
        const p=fold(a+(b-a)*j/xSegments,v)
        ps.push(p[0],p[1],p[2]+offset)
        if(i&&j){
          const q=i*(xSegments+1)+j,r=q-xSegments-1
          if(side<0)idx.push(r-1,q-1,q,r-1,q,r)
          else idx.push(r-1,q,q-1,r-1,r,q)
        }
      }
    }
    const geom=new T.BufferGeometry()
    geom.setAttribute('position',new T.Float32BufferAttribute(ps,3))
    geom.setIndex(idx);geom.computeVertexNormals()
    put(geom,paint,[0,0,0],null,lit)
  }
  surface(0,1,0,1,29,78,0,0xf0c599,1.03)
  // At the edge nearest the glass the lining peeks out.
  surface(-.041,.012,.014,.994,29,5,-.006,ivory,1.15)
  for(const [u,w,c] of [[.012,.019,0xffedae],[.052,.006,0xffedc5],[.974,.008,0xfbd9a2]])surface(u,u+w,0,1,29,2,.003,c,1)
  for(const [v,h,c] of [[0,.033,0xe2af7a],[.037,.003,0xfcebc5],[.957,.005,0xffebbe],[.982,.014,0xdaa370]])surface(0,1,v,v+h,2,78,.004,c,1)
  for(let i=0;i<=6;i++){
    const [cx]=fold(i/6,.001)
    ring(cx,2.827,-2.405,.036,.0045,brass,[0,Math.PI/2,0])
    box(cx,2.786,-2.408,.022,.056,.018,0xe3ae79,.003)
  }
  const knot=fold(.54,.777),[cx,cy]=knot
  for(const dz of [-.013,.013]){
    let p=null
    for(let i=0;i<=15;i++){
      const t=i/15*pi,r=[cx-.097*Math.cos(t),cy+dz-.021*Math.sin(t),-2.356+.043*Math.sin(t)]
      if(p)bar(p,r,.009,0xb4794b)
      p=r
    }
  }
  for(const s of [-1,1]){
    const tx=cx+.037*s,ty=cy-.099-.026*s
    bar([cx,cy-.015,-2.313],[tx,ty,-2.304],.005,polish)
    ball(tx,ty,-2.304,.016,.019,.016,brass)
    for(let j=-2;j<3;j++)bar([tx,ty-.01,-2.304],[tx+j*.009,ty-.077+Math.abs(j)*.005,-2.299],.006,0xb67c41)
  }
  ball(cx,cy-.018,-2.316,.028,.027,.025,0xc89253)
}
export function gallery({room,groups,box,bar,ring,ball,put},textures){
  const mat=new T.MeshBasicMaterial({map:textures.prints,color:0xfdf7f4})
  function surface(g,m,name,pos,yaw,limit){
    const mesh=new T.Mesh(g,m)
    mesh.name=name;mesh.position.set(...pos);mesh.rotation.y=yaw;mesh.renderOrder=-4
    mesh.userData.limit=limit;room.add(mesh);groups.push(mesh)
    return mesh
  }
  function picture(x,y,z,w,h,r=0,tile=0){
    const a=[0,r,0],cs=Math.cos(r),sn=Math.sin(r)
    const xyz=(u,v,d)=>[x+cs*u+sn*d,y+v,z-sn*u+cs*d]
    const rect=(u,v,d,b,t,c,thick=.009,radius=.002,lit=1)=>box(...xyz(u,v,d),b,t,thick,c,radius,a,lit)
    const unit=Math.min(w,h),rim=.039*unit
    rect(0,0,0,w,h,walnut,.038,.008)
    rect(0,0,.018,w-.009,h-.009,polish)
    rect(0,0,.024,w-.026,h-.026,0xf8cf9d)
    rect(0,0,.029,w-.042,h-.042,0xab794c)
    rect(0,0,.033,w-2*rim,h-2*rim,0xfff4e0,.007,.002,1.07)
    const aWidth=w-rim*5,aHeight=h-rim*5.6
    const q=Math.min(aWidth,aHeight)
    const W=.31*aWidth+.69*q,H=.31*aHeight+.69*q
    rect(0,.012,.035,W+.012,H+.012,0xb99a75)
    const g=new T.PlaneGeometry(W,H),uv=g.attributes.uv
    for(let i=0;i<uv.count;i++){
      const u=uv.getX(i),v=uv.getY(i)
      uv.setXY(i,((tile%3)+.008+.984*u)/3,(1-Math.floor(tile/3)+.008+.984*v)/2)
    }
    surface(g,mat,'print-'+tile,xyz(0,.012,.042),r,[-sn,0,-cs])
    // Inlaid bevel and tiny mitres catch the afternoon light.
    for(const s of [-1,1]){
      rect(0,s*(h/2-.012),.029,w-.026,.004,0xffde97)
      rect(s*(w/2-.012),0,.028,.004,h-.028,0xffdaa1)
    }
  }
  function windowBay(){
    const sky=new T.MeshBasicMaterial({map:textures.coast})
    // Ray direction scrolls the distant panorama behind a fixed opening.
    // The inset bounds remain inside the image even grazing the wall.
    sky.userData.feature='sky-2'
    sky.onBeforeCompile=s=>{
      s.vertexShader='varying vec3 bayRay;\n'+s.vertexShader.replace('#include <project_vertex>',
        '#include <project_vertex>\nbayRay=(modelMatrix*vec4(transformed,1.)).xyz-cameraPosition;')
      s.fragmentShader='varying vec3 bayRay;\n'+s.fragmentShader.replace('#include <map_fragment>',`
        vec3 ray=normalize(bayRay);
        vec2 uv=vec2(.48,.482)+(vMapUv-.5)*vec2(.565,.71)+ray.xy*vec2(.19,.126);
        vec3 coast=texture2D(map,uv).rgb;
        diffuseColor.rgb=coast*.95+vec3(.055,.048,.043);
      `)
    }
    box(-1.05,1.86,-2.735,2.093,1.862,.11,polish,.016)
    box(-1.05,1.86,-2.699,2.05,1.82,.088,ivory,.012)
    surface(new T.PlaneGeometry(1.962,1.734),sky,'open-sea',[-1.05,1.86,-2.644],0,[0,0,-1])
    for(const x of [-2.035,-.065]){
      box(x,1.86,-2.632,.058,1.77,.111,birch,.007)
      box(x,1.86,-2.582,.041,1.703,.042,ivory,.004)
    }
    for(const x of [-1.38,-.72]){
      box(x,1.86,-2.605,.031,1.744,.06,0xf2cfac,.004)
      box(x,1.86,-2.569,.019,1.74,.016,0xfff0d2,.004)
    }
    for(const y of [1.009,1.576,2.149,2.711]){
      box(-1.05,y,-2.593,2.002,.034,.051,0xebc99c,.003)
      box(-1.05,y+.006,-2.565,1.995,.023,.014,ivory,.003)
    }
    for(const x of [-1.379,-.721]){
      box(x,1.589,-2.552,.038,.078,.013,polish,.007)
      bar([x,1.59,-2.55],[x,1.59,-2.542],.009,brass)
      bar([x,1.59,-2.542],[x+.072,1.59,-2.542],.007,brass)
    }
    box(-1.05,.971,-2.537,2.192,.067,.538,birch,.012)
    box(-1.05,.924,-2.615,2.12,.052,.182,maple,.007)
    for(const x of [-1.81,-.31])bar([x,.942,-2.414],[x,.802,-2.77],.029,polish)
    bar([-2.267,2.846,-2.400],[.167,2.846,-2.400],.014,walnut)
    for(const s of [-1,1]){
      const x=-1.05+s*1.213
      ball(x,2.846,-2.400,.037,.032,.032,brass)
      bar([x-s*.08,2.846,-2.400],[x-s*.08,2.846,-2.78],.011,walnut)
      drape(s,put,bar,ball,ring,box)
    }
  }
  return {picture,windowBay}
}
