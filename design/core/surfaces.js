const conversations=['Review cache coverage','Explain the dev server log','Preserve cached values','Release checklist','Trace a slow request']
let conversation=0
function sidebar(view){
 if(view==='work')return explorer()
 if(view==='ask')return `<div class="row"><h2>Conversations</h2>${tool('newChat','edit','New conversation')}</div>
 <div class="scroll"><h3>Today</h3>${conversations.map((name,i)=>(i===2?'<h3>Earlier this week</h3>':'')+line('chat:'+i,'terminal',name)).join('')}</div>
 <div class="shelf"><h3>Workspace</h3>${line('projects','folder',projectNames[project])}${line('review','edit','Patch review',decision||'Pending')}</div>`
 if(view==='studio')return `<div class="row"><h2>Settings</h2></div><h3>Personal</h3>
 ${line('studio','settings','Appearance')+line('fonts','terminal','Terminal type')+line('spacing','panel','Layout & motion')}<h3>Workspace</h3>
 ${line('work','folder','Files & terminal')+line('ask','edit','Ask Husk')+line('remote','remote','Connections')}`
 return `<div class="row"><h2>Workspaces</h2>${tool('projects','add','Choose a folder')}</div>
 ${projectNames.map((n,i)=>line('project:'+i,'folder',n,project===i?'Current':'')).join('')}
 <h3>Connections</h3>${line('remote','remote','staging-eu','SSH')+line('remote','remote','build-west','SSH')}
 <div class="shelf"><h3>Saved workflows</h3>${line('flows','flow','Smoke tests')+line('flows','flow','Preview release')}</div>`
}
const home=$('#home')
home.innerHTML=`<div class="landing"><div class="row hello">${word}<span></span><small>Tuesday, 22 December</small></div>
<h1>Good afternoon, Jules.</h1>
<div class="resume"><section><h3>Continue working</h3>
<h2 class="projectName">relay</h2>
<p>main &nbsp; · &nbsp; 2 shells &nbsp; · &nbsp; 2 changed files</p>
${button('work','Return to workspace '+icon('next'),'primary')}</section>
<button class="mini" data-act="resumeSplit" aria-label="Resume split workspace">
<span>${icon('terminal')} Local shell<code>❯ pnpm test<br><b>✓ 36 passed</b></code></span>
<span>${icon('terminal')} Dev server<code>❯ pnpm dev<br>localhost:4310</code></span></button></div>
<div class="actions">${button('new',icon('add')+'New terminal')+button('projects',icon('folder')+'Open folder')+button('jump',icon('search')+'Find anything <kbd>⌘ K</kbd>')}</div>
<div class="columns"><section><h3>Open sessions</h3>${line('tab:0','terminal','Local shell','zsh')+line('tab:1','terminal','Dev server',':4310')+line('tab:2','check','Test run','36 passed')}</section>
<section><h3>Pick up here</h3>${line('review','edit','Cache fallback','Review')+line('ask','terminal','Review coverage','Ask Husk')+line('notes','note','Cache rollout','Notes')}</section></div></div>`
let decision='', activity='Idle', timers=[]
const histories=[
 ['Are the cache tests enough for this change?','One case is still missing.','All 36 tests passed, but an empty string is a valid cached value. A truthiness check sends it back to the resolver.','const hit = lookup(key)\nif (hit !== undefined) return hit'],
 ['Why did /assets run twice?','Two requests, one cache.','The second response took 2 ms. The sample shows repeated requests, not necessarily a duplicate fetch.','GET /assets  200  18ms\nGET /assets  200   2ms'],
 ['Can a hit be false?','Check presence, not truthiness.','Treat undefined as a missing entry. Preserve valid empty values.','if (hit !== undefined) return hit'],
 ['What is left before release?','Review the pending patch.','Check staging, rerun the router suite and update the release notes.','pnpm test router'],
 ['How can I narrow the search?','Compare the request times.','Look at the two /assets responses before changing the resolver.','18ms → 2ms']
]
const drafts={}, responses={}
const ask=$('#ask')
ask.innerHTML=`<div class="bar">${button('work',icon('back')+'Terminal')}<span></span>${button('review','Review patch','reviewLabel')}</div>
<div class="thread scroll"><article id="transcript"></article></div>
<section class="composer"><div class="row"><strong>${glyph} Ask Husk</strong><span id="state" role="status"></span>${button('attach',icon('add')+'Context')}</div>
<div id="attachments"></div><textarea rows="2" aria-label="Message Ask Husk" placeholder="Ask about this workspace…"></textarea>
<div class="row"><select aria-label="Agent"><option>Code</option><option>Reviewer</option><option>Docs</option></select>
<select aria-label="Model and provider"><option>Codex · GPT-5</option><option>Claude Code · Sonnet</option><option>Gemini CLI · Pro</option><option>Kimi Code · K2</option></select>
<span></span><select aria-label="Mode"><option>Ask</option><option>Task</option></select>${button('send','Send ↑','primary')}</div></section>`
const message=$('.composer textarea')
const attachments=new Set(['src/router.ts','Test output'])
function chips(){
 $('#attachments').innerHTML=[...attachments].map(a=>button('remove:'+a,a+' ×')).join('')
}
function showConversation(){
 const [q,title,text,snippet]=histories[conversation]||['','New conversation','Select context before sending a simulated message.','']
 $('#transcript').innerHTML=`<small>${projectNames[project]} &nbsp; / &nbsp; ${conversations[conversation]||'New conversation'}</small>
 <p class="question">${q}</p><h1>${title}</h1><p>${text}</p>
 ${snippet?`<pre>${snippet}</pre>`:''}
 ${conversation===0?`<table><thead><tr><th>Cache value</th><th>Current</th><th>Proposed</th></tr></thead>
 <tbody><tr><td>""</td><td><em>Resolves again</em></td><td>Return hit</td></tr><tr><td>undefined</td><td>Resolve</td><td>Resolve</td></tr></tbody></table>
 <details><summary>Read 2 files · simulated</summary>src/router.ts · tests/router.test.ts</details>
 ${button('review','Review one edit →','reviewLabel')}`:''}
 <div class="reply"></div>`
 $('.reply').textContent=responses[conversation]||''
 message.value=drafts[conversation]||''
 chips()
 all('[data-act^="chat:"]').forEach((el,i)=>el.classList.toggle('active',i===conversation))
}
function phase(value){
 activity=value
 $('#state').textContent=value+' · simulation'
 document.body.dataset.phase=value
 $('[data-act=send]').textContent=timers.length?'Stop':'Send ↑'
}
function cancel(){
 timers.forEach(clearTimeout)
 timers=[]
 phase('Cancelled')
}
function send(){
 if(timers.length)return cancel()
 const index=conversation, input=message.value.trim()
 if(!input){message.focus();return}
 const task=$('[aria-label=Mode]').value==='Task'
 responses[index]=input
 message.value=drafts[index]=''
 $('.reply').textContent=input
 const step=(delay,state,part='')=>setTimeout(()=>{
   responses[index]+=part
   if(index===conversation){
     $('.reply').textContent=responses[index]
     $('.thread').scrollTop=$('.thread').scrollHeight
   }
   if(delay===3000)timers=[]
   phase(state)
 },delay)
 timers=[step(700,'Investigating'),step(1550,'Streaming','\nCheck the empty-string case.'),step(3000,task?'Awaiting approval':'Complete',' Add a regression test before changing the guard.')]
 phase('Thinking')
}
message.oninput=()=>drafts[conversation]=message.value

