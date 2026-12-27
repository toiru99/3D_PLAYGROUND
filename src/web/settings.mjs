import {openRouter,requestKey} from './openrouter.mjs'
import {chatGPT} from './chatgpt.mjs'
import {problem} from './decision.mjs'

const errors={
  offline:'대화 모델을 연결해 주세요.',
  insecure:'HTTPS 또는 localhost에서 열고 다시 연결해 주세요.',
  auth:'인증하지 못했어요. 로그인이나 키를 확인하고 다시 연결해 주세요.',
  network:'서비스에 연결할 수 없어요. 네트워크를 확인해 주세요.',
  access:'이 계정에서 선택한 모델에 접근할 수 없어요.',
  credits:'OpenRouter 잔액이나 키 한도를 확인해 주세요.',
  no_model:'시각 입력과 행동 응답을 지원하는 모델을 찾지 못했어요.',
  timeout:'응답을 기다리다 멈췄어요. 잠시 후 다시 시도해 주세요.',
  size:'입력이나 응답이 너무 길어요. 짧게 나누거나 다른 모델을 골라 주세요.',
  rate:'요청 한도에 도달했어요. 잠시 쉬었다가 다시 시도해 주세요.',
  model_busy:'모델이 바빠요. 잠시 뒤 다시 시도해 주세요.',
  format:'모카의 대사와 동작을 해석하지 못했어요. 모델을 바꾸거나 다시 시도해 주세요.',
  request:'모델이 사진이나 행동 형식을 받아들이지 못했어요. 다른 모델로 바꿔 보세요.',
  provider:'모델이 응답을 완료하지 못했어요. 연결 설정을 확인해 주세요.',
  connector:'연결기를 먼저 실행한 뒤 다시 눌러 주세요.',
  origin:'연결기를 아래 주소에 맞게 다시 실행해 주세요.',
  cli:'최신 Codex CLI를 설치하고 연결기를 다시 켜 주세요.',
  isolation:'이 버전의 Codex CLI에서 격리 모드를 확인할 수 없어요. 업데이트 후 다시 시도해 주세요.',
  pair:'연결기 창을 닫았거나 연결 시간이 지났어요. 다시 연결해 주세요.',
  popup:'연결 창이 차단됐어요. 이 사이트의 팝업을 허용해 주세요.',
  canceled:'연결이 취소됐어요.',
  busy:'다른 요청을 처리하고 있어요. 실행 중인 다른 연결 창을 확인해 주세요.'
}
export function connections({$,message,closeMenus,showMoves,stop}){
  const dialog=$('connect'),model=$('model'),status=$('connectState'),secret=$('secret')
  const tabs=Array.from(document.querySelectorAll('[data-via]'))
  $('command').textContent='node moka-connect.mjs'+(location.protocol==='https:'?' --origin='+location.origin:'')
  let via='chatgpt',current=null,waiting=null
  const note=s=>{status.textContent=s;status.hidden=!s}
  const open=()=>{
    closeMenus()
    if(!dialog.open)dialog.showModal()
    dialog.querySelector('.scroll').scrollTop=0
  }
  const render=()=>{
    const c=current
    $('settings').classList.toggle('connected',!!c)
    for(const tab of tabs){
      const active=via===tab.dataset.via
      tab.setAttribute('aria-pressed',String(active))
      tab.disabled=!!waiting||!!c
      $(tab.dataset.via).hidden=!!c||!active
    }
    for(const b of [$('authorize'),$('login'),secret,$('keyForm').querySelector('button')])b.disabled=!!waiting
    $('connected').hidden=!c
    $('offline').hidden=!!c||!!waiting
    if(!c){
      model.replaceChildren();$('jev').checked=false
      return
    }
    $('fastOption').hidden=!c.jev
    $('keys').hidden=via!=='openrouter'
    $('disconnect').textContent=via==='openrouter'?'이 탭에서 키 지우기':'연결기에서 로그아웃'
    $('jev').checked=!!c.fast
    const options=c.models.map(m=>new Option(m.label,m.id))
    model.replaceChildren(...options)
    model.value=c.model
    price()
  }
  function price(){
    const item=current?.models.find(m=>m.id===model.value)
    const ok=Number.isFinite(item?.prompt)&&Number.isFinite(item?.completion)
    $('cost').hidden=!ok
    const fee=n=>'$'+Number((n*1e6).toFixed(4)).toLocaleString('en-US',{maximumFractionDigits:4})
    $('cost').textContent=ok?'100만 토큰당 입력 '+fee(item.prompt)+' · 출력 '+fee(item.completion):''
  }
  function leave(logout=false){
    waiting?.abort();waiting=null
    const c=current
    current=null
    if(c)stop()
    secret.value=''
    render()
    return c?.disconnect(logout)
  }
  async function connect(typedKey){
    if(waiting||current)return
    const ctl=waiting=new AbortController()
    const {signal}=ctl
    render()
    note(via==='chatgpt'?'이 컴퓨터에서 열리는 창을 확인해 주세요.':typedKey?'사용할 수 있는 모델을 확인 중이에요.':'새 창에서 키를 승인해 주세요.')
    let connected
    try{
      connected=via==='chatgpt'?await chatGPT(signal,()=>{
        if(connected&&connected===current){leave();message(errors.pair)}
      }):await openRouter(typedKey||await requestKey(signal),signal,{
        fastUnavailable(){
          $('jev').checked=false
          message('Jev 응답을 받지 못해 대화 모델이 행동도 판단해요.')
        }
      })
      if(ctl!==waiting||signal.aborted){connected.disconnect();return}
      current=connected
      note('연결됐어요. 사용할 모델을 골라 주세요.')
      $('useKey').open=false
    }catch(e){
      if(ctl!==waiting||signal.aborted)return
      if(['cli','connector','origin','isolation'].includes(e.code))$('guide').open=true
      note(errors[e.code]??errors.network)
    }finally{
      typedKey=null
      if(ctl===waiting){waiting=null;render()}
    }
  }
  for(const tab of tabs)tab.onclick=()=>{
    via=tab.dataset.via
    secret.value=''
    note('');render()
  }
  $('settings').onclick=$('setup').onclick=open
  $('offline').onclick=()=>{dialog.close();showMoves()}
  $('disconnect').onclick=async()=>{
    if(!current)return
    const service=current.provider
    const result=leave(true)
    if(service==='openrouter'){
      note('탭에서 키를 지웠어요. 발급된 키는 OpenRouter에서 관리할 수 있어요.')
      return
    }
    const ctl=waiting=new AbortController()
    note('로그아웃을 확인하고 있어요.');render()
    const ok=await result
    if(waiting===ctl){
      waiting=null
      note(ok?'모카 연결기에서 로그아웃했어요.':'연결이 끊겼지만 로그아웃을 확인하지 못했어요. 다시 연결한 뒤 로그아웃해 주세요.')
      render()
    }else if(!ok)message('로그아웃을 확인하지 못했어요. 연결기 창을 확인해 주세요.')
  }
  $('login').onclick=$('authorize').onclick=()=>connect()
  $('keyForm').onsubmit=e=>{
    e.preventDefault()
    const key=secret.value.trim()
    secret.value=''
    connect(key)
  }
  $('finish').onclick=()=>{
    dialog.close()
    if(!matchMedia('(pointer:coarse)').matches)$('words').focus()
  }
  $('jev').onchange=()=>{if(current?.jev)current.fast=$('jev').checked}
  model.onchange=()=>{
    if(!current?.models.some(m=>m.id===model.value))return
    if(current.model!==model.value){stop();current.model=model.value}
    price()
  }
  dialog.onclose=()=>{
    waiting?.abort();waiting=null
    note('');secret.value=''
    render()
  }
  window.addEventListener('pagehide',()=>leave())
  return {
    ready:render,open,
    get active(){return !!current},
    error:code=>Object.hasOwn(errors,code)?errors[code]:null,
    decision:ctx=>{
      if(!current)throw problem('offline')
      return current.decide(ctx)
    }
  }
}
