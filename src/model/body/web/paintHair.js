// The groom's UV islands run across a lock in U and along the comb in V.
// Keep marks in the atlas so they stay attached through the spring motion.
const isHair=/^(hair_(back_[LR]|side_[LR]|bangs)|tails_(tail|bow)_[LR])$/
const neighborhoods=new WeakMap()
function occlusion(mesh,THREE){
  const g=mesh.geometry
  if(g.getAttribute('combShade'))return
  const root=mesh.parent||mesh
  let cells=neighborhoods.get(root)
  const cell=.013, key=(i,j,k)=>i+100*j+10000*k
  if(!cells){
    cells=new Map()
    root.traverse(o=>{
      if(!o.isMesh||!isHair.test(o.name.replace(/_mesh$/,'')))return
      const a=o.geometry.attributes,p=a.paintRest||a.position
      for(let i=0;i<p.count;i++){
        const x=p.getX(i)/cell,y=p.getY(i)/cell,z=p.getZ(i)/cell
        const id=key(Math.floor(x),Math.floor(y),Math.floor(z))
        if(!cells.has(id))cells.set(id,[])
        cells.get(id).push(x,y,z)
      }
    })
    neighborhoods.set(root,cells)
  }
  // Narrow shadows inside the part, between locks and beneath each knot.
  // Maxima avoid making the densely tessellated strands artificially dark.
  const p=g.attributes.paintRest||g.attributes.position,n=g.attributes.normal
  const ao=new Float32Array(p.count)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)/cell,y=p.getY(i)/cell,z=p.getZ(i)/cell
    const a=n.getX(i),b=n.getY(i),c=n.getZ(i)
    const X=Math.floor(x),Y=Math.floor(y),Z=Math.floor(z)
    let dark=0
    for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)for(let l=-1;l<=1;l++){
      const v=cells.get(key(X+j,Y+k,Z+l))
      if(!v)continue
      for(let t=0;t<v.length;t+=3){
        const u=v[t]-x,w=v[t+1]-y,h=v[t+2]-z
        const d=u*u+w*w+h*h
        if(d>1||d<.0007)continue
        const facing=(a*u+b*w+c*h)/Math.sqrt(d)
        dark=Math.max(dark,(facing-.16)*(1-d))
      }
    }
    ao[i]=dark
  }
  g.setAttribute('combShade',new THREE.BufferAttribute(ao,1))
}

