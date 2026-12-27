import {InkResolve} from './inkResolve.js'
import {FringeInk} from './fringeInk.js'
import {UnsignedInt248Type,DepthStencilFormat,HalfFloatType,UnsignedByteType,WebGLRenderTarget, DepthTexture, Camera, Scene, PlaneGeometry, ShaderMaterial, Mesh, Vector2, Vector3} from 'three'

// Screen-space contact shadows for the monochrome material. Opposite
// depth samples cancel the slope of a plane. Evaluate in metres, so
// seams do not change width as the camera moves in for inspection.
export class Clay {
  constructor(r){
    const depth=new DepthTexture(1,1,UnsignedInt248Type)
    depth.format=DepthStencilFormat
    this.fringe=new FringeInk()
    this.resolve=new InkResolve()
    const target=this.target=new WebGLRenderTarget(1,1,{type:r.extensions.has("EXT_color_buffer_float")?HalfFloatType:UnsignedByteType,depthTexture:depth,stencilBuffer:true})
    const u=this.u={scaleInk:{value:1},painted:{value:false},lines:{value:true},base:{value:target.texture},zmap:{value:target.depthTexture},px:{value:new Vector2()},params:{value:new Vector3()}}
    u.worldLayer={value:false}
    u.depthSpan={value:3.2}
    u.glow={value:0}
    this.scene=new Scene()
    this.camera=new Camera()
    const mat=new ShaderMaterial({
      uniforms:u,depthTest:false,depthWrite:false,
      vertexShader:`varying vec2 st;
        void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`uniform bool painted,lines;
        uniform float scaleInk,depthSpan,glow;
        uniform highp sampler2D base,zmap;
        uniform bool worldLayer;
        uniform vec2 px;
        uniform vec3 params;
        varying vec2 st;
        float distanceAt(vec2 t){
          float d=texture2D(zmap,t).x;
          return params.x/(params.y-d*depthSpan);
        }
        float pairAO(vec2 r,float z,float scale){
          float a=clamp((z-distanceAt(st+r*px))/scale,-1.0,1.0);
          float b=clamp((z-distanceAt(st-r*px))/scale,-1.0,1.0);
          return max(0.,a+b-.10)*smoothstep(.12,.38,a+b);
        }
        // Distance-curvature rather than Sobel on raw depth keeps a sloped
        // surface unmarked. Sample the foreground side of a discontinuity.
        float contour(vec2 r,float z,float cut) {
          float dn=distanceAt(st+r*px)-z;
          float dp=distanceAt(st-r*px)-z;
          // Camera-space depth is reciprocal, so on a receding flat
          // floor dn + dp can be large even at constant surface slope.
          float gap=worldLayer ? z*(dn/max(.00001,z+dn)+dp/max(.00001,z+dp)) : dn+dp;
          return smoothstep(cut,cut*2.8,gap);
        }
        // Steep neighbouring facets of one foot have very different eye
        // depth. Draw ink only at a real transition to another surface,
        // including the other leg. Same-leg folds retain their soft AO.
        float fibreEdge(vec2 r,float z,float tag){
          vec2 p=st+r*px;
          float coverage=smoothstep(.022,.087,abs(texture2D(base,p).a-tag));
          float depth=distanceAt(p)-z;
          // A distant toe visible behind the heel contributes a faint
          // line of shade, even though the two surfaces are one garment.
          return max(.113*smoothstep(.037,.085,depth),coverage*smoothstep(.0006,.005,depth));
        }
        float grain(vec2 p){
          vec3 q=fract(vec3(p.xyx)*.1031);
          q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z)-.5;
        }
        void main(){
          vec4 sampleColor=texture2D(base,st);
          vec3 color=sampleColor.rgb;
          float alpha=sampleColor.a;
          float d=texture2D(zmap,st).x;
          if(worldLayer && alpha>.395 && alpha<.65 && d<.99999){
            // Environment pigments have baked light. A four-tap depth
            // edge is sufficient and preserves the colour of the floor.
            float z=params.x/(params.y-d*depthSpan);
            float cut=max(.015,params.z*8.);
            float silhouette=max(contour(vec2(1.,0.),z,cut),contour(vec2(0.,1.),z,cut));
            if(lines){
              float inner=max(contour(vec2(.62,0.),z,cut*.67),contour(vec2(0.,.62),z,cut*.67));
              vec3 ink=vec3(.153,.061,.063)+.164*color;
              color=mix(color,ink,.363*silhouette+.11*inner);
            }
            alpha=1.;
          }else if(d<.99999){
            float z=params.x/(params.y-d*depthSpan);
            float s=max(.0017,params.z*1.5);
            vec2 r=vec2(s/params.z,0.);
            float a=pairAO(r,z,1.8*s)+pairAO(r.yx,z,1.8*s);
            r=vec2(.71,.71)*s/params.z*2.7;
            a+=.71*(pairAO(r,z,5.*s)+pairAO(vec2(r.y,-r.x),z,5.*s));
            r=vec2(7.,2.)*s/params.z;
            a+=.55*(pairAO(r,z,13.*s)+pairAO(vec2(r.y,-r.x),z,13.*s));
            if(painted) {
              // Pale fibres scatter the contact light over a wider area.
              // Only the room's lit knit pass tags alpha. Preserve normal
              // opaque output and the depth silhouette against other objects.
              float layer=alpha;
              bool knit=worldLayer && (abs(layer-.745)<.012 || abs(layer-.854)<.012);
              if(knit) {
                alpha=1.;
                color*=exp(-vec3(.028,.028,.026)*min(a,1.45));
              }else color*=exp(-vec3(.066,.094,.112)*min(a,3.2));
              float mark;
              if(knit){
                float w=clamp(.00151*scaleInk/params.z,1.18,2.32);
                vec2 x=vec2(w,0.),y=x.yx,p=vec2(w*.7071),q=vec2(p.x,-p.x);
                mark=max(max(max(fibreEdge(x,z,layer),fibreEdge(-x,z,layer)),max(fibreEdge(y,z,layer),fibreEdge(-y,z,layer))),
                         max(max(fibreEdge(p,z,layer),fibreEdge(-p,z,layer)),max(fibreEdge(q,z,layer),fibreEdge(-q,z,layer))));
              }else{
              float width=clamp(.00144*scaleInk/params.z,1.18,7.1);
              float cut=max(.0017*scaleInk,params.z*width*2.65);
              vec2 u=vec2(width,0.),v=vec2(.7071,.7071)*width;
              float edge=max(max(contour(u,z,cut),contour(u.yx,z,cut)),
                             max(contour(v,z,cut),contour(vec2(-v.x,v.y),z,cut)));
              float inside=max(max(contour(u*.61,z,cut*.71),contour(u.yx*.61,z,cut*.71)),
                             max(contour(v*.61,z,cut*.71),contour(vec2(-v.x,v.y)*.61,z,cut*.71)));
              mark=.62*smoothstep(.11,.88,edge)+.38*smoothstep(.06,.79,inside);
              // Strengthen the narrow ink rim where the jaw meets the neck
              // and where a free strand crosses a distant surface.
              mark=max(mark,smoothstep(.84,1.,edge)*smoothstep(.48,.92,inside));
              }
              vec3 stroke=vec3(.024,.006,.008)+.011*color;
              if(lines) color=mix(color,stroke,.991*mark);
              color+=.008*grain(gl_FragCoord.xy)*sqrt(max(vec3(.003),color));
            } else color*=1.10*exp(-.195*a);
          }else if (painted && lines) {
            // A sub-pixel outer rim keeps fine fittings visible at full height.
            float rim=step(texture2D(zmap,st+vec2(px.x,0.)).r,.99997)
                     +step(texture2D(zmap,st-vec2(px.x,0.)).r,.99997)
                     +step(texture2D(zmap,st+vec2(0.,px.y)).r,.99997)
                     +step(texture2D(zmap,st-vec2(0.,px.y)).r,.99997);
            float edge=min(.91,rim*.47);
            color=mix(color,vec3(.030,.008,.011),edge);
            alpha=max(alpha,edge);
          }
          if(glow>0.){
            vec3 light=vec3(0.);
            for(int i=0;i<16;i++){
              float a=float(i)*2.39996;
              vec2 at=st+vec2(cos(a),sin(a))*px*(2.+float(i)*.89);
              if(texture2D(zmap,at).r<.99998)
                light+=max(vec3(0.),texture2D(base,at).rgb-.56);
            }
            color+=light*glow/16.;
          }
          gl_FragColor=vec4(color,alpha);
          // Both the optional antialias pass and the canvas use display colour.
          gl_FragColor=sRGBTransferOETF(gl_FragColor);
          gl_FragColor.rgb*=alpha;
        }`
    })
    const sheet=new Mesh(new PlaneGeometry(2,2),mat)
    sheet.frustumCulled=false
    this.scene.add(sheet)
  }
  draw(stage,w,h,high){
    const {r,scene,eye,distance}=stage, t=this.target
    t.setSize(w,h)
    r.setRenderTarget(t)
    this.u.scaleInk.value=stage.canvas.hasAttribute('data-garment')?.22:stage.lab?.ink??1
    this.u.glow.value=stage.lab?.glow??0
    this.u.worldLayer.value=!!stage.lab?.worldLayer
    this.u.painted.value=stage.color.enabled
    this.u.lines.value=stage.color.lines
    r.state.buffers.stencil.setMask(0xff)
    stage.color.draw(stage)
    this.fringe.draw(stage)
    const resolve=stage.lab?.budget>=1e6
    if(resolve)this.resolve.begin(r,w,h)
    else r.setRenderTarget(null)
    this.u.px.value.set(1/w,1/h)
    const [near,far]=stage.depthRange??[distance-1.6,distance+1.6]
    this.u.depthSpan.value=far-near
    this.u.params.value.set(near*far,far,high/h)
    r.render(this.scene,this.camera)
    if(resolve)this.resolve.end(r,this.camera)
  }
}
