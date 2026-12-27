// How she gets from what is shown to what is wished. Only numbers like rules.js: no three.js, no page; for the page, the game and an agent (tested by test_way.mjs).
// in:  a Joints (joints.js) and, at any moment, a wish: a pose { bones, hips } or a loop { seconds, keys }. The time comes from outside, in milliseconds: slow motion, a pause and tests are exact, a long gap between two pictures does no harm
// out: to(wish, now) = a promise: true when she has arrived, false when another wish came first;  at(now) = the pose to show;  busy(now) = does she move
//      halt(now) = the pose in which a running loop comes to rest;  put(pose): the wish itself moves on (a slider)
// A way is worked out when it begins, some milliseconds in every picture (think); until that is done she goes on with what she did, mostly for two to six pictures, in the hardest ways for half a second:
//      speed   the old way runs on in its own time and fades while the new one grows: every way begins with the speed of what is shown, also in the middle of another way or of a step
//      time    .35 s and the largest turn at 5 radians/s; more for steps, for a loop that comes to rest and where something would turn faster than FAST or too suddenly
//      feet    in a pose a foot stands (2), lies on the floor (1) or is in the air (0); on the way the lower of the two numbers counts. A standing foot stays on its place or steps, first one, then the other, a lying one rolls; hips and knees follow (legs)
//      floor   N moments are looked at: where a foot or a knee would go into the floor or a knee beyond its end, foot or hips are lifted by a swell (plan)
//      legs    that would run into each other go apart or round each other (part); where that does not do she stands up first
//      arms    are mixed angle by angle, so that they stay within their limits; one that would run into something swings aside or hangs down on the way, as little as it needs (free, balls of touch.js)
import { Rig, add, around, asPose, between, blend, cross, dot, follow, moment, mul, rotate, size, slerp, sub, turned, undo, unit } from './rules.js'
import { armRoute } from './armRoute.js'
import {makePath,samplePath} from './stancePath.js'
import { planCrossStep, crossStep,carryAcross,planLift,liftSole,planSteps,takeSteps,planFlight,takeOff } from './crossStep.js'
import { planTransfer,transferLoad,shinAnchor,foldSupport,riseSupport,heelRoll,floorAnchor } from './soleTransfer.js'

const STILL = [0, 0, 0, 1], NONE = [0, 0, 0], SIDE = [1, 0, 0], SIDES = ['left', 'right'], LEG = ['UpperLeg', 'LowerLeg', 'Foot', 'Toes'], ARM = ['Shoulder', 'UpperArm', 'LowerArm'], DEG = 180 / Math.PI
const REST = 300, WAIT = 96, LONG = 1500, N = 12, FAST = 320, STAYS = [0, 0, 0, 0, 0]
// where an arm gives way to: x, y, z of joints.js as on her left side, and how the elbow opens. Found by trying 321 directions on all ways of 54 poses and of five with a hand on the back: with these nine there is always a small one
const GIVE = [[0, 1, 0, 0], [-1, 1, -.5, 0], [0, 0, 0, 1], [.5, .5, .5, 1], [0, 1, -.5, .5], [-.5, 0, 1, .5], [-1, .5, .5, 0], [.5, .5, -.5, 1], [1, -.5, 1, .5]].map(g => [...g.map(v => v / Math.hypot(...g)), 0]), HANG = [0, 0, 0, 0, 1], TRY = [3, 6, 10, 15, 22, 32, 45, 60]
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), length = v => Math.hypot(...v)
/** From 0 to 1, beginning and ending without speed and without a push. */
const ease = u => u <= 0 ? 0 : u >= 1 ? 1 : u * u * u * (10 - u * (15 - 6 * u))
/** The way of somebody whose pace is ease(u). */
const gone = u => u >= 1 ? u - .5 : u > 0 ? u ** 4 * (2.5 - u * (3 - u)) : 0
/** d where it is more than 0, the corner rounded off as wide as e. */
const some = (d, e) => e > 1e-6 ? 2 * e * gone((d + e) / 2 / e) : Math.max(0, d)
/** From 0 up to 1 and back, highest at m; and several of them: [[how high, m], ...]. */
const swell = (k, m = .5) => k <= 0 || k >= 1 ? 0 : m > .5 ? swell(1 - k, 1 - m) : k / m * ((1 - k) / (1 - m)) ** (1 / m - 1), swells = (l, k) => l.reduce((x, [a, m]) => x + a * swell(k, m), 0)
/** How far an arm swings aside: [[side, direction, degrees, highest at], ...] at one moment. */
const more = (v, g, d) => v.map((x, i) => x + g[i] * d), swing = (l, s, k) => l.reduce((v, [o, g, a, m]) => o === s ? more(v, g, a * swell(k, m)) : v, STAYS)
/** Few swells that cover a need [[k, how much], ...], the highest first. */
function plan(need, least = .0025, many = 4, early = .15) {
  const out = [], left = ([k, d]) => d - swells(out, k)
  while (need.length && out.length < many) { const top = need.reduce((x, y) => left(y) > left(x) ? y : x), m = clamp(top[0], early, 1 - early), a = left(top) / swell(top[0], m), same = out.find(x => x[1] === m); if (!(left(top) > least)) break; if (same) same[0] += a; else out.push([a, m]) }
  return out
}

