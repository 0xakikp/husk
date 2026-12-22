import {readFileSync,writeFileSync} from 'node:fs'
import {version} from './updates.mjs'
const current=JSON.parse(readFileSync('package.json')).version
version('v'+current)
const arg=process.argv[2],i=['major','minor','patch'].indexOf(arg)
const parts=current.split('.').map(Number)
const next=i<0?arg:parts.map((v,j)=>j<i?v:j===i?v+1:0).join('.')
const nums=next.split('.').map(Number)
const changed=nums.findIndex((v,j)=>v!==parts[j])
if(nums.length!==3||nums.join('.')!==next||!nums.every(n=>Number.isSafeInteger(n)&&n>=0)||changed<0||nums[changed]<=parts[changed])throw Error('Require a newer stable version')
const files=['package.json','src-tauri/tauri.conf.json','src-tauri/Cargo.toml','src-tauri/Cargo.lock']
const edits=files.map(f=>{
 const old=readFileSync(f,'utf8')
 const prefix=f.endsWith('.json')?'"version": "':f.endsWith('.lock')?'name = "husk"\nversion = "':'version = "'
 const from=prefix+current+'"'
 if(!old.includes(from))throw Error('Review version formatting in '+f)
 return old.replace(from,prefix+next+'"')
})
files.forEach((file,j)=>writeFileSync(file,edits[j]))
version('v'+next)
