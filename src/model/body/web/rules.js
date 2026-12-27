// The rules of the skeleton (body/RIG.md) worked out for one moment. Only numbers: no three.js, no page. Used by the test page, by node (test_rules.mjs) and later by the game.
// in:  rig.json and a pose { bones: { name: [x, y, z, w] }, hips: [dx, dy, dz] }; what a pose does not name stays as in the drawing
// out: new Rig(rig).solve(pose) = { turn: { name: [x, y, z, w] }, shift: { name: [x, y, z] }, morph: { name: 0..1 } }
//      turn and shift are LOCAL (seen from the parent bone) for all bones, helper bones too: write them into the bones as rotation and position, morph into the morph weights
//      .place(solved) = { name: { q, p } }, the same in the world;  .tip(name, placed) = where the end of a last bone is
// How body/RIG.md is read where it leaves room:
//      half     the turn of the source, only the share of the way (short way round)
//      twist    its part around the axis, times share;  untwist = the rest, times share.  source = untwist * twist: first around the axis, then the limb is moved
//      push     looked up with the size (0..180 degrees) of the whole turn of the source; straight between the pairs, outside the first or last value; along the axes of the parent
//      morph    s*s*(3-2s) of the signed turn around the axis, from "from" to "to"
//      several rules for one bone: turns one after the other, pushes added
//      collarbone  a pose that turns an upper arm and does not name the collarbone takes it along (collar, follow); the arm points where the pose says
//      a turn is made 1 long; one that is none (length 0, not a number) stands still, a bone that is not there is left out and named once in the console
import { Drape } from './drape.js'
const DEG = 180 / Math.PI, STILL = [0, 0, 0, 1], DOWN = [0, -1, 0], numbers = (a, n) => a?.length === n && Array.from(a).every(Number.isFinite)

export const mul = (p, q) => { const a = p[0], b = p[1], c = p[2], d = p[3], e = q[0], f = q[1], g = q[2], h = q[3]; return [d * e + a * h + b * g - c * f, d * f - a * g + b * h + c * e, d * g + a * f - b * e + c * h, d * h - a * e - b * f - c * g] } // written out: worked out thousands of times per picture
export const undo = q => [-q[0], -q[1], -q[2], q[3]]
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const long = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s) } // ten times quicker than Math.hypot
export const unit = a => { const l = long(a) || 1; return a.map(x => x / l) }
export const rotate = (q, v3) => { const x = q[0], y = q[1], z = q[2], w = q[3], a = v3[0], b = v3[1], c = v3[2], t = 2 * (y * c - z * b), u = 2 * (z * a - x * c), v = 2 * (x * b - y * a); return [a + w * t + y * v - z * u, b + w * u + z * t - x * v, c + w * v + x * u - y * t] }
/** Turn around an axis by degrees. */
export const around = (axis, degrees) => { const h = degrees / DEG / 2, s = Math.sin(h); return [...unit(axis).map(x => x * s), Math.cos(h)] }
/** Shortest turn that brings direction a to direction b. */
export const between = (a, b) => { a = unit(a); b = unit(b); const d = dot(a, b); return d < -.999999 ? around(cross(a, Math.abs(a[0]) < .9 ? [1, 0, 0] : [0, 1, 0]), 180) : unit([...cross(a, b), 1 + d]) }
/** The same turn, only k times as far, always the short way round. */
export function share(q, k) {
  const s = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]); if (s < 1e-12) return STILL
  const h = Math.atan2(q[3] < 0 ? -s : s, Math.abs(q[3])) * k, f = Math.sin(h) / s
  return [q[0] * f, q[1] * f, q[2] * f, Math.cos(h)]
}
/** The part of a turn that goes around the axis, and the rest without it. */
export function twist(q, axis) { const a = unit(axis), d = dot(a, q), l = Math.sqrt(d * d + q[3] * q[3]), k = d / l; return l < 1e-9 ? STILL : [a[0] * k, a[1] * k, a[2] * k, q[3] / l] }
export const untwist = (q, axis) => mul(q, undo(twist(q, axis)))
/** Size of a turn, 0..180 degrees, and its signed part around an axis, -180..180. */
export const size = q => 2 * DEG * Math.atan2(Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2]), Math.abs(q[3]))
export const turned = (q, axis) => { const d = dot(unit(axis), q); return 2 * DEG * Math.atan2(q[3] < 0 ? -d : d, Math.abs(q[3])) }
/** From turn a to turn b, k = 0..1. */
export const slerp = (a, b, k) => mul(a, share(mul(undo(a), b), k))

