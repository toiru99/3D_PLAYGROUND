// Notices when parts of the body run into each other. Balls that fill the body stand in for the skin (rig.json "balls", body/rig/balls.py), they lie 1 to 2 mm under it (head: 4 mm, see ROUGH). Only numbers, no page. Used by joints.js, way.js and later by the game.
// in:  a Rig (rules.js) and placed = rig.place(rig.solve(pose))
// out: new Touch(rig).legs(placed), .head(placed), .fingers(placed, side) = how deep (metres) they stand in each other;  .arm(placed, side) = the same for each part of an arm in each part of the rest (list "arms"); what touches in the drawing already does not count
import { rotate, sub } from './rules.js'

const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'], ROUGH = { head: .003 } // so much larger are the balls that fill a part only roughly
const far = (a, b) => { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z) } // much quicker than Math.hypot

export class Touch {
  constructor(rig) {
    const all = {} // bone -> two lists of [x, y, z seen from it, radius, place in the drawing]: the usual ones and those next to its joint
    for (let [bone, x, y, z, r] of rig.json.balls || []) {
      if (!rig.at[bone]) continue
      // next to the shoulder an arm always lies on the trunk, next to the crotch one thigh on the other, next to the knuckles one finger on the next, under the chin the head on the neck: these balls do not count between such neighbours
      const rest = [x, y, z], [, side, name] = bone.match(/^(left|right|)(UpperArm|Armpit|UpperLeg|\w+Proximal|head$)/) || [], joint = name && rig.at[side + (name === 'Armpit' ? 'UpperArm' : name)], next = joint && far(rest, joint.pos) < (name === 'head' ? .045 : name.endsWith('Proximal') ? .024 : .12)
      r += ROUGH[bone] || 0; bone = bone.replace('LowerLeg25', 'UpperLeg') // when the knee is bent, the skin above it stays with the thigh
      const l = all[bone] ??= [[], []]; l[next ? 1 : 0].push([...sub(rest, rig.at[bone].pos), r, rest])
    }
    // bone -> pieces with few balls that lie close together, or too many would have to be looked at: { at, r: a ball around them, seen from the bone; balls: x, y, z, radius of one after the other; rest: their places in the drawing; next: next to its joint; of: the bone as it was placed last; x, y, z, there, now: where they are then }
    const halve = l => { if (l.length < 11) return l.length ? [l] : []; const wide = [0, 1, 2].map(i => Math.max(...l.map(b => b[i])) - Math.min(...l.map(b => b[i]))), i = wide.indexOf(Math.max(...wide)), n = l.length >> 1; l = l.toSorted((a, b) => a[i] - b[i]); return [...halve(l.slice(0, n)), ...halve(l.slice(n))] }
    const piece = l => { const at = [0, 1, 2].map(i => l.reduce((s, b) => s + b[i], 0) / l.length), balls = Float64Array.from(l.flatMap(b => b.slice(0, 4))); return { at, r: Math.max(...l.map(b => far(b, at) + b[3])), balls, now: balls.slice(), rest: l.map(b => b[4]) } }
    this.parts = Object.fromEntries(Object.entries(all).map(([bone, l]) => [bone, l.flatMap((b, i) => halve(b).map(b => ({ ...piece(b), next: !!i })))]))
    const pick = f => Object.keys(this.parts).filter(b => f.test(b)), rest = f => Object.keys(this.parts).filter(b => !f.test(b)), arm = s => `^${s}(UpperArm|LowerArm|Hand|${FINGERS.join('|')})`, leg = s => new RegExp(`^${s}(UpperLeg|LowerLeg|Foot|Toes)`)
    const sides = s => [pick(new RegExp(arm(s))), rest(new RegExp(`${arm(s)}|^${s}(Armpit|Shoulder$)`))]
    this.pairs = { left: sides('left'), right: sides('right'), legs: [pick(leg('left')), pick(leg('right'))], head: [pick(/^head$/), pick(/Shoulder$|^upperChest$/)] }
    // upper arm, forearm, hand, fingers and what each of them can meet: a hand that rests on a knee does not let the wrist go into it. The number: 0 head, 1 trunk, 2 the other arm, 3 legs
    const limbs = ['UpperArm', 'LowerArm', 'Hand', FINGERS.join('|')], meets = o => [[0, 'head|neck'], [1, `hips|spine|chest|upperChest|${o}(Shoulder|Armpit)`], ...limbs.map(a => [2, `${o}(${a})`]), ...['left', 'right'].flatMap(s => [[3, s + 'UpperLeg'], [3, `${s}(LowerLeg|Foot|Toes)`]])]
    const parts = f => pick(new RegExp(`^(${f})`)).flatMap(b => this.parts[b]), arms = (s, o) => limbs.flatMap(a => meets(o).map(([n, b]) => [n, parts(`${s}(${a})`).filter(p => n > 1 || a !== 'UpperArm' || !p.next), parts(b)]))
    this.arms = { left: arms('left', 'right'), right: arms('right', 'left') }
    this.next = s => FINGERS.slice(1, 4).map((f, i) => [pick(new RegExp('^' + s + f)), pick(new RegExp('^' + s + FINGERS[i + 2]))])
  }

