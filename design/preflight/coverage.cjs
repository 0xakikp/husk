const fs=require('node:fs'),assert=require('node:assert/strict')
process.chdir(__dirname)
const matrix=fs.readFileSync('continuity.md','utf8')
const rows=matrix.split('\n').filter(l=>/^\| \d+ \|/.test(l))
assert.equal(rows.length,68)
let links=0
for(const [i,row] of rows.entries()){
 const cells=row.split('|').map(c=>c.trim())
 assert.equal(Number(cells[1]),i+1)
 assert.equal(cells.length,8)
 const sources=[...cells[4].matchAll(/`([^`]+)`/g)]
 assert(sources.length)
 for(const [,source] of sources){
  assert(fs.existsSync('../../src/'+source),source)
  links++
 }
}
const map={diagnostics:'66',ai_cli:'52',pty:'7,8',terminal_context:'18',fs:'20,21,23,55',workspace_search:'22',config:'53,63',browser:'30',remote:'43,54',sftp:'44',mcp:'57',shell:'26,35,39',git_patch:'25',git_checkpoint:'25',kubeconfig:'40,41',ports:'38',secrets:'37,51,57',jobs:'34',shell_history:'12',timeline:'31,32,33',vitals:'18',port_forward:'45',tailscale:'42',dev_profile:'11,37,66',clipboard_guard:'29',guard_paths:'59,61', clipboard_vault:'29', connections:'52', app_quit:'2,8', app_quit_cancel:'2,8', lsp:'23,54'}
// lsp (10A §17): language servers in trusted local workspaces only; trust is enforced natively and changed only by the main window.
// git_checkpoint (10B §3): working-tree snapshots in a private index under refs/glyph/checkpoints/; restore writes only the chosen paths, after an automatic checkpoint.
// app_quit (10A): quit protection; main window only, after the person confirms running work and chats are saved. app_quit_cancel answers a pending macOS terminate: (Dock, logout) with no.
// guard_paths (10C §16): read-only canonical forms of the paths a reviewed command names, for Production Guard's folder levels; never looks inside automount or network folders.
// clipboard_guard (08B): read-only pasteboard change count and private markers for clipboard history.
// dev_profile: debug-only Glyph Dev isolation (sandbox clipboard, Keychain namespace, profile info); every command refuses outside a debug sandbox.
const handler=fs.readFileSync('../../src-tauri/src/lib.rs','utf8').split('generate_handler![')[1].split(']')[0]
const commands=handler.split(',').map(s=>s.trim()).filter(Boolean)
const lines=commands.map(command=>{
 const module=command.split('::')[0]
 assert(Object.hasOwn(map,module),command)
 return command+'\t'+map[module]
})
assert(commands.length>100)
assert.equal(new Set(commands).size,commands.length)
fs.writeFileSync('native-commands.tsv',['Registered native command\tContinuity rows (module scope)',...lines].join('\n')+'\n')
console.log(rows.length,'rows,',links,'source references,',lines.length,'registered native commands')
