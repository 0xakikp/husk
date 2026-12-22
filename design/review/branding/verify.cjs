const fs=require("node:fs"),{PNG}=require("pngjs"),assert=require('node:assert/strict'),{execFileSync}=require("node:child_process")
process.chdir(__dirname)
const read=f=>fs.readFileSync(f,'utf8')
for(const [,f] of read('index.html').matchAll(/(?:href|src|srcset)="([^" ]+)/g))if(!f.startsWith('#'))assert(fs.existsSync(f),f)
for(const id of ['a','b','c']){
 const files=fs.readdirSync(id)
 for(const f of files){
 const path=id+'/'+f
 if(f.endsWith('.png')){
 const {data,width,height}=PNG.sync.read(fs.readFileSync(path))
 assert.equal(width,height)
 assert.equal(width,Number(f.match(/^dock-(\d+)/)?.[1]??1024))
 assert.equal(data[3],0)
 if(f==='app.png'){
 const pixels=Array.from({length:width},(_,x)=>data[4*(512*width+x)+3])
 assert(Math.abs(pixels.filter(a=>a>=128).length-839)<=2)
 }
 }
 if(f.endsWith('.mp4')){
 const stream=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path])).streams[0]
 assert.equal(Number(stream.nb_frames),60)
 assert.equal(stream.width,640)
 assert.equal(stream.height,320)
 }
 }
 console.log(id,files.length,'files OK')
}
const root='../../../dist/icons/'
const rows=fs.readdirSync(root).filter(f=>f.endsWith('.svg')).sort().map(f=>{
 const tag=read(root+f).match(/<svg\b[^>]*>/)?.[0]||''
 const get=k=>tag.match(new RegExp('\\b'+k+'=["\\x27]([^"\\x27]+)'))?.[1]||'unspecified'
 return [f,get('width'),get('height'),get('viewBox')].join('\t')
})
fs.writeFileSync('explorer.tsv',['file\twidth\theight\tviewBox',...rows].join('\n')+'\n')
console.log(rows.length,'non-brand explorer assets')