const vary=`
#ifdef PAINT_VERTEX
 attribute float combShade;
#endif
varying float vCombShade;
`
const defs=`
float combHash(float x){
  float p=fract(x*.1031);
  p*=p+33.33;
  return fract((p+p)*p);
}
float combNoise(float x){
  float a=floor(x),t=fract(x);
  t=t*t*(3.-2.*t);
  return mix(combHash(a),combHash(a+1.),t)-.5;
}
float combFlash(float d,float w,float aa){
  float core=1.-smoothstep(.33*w,1.04*w+aa,abs(d));
  return .69*core+.31*exp(-d*d/(w*w*2.45));
}
// A tapered line and the broad, one-sided shadow just inside its edge.
float combFold(float x,float width,float aa){
  float feather=1.-smoothstep(-.20*width,width,x);
  float contact=smoothstep(-.10*width-aa,.015*width+aa,x);
  float line=1.-smoothstep(.012*width,.085*width+aa,abs(x));
  return .65*feather*contact+.35*line;
}
`
const ribbon=`
  float bowDist=length(vec3(abs(rest.x)-.114,rest.y-1.461,rest.z+.054));
  float pinch=1.-smoothstep(.011,.029,bowDist);
  float edge=smoothstep(.06,.67,nv);
  float sheen=dot(N,normalize(V+lightDir));
  float silk=combNoise(tex.x*320.+.25*sin(tex.y*18.));
  float thread=sin(tex.x*4100.)*(1.-smoothstep(1.,3.,fwidth(tex.x)*4100.));
  float glint=smoothstep(.74,.98,sheen);
  float wrap=.32*smoothstep(-.4,.95,lit)+.26*edge+.35*shade-.18*pinch;
  ink=mix(vec3(.105,.051,.061),vec3(.387,.232,.205),clamp(wrap,0.,1.));
  ink+=(.088*glint+.07*pow(max(sheen,0.),43.))*(.36+.64*shade)*vec3(1.,.84,.74);
  ink+=.024*silk+.009*thread-.16*vCombShade;
  ink=mix(vec3(.114,.044,.057),ink,.48+.52*edge);
`
const fiber=`
  float u=tex.x*4096., v=tex.y;
  float stream=u+1.35*sin(v*10.+u*.016)+.65*sin(v*19.+u*.041);
  float du=fwidth(stream);
  float streak=combNoise(stream*.047);
  float comb=combNoise(stream*.145)*(1.-smoothstep(4.,12.,du));
  float filament=combNoise(stream*.438)*(1.-smoothstep(1.6,5.,du));
  float line=combNoise(stream*.865)*(1.-smoothstep(.8,2.6,du));
  float mark=.051*streak+.040*comb+.037*filament+.027*line;
  float bed=smoothstep(.055,.65,nv);
  float warm=smoothstep(-.34,.79,lit);
  float silk=.285+.285*warm+.325*bed+.105*shade;
  silk-=.18*(1.-shade)+.44*vCombShade;
  // The view-space fibre tangent comes from the current deformed surface.
  vec3 axis=dFdy(vViewPosition)*dFdx(tex.x)-dFdx(vViewPosition)*dFdy(tex.x);
  float winding=sign(dFdx(tex.x)*dFdy(tex.y)-dFdy(tex.x)*dFdx(tex.y));
  axis*=winding*inversesqrt(max(dot(axis,axis),1.e-24));
  float tilt=dot(axis,V);
  float fine=comb*.5+filament*.7+line*.52;
  float span=clamp(.90+.81*fine+.55*streak,.36,1.53);
  float flash=0.;
  float strand=0.;
`
const crown=`
  float side=smoothstep(.0,.093,abs(rest.x));
  float front=smoothstep(-.044,.065,rest.z);
  float part=1.-smoothstep(.003,.028,abs(rest.x));
  float top=smoothstep(1.594,1.645,rest.y);
  float root=part*top+(1.-front)*(1.-smoothstep(1.423,1.539,rest.y))*.83;
  silk-=.35*root;
  silk+=.044*top-.06*(1.-front);
  float lift=mix(.014,.028,front)*side;
  float band=rest.y-(1.563+lift+.008*(1.-front))+.007*tilt;
  float chunk=combNoise(u*.015+.12*sin(v*16.));
  band+=.006*chunk;
  float broken=band+.006*streak+.009*fine;
  flash=combFlash(broken,.0102*span,.4*fwidth(rest.y));
  flash*=(.73+.27*front)*(1.01+.33*chunk);
  float below=exp(-pow(abs((band+.021)*69.),2.));
  silk-=.097*below+.046*(1.-smoothstep(-.065,-.01,band));
  silk+=chunk*.111;
  // Stagger the tapered points so no contour follows the full UV island.
  float split=u*.014+sin(12.*v+.015*u)*.043;
  float off=fract(split)-.50;
  float lengthwise=sin(v*14.+6.28*combHash(floor(split)));
  float taper=smoothstep(-.72,.67,lengthwise);
  float aa=fwidth(split)*.43;
  float trace=combFold(off,.068+.19*taper,aa);
  float written=trace*taper*(1.-smoothstep(.08,.19,aa));
  silk-=(.18+.17*side+.11*root)*written;
  flash*=1.-.68*written;
  silk-=.117*(1.-smoothstep(.27,.53,nv));
  strand=.48*part*top+.33*root;
`
const curls=`
  // The measured atlas centres of the first wave and the returning curl.
  float body=1.-smoothstep(.496,.504,tex.x);
  // Three little tips are separate UV islands, each root to tip in +V.
  float tuft=tex.x>.90?(v-.00391)/.208:(v-.2954)/(tex.x>.784?.1274:.144);
  float t=mix(.79+.206*clamp(tuft,0.,1.),v,body);
  float root=1.-smoothstep(.043,.214,t);
  float hollow=exp(-pow(abs((t-.558)*11.),2.))+.65*exp(-pow(abs((t-.818)*16.),2.));
  silk-=.36*root+.235*hollow+.015;
  // Circumference of the primary tube, with a closed 2016 texel seam.
  // Offset the splits as the lock rolls to the next face of the wave.
  float c=(u-16.)/2016.;
  float sweep=c+.025*sin(t*10.7+c*6.2832)+.017*cos(t*16.-c*12.5664);
  float aaf=min(.02,.42*fwidth(sweep));
  float first=combFold(fract(sweep-.36+.5)-.5,.104,aaf);
  float second=combFold(.5-fract(sweep-.56+.5),.068,aaf);
  float third=combFold(fract(sweep-.77+.5)-.5,.106,aaf);
  float fourth=combFold(.5-fract(sweep-.945+.5),.076,aaf);
  float last=combFold(fract(sweep-.145+.5)-.5,.113,aaf);
  float valley=(first+.81*second+.93*third+.82*fourth+last)*body;
  float roll=cos(6.2832*(sweep*3.-.48));
  silk+=body*(.080*roll+.062)-valley*.43;
  silk-=.20*(1.-smoothstep(.28,.63,nv));
  float curve=t+.013*tilt+.008*streak+.012*fine;
  curve+=.018*roll*body;
  float aa=.42*fwidth(t);
  flash=.87*combFlash(curve-.353,.023*span,aa)
       +.66*combFlash(curve-.692,.019*span,aa)
       +.29*combFlash(curve-.914,.023*span,aa);
  flash*=(.54+.46*body)*(1.-.83*valley);
  silk-=.095*exp(-pow(abs((curve-.411)*26.),2.));
  // As the last curl rolls over itself, follow the two visible sides
  // of the tube. The thin light edge belongs to the overlapping strand.
  float turn=smoothstep(.57,.92,t);
  float tip=smoothstep(.565,.697,t)*(1.-smoothstep(.932,.996,t));
  float arc=c-.128*turn+.021*sin(18.*t);
  float edgeA=fract(arc-.815+.5)-.5;
  float edgeB=.5-fract(arc-.286+.5);
  float slit=combFold(edgeA,.088,aaf)+combFold(edgeB,.082,aaf);
  float rim=combFold(-edgeA-.006,.052,aaf)+combFold(-edgeB-.006,.052,aaf);
  float split=combFold(fract(c+.082*turn-.035+.5)-.5,.063,aaf)
             +combFold(.5-fract(c+.068*turn-.575+.5),.051,aaf);
  silk+=body*tip*(.24*rim-.62*slit-.43*split);
  flash*=1.-body*tip*(.86*slit+.53*split);
  float loose=1.-body;
  float accent=(tex.x>.90?1.:-1.);
  silk+=loose*(.18*accent-.14-.29*(1.-bed));
  flash+=loose*.38*combFlash(t-.861-.021*accent,.021*span,aa);
  // Fine, tapered pigment strokes follow the same tangent as the lock.
  float facelet=sweep*21.+.35*sin(t*14.+sweep*12.);
  float taper=smoothstep(-.16,.76,sin(t*18.+6.28*combHash(floor(facelet))));
  float dividing=combFold(fract(facelet)-.49,.16,.60*fwidth(facelet));
  silk-=.46*taper*dividing*(1.-smoothstep(.24,.65,fwidth(facelet)))*body;
  flash*=.82+.47*streak+.19*comb;
  mark+=.034*comb+.056*streak;
  strand=.19+.56*root+.25*hollow;
`
const color=`
  vec3 shadowPigment=vec3(.425,.239,.197);
  vec3 basePigment=vec3(.872,.708,.630);
  ink=mix(shadowPigment,basePigment,clamp(silk,0.,1.));
  ink+=mark*vec3(.88,1.,.92);
  float hatch=smoothstep(.23,.46,-comb-.23*filament);
  ink-=vec3(.093,.108,.097)*hatch*(.36+strand);
  float lightCatch=(.21+.79*bed)*(.71+.29*warm)*(.37+.63*shade);
  lightCatch*=1.-.78*vCombShade;
  float shine=flash*lightCatch*(.96+.36*fine);
  ink=mix(ink,vec3(1.,.937,.856),clamp(shine,0.,.98));
  ink=mix(vec3(.29,.141,.139),ink,.61+.39*smoothstep(.0,.30,nv));
`
export function paintHair(id,mesh,THREE){
  if(!isHair.test(id))return null
  occlusion(mesh,THREE)
  const frag=id.startsWith('tails_bow')?ribbon:
    fiber+(id.startsWith('tails_tail')?curls:crown)+color
  return {vary,defs,vertex:'vCombShade=combShade;',frag}
}
