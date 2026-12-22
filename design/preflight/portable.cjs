// macOS: export only review assets, not the repository, local config or build tools.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
const {execFileSync:run}=require('node:child_process')
const base=path.resolve(__dirname,'../review/branding'),root=path.resolve(__dirname,'../..')
const archive=path.resolve(__dirname,'../review/Glyph-Identity-Review.zip')
const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'glyph-review-'))
const folder='Glyph-Identity-Review',stage=path.join(scratch,folder)
fs.mkdirSync(path.join(stage,'reference'),{recursive:true})
for(const item of ['a','b','c','upper.svg','lower.svg','compare.png','inventory.md','explorer.tsv','board.css']){
 fs.cpSync(path.join(base,item),path.join(stage,item),{recursive:true})
}
const html=fs.readFileSync(path.join(base,'index.html'),'utf8')
for(const name of new Set([...html.matchAll(/src="\.\.\/\.\.\/\.\.\/src-tauri\/icons\/([^"]+)"/g)].map(m=>m[1]))){
 assert.match(name,/^[\w@-]+\.png$/)
 fs.copyFileSync(path.join(root,'src-tauri/icons',name),path.join(stage,'reference',name))
}
fs.writeFileSync(path.join(stage,'index.html'),html.replaceAll('../../../src-tauri/icons/','reference/').replace('review.md','naming.md').replace('Naming & migration','Naming screen'))
fs.copyFileSync(path.join(__dirname,'naming.md'),path.join(stage,'naming.md'))
fs.writeFileSync(path.join(stage,'START HERE.txt'),'Extract the whole folder and open index.html at 100% zoom. The board is offline; research citations are optional external links. Play videos manually. A, B and C are independent unapproved studies. Use the SVG files for vector inspection.\n')
const zip=path.join(scratch,'review.zip')
run('zip',['-Xqr',zip,folder],{cwd:scratch})
const check=path.join(scratch,'check')
run('unzip',['-tq',zip])
run('unzip',['-q',zip,'-d',check])
const output=path.join(check,folder)
const files=fs.readdirSync(output,{recursive:true}).filter(f=>fs.statSync(path.join(output,f)).isFile())
for(const file of files){
 const p=path.join(output,file)
 assert(!fs.lstatSync(p).isSymbolicLink())
 if(/\.(html|css|svg|md|txt)$/.test(file)){
  const body=fs.readFileSync(p,'utf8')
  assert(!/\/Users\/|file:\/\/|localhost:|127\.0\.0\.1/.test(body),file)
  if(!file.endsWith('.md'))for(const [,url] of body.matchAll(/(?:href="|src="|srcset="|url\(["']?)([^"' )]+)/g)){
    if(url.startsWith('#'))continue
    const dest=path.resolve(path.dirname(p),url)
    assert(dest.startsWith(output+path.sep)&&fs.existsSync(dest),url)
  }
 }
 if(file.endsWith('.mp4'))run('ffmpeg',['-v','error','-xerror','-i',p,'-f','null','-'])
 if(/^[abc]\//.test(file))assert(fs.readFileSync(p).equals(fs.readFileSync(path.join(base,file))))
}
for(const id of ['a','b','c'])assert.equal(files.filter(f=>f.startsWith(id+'/')).length,25)
assert.equal(files.filter(f=>f.endsWith('.mp4')).length,6)
fs.copyFileSync(zip,archive,fs.constants.COPYFILE_EXCL)
console.log(files.length,'files; references, extraction and 6 video decodes passed:',archive)
