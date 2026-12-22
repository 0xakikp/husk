// Assemble a new portable edition, checking the extracted copy.
const fs=require('node:fs'),path=require('node:path'),run=require('node:child_process').execFileSync
const assert=require('node:assert/strict'),{PNG}=require('pngjs')
process.chdir(__dirname)
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'glyph02-'))
const folder='Glyph-Round-02',stage=path.join(tmp,folder)
const previous='../Glyph-Identity-Review.zip'
run('unzip',['-q',previous,'-d',tmp])
fs.mkdirSync(stage)
fs.renameSync(path.join(tmp,'Glyph-Identity-Review'),path.join(stage,'round-01'))
for(const item of ['d','e','f','f-01','f-02','f-03','lower.svg','overview.png','style.css','trials.png'])fs.cpSync(item,path.join(stage,item),{recursive:true})
const html=fs.readFileSync('index.html','utf8').replaceAll('../branding/','round-01/').replaceAll('../../../src-tauri/icons/','round-01/reference/')
fs.writeFileSync(path.join(stage,'index.html'),html)
fs.writeFileSync(path.join(stage,'START HERE.txt'),'Extract the entire folder. Open index.html at 100% zoom. Use the Round 01 link for the original board. All six studies are unapproved. Videos play only on request.\n')
const archive=path.join(tmp,'review.zip')
run('zip',['-Xqr',archive,folder],{cwd:tmp})
run('unzip',['-tq',archive])
const check=path.join(tmp,'check')
run('unzip',['-q',archive,'-d',check])
const root=path.join(check,folder)
const files=fs.readdirSync(root,{recursive:true}).filter(f=>fs.statSync(path.join(root,f)).isFile())
let clips=0,icons=0
for(const file of files){
 const p=path.join(root,file)
 assert(!fs.lstatSync(p).isSymbolicLink())
 if(/\.(html|css|svg|txt|md)$/.test(file)){
  const body=fs.readFileSync(p,'utf8')
  assert(!/\/Users\/|file:\/\/|localhost:|127\.0\.0\.1/.test(body),file)
  if(!file.endsWith('.md'))for(const [,url] of body.matchAll(/(?:href="|src="|srcset="|poster="|url\(["']?)([^"' )]+)/g)){
   if(url.startsWith('#'))continue
   const dest=path.resolve(path.dirname(p),url)
   assert(dest.startsWith(root+path.sep)&&fs.existsSync(dest),url)
  }
 }
 if(file.endsWith('.mp4')){
   run('ffmpeg',['-v','error','-xerror','-i',p,'-f','null','-'])
   clips++
 }
 const match=file.match(/^[def]\/(obsidian|graphite|platinum)-(\d+)\.png$/)
 if(match){
  const {width,height,data}=PNG.sync.read(fs.readFileSync(p))
  assert.equal(width,Number(match[2]))
  assert.equal(height,width)
  assert.equal(data[3],0)
  const row=Array.from({length:width},(_,x)=>data[(width*height/2+x)*4+3])
  assert(Math.abs(row.filter(v=>v>=128).length-419*width/512)<=2,file)
  icons++
 }
}
assert.equal(icons,72)
assert.equal(clips,12)
fs.copyFileSync(archive,'../Glyph-Round-02.zip',fs.constants.COPYFILE_EXCL)
console.log(files.length,'files verified;',icons,'icon sizes checked;',clips,'videos decoded')
