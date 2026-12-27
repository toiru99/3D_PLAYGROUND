// At a knife fold the angular progression around the hem reverses until
// the next panel starts. Follow those returns up each tier, then measure
// the distance to either edge of each panel in millimetres.
function panelDistances(g) {
  const p=g.attributes.position.array,I=g.index.array
  const out=new Float32Array(2*g.attributes.position.count).fill(80)
  const dist=(a,b)=>1000*Math.hypot(p[a]-p[b],p[a+1]-p[b+1],p[a+2]-p[b+2])
  for(const [start,width] of [[448,82],[1186,85]]) {
    const breaks=[]
    const outer=[]
    const radius=i=>Math.hypot(p[i],p[i+2]-.022)
    for(let j=0;j<width;j++){
      const k=6*(start+5*width+j)
      const a=3*I[k+1],b=3*I[k+2]
      outer[j]=radius(b)>=radius(a)
      if(p[a]*(p[b+2]-.022)>p[b]*(p[a+2]-.022))breaks.push(j)
    }
    let l=0
    for(const r of breaks) {
      for(let row=0;row<6;row++) {
        const index=j=>6*(start+row*width+j)
        for(let j=l;j<r;j++)for(let c=0;c<6;c++){
          const id=I[index(j)+c],down=c===1||c===2||c===4
          const left=3*I[index(l)+(down?1:0)],right=3*I[index(r-1)+(down?2:5)]
          // Store both distances so the outward edge can be inked and
          // the recessed edge can receive a softer violet shadow.
          out[2*id]=(outer[l===0?width-1:l-1]?1:-1)*(dist(3*id,left)+1)
          out[2*id+1]=(outer[r]?-1:1)*(dist(3*id,right)+1)
        }
        for(let c=0;c<6;c++){
          const id=I[index(r)+c]
          out[2*id]=out[2*id+1]=0
        }
      }
      l=r+1
    }
  }
  return out
}

