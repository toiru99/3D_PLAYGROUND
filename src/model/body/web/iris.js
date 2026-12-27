// One corneal coordinate system for the colour and clay studies. Millimetres
// are measured at the neutral eye. Skinning moves that surface with the two
// eye bones. The catchlights respond separately to gaze and studio lighting.
export function eyeOptics(mesh,T){
  const side=mesh.name.startsWith('eye_L')?1:-1
  const axis=new T.Vector3()
  const uGaze={value:new T.Vector4()},uOptics={value:new T.Vector4(1,1,1,0)}
  const uIris={value:new T.Vector2(1,1)}
  const k=mesh.skeleton?.bones.find(b=>b.name===(side>0?'leftEye':'rightEye'))
  const head=mesh.skeleton?.bones.find(b=>b.name==='head')
  return {
    uniforms:{uGaze,uOptics,uIris},
    update(stage){
      uIris.value.set(stage.irisLook??1,stage.irisDepth??1)
      if(k){
        axis.set(0,0,1).applyQuaternion(k.quaternion)
        const a=axis.x,b=axis.y
        axis.set(0,0,1).transformDirection((head||mesh).matrixWorld).transformDirection(stage.eye.matrixWorldInverse)
        uGaze.value.set(a,b,axis.x,axis.y)
      }
      const o=mesh.userData.optics
      if(o)uOptics.value.set(o.iris,o.pupil,o.glint,o.blink)
    }
  }
}

