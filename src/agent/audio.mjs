import {score} from './speech.mjs'

// Use only an installed Japanese voice. No text leaves the browser for TTS.
// Speech is optional. The captions and phoneme track always work without it.
export class Voice {
  constructor(onStatus){
    this.onStatus=onStatus
    this.enabled=false
    this.failed=new Set()
    this.state='off'
    this.synth=globalThis.speechSynthesis
    this.synth?.getVoices()
  }
  available(){
    return this.synth?.getVoices().filter(v=>v.localService&&/^ja([-_]|$)/i.test(v.lang))??[]
  }
  status(key,details){this.state=key;this.onStatus?.(key,details)}
  get(){return null}
  needs(){return false}
  async load(){}
  cancelLoads(){}
  unlock(){if(this.enabled)this.synth?.resume()}
  start(spec,elapsed=0){
    this.stop()
    if(!this.enabled||!spec?.ja)return
    const voice=this.available()[0]
    if(!voice){this.status('unavailable');return}
    const duration=score(spec).duration
    const fraction=Math.min(1,Math.max(0,elapsed/duration))
    const chars=Array.from(spec.ja)
    const part=chars.slice(Math.floor(chars.length*fraction)).join('')
    if(!part)return
    const u=new SpeechSynthesisUtterance(part)
    u.voice=voice;u.lang=voice.lang
    u.rate=spec.rate??1;u.pitch=1.07*(spec.pitch??1);u.volume=spec.volume??1
    this.current=u;this.duration=duration;this.offset=elapsed;this.since=null
    const finish=state=>{
      if(this.current!==u)return
      clearTimeout(this.timer)
      this.current=null;this.status(state)
    }
    u.onstart=()=>{if(this.current===u)this.since=performance.now()}
    u.onend=()=>finish('ready')
    u.onerror=()=>finish('unavailable')
    this.timer=setTimeout(()=>{if(this.current===u){finish('unavailable');this.synth.cancel()}},Math.max(4500,duration*2350+1600))
    this.status('playing')
    try{this.synth.speak(u)}catch{finish('unavailable')}
  }
  elapsed(){
    if(!this.current)return this.duration??0
    if(this.since===null)return this.offset
    return Math.min(this.duration-.002,this.offset+(performance.now()-this.since)/1000)
  }
  stop(){
    clearTimeout(this.timer)
    if(this.current){
      this.current=null
      this.synth?.cancel()
      this.status(this.enabled?'ready':'off')
    }
  }
}
