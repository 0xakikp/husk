// Read-only rehearsal. Never invoke the release helper or write a tag.
const assert=require('node:assert/strict'),fs=require('node:fs')
process.chdir(__dirname)
const read=p=>fs.readFileSync('../../'+p,'utf8')
const cargo=read('src-tauri/Cargo.toml'),lock=read('src-tauri/Cargo.lock')
const versions={
 package:JSON.parse(read('package.json')).version,
 shell:JSON.parse(read('src-tauri/tauri.conf.json')).version,
 cargo:cargo.match(/^version = "([^"]+)"/m)[1],
 lock:lock.match(/name = "husk"\s+version = "([^"]+)"/)[1]
}
const check=(v,tag)=>assert(Object.values(v).every(x=>'v'+x===tag),'version drift')
const tag='v'+versions.package
check(versions,tag)
for(const key of Object.keys(versions))assert.throws(()=>check({...versions,[key]:'fixture'},tag),/version drift/)
assert.throws(()=>check(versions,'vfixture'),/version drift/)
assert(!/git (push|tag|commit|pull) /.test(read('scripts/release.sh')))
console.log('Local versions agree:',tag,'; 5 mismatches rejected. Preparation does not publish.')