export const irisDefs=`
uniform vec4 uGaze;
uniform vec2 uIris;
uniform vec4 uOptics;
`
export const iris=`
{
  vec2 cornea=(1000.*rest.xy-vec2(sign(rest.x)*43.8,1464.3))/vec2(14.89,16.91);
  vec2 q=cornea/uOptics.x;
  float r=length(q);
  float lidShade=smoothstep(.05,.87,cornea.y+2.45*uGaze.y+.19*cornea.x*cornea.x+1.19*uOptics.w);
  vec3 white=mix(vec3(1.,.997,.99),vec3(.722,.635,.738),.71*lidShade);
  white-=vec3(.004,.021,.024)*(1.-shade);

  if(uIris.x<.5){
    // Cocoa at the upper rim, a russet middle and two soft, nested ellipses
    // of light below the pupil. No sampled print or radial noise in the iris.
    vec3 irisColor=mix(vec3(.91,.557,.364),vec3(.476,.221,.232),smoothstep(-.81,.12,q.y));
    irisColor=mix(irisColor,vec3(.187,.085,.127),smoothstep(-.19,.59,q.y));
    float inner=pfWash(q+vec2(.0,.48),vec2(.73,.55));
    irisColor+=vec3(.132,.082,.056)*inner;
    float pool=pfWash(q+vec2(0.,.659),vec2(.534,.294));
    irisColor=mix(irisColor,vec3(1.,.878,.636),pool);
    float low=pfWash(q+vec2(0.,.734),vec2(.384,.161));
    irisColor=mix(irisColor,vec3(1.,.954,.807),.85*low);
    vec2 sky=q-vec2(.19,.51);
    sky.y+=.17*sky.x*sky.x;
    irisColor=mix(irisColor,vec3(.713,.543,.716),.47*pfWash(sky,vec2(.575,.225)));
    irisColor=mix(irisColor,vec3(.952,.692,.593),.21*pfWash(q-vec2(-.43,.49),vec2(.32,.25)));
    vec3 ring=mix(vec3(.399,.163,.118),vec3(.137,.054,.082),smoothstep(-.87,.18,q.y));
    float rim=smoothstep(.845,.95,r);
    irisColor=mix(irisColor,ring,.93*rim);
    vec2 pupilQ=(q-vec2(0.,.055))/vec2(.295,.353)/uOptics.y;
    float pupil=length(pupilQ);
    irisColor=mix(irisColor,vec3(.289,.119,.128),.76*(1.-smoothstep(.83,1.23,pupil)));
    vec3 center=mix(vec3(.107,.039,.069),vec3(.439,.164,.120),smoothstep(.05,.94,-pupilQ.y));
    center+=vec3(.226,.135,.092)*pfWash(pupilQ+vec2(0.,.56),vec2(.72,.36));
    center+=vec3(.106,.085,.069)*pfDot(pupilQ+vec2(.012,.562),vec2(.354,.229));
    irisColor=mix(irisColor,center,pfEdge(pupil-1.));
    // Thin amber arc on the lower interior of the iris.
    float arc=pfEdge(abs(r-.81)-.019)*smoothstep(.16,.66,-q.y);
    irisColor+=vec3(.057,.092,.079)*arc;
    // The light comes from the same side on both eyes. Keep the reflections
    // on the cornea, with less travel than the pupil and no per-eye mirroring.
    vec2 shift=(lightDir.xy-vec2(-.423,.580))*vec2(.39,.29)
              -.112*uGaze.zw-.64*uGaze.xy;
    vec2 gl=cornea-shift;
    vec2 pearl=(gl-vec2(-.432,.542))*vec2(1.,1.1357);
    pearl=mat2(.90631,-.42262,.42262,.90631)*pearl;
    float key=pfDot(pearl,vec2(.223,.183));
    float small=pfDot(gl-vec2(-.044,.556),vec2(.084,.074));
    float fill=pfDot(cornea-vec2(.659,-.403)-.55*shift,vec2(.113,.084));
    float film=pfWash(gl-vec2(-.417,.556),vec2(.29,.261));
    float bounce=pfDot(cornea-vec2(-.673,-.438)-.47*shift,vec2(.073,.064));
    float light=max(max(key,.99*small),max(.93*fill,.74*bounce))*uOptics.z;
    irisColor+=vec3(.116,.098,.13)*film*uOptics.z;
    irisColor*=1.-.095*lidShade;
    #ifdef STUDY_EYE
      // Neutral sculpt light, with enough separation to read the direction
      // of the gaze. Use the same moving rim, pupil, and light as in colour.
      white=vec3(.826,.826,.842)*(.91+.11*lit-.119*lidShade);
      float graphite=.593+.109*inner+.061*low-.128*smoothstep(-.38,.78,q.y);
      graphite=mix(graphite,.338,.89*rim);
      graphite=mix(graphite,.254+.075*inner,pfEdge(pupil-1.));
      graphite+=.038*lit-.047*lidShade;
      irisColor=graphite*vec3(.992,.992,1.012);
    #endif
    ink=mix(white,irisColor,pfEdge(r-1.));
    ink=mix(ink,vec3(1.,1.,.998),min(1.,light)*(1.-smoothstep(.91,1.09,r)));
  }else{
  // Draw through a clear cornea on top of the iris pattern. Coordinates
    // below are in units of the horizontal iris radius, so the return from
    // a circular light is circular at neutral gaze despite the oval iris.
    vec2 metric=vec2(1.,1.13566);
    float cool=step(1.5,uIris.x);
    float hand=sign(rest.x);
    float depth=uIris.y;
    float power=uOptics.z;
    vec2 oval=q;
    vec2 disc=metric*oval;
    float smallScale=1.-smoothstep(.045,.126,fwidth(oval.x)+fwidth(oval.y));
    vec3 dark=mix(vec3(.151,.065,.082),vec3(.104,.092,.142),cool);
    vec3 inkTop=mix(vec3(.22,.094,.155),vec3(.140,.119,.192),cool);
    vec3 middle=mix(vec3(.586,.272,.220),vec3(.373,.336,.451),cool);
    vec3 lower=mix(vec3(.984,.630,.352),vec3(.680,.735,.870),cool);
    vec3 bottom=mix(vec3(1.,.948,.787),vec3(.875,.954,1.),cool);
    vec3 line=mix(vec3(.50,.244,.174),vec3(.242,.347,.437),cool);

    // The upper lid casts a broad curved shadow. A short second arc is
    // anchored to the pigment and does not swim with the speculars.
    float lidArc=oval.y+.166*oval.x*oval.x+.145+1.28*uGaze.y+.85*uOptics.w;
    float arcQ=oval.y+.275*oval.x*oval.x-.198;
    vec3 body=mix(middle,inkTop,smoothstep(.08,.70,lidArc));
    body=mix(body,lower,1.-smoothstep(-.724,.135,oval.y));
    body=mix(body,dark,(.27*lidShade+.206*smoothstep(-.015,.12,arcQ))*depth);
    float pool=pfWash(oval+vec2(0.,.747),vec2(.692,.374));
    float well=pfWash(oval+vec2(0.,.769),vec2(.432,.21));
    body=mix(body,bottom,min(1.,pool*(.84+.22*depth)));
    body=mix(body,vec3(1.,.992,.989),.47*well*depth);
    vec2 arch=vec2(oval.x,arcQ);
    float stripe=pfEdge(abs(arch.y)-.018)*smoothstep(.367,.625,abs(arch.x))*(1.-smoothstep(.73,.804,abs(arch.x)));
    float sideArc=pfEdge(abs(r-.785)-.018)*(1.-smoothstep(.12,.49,abs(oval.y+.064)));
    body=mix(body,dark,min(.5,(.169*stripe+.306*sideArc)*depth));
    // A pair of tiny off-axis pigment islands on the iris, visible only
    // at close range. They are actual ellipses, not a noise texture.
    float pip=pfDot(vec2(abs(disc.x),disc.y)-vec2(.531,-.411),vec2(.038,.045));
    body=mix(body,line,pip*smallScale*depth*.328);
    float rim=smoothstep(.841,.966,r);
    float haloBand=pfWash(vec2(r-.76,0.),vec2(.10,1.))*smoothstep(.21,.78,-oval.y);
    body+=vec3(.058,.055,.032)*haloBand*depth;
    float foot=1.-smoothstep(-1.,.24,oval.y);
    vec3 edge=mix(dark,line,.8*foot);
    float water=pfEdge(abs(r-.867)-.022)*smoothstep(.42,.72,-oval.y)*smoothstep(.11,.41,abs(oval.x));
    body=mix(body,edge,.94*rim);
    body=mix(body,bottom,.47*water*depth);
    body=mix(body,dark,.45*smoothstep(.954,1.006,r));
    float bounce=pfEdge(abs(r-.79)-.018)*smoothstep(.41,.68,-oval.y)*(1.-smoothstep(.45,.66,abs(oval.x)));
    body=mix(body,vec3(1.,.98,.959),.35*bounce*depth);

    // Dark oval pupil with a second, softer oval set inside its border.
    vec2 pupilQ=(oval-vec2(0.,.067))/vec2(.295,.412)/uOptics.y;
    float pupil=length(pupilQ);
    vec3 center=dark*.848;
    float pupilSoft=pfWash(pupilQ+vec2(.0,.39),vec2(.89,.86));
    center+=mix(vec3(.112,.05,.041),vec3(.057,.061,.074),cool)*pupilSoft;
    vec3 inner=mix(vec3(.346,.152,.151),vec3(.287,.255,.343),cool);
    float inset=length((pupilQ-vec2(.014,.096))/vec2(.753,.777));
    center=mix(center,inner,(.58+.26*pupilSoft)*mix(.31,1.,smoothstep(.05,.95,power))*(1.-smoothstep(.851,1.07,inset))*depth);
    center+=mix(.36,1.,power)*vec3(.067,.061,.053)*pfWash(pupilQ+vec2(0.,.379),vec2(.44,.49));
    body=mix(body,dark,.41*(1.-smoothstep(.97,1.29,pupil)));
    body=mix(body,center,pfEdge(pupil-1.));
    body*=1.-.066*lidShade;

    // Light reflected by the front of the eye stays optically separate
    // from the moving iris. The two eyes share the same source direction.
    vec2 shift=(lightDir.xy-vec2(-.423,.580))*vec2(.42,.28)
               -.108*uGaze.zw-.76*uGaze.xy;
    // Bounded projection avoids a sudden stop at a grazing light.
    shift=shift/sqrt(1.+pow(abs(shift)/vec2(.458,.361),vec2(2.)));
    vec2 discLight=cornea*metric;
    vec2 keyPos=vec2(-.041,.631)*mix(1.,uOptics.x,.70)+shift;
    keyPos*=min(1.,(.751*uOptics.x)/max(.001,length(keyPos)));
    vec2 p=discLight-keyPos;
    float ring=length(p);
    float pearl=pfEdge(ring-.205);
    float halo=1.-smoothstep(.197,.249,ring);
    float innerLight=1.-smoothstep(.166,.211,ring);
    float small=pfDot(p-vec2(.290,-.159),vec2(.054));
    float far=pfDot(p-vec2(.261,.179),vec2(.031));
    float capLight=pfWash(p,vec2(.283,.312));
    vec2 reflected=vec2(discLight.x*hand,discLight.y)-vec2(hand*shift.x,shift.y)*.65;
    vec2 window=reflected-vec2(.525,.610);
    window=mat2(.796,-.605,.605,.796)*window;
    // A foreshortened reflection with a rounded leading edge.
    window.x+=.466*window.y*window.y;
    float skylight=pfDot(window,vec2(.113,.167));
    skylight*=.32+.65*smoothstep(-.109,.076,-window.x+.19*window.y);
    float skyDot=pfDot(reflected-vec2(.331,.75),vec2(.05));
    float blue=pfDot(reflected-vec2(.574,.16),vec2(.069));
    float ice=pfDot(reflected-vec2(.564,.162),vec2(.044));
    float fleck=pfDot(reflected-vec2(-.44,-.615),vec2(.048,.028));
    vec3 blueGlass=mix(vec3(.741,.547,.691),vec3(.480,.454,.817),cool);
    vec3 iceGlass=mix(vec3(1.,.801,.603),vec3(.438,.838,.892),cool);
    vec3 glass=body;
    glass=mix(glass,blueGlass,depth*min(.68,.684*skylight+.50*skyDot));
    glass=mix(glass,iceGlass,blue*.94*depth);
    glass=mix(glass,vec3(1.),.46*ice*depth);
    glass=mix(glass,vec3(1.),.68*fleck*depth*smallScale);
    glass+=vec3(.261,.188,.189)*capLight;
    glass=mix(glass,vec3(1.,.732,.725),halo*.54);
    glass=mix(glass,mix(vec3(1.,.853,.83),vec3(1.),innerLight),pearl);
    glass=mix(glass,vec3(1.),max(small,far*.81*depth*smallScale));
    #ifdef STUDY_EYE
      white=vec3(.826,.826,.842)*(.91+.11*lit-.119*lidShade);
      float graphite=.583+.110*pool+.042*well-.121*smoothstep(-.38,.78,oval.y);
      graphite=mix(graphite,.338,.89*rim);
      graphite=mix(graphite,.254+.098*(1.-smoothstep(.78,1.,inset)),pfEdge(pupil-1.));
      graphite+=.038*lit-.047*lidShade-.101*sideArc+.08*water;
      body=graphite*vec3(.992,.992,1.012);
      glass=mix(body,vec3(1.),max(max(.43*skylight,.82*blue),max(pearl,small)));
    #endif
    float inside=1.-smoothstep(.927,1.032,r);
    vec3 appearance=mix(body,glass,min(1.,power)*inside);
    appearance+=max(vec3(0.),glass-body)*max(0.,power-1.)*inside;
    ink=mix(white,appearance,pfEdge(r-1.));
  }
}
`
