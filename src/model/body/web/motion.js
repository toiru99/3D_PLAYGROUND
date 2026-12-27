// Runtime corrections are separate from the authored bind and reference poses.
import { colliders } from './colliders.js'
import { SkirtPhysics } from './skirtPhysics.js'
// Keep exactly the source joint curves. Contacts are solved in the
// dressed figure, including when scrubbing or editing an unnamed pose.
export function motionPose(_key,pose,enabled=true,_hair=true,skirt=true) {
  return enabled&&skirt ? {...pose,clothContact:true,senseGround:true} : pose
}

export class Motion {
  constructor() {
    this.enabled=true
    this.hair=1
    this.skirt=1
    this.capsules=[]
  }
  apply(rig, solution, placed, dt) {
    if(this.rig!==rig) {
      this.rig=rig
      this.cloth=rig.json.skirt ? new SkirtPhysics(rig) : null
    }
    this.capsules=colliders(rig,placed)
    if (!this.enabled || !this.cloth) {
      this.cloth?.reset()
      return placed
    }
    this.cloth.frame=this.fiber?.frame
    this.cloth.update(solution,placed,dt,this.capsules,this.skirt)
    return rig.place(solution)
  }
}