  /** The pieces of a bone where it stands now, first only the ball around each of them, then all balls. */
  put(name, placed) { const l = this.parts[name], b = placed[name]; this.seen = null; if (l[0].of !== b) for (const p of l) { const v = rotate(b.q, p.at); p.of = b; p.x = v[0] + b.p[0]; p.y = v[1] + b.p[1]; p.z = v[2] + b.p[2]; p.there = false } return l }
  all(p) {
    if (p.there) return p.now; p.there = true
    const { q: [x, y, z, w], p: [X, Y, Z] } = p.of, { balls: b, now } = p
    for (let i = 0; i < b.length; i += 4) { const u = b[i], v = b[i + 1], t = b[i + 2], e = 2 * (y * t - z * v), f = 2 * (z * u - x * t), g = 2 * (x * v - y * u); now[i] = X + u + w * e + y * g - z * f; now[i + 1] = Y + v + w * f + z * e - x * g; now[i + 2] = Z + t + w * g + x * f - y * e }
    return now
  }
  /** Deepest place where two lists of bones stand in each other, beyond what they do in the drawing. */
  deep(placed, ...lists) { return this.meet(...lists.map(l => l.flatMap(n => this.put(n, placed).filter(p => !p.next)))) }
  arm(placed, side) { for (const l of this.pairs[side]) for (const n of l) this.put(n, placed); return this.arms[side].map(([, A, B]) => this.meet(A, B)) }
  /** The first pair of an arm that is deeper than most[i] when its bones stand elsewhere (moved) in the rest of placed, or -1. The pair "first" is looked at first. */
  hit(placed, side, moved, most, first) {
    const l = this.arms[side], deep = i => this.meet(l[i][1], l[i][2]) > most[i]; if (this.seen !== placed) for (const n in this.parts) this.put(n, placed)
    for (const n in moved) this.put(n, moved); const hit = deep(first) ? first : l.findIndex((_, i) => deep(i)); for (const n in moved) this.put(n, placed); this.seen = placed; return hit
  }
  meet(A, B) {
    let X = 0, Y = 0, Z = 0, R = 0, most = 0; for (const a of A) { X += a.x / A.length; Y += a.y / A.length; Z += a.z / A.length }
    for (const a of A) { const x = a.x - X, y = a.y - Y, z = a.z - Z; R = Math.max(R, Math.sqrt(x * x + y * y + z * z) + a.r) }
    for (const b of B) {
      const { x: K, y: L, z: M, r: S } = b, k = X - K, l = Y - L, m = Z - M; if (k * k + l * l + m * m > (R + S) * (R + S)) continue // far from all of A
      for (const a of A) {
        const x = a.x - K, y = a.y - L, z = a.z - M; if (x * x + y * y + z * z > (a.r + S) * (a.r + S)) continue
        const P = this.all(a), Q = this.all(b)
        for (let i = 0; i < P.length; i += 4) {
          const x = P[i], y = P[i + 1], z = P[i + 2], r = P[i + 3], e = x - K, f = y - L, g = z - M; if (e * e + f * f + g * g > (r + S) * (r + S)) continue
          for (let j = 0; j < Q.length; j += 4) {
            const u = x - Q[j], v = y - Q[j + 1], w = z - Q[j + 2], s = r + Q[j + 3], h = u * u + v * v + w * w
            if (s > most && h < (s - most) * (s - most)) most = Math.max(most, s - Math.sqrt(h) - Math.max(0, s - far(a.rest[i / 4], b.rest[j / 4])))
          }
        }
      }
    }
    return most
  }
  legs(placed) { return this.deep(placed, ...this.pairs.legs) }
  head(placed) { return this.deep(placed, ...this.pairs.head) }
  fingers(placed, side) { return Math.max(...this.next(side).map(p => this.deep(placed, ...p))) }
}
