import { Paint } from './paint.js'
import { groomRoll } from './groomRoll.js'
import { Clay } from './clay.js'
// The stage: draws a Figure (figure.js) like the other grey pictures of this project and lets a hand turn it. Draws only when something changed.
// Clay, light and cameras as in progress/web/viewer.js and body/render.py: straight from the front the camera of drawing 01, from every other side no perspective.
// in:  a canvas, a Figure: show(figure), then look('side'), fit(box), zoom(1.25), wire(true), skeleton.on = true, skeleton.marks = ['leftHand'], and draw() after a change;  out: the picture on the canvas, small pictures with snap()
import { add, rotate, sub } from './rules.js'
import { CapsuleView } from './capsuleView.js'
import { BufferAttribute, BufferGeometry, Camera, Color, DirectionalLight, DoubleSide, Float32BufferAttribute, HemisphereLight, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, PCFShadowMap, Quaternion, Scene, SphereGeometry, Vector3, WebGLRenderer } from 'three'

const DIST = 4, EYE = 1.2, FAR = 90, ROOM = 1.6 // camera of drawing 01: 4 m away, 1.2 m high; "no perspective" = 90 m away; what is drawn reaches 1.6 m to the front and back
const LIGHT = [-1.6, 2.2, 2.65], FILL = [2.45, .55, 1.45], BLUE = '#1f6fa8', PAPER = '#fafafb', INK = '#33231c', SWING = 13 // light, and the weak one that shows the forms in its shade: right, up, towards the viewer;  swing: so fast the picture goes where it has to (13: there in half a second)
export const VIEWS = { front: [0, 0], side: [90, 0], back: [180, 0], q: [-28, 0], lap: [-26, 21], left: [42, 6], right: [-42, 6] } // yaw and pitch in degrees; side = from her left; left, right = towards the hand on that side of her
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z), clamp = (x, a, b) => Math.min(b, Math.max(a, x))
export const soft = (x, a = 0, b = 1) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
export const CALM = matchMedia('(prefers-reduced-motion: reduce)')
/** 0..1, how far a movement of the camera is. With "fewer animations" set on the computer it is there at once. */
const passed = (t0, now) => CALM.matches ? 1 : soft((now - t0) / 500)

/** What has to be seen, { mid, high, wide } in metres, of one or more placed skeletons (Rig.place). names = only these bones, close by: around the balls that fill them (rig.json "balls"), from every side; close = their names. Without names the whole standing body: around its joints, the same from every side and also as the near camera in front sees it (a foot that steps forward is lower in the picture). */
export function boxOf(rig, all, names) {
  const balls = (rig.json.balls || []).filter(([b]) => names?.includes(b)), joints = placed => rig.bones.filter(b => !rig.helpers.has(b.name) && (!names || names.includes(b.name))).flatMap(b => [placed[b.name].p, rig.tip(b.name, placed)]).filter(Boolean).map(q => [...q, names ? .04 : 0])
  const m = names ? 0 : all.reduce((s, placed) => s + placed.hips.p[2] - rig.at.hips.pos[2], 0) / all.length / 2 // who sits or kneels has the feet where they were and the hips further back or in front: the middle is between them
  const p = all.flatMap(placed => balls.length ? balls.map(([b, x, y, z, r]) => [...add(placed[b].p, rotate(placed[b].q, sub([x, y, z], rig.at[b].pos))), r]) : joints(placed)); if (!names) p.push(...p.map(([x, y, z]) => { const k = DIST / (DIST - z + m); return [x * k, EYE + (y - EYE) * k, m, 0] }))
  const lo = [0, 1, 2].map(i => Math.min(...p.map(q => q[i] - q[3]))), hi = [0, 1, 2].map(i => Math.max(...p.map(q => q[i] + q[3])))
  if (names) { const [x, y, z] = lo.map((v, i) => (v + hi[i]) / 2); return { close: names.join(), mid: [x, y, z], high: Math.max(.26, hi[1] - lo[1] + .045), wide: 2 * Math.max(...p.map(q => Math.hypot(q[0] - x, q[2] - z) + q[3])) + .045 } }
  const low = Math.min(0, lo[1] - .04), top = Math.max(1.68, hi[1] + .05); return { mid: [0, (low + top) / 2, m], high: (top - low) * 1.05, wide: Math.max(.7, 2 * Math.max(...p.map(q => Math.hypot(q[0], q[2] - m))) + .14) }
}