// Dress colour plates. Coordinates follow the original rows of the sewing
// patterns, so the border tape stays parallel to a moving, folded hem.
function pattern(id,mesh,T){
  const g=mesh.geometry,I=g.index?.array
  if(!I)return false
  const C=new Float32Array(g.attributes.position.count*2)
  function strip(start,width,part,h){
    for(let r=0;r<h.length-1;r++)for(let j=0;j<width;j++){
      const k=(start+r*width+j)*6
      // The exporter splits the two triangles at sharp creases. Assign
      // all six corners so the narrow return beneath a fold is coloured.
      for(let i=0;i<6;i++){
        const p=2*I[k+i]
        C[p]=part
        C[p+1]=h[r+(i===1||i===2||i===4?1:0)]
      }
    }
  }
  switch(id){
    case 'jacket':{
      // As in sleeveFabric, the two mirrored sleeve blocks follow the
      // bodice. Mark the cut pieces explicitly, even at the armhole.
      const p=g.attributes.position
      let second=p.count
      while(second && p.getX(second-1)<0)second--
      for(let i=2*second-p.count;i<p.count;i++)C[2*i]=1
      break
    }
    case 'jacket_finish':{
      const tint=g.attributes.color
      let j=0
      for(let i=0;i<tint.count;i++)if(tint.getX(i)>.42){
        C[2*i]=j%10/9
        C[2*i+1]=Math.floor(j/10)%6/5
        j++
      }
      break
    }
    case 'skirt':
      g.setAttribute('hemDistance',new T.BufferAttribute(panelDistances(g),2))
      strip(0,56,0,[.02,.16,.27,.41,.60,.80,1,1,.8])
      strip(448,82,1,[-.07,.02,.13,.34,.62,.84,1])
      strip(448+82*6,82,1,[0,.5,1])
      strip(448+82*8,82,1,[1,1])
      strip(1186,85,2,[-.02,.42,.60,.76,.865,.905,1])
      strip(1186+85*6,85,2,[0,.5,1])
      strip(1186+85*8,85,2,[1,1])
      break
    case 'skirt_lace':
      strip(0,235,1,[-.13,.30,.68,1])
      strip(705,248,2,[-.13,.30,.68,1])
      // Keep the embroidered motifs attached to the hem, including
      // the side panels where projection by body angle would pinch.
      for(const [start,n,count] of [[0,235,54],[705,248,57]])
        for(let j=0;j<n*3;j++)for(let c=0;c<6;c++)
          C[2*I[6*(start+j)+c]]=(j%n+Number(c===2||c===4||c===5))*count/n
      break
    case 'belt':
      strip(0,48,0,[0,0,1,1])
      for(let k=144*6;k<I.length;k++)C[2*I[k]]=1
      break
    case 'leg_lace':
      for(let i=0;i<2;i++){
        strip(i*630,105,0,[1,.5,0])
        strip(i*630+210,105,0,[1,.5,0])
        strip(i*630+420,105,0,[1,1])
        strip(i*630+525,105,0,[0,0])
        strip(1260+i*216,72,1,[1,.67,.33,0])
        strip(1692+i*204,68,2,[0,.33,.67,1])
      }
      break
    case 'collar_lace':
      strip(0,456,1,[1,.67,.33,0])
      // The GLB reorders vertices. Follow the sewn grid through the index.
      for(let j=0;j<456*3;j++)for(let c=0;c<6;c++)
        C[2*I[j*6+c]]=(j%456+Number(c===2||c===4||c===5))/12
      break
    case 'collar':{
      // Match the millimetre ruler used to sew the two bands on the
      // curved collar. It remains registered when the shoulders rise.
      const p=g.attributes.position.array
      const edge=Array.from({length:103},(_,i)=>3*I[i<102?6*i:611])
      for(let i=0;i<p.length;i+=3){
        let dist=1
        for(const j of edge){
          const x=p[i]-p[j],y=p[i+1]-p[j+1],z=p[i+2]-p[j+2]
          dist=Math.min(dist,x*x+y*y+z*z)
        }
        C[2*i/3]=1000*Math.sqrt(dist)
      }
      break
    }
    case 'collar_trim':
      // The outermost piping is an ivory cord. Two inset satin stripes.
      for(let k=410*6;k<I.length;k++)C[2*I[k]]=1
      break
    case 'stockings':
      strip(3040,40,1,[0,.25,.5,.75,1])
      strip(3200,40,1,[0,.25,.5,.75,1])
      break
    case 'shoes':
      for(let k=0;k<968*6;k++)C[2*I[k]]=1
      for(const i of [0,484])strip(i,44,1,[0,.14,.28,.42,.56,.70,.84,1])
      for(const i of [968,1164])strip(i,44,0,[0,.04,.09,.91,1])
      break
    case 'shoe_straps':{
      // Opposite feet have mirrored triangle winding. Hems and glints
      // follow the rolled edges through both cross straps.
      const span=[-1,0,1,1,-1,-1]
      for(let b=0;b<4;b++)for(let j=0;j<85;j++)for(let c=0;c<6;c++){
        const i=I[6*(b*85+j)+c]
        const next=c===2||c===4||c===5
        C[2*i]=(Math.floor(j/5)+(c===1||c===2||c===4?1:0))/17
        C[2*i+1]=span[j%5+Number(b%2?!next:next)]
      }
      break
    }
    case 'buttons':
    case 'blouse_buttons':{
      // Store local-disc coordinates across the concentric button rings.
      // They are independent of viewing angle and the blend of skin weights.
      const p=g.attributes.position.array,n=g.attributes.position.count/2
      for(let k=0;k<2;k++){
        const a=k*n*3
        const len=(i,j)=>Math.hypot(p[i]-p[j],p[i+1]-p[j+1],p[i+2]-p[j+2])
        const radius=len(a,a+18)/2
        for(let i=0;i<n-1;i++){
          const u=a+3*i,r=len(u,a+3*(Math.floor(i/12)*12+(i+6)%12))/(2*radius)
          const phase=Math.PI*(i%12)/6
          C[2*(i+k*n)]=Math.cos(phase)*r
          C[2*(i+k*n)+1]=Math.sin(phase)*r
        }
      }
      break
    }
    default:return false
  }
  g.setAttribute('cutCoord',new T.BufferAttribute(C,2))
  return true
}