export class Way {
  constructor(joints, pose = {}) {
    const { rig } = joints, { at, json, rest } = rig, knee = json.poses?.knee90?.bones.leftLowerLeg || SIDE, end = (n, i, usual) => json.limits?.[n]?.x?.[i] ?? usual
    this.joints = joints; this.rig = rig; this.kinds = new WeakMap(); this.up = {}; this.balls = { left: [], right: [] }
    for (const [b, x, y, z, r] of json.balls || []) { // of shin, foot and toes, seen from the bone: [place in LEG, share of the bend of a helper bone, ball, ball, ...]
      const [, s, n, part] = b.match(/^(left|right)(LowerLeg|Foot|Toes)(\d*)$/) || [], i = LEG.indexOf(n), k = part / 100 || 1; if (!n) continue
      let l = this.balls[s].find(l => l[0] === i && l[1] === k); if (!l) this.balls[s].push(l = [i, k]); l.push([...sub([x, y, z], at[s + n].pos), r])
    }
    this.hinge = { left: unit(knee.slice(0, 3)), right: unit([knee[0], -knee[1], -knee[2]]) }; this.floor = this.low(this.limb({}, 'left'), 'left')
    this.long = length(add(rest.leftLowerLeg, rest.leftFoot)); this.short = length(add(rest.leftLowerLeg, rotate(around(this.hinge.left, end('leftLowerLeg', 1, 135)), rest.leftFoot))) // a leg from hip to ankle
    this.ankle = [end('leftFoot', 0, -24), end('leftFoot', 1, 50)]; this.toes = end('leftToes', 0, -50)
    const legs = n => n === 'hips' || /(Leg|Foot|Toes)/.test(n); this.lower = new Rig({ ...json, bones: json.bones.filter(b => legs(b.name)), helpers: (json.helpers || []).filter(h => legs(h.bone)), morphs: [] }) // enough to see whether the legs run into each other
    const wide = v => Math.sign(v) * Math.max(Math.abs(v), (3 * Math.abs(v) - 30) / 2), ends = (n, i, far) => json.limits?.[n]?.['xyz'[i]] || far // the collarbone adds its third
    this.arm = [0, 1, 2].map(i => ends('leftUpperArm', i, [-120, 120]).map(i === 1 ? v => v : wide)); this.elbow = ends('leftLowerArm', 0, [-150, 0]); this.ends = Object.fromEntries(SIDES.flatMap(s => LEG.map(n => [s + n, [0, 1, 2].map(i => ends(s + n, i, [-120, 120]))])))
    this.pieces = Object.fromEntries(SIDES.map(s => [s, joints.touch.pairs[s][0].map(n => [n, n.startsWith(s + 'UpperArm'), n.match(/Arm(\d+)$/)?.[1] / 100 || 1])])) // of an arm; next to shoulder and elbow they take a share of the bend
    this.last = { wish: pose, t0: -1000, T: 1000, at: -1, going: true, reached: Promise.resolve(true) } // a loop has been running since the time 0
  }
  /** Where hip, knee, ankle and ball of a foot are and how they are turned. */
  limb(pose, s) { const { rest } = this.rig, b = pose.bones || {}; let q = b.hips || STILL, p = add(rest.hips, pose.hips || NONE); return LEG.map(n => { p = add(p, rotate(q, rest[s + n])); q = mul(q, b[s + n] || STILL); return { q, p } }) }
  /** The limits of a joint between two poses: those of rig.json, or what the poses themselves have. */
  room(n, ...poses) { const v = poses.map(p => this.joints.read(p, n)); return this.ends[n].map(([a, b], i) => [Math.min(a, ...v.map(x => x[i])), Math.max(b, ...v.map(x => x[i]))]) }
  /** The lowest point of foot and toes, or of shin and knee; soft = metres in which one part hands over to the next. */
  low(limb, s, shin = false, soft = 0) {
    let y = 9
    for (const [i, k, ...balls] of this.balls[s]) {
      if (i < 2 !== shin) continue
      const { p, q } = limb[i], [a, b, c, d] = shin && k < 1 ? slerp(limb[0].q, q, k) : q, u = 2 * (a * b + c * d), v = 1 - 2 * (a * a + c * c), w = 2 * (b * c - a * d); for (const [e, f, g, r] of balls) y -= some(y - (p[1] + u * e + v * f + w * g - r), soft)
    }
    return y
  }
  /** What the feet do in a pose or loop: 2 stand, 1 lie on the floor, 0 are in the air. */
  kind(wish) {
    let k = this.kinds.get(wish); if (k) return k
    const of = (p, s) => { const l = this.limb(p, s); return this.low(l, s) > this.floor + .012 ? 0 : l[1].p[1] - l[2].p[1] > .5 * length(this.rig.rest[s + 'Foot']) && Math.abs(rotate(l[2].q, SIDE)[1]) < .4 ? 2 : 1 }, poses = wish.keys?.map(x => asPose(x[1])) || [wish]
    k = Object.fromEntries(SIDES.map(s => [s, Math.max(...poses.map(p => of(p, s)))])); this.kinds.set(wish, k); return k
  }