export class Stage {
  /** turned(): called when the body was turned by hand;  body(): box around the whole body as it stands now, what "show everything" and zooming out lead to. */
  constructor(canvas, turned = () => {}, body = () => this.box) {
    const r = this.r = new WebGLRenderer({ canvas, antialias: true, alpha:true, powerPreference: 'high-performance' }); r.shadowMap.enabled = true; r.shadowMap.type = PCFShadowMap
    this.preparing=true
    this.color=new Paint(r,!canvas.hasAttribute("data-garment"))
    this.finish=new Clay(r)
    this.canvas = canvas; this.turned = turned; this.body = body; this.scene = new Scene(); this.scene.background = new Color(PAPER); this.eye = new Camera(); this.eye.matrixAutoUpdate = this.eye.matrixWorldAutoUpdate = false
    this.clay = new MeshLambertMaterial({ color: new Color().setRGB(.52, .52, .54), side: DoubleSide }); this.clays = new Map([[null, this.clay]]) // picture of grooves (normal map of light hair) or another shade (teeth, tongue, inside of the mouth) -> clay with it
    this.key = new DirectionalLight(0xffffff, 1.65); this.fill = new DirectionalLight(0xffffff, .69); this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.radius = 8; this.key.shadow.intensity=.31; this.scene.add(new HemisphereLight(0xffffff, 0xababb3, 1.04), this.key, this.key.target, this.fill, this.fill.target)
    this.view = { yaw: 0, pitch: 0, mid: V(0, .86, 0), high: 1.8 }; this.box = { mid: [0, .86, 0], high: 1.8, wide: .7 }; this.own = false // own = zoomed or moved by hand, then fit() leaves the picture alone
    this.movers = {}; this.skeleton = new Skeleton(this.scene); this.wires = new Map(); this.hands()
    this.capsuleView = new CapsuleView(this.scene)
    canvas.addEventListener('webglcontextrestored', () => this.draw()); new ResizeObserver(() => this.size()).observe(canvas); this.size()
  }

