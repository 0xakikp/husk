function move(el,from,time=240){
 if(!el||matchMedia('(prefers-reduced-motion: reduce)').matches||document.body.dataset.motion==='Reduced')return
 el.getAnimations().forEach(a=>a.cancel())
 el.animate([from,{transform:'none',opacity:1,clipPath:'inset(0)'}],{duration:time,easing:'cubic-bezier(.2,0,0,1)'})
}
function layout(){
 const previous=$('main').getBoundingClientRect().left
 const hide=zen||hiddenSide
 $('#side').hidden=hide
 if(previous!==$('main').getBoundingClientRect().left){
   const offset=previous-$('main').getBoundingClientRect().left
   move($('main'),{transform:'translateX('+offset+'px)'})
   if(!hide)move($('#side'),{clipPath:'inset(0 100% 0 0)'})
 }
 document.body.classList.toggle('zen',zen)
}
function show(view){
 const changed=current!==view
 current=view
 if(changed){hiddenSide=false;zen=false}
 all('main>section').forEach(el=>el.hidden=el.id!==view)
 const side=$('#side')
 side.innerHTML=sidebar(view)
 $('#project').textContent=projectNames[project]
 all('nav button,.askButton').forEach(el=>el.classList.toggle('active',el.dataset.act===view))
 layout()
 updateWork()
 if(view==='ask'){showConversation();$('.thread').scrollTop=0}
 if(changed){
   move(side,{transform:'translateY(12px)'},180)
   if(view!=='work')move($('#'+view),{transform:'translateX(18px)'})
   else move($('.bar'),{transform:'translateY(-22px)'})
 }
 if(view==='work')focusPane(selectedPane)
 else $('#'+view+' button')?.focus({preventScroll:true})
}
function focusPane(i){
 selectedPane=split?i:0
 updateWork()
 const target=$('#pane'+selectedPane+' input')
 if(!target.closest('label').hidden){
   target.focus({preventScroll:true})
   const scroll=target.closest('.scroll')
   if(!target.value||target.getBoundingClientRect().bottom>scroll.getBoundingClientRect().bottom)scroll.scrollTop=scroll.scrollHeight
 }
}
function info(title,html){
 detail.innerHTML=`<div class="row"><h2 id="caption">${title}</h2>${tool('dismiss','close','Close')}</div>${html}`
 detail.showModal()
}
function act(action){
 if(!action)return
 if(jump.open)jump.close()
 if(detail.open)detail.close()
 const [a,arg]=action.split(':')
 const n=Number(arg)
 switch(a){
 case 'home':case 'work':case 'ask':case 'studio':show(a);break
 case 'sidebar':hiddenSide=!hiddenSide;zen=false;layout();updateWork();break
 case 'files':hiddenSide=zen=false;show('work');break
 case 'zen':show('work');zen=!zen;hiddenSide=false;layout();updateWork();break
 case 'resumeSplit':split=false;act('split');break
 case 'split':
   if(tab===1||tab===3)tab=0
   split=!split;selectedPane=0;show('work')
   if(split)move($('#pane1'),{clipPath:'inset(0 100% 0 0)'},270)
   break
 case 'expand':tab=n===1?1:tab;split=false;selectedPane=0;show('work');break
 case 'focus':focusPane(n);break
 case 'outline':outline=!outline;updateWork();if(outline)move($('.outline'),{transform:'translateX(60px)'});break
 case 'new':tabs.push('Shell '+tabs.length);act('tab:'+(tabs.length-1));$('#tabs').scrollLeft=$('#tabs').scrollWidth;break
 case 'tab':tab=n;split=false;selectedPane=0;show('work');break
 case 'jump':
   if(arg){
     const target=$('#'+arg+'Command')
     target.scrollIntoView({block:'nearest'})
     all('.outline .line').forEach(btn=>btn.classList.toggle('selected',btn.dataset.act===action))
     $('.insight').innerHTML=arg==='test'?'<h2>36 tests passed</h2><p>3 files · 428 ms</p>'+button('ask',glyph+'Review coverage'):'<h2>2 files modified</h2><p>Working tree · main</p>'+button('git','Show changes')
   }else{
     query.value='';jump.showModal();filter();query.focus()
   }
   break
 case 'file':
   if(folders.includes(n)){
     const item=$('[data-act="file:'+n+'"]')
     item.classList.toggle('closed')
     const list=all('.tree button'),closed=[]
     for(const el of list){
       const level=+el.dataset.level
       closed.length=level
       el.hidden=closed.some(Boolean)
       closed[level]=el.classList.contains('closed')
     }
   }else if(n===6)act('tab:3')
   else info(files[n],'<p>File preview · '+projectNames[project]+'</p><p>Only router.ts has a code sample in this study.</p>'+button('tab:3','View router.ts','primary'))
   break
 case 'projects':info('Choose a workspace',projectNames.map((name,i)=>line('project:'+i,'folder',name,'Local fixture')).join(''));break
 case 'project':project=n;show('work');break
 case 'git':info('Changed files · main',line('file:6','file','src/router.ts','M')+line('file:10','file','tests/router.test.ts','M'));break
 case 'notes':info('Cache rollout','<p>Check the fallback for empty values. Verify the router suite before staging.</p>'+button('review','Review patch →'));break
 case 'flows':info('Workflow preview','<pre>pnpm test router\npnpm build</pre><p>Preview only. No commands are run.</p>');break
 case 'remote':info('Saved SSH connections','<p>staging-eu · offline</p><p>build-west · offline</p><small>Simulation only. No connection will be opened.</small>');break
 case 'tools':info('Developer tools',line('git','branch','Source control')+line('flows','flow','Workflows')+line('notes','note','Notes'));break
 case 'help':info('Keyboard shortcuts','<p>⌘ / Ctrl K · Search</p><p>⌘ / Ctrl B · Sidebar</p><p>⌘ / Ctrl Enter · Send message</p><p>Escape · Close or return</p>');break
 case 'paneChat':
   conversation=selectedPane||tab===1?1:tab===3?2:0
   attachments.clear()
   attachments.add(conversation===1?'Dev server log':conversation===2?'src/router.ts':'Test output')
   show('ask');break
 case 'newChat':conversation=histories.length;show('ask');break
 case 'chat':conversation=n;show('ask');break
 case 'send':send();break
 case 'attach':info('Choose context',['src/router.ts','Test output','Dev server log'].map(k=>line('include:'+k,'file',k,attachments.has(k)?'Included':'Add')).join(''));break
 case 'include':attachments.add(arg);chips();break
 case 'remove':attachments.delete(arg);chips();break
 case 'review':
   if(!timers.length&&!decision)phase('Awaiting approval')
   info('Review · src/router.ts','<p>One proposed change in '+projectNames[project]+'. No commands requested.</p><pre><em>− if (hit) return hit</em>\n<b>+ if (hit !== undefined) return hit</b></pre><p>Simulation only. No file will change.</p>'+ (decision?'<p>'+decision+'</p>'+button('undo','Reset fixture'):'<div class="actions">'+button('reject','Reject')+button('approve','Approve once','primary')+'</div>'))
   break
 case 'reject':case 'approve':case 'undo':
   decision=a==='undo'?'':a==='reject'?'Rejected':'Approved · not applied'
   if(!timers.length)phase(decision||'Idle')
   all('.reviewLabel').forEach(el=>el.textContent=decision||'Review patch')
   if(current==='ask')show('ask')
   break
 case 'quiet':case 'dense':case 'daily':case 'reset':preset(a);break
 case 'fonts':$('#sTypography select').focus();break
 case 'spacing':$('#sSpacing select').focus();break
 case 'preview':$('.sample').scrollIntoView({block:'start'});$('[data-act=replay]').focus({preventScroll:true});break
 case 'replay':move($('.demo'),{transform:'translateX(18px)',clipPath:'inset(0 0 0 24%)'},340);break
 }
}
document.onclick=e=>act(e.target.closest('button')?.dataset.act)
document.addEventListener('focusin',e=>{
 const p=e.target.closest('.pane')
 if(p&&e.target.matches('input')&&+p.id.slice(-1)!==selectedPane)focusPane(+p.id.slice(-1))
})
document.addEventListener('input',e=>{if(e.target.matches('[data-buffer]'))buffers[e.target.dataset.buffer]=e.target.value})
document.onkeydown=e=>{
 if(jump.open||detail.open)return
 const mod=e.metaKey||e.ctrlKey
 if(mod&&['k','b'].includes(e.key.toLowerCase())){e.preventDefault();act(e.key.toLowerCase()==='k'?'jump':'sidebar')}
 if(mod&&e.key==='Enter'&&e.target===message)send()
 if(e.key==='Escape'){if(zen)act('zen');else show(current==='work'?'home':'work')}
}
const params=new URLSearchParams(location.search)
const start=params.get('view')
if(menus.Material.includes(params.get('material')))$('#sMaterial select').value=params.get('material')
applyLook()
show(['work','ask','studio'].includes(start)?start:'home')
phase('Idle')
if(current==='home'){
 move($('.hello .word'),{transform:'translateY(24px) scale(1.15)'},420)
 move($('.mini'),{transform:'translateX(-20px)',clipPath:'inset(0 100% 0 0)'},360)
}
