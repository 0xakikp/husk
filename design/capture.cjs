// Optional local review harness. No server, user profile, real IPC or external network.
const { chromium } = require('playwright')
const { join, resolve, sep } = require('node:path')
const fs = require('node:fs')
const out = join(__dirname,'review/transformation')
const dist = resolve(__dirname,'../dist')
async function studies(browser) {
  const {pathToFileURL}=require('node:url')
  const {spawn}=require('node:child_process')
  const assert=require('node:assert/strict')
  const url=pathToFileURL(join(__dirname,'lab/index.html')).href
  for(const d of 'ABC'){
    const page=await browser.newPage({viewport:{width:1320,height:820}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.goto(url+'?d='+d)
    const change=i=>page.selectOption('#screen',String(i))
    const click=a=>page.locator('[data-do="'+a+'"]:visible').first().click({timeout:2500})
    const snap=async name=>{
      await page.waitForTimeout(500)
      await page.screenshot({path:join(out,d+'-'+name+'.png')})
      const overflow=await page.evaluate(()=>Array.from(document.querySelectorAll('body,#tools,#stage,main,.desk,nav,.area,.chat')).filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className||el.tagName))
      if(overflow.length)console.log(d,name,overflow)
    }
    for(let i=0;i<14;i++){
      await change(i)
      await snap(i)
      if(i===9)await page.keyboard.press('Escape')
    }
    await change(1)
    await page.keyboard.press('Meta+k')
    await page.fill('dialog input','task')
    await page.keyboard.press('Enter')
    assert.equal(await page.inputValue('#screen'),'6')
    await click('reject')
    assert.match(await page.innerText('main'),/Rejected/)
    await click('reset')
    await change(2)
    await click('pane1')
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Simulated shell 2')
    await page.click('#theme')
    await snap('light')
    await page.click('#theme')
    await change(4)
    await page.fill('.composer textarea','Review the fallback')
    await click('send')
    await click('send')
    assert.match(await page.innerText('#answer'),/Cancelled/)
    await page.reload()
    await page.setViewportSize({width:1680,height:1050})
    await change(1)
    await snap('wide')
    await page.setViewportSize({width:760,height:550})
    await change(3)
    await snap('small')
    await page.emulateMedia({reducedMotion:'reduce'})
    for(let i=0;i<14;i++){
      await change(i)
      assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
      assert.equal(await page.evaluate(()=>document.body.scrollWidth>innerWidth),false)
      if(i===9)await page.keyboard.press('Escape')
      for(const label of ['Loading','Empty','Error','Disconnected']){
        await page.selectOption('#scenario',{label})
        assert.equal(await page.locator('[data-do=retry]').count(),1)
      }
    }
    assert.deepEqual(errors,[])
    await page.emulateMedia({reducedMotion:'no-preference'})
    await page.setViewportSize({width:1080,height:680})
    await change(0)
    const video=spawn('ffmpeg',['-loglevel','error','-y','-f','image2pipe','-framerate','12','-i','-','-pix_fmt','yuv420p','-c:v','libx264','-crf','19',join(out,d+'.mp4')],{stdio:['pipe','ignore','inherit']})
    const finished=new Promise(resolve=>video.on('exit',resolve))
    let recording=true
    const frames=(async()=>{
      const start=Date.now()
      for(let i=1;recording;i++){
        video.stdin.write(await page.screenshot({type:'jpeg',quality:90}))
        await page.waitForTimeout(Math.max(1,start+i*1000/12-Date.now()))
      }
      video.stdin.end()
    })()
    for(const i of [0,2,4,5,6]){
      await change(i);await page.waitForTimeout(820)
    }
    await click('reject');await page.waitForTimeout(750)
    await page.keyboard.press('Meta+k');await page.waitForTimeout(550)
    await page.fill('dialog input','appearance');await page.waitForTimeout(420)
    await page.keyboard.press('Enter');await page.waitForTimeout(750)
    await click('theme');await page.waitForTimeout(750)
    recording=false
    await frames
    assert.equal(await finished,0)
    console.log(d,'captured')
    await page.close()
  }
}
async function baseline(browser) {
  const page = await browser.newPage({viewport:{width:1320,height:820}})
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const path = resolve(dist,'.'+url.pathname)
    if(url.host !== 'localhost' || !path.startsWith(dist+sep) || !fs.existsSync(path)) return route.abort()
    return route.fulfill({path})
  })
  page.on('pageerror',e=>console.log(e.message.slice(0,130)))
  await page.addInitScript(()=>{
    window.__TAURI_INTERNALS__={
      metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},
      transformCallback:()=>1,unregisterCallback:()=>{},convertFileSrc:()=>"",
      invoke:async cmd=>{
        if(cmd==='plugin:event|listen') return 1
        throw Error("Unavailable in preview: "+cmd)
      }
    }
  })
  await page.goto('http://localhost/index.html')
  await page.waitForTimeout(3000)
  console.log('Browser baseline', (await page.locator('body').innerText()).slice(0,130))
  await page.screenshot({path:join(out,'baseline.png')})
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  await page.screenshot({path:join(out,'shell.png')})
  await page.close()
}
async function run() {
  const browser = await chromium.launch({channel:'chrome',headless:true})
  try {
    if(process.argv.includes('--baseline')) await baseline(browser)
    else await studies(browser)
  } finally { await browser.close() }
}
run().catch(e=>{ console.error(e); process.exitCode=1 })
