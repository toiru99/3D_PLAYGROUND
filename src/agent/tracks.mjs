// Additive gestures in the live skeleton's upper body. They keep the
// underlying support, seated leg pose, grip and head target. Each channel
// has its own attack, release and timing instead of one whole-body tween.
const clamp=t=>Math.max(0,Math.min(1,t))
const ease=t=>{t=clamp(t);return t*t*t*(10+t*(6*t-15))}
export const acts={
  yes_nod:['고개 두 번 끄덕이기','head',1.41],
  no_shake:['고개 좌우로 젓기','head',1.52],
  bow_greeting:['공손하게 숙여 인사하기','upper',2.45],
  double_wave:['두 손 같이 흔들어 인사','arms',3.52],
  clap:['양손으로 세 번 박수','arms',2.83],
  beckon:['손가락 오므려 이리 오라는 손짓','rightArm',2.74],
  stretch:['두 팔 위로 쭉 기지개','upper',4.11],
  encourage:['양 주먹을 들썩이며 응원','arms',2.94],
  shrug:['두 손바닥 보이며 어깨 으쓱','upper',2.69]
}
const fps=60
const channel=(x,keys)=>{
  let [t,a]=keys[0]
  for(let i=1;i<keys.length;i++){
    const [n,b]=keys[i]
    if(x<n)return a+(b-a)*ease((x-t)/(n-t))
    t=n;a=b
  }
  return a
}
const envelope=(t,a,b,c,d)=>ease((t-a)/(b-a))*ease((d-t)/(d-c))
function sample(k,t){
  switch(k){
    case 'yes_nod':return {
      pitch:channel(t,[[0,0],[.12,-3],[.39,15],[.68,1],[.93,10.5],[1.22,-.7],[1.41,0]]),
      lean:channel(t,[[0,0],[.46,2.2],[.75,.2],[.99,1.3],[1.41,0]])}
    case 'no_shake':return {
      yaw:channel(t,[[0,0],[.26,16],[.61,-19],[.93,13],[1.24,-7],[1.52,0]]),
      roll:channel(t,[[0,0],[.35,-3],[.73,3.5],[1.03,-2],[1.52,0]]),pitch:3*envelope(t,0,.5,.93,1.52)}
    case 'bow_greeting':return {
      lean:25*envelope(t,.09,.94,1.36,2.38),
      pitch:10*envelope(t,0,.75,1.4,2.45),
      settle:envelope(t,.02,.76,1.69,2.45)}
    case 'double_wave':return {
      right:envelope(t,0,.87,2.61,3.47),left:envelope(t,.12,.99,2.5,3.52),
      a:clamp((t-.13)/2.95),b:clamp((t-.29)/2.85)}
    case 'clap':return {
      weight:envelope(t,0,.68,2.09,2.83),
      close:channel(t,[[0,0],[.68,0],[.94,1],[1.03,1],[1.23,.095],[1.45,1],[1.54,1],[1.71,.17],[1.93,1],[2.032,1],[2.25,.25],[2.83,0]])}
    case 'beckon':return {
      weight:envelope(t,0,.65,2.1,2.74),
      curl:channel(t,[[0,0],[.59,.04],[.95,.82],[1.31,.025],[1.64,.73],[2.06,.04],[2.74,0]])}
    case 'stretch':return {
      left:envelope(t,0,1.34,2.62,4.11),right:envelope(t,.13,1.46,2.49,4.01),
      reach:envelope(t,.31,1.7,2.38,3.76),
      tilt:channel(t,[[0,0],[1.46,-3],[2.4,4],[4.11,0]])}
    case 'encourage':return {
      weight:envelope(t,0,.78,2.11,2.94),
      pump:channel(t,[[0,0],[.6,0],[.96,1],[1.32,-.2],[1.62,.83],[1.98,-.08],[2.94,0]])}
    case 'shrug':return {
      weight:envelope(t,0,.83,1.83,2.69),
      roll:envelope(t,.21,1.19,1.72,2.66),lift:envelope(t,.25,.92,1.62,2.3)}
  }
}
export const localTracks=Object.fromEntries(Object.entries(acts).map(([k,[label,region,T]])=>{
  const count=Math.round(fps*T)
  return [k,{procedural:k,label,region,fps,frames:Array.from({length:count+1},(_,i)=>sample(k,i/count*T))}]
}))
export function trackDuration(clip){return (clip.frames.length-1)/clip.fps}
