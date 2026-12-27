// The sliders for the main joints: what each one moves, which way, how far, and how neighbouring bones share the way. Only numbers, no page (also tested by test_rules.mjs).
// in:  a Rig (rules.js) with its limits, poses "flat" and "fist" and balls, a pose, a slider value;   out: value(turn, pose, sides), range(turn, pose, sides), move(turn, pose, sides, value) = a new pose, words(turn, value)
// Parts of the body do not go through each other (touch.js): an arm that something else runs into gives way to the side, and a slider ends where there is no more room. What touches already may go on touching.
// The table is written for her left side; the right side is its mirror image. x, y, z of a joint are the plain angles of rules.js toAngles: x and z = where the limb points, y = its turn around itself.
import { Rig, around, between, blend, collar, cross, dot, mirror, mul, rotate, sub, toAngles, toTurn, turned, undo, unit } from './rules.js'
import { Touch } from './touch.js'

const STILL = [0, 0, 0, 1], FRONT = [0, 0, 1], FINGERS = ['Index', 'Middle', 'Ring', 'Little'], SIDEWARD = /^(left|right)/
// of: [bone, axis, sign, natural range in the direction of the slider when rig.json has none]; to: words for less and more than in the drawing
// poses: a "part" slider that goes to these two poses of rig.json;  along: bones that go with it as blend() moves them (the thumb steps aside for the fingers);  hinge: a pose of rig.json that shows the line this joint bends around (a little askew to x)
// own: the arm goes where the slider says and does not give way;  apart: fingers of one hand do not go through each other;  each: every bone makes the whole turn (both eyes look the same way), they do not share it
const grip = FINGERS.flatMap(f => [[f + 'Proximal', 'z', -1, -10, 85], [f + 'Intermediate', 'z', -1, -10, 108], [f + 'Distal', 'z', -1, -5, 70]])
export const PARTS = [ // near: bones of a part that is looked at from close by
  { name: '머리', near: /^(neck|head|\w+Eye)$/, turns: [
    { name: '고개 끄덕이기', to: ['위로', '아래로'], of: [['neck', 'x', 1, -15, 15], ['head', 'x', 1, -20, 20]] },
    { name: '고개 돌리기', to: ['오른쪽으로', '왼쪽으로'], of: [['neck', 'y', 1, -30, 30], ['head', 'y', 1, -40, 40]] },
    { name: '고개 기울이기', to: ['왼쪽으로', '오른쪽으로'], of: [['neck', 'z', 1, -12, 12], ['head', 'z', 1, -15, 15]] },
    { name: '눈 좌우로 돌리기', to: ['오른쪽으로', '왼쪽으로'], each: true, of: [['leftEye', 'y', 1, -14, 14], ['rightEye', 'y', 1, -14, 14]] },
    { name: '눈 위아래로 돌리기', to: ['위로', '아래로'], each: true, of: [['leftEye', 'x', 1, -9, 9], ['rightEye', 'x', 1, -9, 9]] }] },
  { name: '몸통', turns: [
    { name: '허리 숙이기', to: ['뒤로', '앞으로'], of: [['spine', 'x', 1, -8, 20], ['chest', 'x', 1, -8, 20], ['upperChest', 'x', 1, -9, 20]] },
    { name: '몸통 돌리기', to: ['오른쪽으로', '왼쪽으로'], of: [['spine', 'y', 1, -12, 12], ['chest', 'y', 1, -14, 14], ['upperChest', 'y', 1, -14, 14]] },
    { name: '옆으로 기울이기', to: ['왼쪽으로', '오른쪽으로'], of: [['spine', 'z', 1, -8, 8], ['chest', 'z', 1, -9, 9], ['upperChest', 'z', 1, -8, 8]] }] },
  { name: '팔', pair: true, turns: [
    { name: '팔꿈치 굽히기', to: ['뒤로', ''], hinge: 'elbow90', of: [['LowerArm', 'x', -1, 0, 150]] },
    { name: '옆으로 들기', to: ['안으로', '밖으로'], own: true, of: [['UpperArm', 'z', 1, -20, 125]] },
    { name: '앞뒤로 들기', to: ['뒤로', '앞으로'], of: [['UpperArm', 'x', -1, -50, 125]] },
    { name: '팔 돌리기', to: ['안으로', '밖으로'], of: [['UpperArm', 'y', 1, -80, 80]] }] },
  { name: '손', pair: true, near: /Hand|Thumb|Index|Middle|Ring|Little/, turns: [
    { name: '주먹 쥐기', to: ['펴기', '쥐기'], part: true, poses: ['flat', 'fist'], along: ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal'], of: grip },
    { name: '손가락 벌리기', to: ['모으기', '벌리기'], part: true, apart: true, of: [['IndexProximal', 'x', -1, -6, 16], ['MiddleProximal', 'x', -1, -2, 5], ['RingProximal', 'x', 1, -2, 7], ['LittleProximal', 'x', 1, -6, 18]] },
    { name: '손목 굽히기', to: ['안으로', '밖으로'], of: [['Hand', 'z', 1, -70, 65]] },
    { name: '손목 꺾기', to: ['엄지 쪽으로', '새끼 쪽으로'], of: [['Hand', 'x', 1, -20, 30]] },
    { name: '손바닥 뒤집기', to: ['뒤로', '앞으로'], of: [['Hand', 'y', 1, -80, 80]] }] },
  { name: '다리', pair: true, turns: [
    { name: '무릎 굽히기', to: ['앞으로', ''], hinge: 'knee90', of: [['LowerLeg', 'x', 1, 0, 145]] },
    { name: '앞뒤로 들기', to: ['뒤로', '앞으로'], of: [['UpperLeg', 'x', -1, -30, 120]] },
    { name: '옆으로 벌리기', to: ['안으로', '밖으로'], of: [['UpperLeg', 'z', 1, -20, 50]] },
    { name: '다리 돌리기', to: ['안으로', '밖으로'], of: [['UpperLeg', 'y', 1, -35, 40]] }] },
  { name: '발', pair: true, near: /Foot|Toes/, turns: [
    { name: '발목 굽히기', to: ['위로', '아래로'], of: [['Foot', 'x', 1, -25, 50]] },
    { name: '발가락 굽히기', to: ['위로', '아래로'], of: [['Toes', 'x', 1, -45, 25]] }] },
]
const FULL = 175, LIGHT = .0005, SOFT = .006, BOTH = ['left', 'right'] // the arm goes at most so many degrees from hanging;  so deep (metres) is only a light touch;  so much deeper one part of an arm may go when others touch deeper already
const finish = work => { let r; do r = work.next(); while (!r.done); return r.value } // all pieces of a work (a generator) at once
const shareOf = (m, w) => w / ((w < 0 ? -m.lo : m.hi) || 1e9), mean = l => l.reduce((x, y) => x + y, 0) / l.length, over = (now, was) => Math.max(Math.max(...now) - Math.max(...was) - LIGHT, ...now.map((x, i) => x - was[i] - SOFT)), whole = (turn, l) => l.reduce((x, y) => x + y, 0) / (turn.each ? l.length || 1 : 1) // -1..1, how far a bone is on its own way

export class Joints {
  /** The rig may be the dressed one: what touches is told by the balls of her body. The skirt gives way by itself, it is left out here, it costs more than all the rest. */
  constructor(rig) { if (rig.drape) rig = new Rig({ ...rig.json, skirt: null }); this.rig = rig; this.frames = {}; this.touch = new Touch(rig); this.known = new WeakMap() }
  has(turn) { return turn.of.some(([b]) => this.rig.at[b] || this.rig.at['left' + b]) }

  /** Axes of a limb in the rest pose: y up along it, z to the front; for fingers z runs along the knuckles, so that bending them is a turn around z. */
  frame(bone) { return this.frames[bone] ??= this.axes(bone) }
  axes(bone) {
    const side = bone.match(SIDEWARD)?.[0], name = bone.slice(side?.length), { at, bones, helpers } = this.rig, finger = /^(Thumb|Index|Middle|Ring|Little)/.test(name); if (!side || !finger && !/Arm|Hand|Leg/.test(name)) return STILL
    const from = name === 'Hand' ? at[side + 'LowerArm'] : at[bone], to = name === 'Hand' ? at[bone].pos : bones.find(b => b.parent === bone && !helpers.has(b.name))?.pos || from.end, up = unit(sub(from.pos, to)) // a hand turns around the forearm
    const index = at[side + 'IndexProximal'], little = at[side + 'LittleProximal']; let front = finger && index && little ? sub(index.pos, little.pos) : FRONT
    if (name.startsWith('Thumb') && little) { front = cross(up, sub(little.pos, from.pos)); if (side === 'right') front = front.map(v => -v) } // the thumb bends towards the root of the little finger
    const tilt = between([0, 1, 0], up), f = rotate(tilt, FRONT); return mul(around(up, Math.atan2(dot(cross(f, front), up), dot(f, front)) * 180 / Math.PI), tilt)
  }

  read(pose, bone) { const q = n => pose.bones?.[n] || STILL; return toAngles(/UpperArm$/.test(bone) ? mul(q(bone.replace('UpperArm', 'Shoulder')), q(bone)) : q(bone), this.frame(bone)) }
  write(pose, bone, a, old) {
    const q = toTurn(a, this.frame(bone)); if (!/UpperArm$/.test(bone)) { pose.bones[bone] = q; return }
    // the collarbone goes with the arm; what the pose gave it beside that stays
    const shoulder = bone.replace('UpperArm', 'Shoulder'), m = bone.startsWith('left') ? x => x : mirror, usual = q => m(collar(m(q), this.rig.arm)), was = toTurn(old, this.frame(bone)), c = mul(mul(usual(q), undo(usual(was))), pose.bones[shoulder] || usual(was))
    pose.bones[shoulder] = c; pose.bones[bone] = mul(undo(c), q)
  }

  /** Bones a slider moves on one side: name, axis 0..2, sign, lowest and highest angle in the direction of the slider. An arm that is held to the side goes less far to the front, and the other way round. */
  members(turn, side, pose) {
    return turn.of.filter(([b]) => this.rig.at[side + b]).map(([b, axis, sign, lo, hi]) => {
      const L = this.rig.json.limits || {}, i = 'xyz'.indexOf(axis), flip = r => r && [-r[1], -r[0]], of = n => { const r = L[n]?.[axis] ?? L[n]?.[i]; return r?.[1] - r?.[0] > 1 ? r : null } // { x: [lowest, highest], ... } or the same as a list; an empty range counts as not given
      const r = of(side + b) || (side === 'right' ? (axis === 'x' ? of('left' + b) : flip(of('left' + b))) : null); if (side === 'right' && axis !== 'x') sign = -sign
      if (r) [lo, hi] = sign < 0 ? flip(r) : r
      if (b === 'UpperArm' && axis !== 'y') { const most = Math.sqrt(Math.max(0, FULL ** 2 - this.read(pose, side + b)[2 - i] ** 2)); [lo, hi] = [lo, hi].map(v => Math.sign(v) * Math.min(most, Math.abs(v) > 30 ? (3 * Math.abs(v) - 30) / 2 : Math.abs(v))) } // the collarbone adds its third
      const ends = this.ends(turn, side + b); if (ends) [lo, hi] = ends.map(e => e[i] * sign)
      const q = this.rig.json.poses?.[turn.hinge]?.bones['left' + b], line = q ? unit((side === 'right' ? mirror(q) : q).slice(0, 3)) : null
      return { bone: side + b, i, sign, lo, hi, ends, line }
    })
  }
  /** Degrees of a bone in the direction of the slider. */
  at(pose, m) { return m.line ? turned(pose.bones?.[m.bone] || STILL, m.line) : this.read(pose, m.bone)[m.i] * m.sign }
  /** Angles of a bone in the two poses where a slider with "poses" goes. */
  ends(turn, bone) { const l = turn.poses?.map(n => this.rig.json.poses?.[n]); return l?.every(p => p) ? l.map(p => toAngles(p.bones[bone] || STILL, this.frame(bone))) : null }
  sides(turn, sides) { return this.rig.at[turn.of[0][0]] ? [''] : sides }

  /** Degrees over all bones of one side together ("each": of one bone); "part" sliders 0..100 of the whole way. */
  value(turn, pose, sides) {
    return mean(this.sides(turn, sides).map(s => {
      const list = this.members(turn, s, pose), at = list.map(m => { const w = this.at(pose, m); return turn.part ? shareOf(m, w) : w }), sum = whole(turn, at)
      return turn.part ? 100 * sum / (list.filter(m => sum < 0 ? m.lo < 0 : m.hi > 0).length || 1) : sum
    }))
  }
  /** From where to where the joints themselves would go. */
  way(turn, pose, sides) {
    const v = this.value(turn, pose, sides), ends = this.sides(turn, sides).map(s => { const m = this.members(turn, s, pose); return turn.part ? [m.some(q => q.lo < 0) ? -100 : 0, 100] : [whole(turn, m.map(q => q.lo)), whole(turn, m.map(q => q.hi))] })
    return [Math.min(mean(ends.map(e => e[0])), v), Math.max(mean(ends.map(e => e[1])), v)]
  }
  /** The same, but only as far as the parts of the body have room. */
  range(turn, pose, sides) { const v = this.value(turn, pose, sides), ends = [v, v]; finish(this.search(turn, pose, sides, ends)); return ends }
  /** Looks for these two ends in pieces of about a millisecond, so that a page can go on in between. ends = [value of the pose, the same], they grow as far as there is room for certain by now. */
  *search(turn, pose, sides, ends) {
    const [v] = ends, free = (function* (x) { const p = yield* this.moving(turn, pose, sides, x); yield; return this.free(turn, p, pose) }).bind(this)
    const ways = new Set(this.way(turn, pose, sides).map(function* (end, e) {
      const steps = Math.ceil(Math.abs(end - v) / 15)
      for (let i = 1; i <= steps; i++) { let x = i < steps ? v + (end - v) * i / steps : end; if (yield* free(x)) { ends[e] = x; continue } for (let k = 0; k < 7; k++) { const m = (ends[e] + x) / 2; if (yield* free(m)) ends[e] = m; else x = m } return }
    }))
    while (ways.size) for (const w of ways) { if (w.next().done) ways.delete(w); yield } // both ways by turns, because nobody knows yet where the hand will go
  }
  /** The pose with this slider at v. pose = as it was before the slider was touched: every bone goes from there towards its own limit, so nothing jumps. */
  move(turn, pose, sides, v) { return finish(this.moving(turn, pose, sides, v)) }
  *moving(turn, pose, sides, v) {
    const out = { ...pose, bones: { ...pose.bones } }, v0 = this.value(turn, pose, sides), [lo, hi] = this.way(turn, pose, sides), more = v >= v0, k = Math.min(1, more ? (v - v0) / (hi - v0 || 1) : (v0 - v) / (v0 - lo || 1)), on = (x, y) => x + (y - x) * k
    for (const s of this.sides(turn, sides)) {
      for (const m of this.members(turn, s, pose)) {
        const w = this.at(pose, m), end = more ? m.hi : m.lo; if (m.line) { out.bones[m.bone] = mul(around(m.line, on(w, end) - w), pose.bones?.[m.bone] || STILL); continue }
        const old = this.read(pose, m.bone), a = m.ends ? old.map((x, j) => on(x, m.ends[+more][j])) : [...old], p = on(shareOf(m, w), Math.sign(end)) // p: "part" sliders go evenly in shares of the way, not in degrees
        a[m.i] = m.sign * (turn.part ? p * (p < 0 ? -m.lo : m.hi) : on(w, end)); this.write(out, m.bone, a, old)
      }
      const to = turn.along && k && this.rig.json.poses?.[turn.poses[+more]] // from the pose at the touch: some fingers may be closed already while others are straight
      for (const b of to ? turn.along : []) out.bones[s + b] = blend(pose, to, k).bones[s + b]
    }
    return turn.own ? out : yield* this.room(out, pose, turn)
  }

  /** What stands in what, in metres: each arm in the rest, the legs in each other, the head in the shoulders, neighbouring fingers. */
  contact(pose) {
    let c = this.known.get(pose); if (c) return c
    const w = this.rig.place(this.rig.solve(pose)), t = this.touch, arms = { left: t.arm(w, 'left'), right: t.arm(w, 'right') }; c = { arms, left: Math.max(...arms.left), right: Math.max(...arms.right), get legs() { return t.legs(w) }, get head() { return t.head(w) }, get fingers() { return Math.max(t.fingers(w, 'left'), t.fingers(w, 'right')) } }
    this.known.set(pose, c); return c
  }
  free(turn, pose, before) { const a = this.contact(pose), b = this.contact(before); return BOTH.every(s => over(a.arms[s], b.arms[s]) <= 0) && ['legs', 'head', ...turn.apart ? ['fingers'] : []].every(k => a[k] <= b[k] + LIGHT) }
  /** Arms give way to the side when something comes into their room that they did not touch before; where that does not help, the elbow opens a little (unless it is what the slider moves). */
  *room(pose, before, turn) {
    let out = pose
    for (const side of BOTH) {
      const was = this.contact(before).arms[side], now = this.contact(pose); yield; if (over(now.arms[side], was) <= 0) continue
      for (const [name, i, way] of [['UpperArm', 2, side === 'left' ? 1 : -1], ['LowerArm', 0, turn.hinge === 'elbow90' ? 0 : 1]]) {
        const bone = side + name, a = this.read(pose, bone), aside = (p, d) => { const b = [...a]; b[i] += way * d; p = { ...p, bones: { ...p.bones } }; this.write(p, bone, b, a); return p }
        const deep = d => over(this.touch.arm(this.rig.place(this.rig.solve(aside(pose, d))), side), was), end = i ? Math.min(5 + 600 * now[side], Math.sqrt(Math.max(0, FULL ** 2 - a[0] ** 2)) - Math.abs(a[2])) : Math.min(12, -way * a[0]) // not much farther than the contact is deep, or the arm would jump
        let near = 0, far = Math.min(3, end), full = far <= 0 || deep(far) > 0; while (full && far < end) { near = far; far = Math.min(end, far + 3); yield; full = deep(far) > 0 }
        if (full) continue // no room there
        for (let i = 0; i < 12; i++) { yield; const m = (near + far) / 2; if (deep(m) > 0) near = m; else far = m }
        out = aside(out, far); break
      }
    }
    return out
  }
  words(turn, v) { v = Math.round(v); const w = v && turn.to[v < 0 ? 0 : 1]; return `${w ? w + ' ' : ''}${Math.abs(v)}${turn.part ? '%' : '도'}` }
  bones(turn, sides) { return this.sides(turn, sides).flatMap(s => this.members(turn, s, {}).map(m => m.bone)) }
}
