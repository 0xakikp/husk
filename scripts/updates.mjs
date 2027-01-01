import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const read = f => fs.readFileSync(f, "utf8");
const json = f => JSON.parse(read(f));
export function version(tag) {
  const v = json("package.json").version;
  assert.match(v,/^\d+\.\d+\.\d+$/);
  assert.equal(tag,"v"+v,"Tag must match package.json");
  assert.equal(json("src-tauri/tauri.conf.json").version,v);
  assert.equal(json("src-tauri/tauri.release.conf.json").bundle.createUpdaterArtifacts,true);
  assert.equal(read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)?.[1],v);
  assert.equal(read("src-tauri/Cargo.lock").match(/name = "husk"\s+version = "([^"]+)"/)?.[1],v);
  return v;
}
const formats={
 "darwin-aarch64":[".app.tar.gz",".dmg"],
 "darwin-x86_64":[".app.tar.gz",".dmg"],
 "linux-x86_64":[".AppImage",".deb",".rpm"],
 "windows-x86_64":[".msi","-setup.exe"]
};
const updates=new Set([".app.tar.gz",".AppImage",".msi","-setup.exe"]);
export function prepare(target,root,out){
 assert(Object.hasOwn(formats,target));
 fs.mkdirSync(out,{recursive:false});
 const files=fs.readdirSync(root,{recursive:true,withFileTypes:true}).filter(f=>f.isFile());
 for(const ext of formats[target]){
  const matches=files.filter(f=>f.name.endsWith(ext));
  assert.equal(matches.length,1,"Expected exactly one "+ext+" for "+target);
  const f=matches[0],src=path.join(f.parentPath,f.name);
  const name=ext===".app.tar.gz"?"Glyph_"+target.split("-")[1]+ext:f.name;
  assert.match(name,/^[A-Za-z0-9_.-]+$/);
  const dest=path.join(out,name);
  fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL);
  if(updates.has(ext))fs.copyFileSync(src+".sig",dest+".sig",fs.constants.COPYFILE_EXCL);
 }
}
export function assemble(root,out,repo,tag,config="src-tauri/tauri.conf.json"){
 const v=version(tag);
 assert.match(repo,/^[\w.-]+\/[\w.-]+$/);
 const platforms={},items=[],signed=[];
 for(const [target,exts] of Object.entries(formats)){
  const dir=path.join(root,target);
  const names=fs.readdirSync(dir);
  for(const ext of exts){
   const files=names.filter(n=>n.endsWith(ext));
   assert.equal(files.length,1,target+" "+ext);
   const name=files[0],file=path.join(dir,name);
   assert.match(name,/^[\w.-]+$/);
   assert(fs.statSync(file).size>0);
   items.push(file);
   if(!updates.has(ext))continue;
   signed.push(file);
   items.push(file+".sig");
   const key=target==="windows-x86_64"?target+(ext===".msi"?"-msi":"-nsis"):target;
   platforms[key]={url:`https://github.com/${repo}/releases/download/${tag}/${name}`,signature:read(file+".sig").trim()};
  }
 }
 assert.equal(new Set(items.map(f=>path.basename(f))).size,items.length);
 execFileSync("cargo",["run","--quiet","--locked","--manifest-path","scripts/verify-update/Cargo.toml","--",config,...signed],{stdio:"inherit"});
 platforms["windows-x86_64"]=platforms["windows-x86_64-nsis"];
 fs.mkdirSync(out,{recursive:false});
 for(const file of items)fs.copyFileSync(file,path.join(out,path.basename(file)),fs.constants.COPYFILE_EXCL);
 fs.writeFileSync(path.join(out,"latest.json"),JSON.stringify({version:v,platforms},null,2));
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const [action,...args]=process.argv.slice(2);
 const {GITHUB_REF_NAME:tag,GITHUB_REPOSITORY:repo}=process.env;
 version(tag);
 if(action==="prepare")prepare(...args);
 else if(action==="assemble")assemble(args[0],args[1],repo,tag);
 else assert.equal(action,"check");
}
