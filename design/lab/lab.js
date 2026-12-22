// All HTML fragments use fixed study fixtures. Input goes to textContent only.
const $ = s => document.querySelector(s)
const views = ['Home','Terminal','Split panes','Files & editor','Ask Husk','Composer','Task review','Settings','Appearance','Jump to','Docker','SSH','Notes','Detached Ask Husk']
const paths = [
'M3 10 12 3l9 7v10h-6v-7H9v7H3Z','M4 6l6 6-6 6m9 0h7','M3 4h18v16H3ZM12 4v16',
'M2 6h8l2 3h10v11H2Z','M4 5v14l6-7Zm16 0v14l-6-7Z','M4 20l1-5L17 3l4 4L9 19Z',
'M4 12l5 5L20 6','M3 6h18M3 18h18M8 3v6m8 6v6','M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18v18',
'M16 16l5 5M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14','M3 7l9-4 9 4v10l-9 4-9-4ZM3 7l9 4 9-4M12 11v10',
'M3 4h18v6H3Zm0 10h18v6H3ZM6 7h1m-1 10h1','M5 3h14v18H5ZM9 8h6m-6 4h5','M5 5h6M5 5v14h14v-6M14 3h7v7m0-7-10 10']
const icon = i => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[i]}"/></svg>`
const btn=(action,label,cls='')=>`<button data-do="${action}" class="${cls}">${label}</button>`
const nav=(i,label=views[i],cls='')=>btn(i,label,cls)
const mark='<span class="fold" aria-hidden="true"><i></i><i></i><i></i></span>'
const query=new URLSearchParams(location.search)
const stage=$('#stage'), mode=$('#concept'), screenMenu=$('#screen'), scenario=$('#scenario'), palette=$('#palette')
screenMenu.innerHTML=views.map((v,i)=>`<option value="${i}">${v}</option>`).join('')
mode.value=['A','B','C'].includes(query.get('d'))?query.get('d'):'A'
let view=Number(query.get('v'))||0, light=query.has('light'), compact=false, reduced=false
let rail=false, pane=0, model='Codex', decision='', file=0, collapsed=false, note=0, port=false
let draft='', message='', activity='', timer, response='', lastView=1
const buffers=['','']
const noteBuffers=[]
const names=['router.ts','cache.ts','router.test.ts','README.md']
const row=(dest,a,b)=>btn(dest,`<span>${a}</span><small>${b}</small>`,'row')
function route(i,focus=true){
  if(!Number.isInteger(i)||!views[i]) i=0
  if(palette.open) palette.close()
  if(i===9 && view!==9)lastView=view
  view=i
  scenario.selectedIndex=0
  render()
  if(focus) $('main')?.focus()
  if(i===9) jump()
}
function home(d){
 const recent=row(1,'lumen / relay','main · 2 panes')+row(11,'staging-eu','SSH · offline')+row(3,'horizon / web','Open files')
 const resume=nav(2,'Resume workspace ↗','primary')+nav(1,'New terminal')+nav(3,'Open folder')
 const actions=row(6,'Review cache patch','1 file')+row(12,'Release checklist','Note')+row(10,'Local services','Docker')
 const intro=`<div class="arrival">${mark} HUSK</div>`
 if(d==='A') return `<div class="landing">${intro}<h1>Resume relay<span>.</span></h1><p>Local workspace &nbsp; / &nbsp; main &nbsp; / &nbsp; 2 terminal panes</p><div class="actions">${resume}</div><div class="columns"><section><h2>Recent work</h2>${recent}</section><section><h2>Pick up here</h2>${actions}</section></div></div>`
 if(d==='B') return `<div class="landing">${intro}<h1>Good morning, Jules.</h1><div class="actions">${resume}</div><section class="sheet"><h2>Return to</h2>${recent}${actions}</section></div>`
 return `<div class="landing">${intro}<h1>Back to<br>relay<span>_</span></h1><div class="actions">${resume}</div><div class="columns"><section>${recent}</section><section>${actions}</section></div></div>`
}
function tree(){
 return `<section class="tree"><h2>relay <small>main</small></h2>${btn('folder',icon(3)+' src '+(collapsed?'＋':'−'))}
 ${names.map((n,i)=>collapsed&&i<3?'':btn('file'+i,icon(12)+n+(i===0?' •':''),view===3&&i===file?'active':'')).join('')}
 <h2>Workspace</h2>${row(2,'Shells','02')+row(6,'Changes','01')+row(12,'Notes','02')}</section>`
}
const outputs=[
`<em>~/lumen/relay</em>  main
<b>❯</b> git status --short
<span class="warn"> M</span> src/router.ts
?? src/router.test.ts

<b>❯</b> pnpm test --run

<em> RUN </em>  v4.1.0   ~/lumen/relay

<b> ✓</b> src/cache.test.ts    (12 tests)  32ms
<b> ✓</b> src/router.test.ts   (18 tests)  61ms
<b> ✓</b> src/metrics.test.ts   (6 tests)  14ms

 Test Files  <b>3 passed</b> (3)
      Tests  <b>36 passed</b> (36)
   Duration  412ms`,
`<b>❯</b> pnpm dev

<em>relay</em>    listening on :4310

GET /health     <b>200</b>   3ms
GET /v1/cache   <b>200</b>  18ms
GET /v1/keys    <b>200</b>  12ms`]
function term(i){
 return `<section class="terminal ${pane===i?'focused':''}"><div class="strip">${btn('pane'+i,icon(1)+(i?'Dev server':'Local shell')+(i===pane?' · focused':''))}${nav(view===2?1:2,view===2?'Expand ↗':'Split '+icon(2))}</div><pre>${outputs[i]}</pre>
 <label>❯ <input data-buffer="${i}" aria-label="Simulated shell ${i+1}" placeholder="Type here · preview only"></label></section>`
}
function editor(){
 const code=[
 'import { lookup } from "./cache"\n\nexport function route(key: string) {\n  const hit = lookup(key)\n  if (hit) return hit\n\n  return resolve(key)\n}',
 'const store = new Map()\n\nexport function lookup(key: string) {\n  return store.get(key)\n}',
 'it("reuses a cached value", () => {\n  expect(route("a")).toEqual("hit")\n})',
 '# Relay\n\nSmall, local routing service.\n\nRun pnpm test before submitting.'][file]
 return `<div class="editor"><div class="strip">src / ${names[file]}${nav(6,'Review edit ↗')}</div><pre>${code.split('\n').map((line,i)=>'<small>'+String(i+1).padStart(2)+'</small>   '+line.replace(/(import|export|function|return|const|if)/g,'<b>$1</b>')).join('\n')}</pre></div>`
}

