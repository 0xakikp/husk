// Convert only this test run's named WKWebView images. No screen recording.
const fs=require("node:fs")
const path=require("node:path")
const {execFileSync}=require("node:child_process")
const dir=path.resolve(process.argv[2])
if(!/^core-evidence-[a-zA-Z0-9]+$/.test(path.basename(dir)))throw Error("Expected the CORE_OUTPUT directory")
const result=JSON.parse(process.argv[3])
if(!result.passed)throw Error("Expected a successful capture")
const out=path.join(__dirname,"../review/transformation/native")
fs.mkdirSync(out,{recursive:true})
for(const name of ['workspace','compact','outline','split','focus','palette','paired','ask','small','small-chat','large']){
 execFileSync('sips',['-s','format','png',path.join(dir,name+'.tiff'),'--out',path.join(out,name+'.png')])
}
for(const name of ['session','conversation']){
 const frames=result[name]
 const playlist=frames.map((time,i)=>{
   const file=path.join(dir,name+'-'+String(i).padStart(4,'0')+'.tiff')
   const duration=((frames[i+1]??time+40)-time)/1000
   return "file 'file:"+file.replaceAll("'","'\\''")+"'\nduration "+duration+"\n"
 }).join('')
 execFileSync('ffmpeg',['-loglevel','error','-y','-protocol_whitelist','file,pipe','-f','concat','-safe','0','-i','pipe:0','-vf','fps=25,pad=ceil(iw/2)*2:ceil(ih/2)*2','-pix_fmt','yuv420p','-c:v','libx264','-crf','16','-movflags','+faststart',path.join(out,name+'.mp4')],{input:playlist})
}