  // ---------------------------------------------------------------- in time
  /** The time that counts for a way: when another one takes its place it comes to rest. */
  own({ cut, rest }, now) { const u = clamp((now - cut) / rest, 0, 1); return rest ? cut + rest * (u - gone(u)) : now }
  /** Seconds of the loop, which gets going while the way lasts; from loop to loop it is going already. */
  clock({ at, going, t0, T }, now) { const u = (now - t0) / T; return at + T / 1000 * (going ? u : gone(u)) }
  wished(w, now) { return w.wish.keys ? moment(w.wish, this.clock(w, now), this.rig.arm) : w.wish }
  shown(w, now) {
    now=this.own(w,now)
    if(w.plan)return this.shown(w.from,now)
    const phase=w.T?(now-w.t0)/w.T:1
    if(w.path&&phase>0&&phase<1&&w.path.dest===w.wish)return samplePath(w.path,phase)
    // Spread the fast knee descent and take-up over more of the step.
    const t=w.transfer?.foldedEnd&&phase>0&&phase<1?phase+.021*Math.sin(4*Math.PI*phase):phase
    if(!w.from||ease(t)>=1)return this.wished(w,now)
    const from=this.shown(w.from,now)
    if(t<=0)return from
    if(w.bridge){
      // Both planners slow down to full rest at a shared support. The
      // centre of mass is still travelling here. Compress just this
      // double support, retaining normal speed on either side of it.
      const [a,b,carry,arc]=w.bridge,u=t*w.T
      const elapsed=u+carry*ease((u-a.T+1.25*carry)/(1.5*carry))
      const frame=elapsed<a.T?this.shown(a,elapsed):this.shown(b,elapsed-a.T)
      return carryAcross(this,arc,frame,(u-a.T+1.25*carry)/(1.5*carry))
    }
    // Apply sole constraints only to the actual full pose. The path
    // search also mixes isolated legs, without an upper body or shoes.
    const dest=this.wished(w,now)
    const pose=this.mix(w,from,dest,t)
    if(w.heelPivot){
      pose.floorTrack=heelRoll(this.rig,{...pose,senseGround:true})??0
    }else if(w.onShins){
      const a=from.hips?.[2]||0,b=dest.hips?.[2]||0
      pose.floorTrack=shinAnchor(this.rig,pose)+a+(b-a)*ease(t)-(pose.hips?.[2]||0)
    }else if(pose.clothContact){
      const a=floorAnchor(this.rig,from),b=floorAnchor(this.rig,dest)
      pose.floorTrack=a+(b-a)*ease(t)
    }
    if(w.crossing&&!w.via)return crossStep(this,w.crossing,pose,t)
    if(w.transfer)return transferLoad(this,w.transfer,pose,t)
    if(w.flight)return takeOff(this,w.flight,pose,t)
    if(w.lifting)return liftSole(this,w.lifting,pose,t)
    if(w.stepping)return takeSteps(this,w.stepping,pose,t)
    return pose
  }
  at(now) { this.think(now); const w = this.last; if (!w.plan && now >= w.t0 + w.T) w.tell?.(true); return this.shown(w, now) }
  busy(now) { const w = this.last; return !!(w.plan || w.wish.keys) || now < w.t0 + w.T }
  put(pose) { this.last.wish = pose } // without a way of its own: a slider goes step by step
  /** Works on the plan of a way, about 4 ms for every 16 ms that go by (8 at once when she stands still), and lets it begin when the plan is done: until then she does what she did. Counted, not measured: the same picture comes at the same time everywhere. */
  think(now) {
    const w = this.last
    while (w.plan && now >= w.next) {
      const { done, value } = w.plan.next(), rest = w.from.cut + w.from.rest; if (!done) w.next += 16
      if (w.t0 < rest && (done ? value > .004 : w.next > w.t0)) { Object.assign(w, this.way(w.from, w.wish, rest)); w.plan = this.route(w) } // no free way out of the middle of a movement, or none found in time: that comes to rest first
      else if (done) { w.plan = null; w.t0 = Math.max(w.t0, w.next) }
    }
  }
  /** A loop that is running comes to rest: this is the pose. */
  halt(now) { const pose = this.shown(this.last, now + 240); this.to(pose, now); return pose }
  /** The key of a loop between two moments at which the feet are most like in a pose. */
  fit(loop, pose, from, to) {
    const feet = p => SIDES.flatMap(s => { const l = this.limb(p, s), h = p.hips || NONE; return [...sub(l[2].p, h), ...sub(l[3].p, h)] }), want = feet(pose); let best = [1e9, from]
    for (const [s, p] of loop.keys) { const t = s + Math.ceil((from - s) / loop.seconds) * loop.seconds, d = length(feet(asPose(p)).map((x, i) => x - want[i])); if (t <= to && d < best[0]) best = [d, t] }
    return best[1]
  }

