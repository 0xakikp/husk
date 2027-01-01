// Offline rehearsal; no signing material, release API, disk writes or production changes.
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const read=p=>fs.readFileSync(path.resolve(__dirname,'../..',p),'utf8')
const current=JSON.parse(read('src-tauri/tauri.conf.json'))
const workflow=read('.github/workflows/release.yml')
const schema=require('@tauri-apps/cli/config.schema.json')
assert.equal(schema.definitions.BundleConfig.properties.createUpdaterArtifacts.default,false)
assert(!current.bundle.createUpdaterArtifacts)
assert(workflow.includes('TAURI_SIGNING_PRIVATE_KEY'))
assert(JSON.parse(read('src-tauri/tauri.release.conf.json')).bundle.createUpdaterArtifacts)
assert(workflow.includes('updates.mjs assemble'))
assert(read('src/updater.ts').includes('await relaunch()'))
assert(read('src-tauri/src/lib.rs').includes('tauri_plugin_process::init'))
assert(read('src-tauri/Cargo.toml').includes('tauri-plugin-process'))
const restart=JSON.parse(read('src-tauri/capabilities/restart.json'))
assert.deepEqual(restart.webviews,['main'])
assert.equal(restart.windows,undefined)
assert(!read('src-tauri/capabilities/default.json').includes('process:allow-restart'))
const old='https://github.com/0xakikp/husk/releases'
const renamed='https://github.com/0xakikp/glyph/releases'
// 1.0 asks the renamed repository first and keeps the address every HUSK 0.8
// build uses; the updater moves to the next endpoint when one fails.
assert.deepEqual(current.plugins.updater.endpoints,[renamed+'/latest/download/latest.json',old+'/latest/download/latest.json'])
const next=structuredClone(current)
next.bundle.createUpdaterArtifacts=true
assert.deepEqual(next.plugins.updater,current.plugins.updater)
assert.equal(next.identifier,current.identifier)
const targets={'darwin-aarch64':'arm.app.tar.gz','darwin-x86_64':'intel.app.tar.gz','linux-x86_64':'linux.AppImage','windows-x86_64':'windows-setup.exe'}
const base='https://fixtures.invalid/0xakikp/husk/releases/download/v1.0.0/'
const receipts=Object.entries(targets).map(([target,file])=>({target,file,signature:'TEST ONLY '+target,sha:'fixture-commit',version:'1.0.0'}))
function assemble(rows,assets){
 assert.equal(rows.length,4)
 const platforms={}
 for(const {target,file,signature,version,sha} of rows){
   assert(Object.hasOwn(targets,target)&&!Object.hasOwn(platforms,target))
   assert.equal(file,targets[target])
   assert.equal(version,'1.0.0')
   assert.equal(sha,'fixture-commit')
   assert(signature?.trim()&&assets.has(file)&&assets.has(file+'.sig'))
   platforms[target]={url:base+file,signature}
 }
 return {version:'1.0.0',platforms}
}
const assets=new Set(receipts.flatMap(r=>[r.file,r.file+'.sig']))
const result=JSON.parse(JSON.stringify(assemble(receipts,assets)))
assert.deepEqual(Object.keys(result.platforms),Object.keys(targets))
for(const r of receipts)assert.equal(result.platforms[r.target].url,base+r.file)
const reject=(rows,files=assets)=>assert.throws(()=>assemble(rows,files),assert.AssertionError)
reject(receipts.slice(1))
reject([...receipts.slice(1),receipts[1]])
for(const change of [{target:'linux-arm64'},{signature:' '},{file:'x.dmg'},{version:'0.8.16'},{sha:'other'}])reject([{...receipts[0],...change},...receipts.slice(1)])
for(const name of ['linux.AppImage','linux.AppImage.sig'])reject(receipts,new Set([...assets].filter(x=>x!==name)))
console.log('Baseline omissions reproduced; in-memory config invariants and four-target fixture passed; 9 invalid cases rejected. No signature validation or install.')
