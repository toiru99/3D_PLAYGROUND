// Two room-space depth bakes. Sun visibility follows the window and its
// mullions, diffuse contact looks down from the ceiling. Their resolution
// is independent of camera distance, camera motion and character shadow maps.
import * as T from 'three'
const V=(...args)=>new T.Vector3(...args)
const daylight=V(-.54,.91,-1).normalize()
const wood=new Set([0xd49b68,0xb7784b,0xe8b788,0x926347,0xa67553,0x9b693e,0xb87955,0x945947,0xd99a68,0xb17c4b,0xd59864,0x784331,0xf6cf9b])
const wall=new Set([0xf5e6d1,0xd9c6af,0xf6e5c8,0xf4e5d3])
const textile=new Set([0xfff1e5,0xffeedc,0xa4b7a7,0xa8b9ad,0xd79885,0x91a493,0x668980,0x94ac9b,0xdca797,0xb5c4ae,0xa4b9a7,0xe3b080,0xf4dcc0,0xf0c599,0xfff0d9])
const alloy=new Set([0xe1b062,0xffd796,0xe0af60,0x9e5c2a,0xc38437,0xcc8c42,0xcc9248])
const enamel=new Set([0x76b4a9,0x5a857d,0x61768c,0xb87351,0xc27659])
export const materialKind=c=>wood.has(c)?1:wall.has(c)?2:textile.has(c)?3:alloy.has(c)?4:enamel.has(c)?5:0
function bake(renderer,room,dir,size,sun=false){
  const depth=new T.DepthTexture(size,size,T.UnsignedIntType)
  depth.format=T.DepthFormat
  const target=new T.WebGLRenderTarget(size,size,{depthTexture:depth,depthBuffer:true,stencilBuffer:false})
  const r=4.34,cam=new T.OrthographicCamera(-r,r,r,-r,.05,12)
  const center=V(0,.96,0)
  cam.position.copy(center).addScaledVector(dir,6.12)
  cam.lookAt(center);cam.updateMatrixWorld()
  const matrix=new T.Matrix4().multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse)
  const scene=new T.Scene()
  const ink=new T.MeshDepthMaterial({colorWrite:false,side:T.DoubleSide})
  for(const src of room.children){
    if(!src.isMesh||src.name==='ceiling'||src.name==='floor'||src.name==='open-sea'||src.name==='wallsRear')continue
    if(sun&&src.name==='window')continue
    if(src.userData.movable)continue
    const piece=new T.Mesh(src.geometry,ink)
    piece.position.copy(src.position);piece.quaternion.copy(src.quaternion)
    scene.add(piece)
  }
  const last=renderer.getRenderTarget(),sh=renderer.shadowMap.enabled
  try{
    renderer.shadowMap.enabled=false
    renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,cam)
  }finally{
    renderer.setRenderTarget(last);renderer.shadowMap.enabled=sh
    ink.dispose();scene.clear()
  }
  return {target,matrix,depth}
}
// Both mats share the same room origin. The actor moves through the room
// even while a floating origin is used by the rendering camera.
export function furnish(renderer,room,materials,contact){
  let sunlight,overhead
  const lamp={value:1},lightWidth={value:1}
  const uniform={heelShade:{value:contact.soles},contactMap:{value:contact.texture},sunVector:{value:daylight},sunMap:{value:null},sunProj:{value:new T.Matrix4()},
    topMap:{value:null},topProj:{value:new T.Matrix4()},worldOrigin:{value:room.position},lampOn:lamp,lightWidth}
  function rebuild(){
    sunlight?.target.dispose();overhead?.target.dispose()
    sunlight=bake(renderer,room,daylight,1536,true)
    overhead=bake(renderer,room,V(.174,1,.37).normalize(),1536)
    uniform.sunProj.value.copy(sunlight.matrix);uniform.sunMap.value=sunlight.depth
    uniform.topProj.value.copy(overhead.matrix);uniform.topMap.value=overhead.depth
  }
  rebuild()
  renderer.domElement.addEventListener('webglcontextrestored',rebuild)
  for(const [mat,floor] of materials){
    mat.userData.feature=floor?'floor-light-v2':'sunlight-v2'
    mat.onBeforeCompile=s=>{
      Object.assign(s.uniforms,uniform)
      s.vertexShader=`uniform vec3 worldOrigin;
        varying vec3 interior;
        varying vec4 paper;
        `+(floor?'':'attribute vec4 fabric;\n')+s.vertexShader.replace('#include <project_vertex>',`
          #include <project_vertex>
          interior=(modelMatrix*vec4(transformed,1.)).xyz-worldOrigin;
          paper=${floor?'vec4(0.,1.,0.,-1.)':'fabric'};
        `)
      s.fragmentShader=lightCode+s.fragmentShader.replace('#include <opaque_fragment>',`
        outgoingLight=lightInterior(outgoingLight);
        #include <opaque_fragment>
      `)
    }
  }
  return (value,opening=1)=>{lamp.value=value?1:0;lightWidth.value=opening}
}
const lightCode=`
uniform vec3 worldOrigin;
varying vec3 interior;
varying vec4 paper;
uniform vec3 sunVector;
uniform mat4 sunProj,topProj;
uniform sampler2D sunMap,topMap,contactMap;
uniform vec4 heelShade[16];
uniform float lampOn,lightWidth;
float roomNoise(vec2 v){
  vec3 p=fract(vec3(v.xyx)*vec3(.1021,.1087,.1187));
  p+=dot(p,p.yzx+34.43);
  return fract(p.x*p.y+p.z);
}
float roomOcclusion(sampler2D map,vec3 p,vec2 stepUV,float bias,float falloff){
  float dh=p.z-texture2D(map,p.xy+stepUV).x;
  return smoothstep(bias,bias+.0009,dh)*(1.-smoothstep(falloff,falloff*3.1,dh));
}
float sampleShade(sampler2D map,mat4 proj,vec3 sun,vec3 n,float spread,float dist){
  // The depth increases in metres along each light ray. A small
  // slope-aware bias avoids self acne without detaching contact.
  vec3 p=(proj*vec4(interior+.002*n,1.)).xyz*.5+.5;
  if(min(min(p.x,p.y),min(1.-p.x,1.-p.y))<.003)return 0.;
  float f=abs(dot(n,sun));
  float bias=.00054+.0027*(1.-f)*(1.-f);
  vec2 du=vec2(1.,.43)*spread;
  vec2 dv=vec2(-du.y,du.x);
  float a=roomOcclusion(map,p,vec2(0.),bias,dist)*.28;
  float m=bias+1.77*spread*(1.-f);
  a+=.18*(roomOcclusion(map,p,du,m,dist)+roomOcclusion(map,p,-du,m,dist)
      +roomOcclusion(map,p,dv,m,dist)+roomOcclusion(map,p,-dv,m,dist));
  return a;
}
float pane(vec2 x){
  vec2 q=(x-vec2(-1.05,1.86))/vec2(1.978,1.719)+.5;
  vec2 edge=smoothstep(vec2(-.025),vec2(.02),min(q,1.-q));
  vec2 bars=abs(fract(q*3.+.5)-.5);
  float openArea=1.-smoothstep(-.046,.046,abs(q.x-.5)-lightWidth*.527);
  return edge.x*edge.y*mix(.26,1.,smoothstep(.012,.059,min(bars.x,bars.y)))*mix(.062,1.,openArea*smoothstep(.0,.083,lightWidth));
}
vec3 lightInterior(vec3 albedo){
  float fac=paper.w;
  vec3 p=interior;
  vec3 n=paper.xyz*inversesqrt(max(dot(paper.xyz,paper.xyz),.0001));
  vec3 norm=abs(n);
  vec3 weight=pow(norm,vec3(4.));
  weight/=max(.0001,dot(vec3(1.),weight));
  vec2 tex=(p.xy*weight.z+p.zy*weight.x+p.xz*weight.y);
  float grain=roomNoise(floor(tex*357.))-.5;
  float span=max(length(fwidth(tex)),.00001);
  float edgeGrain=1.-smoothstep(.0017,.013,span);
  float dye=1.+grain*.038*edgeGrain;
  if(fac>.5&&fac<1.5){
    float u=tex.y*160.+1.95*sin(tex.x*9.+sin(tex.y*51.))+2.1*sin(3.2*tex.x+tex.y*4.);
    dye+=.037*sin(1.8*u)+.018*sin(.34*u)+edgeGrain*.022*sin(4.34*u);
  }else if(fac>1.5&&fac<2.5&&abs(n.y)<.1&&p.y>.74){
    // Narrow woven stripes and a small quatrefoil repeat. Both are sampled
    // in wall coordinates so the print never scrolls when the camera moves.
    float across=norm.z>.5?p.x:p.z;
    float stripe=abs(fract(across/.177)-.5);
    float fade=1.-smoothstep(.009,.036,span);
    float satin=(1.-smoothstep(.21,.235,stripe))*fade;
    float silk=(1.-smoothstep(.005,.025,abs(stripe-.263)))*fade;
    vec2 rep=vec2(across/.354,p.y/.29);
    rep.x+=.5*mod(floor(rep.y),2.);
    vec2 q=abs(fract(rep)-.5)*vec2(1.22,1.);
    float petal=length(q-vec2(.033,.033));
    float flower=(1.-smoothstep(.025,.04,petal))*fade;
    albedo*=1.-satin*vec3(.009,.069,.063)-silk*vec3(.06,.125,.131)-flower*vec3(.04,.15,.12);
  }else if(fac>2.5&&fac<3.5){
    dye+=.024*edgeGrain*(sin(960.*tex.x)+cos(1090.*tex.y))+.04*sin(37.*tex.x+tex.y*3.)*sin(24.*tex.y);
  }
  vec3 skyLight=normalize(vec3(.174,1.,.37));
  float facing=dot(skyLight,n);
  float ao=facing>.145?sampleShade(topMap,topProj,skyLight,n,.00218,.032)*smoothstep(.145,.52,facing):0.;
  float above=max(0.,(p.z+2.56));
  float direct=pane(p.xy+above*vec2(-.54,.91))*smoothstep(.0,.09,above);
  float lightFace=max(0.,dot(sunVector,n));
  if(direct>.001)direct*=smoothstep(.016,.27,lightFace)*(1.-sampleShade(sunMap,sunProj,sunVector,n,.00172,.42));
  float side=max(0.,.33*n.y-.24*n.x+.11*n.z);
  float corner=1.-smoothstep(.01,.39,min(3.20-abs(p.x),2.79-abs(p.z)));
  float lower=1.-smoothstep(.01,.32,p.y);
  float shadow=ao*.36+lower*.048+corner*lower*.157;
  // Very soft cool bounce plus warm diffuse from the sky-side wall.
  float windowFill=exp(-.47*(abs(p.x+1.1)+max(0.,p.z+2.39)))*(.47+.53*n.y);
  vec3 bounced=vec3(.914,.913,.978)+vec3(.27,.23,.186)*side+vec3(.31,.27,.21)*windowFill;
  if(fac>1.5&&fac<2.5)bounced+=.06*clamp(p.y,.0,2.1);
  vec3 sunlit=vec3(.44,.328,.184)*direct*(.174+1.02*lightFace);
  vec3 fromLamp=vec3(-1.649,1.18,-2.267)-p;
  float lightPool=lampOn*(1.-smoothstep(.12,.67,length(fromLamp)))*smoothstep(-.09,.084,fromLamp.y);
  vec3 lampLight=vec3(.83,.444,.127)*lightPool;
  bounced*=mix(vec3(.816,.848,.931),vec3(1.),lightWidth);
  vec3 color=albedo*(bounced*(1.-vec3(.93,1.,1.08)*shadow)+sunlit+lampLight)*dye;
  if(fac>5.5){
    // Thin, slightly translucent blades retain colour under backlighting.
    float through=max(0.,-dot(n,sunVector));
    color+=albedo*vec3(.36,.34,.11)*(.46+through);
    color+=vec3(.012,.023,.012)*smoothstep(.06,.35,n.y);
  }else if(fac>3.5){
    // Broad highlights from the panes give glazed pots and turned brass
    // a different response from sawn wood. Fade below one screen pixel.
    vec3 eye=normalize(cameraPosition-worldOrigin-p);
    vec3 halfDir=normalize(eye+normalize(vec3(-1.2,2.3,-2.43)-p));
    float sheen=pow(max(0.,dot(n,halfDir)),fac<4.5?31.:64.);
    float rim=pow(1.-min(1.,abs(dot(n,eye))),3.);
    vec3 tint=fac<4.5?vec3(.89,.68,.34):vec3(.67,.81,.9);
    vec3 reflected=reflect(-eye,n);
    float strip=1.-smoothstep(.061,.24,abs(reflected.y-.36));
    float edge=1.-smoothstep(.012,.087,abs(reflected.y+.15));
    float highlight=fac<4.5?.45*strip+.16*edge:.09*strip;
    color+=(1.-.6*shadow)*tint*(.45*sheen+.15*rim+.032*edgeGrain+highlight);
    if(fac<4.5)color*=.775+.29*smoothstep(-.56,.31,reflected.y);
  }
  // A muted line of cocoa at grazing angles outlines curved cloth and trim.
  // Keep pale surfaces separate with rose and lilac in the bounced light.
  if(fac>=0.&&fac<5.5){
    vec3 eye=normalize(cameraPosition-worldOrigin-p);
    float contour=1.-smoothstep(.03,.34,abs(dot(eye,n)));
    if(fac<1.5||fac>2.5){
      color=mix(color,color*vec3(.53,.43,.45),contour*.67);
      color*=.965+.073*smoothstep(.0,.18,n.y-.24*n.x-.035);
    }
  }
  // Contact darkens the actual displaced fabric, including seams and
  // mattress depressions. Never draw overlapping planes on top of it.
  vec4 level=texture2D(contactMap,p.xz/vec2(6.4,5.6)+.5);
  float soft=smoothstep(.372,.437,p.y)*(1.-smoothstep(.544,.622,p.y));
  float bed=mix(level.y,level.z,smoothstep(.466,.523,p.y));
  float aoJoint=level.x*(1.-smoothstep(.018,.08,p.y))+soft*bed+
    level.w*smoothstep(.735,.781,p.y)*(1.-smoothstep(.829,.88,p.y));
  color*=1.-vec3(.623,.675,.644)*min(.81,aoJoint)*smoothstep(.04,.63,n.y);
  if(p.y<.029 && n.y>.66) {
    float soleShade=0.;
    for(int i=0;i<16;i++){
      vec4 s=heelShade[i];
      vec2 d=p.xz-s.xy;
      float soft=s.z+.022;
      soleShade=max(soleShade,s.w*(1.-smoothstep(.64*s.z*s.z,soft*soft,dot(d,d))));
    }
    color*=1.-vec3(.265,.323,.307)*soleShade;
  }
  // The window casts a soft pool in linear light. Compress its shoulder
  // gently so warm white piping and embroidery retain their value range.
  vec3 peak=max(color-.696,vec3(0.));
  return min(color,vec3(.696))+.367*peak/(peak+.367);
}`
