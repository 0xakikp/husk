const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
const {join}=require('node:path')
const assert=require('node:assert/strict')
const {spawn}=require('node:child_process')
const dir=join(__dirname,'review/transformation/core')
const url=pathToFileURL(join(__dirname,'core/index.html')).href
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function run(){
 const browser=await chromium.launch({channel:'chrome',args:['--window-size=1540,1080']})
 try{
  const page=await browser.newPage({viewport:{width:1380,height:850}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(url+'?view=work')
  await page.evaluate(()=>document.fonts.ready)
  console.log(await page.evaluate(()=>[...document.fonts].map(f=>[f.family,f.status])))
  if(process.argv.includes('--sample')){
   await page.screenshot({path:join(dir,'workspace.png')})
  }else await review(page)
  console.log(errors)
  assert.equal(errors.length,0)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})

// A timestamped series of compositor changes. Hold the last frame on unchanged intervals.
async function record(page,name,perform){
 const session=await page.context().newCDPSession(page)
 const frames=[]
 session.on('Page.screencastFrame',event=>{
   session.send('Page.screencastFrameAck',{sessionId:event.sessionId}).catch(()=>{})
   frames.push({time:event.metadata.timestamp,bytes:Buffer.from(event.data,'base64')})
 })
 await session.send('Page.startScreencast',{format:'jpeg',quality:92,everyNthFrame:1})
 await wait(150)
 await perform()
 await wait(450)
 const end=Date.now()/1000
 await session.send('Page.stopScreencast')
 await session.detach()
 assert(frames.length>4)
 const video=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','30','-i','-','-vf','crop=1280:800:0:0','-pix_fmt','yuv420p','-c:v','libx264','-preset','fast','-crf','18','-movflags','+faststart',join(dir,name+'.mp4')],{stdio:['pipe','ignore','inherit']})
 video.stdin.on('error',e=>console.error(e.message))
 const finished=new Promise(resolve=>video.on('exit',resolve))
 let cursor=0
 const length=end-frames[0].time
 assert(length>0&&length<60)
 for(let i=0;i<length*30;i++){
   while(frames[cursor+1]&&frames[cursor+1].time<=frames[0].time+i/30)cursor++
   if(!video.stdin.write(frames[cursor].bytes))await new Promise(r=>video.stdin.once('drain',r))
 }
 video.stdin.end()
 assert.equal(await finished,0)
 console.log(name,frames.length,'updates',length.toFixed(1),'seconds')
}
async function review(page){
 const click=async a=>page.locator('[data-act="'+a+'"]:visible').first().click({timeout:2200})
 const snap=async name=>{
   await wait(500)
   await page.screenshot({path:join(dir,name+'.png')})
   const bad=await page.evaluate(()=>['body','#desk','#title','footer','main','.composer','.landing'].filter(s=>document.querySelector(s).scrollWidth>document.querySelector(s).clientWidth+2))
   if(bad.length)console.log(name,bad)
 }
 await snap('workspace')
 await click('zen');await snap('focus');await click('zen')
 await click('split');await click('focus:1');await snap('split')
 await click('ask');await snap('ask')
 await click('studio');await snap('studio')
 await click('home');await snap('home')
 await click('jump');await snap('jump');await page.keyboard.press('Escape')

 const key=k=>page.keyboard.press(k)
 const goto=async view=>{await page.goto(url+'?view='+view);await page.evaluate(()=>document.fonts.ready)}
 await goto('work')
 for(const style of ['Carbon','Glass','Noir']){
   await page.goto(url+'?view=work&material='+style)
   await snap(style)
 }
 await goto('work')
 await page.locator('#side .identity').screenshot({path:join(dir,'identity.png')})
 await page.locator('.outline').screenshot({path:join(dir,'outline.png')})
 await page.fill('#pane0 input','git diff')
 await click('split')
 await click('focus:1')
 await click('paneChat')
 assert.match(await page.innerText('#transcript'),/Two requests/)
 await page.fill('textarea','Preserve this draft')
 await click('work')
 assert.equal(await page.inputValue('#pane0 input'),'git diff')
 await click('ask')
 assert.equal(await page.inputValue('textarea'),'Preserve this draft')
 await click('send')
 await click('send')
 assert.match(await page.innerText('#state'),/Cancelled/)
 await key('Meta+k')
 await page.fill('#jump input','smoke')
 await key('Enter')
 assert.match(await page.innerText('#detail'),/Workflow preview/)
 await key('Escape')
 await goto('ask')
 await page.locator('.composer').screenshot({path:join(dir,'composer.png')})
 await page.locator('.thread table').screenshot({path:join(dir,'table.png')})
 await page.setViewportSize({width:820,height:600})
 for(const view of ['work','ask','home','studio']){
   await goto(view)
   await snap('small-'+view)
 }
 await page.setViewportSize({width:1680,height:1000})
 await goto('work');await snap('wide')
 await page.setViewportSize({width:1280,height:800})
 const bounds=await page.context().newCDPSession(page)
 const {windowId}=await bounds.send('Browser.getWindowForTarget')
 await bounds.send('Browser.setWindowBounds',{windowId,bounds:{width:1540,height:1080}})
 await bounds.detach()
 await page.emulateMedia({reducedMotion:'reduce'})
 await goto('home')
 await click('work');await click('split');await click('ask')
 assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
 await page.emulateMedia({reducedMotion:'no-preference'})
 if(process.argv.includes('--still'))return
 await page.goto('about:blank')
 await wait(450)
 await record(page,'session',async()=>{
   await goto('home');await wait(1450)
   await click('work');await wait(900)
   await key('Meta+b');await wait(650)
   await key('Meta+b');await wait(750)
   await click('split');await wait(950)
   await click('focus:1');await wait(850)
   await click('paneChat');await wait(850)
   await page.click('textarea');await wait(500)
 })
 await goto('ask')
 await record(page,'intelligence',async()=>{
   await page.selectOption('[aria-label=Mode]','Task')
   await page.click('textarea')
   await page.keyboard.type('Check the fallback for empty values.',{delay:34})
   await click('send')
   await wait(3500)
   assert.match(await page.innerText('#state'),/Awaiting approval/)
   await click('review');await wait(1300)
   await click('reject');await wait(800)
   await page.fill('textarea','Explain the change')
   await click('send');await wait(900)
   await click('send');await wait(600)
 })
 await goto('work')
 await record(page,'appearance',async()=>{
   await key('Meta+k');await wait(750)
   await key('Escape');await wait(480)
   await key('Meta+k');await page.keyboard.type('appearance',{delay:80})
   await wait(430);await key('Enter');await wait(750)
   for(const [k,v] of [['Material','Glass'],['Accent','Clay'],['Wallpaper','Linen'],['Material','Noir']]){
     await page.selectOption('#s'+k+' select',v);await wait(650)
   }
   await click('replay');await wait(600)
   await click('work')
 })
}
