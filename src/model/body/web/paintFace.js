import {iris,irisDefs,eyeOptics} from './iris.js'
import {fitEye,fitJaw,fitLid} from './faceSurface.js'

// Pigment is attached to the unmorphed surface in millimetres, so lids,
// cheeks and lips carry their colour through expressions and head turns.
const marks=`
float pfWash(vec2 q,vec2 r){
  q/=r;
  return exp(-dot(q,q));
}
float pfEdge(float d){
  float w=max(.0001,.55*fwidth(d));
  return 1.-smoothstep(-w,w,d);
}
float pfDot(vec2 q,vec2 r){return pfEdge(length(q/r)-1.);}
`

const flesh=`
{
  vec3 p=1000.*rest;
  float x=abs(p.x),y=p.y,z=p.z;
  vec2 q=vec2(x,y);
  float portrait=smoothstep(1354.,1394.,y);
  float terminator=1.-smoothstep(-.28,.16,lit);
  float falloff=1.-smoothstep(.14,.82,nv);
  float under=1.-shade;
  float rose=.20*terminator+.17*falloff+.22*under+.097*(1.-lit);
  rose*=mix(.71,.53,portrait);
  vec3 base=mix(vec3(1.,.923,.856),vec3(1.,.959,.904),portrait);
  ink=mix(base,vec3(.891,.488,.475),min(1.,rose));
  ink+=vec3(.018,.021,.022)*smoothstep(.18,.89,lit)*shade;

  // Warm reflected light inside the ears. The jaw casts a tapering
  // rose shadow down the neck, with a light band above the collarbone.
  float ear=smoothstep(68.,87.,x)*(1.-smoothstep(8.,39.,z))*pfWash(q-vec2(84.,1447.),vec2(25.,37.));
  ink=mix(ink,vec3(.844,.397,.357),ear*(.29+.39*terminator));
  float throat=(1.-smoothstep(36.,58.,x))*(1.-smoothstep(54.,83.,z));
  float neck=throat* smoothstep(1258.,1318.,y)*(1.-smoothstep(1355.,1398.,y));
  float jaw=smoothstep(1328.+.013*x*x,1369.+.013*x*x,y);
  ink=mix(ink,vec3(.898,.438,.449),neck*(.108+.235*jaw)*(.50+.50*smoothstep(-12.,18.,z)));
  float collarbone=y-1307.-.24*x+4.*exp(-.006*x*x);
  float clavicle=smoothstep(17.,46.,z)*smoothstep(4.,16.,x)*(1.-smoothstep(44.,76.,x));
  ink=mix(ink,vec3(.689,.286,.233),(.15*exp(-.082*collarbone*collarbone)+.28*pfEdge(abs(collarbone)-.47))*clavicle);
  ink+=vec3(.026,.037,.033)*exp(-.09*(collarbone+3.)*(collarbone+3.))*clavicle;
  float hand=smoothstep(148.,184.,x)*(1.-smoothstep(775.,866.,y));
  ink=mix(ink,vec3(.979,.608,.563),.26*hand);

  // Keep all fine painted marks in face coordinates. The cheek wash
  // is a pair of nested translucent ovals, softly shaded at grazing angles.
  vec2 c=q-vec2(49.,1436.);
  c.y-=.073*c.x;
  float side=smoothstep(38.,64.,z);
  float warmth=(1.+.57*pfMood.x)*side*(.28*pfWash(c,vec2(33.,20.))+.25*pfWash(c,vec2(22.,13.)));
  ink=mix(ink,vec3(1.,.59,.56),warmth*(.84+.16*nv));
  float h=p.x-.32*c.y;
  float dist=abs(fract(h/4.24+.5)-.5)*4.24;
  float width=max(.18,.52*fwidth(h));
  float strokes=(1.-smoothstep(.21-width,.21+width,dist))*(1.-smoothstep(1.4,4.,width));
  float taper=pfWash(c-vec2(-3.,-1.),vec2(12.,6.6));
  ink=mix(ink,vec3(.852,.381,.343),.36*strokes*taper*side);
  float freckle=pfDot(c-vec2(11.,5.),vec2(1.44,1.82))+.65*pfDot(c-vec2(14.,8.),vec2(.65));
  ink=mix(ink,vec3(1.,.998,.966),min(1.,freckle)*side*(.68+.3*nv));

  // Warm lids, shadow below the upper lash and a fine eyelid crease.
  vec2 lid=q-vec2(45.,1483.);
  lid.y+=.017*lid.x*lid.x;
  float lidBase=pfWash(lid-vec2(0.,3.5),vec2(24.,9.));
  float corner=pfWash(q-vec2(67.,1466.),vec2(10.,11.));
  float openLid=1.-smoothstep(.02,.62,pfBlink);
  ink=mix(ink,vec3(.91,.478,.414),((.17+.22*openLid)*lidBase+.54*corner)*side);
  float crease=pfEdge(abs(lid.y-6.)-.44)*pfWash(vec2(lid.x,0.),vec2(16.,1.));
  ink=mix(ink,vec3(.56,.181,.153),.72*crease*side*openLid);
  float lower=pfWash(q-vec2(46.,1449.),vec2(19.,3.));
  ink=mix(ink,vec3(.934,.553,.475),.44*lower*side);
  // Short separated lash tips follow the curve of the lower rim.
  float arc=y-1449.1-.0133*(x-46.)*(x-46.);
  vec2 flick=vec2(x+.54*arc,arc);
  float fine=pfDot(flick-vec2(50.3,-.51),vec2(.41,.95));
  fine+=pfDot(flick-vec2(53.2,-.62),vec2(.48,1.14));
  fine+=pfDot(flick-vec2(56.1,-.52),vec2(.44,.96));
  fine+=pfDot(flick-vec2(58.6,-.21),vec2(.39,.78));
  ink=mix(ink,vec3(.313,.099,.082),min(1.,fine)*.81*side*openLid);

  // A tear film on the lower rim, only in the tearful expression.
  float dew=pfMood.z*side*(1.-smoothstep(.45,1.,pfBlink));
  vec2 meniscus=vec2(x-51.,y-1447.9-.010*(x-46.)*(x-46.));
  float well=pfDot(meniscus-vec2(2.,.19),vec2(10.9,1.61));
  vec2 tear=meniscus-vec2(7.96,-1.41);
  float tearEdge=pfDot(tear,vec2(2.01,2.18));
  ink=mix(ink,vec3(.713,.681,.774),.69*dew*tearEdge);
  well=max(well,pfDot(tear-vec2(.02,.27),vec2(1.87,1.70)));
  float shineDew=pfDot(meniscus-vec2(6.2,.28),vec2(3.34,.80))+.91*pfDot(meniscus-vec2(8.82,-1.41),vec2(.65,.81));
  ink=mix(ink,vec3(.886,.92,1.),dew*.94*well);
  float lip=pfDot(meniscus+vec2(5.,-.26),vec2(4.4,.58));
  ink=mix(ink,vec3(1.),dew*max(shineDew,.93*lip));
  // Tip, short ventral stroke and a broken white reflection.
  vec2 tip=vec2(p.x,y-1437.);
  float nose=smoothstep(110.,130.,z);
  ink=mix(ink,vec3(.982,.61,.51),.22*pfWash(tip+vec2(0.,2.),vec2(7.,7.))*nose);
  float vent=pfDot(tip-vec2(-.35,-2.2),vec2(.63,1.42));
  ink=mix(ink,vec3(.36,.126,.103),.97*vent*nose);
  vec2 shine=tip-vec2(-.73,3.61);
  shine.x+=.174*shine.y;
  float gleam=pfDot(shine,vec2(2.26-.25*clamp(shine.y,-2.,3.),3.21))+.86*pfDot(shine-vec2(3.11,-1.19),vec2(.72,1.21));
  ink=mix(ink,vec3(1.),min(1.,gleam)*nose);

  float front=smoothstep(94.,108.,z);
  float smile=y-1409.88-.016*x*x;
  float lips=pfWash(vec2(x,smile+.53),vec2(13.,3.6));
  ink=mix(ink,vec3(.987,.564,.528),.58*lips*front);
  float line=pfEdge(abs(smile)-(.36+.022*x))*(1.-smoothstep(12.7,14.9,x));
  float corners=pfDot(vec2(x-12.75,smile),vec2(1.14,.84));
  ink=mix(ink,vec3(.254,.092,.074),max(line*(.68+.31*smoothstep(.8,9.,x)),corners)*front);
  float gloss=pfDot(vec2(p.x+1.,smile+3.32),vec2(2.1,.53))+.76*pfDot(vec2(p.x-2.7,smile+3.2),vec2(.79,.44));
  ink=mix(ink,vec3(1.,.993,.944),.88*gloss*front);
}
`

