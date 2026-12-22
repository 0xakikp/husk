import {createRequire} from "node:module";
import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {assemble,prepare,version} from "./updates.mjs";
test("Tauri signatures, both Windows installers and fail-closed aggregation",t=>{
 const tag='v'+JSON.parse(fs.readFileSync('package.json')).version;
 assert.throws(()=>version('v0.0.0-bad'));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'glyph-fixture-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=p=>path.join(dir,p);
 const key=file("test.key");
 const cli=createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js');
 const signer=(...args)=>execFileSync(process.execPath,[cli,'signer',...args],{stdio:'ignore',env:{PATH:process.env.PATH,CI:'true'}});
 signer("generate","--ci","-p","","-w",key);
 const config=file("fixture.json");
 fs.writeFileSync(config,JSON.stringify({plugins:{updater:{pubkey:fs.readFileSync(key+'.pub','utf8').trim()}}}));
 for(const [target,suffixes] of Object.entries({'darwin-aarch64':['.app.tar.gz','_arm.dmg'],'darwin-x86_64':['.app.tar.gz','_intel.dmg'],'windows-x86_64':['.msi','-setup.exe'],'linux-x86_64':['.AppImage','.deb','.rpm']})){
   const root=file('build-'+target);
   fs.mkdirSync(root);
   for(const ext of suffixes){
    const f=path.join(root,'husk'+ext);
    fs.writeFileSync(f,'not an installer: '+target+ext);
    if(!/dmg|deb|rpm/.test(ext))signer('sign','-f',key,'-p','',f);
   }
   prepare(target,root,file(target));
 }
 const run=(dest,c=config)=>assemble(dir,file(dest),'test/fixture',tag,c);
 run('ok');
 const {platforms}=JSON.parse(fs.readFileSync(file('ok/latest.json')));
 assert.equal(Object.keys(platforms).length,6);
 assert(platforms['windows-x86_64-msi'].url.endsWith('.msi'));
 assert(platforms['windows-x86_64-nsis'].url.endsWith('.exe'));
 assert.throws(()=>run('wrong','src-tauri/tauri.conf.json'));
 fs.appendFileSync(file('linux-x86_64/husk.AppImage'),'tampered');
 assert.throws(()=>run('bad'));
 fs.unlinkSync(file('windows-x86_64/husk.msi.sig'));
 assert.throws(()=>run('missing'));
 for(const dest of ['wrong','bad','missing'])assert(!fs.existsSync(file(dest)));
})