function chat(){
 const detached=view===13
 return `<article class="chat">
 <div class="strip"><strong>${mark} Ask Husk</strong>${nav(detached?4:13,detached?'Dock ↙':'Detach ↗')}</div>
 <div class="transcript"><small>RELAY &nbsp; / &nbsp; Router performance</small>
 <p class="question">Where can we avoid redundant lookups?</p>
 <h2>Check the cache first.</h2>
 <p>In <code>src/router.ts</code>, a hit can return immediately. Keep the fallback for keys that aren't cached.</p>
 <pre><b>const</b> hit = lookup(key)
<b>if</b> (hit !== undefined) <b>return</b> hit</pre>
 ${nav(6,'Review proposed edit →','outline')}
 <p id="message"></p><p id="answer"></p></div>
 <section class="composer">
 <div class="strip"><small>relay / src/router.ts · 1 attachment</small>${nav(6,'Task →')}</div>
 <textarea aria-label="Ask Husk" placeholder="Ask about this file…"></textarea>
 <div class="strip">${nav(view===5?4:5,model+' ▾','outline')}<span role="status" id="activity"></span>${btn('send',activity?'Stop':'Send ↑','primary')}</div>
 ${view===5?`<div class="models"><h2>Model · simulated</h2>${['Codex','Claude Code','Gemini CLI','Kimi Code','API'].map(m=>row('model'+m,m,m===model?'Selected':'Preview')).join('')}</div>`:''}
 </section></article>`
}
function task(){
 return `<article class="page"><small>ASK HUSK &nbsp; / &nbsp; TASK 01</small><h1>Review one edit</h1>
 <p>Limit the change to <code>relay/src/router.ts</code>. No terminal or network access requested.</p>
 <pre>  const hit = lookup(key)
<span class="warn">− if (hit) return hit</span>
<b>+ if (hit !== undefined) return hit</b>

  return resolve(key)</pre>
 <h2 role="status">${decision||'Waiting for approval'}</h2><p>Simulation only. No files will change.</p>
 <div class="actions">${decision?btn('reset','Reset review'):btn('approve','Approve once','primary')+btn('reject','Reject','outline')}${nav(4,'Conversation')}</div></article>`
}
function settings(){
 return `<article class="page"><small>PERSONAL WORKSPACE</small><h1>${views[view]}</h1>
 ${view===7?row(8,'Appearance','Preview →')+row(1,'Terminal','View canvas →')+row(5,'Ask Husk','Model preview →')+row(11,'Connections','SSH →'):`<pre class="preview"><em>relay</em>   main
<b>❯</b> pnpm test
<b>✓</b> 36 passed</pre>
 ${row('theme','Surface',light?'Light':'Dark')+row('density','Density',compact?'Compact':'Comfortable')+row('motion','Motion',reduced?'Reduced':'System')}
 <div class="actions">${btn('resetlook','Reset preview','outline')+nav(7,'Back')}</div>`}
 <p>Preview only · your preferences are unchanged.</p></article>`
}
function other(){
 if(view===10)return `<article class="page"><small>DOCKER / LOCAL</small><h1>Containers</h1>
 ${row('ports','relay-api','Running · :4310')+row('ports','relay-redis','Running · :6379')+row('ports','worker','Exited · 0')}
 <details open><summary>Service detail</summary><pre>${port?'Ports    4310 → 4310\n         6379 → 6379':'relay-api  GET /health   200\nredis      Ready\nworker     Queue drained'}</pre></details>
 ${btn('ports',port?'Show logs':'Show ports','outline')}</article>`
 if(view===11)return `<article class="page"><small>SSH / SAVED HOST</small><h1>staging-eu</h1><p>deploy @ staging.example.invalid &nbsp; · &nbsp; 22</p><h2>Disconnected</h2>
 <p>No session is active. Check the destination before reconnecting.</p>${btn('inspect','Inspect connection','primary')}<p id="connection"></p></article>`
 return `<article class="page"><small>NOTES / RELAY</small><h1>${note?'Cache strategy':'Release checklist'}</h1>
 ${row('note',note?'Release checklist':'Cache strategy','Switch note →')}
 <textarea aria-label="Note">${note?'Preserve empty strings. Only fall back on undefined.':'01   Verify the cache patch\n02   Run the routing suite\n03   Check staging health'}</textarea>
 ${nav(6,'View patch →','outline')} <small>Preview draft · resets on reload</small></article>`
}
function body(d){
 if(scenario.selectedIndex){
 const copy=[[],['Nothing here yet','Start with a new local terminal.'],['Loading preview','Waiting for simulated workspace data.'],['Could not load preview','Fixture unavailable. Your workspace is unchanged.'],['Disconnected','The preview session is offline. Nothing was replayed.']][scenario.selectedIndex]
 return `<article class="page"><small>${views[view]}</small><h1>${copy[0]}</h1><p>${copy[1]}</p>${btn('retry','Restore fixture','primary')}</article>`
 }
 if(view===0) return home(d)
 if([1,2,9].includes(view))return `<div class="panes">${view===2?term(0)+term(1):term(pane)}</div>`
 if(view===3)return editor()
 if([4,5,13].includes(view))return chat()
 if(view===6)return task()
 if([7,8].includes(view))return settings()
 return other()
}
function shell(d){
 const main=`<main tabindex="-1">${body(d)}</main>`
 const links=[0,1,3,4,10,11,12,7].map(i=>`<button data-do="${i}" title="${views[i]}" aria-label="${views[i]}" aria-current="${i===view}">${icon(i)}<span>${views[i]}</span></button>`).join('')
 const status=`<footer>${view===11?'SSH · offline':'Local · relay'} <span>⑂ main</span>${nav(6,decision?'Review decision':'1 edit to review')}${nav(9,'Jump to  ⌘K')}</footer>`
 const tabs=`<div class="tabs">${[1,2,3,4].map(i=>nav(i,icon(i)+['','Shell','Split','router.ts •','Ask Husk'][i],view===i?'active':'')).join('')}</div>`
 const files=(view===3||((view===1||view===9)&&d==='A'))?tree():''
 const title=`<header class="bar"><span class="lights" aria-hidden="true">● ● ●</span>${nav(0,mark+' HUSK')}<b>relay</b>${nav(9,icon(9)+' Jump to…')}${nav(4,'Ask Husk')}</header>`
 if(view===13)return `<div class="detached">${main}</div>`
 if(d==='A')return `${title}<div class="desk"><nav>${btn('rail',rail?'←':'→')}${links}</nav>${files}<div class="area">${view?tabs:''}${main}</div></div>${status}`
 if(d==='B')return `${title}<div class="desk"><nav>${links}</nav><div class="area">${view?tabs:''}<div class="desk">${files}${main}</div></div></div>${status}`
 return `<div class="desk"><nav>${nav(0,'H<span>USK</span>','word')}${links}</nav><div class="area"><header class="mono"><small>${String(view+1).padStart(2,"0")} / RELAY</small>${views[view]}${nav(9,'⌘ K')}</header><div class="desk">${files}${main}</div>${status}</div></div>`
}

