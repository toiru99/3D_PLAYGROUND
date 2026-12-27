import {phonemes} from '../model/body/web/faceShapes.js'
const clamp=x=>Math.max(0,Math.min(1,x))
const glide=x=>{x=clamp(x);return x*x*(3-2*x)}
const groups={
  aa:'あかがさざただなはばぱまやらわぁゃゎ',ih:'いきぎしじちぢにひびぴみりゐぃ',ou:'うくぐすずつづぬふぶぷむゆるぅゅゔ',
  ee:'えけげせぜてでねへべぺめれゑぇ',oh:'おこごそぞとどのほぼぽもよろをぉょ'
}
const table=Object.fromEntries(Object.entries(groups).flatMap(([v,chars])=>[...chars].map(c=>[c,v])))
function morae(s){
  const ms=[]
  for(const c of s.normalize('NFC')){
    const k=c>='ァ'&&c<='ヶ'?String.fromCharCode(c.charCodeAt(0)-96):c
    const prev=ms.at(-1)
    if(prev&&/[ぁぃぅぇぉゃゅょゎ]/.test(k)){prev.v=table[k];prev.c+=c;continue}
    const v=table[k]??(k==='ー'&&prev?prev.v:/[一-龯]/.test(k)?'aa':'rest')
    const dt=/[\sっ]/u.test(k)?.075:/[?!…。！？.]/u.test(k)?.29:/[，,、]/u.test(k)?.158:/[一-龯]/.test(k)?.212:.127
    ms.push({c,v,dt,weight:/[一-龯]/.test(k)?.50:.83})
  }
  return ms
}
// Approximate mora timing uses Japanese only. Timed phonemes from a synthesizer
// outrank kana, which in turn outranks a best effort reading of raw text.
export function score(spec,audio){
  const ms=morae(spec.kana??spec.ja),parts=ms.map(m=>m.c),rows=[]
  let cursor=0
  for(const {dt,v,weight} of ms){
    rows.push({t:cursor,v,weight})
    cursor+=dt/(spec.rate??1)
  }
  const explicitEnd=spec.visemes?.at(-1)?.t??0
  const approx=Math.min(60,Math.max(.3,cursor+.09,explicitEnd+.12))
  const duration=spec.duration??audio?.duration??approx
  const intro=audio?.intro??0,outro=audio?.outro??0
  const scale=Math.max(.01,duration-intro-outro)/(cursor+.09)
  for(const row of rows)row.t=intro+row.t*scale
  return {duration,delay:spec.delay??0,parts,rows,keys:spec.visemes??rows,envelope:audio?.envelope}
}
export function syllable(track,t){
  const {keys,duration,rows,parts}=track
  const weights=Object.fromEntries(phonemes.map(k=>[k,0]))
  if(t<0||t>=duration)return {weights,shown:t<0?'':parts.join(''),v:'rest',progress:t<0?0:1}
  let n=0
  while(n<rows.length&&rows[n].t<=t)n++
  const shown=parts.slice(0,n).join('')
  let i=-1
  while(i<keys.length-1&&keys[i+1].t<=t)i++
  const a=keys[i]??{v:'rest',t:0},b=keys[i+1]??{v:'rest',t:duration}
  const p=glide((t-a.t)/Math.max(.001,b.t-a.t)),w=glide((p-.42)/.58)
  const sample=track.envelope?.[Math.floor(t/duration*track.envelope.length)]??1
  const envelope=sample*glide(t/.055)*glide((duration-t)/.065)*(.78+.22*Math.sin(p*Math.PI))
  if(a.v!=='rest')weights[a.v]+=envelope*(1-w)*(a.weight??.87)
  if(b.v!=='rest')weights[b.v]+=envelope*w*(b.weight??.87)
  return {weights,shown,v:w>.5?b.v:a.v,progress:t/duration}
}
