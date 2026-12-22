// Run with @resvg/resvg-js 2.6.2 and ffmpeg. Never writes to production.
const fs=require('node:fs'),{Resvg}=require('@resvg/resvg-js'),{spawnSync}=require('node:child_process')
process.chdir(__dirname)
const read=f=>fs.readFileSync(f+'.svg','utf8')
const wrap=(w,h,b)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${b}</svg>`
const png=(s,w)=>new Resvg(s,{fitTo:{mode:'width',value:w}}).render().asPng()
const sheet=[]
for(const [n,id] of ['a','b','c'].entries()){
 const save=(f,data)=>fs.writeFileSync(id+'/'+f,data)
 const art=read(id+'/symbol')
 const strokes=[...art.matchAll(/ d="([^"]+)"/g)].map(m=>m[1])
 const white='#f3f1ea', ink='#131517'
 const group=(x,y,k,b)=>`<g transform="translate(${x} ${y}) scale(${k})">${b}</g>`
 function shape(fill,t=1,activity=false){
 return strokes.map((d,i)=>{
 let u=activity?Math.sin(Math.PI*Math.max(0,Math.min(1,(t-i*.14)/.62)))**2:(1-Math.min(1,Math.max(0,(t-i*.09)/.8)))**3
 const [x,y]=[[i?12:-12,i?-8:0],[0,i===1?-17:13],[i===0?-10:i===1?0:10,i===0?10:i===1?0:-10]][n]
 return `<path fill="${fill}" opacity="${1-u*(activity?.48:.93)}" transform="translate(${x*u} ${y*u})" d="${d}"/>`
 }).join('')
 }
 const lower=id!=='c',word=read(lower?'lower':'upper').replace(/<svg[^>]*>|<\/svg>/g,'')
 const type=(fill)=>`<g fill-rule="evenodd" fill="${fill}">${word}</g>`
 const lock=(fill,t=1)=>group(0,0,1,shape(fill,t))+group(119,lower?14:22,1,type(fill))
 const width=lower?323:362
 save('wordmark.svg',read(lower?'lower':'upper'))
 save('lockup.svg',wrap(width,100,lock(ink)))
 for(const [mode,bg,fg] of [['light',white,ink],['dark',ink,white]])save(mode+'.svg',wrap(460,180,`<rect width="460" height="180" fill="${bg}"/>`+group((460-width)/2,40,1,lock(fg))))
 for(const [label,fill,w] of [['toolbar',white,18],['trayTemplate','#000',18],['favicon',ink,32],['activity','#aed2bb',24],['mono','#000',100]])save(label+'.svg',wrap(w,w,group(0,0,w/100,shape(fill))))
 save('transparent.png',png(art,1024))
 const k=[4.8,4.9,4.55][n],pos=(1024-k*100)/2
 const icon=(light)=>wrap(1024,1024,`<defs><linearGradient id="body${id}${+light}" x2="0" y2="1"><stop stop-color="${light?'#faf9f4':'#313437'}"/><stop offset="1" stop-color="${light?'#c7c8c4':'#101113'}"/></linearGradient></defs><rect x="95" y="95" width="834" height="834" rx="190" fill="url(#body${id}${+light})" stroke="${light?'#bcbcba':'#434649'}" stroke-width="5"/>`+group(pos,pos,k,shape(light?ink:white)))
 for(const l of [false,true]){
 const name=l?'silver':'app'
 save(name+'.svg',icon(l))
 save(name+'.png',png(icon(l),1024))
 }
 for(const size of [16,32,48,64,128,256,512])save('dock-'+size+'.png',png(icon(false),size))
 save('startup.svg',wrap(512,410,'<rect width="512" height="410" fill="#131517"/>'+group((512-width)/2,155,1,lock(white))))
 sheet.push(group(28+n*322,15,.29,icon(false).replace(/<svg[^>]*>|<\/svg>/g,''))+group(48+n*322,319,.72,lock(ink)))
 if(process.argv.includes('--motion'))for(const activity of [false,true]){
 const frames=[]
 for(let j=0;j<60;j++){
   const t=activity?j/59:Math.min(1,j/18)
   const body=activity?group(259,99,1.22,shape('#bedac7',t,true)):group((640-width)/2,110,1,lock(white,t))
   frames.push(png(wrap(640,320,'<rect width="640" height="320" fill="#131517"/>'+body),640))
 }
 const r=spawnSync('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-vcodec','png','-i','pipe:0','-pix_fmt','yuv420p','-c:v','libx264','-crf','14','-movflags','+faststart',id+'/'+(activity?'activity':'startup')+'.mp4'],{input:Buffer.concat(frames)})
 if(r.status!==0)throw Error(r.error||r.stderr.toString())
 }
}
fs.writeFileSync('compare.png',png(wrap(1000,430,'<rect width="1000" height="430" fill="#ecebe6"/>'+sheet.join('')),1000))
