import { ExpressionRig } from './expressionRig.js'
import { finishLining } from './layers.js'
import { bindWaist, waistContact, wristContact, restoreClothNormals } from './waistContact.js'
import { footContact, settleShins, heelContact, bootContact, supportPlane, ground } from './footContact.js'
import { yoke } from './yoke.js'
import { foldedLayers } from './pleats.js'
import { cuffContact } from './cuffContact.js'
import { collarFabric } from './collarFabric.js'
import { sleeveContact } from './sleeveContact.js'
import { fingerContact, opposingSleeves } from './fingerContact.js'
import { releaseSleeves } from './sleeveSweep.js'
import { sleeveFabric } from './sleeveFabric.js'
import { moveLocks } from './locks.js'
import { groomRoll } from './groomRoll.js'
import { shapeKnees } from './knee.js'
import { bindCalves,calfContact,restoreCalves } from './calf.js'
import { bindFootprint, loadPose } from './soleTransfer.js'
import { refineStockings } from './round.js'
import { GarmentClearance } from './garmentClearance.js'
import { legContact, restoreSkirt, saveCuffs, supportArms } from './legContact.js'
import { reach } from './reach.js'
import { shoulderRoom } from './upperReach.js'
// A loaded body that can be bent: puts what rules.js works out into the bones and morph weights of a glTF body. No page, no camera; used by the test page, by test_rules.mjs and later by the game.
// in:  what GLTFLoader of three.js returns for body.glb, and rig.json;  out: figure.pose(pose) bends the body, figure.placed = turn and place of every bone in the world, figure.face({ aa: 1 }) sets shapes of the face
//      figure.wear(gltf, json) hangs clothes (clothes.glb, clothes.json of clothes/dress.py) on the same bones, figure.dress(true) shows them
import { Rig } from './rules.js'
import { studioPoses } from './studioPoses.js'

export class Figure {
  set hair(scene){ if(scene)groomRoll(scene);this._hair=scene }
  get hair(){return this._hair}
  constructor(gltf, json) {
    this.rig = new Rig(studioPoses(json)); this.scene = gltf.scene; this.meshes = []; this.nodes = {}; const { associations, json: file } = gltf.parser
    gltf.scene.traverse(o => {
      const name = file.nodes[associations.get(o)?.nodes]?.name // the name in the file: the loader may have changed it
      if (name && (o.isBone || !this.nodes[name])) this.nodes[name] = o
      if (o.isMesh) this.meshes.push(o)
    })
    this.missing = this.rig.bones.map(b => b.name).filter(n => !this.nodes[n]).concat((json.morphs || []).map(m => m.name).filter(n => !this.meshes.some(m => n in (m.morphTargetDictionary || {})))) // bones and shapes that rig.json knows and the glb does not have
    this.moved = this.rig.bones.filter(b => { const n = this.nodes[b.name]; return n && Math.hypot(...this.rig.rest[b.name].map((v, i) => v - n.position.getComponent(i))) > 1e-4 }).map(b => b.name) // rest place in the glb is another one than in rig.json
    this.pose({})
  }

  /** Hangs clothes on the bones of the body. json: shoes = turn of the feet in the shoes, bones and helpers = bones that only the clothes have and their rules, skirt = how the skirt gives way (drape.js), hides = meshes of the body that go away while she wears them. */
  wear(gltf, json) {
    const { associations, json: file } = gltf.parser, name = o => file.nodes[associations.get(o)?.nodes]?.name, plain = this.rig.json, found = []
    gltf.scene.traverse(o => { if (o.isMesh) found.push(o) })
    for (const { name: n, parent } of json.bones || []) { const own = found[0].skeleton.bones.find(b => name(b) === n); this.nodes[parent].add(own); this.nodes[n] = own }
    for (const s of new Set(found.map(m => m.skeleton))) s.bones = s.bones.map(b => this.nodes[name(b)]) // several meshes may share one
    for (const mesh of found) refineStockings(mesh,this.rig.at.leftLowerLeg.pos[1])
    this.meshes.push(...found)
    gltf.scene.clear(); gltf.scene.add(...found); this.scene.add(gltf.scene)
    this.outfit = { scene: gltf.scene, hides: this.meshes.filter(m => !found.includes(m) && json.hides.includes(m.name.replace(/_mesh$/, ''))), plain: this.rig, worn: new Rig({ ...plain, poses: {...plain.poses, ...json.poses}, bones: [...plain.bones, ...json.bones || []], helpers: [...plain.helpers || [], ...json.helpers || []], shoes: json.shoes, skirt: json.skirt }), note: json.note || '' }; this.dress(true)
    // Bind support charts once on pristine material. The first requested
    // pose may already be crouched or in motion.
    bindCalves(this)
    if(json.shoes)bindFootprint(this)
    if(json.skirt)bindWaist(this)
  }
  /** Clothes on or off; the next pose() puts the feet right. */
  dress(on) { const o = this.outfit; this.rig = on ? o.worn : o.plain; o.scene.visible = on; for (const m of o.hides) m.visible = !on }