  to(wish, now) {
    let old = this.last; if (wish === old.wish) return old.reached
    old.tell?.(false); if (old.plan || now <= old.t0) old = old.from // one that has not begun leaves nothing behind
    for (let w = old, t = now, n = 0; w?.from; w = w.from) if ((t = this.own(w, t)) >= w.t0 + w.T) w.from = null; else if (++n > 4) w.from = { wish: this.shown(w.from, t) } // what is over is forgotten; of many changes in a row the first ones stand still
    if (this.moves(old, now) && !(wish.keys && old.wish.keys) && old.cut === undefined) { old.cut = now; old.rest = REST; if (old.wish.keys) { const at = this.clock(old, now); old.rest = 2000 * (this.fit(old.wish, wish, at + .15, at + .65) - at) } } // a loop comes to rest at a moment that is near to the pose
    const go = this.moves(old, now), w = this.last = this.way(old, wish, go ? now + WAIT : now); w.next = now; w.work = go ? 0 : -4; w.reached = new Promise(r => { w.tell = r }); w.plan = this.route(w); this.think(now); return w.reached
  }
  *route(w){
    const score=yield* this.plan(w)
    yield* makePath(this,w)
    return score
  }
  /** Does she still move at a time while a way runs out? */
  moves(w, now) { return !!(w.wish.keys || w.from) && !(now >= w.cut + w.rest) }
  /** A way that begins at t0 with what another one shows then. */
  way(old, wish, t0) {
    const w = { wish, from: old, t0, T: 1, work: 0, step: {}, lift: { left: [], right: [], hips: [], sink: [] }, support: null, transfer: null, crossing: null, bridge: null, lifting:null, onShins:false, part: null, strain: 0, arms: [] }, loops = wish.keys || old.wish.keys; if (wish.keys) Object.assign(w, { at: this.fit(wish, this.shown(old, t0), 0, wish.seconds), going: old.wish.keys })
    // feet that have to go to another place, the one with the longer way first; here = the pose she comes from, or the one in which a movement comes to rest that is not over yet
    const here = old.wish.keys || old.cut === undefined ? old.wish : this.shown(old, old.cut + old.rest), A = this.kind(here), B = this.kind(wish), angle = (q, n) => this.joints.read(q, n)[0]; w.feet = { left: Math.min(A.left, B.left), right: Math.min(A.right, B.right) }; w.rolls = { left: Math.sign(A.left - B.left), right: Math.sign(A.right - B.right) }
    // Retain the source support state for the fitted soles. A supported
    // transition can roll off the knees before a standing foot lands.
    if(!loops)w.support=[here.floorWeight??Number(!!(A.left||A.right)),wish.floorWeight??Number(!!(B.left||B.right))]
    const start=heelRoll(this.rig,here),finish=heelRoll(this.rig,wish)
    w.heelPivot=!loops&&start!==null&&finish!==null&&Math.abs(start-finish)>.0001
    w.stepping=null
    const far = SIDES.map(s => { if (loops || w.feet[s] < 2) return 0; const [x, , z] = sub(this.limb(here, s)[3].p, this.limb(wish, s)[3].p), d = Math.hypot(x, z); return d > .015 ? d : 0 }), two = far[0] && far[1], first = far[0] >= far[1] ? 0 : 1; w.steps = Math.max(...far); w.soft = loops || w.steps ? .05 : 0 // metres in which the hips go over from one leg to the other
    SIDES.forEach((s, i) => { const room = [here, wish].flatMap(q => [this.ankle[1] - 2 - angle(q, s + 'Foot'), angle(q, s + 'Toes') - this.toes - 5]); w.step[s] = [two && i !== first ? .4 : 0, two ? .6 : 1, Math.min(.02, .1 * far[i]), clamp(Math.min(60 * far[i], ...room), 0, 25)] }) // begins, takes, how high, how far the heel comes up
    return w
  }
  /** All that has to be known before a way begins; ends with how deep an arm will still stand in something. */
  *plan(w) {
    const { rig, joints: { touch } } = this, { arm } = rig, old = w.from, now = w.t0, live = w.wish.keys || this.moves(old, now), p = this.shown(old, now), a = follow(p.bones || {}, arm), b = follow(this.wished(w, now).bones || {}, arm), all = [...new Set([...Object.keys(a), ...Object.keys(b)])], turn = (x, y) => Math.max(0, ...all.map(n => size(mul(undo(x[n] || STILL), y[n] || STILL))))
    w.T = Math.max(350 + 200 * turn(a, b) / DEG, w.steps && 600 + 1500 * w.steps, old.wish.keys && old.rest ? 1.05 * (old.cut + old.rest - now) : 0)
    if(w.support&&!live){
      const mid=!w.via&&!w.stage&&(foldSupport(this,p,w.wish)||riseSupport(this,p,w.wish))
      if(mid){
        const first=this.way({wish:p},mid,0),second=this.way({wish:mid},w.wish,0)
        first.next=second.next=0
        first.stage=second.stage=true
        const x=yield* this.plan(first),y=yield* this.plan(second)
        if(!first.via&&!second.via&&(mid.doubleSupport||(first.transfer||first.crossing)&&(second.transfer||second.crossing))){
          const carry=Math.min(398,.285*Math.min(first.T,second.T))
          const arc=[this.shown(first,first.T-1.25*carry),mid,this.shown(second,1.25*carry)]
          w.bridge=[first,second,carry,arc]
          w.T=first.T+second.T-carry
          return Math.max(x,y)
        }
      }
      planTransfer(this,w,p,w.wish)
      if(!w.via)planCrossStep(this,w,p,w.wish)
      if(!w.via)planFlight(this,w,p,w.wish,floorAnchor(rig,p),floorAnchor(rig,w.wish))
      if(!w.via)planLift(this,w,p,w.wish)
      if(!w.via)planSteps(this,w,p,w.wish,floorAnchor(rig,p),floorAnchor(rig,w.wish))
    }
    let S, n = w.steps || !w.feet.left || !w.feet.right ? 2 * N : N, cost = .02; for (let x = w; x; x = x.from) cost += x.wish.keys ? .12 : x.from && x !== w ? .08 : 0
    const spent = n => (w.work += n) > 4 && !(w.work = 0) // about milliseconds
    const moments = function* (n) { const l = []; for (let i = 1; i < n; i++) { const t = i / n, at = now + t * w.T; l.push({ t, k: ease(t), from: self.shown(old, at), wish: self.wished(w, at) }); if (spent(cost)) yield } return l }, self = this, look = (need, l = S) => { for (const m of l) m.pose = this.mix(w, m.from, m.wish, m.t, need); return l }
    const calm = (l, of = all) => { // nothing turns faster than FAST, no turn gets quicker or slower by more than a degree per picture
      let x = a, v = null, most = 0, push = 0; for (const m of [...l, { pose: this.wished(w, now + w.T) }]) { const y = follow(m.pose.bones || {}, arm), u = {}; for (const n of of) { u[n] = mul(undo(x[n] || STILL), y[n] || STILL); most = Math.max(most, size(u[n])); if (v) push = Math.max(push, size(mul(undo(v[n]), u[n]))) } x = y; v = u }
      const n = l.length + 1, T = Math.max(w.T, Math.min(LONG, 1000 * n * Math.max(most / FAST, Math.sqrt((1 + 3.6 / n) * push) / 60))), more = T > 1.03 * w.T; w.T = T; return more
    }
    const lift = () => { const need = { left: [], right: [], hips: [], sink: [] }; let more = false; look(need); for (const n in need) for (const l of plan(need[n])) { w.lift[n].push(l); more = true } return more }
    for (let i = 0, more = true; more; i++) { S ||= yield* moments(n); more = i < 3 ? lift() : !look(); if (live && !i) more = true; if (live && i === 1 && calm(S)) { more = true; S = null } if (spent(n / N)) yield }
    // moments between a and b, so close together that a hand goes less than 4 cm, against the other one near it less than 1.5 cm (fingers are thin). There the bones are taken in between, on a bow that comes from the moments before and after them (x, y): straight on a hand would be 14 mm wrong
    const names = [...new Set([...Object.keys(touch.parts), ...SIDES.flatMap(s => ARM.map(n => s + n))])], pace = m => live ? m.t : ease(m.t), half = (x, a, b, y) => {
      const h = pace(b) - pace(a), beside = [[x, a, 1], [y, b, -1]].filter(([z]) => z).map(([z, m, f]) => { const g = h / Math.abs(pace(z) - pace(m)); return [z.plain, m.plain, g, f, g / (1 + g) / (x && y ? 2 : 1)] })
      const bows = names.map(n => { const p = a.plain[n].p, q = b.plain[n].p, out = [0, 0, 0]; for (const [z, m, g, f, c] of beside) for (let i = 0; i < 3; i++) out[i] += c * (g * (z[n].p[i] - m[n].p[i]) + f * (q[i] - p[i])); return out })
      return u => { const t = a.t + (b.t - a.t) * u, v = (pace({ t }) - pace(a)) / h, c = v * (1 - v), on = (x, y) => slerp(x || STILL, y || STILL, v), plain = {}; names.forEach((n, j) => { const p = a.plain[n].p, q = b.plain[n].p, o = bows[j]; plain[n] = { q: on(a.plain[n].q, b.plain[n].q), p: [p[0] + (q[0] - p[0]) * v - c * o[0], p[1] + (q[1] - p[1]) * v - c * o[1], p[2] + (q[2] - p[2]) * v - c * o[2]] } }); return { t, k: ease(t), plain, at: plain, pose: { bones: Object.fromEntries(SIDES.flatMap(s => ARM.map(n => [s + n, on(a.pose.bones?.[s + n], b.pose.bones?.[s + n])]))) } } }
    }
    const closer = function* (l, at, least = l.length > 2 * N ? 1 : 2) {
      const out = []; for (let i = 1; i < l.length; i++) { const [a, b] = [l[i - 1], l[i]], [x, y] = SIDES.map(s => sub(b[at][s + 'Hand'].p, a[at][s + 'Hand'].p)), near = length(sub(b[at].leftHand.p, b[at].rightHand.p)) < .22, n = clamp(Math.ceil(Math.max(length(x), length(y), near ? 2.7 * length(sub(x, y)) : 0) / .04), least, 5), mid = n > 1 && half(l[i - 2], a, b, l[i + 1]); for (let j = 1; j < n; j++) { out.push(mid(j / n)); if (spent(.09)) yield } if (i < l.length - 1) out.push(b) }
      return out
    }
    const put = m => { m.at = m.plain = rig.place(rig.solve(m.pose)); return m }
    for (let i = 0, arms = []; i < 2; i++) { // arms that swing far need more time; when something moves meanwhile that is another way
      const ends = [p, this.wished(w, now + w.T)].map((pose, t) => put({ t, k: t, pose })); for (const m of S) { put(m); if (spent(.15)) yield }
      const may = Math.max(...ends.map(m => touch.legs(m.at))) + .002; let L = yield* closer([ends[0], ...S, ends[1]], 'at'); if (!i && L.some(m => touch.legs(m.at) > may)) {
        const l = yield* moments(6 * N), deep = yield* this.part(w, l, may, spent); if (!w.via && (deep > .004 || calm(look(null, l.filter((_, i) => i % 3 === 2))) && w.T >= LONG)) { // there is no such way, or only a hasty one: she stands up first
          const v = this.way(old, this.up, now); v.via = true; yield* this.plan(v); v.t0 = Math.max(v.t0, w.next); Object.assign(w, this.way(v, w.wish, v.t0 + .7 * v.T), { via: true }); return yield* this.plan(w)
        }
        S = yield* moments(n = 2 * N); for (let i = 0; i < 3 && lift(); i++) if (spent(2)) yield; for (const m of S) { put(m); if (spent(.15)) yield } L = yield* closer([ends[0], ...S, ends[1]], 'at')
      }
      const left = yield* this.free(w, S, L, ends, closer, spent, arms); if (live && (i || !w.arms.length)) return left
      if (!calm(w.arms.length ? look(null, yield* moments(2 * N)) : S, live ? all.filter(n => /Arm$/.test(n)) : all) || !live) return left
      arms = w.arms; w.arms = []; S = yield* moments(n); for (let i = 0; i < 3 && lift(); i++) if (spent(n / N)) yield
    }
  }

