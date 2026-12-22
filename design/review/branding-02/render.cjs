const fs=require('node:fs'),{Resvg}=require('@resvg/resvg-js'),{spawnSync}=require('node:child_process')
process.chdir(__dirname)
const read=p=>fs.readFileSync(p,'utf8'), save=(p,data)=>fs.writeFileSync(p,data)
const svg=(w,h,b)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${b}</svg>`
const png=(s,w)=>new Resvg(s,{font:{loadSystemFonts:s.includes('<text')},fitTo:{mode:'width',value:w}}).render().asPng()
const group=(x,y,k,b)=>`<g transform="translate(${x} ${y}) scale(${k})">${b}</g>`
const inside=s=>s.replace(/<svg[^>]*>|<\/svg>/g,'')
const ink='#17181a',paper='#f5f3ec',bg=(w,h,c)=>`<rect width="${w}" height="${h}" fill="${c}"/>`
const word=(color,upper=false)=>`<g fill="${color}" fill-rule="evenodd">${inside(read(upper?'../branding/upper.svg':'lower.svg'))}</g>`
const symbols=['d','e','f-01','f-02','f']
const paths=id=>[...read(id+'/symbol.svg').matchAll(/ d="([^"]+)"/g)].map(m=>m[1])
function shape(id,color,phase='idle',t=0){
 return paths(id).map((d,i)=>{
 const j=id==='e'?[0,2,1,3][i]:i
 const u=Math.min(1,Math.max(0,(t-j*.095)/.69))
 const pulse=Math.sin(Math.PI*u)**2
 const [x,y]=({d:[[5,-13],[-16,0],[0,14]],e:[[-23,0],[23,0],[0,-22],[0,22]],f:[[-10,10],[-17,17],[10,-10]]}[id]||[[0,0],[0,0],[0,0]])[i]
 let shift=0,alpha=1
 switch(phase){
 case 'startup':shift=(1-u)**3;alpha=1-shift;break
 case 'ask':shift=-.6*(1-u)**3;alpha=.45+.55*u;break
 case 'process':shift=.34*pulse;alpha=1-.45*pulse;break
 case 'stream':shift=-.19*pulse;alpha=.62+.38*pulse;break
 case 'complete':shift=.24*(1-u)**2;alpha=.55+.45*u;break
 }
 return `<path d="${d}" fill-rule="evenodd" fill="${color}" opacity="${alpha}" transform="translate(${x*shift} ${y*shift})"/>`
 }).join('')
}
save('trials.png',png(svg(1000,320,bg(1000,320,paper)+symbols.map((id,i)=>group(32+i*200,28,1.35,shape(id,ink))).join('')+group(300,190,1.5,word(ink))),1000))
const finishes={obsidian:['#161719','#050506','#232427'],graphite:['#383b3c','#191b1e','#424648'],platinum:['#262729','#121314','#353638']}
const grid=[]
for(const [index,id] of [...'abcdef'].entries()){
 const x=400*(index%3),y=index<3?0:427
 let tile,lock
 if(index<3){
   tile=inside(read('../branding/'+id+'/app.svg'))
   lock=inside(read('../branding/'+id+'/lockup.svg'))
 }else{
 const k={d:4.58,e:4.87,f:4.8}[id],p=(1024-100*k)/2
 const lockup=(color,upper=false)=>group(0,0,1,shape(id,color))+group(117,upper?22:12,1,word(color,upper))
 lock=lockup(ink)
 for(const [style,[top,bottom,edge]] of Object.entries(finishes)){
 const tag=id+style
 const layers=`<defs>
 <linearGradient id="base${tag}" x2="0%" y2="100%"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
 <linearGradient id="metal${tag}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="35" y2="100"><stop stop-color="#efefea"/><stop offset=".43" stop-color="#cccac5"/><stop offset=".67" stop-color="#f6f4ed"/><stop offset="1" stop-color="#b7b8b8"/></linearGradient></defs>
 <rect x="95" y="95" width="834" height="834" rx="190" stroke="${edge}" stroke-width="5" fill="url(#base${tag})"/>`+group(p,p,k,shape(id,style==='platinum'?'url(#metal'+tag+')':paper))
 if(style==='graphite')tile=layers
 const master=svg(1024,1024,layers)
 save(id+'/'+style+'.svg',master)
 for(const n of [16,32,48,64,128,256,512,1024])save(id+'/'+style+'-'+n+'.png',png(master,n))
 }
 save(id+'/wordmark.svg',read('lower.svg'))
 save(id+'/lockup.svg',svg(325,100,lock))
 save(id+'/caps.svg',svg(360,100,lockup(ink,true)))
 save(id+'/dark.svg',svg(325,100,lockup(paper)))
 save(id+'/toolbar.svg',svg(18,18,group(0,0,.18,shape(id,paper))))
 save(id+'/trayTemplate.svg',svg(18,18,group(0,0,.18,shape(id,'black'))))
 save(id+'/transparent.png',png(read(id+'/symbol.svg'),1024))
 save(id+'/activity.svg',svg(24,24,group(0,0,.24,shape(id,'#b5d4bf'))))
 save(id+'/startup.svg',svg(640,320,bg(640,320,ink)+group(158,110,1,lockup(paper))))
 if(process.argv.includes('--motion')){
   const movie=(name,parts)=>{
    const frames=[]
    for(const [phase,count,active] of parts)for(let j=0;j<count;j++){
     const t=Math.min(1,j/active)
     const view=phase==='startup'?group(158,110,1,shape(id,paper,phase,t)+group(117,12,1,word(paper))):group(257,97,1.26,shape(id,phase==='complete'?'#b5d4bf':paper,phase,t))
     frames.push(png(svg(640,320,bg(640,320,ink)+view),640))
    }
    const r=spawnSync('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-vcodec','png','-i','pipe:0','-pix_fmt','yuv420p','-c:v','libx264','-crf','14','-movflags','+faststart',id+'/'+name+'.mp4'],{input:Buffer.concat(frames)})
    if(r.status!==0)throw Error(r.stderr.toString())
   }
   movie('startup',[['startup',48,17]])
   movie('activity',[['ask',30,12],['process',42,41],['stream',36,35],['stream',36,35],['complete',36,12]])
 }
 }
 const name=['A    Character','B    Cursor','C    Form','D    Living Glyph','E    Terminal Signature','F    Refined Form'][index]
 grid.push(group(x,y,1,group(47,0,.3,tile)+group(80,298,index===2?.66:.74,lock)+`<text x="200" y="401" text-anchor="middle" font-family="Helvetica" font-size="16" fill="#535354">${name}</text>`))
}
save('overview.png',png(svg(1200,864,bg(1200,864,'#ecebe6')+grid.join('')),1200))
