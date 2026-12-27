import * as T from 'three'
// Window light is fixed in the room. Only a small fill follows the lens.
// Bound the effect of the cel-shaded cut on pale knit and on the half-tones.
export function lightRoom(stage){
  const main=new T.Vector3(-1.76,3.42,2.11).normalize()
  const fill=new T.Vector3(2.12,1.3,-1.46).normalize()
  const direction=main.clone(),uniforms={labLight:{value:direction}}
  const screen=new T.Vector3(-.47,.49,.77).normalize()
  const plain={header:'uniform vec3 labLight;\n',uniforms,fragment:''}
  // Environment and fabric masks are read by the compositing pass only.
  // Direct sight and self images retain their original alpha.
  stage.worldPass={value:true}
  const knit={...plain,uniforms:{...uniforms,knitPass:stage.worldPass},
    header:plain.header+'uniform bool knitPass;\n',afterOpaque:'if(knitPass)gl_FragColor.a=rest.x>0.?.745:.854;\n'}
  stage.color.filter=id=>id==='stockings'&&stage.lab?.worldLayer?knit:plain
  const origin=new T.Vector3(0,.88,0),shadow=stage.key.shadow
  const look=()=>{
    const e=stage.eye
    direction.copy(main).transformDirection(e.matrixWorldInverse).lerp(screen,.64).normalize()
    // Keep the shadow map stable when orbiting or zooming in on details.
    stage.key.target.position.copy(origin)
    stage.key.position.copy(origin).addScaledVector(main,3.33)
    stage.fill.target.position.copy(origin)
    stage.fill.position.copy(origin).addScaledVector(fill,2.4)
    const size=1.24
    Object.assign(shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:1.6,far:5.3})
    shadow.normalBias=.0034;shadow.bias=-.00024;shadow.radius=2.3
    shadow.camera.updateProjectionMatrix()
  }
  return look
}

export function markWorld(root,enabled){
  root.traverse(o=>{
    const m=o.material
    if(!m||m.transparent||m.userData.worldLayer)return
    m.userData.worldLayer=true
    const f=m.onBeforeCompile
    m.onBeforeCompile=(s,r)=>{
      f.call(m,s,r)
      s.uniforms.worldPass=enabled
      s.fragmentShader='uniform bool worldPass;\n'+s.fragmentShader.replace('#include <dithering_fragment>',
        '#include <dithering_fragment>\nif(worldPass)gl_FragColor.a=0.5;\n')
    }
    m.customProgramCacheKey=()=> 'furnishings-mask-4'+(m.userData.feature??'')
    m.needsUpdate=true
  })
}