export function paintFace(id,mesh,THREE){
  if(id==='face'||id==='skin'||id==='skin_shapes'){
    fitJaw(mesh.geometry)
    fitLid(mesh.geometry)
    // Fade the fine lid line as the skin stretches over a closed eye.
    const {blinkLeft:L,blinkRight:R}=mesh.morphTargetDictionary||{}
    const blink=L!=null&&R!=null?
      '#ifdef USE_MORPHTARGETS\npfBlink=position.x>0.?morphTargetInfluences['+L+']:morphTargetInfluences['+R+'];\n#endif\n':''
    const pfMood={value:new THREE.Vector3()}
    const update=()=>{const m=mesh.userData.mood;if(m)pfMood.value.set(m.flush,m.pinch,m.tear)}
    return {defs:'uniform vec3 pfMood;\n'+marks,frag:flesh,uniforms:{pfMood},update,vary:'varying float pfBlink;\n',vertex:'pfBlink=0.;\n'+blink}
  }
  if(id==='eye_L'||id==='eye_R'){
    fitEye(mesh.geometry)
    // The source clay sculpt includes two faceted solid reflection discs.
    // Replace their draw range with the two rounded highlights on the shell.
    const g=mesh.geometry
    if(g.userData.cornea && g.index?.count===4092 && g.index.array.findIndex(i=>i>=641)===3744)g.setDrawRange(0,3744)
    return {defs:marks+irisDefs,frag:iris,study:true,...eyeOptics(mesh,THREE)}
  }
  if(id==='brow_L'||id==='brow_R')return {frag:`
    ink=mix(vec3(.422,.219,.184),vec3(.697,.437,.341),.56*nv+.14*lit);
  `}
  if(id==='lash_L'||id==='lash_R')fitLid(mesh.geometry)
  if(id==='lash_L'||id==='lash_R')return {frag:`
    ink=mix(vec3(.156,.062,.078),vec3(.429,.191,.168),.67*smoothstep(.054,.082,abs(rest.x))+.13*(1.-nv));
    ink+=vec3(.163,.094,.055)*(1.-smoothstep(1.452,1.457,rest.y));
    ink+=vec3(.097,.053,.045)*smoothstep(.6,.97,lit);
    float lx=abs(rest.x)*1000.-48.;
    float ly=rest.y*1000.-1484.4+.014*lx*lx;
    ink+=vec3(.117,.081,.072)*exp(-.68*ly*ly-.005*lx*lx);
  `}
  if(id==='mouth')return {frag:`
    ink=mix(vec3(.223,.061,.074),vec3(.56,.172,.196),.77*smoothstep(.091,.113,rest.z)*smoothstep(1.416,1.43,2.826-rest.y));
  `}
  if(id==='teeth')return {frag:'ink=mix(vec3(.885,.732,.723),vec3(1.,.989,.95),.42+.58*nv);'}
  if(id==='tongue'||id==='tongue_back')return {frag:`
    ink=mix(vec3(.64,.199,.244),vec3(1.,.594,.576),.27+.63*smoothstep(-.45,.92,lit));
  `}
  return null
}