  clayOf({normalMap=null,color},name) {
    // Neutral study lighting. Shade differences here are small variations
    // in the same clay, preserving surface detail in lace and white cloth.
    const id=name.replace(/_mesh$/,'')
    const shade=/tongue|teeth|mouth/.test(id)?(color?.r??.45)
      :/lace|collar|blouse|cuffs|ends|buttons|bow|buckle/.test(id)?.49
      :/hair_|tails_/.test(id)?.43
      :/jacket|stockings|shoes|skirt|belt/.test(id)?.455:.475
    const hair=/hair_|tails_tail/.test(id), head=/face|eye_|lash_|brow_/.test(id)
    const key=(normalMap?.uuid||'')+shade+(hair?'hair':head?id:'')
    let c=this.clays.get(key)
    if(!c){
      c=hair||head?new MeshPhongMaterial({side:DoubleSide,shininess:hair?22:33,specular:hair?0x414144:0x242427}):this.clay.clone()
      c.normalMap=normalMap
      c.color.setRGB(shade,shade,shade*1.036)
      if(/lash_|brow_/.test(id))c.color.multiplyScalar(.66)
      this.clays.set(key,c)
    }
    return c
  }
  dress(scene, cloth = false) {
    groomRoll(scene)
    scene.traverse(o => { if (o.isMesh) { this.color.register(o); if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); const inside = !o.material.normalMap && o.material.color?.r < .99; o.material = this.clayOf(o.material,o.name); o.castShadow = true; o.receiveShadow = cloth || !inside || !/tongue|teeth|mouth/.test(o.name); /* teeth and tongue stay clean, as drawn */ o.frustumCulled = false } })
    return scene
  }
  show(figure) { this.figure = figure; this.scene.add(this.dress(figure.scene)); this.draw() }
  /** Shows or hides the edges of all faces;  back: how many faces with four and with three sides the clean meshes have that are seen now, and how many triangles the others. */
  wire(on) {
    const meshes = []; this.wired = on; (this.figure?.scene || this.scene).traverseVisible(o => { if (o.isMesh && !o.isInstancedMesh && o.geometry.index) meshes.push(o) })
    if (on) for (const m of meshes) if (!this.wires.has(m)) this.wires.set(m, new Wire(m))
    this.draw(); return meshes.reduce((n, m) => { const q = m.userData.quads || 0; return [n[0] + q, n[1] + m.geometry.index.count / 3 - 2 * q] }, [0, 0])
  }

  // ---------------------------------------------------------------- time: one picture per frame, and only while something moves
  draw() { this.wait ??= requestAnimationFrame(now => { this.wait = null; for (const n in this.movers) if (!this.movers[n](now)) delete this.movers[n]; this.paint(); if (Object.keys(this.movers).length) this.draw() }) }
  /** Calls step(time) before every picture until it returns false. A new one with the same name takes the place of the old one. */
  move(name, step) { this.movers[name] = step; this.draw() }
  paint() {
    if(this.preparing)return
    this.capsuleView.show(this.figure?.motion?.capsules)
    if (!this.ratio) return
    this.lab?.camera()
    this.aim(this.view, this.ratio)
    this.lab?.aim()
    this.afterAim?.()
    this.skeleton.place(this.figure, this.view.high / this.canvas.clientHeight)
    const { height: h, clientHeight } = this.canvas; Wire.point.value = this.view.high / h; Wire.seen.value = this.view.high / Math.min(h, clientHeight * devicePixelRatio)
    for (const w of this.wires.values()) w.visible = this.wired && w.widest > 1.5 * Wire.seen.value
    try {
      this.lab?.prepare()
      if(this.wired||this.skeleton.on||this.capsuleView.on)this.color.draw(this)
      else this.finish.draw(this,this.canvas.width,h,this.view.high)
    } finally { this.lab?.restore() }
  }

  size() {
    const { clientWidth: w, clientHeight: h } = this.canvas; if (!w || !h) return
    this.r.setPixelRatio(Math.min(this.lab?.density??2, Math.sqrt((this.lab?.budget??4e6) / w / h))); this.r.setSize(w, h, false); this.ratio = w / h
    if (!this.own) this.there(); this.paint() // at once, because a new size empties the canvas
  }

  // ---------------------------------------------------------------- where to look
  high(box) { return Math.max(box.high, box.wide / this.ratio) } // height of the picture in metres that shows the whole box
  there() { delete this.movers.fit; this.view.mid.set(...this.box.mid); this.view.high = this.high(this.box) }
  /** box = { mid, high, wide } in metres: what has to be seen, see boxOf(). While the picture is zoomed by hand it only waits for all(). The picture is drawn there as if by a soft spring that never swings past it: a picture on its way already goes on without a jerk, so this may be called as often as a slider moves. */
  fit(box) {
    this.box = box; if (this.own || !this.ratio || this.movers.fit) return
    const v = this.view, speed = [0, 0, 0, 0]; let t = performance.now()
    this.move('fit', now => {
      if (CALM.matches) return this.there()
      const to = [...this.box.mid, Math.log(this.high(this.box))], s = Math.max(0, now - t) / 1000, e = Math.exp(-SWING * s); t += 1000 * s
      const off = [...v.mid, Math.log(v.high)].map((x, i) => { const w = speed[i] + SWING * (x - to[i]); speed[i] = (speed[i] - SWING * w * s) * e; return (x - to[i] + w * s) * e }) // what is left of the way
      if (off.every((d, i) => Math.abs(d) < 4e-4 * (i < 3 ? v.high : 1))) return this.there()
      v.mid.set(...to.slice(0, 3).map((x, i) => x + off[i])); v.high = Math.exp(to[3] + off[3]); return true
    })
  }
  /** Like fit(), but around what was to be seen before as well: the body must not grow and shrink while a slider is in the hand. */
  widen({ mid, high, wide }) {
    const a = this.box, low = Math.min(a.mid[1] - a.high / 2, mid[1] - high / 2), top = Math.max(a.mid[1] + a.high / 2, mid[1] + high / 2)
    const way = Math.hypot(mid[0] - a.mid[0], mid[2] - a.mid[2]), w = Math.max(a.wide, wide, way + (a.wide + wide) / 2), k = Math.min(1, (w - a.wide) / 2 / (way || 1)), on = i => a.mid[i] + (mid[i] - a.mid[i]) * k // the smallest circle around both, seen from above
    this.fit({ ...a, mid: [on(0), (low + top) / 2, on(2)], high: top - low, wide: w })
  }
  /** Does the picture that was zoomed by hand still show this? */
  sees(box) { const { yaw, pitch, mid, high } = this.view, [right, up] = this.axes({ yaw, pitch }), d = V(...box.mid).sub(mid); return Math.abs(d.dot(right)) < high * this.ratio / 2 && Math.abs(d.dot(up)) < high / 2 && high > this.high(box) * .5 && high < this.high(box) * 3 }
  all() { this.own = false; this.fit(this.body()) }
  look(name) {
    const v = this.view, { yaw, pitch } = v, [y, p] = (Array.isArray(name) ? name : VIEWS[name]).map(d => d / 180 * Math.PI), way = Math.atan2(Math.sin(y - yaw), Math.cos(y - yaw)), t0 = performance.now()
    this.move('look', now => { const k = passed(t0, now); v.yaw = yaw + way * k; v.pitch = pitch + (p - pitch) * k; return k < 1 })
  }
  /** Turns the body by a hand that moved dx, dy pixels. */
  turn(dx, dy) { const v = this.view, k = 5 / this.canvas.clientHeight; delete this.movers.look; v.yaw -= dx * k; v.pitch = clamp(v.pitch + dy * k, .015, 1.126); this.turned() }
  axes({ yaw, pitch }) { const back = V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), right = V(Math.cos(yaw), 0, -Math.sin(yaw)); return [right, back.clone().cross(right), back] }
  /** Moves the picture by x, y pixels. */
  shift(x, y) { const [right, up] = this.axes(this.view), m = this.view.high / this.canvas.clientHeight, p = this.view.mid; delete this.movers.fit; this.own = true; p.addScaledVector(right, -x * m).addScaledVector(up, y * m); const r = Math.hypot(p.x, p.z); if (r > .95) { p.x *= .95 / r; p.z *= .95 / r } p.y = clamp(p.y, .285, 1.76) }
  /** k times closer; the place x, y (pixels from the middle of the picture) stays where it is. Far enough away the whole body is shown again. */
  zoom(k, x = 0, y = 0) {
    const v = this.view, high = Math.max(this.minHeight??.1, v.high / k), most = this.high(this.body()); if (high >= most) { if (this.own || v.high < most) this.all(); return }
    const f = 1 - v.high / high; v.high = high; this.shift(x * f, y * f); this.draw()
  }

  hands() {
    const c = this.canvas, down = new Map(), middle = () => { const p = [...down.values()]; return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length, p.length > 1 ? Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) : 0] }
    const from = (x, y) => { const b = c.getBoundingClientRect(); return [x - b.left - b.width / 2, y - b.top - b.height / 2] }
    c.addEventListener('pointerdown', e => { if (down.size < 2) { c.setPointerCapture(e.pointerId); down.set(e.pointerId, [e.clientX, e.clientY]) } })
    c.addEventListener('pointermove', e => {
      if (!down.has(e.pointerId)) return
      const [x0, y0, d0] = middle(); down.set(e.pointerId, [e.clientX, e.clientY]); const [x, y, d] = middle(), dx = x - x0, dy = y - y0
      if (down.size > 1) { if (d0 && d) this.zoom(d / d0, ...from(x, y)); if (this.own) this.shift(dx, dy) } else if (e.buttons & 6 || e.shiftKey) this.shift(dx, dy); else this.turn(dx, dy)
      this.draw()
    })
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) c.addEventListener(n, e => down.delete(e.pointerId))
    c.addEventListener('contextmenu', e => e.preventDefault()) // the right button moves the picture
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * (e.ctrlKey ? .01 : .0014)), ...from(e.clientX, e.clientY)) }, { passive: false })
    c.addEventListener('keydown', e => {
      const s = 40, go = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (go) e.shiftKey ? this.shift(...go) : this.turn(...go); else if (e.key === '+' || e.key === '=') this.zoom(1.2); else if (e.key === '-') this.zoom(1 / 1.2); else if (e.key === '0' || e.key === 'Home') this.all(); else return
      e.preventDefault(); this.draw()
    })
  }

  // ---------------------------------------------------------------- the picture
  /** Places camera and light. The camera turns around mid; straight from the front it stands where the camera of drawing 01 stood and sees a window beside its axis, otherwise it goes far away while the body keeps its size. */
  aim({ yaw, pitch, mid, high }, ratio) {
    const [right, up, back] = this.axes({ yaw, pitch }), flat = soft(Math.acos(clamp(back.z, -1, 1)), .05, .5), far = DIST / (1 - flat * (1 - DIST / FAR)), k = (far - ROOM) / far, e = this.eye
    const off = mid.clone().sub(V(0, EYE, 0)), x = off.dot(right) * (1 - flat), y = off.dot(up) * (1 - flat), wide = high * ratio
    this.distance=far
    this.depthRange=[far-ROOM,far+ROOM]
    e.projectionMatrix.makePerspective((x - wide / 2) * k, (x + wide / 2) * k, (y + high / 2) * k, (y - high / 2) * k, far - ROOM, far + ROOM); e.projectionMatrixInverse.copy(e.projectionMatrix).invert()
    e.matrixWorld.makeBasis(right, up, back).setPosition(mid.clone().addScaledVector(right, -x).addScaledVector(up, -y).addScaledVector(back, far)); e.matrixWorldInverse.copy(e.matrixWorld).invert()
    const s = this.key.shadow, half = clamp(Math.hypot(high, wide) * .6, .25, 1.25); this.key.target.position.copy(mid); this.key.position.copy(mid).addScaledVector(right, LIGHT[0]).addScaledVector(up, LIGHT[1]).addScaledVector(back, LIGHT[2]) // from the upper left of whoever is looking
    this.fill.target.position.copy(mid); this.fill.position.copy(mid).addScaledVector(right, FILL[0]).addScaledVector(up, FILL[1]).addScaledVector(back, FILL[2])
    Object.assign(s.camera, { left: -half, right: half, top: half, bottom: -half, near: .5, far: 6.5 }); s.camera.updateProjectionMatrix(); s.normalBias = .0035 * half; s.bias = -.00032 * half
  }

  /** Small picture of the figure as it stands now, drawn into a 2D canvas: from the side a little, only a hand beside the body from its own side, because there the thigh does not cover it.
   *  Call paint() afterwards in the same breath, because it uses a corner of the big picture. */
  study(views,pose,w=512,h=1152,cols=views.length){
    const r=this.r, q=r.getPixelRatio(),old=[this.canvas.width/q,this.canvas.height/q]
    const board=document.createElement('canvas')
    board.width=cols*w;board.height=h*Math.ceil(views.length/cols)
    const ctx=board.getContext('2d')
    ctx.imageSmoothingQuality='high'
    this.skeleton.place(null)
    this.capsuleView.show(null)
    r.setPixelRatio(2)
    r.setSize(w,h,false)
    try{
      for(const [i,[key,angle,pitch=0,high=1.028,height=1.343,active=true]] of views.entries()){
        const opt=pose(key,active)
        const mid=opt?.mid||[0,height,0]
        const viewHeight=opt?.high||high
        this.aim({yaw:angle,pitch,mid:V(...mid),high:viewHeight},w/h)
        this.finish.draw(this,2*w,2*h,viewHeight)
        const x=(i%cols)*w,y=Math.floor(i/cols)*h
        ctx.drawImage(this.canvas,x,y,w,h)
        if(opt?.label){
          ctx.font='bold 15px Malgun Gothic, sans-serif'
          ctx.fillStyle='#464953'
          ctx.textAlign='center'
          ctx.fillText(opt.label,x+w/2,y+h-7)
        }
      }
    }finally{
      r.setPixelRatio(q);r.setSize(...old,false);this.draw()
    }
    return board.toDataURL()
  }
  snap(to, box, yaw = Math.abs(box.mid[0]) > .08 ? 42 * Math.sign(box.mid[0]) : -38, pitch = 6) {
    this.capsuleView.show(null)
    const r = this.r, q = r.getPixelRatio(), { width: w, height: h } = to, big = r.domElement; this.skeleton.place(null); for (const w of this.wires.values()) w.visible = false
    r.setViewport(0, 0, w / q, h / q); r.setScissor(0, 0, w / q, h / q); r.setScissorTest(true)
    this.aim({ yaw: yaw / 180 * Math.PI, pitch: pitch / 180 * Math.PI, mid: V(...box.mid), high: Math.max(box.high, box.wide / (w / h)) }, w / h); this.color.draw(this)
    to.getContext('2d').drawImage(big, 0, big.height - h, w, h, 0, 0, w, h); r.setScissorTest(false); r.setViewport(0, 0, big.width / q, big.height / q)
  }
}

