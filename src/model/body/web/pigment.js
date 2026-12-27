// The 01 drawing is a front-only texture source. The projector runs in
// bind coordinates, never screen coordinates. Only the material that owns
// a given patch can borrow its pigment. Turned surfaces keep their shader.
import {Texture, LinearMipmapLinearFilter, LinearFilter} from 'three'
const map={value:null},available={value:0}
let loading
export function originalPigment(renderer){
  return loading??=(async()=>{
    try {
      const r=await fetch('./data/pigment.webp?v='+window.__bundleId)
      if(!r.ok)throw Error('pigment.webp '+r.status)
      // The material atlas already contains only the centre strip.
      const cap=renderer.capabilities.maxTextureSize
      const scale=cap>=8192?1:cap>=4096?.5:.25
      const options={colorSpaceConversion:'none',resizeWidth:2560*scale,resizeHeight:8192*scale,resizeQuality:'high'}
      const bitmap=await createImageBitmap(await r.blob(),options)
      const t=new Texture(bitmap)
      // Stored values are the sRGB pigment numbers used throughout the
      // ramps. Apply the transfer function only once, at the shader output.
      t.flipY=false
      t.magFilter=LinearFilter;t.minFilter=LinearMipmapLinearFilter
      t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())
      t.needsUpdate=true
      renderer.initTexture(t)
      map.value=t;available.value=1
    }catch(e){console.warn('Using material colours without the 01 detail layer.',e)}
  })()
}
export const pigmentUniforms={uPrint:map,uAmount:available}
export const pigmentDefs=`
  uniform sampler2D uPrint;
  uniform float uAmount;
  vec3 printAt(vec2 p){
    return texture2D(uPrint,(p-vec2(256.,0.))/vec2(640.,2048.)).rgb;
  }
  float below(float a,float b,float x){return 1.-smoothstep(a,b,x);}
`
const channels={
  skin:`
    // Only the cheeks take colour from the portrait. The pale embroidery
    // in front of the legs belongs to the moving skirt, never the skin.
    float zone=smoothstep(315.,324.,row)*below(347.,355.,row)*below(59.,78.,col);
    float fleshMask=smoothstep(.83,.966,pigment.r)*smoothstep(.49,.76,pigment.g);
    influence=.43*zone*fleshMask*smoothstep(.044,.071,rest.z);
  `,
  hair:`
    float crown=smoothstep(.005,.075,rest.z)*smoothstep(1.438,1.505,rest.y);
    float strand=below(.88,.985,pigment.g)*smoothstep(.022,.066,pigment.r-pigment.g);
    float flare=smoothstep(.81,.96,pigment.g)*smoothstep(.03,.094,pigment.r-pigment.b)*below(190.,211.,row);
    influence=.71*crown*max(strand,flare)*smoothstep(.18,.42,pigment.r);
    // The portrait includes brows and lashes drawn through fringe locks.
    // Keep this section free of a second, fixed copy of those moving lines.
    influence*=1.-smoothstep(212.,232.,row)*below(329.,350.,row)*below(110.,130.,col);
  `,
  curl:`
    float flow=smoothstep(334.,379.,row)*below(665.,697.,row);
    float inside=smoothstep(.49,.64,pigment.r)*below(.89,.975,pigment.g);
    float gold=smoothstep(.038,.097,pigment.r-pigment.g)*smoothstep(.069,.149,pigment.r-pigment.b);
    float glint=smoothstep(.77,.95,pigment.g);
    influence=flow*inside*gold*(.64+.21*glint);
  `,
  jacket:`
    float cloth=below(.325,.49,pigment.g)*below(.47,.67,pigment.r);
    float sleeves=smoothstep(148.,169.,col)*smoothstep(633.,696.,row);
    float body=below(58.,79.,col)*smoothstep(607.,651.,row)*below(777.,796.,row);
    float back=smoothstep(-.012,.044,rest.z);
    influence=(.57*body+.66*sleeves)*cloth*back;
    influence*=smoothstep(.065,.13,pigment.r);
  `,
  skirt:`
    // Finish and piping have their own geometry. Project the pale blue-
    // violet pinch marks only onto the corresponding front pattern pieces.
    float cloth=smoothstep(.49,.81,pigment.b)*smoothstep(.35,.68,pigment.g)*below(.055,.136,pigment.r-pigment.g);
    float flatPart=below(182.,227.,col)*smoothstep(.046,.116,rest.z);
    float stroke=clamp((1.-pigment.g)*3.5,0.,1.);
    // Keep the inked edge and the dark woven ribbon from picking up the
    // projected white cloth on neighboring panels as the skirt folds.
    influence=flatPart*cloth*mix(.18,.79,stroke)*(1.-smoothstep(.865,.90,wCut.y));
  `,
  lace:`
    float fine=smoothstep(.65,.84,pigment.g)*below(.055,.14,pigment.r-pigment.g);
    influence=.43*smoothstep(.06,.118,rest.z)*fine;
  `,
  stockings:`
    influence=0.;
  `
}
export function pigment(id){
  const k=id.startsWith('skin')||id==='face'?'skin':
    id.startsWith('tails_tail')?'curl':id.startsWith('hair_')?'hair':id==='skirt_lace'?'lace':id
  if(!channels[k])return ''
  return `{
    vec2 proj=vec2(576.,608.)+vec2(rest.x,1.2-rest.y)*(4552./(4.-rest.z));
    float row=proj.y, col=abs(proj.x-576.);
    vec3 pigment=printAt(proj);
    float influence=0.;
    ${channels[k]}
    float accessible=smoothstep(.04,.51,vPaintNormal.z);
    ink=mix(ink,pigment,uAmount*influence*accessible);
  }`
}
