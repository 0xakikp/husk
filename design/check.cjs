// Run after capture.cjs. Only the local board and prototypes are opened.
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const url = pathToFileURL(join(__dirname,'review/transformation/index.html')).href
async function run(){
  const browser=await chromium.launch({channel:'chrome'})
  try{
    console.log(browser.version())
    const page=await browser.newPage({viewport:{width:1360,height:800}})
    const errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.goto(url)
    for(let i=0;i<17;i++){
      await page.selectOption('#screen',String(i))
      await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())))
      assert.equal(await page.locator('#comparison img').count(),3)
    }
    const targets=await page.locator('#comparison a:nth-of-type(2)').evaluateAll(links=>links.map(a=>a.href))
    assert.equal(targets.length,3)
    for(const target of targets){
      await page.goto(target)
      assert.equal(await page.locator('.terminal').count(),2)
      await page.selectOption('#screen','4')
      await page.fill('.composer textarea','test fixture')
      await page.click('.chat [data-do="13"]')
      assert.equal(await page.inputValue('.composer textarea'),'test fixture')
      await page.click('.chat [data-do="4"]')
      assert.equal(await page.inputValue('.composer textarea'),'test fixture')
      await page.selectOption('#screen','8')
      await page.click('[data-do="density"]')
      assert.equal(await page.locator('body.compact').count(),1)
      await page.click('[data-do="resetlook"]')
      assert.equal(await page.locator('body.compact').count(),0)
      const samples=await page.evaluate(async()=>{
        const values=[]
        const picker=document.querySelector('#screen')
        for(let i=0;i<42;i++){
          picker.value=i%14===9?'1':String(i%14)
          const start=performance.now()
          picker.dispatchEvent(new Event('change'))
          document.querySelector('main').getBoundingClientRect()
          values.push(performance.now()-start)
          await new Promise(requestAnimationFrame)
        }
        return values.sort((a,b)=>a-b)
      })
      console.log(await page.inputValue('#concept'),'render+layout ms p50 / p95',samples[20].toFixed(2),samples[39].toFixed(2))
    }
    assert.deepEqual(errors,[])
    console.log('Board and draft checks passed')
  } finally { await browser.close() }
}
run().catch(error=>{ console.error(error);process.exitCode=1 })