/** The edges of the faces of a mesh, drawn from the same points, so that they bend with it. A face with four sides comes as two triangles in a row that share its diagonal, mesh.userData.quads (glTF "extras") says how many of them come first: the diagonal is not drawn.
 *  Lines that would lie closer together than a few points of the screen fade away instead of melting into a dark veil: near the outline, and everywhere when the faces are too small to be seen. What looks away from us is not drawn, so nothing of the other side shines through. */
class Wire extends LineSegments {
  static point = { value: 1 }; static seen = { value: 1 } // size in metres of one point of the drawn picture and of the screen, which may be coarser
  static ink = Object.assign(new LineBasicMaterial({ color: INK, transparent: true, opacity: .7 }), { onBeforeCompile: s => {
    Object.assign(s.uniforms, { point: Wire.point, seen: Wire.seen }); const put = (kind, ...pairs) => { for (const [a, b] of pairs) s[kind] = s[kind].replace(a, b) }
    put('vertexShader', ['#include <common>', '#include <common>\nattribute float gap; uniform float point, seen; varying float ink;'], ['#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )', '#if 1'], ['#include <project_vertex>', `#include <project_vertex>
      vec3 eye = normalize( - mvPosition.xyz ); float turn = dot( normalize( transformedNormal ), eye ), steep = sqrt( 1. - turn * turn ) / max( turn, .2 );
      ink = smoothstep( 1.5, 3., gap * turn / seen ) * smoothstep( .05, .3, turn );
      mvPosition.xyz += eye * point * ( .05 + .7 * steep ); gl_Position = projectionMatrix * mvPosition; // a little in front of the surface: as much as it goes back within one point`])
    put('fragmentShader', ['#include <common>', '#include <common>\nvarying float ink;'], ['vec4( diffuse, opacity )', 'vec4( diffuse, opacity * ink )'])
  } })
  constructor(mesh) {
    const { geometry: g, userData: { quads = 0 } } = mesh, { position: p } = g.attributes, f = g.index.array, n = p.count, [a, b, c] = [V(), V(), V()], area = new Float32Array(n), long = new Float32Array(n)
    const first = new Int32Array(n).fill(-1), next = new Int32Array(f.length), out = new Uint32Array(2 * f.length); let m = 0 // lines that begin at the same point hang one on the other, so that each is found again and drawn once
    for (let t = 0; t < f.length; t += 3) {
      const mate = t < 6 * quads ? t + (t % 2 ? -3 : 3) : -1, of = v => f[mate] === v || f[mate + 1] === v || f[mate + 2] === v
      a.fromBufferAttribute(p, f[t]); b.fromBufferAttribute(p, f[t + 1]); c.fromBufferAttribute(p, f[t + 2]); const size = b.sub(a).cross(c.sub(a)).length() / 6
      for (let i = 0; i < 3; i++) {
        const u = f[t + i], v = f[t + (i + 1) % 3], x = Math.min(u, v), y = Math.max(u, v); area[u] += size; if (mate >= 0 && of(u) && of(v)) continue
        let e = first[x]; while (e >= 0 && out[2 * e + 1] !== y) e = next[e]; if (e >= 0) continue
        out[2 * m] = x; out[2 * m + 1] = y; next[m] = first[x]; first[x] = m++; const l = a.fromBufferAttribute(p, x).distanceTo(b.fromBufferAttribute(p, y)) / 2; long[x] += l; long[y] += l
      }
    }
    const gap = area.map((s, i) => 2 * s / (long[i] || 1)); g.setAttribute('gap', new BufferAttribute(gap, 1)); super(g, Wire.ink) // how far apart the lines lie around each point
    Object.assign(this, { faces: g.index, edges: new BufferAttribute(out.slice(0, 2 * m), 1), widest: gap.slice().sort()[Math.floor(.99 * n)], frustumCulled: false }); mesh.add(this)
    if (mesh.morphTargetInfluences) this.morphTargetInfluences = mesh.morphTargetInfluences
    if (mesh.isSkinnedMesh) Object.assign(this, { isSkinnedMesh: true, skeleton: mesh.skeleton, bindMode: mesh.bindMode, bindMatrix: mesh.bindMatrix, bindMatrixInverse: mesh.bindMatrixInverse })
  }
  onBeforeRender() { this.geometry.index = this.edges }
  onAfterRender() { this.geometry.index = this.faces }
}

