export const pairPage=`<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>모카 · 이 컴퓨터에서 승인</title>
<link rel="stylesheet" href="/pair.css"><script src="/local.js" defer></script>
</head><body><main>
  <div class="label">Moka</div>
  <h1 id="title">모카와 대화하기</h1>
  <p id="origin">모카의 방에서 연결 버튼을 눌러 주세요.</p>
  <section id="before" hidden>
    <p>위 사이트에서 이 컴퓨터의 ChatGPT 구독으로 모카의 대화와 행동을 요청할 수 있게 됩니다. 신뢰하는 주소인지 확인해 주세요.</p>
    <p>대화와 모카의 시야, 자세, 첨부한 사진을 ChatGPT로 보냅니다. 명령 실행과 파일 도구는 제공하지 않습니다.</p>
  </section>
  <p id="status" role="status"></p>
  <button id="allow" hidden>이 방에 연결 허용</button>
  <a id="login" target="_blank" rel="noreferrer noopener" hidden>ChatGPT에서 로그인</a>
  <button id="back" hidden>모카의 방으로 돌아가기</button>
  <button id="stop">창 닫기</button>
</main></body></html>`
export const styles=`
*{box-sizing:border-box}
body{margin:0;background:#fff2f2;color:#523336;font:15px/1.7 system-ui,sans-serif}
main{margin:6vh auto;padding:25px;width:min(440px,94%);border-radius:26px;background:#fffdfb;box-shadow:0 8px 34px #884b4b20}
.label{font:bold italic 28px Georgia;color:#bf4365}
h1{font-size:22px}
#origin{padding:8px 12px;border-radius:14px;overflow-wrap:anywhere;font-weight:600;background:#fae9e9}
a,button{display:block;width:100%;font:inherit;border:0;border-radius:17px;padding:10px 14px;background:#bc4866;color:white;font-weight:600;text-align:center;text-decoration:none;cursor:pointer}
#stop{background:none;color:#974453;margin-top:9px}
[hidden]{display:none}
`
// A distinct loopback document. Only model names and validated decisions
// ever cross its MessagePort. Login URLs and the local session stay here.
export function localClient(trusted,idleLimit){
  const $=id=>document.getElementById(id)
  const allowed=new Set(trusted)
  const opener=window.opener
  let port,key,closed=false,paired=false,timer,statusTimer,expiry
  const messages={
    cli:'Codex CLI를 설치하거나 최신 버전으로 업데이트한 뒤 연결기를 다시 켜 주세요.',
    isolation:'이 버전은 격리된 대화를 지원하지 않아요. Codex CLI를 업데이트해 주세요.',
    auth:'로그인하지 못했어요. 로그인 승인과 기기의 자격 증명 저장소를 확인해 주세요.',
    busy:'다른 방이 연결되어 있어요. 그 창에서 연결을 먼저 해제해 주세요.',
    no_model:'이 계정에 사용 가능한 시각 모델이 없어요.',
    pair:'연결 시간이 끝났어요. 모카의 방에서 다시 시작해 주세요.'
  }
  async function api(path,body={},keepalive=false){
    const headers={'X-Moka-Local':'1','Content-Type':'application/json'}
    if(key)headers['X-Moka-Session']=key
    const res=await fetch('/'+path,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',keepalive})
    const data=await res.json()
    if(!res.ok)throw Error(data.error)
    return data
  }
  async function leave(logout=false){
    if(closed)return
    closed=true
    clearInterval(timer);clearTimeout(statusTimer);clearTimeout(expiry)
    $('login').hidden=true;$('login').removeAttribute('href')
    $('back').hidden=true;$('stop').textContent='창 닫기'
    let signedOut=false
    if(logout)$('status').textContent='모카 전용 계정에서 로그아웃하고 있어요.'
    if(key){
      try{
        const result=await api(logout?'logout':'release',{},true)
        signedOut=logout&&result.ok===true
      }catch{}
    }
    key=null
    port?.postMessage({type:'closed',signedOut})
    port?.close()
    if(logout&&!signedOut){
      $('title').textContent='연결을 종료했어요'
      $('status').textContent='로그아웃을 확인할 수 없어요. 모카 전용 프로필에 로그인이 남아 있을 수 있어요. 다시 연결한 뒤 로그아웃해 주세요.'
      return false
    }
    return true
  }
  async function close(){await leave();window.close()}
  $('stop').onclick=close
  window.addEventListener('pagehide',()=>leave())
  const lease=()=>{
    clearTimeout(expiry)
    expiry=setTimeout(()=>{if(!closed)fail(Error('pair'))},idleLimit)
  }
  const note=async r=>{
    if(closed)return
    if(r.state==='ready'&&r.models?.length){
      paired=true;lease()
      $('title').textContent='ChatGPT에 연결했어요'
      $('login').hidden=true;$('login').removeAttribute('href')
      $('status').textContent='이 창은 연결이 유지되는 동안 열어 두세요. 창을 닫으면 이 방의 요청이 중지돼요.'
      $('back').hidden=false;$('stop').textContent='연결 끊고 닫기'
      $('back').onclick=()=>opener.focus()
      port.postMessage({type:'models',models:r.models})
      opener.focus()
      return
    }
    if(r.state!=='pending')throw Error('auth')
    if(r.url){
      $('login').href=r.url;$('login').hidden=false
      $('status').textContent='새 탭에서 로그인하면 자동으로 연결해요. 이 창은 열어 두세요.'
    }
    statusTimer=setTimeout(async()=>{try{await note(await api('status'))}catch(e){fail(e)}},1250)
  }
  const fail=e=>{
    if(closed)return
    $('title').textContent='방과 연결되지 않았어요'
    $('login').hidden=true
    $('status').textContent=messages[e.message]??'연결기를 다시 켜고 방에서 연결해 주세요.'
    port?.postMessage({type:'error',code:messages[e.message]?e.message:'connector'})
    leave()
  }
  async function request({data}){
    if(closed||!data)return
    if(data.type==='close'){if(await leave(data.logout===true))window.close();return}
    if(!paired||!Number.isSafeInteger(data.id))return
    if(data.type==='cancel'){await api('cancel',{id:data.id}).catch(()=>{});return}
    if(data.type!=='step')return
    lease()
    const {id,snapshot,vision,model}=data
    try{
      const r=await api('next',{id,snapshot,vision,model})
      if(!closed)port.postMessage({type:'result',id,decision:r.decision})
    }catch(e){
      if(closed)return
      port.postMessage({type:'failed',id,code:e.message})
      if(e.message==='pair')fail(e)
    }
  }
  function pair(e){
    if(!opener||port||closed||e.source!==opener||e.data?.type!=='moka-pair'||!e.ports[0])return
    if(!allowed.has(e.origin)){
      $('origin').textContent=e.origin
      $('status').textContent='연결할 수 없는 주소입니다. 실행할 때 허용 주소를 직접 지정해 주세요.'
      e.ports[0].postMessage({type:'error',code:'origin'})
      return
    }
    port=e.ports[0]
    window.removeEventListener('message',pair)
    $('origin').textContent=e.origin
    port.onmessage=request
    port.postMessage({type:'pending'})
    $('allow').hidden=false;$('before').hidden=false
    timer=setInterval(()=>{if(opener.closed)close()},1500)
    $('allow').onclick=async()=>{
      $('allow').hidden=true;$('before').hidden=true
      $('status').textContent='이 컴퓨터의 ChatGPT 연결을 확인하고 있어요.'
      try{
        const info=await api('allow',{origin:e.origin})
        key=info.key
        if(closed){await api('release',{},true);return}
        await note(info)
      }catch(e){fail(e)}
    }
  }
  window.addEventListener('message',pair)
  const origin=location.hash.slice(1)
  history.replaceState(null,'',location.pathname)
  if(opener){
    try{
      const requesting=decodeURIComponent(origin)
      if(new URL(requesting).origin===requesting)opener.postMessage({type:'moka-hello'},requesting)
    }catch{}
  }
}
