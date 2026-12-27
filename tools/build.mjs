import {build} from 'esbuild'
import {pack} from './pack.mjs'
import {cp,mkdir,readdir,readFile,rename,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join,relative} from 'node:path'
import {clipNames,makeContract} from '../src/agent/contract.mjs'
const base=fileURLToPath(new URL('../',import.meta.url))
const root=join(base,'public'),out=join(base,'dist')
const utf=(path)=>readFile(join(base,path),'utf8')
await mkdir(join(out,'agent'),{recursive:true})
const options={
  absWorkingDir:base,bundle:true,minify:true,format:'iife',platform:'browser',
  target:'es2022',charset:'utf8',legalComments:'eof',write:false,metafile:true,
  define:{__INSPECT_MOKA__:'false'}
}
const [ui,physics]=await Promise.all(['src/web/main.mjs','src/agent/sim-worker.mjs'].map(entry=>
  build({...options,entryPoints:[entry]})))
const used=new Set([ ...Object.keys(ui.metafile.inputs),...Object.keys(physics.metafile.inputs)])
const known=Array.from(used).filter(path=>path.startsWith('src/')).length
const css=await utf('src/web/main.css'),html=await utf('public/index.html')
// A portable, inspectable connector for subscription users. Bundle only
// the static action definitions needed to construct and validate decisions.
const readData=async path=>JSON.parse(await utf('public/'+path+'.json'))
const clips=Object.fromEntries(await Promise.all(Object.keys(clipNames).map(async k=>[k,await readData('motions/'+k)])))
const rig=await readData('data/rig'),suit=await readData('data/clothes')
const packed=await pack(root,out,{rig,suit,clips})
const {catalog}=makeContract(rig,clips)
const connector=await build({absWorkingDir:base,bundle:true,format:'esm',platform:'node',target:'node22',charset:'utf8',
  entryPoints:['connector/index.mjs'],minify:false,treeShaking:true,write:false,legalComments:'eof',
  define:{__MOKA_CATALOG__:JSON.stringify(catalog)}})
const download=connector.outputFiles[0].contents
await writeFile(join(out,'moka-connect.mjs'),download)
const check=createHash('sha256').update(ui.outputFiles[0].contents).update(physics.outputFiles[0].contents).update(css).update(html).update(download)
for(const chunk of packed)check.update(chunk)
const assets=(await readdir(root,{recursive:true,withFileTypes:true})).filter(f=>f.isFile()&&f.name!=='index.html'&&!/\.(glb|json)$/.test(f.name))
for(const file of assets.sort((a,b)=>a.name.localeCompare(b.name))){
  const path=join(file.parentPath,file.name),key=relative(root,path)
  if(!/\.(glb|json|webp|png|svg|ico|txt|webmanifest|woff2)$/.test(file.name)&&file.name!=='.nojekyll')throw Error('Unexpected public artifact '+key)
  check.update(await readFile(path));await cp(path,join(out,key))
}
const tag=check.digest('hex').slice(0,12)
const bundle=(s)=>Buffer.concat([Buffer.from('window.__bundleId='+JSON.stringify(tag)+';\n'),Buffer.from(s)])
await writeFile(join(out,'agent/physics.js'),physics.outputFiles[0].contents)
await writeFile(join(out,'main.js'),bundle(ui.outputFiles[0].contents))
await writeFile(join(out,'main.css'),css)
await writeFile(join(out,'credits.txt'),'Three.js\n'+await utf('node_modules/three/LICENSE'))
await writeFile(join(out,'index.html.next'),html.replaceAll('MOKA_VERSION',tag))
await rename(join(out,'index.html.next'),join(out,'index.html'))
console.log('Moka '+tag+' · '+known+' source modules · '+(assets.length+packed.length)+' assets')