/** A turn 1 long; what is no turn stands still. */
export const sound = q => { const l = q?.length === 4 ? long(q) : 0; return l > 1e-9 && l < 1e9 ? [q[0] / l, q[1] / l, q[2] / l, q[3] / l] : STILL }
/** Left and right exchanged. */
export const mirror = ([x, y, z, w]) => [x, -y, -z, w]
/** Where her left collarbone goes with an upper arm that is turned by q (seen from the chest; arm = where the hanging arm points): a third of everything beyond 30 degrees, up and, as far as the arm points there, to the front or back. */
export function collar(q, arm) {
  const d = unit(rotate(q, arm)), k = Math.max(0, DEG * Math.acos(Math.min(1, Math.max(-1, -d[1]))) - 30) / 3
  return mul(around([0, 1, 0], -.7 * k * d[2]), around([0, 0, 1], k * (1 - .25 * Math.max(0, d[2]))))
}
/** The turns of a pose and the collarbones that it does not name: an upper arm takes its own with it and points where it did. */
export function follow(bones, arm) {
  const out = { ...bones }
  for (const side of ['left', 'right']) {
    const q = bones[side + 'UpperArm'], m = side === 'left' ? x => x : mirror; if (!q || bones[side + 'Shoulder']) continue
    const c = out[side + 'Shoulder'] = m(collar(m(q), arm)); out[side + 'UpperArm'] = mul(undo(c), q)
  }
  return out
}

const RULES = { half: (q, r) => share(q, r.share ?? .5), twist: (q, r) => share(twist(q, r.axis), r.share ?? 1), untwist: (q, r) => share(untwist(q, r.axis), r.share ?? 1) }
function table(rows, x) {
  if (x <= rows[0][0]) return rows[0][1]
  for (let i = 1; i < rows.length; i++) if (x <= rows[i][0]) { const [a, p] = rows[i - 1], [b, q] = rows[i], k = (x - a) / (b - a); return p.map((v, j) => v + (q[j] - v) * k) }
  return rows.at(-1)[1]
}

export class Rig {
  constructor(json) {
    this.json = json; this.bones = json.bones; this.at = Object.fromEntries(json.bones.map(b => [b.name, b])); this.helpers = new Set((json.helpers || []).map(h => h.bone))
    this.rest = Object.fromEntries(json.bones.map(b => [b.name, b.parent ? sub(b.pos, this.at[b.parent].pos) : b.pos]))
    this.odd = (json.helpers || []).filter(h => !RULES[h.rule]).map(h => h.rule) // rules this file does not know: such a bone stays still
    this.arm = this.at.leftUpperArm && this.at.leftLowerArm ? sub(this.at.leftLowerArm.pos, this.at.leftUpperArm.pos) : [0, -1, 0]; this.strange = new Set() // names of bones that are not there
    if (json.skirt) this.drape = new Drape(this) // clothes.json: a skirt that gives way to legs, hips and arms
  }
  /** What a pose gives, made sound. */
  given(pose) {
    const out = {}
    for (const n in pose.bones || {}) if (this.at[n]) out[n] = sound(pose.bones[n]); else if (!this.strange.has(n)) { this.strange.add(n); console.warn('a pose names a bone that the figure does not have:', n) }
    return out
  }

  // A contact may change a joint after the initial solve. Reapply its
  // dependent rules from the bind transforms, in their original order.
  // Never replay skirt dynamics or overwrite solved leg joints here.
  drive({turn,shift,morph},helpers=this.json.helpers||[],morphs=this.json.morphs||[]) {
    for (const h of helpers) { turn[h.bone] = STILL; shift[h.bone] = this.rest[h.bone] }
    for (const h of helpers) {
      const q = turn[h.source]
      if (RULES[h.rule]) turn[h.bone] = mul(turn[h.bone], RULES[h.rule](q, h))
      if (h.push?.length) shift[h.bone] = add(shift[h.bone], table(h.push, size(q)))
    }
    for (const m of morphs) { const s = Math.min(1, Math.max(0, (turned(turn[m.source], m.axis) - m.from) / (m.to - m.from))); morph[m.name] = s * s * (3 - 2 * s) }
  }

  solve(pose = {}) {
    const turn = {}, shift = {}, morph = {}, bones = follow(this.given(pose), this.arm)
    for (const b of this.bones) { turn[b.name] = bones[b.name] || STILL; shift[b.name] = this.rest[b.name] }
    for (const n in this.json.shoes || {}) { if (pose.socks?.includes(n.startsWith('left')?'left':'right')) continue; const { turn: q, still } = this.json.shoes[n]; turn[n] = still ? q : mul(turn[n], q) } // how the feet stand in the shoes (clothes.json): first this, then the pose; the toes cannot bend in them
    if (numbers(pose.hips, 3)) shift.hips = add(shift.hips, pose.hips)
    this.drive({turn,shift,morph})
    this.drape?.hang(this.place({ turn, shift }), turn)
    return { turn, shift, morph }
  }

  place({ turn, shift }) {
    const out = {}
    for (const { name, parent } of this.bones) { const p = out[parent]; out[name] = p ? { q: mul(p.q, turn[name]), p: add(p.p, rotate(p.q, shift[name])) } : { q: turn[name], p: shift[name] } }
    return out
  }
  tip(name, placed) { const b = this.at[name]; return b.end && add(placed[name].p, rotate(placed[name].q, sub(b.end, b.pos))) }
}