  // ---------------------------------------------------------------- the pose on the way
  mix(w, from, wish, t, need) {
    const k = ease(t), pose = blend(from, wish, k, this.rig.arm)
    if(!w.heelPivot)this.legs(w, from, wish, pose, t, k, need)
    for (const s of SIDES) for (const n of [s + 'UpperArm', s + 'LowerArm', s + 'Hand']) if (pose.bones[n]) this.joints.write(pose, n, lerp(this.joints.read(from, n), this.joints.read(wish, n), k), this.joints.read(pose, n)) // angle by angle an arm stays within its limits, also when it turns far
    if (from.clothContact || wish.clothContact){
      armRoute(this, pose, from, wish, k)
      if(w.support)pose.floorWeight=w.support[0]+(w.support[1]-w.support[0])*k
    }
    for (const s of SIDES) { const v = swing(w.arms, s, k); if (v !== STAYS) this.aside(pose, s, v) }
    return pose
  }
  /** An arm swings by some degrees more and hangs by some percent more, but gently ends where its joints end. */
  aside(pose, s, [x, y, z, e, h]) {
    const { joints } = this, n = s + 'UpperArm', m = s + 'LowerArm', f = s === 'left' ? 1 : -1, was = joints.read(pose, n), fore = joints.read(pose, m), upTo = (d, room) => room > 0 ? room - some(room - d, Math.min(room, 10)) : 0, to = (v, d, [lo, hi]) => d < 0 ? v - upTo(-d, v - lo) : d > 0 ? v + upTo(d, hi - v) : v
    const [a, b, c] = [was[0], f * was[1], f * was[2]].map((v, i) => to(v * (1 - h / 100), [x, y, z][i], this.arm[i])); joints.write(pose, n, [a, f * b, f * c], was); if (e || h) joints.write(pose, m, [to(fore[0] * (1 - h / 100), e, this.elbow), fore[1] * (1 - h / 100), fore[2] * (1 - h / 100)])
  }

