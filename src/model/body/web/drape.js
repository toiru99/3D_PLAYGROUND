// How a skirt gives way to legs, hips and arms: the same rules as body/rig/drape.py (body/RIG.md). No memory, no time: a pose always gives the same skirt; swinging comes on top of it later.
// The skirt is a ring of panels, each a chain of three bones that hangs from the bone "parent". Legs, hips and arms are balls on their bones.
// in:  rig (rules.js) with json.skirt from clothes.json: parent, panels [{turn, bones [3 names], at [4 places]}], balls [{bone, at, r, kind}], legs [2 bones with "to"], points and the numbers of the rule
// out: hang(placed, turn) -> writes the turns of the bones of the skirt into "turn";  drape.swing = how far the last parts swung (radians)
// 1. The whole skirt turns with the parent, but its axis hangs down by its own weight for the share "weight".
// 2. Every panel swings about a level axis, outwards from her middle or, the more a leg is lifted, the way the leg goes, so that the cloth lies along the thigh and is not spread like a plate.
// 3. From the top down every part takes the smallest swing at which none of its points (middle line and both edges) is inside a ball: circle against circle in the plane of the swing. Arms push it inwards, legs, hips and the floor have the last word.
// 4. Neighbours follow: no valley between two lifted panels deeper than "valley", no step larger than "step".
// All of it is worked out as seen from the freely hanging skirt ("free"): there the cloth stands as at rest and down is -y, only the balls and the floor move.
import { add, between, dot, mul, rotate, sub, undo, unit } from './rules.js'
const DEG = Math.PI / 180, SIDE = .05, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), soft = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t) }

// SIDE: an arm further than this (m) behind the joint of a panel is on the other side of her
export class Drape {
  constructor(rig) {
    const S = this.S = rig.json.skirt, at = n => rig.at[n].pos, n = this.n = S.panels.length, B = S.balls.length; this.names = S.panels.map(p => p.bones); this.root = at(S.parent)
    this.out = S.panels.map(p => [Math.sin(p.turn * DEG), Math.cos(p.turn * DEG)]); this.legs = S.legs.map(l => ({ bone: l.bone, to: sub(l.to, at(l.bone)), side: l.bone.startsWith('left') ? 1 : -1 }))
    this.balls = S.balls.map(b => ({ bone: b.bone, c: sub(b.at, at(b.bone)), r: b.r, arm: b.kind === 'arm', foot: b.kind === 'foot' ? (b.bone.startsWith('left') ? 1 : 2) : 0 }))
    // what is tested of every panel: points on its middle line and on its two edges, half way to the neighbours
    this.Q = 3 * S.points.length; this.parts = S.panels.map((p, k) => [0, 1, 2].map(j => {
      const q = []; for (const i of [n - 1, 0, 1]) { const m = S.panels[(k + i) % n].at, half = c => p.at[c].map((x, a) => (x + m[c][a]) / 2), a = half(j), b = half(j + 1); for (const s of S.points) q.push(a.map((x, c) => x + (b[c] - x) * s)) }
      const cut = new Float64Array(q.length * B) // radius of every ball for every point, squared: at rest nothing is pushed by legs and hips
      q.forEach((x, i) => S.balls.forEach((b, l) => { cut[l * q.length + i] = Math.max(0, b.kind === 'arm' ? b.r : Math.min(b.r, Math.hypot(...sub(x, b.at)) - 1e-6)) ** 2 }))
      return { from: sub(p.at[j], j ? p.at[j - 1] : this.root), q: Float64Array.from(q.flatMap(x => sub(x, p.at[j]))), cut }
    })); this.swing = new Float64Array(n)
  }