// ---------------------------------------------------------------- poses in time
// arm = the arm of the Rig: a collarbone that only some of the poses name is taken where it goes with the arm in the others, or the shoulder would jump
/** A pose between two poses, k = 0..1. A thumb steps off the palm when fingers curl up or open, or they would go through it: it leaves a closed hand first and lies down on it last. */
export function blend(a, b, k, arm = DOWN) {
  if (k <= 0) return a; if (k >= 1) return b
  const p = follow(a.bones || {}, arm), q = follow(b.bones || {}, arm), bones = {}, h = a.hips || [0, 0, 0], g = b.hips || [0, 0, 0]
  for (const n of new Set([...Object.keys(p), ...Object.keys(q)])) bones[n] = slerp(p[n] || STILL, q[n] || STILL, k)
  for (const side of ['left', 'right']) {
    // how far each finger is curled up, 0..1. Evenly, not from one moment to the next: the pose where it begins may still be moving
    const curl = p => ['Index', 'Middle', 'Ring', 'Little'].map(f => Math.min(1, Math.max(0, (size(p[side + f + 'Intermediate'] || STILL) - 60) / 40))), from = curl(p), to = curl(q)
    const much = Math.max(...from.map((x, i) => Math.abs(x - to[i]))), gone = .6 - .2 * Math.max(...from), back = Math.max(gone, .4 + .2 * Math.max(...to)); if (!much) continue
    for (const t of ['ThumbMetacarpal', 'ThumbProximal', 'ThumbDistal']) {
      const n = side + t, off = t === 'ThumbMetacarpal' ? around([0, 0, 1], side === 'left' ? -35 : 35) : STILL
      bones[n] = slerp(bones[n] || STILL, k < gone ? slerp(off, p[n] || STILL, (1 - k / gone) ** 2) : k < back ? off : slerp(off, q[n] || STILL, ((k - back) / (1 - back)) ** 2), much)
    }
  }
  return { bones, hips: h.map((v, i) => v + (g[i] - v) * k) }
}
/** Pose dictionary of a loop key: { bones, hips } or the bones directly (hips with 3 numbers = shift, with 4 = turn). */
export const asPose = p => { if (p.bones) return p; const { hips, ...bones } = p; return hips?.length === 3 ? { bones, hips } : { bones: p } }
/** Pose of a loop at time t in seconds. The keys stand in 0..seconds, after the last one comes the first again; a soft curve runs through them. */
export function moment(loop, t, arm = DOWN) {
  const T = loop.seconds, keys = loop.keys.filter((k, i) => !i || k[0] < T - 1e-6).map(([s, p]) => [s, asPose(p)]).map(([s, p]) => [s, { ...p, bones: follow(p.bones || {}, arm) }]), n = keys.length; if (n === 1) return keys[0][1]
  t = ((t - keys[0][0]) % T + T) % T + keys[0][0]
  const key = i => { const r = Math.floor(i / n); return [keys[i - r * n][0] + r * T, keys[i - r * n][1]] }
  let i = 0; while (i < n - 1 && key(i + 1)[0] <= t) i++
  const [k0, k1, k2, k3] = [i - 1, i, i + 1, i + 2].map(key), d = k2[0] - k1[0], u = (t - k1[0]) / d
  const curve = get => { // Hermite with the slopes of the neighbours
    const near = (v, w) => v.length === 4 && v.reduce((s, x, j) => s + x * w[j], 0) < 0 ? v.map(x => -x) : v // q and -q are the same turn
    const a = get(k1[1]), p = near(get(k0[1]), a), b = near(get(k2[1]), a), c = near(get(k3[1]), b)
    return a.map((v, j) => { const m = (b[j] - p[j]) / (k2[0] - k0[0]) * d, o = (c[j] - v) / (k3[0] - k1[0]) * d; return v + u * (m + u * (3 * (b[j] - v) - 2 * m - o + u * (2 * (v - b[j]) + m + o))) })
  }
  const bones = {}
  for (const name of new Set(keys.flatMap(k => Object.keys(k[1].bones || {})))) bones[name] = unit(curve(p => p.bones?.[name] || STILL))
  return { bones, hips: curve(p => p.hips || [0, 0, 0]) }
}

// ---------------------------------------------------------------- a turn as plain numbers, for a slider or an agent
/** [x, y, z] in degrees: y = turn of the limb around itself, x and z = where it points. frame = turn from the world axes to the axes of the limb (its y runs up along the limb). */
export function toAngles(q, frame = STILL) {
  const p = mul(mul(undo(frame), q), frame), t = twist(p, [0, 1, 0]), s = mul(p, undo(t)), l = Math.hypot(s[0], s[2]), k = l < 1e-12 ? 0 : size(s) / l
  return [s[0] * k, turned(t, [0, 1, 0]), s[2] * k]
}
export function toTurn([x, y, z], frame = STILL) {
  const l = Math.hypot(x, z), s = l < 1e-12 ? STILL : around([x, 0, z], l)
  return mul(mul(frame, mul(s, around([0, 1, 0], y))), undo(frame))
}
