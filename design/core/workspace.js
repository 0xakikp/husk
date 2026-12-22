// CORE • fixtures only. Interpolate trusted templates, never user-entered text.
const $=s=>document.querySelector(s)
const all=s=>[...document.querySelectorAll(s)]
const paths={
 husk:'M3 4h4v7l4-4v5l-4 4v4H3zM21 20h-4v-7l-4 4v-5l4-4V4h4z',
 home:'M3 10l9-7 9 7v10h-7v-6h-4v6H3z',
 folder:'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
 file:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h4',
 search:'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0',
 terminal:'M4 5l7 7-7 7m9 0h7',close:'M6 6l12 12M18 6L6 18',
 split:'M3 4h18v16H3ZM12 4v16',panel:'M3 4h18v16H3ZM9 4v16',
 branch:'M6 7v10m0-1c0-7 12-1 12-9M8 5a2 2 0 1 0-4 0 2 2 0 1 0 4 0M8 19a2 2 0 1 0-4 0 2 2 0 1 0 4 0M20 5a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
 note:'M5 3h15v18H5zM3 7h4m-4 5h4m-4 5h4M11 8h5m-5 4h4',
 remote:'M3 4h18v6H3zM3 14h18v6H3zM6 7h2m-2 10h2',
 flow:'M3 3h7v7H3zM14 14h7v7h-7zM6 10v5q0 3 3 3h5',
 settings:'M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 add:'M5 12h14M12 5v14',next:'M5 12h14m-6-6 6 6-6 6',down:'M6 9l6 6 6-6',
 focus:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
 send:'M12 20V4M5 11l7-7 7 7',back:'M19 12H5l6-6m-6 6 6 6',
 book:'M6 3h12v18l-6-4-6 4z',box:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10',
 display:'M3 4h18v13H3ZM9 21h6m-3-4v4',
 clock:'M21 12A9 9 0 1 1 3 12a9 9 0 1 1 18 0M12 7v5l4 2',
 check:'M4 12l5 5L20 6',edit:'M4 20l5-1L21 7l-4-4L5 15Z',
}
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`
const glyph='<span class="glyph" aria-hidden="true"><i></i><i></i><i></i></span>'
const button=(id,text,cls='')=>`<button data-act="${id}" class="${cls}">${text}</button>`
const tool=(id,k,label)=>`<button data-act="${id}" title="${label}" aria-label="${label}">${icon(k)}</button>`
const line=(id,k,text,hint='')=>button(id,icon(k)+'<span>'+text+'</span><small>'+hint+'</small>','line')
const word=`<span class="word">${icon('husk')}HUSK</span>`
const jump=$('#jump'),detail=$('#detail')
const files=['src','api','cache','index.ts','request-coalescing.ts','stale-while-revalidate.ts','router.ts','server.ts','tests','cache.integration.test.ts','router.test.ts','scripts','.env.example','package.json','pnpm-lock.yaml','README.md']
const folders=[0,1,2,8,11]
const tabs=['Relay','Dev server','Tests','router.ts']
const projectNames=['relay','atlas-web','studio-kit']
let project=0, tab=0, split=false, zen=false, hiddenSide=false, current='home'
$('#title').innerHTML=`<div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
${button('home',word)}${button('projects',icon('folder')+'<strong id="project">relay</strong>'+icon('down'))}
${button('jump',icon('search')+'<span>Find a file or action</span><kbd>⌘ K</kbd>','find')}
${button('ask',glyph+'<span>Ask Husk</span>','askButton')}${tool('studio','settings','Settings & Appearance')}`
$('nav').innerHTML=[
 ['home','home','Home'],['work','terminal','Terminal'],['files','folder','Files'],['git','branch','Source control'],
 ['remote','remote','SSH connections'],['notes','note','Notes'],['flows','flow','Saved workflows'],['tools','box','Developer tools']
].map(a=>tool(...a)).join('')+tool('sidebar','panel','Toggle sidebar')
$('footer').innerHTML=`<a href="../review/transformation/index.html">CORE · Simulation</a>
${button('projects',icon('display')+'Local')+button('git',icon('branch')+'main &nbsp; +2')+button('flows','2 sessions')}<span></span>
${button('help','Shortcuts')+button('studio','Carbon','material')}`
function explorer(){
 return `<button data-act="projects" class="identity"><strong>${projectNames[project][0].toUpperCase()}</strong><span>${projectNames[project]}<small>${icon('branch')} main · Local</small></span>${icon('down')}</button>
 <div class="row"><h2>Files</h2>${tool('jump','search','Find file')}${tool('sidebar','panel','Hide files')}</div>
 <div class="scroll tree">${files.map((f,i)=>{
 const depth=[1,2,2,3,3,3,2,2,1,2,2,1,1,1,1,1][i]
 const dir=folders.includes(i)
 const symbol=dir?icon('folder'):f.endsWith('.ts')?'<b>TS</b>':icon('file')
 return `<button data-act="file:${i}" data-level="${depth}" title="${f}" class="${dir?'directory':''} ${i===6?'selected':''}">${symbol}<span>${f}</span>${[6,10].includes(i)?'<em>M</em>':''}</button>`
 }).join('')}</div>
 <div class="shelf"><h3>Working notes</h3>${line('notes','note','Cache rollout')+line('flows','flow','Run smoke tests')}</div>`
}
const prompt=`<span class="cwd">~/dev/<span class="projectName">relay</span></span>  <span class="dim">main</span>`
const outputs=[
`${prompt}
<b id="statusCommand">❯</b> git status --short
 <em>M</em> src/router.ts
 <em>M</em> tests/router.test.ts

