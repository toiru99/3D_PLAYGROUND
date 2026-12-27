import {Mesh,PlaneGeometry,Scene,ShaderMaterial,Vector2,WebGLRenderTarget} from 'three'

// Work on display colour after the depth ink pass. Hair strands are much
// thinner than an eyelid. Sample along a contour, leaving the highlights,
// colour ramps and fine texture between the strokes intact.
export class InkResolve {
  constructor(){
    const target=this.target=new WebGLRenderTarget(1,1,{depthBuffer:false})
    const pixel=this.pixel=new Vector2(1,1)
    this.scene=new Scene()
    const material=new ShaderMaterial({
      uniforms:{image:{value:target.texture},stepUV:{value:pixel}},
      depthTest:false,depthWrite:false,
      vertexShader:`varying vec2 p;
        void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`uniform sampler2D image;
        uniform vec2 stepUV;
        varying vec2 p;
        float y(vec3 c){return dot(c,vec3(.27,.61,.12));}
        void main(){
          vec2 dx=vec2(stepUV.x,0.),dy=vec2(0.,stepUV.y);
          vec4 center=texture2D(image,p);
          float c=y(center.rgb);
          vec3 L=texture2D(image,p-dx).rgb, R=texture2D(image,p+dx).rgb;
          vec3 B=texture2D(image,p-dy).rgb, T=texture2D(image,p+dy).rgb;
          float l=y(L),r=y(R),b=y(B),t=y(T);
          float lo=min(c,min(min(l,r),min(b,t)));
          float hi=max(c,max(max(l,r),max(b,t)));
          float span=hi-lo;
          if(span<max(.049,.114*hi)){gl_FragColor=center;return;}
          float tl=y(texture2D(image,p-dx+dy).rgb);
          float tr=y(texture2D(image,p+dx+dy).rgb);
          float bl=y(texture2D(image,p-dx-dy).rgb);
          float br=y(texture2D(image,p+dx-dy).rgb);
          vec2 grad=vec2(2.*(r-l)+tr+br-tl-bl,2.*(t-b)+tr+tl-br-bl);
          vec2 along=vec2(-grad.y,grad.x);
          float strength=max(abs(grad.x),abs(grad.y));
          if(strength<.22*span){
            // At the centre of a dark one-pixel line both slopes cancel.
            // Find its direction from the least different opposing pair.
            vec4 k=abs(vec4(l,b,tl,bl)-c)+abs(vec4(r,t,br,tr)-c);
            along=k.x<k.y?vec2(1.,0.):vec2(0.,1.);
            if(min(k.z,k.w)<min(k.x,k.y))along=vec2(1.,k.z<k.w?-1.:1.);
          }else along/=strength;
          vec2 q=stepUV*along;
          vec3 nearPair=.5*(texture2D(image,p-q*.66).rgb+texture2D(image,p+q*.66).rgb);
          vec3 farPair=.5*(texture2D(image,p-q*1.33).rgb+texture2D(image,p+q*1.33).rgb);
          vec3 ink=mix(nearPair,farPair,.286);
          float w=smoothstep(.099,.32,span);
          float diff=abs(y(ink)-c)/span;
          float opposed=abs(l+r+b+t-4.*c)/span;
          // Keep high contrast at tiny eyes, hair ribbons and lace tips.
          vec3 smoothInk=mix(center.rgb,ink,w*(.699-.415*smoothstep(.39,.82,diff)));
          smoothInk=mix(smoothInk,.25*(L+R+B+T),w*(.038+.146*smoothstep(1.7,3.8,opposed)));
          gl_FragColor=vec4(smoothInk,center.a);
        }`
    })
    const page=new Mesh(new PlaneGeometry(2,2),material)
    page.frustumCulled=false
    this.scene.add(page)
  }
  begin(renderer,w,h){
    this.target.setSize(w,h)
    this.pixel.set(1/w,1/h)
    renderer.setRenderTarget(this.target)
  }
  end(renderer,eye){
    renderer.setRenderTarget(null)
    renderer.render(this.scene,eye)
  }
}