const studio=$('#studio')
const menus={
 Material:['Carbon','Glass','Noir'], Accent:['Sage','Clay','Blue'], Typography:['JetBrains Mono','System mono'], Palette:['Natural','Neutral'], Density:['Comfortable','Compact'], Spacing:['Regular','Generous'], Wallpaper:['None','Linen'], Motion:['System','Reduced'], Focus:['Edge','Fill']
}
studio.innerHTML=`<div class="bar"><h2>Appearance</h2><span></span>${button('preview','Preview ↓')+button('reset','Reset preview')+button('work','View workspace '+icon('next'))}</div>
<div class="studio scroll"><div class="studioBody"><div><h1>Appearance</h1><p>Live preview · nothing is saved to Husk.</p>
<h3>Presets</h3><div class="actions">${button('daily','Everyday')+button('quiet','Quiet')+button('dense','Compact')}</div>
<div class="options">${Object.entries(menus).map(([key,list])=>`<label id="s${key}">${key}<select aria-label="${key}">${list.map(v=>'<option>'+v+'</option>').join('')}</select></label>`).join('')}
<label>Opacity<input aria-label="Opacity" type="range" min="72" max="100" value="100"></label></div></div>
<section class="sample"><h3>Workspace preview</h3><div class="wall"><div class="demo">
<div class="bar">${icon('terminal')} Relay &nbsp; / &nbsp; main</div><div class="demoBody">
<div><button class="active">src</button><button>tests</button></div>
<pre>${prompt}
<b>❯</b> pnpm test

<b>✓</b> router.test.ts
<b>✓</b> cache.test.ts

36 passed</pre></div></div></div>
<div class="row">${button('replay','Preview motion')+button('zen','Focus terminal ↗')}</div></section></div></div>`
function applyLook(){
 for(const select of all('.options select'))document.body.dataset[select.getAttribute('aria-label').toLowerCase()]=select.value
 $('.material').textContent=document.body.dataset.material
 $('.material').title='Preview materials in Appearance'
 $('.demo').style.background='color-mix(in srgb,var(--base) '+$('.options input').value+'%,transparent)'
}
studio.oninput=applyLook
function preset(name){
 for(const select of all('.options select')){
   const key=select.getAttribute('aria-label')
   select.selectedIndex=Number((name==='quiet'&&['Palette','Motion','Spacing'].includes(key))||(name==='dense'&&['Density','Focus'].includes(key)))
 }
 $('.options input').value=100
 applyLook()
}
const commands=[
 ['work','terminal','Return to terminal','Recent','Resume local shell'],
 ['review','edit','Review cache patch','Recent','One proposed edit · no write access'],
 ['split','split','Toggle split panes','Terminal','Local shell and dev server'],
 ['zen','focus','Toggle focused terminal','Terminal','Keep tabs and hide side tools'],
 ['new','add','New terminal','Terminal','Open a simulated tab'],
 ['ask','terminal','Ask Husk about output','AI','Code agent · Codex'],
 ['studio','settings','Appearance','Settings','Preview typography, spacing and motion'],
 ['remote','remote','staging-eu','SSH','Inspect offline connection'],
 ['flows','flow','Run smoke tests','Workflow','Review saved steps'],
 ...projectNames.map((n,i)=>['project:'+i,'folder',n,'Workspace','Switch fixture project']),
 ...files.flatMap((f,i)=>folders.includes(i)?[]:[['file:'+i,'file',f,'File','Open preview in '+projectNames[project]]])
]
jump.innerHTML=`<div class="row">${icon('search')}<input aria-label="Search commands and files" autofocus placeholder="Jump to a file, command or workspace"><kbd>esc</kbd></div>
<div class="results"></div><div class="row"><span id="hint"></span><small>↑ ↓ &nbsp; Navigate &nbsp; ↵ &nbsp; Open</small></div>`
const query=$('#jump input')
let picked=0
function filter(){
 let category=''
 const terms=query.value.toLowerCase().trim().split(/\s+/)
 $('.results').innerHTML=commands.filter(c=>terms.every(t=>c.slice(2).join(' ').toLowerCase().includes(t))).map(([id,k,name,group,hint])=>{
 const heading=category===group?'':'<h3>'+group+'</h3>'
 category=group
 return heading+`<button data-act="${id}" data-hint="${hint}" class="line">${icon(k)}<span>${name}</span><small>${group==='File'?'Preview only':hint}</small></button>`
 }).join('')||'<p>No matches. Try “tests” or “SSH”.</p>'
 choose(0)
}
function choose(index){
 const results=all('.results button')
 picked=(index+results.length)%Math.max(1,results.length)
 results.forEach((b,i)=>{b.classList.toggle('selected',i===picked);b.setAttribute('aria-current',String(i===picked))})
 $('#hint').textContent=projectNames[project]+'   /   '+(split&&selectedPane?'Dev server':tabs[tab])+'   ·   Simulation'
 results[picked]?.scrollIntoView({block:'nearest'})
}
query.oninput=filter
$('.results').onpointermove=e=>{
 const button=e.target.closest('button')
 if(button&&button!==$('.results .selected'))choose(all('.results button').indexOf(button))
}
query.onkeydown=e=>{
 if(e.key==='Enter')all('.results button')[picked]?.click()
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault()
   choose(picked+(e.key==='ArrowDown'?1:-1))
 }
}
