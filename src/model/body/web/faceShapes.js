// Character controls. Blink, phonemes and eye rotations remain independent
// of emotion. All channels default to zero, including old timeline keys.
export const phonemes=['aa','ih','ou','ee','oh']
export const moods={happy:'활짝 웃음',shy:'수줍음',surprised:'놀람',sad:'울먹임',angry:'부루퉁',relaxed:'편안함',sleepy:'졸림',smile:'미소'}
export const paired=['Left','Right']
export const presets=[
  ['neutral','기본',{}],
  ['happy','활짝 웃음',{happy:1}],
  ['shy','수줍음',{shy:1}],
  ['surprised','놀람',{surprised:1}],
  ['sad','울먹임',{sad:1}],
  ['angry','부루퉁',{angry:1}],
  ['relaxed','눈웃음',{relaxed:1,blinkLeft:1,blinkRight:1}],
  ['sleepy','졸림',{sleepy:1}],
  ['smile','미소',{smile:1}],
  ['bright','반가움',{smile:.77,happy:.06,aa:.76,browLiftLeft:.22,browLiftRight:.22,eyeWideLeft:.19,eyeWideRight:.19}],
  ['winkL','왼쪽 윙크',{smile:.72,happy:.23,blinkLeft:1,browLiftRight:.37,browTiltLeft:.28}],
  ['winkR','오른쪽 윙크',{smile:.72,happy:.23,blinkRight:1,browLiftLeft:.37,browTiltRight:.28}]
]
export const meterGroups=[
  ['눈꺼풀', {blinkLeft:'왼눈 감기',blinkRight:'오른눈 감기',eyeWideLeft:'왼쪽 눈매',eyeWideRight:'오른쪽 눈매'}],
  ['눈썹',{browLiftLeft:'왼쪽 높이',browLiftRight:'오른쪽 높이',browTiltLeft:'왼쪽 기울기',browTiltRight:'오른쪽 기울기',browBend:'눈썹 곡선',browIn:'미간 좁히기'}],
  ['눈동자',{irisSize:'홍채 크기',pupilSize:'동공 크기',gleam:'안광 밝기'}],
  ['입과 볼',{lipCurve:'입꼬리',cheeks:'볼 홍조',aa:'아',ih:'이',ou:'우',ee:'에',oh:'오'}]
]
export const meters=Object.assign({},...meterGroups.map(([k,v])=>v))
export const channels={...meters,...moods,lookX:'좌우',lookY:'상하',focus:'초점 모으기',lookOverride:'시선 지정'}
export const signed=k=>/^(lookX|lookY|browLift|browTilt|browBend|eyeWide|irisSize|pupilSize|gleam|lipCurve|cheeks)/.test(k)
export const cap=(v,min=0,max=1)=>Math.max(min,Math.min(max,v))
function normalize(a,keys){
  let t=0
  for(const k of keys)t+=a[k]
  if(t>1)for(const k of keys)a[k]/=t
}
export function expression(e) {
  if(!e)return
  const a={}
  for(const k in channels)a[k]=cap(Number.isFinite(e[k])?e[k]:0,signed(k)?-1:0)
  normalize(a,phonemes);normalize(a,Object.keys(moods))
  return a
}
export function mixFace(a,b,t){
  if(!a&&!b)return
  const x=expression(a||{}),y=expression(b||{})
  for(const k in channels)x[k]+=t*(y[k]-x[k])
  return x
}

// Relative displacements in mm, derived from the expressions on sheet 08.
// The neutral shape is taken from 01. The two sides can be edited freely.
export function resolveFace(input){
  const e=expression(input||{})
  const {happy:h,shy:j,surprised:s,sad:d,angry:a,relaxed:r,sleepy:t,smile:m}=e
  const left=1-phonemes.reduce((v,k)=>v+e[k],0)
  const vowels={
    aa:e.aa+left*(.255*h+.099*s),
    ih:e.ih+left*(.17*m+.093*d+.085*h),
    ou:e.ou,
    ee:e.ee+left*(.635*h+.286*m),
    oh:e.oh+left*.89*s
  }
  const browIn=cap(e.browIn+.92*a+.86*d)*5.6
  const curve=cap(1.04*h+1.65*j-.98*s-7.28*d-5.33*a+1.58*r+.37*m+7.3*e.lipCurve,-11,7)
  const pinch=cap(a*(.84+.16*left))
  const flush=cap(.29*h+.92*j+.39*d+.18*a+.09*m+.98*e.cheeks,-1,1)
  const iris=cap(1-.18*s+.045*d+.024*h+.125*e.irisSize,.71,1.15)
  const pupil=cap(1-.16*s+.18*d+.08*j-.06*a+.42*e.pupilSize,.49,1.59)
  const glint=cap((1+.08*d+.05*h-.26*a-.16*t)*(1+e.gleam),0,1.6)
  const sides=paired.map((suffix,i)=>{
    const lr=i?1:-1
    const normal=suffix==='Left'?e.blinkLeft:e.blinkRight
    const narrow=cap(.14*h+.252*j+.166*d+.155*a+.04*r+.486*t+.038*m-.31*e['eyeWide'+suffix],0,.71)
    const blink=1-(1-normal)*(1-narrow)
    const lift=cap(2.68*h-5.95*j+6.3*s-3.71*d-3.82*a+1.2*r-3.3*t+1.45*m+9.7*e['browLift'+suffix]+lr*(j*.67+d*.37),-17,13)
    const tilt=cap(1.11*h+4.15*j+1.21*s+11.3*d-20.33*a-.8*r+1.8*t+1.01*m+9.2*e['browTilt'+suffix],-21.1,11.7)
    const arch=cap(1.03*h-4.56*d-5.15*a+2.45*s+.67*r+4.3*e.browBend,-5.5,6)
    const top=cap(4.5*s-2.54*a+5.25*e['eyeWide'+suffix]-.72*t,-4.3,6.1)
    const bottom=cap(5.5*h+4.62*j-1.76*s+2.96*d+1.4*a+.98*r+.58*t+1.96*m-1.49*e['eyeWide'+suffix],-2.1,7.55)
    const slant=cap(8.32*a-4.18*d+1.53*j+.68*h,-4.45,8.5)
    return {blink,normal,lift,tilt,arch,inset:browIn,top,bottom,slant,smiling:cap(h+.72*m+.67*r+.55*j),optics:{iris,pupil,glint,blink}}
  })
  return {sides,vowels,curve,pinch,flush,tear:d,gaze:[e.lookX,e.lookY,e.focus,e.lookOverride]}
}