  /** Puts the legs of a blended pose where they belong. need = where the swells of w.lift do not suffice yet. */
  legs(w, from, wish, pose, t, k, need) {
    const { rest } = this.rig, B = pose.bones, tall = l => length(sub(l[0].p, l[2].p)); let push = NONE
    /** A standing foot: its ball on the place, the heel up by some degrees more, the toes flat, nothing in the floor. */
    const stand = (g, more) => {
      const r = around(SIDE, g.roll + more), toe = rest[g.s + 'Toes']; g.q = mul(g.turn, r); B[g.s + 'Toes'] = mul(undo(r), g.toes); g.p = sub(g.ball, rotate(g.q, toe)); g.p[1] = g.high
      g.p[1] += some(g.level - this.low([, , g, { p: add(g.p, rotate(g.q, toe)), q: mul(g.turn, g.toes) }], g.s), .004 * swell(k))
    }
    /** A lying foot turned by q: rolled over the floor, its lowest point as high as between the two poses. */
    const roll = (g, q) => { g.q = q; g.p[1] += g.low - this.low([, , g, { p: add(g.p, rotate(q, rest[g.s + 'Toes'])), q: mul(q, B[g.s + 'Toes'] || STILL) }], g.s, false, .03 * swell(k)) }
    const L = SIDES.map(s => {
      const kind = w.feet[s], a = this.limb(from, s), b = this.limb(wish, s), c = this.limb(pose, s), on = f => f(a) + (f(b) - f(a)) * k, at = lerp(a[2].p, b[2].p, k), g = { s, kind, a, b, c, at, long: tall(c), p: kind ? at : c[2].p, q: c[2].q, low: on(l => this.low(l, s)) }; g.level = Math.min(this.floor, g.low)
      if (kind) { g.short = Math.min(this.short, on(tall)); g.knee = Math.min(this.floor, on(l => this.low(l, s, true))) }
      if (kind === 1) roll(g, slerp(a[2].q, b[2].q, w.rolls[s] > 0 ? k * k : w.rolls[s] < 0 ? k * (2 - k) : k)) // out of standing slowly at first, or the knee would jerk
      if (kind < 2) return g
      const [begin, part, high, up] = w.step[s], u = ease((t - begin) / part), room = clamp(2 * (g.long - this.short) / (this.long - this.short), 0, 1), swing = room * swell(u) // a leg that is bent far does not lift its foot
      g.turn = slerp(a[2].q, b[2].q, k); g.toes = B[s + 'Toes'] || STILL; g.roll = up * swing; g.ball = lerp(a[3].p, b[3].p, u); g.ball[1] = lerp(a[3].p, b[3].p, k)[1]
      at[1] = sub(g.ball, rotate(mul(g.turn, around(SIDE, g.roll)), rest[s + 'Toes']))[1]; g.high = at[1] + high * swing * swell(u); stand(g, 0); return g
    }), on = L.filter(g => g.kind), up = (g, l, p) => { const d = sub(add(g.c[0].p, push), p); return Math.sqrt(Math.max(0, l * l - d[0] ** 2 - d[2] ** 2)) - d[1] } // how far the hips have to go up for a leg as long as l
    const { part } = w, base = pose.hips, soft = 16 * swell(k), [h, i] = L.map(g => g.c[0].p), side = unit([h[0] - i[0], 0, h[2] - i[2]])
    /** The hips go over the feet on the floor, as high as legs carry them that are bent like between the two poses. */
    const carry = () => {
      if (on.length) { push = on.reduce((v, g) => add(v, sub(g.at, g.c[2].p)), NONE).map((v, i) => i === 1 ? 0 : v / on.length); push = sub(push, side.map(x => x * dot(push, side))); const [x, y = x] = on.map(g => up(g, g.long, g.at)); push[1] = Math.max(x, y) - some(Math.abs(x - y), w.soft * swell(k)) }
      push = add(push, [0, swells(w.lift.hips, k) - swells(w.lift.sink, k), 0]); pose.hips = add(base, push)
    }
    /** Degrees by which a joint is beyond its limits. */
    const beyond = (g, n) => { g[n] ||= this.room(g.s + n, from, wish); return this.joints.read(pose, g.s + n).map((v, i) => some(g[n][i][0] - v, soft) - some(v - g[n][i][1], soft)) }
    const within = (g, n = 'Foot') => { const d = beyond(g, n), l = length(d); if (l < .01) return false; this.joints.write(pose, g.s + n, add(this.joints.read(pose, g.s + n), d)); if (n !== 'Foot') w.strain = Math.max(w.strain, l); return true }
    for (const g of L) { const f = g.s === 'left' ? 1 : -1, much = part ? swell(k, part.at) : 0; g.apart = much ? -f * part.knees * much : 0; const by = much && g.kind < 2 && part[g.s]; g.round = by ? [f * by[0] * much, by[1] * much, by[2] * much] : NONE }
    for (let i = 0; i < 4; i++) { carry(); let more = false; for (const g of on) if (g.kind < 2) { this.reach(pose, g.s, add(g.at, g.round), g.q, g.apart, false); if (within(g)) { roll(g, this.limb(pose, g.s)[2].q); g.apart = 0; more = true } } if (!more) break } // a lying foot rolls no further than its ankle lets it
    for (const g of L) {
      const { s, kind, round } = g; if (round !== NONE) g.p = add(g.p, round)
      if (!kind) { // a leg in the air swings, it does not stretch
        const hip = add(g.c[0].p, push), d = add(add(round === NONE ? sub(g.c[2].p, g.c[0].p) : lerp(sub(g.a[2].p, g.a[0].p), sub(g.b[2].p, g.b[0].p), k), round), [0, swells(w.lift[s], k), 0]), l = length(d), e = .05 * swell(k), m = l - some(l - Math.max(g.long, .97 * this.long), e) + some(Math.min(g.long, this.short) - l, e); g.p = add(hip, d.map(x => x * m / l))
      } else if (need) { need.hips.push([k, up(g, g.short, g.p)]); need.sink.push([k, -up(g, Math.max(w.steps || w.part ? 0 : g.long, this.long - .01 * swell(k)), g.p)]) }
      if (kind || w.lift[s].length || g.apart || round !== NONE) for (let i = 0, more = 0; i < 3; i++) {
        this.reach(pose, s, g.p, g.q, g.apart, kind > 1); g.apart = 0; if (kind < 2) { if (!kind) { within(g, 'UpperLeg'); within(g) } break }
        const d = beyond(g, 'Foot')[0]; if (d < .01) break; stand(g, more += d) // an ankle at its end: the heel comes up
      }
      // Keep solved hip, knee and ankle within the range of their end poses
      // and the rig, with a one-degree rolloff that vanishes at the endpoints.
      for (const joint of ['UpperLeg', 'LowerLeg', 'Foot']) {
        const bone = s + joint, v = this.joints.read(pose, bone)
        const bounds = g[joint] || this.room(bone, from, wish)
        const d = bounds.map(([lo, hi], i) => {
          const e = Math.min((hi - lo) / 2, swell(k))
          return some(lo-v[i], e) - some(v[i]-hi, e)
        })
        if (d.some(Math.abs)) this.joints.write(pose, bone, add(v, d))
      }
      if (kind < 2 && need) { const l = this.limb(pose, s); if (kind) need.hips.push([k, g.knee - this.low(l, s, true)]); else need[s].push([k, g.level - this.low(l, s)]) }
    }
    need?.sink.push([k, Math.min(pose.hips[1] - Math.max(...[from, wish].map(p => (p.hips || NONE)[1])) - .03, ...on.map(g => -up(g, g.short, g.p)))]) // they hardly rise above both poses, but knees need their room
  }
  /** Bends hip and knee so that the ankle comes to p; the knee goes with the toes and by some degrees more. q = turn of the foot in the world; a standing foot keeps it. */
  reach(pose, s, p, q, apart = 0, stands = true) {
    const [n, m, o] = LEG.map(x => s + x), { rest } = this.rig, b = pose.bones, [thigh] = this.limb(pose, s), h = this.hinge[s], shin = b[m] || STILL, A = rest[m], C = rotate(shin, rest[o]), T = sub(p, thigh.p)
    const flat = v => sub(v, h.map(x => x * dot(h, v))), a = flat(A), c = flat(C), x = dot(a, c), y = dot(a, cross(h, c)), want = ((dot(T, T) - dot(A, A) - dot(C, C)) / 2 - dot(A, h) * dot(C, h)) / Math.hypot(x, y)
    b[m] = mul(around(h, DEG * (Math.atan2(y, x) + Math.acos(clamp(want, -1, 1)))), shin); let Q = mul(between(rotate(thigh.q, add(A, rotate(b[m], rest[o]))), T), thigh.q)
    if (!stands) q = mul(around(T, apart), q); Q = mul(around(T, turned(mul(q, undo(mul(mul(Q, b[m]), b[o] || STILL))), T) + (stands ? apart : 0)), Q); b[n] = mul(undo(b.hips || STILL), Q); b[o] = mul(undo(mul(Q, b[m])), q)
  }