/** The bones as blue kites with dots at the joints, seen through the body; without them only the marked joints. */
class Skeleton {
  constructor(scene) {
    const kite = new BufferGeometry(), p = [[0, 0, 0], [1, .15, 0], [0, .15, -1], [-1, .15, 0], [0, .15, 1], [0, 1, 0]]; kite.setAttribute('position', new Float32BufferAttribute([1, 2, 3, 4].flatMap(i => { const j = i % 4 + 1; return [p[0], p[j], p[i], p[5], p[i], p[j]].flat() }), 3))
    const make = (shape, color, opacity, order) => { const m = new InstancedMesh(shape, new MeshBasicMaterial({ color, opacity, transparent: true, depthTest: false, depthWrite: false }), 200); m.frustumCulled = false; m.renderOrder = order; m.count = 0; scene.add(m); return m }, ball = new SphereGeometry(1, 20, 14)
    this.kites = make(kite, BLUE, .6, 1); this.rims = make(ball, PAPER, 1, 2); this.dots = make(ball, BLUE, 1, 3); this.on = false; this.marks = []
  }
  /** dot = size of one point of the screen in metres, so that the dots stay small when a hand is seen from close by */
  place(figure, dot) {
    const m = new Matrix4(), q = new Quaternion(), up = V(0, 1, 0); this.kites.count = this.rims.count = this.dots.count = 0; if (!figure || !this.on && !this.marks.length) return
    const { rig, placed } = figure, put = (mesh, a, turn, size) => mesh.setMatrixAt(mesh.count++, m.compose(V(...a), turn, size)), ball = (a, r) => { put(this.rims, a, q, V(r, r, r).multiplyScalar(1.35)); put(this.dots, a, q, V(r, r, r)) }
    if (this.on) for (const b of rig.bones) {
      if (rig.helpers.has(b.name) || /Eye$/.test(b.name)) continue
      for (const [a, z] of [b.parent && [placed[b.parent].p, placed[b.name].p], b.end && [placed[b.name].p, rig.tip(b.name, placed)]].filter(Boolean)) { const d = V(...z).sub(V(...a)), l = d.length(), w = clamp(l * .1, .0025, .013); if (l > 1e-4) put(this.kites, a, new Quaternion().setFromUnitVectors(up, d.divideScalar(l)), V(w, l, w)) }
      const long = rig.bones.filter(c => c.parent === b.name && !rig.helpers.has(c.name)).map(c => Math.hypot(...rig.rest[c.name])); ball(placed[b.name].p, Math.min(5 * dot, clamp(Math.max(...long, b.end ? .02 : 0) * .06, .0035, .0085)))
    }
    for (const n of this.marks) if (placed[n]) ball(placed[n].p, /Thumb|Index|Middle|Ring|Little/.test(n) ? Math.min(.006, 3.5 * dot) : Math.min(.02, 5.5 * dot))
    for (const o of [this.kites, this.rims, this.dots]) o.instanceMatrix.needsUpdate = true
  }
}
