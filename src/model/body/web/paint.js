import {fringePart,markFringe} from './fringeInk.js'
// The authoring meshes are shared by the viewer, the drape and the
// independent surface tests. Only the draw call sees the ink materials.
import {originalPigment,pigment,pigmentDefs,pigmentUniforms} from './pigment.js'
import * as THREE from 'three'
import {paintFace} from './paintFace.js'
import {paintHair} from './paintHair.js'
import {paintWear} from './paintWear.js'

const common=`
  varying vec3 vPaintRest,vPaintNormal;
  varying vec2 vPaintTex;
`
const coordinates=`
  vec3 rest=vPaintRest;
  vec2 tex=vPaintTex;
  vec3 N=normalize(normal), V=normalize(vViewPosition);
  vec3 lightDir=normalize(vec3(-1.6,2.2,2.65));
  float nv=max(0.,dot(N,V)),lit=dot(N,lightDir);
  float shade=clamp(getShadowMask(),0.,1.);
  vec3 tone=sRGBTransferOETF(vec4(diffuseColor.rgb,1.)).rgb;
  vec3 ink=tone;
`
function material(id,base,spec,filter,study=false) {
  const m=base.clone()
  const {defs='',frag,vertex='',vary='',uniforms={}}=spec
  m.name=(study?'gray/':'color/')+id
  if(study)m.defines={...m.defines,STUDY_EYE:1}
  // Analytic eyelet coverage blends over the opaque jacket. Cutting
  // tiny holes in the depth map would make the contour pass draw a
  // black silhouette around every stitch. Preserve depth testing so
  // foreground curls and hands still occlude the lace.
  if(id==='collar_lace' && m.vertexColors){
    m.alphaTest=0
    m.transparent=true
    m.forceSinglePass=true
  }
  m.onBeforeCompile=(s,r)=>{
    // Retain the cloth normal perturbation, lace alpha and hair normal maps.
    base.onBeforeCompile(s,r)
    Object.assign(s.uniforms,pigmentUniforms,uniforms,filter?.uniforms)
    s.vertexShader='#define PAINT_VERTEX 1\nattribute vec3 paintRest,paintNormal;\n'+common+vary+'\n'+s.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vPaintRest=paintRest;vPaintNormal=paintNormal; vPaintTex=uv;\n'+vertex+'\n')
    const extra=base.customProgramCacheKey()==='jacket-cloth-relief-v1' ?
      'float brushShade=clamp(1.0+relief*64.0,0.72,1.23); ink*=brushShade;':''
    const setup=filter?coordinates.replace('normalize(vec3(-1.6,2.2,2.65))','normalize(labLight)'):coordinates
    s.fragmentShader=common+vary+'\n'+(filter?.header||'')+s.fragmentShader
      .replace('void main() {','#include <shadowmask_pars_fragment>\n'+pigmentDefs+defs+'\nvoid main() {')
      .replace('#include <opaque_fragment>',setup+'\n{\n'+frag+'\n}\n'+extra+pigment(id)+(filter?.fragment||'')+
        '\noutgoingLight=sRGBTransferEOTF(vec4(clamp(ink,0.,1.),1.)).rgb;\n#include <opaque_fragment>\n'+(filter?.afterOpaque||''))
  }
  m.customProgramCacheKey=()=>m.name.replace(/_[LR]$/,'')+'_'+base.customProgramCacheKey()+(filter?'_lab':'')
  return m
}
export class Paint {
  constructor(renderer,withDrawing=true){
    this.ready=withDrawing?originalPigment(renderer):Promise.resolve()
    this.meshes=new Map()
    this.enabled=!new URLSearchParams(location.search).has('gray')
    this.lines=true
    this.paper=new THREE.Color('#fffdf9')
  }
  register(mesh){
    if(this.meshes.has(mesh))return
    const g=mesh.geometry,id=mesh.name.replace(/_mesh$/,'')
    if(!g.getAttribute('paintRest'))g.setAttribute('paintRest',g.attributes.position.clone())
    if(!g.getAttribute('paintNormal'))g.setAttribute('paintNormal',g.attributes.normal?.clone()||g.attributes.position.clone())
    const spec=paintFace(id,mesh,THREE)||paintHair(id,mesh,THREE)||paintWear(id,mesh,THREE)
    if(!spec){console.warn('Missing color material',id);return}
    const part=fringePart(id)
    if(part)mesh.renderOrder=part>=4?102:101
    this.meshes.set(mesh,{id,spec,part,cache:new WeakMap(),study:new WeakMap()})
  }
  draw(stage,prepare=false){
    const {r,scene,eye,key}=stage
    const shadow=key.shadow,prior=shadow.intensity,background=scene.background
    try {
      if(stage.captureBackground!==undefined)scene.background=stage.captureBackground
      if(this.enabled) {
        shadow.intensity=1
        if(stage.captureBackground===undefined)scene.background=this.paper
      }
      for(const [mesh,entry] of this.meshes){
        if(!this.enabled&&!entry.spec.study&&!entry.part)continue
        const base=mesh.material,cache=this.enabled?entry.cache:entry.study
        entry.spec.update?.(stage)
        if(!cache.has(base)){
          const m=this.enabled||entry.spec.study?
            material(entry.id,base,entry.spec,this.enabled&&this.filter?.(entry.id),!this.enabled):base.clone()
          cache.set(base,markFringe(m,entry.part))
        }
        entry.base=base
        mesh.material=cache.get(base)
      }
      if(prepare)return r.compileAsync(scene,eye)
      r.render(scene,eye)
    } finally {
      for(const [mesh,entry] of this.meshes)if(entry.base){mesh.material=entry.base;entry.base=null}
      scene.background=background
      shadow.intensity=prior
    }
  }
}