function render(){
 screenMenu.value=view
 document.body.className=[mode.value,light?'light':'',compact?'compact':'',reduced?'still':'',rail?'wide':''].join(' ')
 $('#theme').textContent=light?'Dark':'Light'
 $('#motion').textContent=reduced?'System motion':'Reduce motion'
 stage.innerHTML=shell(mode.value)
 stage.querySelectorAll('[data-buffer]').forEach(el=>el.value=buffers[el.dataset.buffer])
 if($('.page textarea')&&noteBuffers[note]!=null)$('.page textarea').value=noteBuffers[note]
 if($('.composer')){
   $('.composer textarea').value=draft
   $('#message').textContent=message
   $('#answer').textContent=response
   $('#activity').textContent=activity
 }
}
function jump(){
 palette.innerHTML=`<input aria-label="Search screens" placeholder="Find a workspace action…" autofocus><section>${views.map((v,i)=>i===9?'':row(i,v,'↗')).join('')}</section>`
 palette.showModal()
 const input=palette.querySelector('input')
 input.oninput=()=>palette.querySelectorAll('button').forEach(b=>b.hidden=!b.textContent.toLowerCase().includes(input.value.toLowerCase()))
 palette.onkeydown=e=>{
   const items=[input,...palette.querySelectorAll('button:not([hidden])')]
   if(e.key==='Enter'&&e.target===input)items[1]?.click()
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){
     e.preventDefault()
     items[(items.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus()
   }
 }
}
palette.oncancel=()=>route(lastView)
function send(){
 clearTimeout(timer)
 if(activity){activity='';response='Cancelled · simulation';render();return}
 if(!draft.trim()){ $('.composer textarea').focus();return }
 message=draft;draft='';response='';activity='Thinking · demo'
 $('.composer textarea').value=''
 $('#message').textContent=message
 const refresh=()=>{
   if(!$('#activity'))return
   $('#answer').textContent=response
   $('#activity').textContent=activity
   $('[data-do=send]').textContent=activity?'Stop':'Send ↑'
 }
 refresh()
 timer=setTimeout(()=>{
   activity='Streaming · demo';response='Use an explicit check.';refresh()
   timer=setTimeout(()=>{activity='';response+=' Verify empty strings in router.test.ts. (Fixture reply)';refresh()},900)
 },850)
}
function act(a){
 if(!a)return
 if(/^\d+$/.test(a))return route(+a)
 if(a.startsWith('file')){file=+a.slice(4);return route(3)}
 if(a.startsWith('model')){model=a.slice(5);return route(4)}
 if(a.startsWith('pane')){
   pane=+a.slice(4)
   document.querySelectorAll('.terminal')[view===2?pane:0].querySelector('input').focus()
   return
 }
 switch(a){
   case 'theme': light=!light;break
   case 'motion': reduced=!reduced;break
   case 'density': compact=!compact;break
   case 'resetlook': compact=light=reduced=false;break
   case 'rail': rail=!rail;break
   case 'folder': collapsed=!collapsed;break
   case 'send': return send()
   case 'approve': decision='Approved in preview · not applied';break
   case 'reject': decision='Rejected · no changes';break
   case 'reset': decision='';break
   case 'note': note=1-note;break
   case 'ports': port=!port;break
   case 'inspect': $('#connection').textContent='Fixture only · no network request or saved credentials.';return
   case 'retry': scenario.selectedIndex=0;break
   default:return
 }
 render()
 if(a==='retry'&&view===9)jump()
 stage.querySelector('[data-do="'+a+'"]')?.focus()
}
document.onclick=e=>act(e.target.closest('button')?.dataset.do)
document.oninput=e=>{
 if(e.target.matches('.composer textarea'))draft=e.target.value
 if(e.target.matches('.page textarea'))noteBuffers[note]=e.target.value
 if(e.target.matches('[data-buffer]'))buffers[e.target.dataset.buffer]=e.target.value
}
document.onfocusin=e=>{
 if(e.target.matches('.terminal input')){
   document.querySelectorAll('.terminal').forEach((el,i)=>{
     const on=el.contains(e.target)
     el.classList.toggle('focused',on)
     if(on&&view===2)pane=i
     el.querySelector('button').innerHTML=icon(1)+((view===2?i:pane)?'Dev server':'Local shell')+(on?' · focused':'')
   })
 }
}
document.onkeydown=e=>{
 if((e.metaKey||e.ctrlKey)&&e.key==='Enter'&&e.target.matches('.composer textarea'))send()
 if(mode.value==='C'&&e.altKey&&/^[1-8]$/.test(e.key))route([0,1,3,4,10,11,12,7][+e.key-1])
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(!palette.open)route(9)}
 if(e.key==='Escape'&&!palette.open&&view!==0)route(0)
 if(e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault();mode.selectedIndex=(mode.selectedIndex+(e.key==='ArrowLeft'?2:1))%3;render()
 }
}
mode.onchange=render
screenMenu.onchange=()=>route(+screenMenu.value)
scenario.onchange=render
$('#theme').onclick=()=>act('theme')
$('#motion').onclick=()=>act('motion')
route(view,false)
