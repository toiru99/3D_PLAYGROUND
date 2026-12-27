import {test} from 'node:test'
import assert from 'node:assert/strict'
import {shortlist,chooseAction} from '../src/web/jev.mjs'
import {observation,asDecision} from '../src/web/decision.mjs'
import {openRouter,authorizationURL,challenge,discover} from '../src/web/openrouter.mjs'
import {catalog,context,vision,answer,row,frame,signal} from './fixtures.mjs'

const strong=choice=>({type:'choice',choice,confidence:.96,probabilities:{[choice]:.97,other:.03}})
const selected=()=>({answers:{intent:strong('one'),move:strong('a0')}})
const model=(id,output='text')=>({id,context_length:64000,architecture:{input_modalities:['text','image'],output_modalities:[output]},supported_parameters:['response_format','structured_outputs']})
const fixture=async(fn)=>{
  const calls=[]
  const fetcher=async(url,opt)=>{
    const location=new URL(url)
    assert.equal(location.origin,'https://openrouter.ai')
    assert.equal(opt.credentials,'omit')
    assert.equal(opt.redirect,'error')
    assert.equal(opt.headers.Authorization,'Bearer sk-or-local-fixture-only')
    const data=opt.body&&JSON.parse(opt.body)
    calls.push({path:location.pathname,data})
    if(location.pathname.endsWith('/key'))return Response.json({data:{}})
    if(location.pathname.endsWith('/models')){
      return Response.json({data:location.searchParams.get('output_modalities')==='decisions'?
        [model('typesafe/jev-1.16','decisions')]:[model('openai/gpt-visual')]})
    }
    if(fn){const res=await fn(location,data);if(res)return res}
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]})
  }
  const client=await openRouter('sk-or-local-fixture-only',signal(),{fetcher})
  calls.length=0
  return {client,calls}
}
test('PKCE S256 uses the authorization origin and exact subpath, never a verifier or other URL data',async()=>{
  const v='dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
  const hash=await challenge(v)
  assert.equal(hash,'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  const url=new URL(await authorizationURL('https://app.example/3D_PLAYGROUND/?draft=x#other',v,'state'))
  assert.equal(url.origin,'https://openrouter.ai')
  assert.equal(url.searchParams.get('callback_url'),'https://app.example/3D_PLAYGROUND/?mokaAuth=1')
  assert.equal(url.searchParams.get('code_challenge'),hash)
  assert.equal(url.searchParams.get('state'),'state')
  assert.equal(url.href.includes(v),false)
  await assert.rejects(authorizationURL('http://app.example',v,'state'),{code:'insecure'})
})
test('vision discovery rejects text-only and batch variants, selects the highest listed Jev version',()=>{
  const set=discover([model('demo/good'),model('demo/bad:batch'),{...model('demo/none'),supported_parameters:[]},
    {...model('demo/text'),architecture:{input_modalities:['text'],output_modalities:['text']}},
    model('typesafe/jev-router'),model('typesafe/jev-1.9','decisions'),model('typesafe/jev-1.16','decisions')])
  assert.equal(set.jev,'typesafe/jev-1.16')
  assert.ok(set.models.some(m=>m.id==='demo/good'))
  assert.ok(!set.models.some(m=>['demo/bad:batch','demo/none','demo/text','typesafe/jev-router'].includes(m.id)))
  assert.equal(discover([]).jev,null)
})
test('no observation may introduce remote image URLs, arbitrary code, commands, or hidden targets',()=>{
  const snap=frame()
  assert.throws(()=>observation(catalog,snap,{...vision,self:'http://example.org/file'}),{code:'request'})
  const call=observation(catalog,snap,vision)
  assert.equal(call.parts.filter(p=>p.type==='image_url').length,2)
  assert.ok(!call.schema.properties.gaze.enum.includes('sofa'))
  assert.throws(()=>asDecision({...answer,execute:'untrusted'},catalog,snap),{code:'format'})
  assert.throws(()=>asDecision({...answer,gaze:'sofa'},catalog,snap),{code:'format'})
  assert.throws(()=>asDecision({...answer,strength:115},catalog,snap),{code:'format'})
  const last={...snap,turn:{step:6,left:0,prior:[]}}
  assert.throws(()=>asDecision({...answer,end:false},catalog,last),{code:'format'})
  assert.deepEqual(asDecision(JSON.stringify(answer),catalog,snap),answer)
})
test('Jev requires two clear decisions, never executes a guess or a hidden destination',()=>{
  const ctx=context()
  ctx.menu.push({...row,id:'wrong',actions:[{do:'walk_to',to:'sofa',part:'body',args:[]}]})
  const task=shortlist(ctx)
  assert.equal(task.options.size,1)
  const good=selected()
  assert.deepEqual(chooseAction(task,good).actions,row.actions)
  assert.equal(chooseAction(task,{answers:{...good.answers,move:strong('a7')}}),null)
  assert.equal(chooseAction(task,{answers:{...good.answers,intent:strong('plan')}}),null)
  good.answers.move.confidence=.3
  assert.equal(chooseAction(task,good),null)
  assert.equal(shortlist({...ctx,vision:{...vision,attachment:vision.self}}),null)
  ctx.snapshot.turn.step=2
  assert.equal(shortlist(ctx),null)
})
test('optional first action uses current frame. Follow-up always goes to the visual language model',async()=>{
  const {client,calls}=await fixture((url,data)=>{
    if(!url.pathname.endsWith('/decisions'))return
    assert.equal(data.model,'typesafe/jev-1.16')
    return Response.json(selected())
  })
  client.fast=true
  const ctx=context()
  const move=await client.decide(ctx)
  assert.equal(move.mode,'act')
  assert.equal(move.ko,'')
  assert.equal(move.end,false)
  assert.equal(calls.length,1)
  ctx.snapshot.feedback={outcome:'executed'}
  ctx.snapshot.turn.step=2
  assert.deepEqual(await client.decide(ctx),answer)
  assert.equal(calls.length,2)
  assert.match(calls[1].path,/chat\/completions$/)
  assert.equal(JSON.parse(calls[1].data.messages[1].content[0].text).feedback.outcome,'executed')
  assert.equal(calls[1].data.response_format.json_schema.strict,true)
  client.disconnect()
  await assert.rejects(client.decide(ctx),{code:'offline'})
})
test('a classifier failure falls back once, auth failure stops, cancellation submits nothing',async()=>{
  const {client,calls}=await fixture(url=>url.pathname.endsWith('/decisions')&&new Response('',{status:503}))
  client.fast=true
  assert.deepEqual(await client.decide(context()),answer)
  assert.equal(calls.length,2)
  assert.equal(client.fast,false)
  const bad=await fixture(()=>new Response('',{status:401}))
  bad.client.fast=true
  await assert.rejects(bad.client.decide(context()),{code:'auth'})
  assert.equal(bad.calls.length,1)
  const ctl=new AbortController()
  ctl.abort()
  await assert.rejects(client.decide({...context(),signal:ctl.signal}),{name:'AbortError'})
  assert.equal(calls.length,2)
})