  skin(s) {
    for (const n in this.nodes) if (s.turn[n]) { this.nodes[n].quaternion.fromArray(s.turn[n]); this.nodes[n].position.fromArray(s.shift[n]) }
    for (const m of this.meshes) for (const k in s.morph) { const i = m.morphTargetDictionary?.[k]; if (i !== undefined) m.morphTargetInfluences[i] = s.morph[k] }
    this.expressionRig?.gaze(s.turn)
    this.scene.updateMatrixWorld(true)
    // Support queries may skin the same limb solution more than once
    // while the skirt and wrists are updated. Reuse only within this pose.
    if(this.calvesAt===s)return
    this.calvesAt=s
    restoreCalves(this)
    shapeKnees(this)
    if(this.motion?.enabled&&this.outfit?.scene.visible)calfContact(this)
  }
  pose(p,dt=0) {
    this.calvesAt=null
    if(this.motion?.enabled&&this.outfit?.scene.visible)p=loadPose(this.rig,p)
    if(this.rig.drape){
      this.rig.drape.bridge=!!this.motion?.enabled
      this.rig.drape.support=this.motion?.fiber?.pad
    }
    let s = this.rig.solve(p); this.placed = this.rig.place(s)
    const motion=this.motion
    this.finalPose=p
    if(motion?.enabled && this.outfit?.scene.visible) {
      const base=this.hair?.visible?shoulderRoom(this.rig,p,s.turn,this.placed):p
      if(base!==p){s=this.rig.solve(base);this.placed=this.rig.place(s)}
      this.finalPose=reach(this.rig,base,s.turn,this.placed,motion,dt)
      if(this.finalPose!==base) {
        s=this.rig.solve(this.finalPose)
        this.placed=this.rig.place(s)
      }
      const contact=opposingSleeves(this,this.finalPose)
      if(contact!==this.finalPose){
        this.finalPose=contact
        s=this.rig.solve(contact)
        this.placed=this.rig.place(s)
      }
    }
    if(motion?.enabled && this.outfit?.scene.visible){
      s=footContact(this,s)
      s=settleShins(this,s)
      s=heelContact(this,s)
      s=bootContact(this,s)
    }
    if(motion) this.placed=motion.apply(this.rig,s,this.placed,dt)
    if(motion && this.outfit?.scene.visible) {
      restoreSkirt(this)
      restoreClothNormals(this)
      this.clearance??=new GarmentClearance(this.outfit.scene)
      this.clearance.set(this.placed,motion.enabled)
    }
    this.skin(s)
    this.calvesAt=null
    if(motion && this.outfit?.scene.visible) {
      sleeveFabric(this,motion.enabled)
      collarFabric(this,motion.enabled)
      if(motion.enabled){
        supportPlane(this)
        wristContact(this,s,dt)
        saveCuffs(this)
      }
      cuffContact(this,motion.enabled)
      if(motion.enabled)releaseSleeves(this,s)
      legContact(this,dt,motion.enabled)
      yoke(this,motion.enabled)
      if(motion.enabled){
        waistContact(this,s,dt,limitLap=>{
          foldedLayers(this,dt)
          supportArms(this,s,limitLap)
          finishLining(this)
        })
        fingerContact(this,s)
        sleeveContact(this,dt)
      }
      ground(this,s)
      this.tailor?.update(motion.enabled)
      this.clearance.finish?.(this,dt,motion.enabled)
    }
    this.advanceHair(dt)
  }
  advanceHair(dt){
    const motion=this.motion
    if (this.hair?.visible) moveLocks(this.hair,this.placed,dt,motion?.capsules || [],motion?.enabled?motion.hair:-1,this.rig,this)
  }
  face(shapes) {
    this.expressionRig??=new ExpressionRig(this)
    shapes=this.expressionRig.set(shapes)
    for (const m of this.meshes) for (const k in shapes) { const i = m.morphTargetDictionary?.[k]; if (i !== undefined) m.morphTargetInfluences[i] = shapes[k] } }
}