  /** placed: { bone: { q, p } } of the body; turn: the turns of the bones of the skirt go in here */
  hang(placed, turn) {
    const { S, n, Q, balls, names } = this, B = balls.length, { q: q0, p: p0 } = placed[S.parent], down = rotate(q0, [0, -1, 0]), w = S.weight*(1-(this.support?soft((down[1]+.81)/.72)*soft((this.support.at[1]+.33-p0[1])/.145):0)), d = down[1] < .5 ? unit([down[0] * (1 - w), down[1] * (1 - w) - w, down[2] * (1 - w)]) : down
    const free = mul(between(down, d), q0), back = undo(free), up = rotate(back, [0, 1, 0]), first = mul(undo(q0), free), start = rotate(back, rotate(q0, [0, 0, 0])), C = new Float64Array(B * 3)
    balls.forEach((b, i) => { const { q, p } = placed[b.bone]; C.set(rotate(back, sub(add(p, rotate(q, b.c)), p0)), i * 3) })                       // from the parent, seen from the hanging skirt
    const leg = this.legs.map(l => { const t = unit(rotate(back, rotate(placed[l.bone].q, l.to))), a = unit(l.to), x = t[0] - a[0], z = t[2] - a[2]; return { x, z, m: Math.hypot(x, z), side: l.side, foot: soft((Math.acos(clamp(dot(t, a), -1, 1)) / DEG - 50) / 30) } })
    const E = new Float64Array(n * 2), th = new Float64Array(n), next = new Float64Array(n), low = new Float64Array(n), J = new Float64Array(n * 3), a0 = new Float64Array(Q), l0 = new Float64Array(Q), c0 = new Float64Array(Q), before = Array(n).fill(null)
    for (let k = 0; k < n; k++) { // a lifted leg turns the way of the swing towards itself
      let [x, z] = this.out[k]; const [ox, oz] = this.out[k]
      for (const { x: h, z: g, m, side } of leg) if (m > 1e-9) { const s = S.along * clamp(((ox * h + oz * g) / m + .3) / 1.3, 0, 1) * (.5 + .5 * clamp(1.5 * ox * side, -1, 1)); x += h * s; z += g * s }
      const m = Math.hypot(x, z) || 1; E[2 * k] = x / m; E[2 * k + 1] = z / m
    }
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < n; k++) {
        // the plane of the swing: outwards (ex, 0, ez), down (0, -1, 0), across (-ez, 0, ex)
        const part = this.parts[k][j], q = part.q, ex = E[2 * k], ez = E[2 * k + 1], f = j ? rotate(before[k], part.from) : rotate(back, rotate(q0, part.from)), ox = J[3 * k] += f[0], oy = J[3 * k + 1] += f[1], oz = J[3 * k + 2] += f[2]; let lo = -9, hi = 9, far = 0, left = 9, right = -9
        for (let i = 0; i < Q; i++) { const x = q[3 * i], y = -q[3 * i + 1], z = q[3 * i + 2], u = x * ex + z * ez, c = c0[i] = z * ex - x * ez, l = l0[i] = Math.hypot(u, y); a0[i] = Math.atan2(u, y); if (l > far) far = l; if (c < left) left = c; if (c > right) right = c }
        for (let b = 0; b < B; b++) {
          // The dressed solver transfers actual palm/cuff pressure after
          // the knee support pass. Applying the proxy a second time here
          // would push the yoke into the hips before it can carry load.
          if(this.bridge&&balls[b].arm)continue
          const x = C[3 * b] - ox, y = oy - C[3 * b + 1], z = C[3 * b + 2] - oz, c = z * ex - x * ez, ball = balls[b], r = ball.r; if (c > right + r || c < left - r) continue // too far to one side
          const u = x * ex + z * ez, D = Math.hypot(u, y); if (D > far + r) continue // too far away
          let be = 9
          for (let i = 0; i < Q; i++) {
            const h = c0[i] - c, rr = part.cut[b * Q + i] - h * h, l = l0[i]; if (rr <= 0) continue
            const g = (l * l + D * D - rr) / Math.max(2 * l * D, 1e-12); if (g >= 1) continue; if (be === 9) be = Math.atan2(u, y)
            const ga = Math.acos(Math.max(-1, g)), t = be + ga - a0[i]
            if (!ball.arm) { const s = t > 0 && ball.foot ? t * leg[ball.foot - 1].foot : t; if (s > lo) lo = s } else if (u > -SIDE && be - ga - a0[i] < hi) hi = be - ga - a0[i]
          }
        }
        if (S.floor != null) { // height of a point = joint + outwards.up l sin(a) + down.up l cos(a) + across.up c: the smallest swing that keeps it over the floor
          const eu = ex * up[0] + ez * up[2], au = ez * -up[0] + ex * up[2], m = Math.hypot(eu, up[1]), g = Math.atan2(eu, up[1]), y = p0[1] + ox * up[0] + oy * up[1] + oz * up[2] - S.floor
          if (y < m * far + Math.abs(au) * Math.max(-left, right)) for (let i = 0; i < Q; i++) { const x = (y + au * c0[i]) / Math.max(l0[i] * m, 1e-9); if (x < 1) lo = Math.max(lo, Math.acos(Math.max(-1, x)) - g - a0[i]) }
        }
        next[k] = Math.max(Math.min(S.stiff * th[k], Math.max(hi, -S.press * DEG)), Math.min(lo, S.most * DEG))
      }
      // Front panel spans both thighs. Limit its inward fold between supports.
      for (let i = 0; i < 3; i++) {
        low.set(next); for (let k = 0; k < n; k++) next[k] = Math.max(low[k], Math.min(low[(k + n - 1) % n], low[(k + 1) % n]) - (this.bridge && k===0 ? Math.min(2,S.valley) : S.valley) * DEG)
        low.set(next); for (let k = 0; k < n; k++) next[k] = Math.max(low[k], Math.max(low[(k + n - 1) % n], low[(k + 1) % n]) - S.step * DEG)
      }
      for (let k = 0; k < n; k++) { const h = (th[k] = next[k]) / 2, s = Math.sin(h), q = [-E[2 * k + 1] * s, 0, E[2 * k] * s, Math.cos(h)]; turn[names[k][j]] = j ? mul(undo(before[k]), q) : mul(first, q); before[k] = q }
    }
    this.swing = th
  }
}
