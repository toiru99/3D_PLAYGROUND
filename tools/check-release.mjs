import {readdir,readFile} from 'node:fs/promises'
import {join,relative,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const base=fileURLToPath(new URL('../dist/',import.meta.url))
const ready=[
  'index.html','main.css','main.js','moka.svg','wordmark.svg','moka-connect.mjs','credits.txt',
  'agent/physics.js','agent/art/postcards.webp','agent/art/coast.webp','data/pigment.webp',
  'data/body.bin','data/hair.bin','data/clothes.bin','data/rig.bin'
]
const files=await readdir(base,{recursive:true,withFileTypes:true})
const sorted=[]
let total=0
for(const p of files){
  assert.ok(!p.isSymbolicLink(),'Unexpected symlink in dist')
  if(!p.isFile())continue
  const path=join(p.parentPath,p.name),key=relative(base,path).split(sep).join('/')
  sorted.push(key)
  const data=await readFile(path)
  assert.ok(data.length>0,key)
  total+=data.length
  if(/\.(?:bin|webp)$/.test(key))continue
  const text=data.toString('utf8')
  assert.ok(!/MOKA_VERSION|__INSPECT_MOKA__|window\.moka\s*=|sk-or-v1-[A-Za-z0-9_-]{24,}|[a-z]:[\\/]+Users[\\/]|file:\/\/\/|\.env\.local|suguk-agent-|\b(?:localhost|127\.0\.0\.1):(?:519[1-4]|8082)\b/i.test(text),key+' leaked a local path, diagnostic handle, or secret')
}
assert.deepEqual(sorted.sort(),ready.sort(),'Unexpected or missing file. Build in a clean directory.')
const html=await readFile(join(base,'index.html'),'utf8')
for(const [,href] of html.matchAll(/(?:src|href)="\.\/([^"?]+)(?:\?[^"]*)?"/g))assert.ok(sorted.includes(href),href)
console.log('Release checked · '+sorted.length+' files · '+(total/1e6).toFixed(2)+' MB')