<b id="testCommand">❯</b> pnpm test --run

 <strong>RUN</strong>  v4.1.0  <span class="dim">~/dev/<span class="projectName">relay</span></span>

 <b>✓</b> tests/cache.integration.test.ts  <span class="dim">(12 tests)   38ms</span>
 <b>✓</b> tests/router.test.ts             <span class="dim">(18 tests)   64ms</span>
 <b>✓</b> tests/server.test.ts             <span class="dim">(6 tests)    12ms</span>

 Test Files  <b>3 passed</b> (3)
      Tests  <b>36 passed</b> (36)
   Duration  428ms

${prompt}`,
`${prompt}
<b>❯</b> pnpm dev

 <strong>relay</strong>  listening on localhost:4310
 <span class="dim">watching src/**/*.ts</span>

<span class="dim">14:06:10</span>  GET /health    <b>200</b>   3ms
<span class="dim">14:06:12</span>  GET /assets    <b>200</b>  18ms
<span class="dim">14:06:12</span>  GET /assets    <b>200</b>   2ms
<span class="dim">14:06:22</span>  GET /v1/keys   <b>200</b>   8ms
<span class="dim">14:06:26</span>  GET /health    <b>200</b>   2ms

<em>cache</em>  coalesced 3 requests

${prompt}`,
`${prompt}
<b>❯</b> pnpm test router

<b>✓</b> returns a cached response
<b>✓</b> refreshes a stale response
<b>✓</b> keeps empty string values

<b>18 passed</b> in 64 ms

${prompt}`,
`<span class="dim">src / router.ts   ·   preview</span>

<b>import</b> { lookup } from "./cache"

<b>export function</b> route(key: string) {
  <b>const</b> hit = lookup(key)
  <b>if</b> (hit) <b>return</b> hit
  <b>return</b> resolve(key)
}`]
function pane(i){
 return `<article id="pane${i}" class="pane">
 <div class="row">${button('focus:'+i,icon('terminal')+'<span></span>')}${tool('expand:'+i,'focus','Expand this pane')}</div>
 <div class="scroll"><pre></pre><label><b>❯</b><input aria-label="Shell ${i+1} · simulation" autocomplete="off" spellcheck="false"></label></div>
 </article>`
}
$('#work').innerHTML=`<div class="bar"><div id="tabs"></div>${tool('new','add','New preview tab')}
 <span></span>${tool('outline','clock','Command outline')}${tool('split','split','Toggle split panes')}${tool('zen','focus','Focus terminal')}</div>
 <div class="panes">${pane(0)+pane(1)}
 <section class="outline"><div class="row"><h2>Session outline</h2>${tool('outline','close','Hide outline')}</div>
 <h3>Local shell</h3>
 ${line('jump:status','check','git status --short','14:05')+line('jump:test','check','pnpm test --run','14:06')}
 <section class="insight"><h2>36 tests passed</h2><p>3 files · 428 ms</p>
 ${button('ask',glyph+'Review coverage')}</section>
 <h3>Changed files</h3>${line('file:6','file','router.ts','M')+line('file:10','file','router.test.ts','M')}
 </section></div>
 <div class="context row"></div>`
const buffers=[]
let selectedPane=0
let outline=true
function updateWork(){
 $('.outline').hidden=!outline||split||zen||tab!==0
 $('[data-act=outline]').hidden=split||tab!==0||zen
 $('#tabs').innerHTML=tabs.map((n,i)=>button('tab:'+i,icon(i===3?'file':'terminal')+(i===0?projectNames[project]:n)+(i===1?' <b>●</b>':i===3?' •':''),tab===i?'active':'')).join('')
 $('#work').classList.toggle('split',split)
 $('#pane1').hidden=!split
 all('.pane').forEach((p,i)=>{
   const index=i?1:tab
   if(p.dataset.tab!==String(index)){
     p.querySelector('pre').innerHTML=outputs[index]??prompt
     p.dataset.tab=index
   }
   p.querySelector('.row span').textContent=(tabs[index]||'Shell')+(selectedPane===i?' · focused':'')
   p.querySelector('label').hidden=index===3
   const input=p.querySelector('input')
   input.value=buffers[index]||''
   input.dataset.buffer=index
   p.classList.toggle('focused',i===selectedPane)
 })
 all('.projectName').forEach(el=>el.textContent=projectNames[project])
 $('.context').innerHTML=split?glyph+'<span>'+(selectedPane?'Dev server · Compare repeated requests':tab===2?'Router tests · Inspect assertions':'Tests passed · Review uncovered cases')+'</span>'+button('paneChat','Ask about pane →'):
 icon('terminal')+'<span>'+(tab===3?'Read-only preview':'zsh &nbsp; / &nbsp; Local shell')+'</span>'+button('notes',icon('note')+'Notes')+button('paneChat',glyph+'Explain output')
}
