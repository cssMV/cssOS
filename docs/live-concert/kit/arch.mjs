// archive every live-concert picture and clip to R2 under its content-hash name, then a manifest. usage: sudo node arch.mjs home
import fs from "node:fs";import path from "node:path";import crypto from "node:crypto";import {createRequire} from "node:module";
const require=createRequire("/srv/cssos/current/package.json");const {S3Client,PutObjectCommand,HeadObjectCommand}=require("@aws-sdk/client-s3");
const env=Object.fromEntries(fs.readFileSync("/etc/cssos.env","utf8").split("\n").map(l=>l.match(/^(R2_[A-Z_]+)=(.*)$/)).filter(Boolean).map(m=>[m[1],m[2].trim().replace(/^["']|["']$/g,"")]));
const s3=new S3Client({region:"auto",endpoint:`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,credentials:{accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY}});
const H=process.argv[2],A="/srv/cssos/artifacts/mv-fallback/",Bucket=env.R2_BUCKET,P="artifacts/live-concert/";
const T={png:"image/png",jpg:"image/jpeg",mp4:"video/mp4",mp3:"audio/mpeg"};
const S=[["li-qingzhao-trial","ledger.jsonl"],["li-qingzhao-part1","full/full.jsonl"],["li-qingzhao-part2-3","p23/full.jsonl"],["wangwei-wangchuan","wc/full.jsonl"]];
const L=[],seen=new Set();
for(const [film,f] of S)for(const l of fs.readFileSync(H+"/"+f,"utf8").split("\n")){let d;try{d=JSON.parse(l)}catch{continue}
 if(d.ev!=="ok"||!d.file)continue;const b=path.basename(d.file);if(seen.has(b))continue;seen.add(b);L.push({film,shot:d.name,file:b,bytes:fs.statSync(A+b).size,url:"https://cdn.cssstudio.app/"+P+b})}
let up=0,had=0,bad=[];const head=k=>s3.send(new HeadObjectCommand({Bucket,Key:k})).then(r=>r.ContentLength,()=>null);
const Q=L.slice();await Promise.all(Array.from({length:6},async()=>{for(let x;x=Q.shift();){const k=P+x.file;let n=await head(k);if(n===x.bytes){had++;continue}
 try{if(n===null){await s3.send(new PutObjectCommand({Bucket,Key:k,Body:fs.readFileSync(A+x.file),ContentType:T[x.file.split(".").pop()],CacheControl:"public, max-age=31536000, immutable"}));n=await head(k)}}catch(e){n=e.message}
 if(n===x.bytes)up++;else bad.push([x.file,n,x.bytes]);if((up+had)%100===0)console.log("progress",up,had)}}));
const body=Buffer.from(JSON.stringify({made:new Date().toISOString(),count:L.length,items:L},null,1)),mk=P+"manifest-"+crypto.createHash("sha1").update(body).digest("hex").slice(0,24)+".json";
if(!bad.length)await s3.send(new PutObjectCommand({Bucket,Key:mk,Body:body,ContentType:"application/json"}));
console.log("DONE list",L.length,"uploaded",up,"already",had,"bad",JSON.stringify(bad.slice(0,5)),bad.length,bad.length?"":mk);