const helpers=`
float wBell(float x){return exp(-x*x);}
float wLine(float d,float width){
  float aa=max(.000001,.65*fwidth(d));
  return smoothstep(-width-aa,-width+aa,d)-smoothstep(width-aa,width+aa,d);
}
// Tapered tuck with a short, bright roll and a deeper return on the
// compressed side. Both the width and opacity diminish towards the tip.
float wTuck(float d,float width,float t){
  float falloff=1.-smoothstep(.18,1.,abs(t));
  float u=d/(width*(.3+.7*falloff)+.34*fwidth(d));
  return falloff*(.8*wBell(u)+.36*(1.-smoothstep(.44,.72,abs(u)))-.58*wBell((u-1.51)*.8));
}
vec3 wRGB(float r,float g,float b){return vec3(r,g,b)/255.;}
`
const base=`
  vec3 wp=rest*1000.;
  float wx=abs(wp.x),wy=wp.y;
  float wLight=(.52*smoothstep(-.50,.90,lit)+.48*smoothstep(-.05,.13,lit))*(.38+.62*shade);
  float wEdge=pow(max(0.,1.-nv),3.);
  float wSpec=max(0.,dot(N,normalize(lightDir+V)));
  vec3 wWhite=mix(wRGB(179.,160.,183.),wRGB(255.,251.,245.),.25+.75*wLight)
    +.017*pow(wSpec,10.)-.049*wEdge;
  vec3 wSatin=mix(wRGB(46.,24.,23.),wRGB(109.,67.,56.),wLight)
    +vec3(.123,.108,.093)*pow(wSpec,28.)-.055*wEdge;
`
const ribbon=`
  ink=wSatin-.032+.077*smoothstep(.93,.98,wSpec);
  ink*=.82+.18*smoothstep(.02,.37,nv);
`
const metal=`
  vec3 wr=reflect(-V,N);
  float wm=smoothstep(-.33,.25,wr.y)-.52*smoothstep(.29,.43,wr.y)+.40*smoothstep(.5,.8,wr.y);
  ink=mix(wRGB(66.,44.,43.),wRGB(255.,246.,232.),wm*.77+.21*wLight)
    +.45*pow(wSpec,32.)+.29*wEdge;
`
const pearl=`
  float wr=length(wCut);
  float wFlash=wBell(length(wCut-vec2(-.28,.34))/.20);
  ink=mix(wRGB(198.,172.,173.),wRGB(255.,251.,247.),wLight*.65+.21+.24*wCut.y);
  ink-=vec3(.24,.20,.16)*wLine(wr-.662,.050)+.12*wEdge;
  ink+=.115*wLine(wr-.818,.061)+.26*wFlash;
  ink-=vec3(.43,.43,.39)*smoothstep(.842,.984,wr);
`
const lace=`
  float wh=wCut.y;
  vec2 wd=vec2((fract(wa)-.5)*1.06,wh-.56);
  float wRad=length(wd);
  float wFloret=wRad-(.21+.078*cos(6.*atan(wd.y,wd.x+.00001)));
  float wPetal=wLine(wFloret,.040)+.7*wLine(wRad-.076,.035);
  float wScallop=wLine(wh-.80+.078*cos(wa*6.283185),.034);
  float wMesh=sin(wa*31.4159+wh*22.)*sin(wa*31.4159-wh*22.);
  float wLoop=wLine(length(vec2(fract(wa+.5)-.5,wh-.33))-.175,.031);
  float wThread=clamp(wPetal+wScallop+.8*wLoop+.65*wLine(wh-.94,.037)+.38*wMesh,0.,1.);
  ink=wWhite-vec3(.114,.132,.126)*(1.-wThread)+.048*wThread;
  ink-=vec3(.084,.081,.045)*(1.-smoothstep(-.02,.23,wh));
  ink+=.042*wLine(wh-.23-.082*cos(wa*6.283185),.038);
  ink-=.091*wLine(wh-1.,.014);
`
const plates={
  jacket:`
    float wFront=smoothstep(52.,103.,wp.z);
    float wBack=1.-smoothstep(-42.,-10.,wp.z);
    float wBody=1.-smoothstep(105.,139.,wx);
    float wUnder=wBell((wy-1127.-.089*wx)/20.)*wBody*wFront;
    float wArm=wBell((wx-134.+.13*(wy-1110.))/28.)*wBell((wy-1125.)/99.);
    float wSeam=wp.x-12.-(wy-1046.)*.054;
    float wTop=wBell((wy-1172.-.55*wx)/21.)*wFront;
    float wLo=wBell((wy-1056.)/25.)*wBody;
    vec3 wShadow=vec3(.104,.080,.074);
    ink=mix(wRGB(41.,23.,23.),wRGB(85.,55.,51.),wLight);
    ink+=vec3(.047,.030,.023)*pow(wSpec,8.);
    ink-=wShadow*(wUnder+.76*wArm+.54*wTop+.37*wLo);
    if(wCut.x>.5){
      // The original live pressure field changes the broad relief at the
      // joint. Add the longer fan of gathers sewn into the sleeve head
      // and cuff, following the same curved grain around the arm.
      float a=wx-167.+.163*(wy-1072.);
      float h=wy-1066.-.62*a-.006*a*a;
      float front=smoothstep(-13.,16.,wp.z);
      float side=sign(wp.x);
      float elbow=wTuck(h,6.4,(a-2.)/38.)
        +.77*wTuck(h-23.+.26*a,4.8,(a+6.)/33.)
        +.67*wTuck(h+32.-.25*a,5.3,(a-16.)/32.);
      float cap=a-.107*(wy-1250.)+.0027*(wy-1269.)*(wy-1269.);
      float fan=wTuck(cap-7.+.8*side,3.4,(wy-1256.)/49.)
        +.71*wTuck(2.-a+.19*(wy-1267.),2.6,(wy-1237.)/50.)
        +.43*wTuck(cap-22.,2.2,(wy-1259.)/40.)
        +.57*wTuck(wy-1214.+.65*a+.009*a*a,4.4,(a+16.)/29.);
      float ring=atan(wp.z-14.+.15*(wy-900.),wx-200.+.224*(wy-880.));
      float wave=ring*11.+.65*sin(ring*4.+.4)+.7*sin(2.*ring+.048*(wy-880.));
      float gather=wTuck(sqrt(max(0.,.5-.5*cos(wave))),.21,(wy-889.)/62.);
      float fore=wTuck(a+.29*(wy-962.)+2.+.001*(wy-962.)*(wy-962.),4.9,(wy-949.)/76.);
      // Wrap the compressed folds across the outside of the elbow. The
      // grain turns away from the viewer with the upper forearm.
      float z=wp.z+6.+.05*(wy-1050.);
      float outer=smoothstep(6.,34.,a);
      float seam=z+13.-.09*(wy-1120.);
      float outside=wTuck(wy-1047.+.39*z+.006*z*z,6.,(z-5.)/38.)
        +.78*wTuck(wy-1022.-.44*z+.008*z*z,4.6,(z+6.)/36.)
        +.63*wTuck(wy-991.+.54*z,6.,(z-16.)/31.)
        +.56*wTuck(z+.26*(wy-1230.)-6.,4.,(wy-1254.)/53.)
        +.48*wTuck(z-.28*(wy-1230.)-16.,3.8,(wy-1246.)/59.);
      ink-=wShadow*(.96*front*elbow+fan*(.51+.38*front)+1.08*gather+.60*fore+.72*outer*outside);
      ink-=outer*(.03*wLine(seam,.73)-.014*wLine(seam-1.83,.63));
      ink+=vec3(.047,.033,.024)*wBell((a-26.)/11.)*wBell((wy-1140.)/130.);
    }else{
      // Front drape, the two darts pulled from the center placket,
      // a softer curved return beneath the square back yoke.
      float u=abs(wp.x-5.);
      float pull=wTuck(wy-1144.+u*.39-.085*wp.x,6.8,(u-31.)/34.)
        +.78*wTuck(wy-1122.+u*.27+.14*wp.x,5.6,(u-23.)/27.);
      float rear=wy-1114.-.0038*wx*wx;
      ink-=wShadow*(pull*wFront+.72*wBack*wTuck(rear,7.2,wx/109.));
      ink-=.098*wFront*wBell((wp.x+3.)/11.)*(wBell((wy-1156.)/10.)+wBell((wy-1093.)/10.));
      float seam=wLine(wSeam,.88)+.36*wBell((wSeam-2.)/3.)-.28*wLine(wSeam+1.86,.61);
      ink-=.123*seam*wFront*(1.-smoothstep(1159.,1163.,wy));
      float y=wy-1119.-.149*(wx-61.);
      float pocket=smoothstep(55.,64.,wx)*(1.-smoothstep(106.,114.,wx));
      ink-=wShadow*wFront*pocket*(.77*wBell((y+36.)/4.)+.32*wBell(y/4.5));
      ink+=.024*wLine(wy-1048.,.71);
    }
    ink+=vec3(.052,.042,.036)*wEdge*smoothstep(-.5,.6,lit);
  `,
  jacket_finish:`
    ink=mix(wRGB(21.,10.,12.),wRGB(42.,20.,19.),wLight);
    vec3 wPocket=mix(wRGB(42.,23.,22.),wRGB(82.,51.,47.),wLight);
    float lip=min(min(wCut.x,1.-wCut.x),min(wCut.y,1.-wCut.y));
    wPocket-=.062*(1.-smoothstep(.0,.47,wCut.y))+.032*wCut.x;
    wPocket+=.028*wBell((wCut.y-.68-.09*wCut.x)/.27);
    wPocket+=.034*wLine(lip-.043,.013)-.085*wLine(lip,.015);
    ink=mix(ink,wPocket,step(.42,vColor.r));
  `,
  cuffs:`
    float wh=(mod(tex.y*1024.-361.4,107.)-18.6)/68.;
    ink=wWhite-.12*(1.-smoothstep(-.09,.02,wh));
    ink-=.209*(wLine(wh-.086,.012)+wLine(wh-.92,.013));
    ink=mix(ink,wSatin-.048,wLine(wh-.235,.070));
    ink+=.044*wLine(wh-.196,.011);
  `,
  sleeve_ends:`
    float wa=tex.x*1024.;
    ink=wWhite-.028-.060*cos(wa*.58)-.153*wLine(sin(wa*.29),.13);
  `,
  buttons:pearl,
  blouse_buttons:pearl+`
    ink-=vec3(.18,.16,.12)*wLine(wr-.838,.114);
  `,
  blouse:`
    float bib=smoothstep(1200.,1253.,wy)*smoothstep(40.,73.,wp.z);
    float center=wp.x-1.85;
    float y=wy-1285.-.0054*center*center;
    float tuck=sin(.52*center+.046*y*sin(.31*center));
    float ruffle=smoothstep(0.,4.,y);
    ink=wWhite-.024;
    ink-=.23*wLine(abs(center)-7.7,.51)*(1.-ruffle);
    ink-=bib*(.21*wLine(tuck,.137)*ruffle+.075*cos(1.04*center)*ruffle
      +.055*wBell(y/4.2)+.32*wLine(y,.38)+.29*wLine(y-2.7,.37)-.081*wLine(y-1.35,.97));
    float waist=1.-smoothstep(1034.,1080.,wy);
    float fold=sin(.16*wp.x+.16*wp.z+.14*wy+.46*sin(.26*wp.x));
    ink-=waist*vec3(.148,.148,.124)*(.8+.6*wBell(2.7*fold));
  `,
  collar:`
    ink=mix(wWhite,vec3(.994,.978,1.),.61*(1.-wLight))-vec3(.051,.058,.032)*smoothstep(1310.,1348.,wy);
    float bow=wBell((wy-1265.+.21*wx)/7.)*wBell((wx-23.)/19.);
    ink-=.104*bow*smoothstep(50.,89.,wp.z);
    float d=min(abs(wCut.x-15.7),abs(wCut.x-22.3));
    ink=mix(ink,wSatin-.065,wLine(d,2.01));
    ink-=vec3(.14,.16,.14)*wLine(wCut.x-1.6,.58)+.105*wBell(wCut.x/4.);
    float wTip=1.-smoothstep(1165.,1189.,wy);
    ink=mix(ink,wRGB(73.,43.,38.),wTip*wTip);
  `,
  collar_trim:`
    ink=mix(wWhite-.009,wSatin-.044,wCut.x);
    float wTip=1.-smoothstep(1165.,1189.,wy);
    ink=mix(ink,wRGB(73.,43.,38.),wTip*wTip);
  `,
  collar_lace:`
    // Twelve samples per sewn scallop. Center both lines of embroidery
    // on the open eyelets from collarFabric, with a raised satin rim.
    float t=wCut.y;
    float row=wCut.x*6.;
    vec2 p=vec2(fract(row)-.5,(t-.67)*2.58);
    vec2 q=vec2(fract(row*.5+.5)-.5,(t-.33)*1.55);
    float hole=min(length(p)/.225,length(q)/.136);
    float arc=t-.88+.034*cos(6.283185*row);
    float thread=wLine(arc,.039)+wLine(hole-1.25,.24);
    vec3 pearl=mix(wWhite,vec3(1.,.994,.986),.59);
    ink=pearl-vec3(.079,.089,.074)*(1.-thread);
    ink-=vec3(.21,.22,.19)*wLine(hole,1.);
    ink-=.24*wLine(t-.98,.019)+.11*wBell((t-.19)/.13);
    ink+=.041*wLine(t-.51,.05);
    #ifdef USE_COLOR_ALPHA
      // Replace the coarse interpolated vertex alpha with per-fragment
      // coverage at the same sewn locations.
      float aa=max(.025,.64*fwidth(hole));
      diffuseColor.a=smoothstep(.62-aa,.62+aa,hole);
    #endif
  `,
  chest_bow:ribbon+`
    float wTie=abs(wp.x-1.7);
    float wKnot=(1.-smoothstep(4.,6.,wTie))*smoothstep(1259.,1265.,wy);
    ink-=.11*wBell((wTie-6.)/6.)*smoothstep(1240.,1268.,wy);
    ink+=.071*wBell((wTie-23.+.12*(wy-1265.))/5.6)*smoothstep(1240.,1268.,wy);
    ink+=.041*wBell((wy-1236.-.42*wTie)/11.);
    ink-=.069*pow(max(0.,1.-nv),2.);
    ink+=.071*wKnot*wBell((wy-1274.)/4.5);
    float catchLight=wBell((wTie-27.+.57*(wy-1263.))/2.7)*smoothstep(1250.,1268.,wy);
    ink+=vec3(.106,.082,.068)*catchLight;
    ink-=.038*wBell((wTie-14.+.22*(wy-1230.))/3.)*wBell((wy-1230.)/25.);
  `,
  leg_ribbons:ribbon,
  skirt:`
    float wh=wCut.y;
    float wa=atan(wp.x,wp.z-22.);
    float wPhase=wa*23.+.68*sin(wa*9.+wh)+wh*.5+.43*sin(17.*wa);
    float wGather=wBell(sin(wPhase)*5.)*wBell(wh*2.3);
    float wFold=wBell(sin(wPhase-.34)*2.)*wBell(wh*1.7);
    vec2 wDist=abs(wHem)-1.;
    float foldDistance=min(wDist.x,wDist.y);
    float wPleat=wBell(foldDistance/(8.4-3.6*wh));
    float wLip=step(0.,wDist.x<wDist.y?wHem.x:wHem.y);
    float wWall=1.-smoothstep(.45,.88,nv);
    vec3 wLavender=vec3(.191,.204,.119);
    ink=wWhite-.38*wLavender*wWall;
    if(wCut.x<.5){
      ink-=wLavender*wBell((wh-.16)/.122);
      ink-=.23*wLine(wx-73.-wh*45.,.80)*smoothstep(43.,70.,wp.z);
      ink-=.67*wLavender*wBell((wx-71.-wh*45.)/5.)*smoothstep(43.,70.,wp.z);
      ink-=.44*wLavender*wBell(sin(wa*10.+.39*sin(wa*7.)+.24*wh)*6.)*wBell((wh-.20)/.22);
    }else{
      // Distinguish the exposed lip, the broad translucent fold and
      // the narrow return beneath it. Shade these from the actual cut
      // and retain an asymmetric pinch beneath each gathered seam.
      ink-=wLavender*(1.03-.82*wLip)*wPleat;
      ink+=.034*wLip*wBell((foldDistance-4.)/4.);
      if(wCut.x<1.5){
        float t=wh/(.32+.08*cos(wa*19.));
        float pinch=1.-smoothstep(.36,1.,t);
        ink-=wLavender*(1.19*wGather+.48*wFold+.84*wBell(wh/.08));
        ink-=vec3(.27,.24,.21)*wLine(sin(wPhase),.12*pinch)*pinch;
      }else{
        float wAO=1.-smoothstep(.62,.76,wh+.016*sin(wa*44.));
        ink-=wLavender*(1.34*wAO+.15*wPleat);
        ink-=.18*wBell((wh-.72+.015*cos(wa*44.))/.018)*wPleat;
        ink=mix(ink,wSatin-.082,wLine(wh-.918,.018));
        ink-=.079*wLine(abs(wh-.918)-.016,.003);
      }
      float line=wLine(foldDistance,.76);
      ink-=vec3(.48,.45,.39)*wLip*line;
      ink-=vec3(.159,.168,.112)*(1.-step(-.5,foldDistance));
    }
    ink-=vec3(.46,.43,.38)*wLine(wh-1.,.0067);
    // Inward travel darkens the recess. Preserve light on raised edges.
    float squeeze=smoothstep(.0004,.014,wLoad);
    ink-=wLavender*squeeze*(.46+.29*wWall+.24*wPleat*(1.-wLip));
  `,
  skirt_lace:`
    // Five embroidered petals around a small eyelet, alternating with
    // paired leaves. Stitch outlines darken in the recesses and the
    // raised thread reflects a narrow pearl-coloured highlight.
    float a=wCut.x,h=wCut.y;
    float phase=a*6.283185;
    float ridge=cos(phase+.73*sin(phase*2.));
    vec2 p=vec2(fract(a)-.5,h-.505-.066*ridge);
    float r=length(p);
    float theta=atan(p.y,p.x+.00001);
    float petal=r-.259-.083*cos(5.*theta+.39);
    float leaf=length(vec2((fract(a+.5)-.5)*1.47,h-.49+.13*cos(3.*phase)))-.175;
    float arc=h-.805+.086*cos(phase);
    float veining=wLine(petal,.017)+wLine(r-.109,.017)+wLine(leaf,.015);
    float binding=wLine(arc,.023)+wLine(h-.924,.019);
    float turn=1.-smoothstep(.053,.40,h);
    float tuck=wBell((sin(phase+.6*h)*3.))*turn;
    float openwork=wLine(r,.076)+wLine(length(vec2(fract(a*5.)-.5,5.*arc-.16)),.145);
    vec3 shadow=vec3(.193,.192,.178);
    ink=mix(wWhite,vec3(1.,.987,.973),.51);
    ink-=shadow*(.67*turn+.64*tuck+.31*wBell(petal/.065)+.22*ridge);
    ink-=shadow*(.71*veining+.89*binding+1.24*openwork);
    ink+=.053*wLine(petal-.058,.031)+.057*wLine(arc-.051,.023);
    ink-=.122*wLine(h-.982,.016);
  `,
  leg_lace:`
    float wa=atan(wx-(wy>380.?68.:54.),wp.z-22.)*.15915494*(wy>380.?21.:16.);
  `+lace,
  stockings:`
    // The authoring sheet includes other objects behind the calf. The sock
    // uses a neutral fibre shader on its whole surface, including its sole.
    float softFace=.56+.44*smoothstep(-.95,.78,lit);
    float pearl=pow(max(0.,1.-nv),2.);
    float thread=.0017*sin(rest.y*2120.)*(1.-smoothstep(.13,.86,abs(fwidth(rest.y)*1120.)));
    ink=vec3(.963,.966,.987)+(.041*softFace-.034*pearl-.029*(1.-shade)-.018)+thread;
    ink=mix(ink,vec3(.906,.912,.941),.16*smoothstep(.94,1.,pearl));
  `,
  brief:`
    // Distances along the garment are interpolated from the cut pattern.
    float leg=tex.x, waist=tex.y;
    float band=max(1.-smoothstep(5.7,7.05,leg),1.-smoothstep(10.2,11.6,waist));
    float s=wp.x+wp.z*smoothstep(96.,150.,wx)*sign(wp.x);
    float thread=sin(7.85*s)*sin(7.9*wp.y)*(1.-smoothstep(.15,.45,fwidth(s)));
    float rib=sin(s*3.0)*(1.-smoothstep(.43,1.7,fwidth(s)));
    float facing=.48*wLight+.27*shade+.25*nv;
    ink=mix(wRGB(177.,166.,183.),wRGB(255.,253.,249.),facing);
    ink+=.012*thread+.028*wEdge+.018*pow(wSpec,9.);
    ink=mix(ink,ink*vec3(.992,.985,.989)+.016*rib+.053*pow(wSpec,24.),band);
    float seal=wLine(waist-10.55,.25)+wLine(leg-6.47,.25);
    float tip=wLine(waist-1.2,.18)+wLine(leg-1.,.18);
    float stitch=wLine(leg-4.74,.17)+wLine(waist-8.75,.17);
    ink-=vec3(.15,.17,.14)*(seal+.64*tip+stitch*(.48+.35*rib));
    float scallop=waist-4.0+.86*cos(1.06*s);
    ink+=.047*wLine(scallop,.34)-.071*wLine(scallop-.52,.19);
    // Two slight tension folds run out from the side of the elastic.
    float crease=wx+.49*waist-114.;
    float gathered=smoothstep(12.,18.,waist)*(1.-smoothstep(28.,48.,waist))*smoothstep(45.,87.,wp.z);
    ink-=gathered*(.074*wBell(crease/1.65)+.044*wBell((crease-6.)/1.3)-.035*wBell((crease+2.)/2.3));
    float seam=wp.z-20.+.036*(wp.y-858.);
    ink-=(.091*wLine(seam,.31)+.052*wLine(seam-1.28,.21))*smoothstep(85.,109.,wx);
    float gusset=max(wLine(wp.z-73.+.006*wx*wx,.38),wLine(wp.z+32.-.004*wx*wx,.38));
    ink-=.078*gusset*(1.-smoothstep(24.,42.,wx))*(1.-smoothstep(797.,821.,wp.y));
    ink-=vec3(.17,.18,.14)*wBell(wp.x/9.5)*wBell((waist-7.4)/4.8)*smoothstep(68.,92.,wp.z);
  `,
  brief_bow:`
    vec3 ref=reflect(-V,N);
    float lobe=wBell((ref.y-.23+.21*ref.x)/.32);
    float satin=.37*wLight+.19*nv+.27*shade;
    float ribbonHeight=wp.y-895.2;
    float diagonal=ribbonHeight-.17*wx;
    float tuck=exp(-.39*abs(wx-1.72))*wBell(diagonal/1.37);
    float surface=wp.z-109.8;
    satin+=.137*smoothstep(.56,1.95,surface)-.20*tuck;
    ink=mix(wRGB(154.,140.,158.),wRGB(255.,254.,249.),satin)
        +.068*lobe+.067*pow(wSpec,40.)-.099*wEdge;
    float middle=1.-smoothstep(1.06,1.65,wx);
    ink+=.045*middle-.092*wBell((wx-1.52)/.51);
    ink-=vec3(.102,.089,.064)*smoothstep(1.52,2.3,wx)*(1.-smoothstep(.56,1.33,surface));
    ink+=.044*wBell((diagonal-.72)/.44)*smoothstep(1.9,4.4,wx);
  `,
  belt:`
    float h=wCut.y;
    float buckle=wBell((wx-16.)/7.)*smoothstep(85.,108.,wp.z);
    ink=mix(wRGB(28.,13.,16.),wRGB(81.,44.,38.),wLight);
    ink+=.041*pow(wSpec,45.)-.079*buckle;
    if(wCut.x<.5){
      ink-=.059*wBell(h/.31);
      ink-=.12*wLine(abs(h-.5)-.46,.042);
      ink+=.029*wLine(h-.802,.023);
    }
  `,
  belt_buckle:metal+`
    float x=abs(wp.x+.94),y=abs(wy-1024.5);
    float edge=max(x/16.86,y/10.93);
    float glint=wBell((wp.x+13.-.26*(wy-1024.))/2.)+.71*wBell((wy-1016.)/1.25);
    ink=mix(ink,wRGB(246.,211.,178.),.23)+.38*glint;
    ink-=.243*wLine(edge-1.,.039);
  `,
  buckles:metal,
  shoe_straps:`
    ink=wSatin-.069+.24*pow(wSpec,36.);
    ink-=.102*wLine(abs(wCut.y)-1.,.105);
    ink+=.051*wLine(wCut.y-.54,.10);
  `,
  shoes:`
    vec3 wr=reflect(-V,N);
    vec2 wWindow=(wr.xy-vec2(-.398,.61))*vec2(2.90,5.5);
    float wGlint=.31*pow(wSpec,46.)+.59*(1.-smoothstep(.53,1.07,length(wWindow)));
    wGlint+=.31*pow(max(0.,dot(wr,normalize(vec3(.43,.68,.72)))),105.);
    float wSide=wBell((wr.x+.33)/.17);
    ink=mix(wRGB(29.,15.,16.),wRGB(79.,42.,35.),wLight);
    ink+=vec3(.12,.095,.081)*wSide*(1.-wCut.x*.56);
    ink+=vec3(.79,.71,.66)*wGlint+.075*pow(wSpec,11.);
    ink-=.083*wEdge;
    ink-=.094*wLine(wCut.y-.06,.018);
    if(wCut.x<.5){
      ink-=.038+.10*wLine(wCut.y-.91,.024);
      ink+=.093*wLine(wCut.y-.114,.017);
    }
  `
}

export function paintWear(id,mesh,THREE){
  const plate=plates[id]
  if(!plate)return null
  const cut=pattern(id,mesh,THREE)
  const skirt=id==='skirt'
  if(skirt&&!mesh.geometry.hasAttribute('clothLoad')){
    mesh.geometry.setAttribute('clothLoad',new THREE.BufferAttribute(new Float32Array(mesh.geometry.attributes.position.count),1))
  }
  return {
    defs:helpers,
    vary:cut?`
      #ifdef PAINT_VERTEX
        attribute vec2 cutCoord;
        ${skirt?'attribute vec2 hemDistance; attribute float clothLoad;':''}
      #endif
      varying vec2 wCut;
      ${skirt?'varying vec2 wHem; varying float wLoad;':''}
    `:'',
    vertex:cut?'wCut=cutCoord;'+(skirt?'wHem=hemDistance; wLoad=clothLoad;':''):'',
    frag:'{'+base+plate+'ink=clamp(ink,vec3(.035),vec3(1.));}'
  }
}
