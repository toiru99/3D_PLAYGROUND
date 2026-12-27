import {createScene} from '../agent/scene.mjs'
import {runtime} from '../agent/runtime.mjs'
import {validImage} from '../agent/vision.mjs'
import {paintIcons,icon} from './icons.mjs'
import {receiveOAuth} from './openrouter.mjs'
import {connections} from './settings.mjs'

const $=id=>document.getElementById(id)
const words=$('words'),chat=$('chat'),scene=$('scene'),caption=$('caption')
let room,view,file='',busy=false,viewKey='whole',toastTimer,captionId
let manual=0,imageGeneration=0
const press=(el,state)=>el.setAttribute('aria-pressed',String(state))
function message(s,life=4450){
  clearTimeout(toastTimer)
  $('toast').textContent=s;$('toast').hidden=false
  toastTimer=setTimeout(()=>$('toast').hidden=true,life)
}
function close(key){
  const el=$(key)
  if(el instanceof HTMLDialogElement){el.close();return}
  el.hidden=true
  const origin=document.querySelector('[aria-controls="'+key+'"]')
  origin?.setAttribute('aria-expanded','false')
}
function closeMenus(except){
  for(const id of ['angles','logbook','extras'])if(id!==except)close(id)
}
function showMoves(){
  if(!room)return
  if(busy){message('현재 동작을 멈추고 다시 골라 주세요.');return}
  const rows=room.api.menu({manual:true})
  const groups=new Map()
  for(const row of rows){
    if(!groups.has(row.group))groups.set(row.group,[])
    groups.get(row.group).push(row)
  }
  const category=$('category'),last=category.value
  category.replaceChildren(...Array.from(groups,([name,items])=>new Option(name+' · '+items.length,name)))
  if(groups.has(last))category.value=last
  category.onchange=()=>{
    $('choices').replaceChildren()
    $('choices').scrollTop=0
    const items=groups.get(category.value)??[]
    for(const {id,label} of items){
      const option=document.createElement('button')
      option.textContent=label
      option.onclick=async()=>{
        close('moves')
        const token=++manual
        say('')
        running(true)
        try{
          const result=await room.api.perform(id,{manual:true})
          if(token===manual&&!result.ok)message(result.message??'동작을 끝내지 못했어요. 위치를 바꾸고 다시 시도해 주세요.')
        }catch{if(token===manual)message('이 자세에서는 움직이기 어려워요.')}
        finally{if(token===manual)running(false)}
      }
      $('choices').append(option)
    }
  }
  category.onchange()
  closeMenus()
  $('moves').showModal()
  $('choices').scrollTop=0
}
function running(on,status=''){
  busy=on
  $('send').hidden=on;$('stop').hidden=!on
  $('thinking').hidden=!status
  $('thinking').querySelector('span').textContent=status
}
function say(ko,id='',mine=false){
  captionId=id;caption.textContent=ko
  caption.hidden=!ko;caption.classList.toggle('mine',mine)
  caption.scrollTop=0
}
function log(ko,ja,id,picture,mine=false){
  if(!ko&&!picture)return
  const list=$('lines')
  const row=document.createElement('p')
  if(id)row.id='line-'+id
  if(picture){
    const img=document.createElement('img')
    img.src=picture;img.alt='내가 첨부한 사진'
    row.append(img)
  }
  row.append(document.createTextNode(ko))
  if(ja){
    const jp=document.createElement('small')
    jp.lang='ja';jp.textContent=ja;row.append(jp)
  }
  if(mine)row.classList.add('mine')
  const bottom=list.scrollHeight-list.scrollTop-list.clientHeight<40
  list.append(row)
  while(list.children.length>80)list.firstChild.remove()
  if(mine||bottom)list.scrollTop=list.scrollHeight
  $('empty').hidden=true
}
function onChat(key,value){
  switch(key){
    case 'question':
      if(!value.autonomous){
        log(value.user,'','',value.image,true)
        say(value.user,'user',true)
      }else say('')
      running(true)
      break
    case 'phase':{
      const label={observing:'주위를 살피는 중',thinking:'생각하는 중'}[value.status]
      running(value.thinking,label)
      break
    }
    case 'preview':
    case 'reply':
      if(value.ko){log(value.ko,value.ja,value.id);say(value.ko,value.id)}
      else if(captionId==='user')say('')
      break
    case 'cut':
      $('line-'+value.id)?.remove()
      if(captionId===value.id)say('')
      break
    case 'error':message(link.error(value.code)??value.message,5900);break
    case 'ready':running(false);break
  }
}
function voice(state){
  if(!room)return
  const on=room.voice.enabled
  const btn=$('volume')
  press(btn,on)
  btn.setAttribute('aria-label',on?'일본어 음성 끄기':'일본어 음성 켜기')
  icon(btn,on?'sound':'mute')
  if(state==='unavailable')message('기기에 일본어 음성이 없어 한국어 자막으로 이어가요.')
}
function stop(){
  manual++
  room?.api.stop()
  running(false)
}
function resetImage(){
  imageGeneration++;file='';$('thumb').removeAttribute('src')
  $('photo').hidden=true;$('pick').value=''
}
async function previewImage(f){
  if(!f)return
  resetImage()
  const id=imageGeneration
  if(f.size>10*1024*1024||!['image/png','image/jpeg','image/webp'].includes(f.type)){
    message('10MB 이내의 PNG, JPEG, WebP 사진을 골라 주세요.');return
  }
  let img
  try{
    img=await createImageBitmap(f,{imageOrientation:'from-image'})
    if(id!==imageGeneration)return
    const k=Math.min(1,736/Math.max(img.width,img.height))
    const c=document.createElement('canvas')
    c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k))
    const g=c.getContext('2d',{alpha:false})
    g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)
    g.drawImage(img,0,0,c.width,c.height)
    const uri=c.toDataURL('image/jpeg',.87)
    if(!validImage(uri))throw Error('image')
    file=uri;$('thumb').src=uri;$('photo').hidden=false
  }catch{if(id===imageGeneration)message('이 사진을 읽을 수 없어요.')}
  finally{img?.close()}
}
function resize(){
  // Native field-sizing where supported. Rows are a fallback for older Safari.
  if(!CSS.supports('field-sizing','content')){
    words.rows=1
    if(words.value)words.rows=Math.min(4,Math.max(1,Math.round((words.scrollHeight-20)/25)))
  }
}
function followView(){
  for(const b of document.querySelectorAll('[data-view]'))press(b,b.dataset.view===viewKey)
}
function showView(key){
  if(!view)return
  closeMenus()
  if(key==='partner'){
    if(viewKey!=='partner')view.partnerView()
  }else view.setView(key,key!=='whole')
  viewKey=key;followView()
}
async function talk(free=false){
  if(!room)return
  closeMenus()
  const input=words.value.trim(),attachment=file
  if(!link.active){link.open();return}
  if(!free&&!input){
    if(attachment)message('사진과 함께 할 말을 적어 주세요.')
    words.focus();return
  }
  if(busy)stop()
  if(free){room.api.wander(true,{limit:5});return}
  words.value='';resize();resetImage()
  if(matchMedia('(pointer:coarse)').matches)words.blur()
  const result=await room.api.talk(input,{image:attachment||undefined,limit:6})
  if(!result.ok&&result.code!=='canceled'){
    if(!words.value&&!result.lines?.length){
      words.value=input;resize()
      if(attachment&&!file){file=attachment;$('thumb').src=attachment;$('photo').hidden=false}
    }
    if(result.reason==='not_reached')message('모카가 요청한 동작을 확인하지 못해 멈췄어요.')
  }else if(result.reason==='limit')message('한 번에 할 수 있는 판단 횟수에 도달했어요.')
}
const callback=receiveOAuth()
paintIcons()
const link=connections({$,message,stop,showMoves,closeMenus})
$('reload').onclick=()=>location.reload()
for(const el of document.querySelectorAll('[data-close]'))el.onclick=()=>close(el.dataset.close)
for(const el of document.querySelectorAll('[aria-controls]')){
  const id=el.getAttribute('aria-controls')
  el.onclick=()=>{
    closeMenus(id)
    if(!$(id).hidden){close(id);return}
    el.setAttribute('aria-expanded','true')
    $(id).hidden=false
    if(id==='logbook')$('lines').scrollTop=$('lines').scrollHeight
  }
}
for(const el of document.querySelectorAll('[data-view]'))el.onclick=()=>showView(el.dataset.view)
followView()
$('volume').onclick=()=>{
  if(!room)return
  if(!room.voice.enabled&&!room.voice.available().length){message('일본어 음성을 사용하려면 기기에 일본어 음성 팩을 설치해 주세요. 현재는 한국어 자막이 나와요.',6100);return}
  room.voiceToggle()
  message(room.voice.enabled?'일본어 음성을 켰어요.':'음성을 껐어요.',1750)
}
$('gestures').onclick=showMoves
$('free').onclick=()=>talk(true)
$('attach').onclick=()=>{closeMenus();$('pick').click()}
$('pick').onchange=()=>previewImage($('pick').files[0])
$('remove').onclick=resetImage
$('stop').onclick=stop
chat.onsubmit=e=>{e.preventDefault();talk()}
words.oninput=resize
words.onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){
    e.preventDefault();talk()
  }
}
words.onpaste=e=>{
  const photo=Array.from(e.clipboardData?.files??[]).find(f=>f.type.startsWith('image/'))
  if(photo){e.preventDefault();previewImage(photo)}
}
scene.ondblclick=()=>showView('whole')
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.pop,.sheet,[aria-controls]'))closeMenus()})
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return
  if(e.key==='Escape'){
    if(document.querySelector('.pop:not([hidden]),.sheet:not([hidden])'))closeMenus()
    else if(busy)stop()
    else if(document.activeElement===words)words.blur()
  }
})
for(const el of document.querySelectorAll('dialog')){
  el.addEventListener('click',e=>{
    const r=el.getBoundingClientRect()
    if(e.target===el&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))el.close()
  })
}
async function boot(){
  const progress=n=>$('progress').value=Math.round(n*100)
  scene.addEventListener('webglcontextlost',ev=>{ev.preventDefault();stop();message('그래픽 화면을 복구하고 있어요.')})
  view=await createScene(scene,()=>{viewKey=null;followView()},progress)
  room=runtime(view,{render(){},voice,chat:onChat,message,decision:link.decision})
  if(__INSPECT_MOKA__)window.moka={view,...room}
  view.stage.draw()
  progress(1)
  await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  words.disabled=false;$('send').disabled=false
  $('loading').classList.add('out')
  setTimeout(()=>$('loading').hidden=true,440)
  scene.dataset.ready='1'
  link.ready()
}
if(!callback)boot().catch(e=>{
  console.error('Room initialization',e?.name)
  $('progress').hidden=true
  $('loadTitle').textContent='방을 열지 못했어요. 네트워크와 브라우저의 하드웨어 가속 설정을 확인해 주세요.'
  $('reload').hidden=false
})