  // ---------------------------------------------------------------- free on the way
  /** Legs that would run into each other: the knees go apart, one foot steps over the other one, or one goes round in front and the other one behind; as little as it needs. */
  *part(w, S, may, spent) {
    const legs = p => ({ hips: p.hips, bones: Object.fromEntries(Object.entries(p.bones || {}).filter(([n]) => this.lower.at[n])) }), names = SIDES.flatMap(s => LEG.slice(0, 3).map(n => s + n)), all = S.map(m => ({ ...m, from: legs(m.from), wish: legs(m.wish), room: names.map(n => this.room(n, m.from, m.wish)) }))
    const deep = m => { w.strain = 0; const p = this.mix(w, m.from, m.wish, m.t); return Math.max(.001 * (w.strain - 12), this.joints.touch.legs(this.lower.place(this.lower.solve(p))) - may, .001 * (Math.max(...names.map((n, j) => Math.max(...this.joints.read(p, n).map((v, i) => Math.max(m.room[j][i][0] - v, v - m.room[j][i][1]))))) - 2)) } // more than two degrees beyond the limits count like metres in something
    const L = all.filter((_, i) => i % 2), rest = all.filter((_, i) => i % 2 === 0); for (const m of L) { m.deep = deep(m); if (spent(.14)) yield } L.sort((x, y) => y.deep - x.deep)
    let best = [L[0].deep, null]; search: for (const at of [.5, .65, .35]) for (let d = .035; d < .15 && (at === .5 || best[0] < .03); d += .035) for (const way of [{ knees: 340 * d }, ...SIDES.flatMap((s, i) => [{ [s]: [d, d, d] }, { [s]: [d, 0, d] }, { [s]: [d, 0, d], [SIDES[1 - i]]: [d, 0, -d] }])]) { // metres outwards, up and to the front
      w.part = { knees: 0, ...way, at }; let x = 0; for (const m of L) { x = Math.max(x, deep(m)); if (spent(.14)) yield; if (x > best[0]) { L.unshift(...L.splice(L.indexOf(m), 1)); break } } // the next one is likely to fail there too
      if (x <= 0) for (const m of rest) { x = deep(m); if (spent(.14)) yield; if (x > 0) { L.unshift(m); break } } // feet are quick: what seems free has to be so between the moments as well
      if (x < best[0]) best = [x, w.part]; if (x <= 0) break search
    }
    w.part = best[1]; return best[0]
  }
  /** Finds how the arms swing aside, so that no part of them stands deeper in something than at both ends; says how deep one still does. */
  *free(w, S, L, ends, closer, spent, arms) {
    const { touch } = this.joints, what = i => touch.arms.left[i][0]
    const set = m => { m.at = m.plain; for (const s of SIDES) if (w.arms.some(x => x[0] === s)) m.at = { ...m.at, ...this.moved(m, s, swing(w.arms, s, m.k)) }; m.deep = SIDES.map(s => touch.arm(m.at, s)) }
    let best = null; for (const m of L) { set(m); if (spent(.06)) yield }
    // The dressed lap supports the palm after the leg, skirt and cuff
    // have moved. A detour around the coarse leg spheres here would
    // pull a supported hand away before it could load the actual cloth.
    const supported=ends.some(m=>m.pose.clothContact)
    const own=SIDES.map(s=>{
      const [x,y]=ends.map(m=>touch.arm(m.plain,s))
      return x.map((d,i)=>supported&&what(i)===3 ? Infinity : Math.max(d,y[i])+.003)
    })
    if(!L.some(m=>m.deep.some((x,j)=>x.some((d,i)=>d>own[j][i]))))return
    for (const first of [arms, SIDES.map(s => [s, HANG, 70, .5])]) {
      const may = own.map(x => [...x]), past = [], no = []; w.arms = first; if (first.length) for (const m of L) { set(m); if (spent(.1)) yield }
      for (let n = 0; n < 12; n++) {
        let top = [0]; for (const m of L) { m.over = m.deep.map((x, j) => x.map((d, i) => d - may[j][i])); m.over.forEach((x, j) => x.forEach((d, i) => { if (d > top[0]) top = [d, m, j, i] })) }
        if (!top[0]) { const l = yield* closer([ends[0], ...L, ends[1]], 'at', 1), more = l.length > L.length; L = l; if (!more) break; for (const m of L) if (!m.deep) { set(m); if (spent(.1)) yield } continue }
        const [, worst, j, i] = top, g = what(i), bad = m => m?.over[j].some((d, i) => d > 0 && what(i) === g), at = L.indexOf(worst); let x = at, y = at + 1, f = null, good = 0; while (bad(L[x - 1])) x--; while (bad(L[y])) y++
        const stretch = L.slice(x, y), order = stretch.toSorted((x, y) => Math.max(...y.over[j]) - Math.max(...x.over[j])); for (const m of L) m.most = m.over.map((x, j) => { const now = [0, 0, 0, 0]; x.forEach((d, i) => { if (d > now[what(i)]) now[what(i)] = d }); if (stretch.includes(m)) now[g] = 0; return may[j].map((d, i) => d + now[what(i)]) }) // nothing else gets worse
        const hit = (m, s, dir, d) => { const j = SIDES.indexOf(s); let i = 0; m.over[j].forEach((d, k) => { if (what(k) === g && !(d <= m.over[j][i] && what(i) === g)) i = k }); w.work += .045; return touch.hit(m.at, s, this.moved(m, s, more(swing(w.arms, s, m.k), dir, d)), m.most[j], i) }, ok = (...x) => hit(...x) < 0
        const guess = TRY.findIndex(d => d * .004 > top[0]), last = w.arms.at(-1)?.[1], dirs = (g === 2 ? SIDES : [SIDES[j]]).flatMap(s => GIVE.map(dir => ({ s, dir }))).filter(c => !no.some(x => x[1] === c.s && x[2] === c.dir && x[3] === g)).sort((x, y) => (y.dir === last) - (x.dir === last)) // what helped one arm mostly helps the other one
        search: for (let l = guess; l < TRY.length; l++) for (const c of dirs) {
          if (spent(0)) yield; if (c.known || !ok(worst, c.s, c.dir, TRY[l])) continue; c.known = true; let e = l; while (l === guess && e && ok(worst, c.s, c.dir, TRY[e - 1])) e--
          const { s, dir } = c, need = [[worst.k, TRY[e]]], most = f?.cost ?? 1e9; let cost = 0, p
          for (const m of [...order, ...order]) { const v = swells(plan(need, 1, 2, .08), m.k); if (v > 1 && ok(m, s, dir, v)) continue; const e = TRY.find(e => e > v && ok(m, s, dir, e)); if (e) need.push([m.k, e]); else if ((cost += 50) > most) break }
          p = plan(need, 1, 2, .08).map(([a, m]) => [s, dir, Math.min(a, 60), m]); let v; const much = m => p.reduce((v, x) => v + x[2] * swell(m.k, x[3]), 0); cost += Math.max(...L.map(much)); for (const m of L) { if (cost > most) break; v = much(m); const h = v > .5 ? hit(m, s, dir, v) : -1; if (h >= 0) cost += what(h) === 2 && g !== 2 ? 8 : 50 }
          if (cost < most) f = { p, cost, c }; if (f.cost <= 1.5 * TRY[l] || f.cost < 50 && ++good > 2) break search
        }
        if (f?.cost <= (first === arms ? 100 : 200)) { past.push([w.arms, f.c.s, f.c.dir, g]); w.arms = [...w.arms, ...f.p] }
        else if (first === arms) break // nothing helps
        else if (past.length) { no.push(past.pop()); w.arms = no.at(-1)[0] } // one step back, and not there again
        else for (const l of g === 2 ? may : [may[j]]) l.forEach((_, k) => { if (what(k) === g) l[k] = 1 })
        for (const m of L) { set(m); if (spent(.1)) yield }
      }
      const left = Math.max(0, ...L.flatMap(m => m.deep.flatMap((x, j) => x.map((d, i) => d - own[j][i])))), far = Math.max(...L.flatMap(m => SIDES.map(s => length(swing(w.arms, s, m.k).slice(0, 4))))), bad = Math.max(left, .004) + .0001 * far; if (!(best?.bad <= bad)) best = { left, bad, arms: w.arms }; if (left < .004 && far < 45) break // ten degrees more count like a millimetre
    }
    w.arms = best.arms; for (const m of S) for (const s of SIDES) if (w.arms.some(x => x[0] === s)) this.aside(m.pose, s, swing(w.arms, s, m.k)); return best.left
  }
  /** Where the bones of one arm stand at a moment when it swings by v: much quicker than the whole figure. */
  moved({ pose: { bones: B }, plain: at }, s, v) {
    const { rest } = this.rig, u = s + 'UpperArm', l = s + 'LowerArm', h = s + 'Shoulder', b = { [h]: B[h] || STILL, [u]: B[u] || STILL, [l]: B[l] || STILL }, out = {}; this.aside({ bones: b }, s, v)
    const c = mul(mul(at[h].q, undo(B[h] || STILL)), b[h]), U = mul(c, b[u]), F = mul(U, b[l]), A = add(at[h].p, rotate(c, rest[u])), E = add(A, rotate(U, rest[l])), q = mul(U, undo(at[u].q)), r = mul(F, undo(at[l].q)), p = mul(c, undo(at[h].q))
    for (const [n, upper, k] of this.pieces[s]) { const [from, to, was, now] = upper ? [p, q, at[u].p, A] : [q, r, at[l].p, E], t = k < 1 ? slerp(from, to, k) : to; out[n] = { q: mul(t, at[n].q), p: add(now, rotate(t, sub(at[n].p, was))) } }
    return out
  }
}
