// one-off runner: node gen.mjs jobs.json name[,name] --apply ; ledger + cap + reserve, resumes tasks, never re-pays
import fs from "node:fs";import crypto from "node:crypto";
const [file,names]=process.argv.slice(2),APPLY=process.argv.includes("--apply"),CAP=+process.env.CAP,RESERVE=+(process.env.RESERVE||900),LOG="full.jsonl",OUT="/srv/cssos/artifacts/mv-fallback",API="https://api.kie.ai/api/v1";
const jobs=JSON.parse(fs.readFileSync(file,"utf8")).filter(j=>names==="ALL"||names.split(",").includes(j.name));
const rows=fs.existsSync(LOG)?fs.readFileSync(LOG,"utf8").split("\n").filter(Boolean).map(JSON.parse):[];
const put=r=>{r={t:new Date().toISOString(),...r};rows.push(r);fs.appendFileSync(LOG,JSON.stringify(r)+"\n")};
const failed=t=>rows.some(r=>r.ev==="fail"&&r.task===t),spent=()=>rows.filter(r=>r.ev==="task"&&!failed(r.task)).reduce((s,r)=>s+r.credits,0);
const H={Authorization:"Bearer "+fs.readFileSync("/etc/cssos.env","utf8").match(/^KIE_API_KEY=(.*)$/m)[1].trim().replace(/^["']|["']$/g,""),"content-type":"application/json"};
const call=async(u,o={})=>(await fetch(API+u,{...o,headers:H,signal:AbortSignal.timeout(40000)})).json(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const sha=j=>crypto.createHash("sha1").update(JSON.stringify([j.model,j.input])).digest("hex").slice(0,12);
console.log("jobs",jobs.map(j=>j.name+":"+j.credits).join(" "),"spent",spent(),"/",CAP);
if(!APPLY)process.exit(0);
if(!(CAP>0)){console.log('set CAP (credits this film may spend)');process.exit(1)}
const run=async j=>{const h=sha(j);
 if(fs.existsSync(LOG)){const d=fs.readFileSync(LOG,'utf8').split('\n').filter(Boolean).map(JSON.parse);rows.length=0;rows.push(...d)} // see what a parallel queue already paid
if(rows.some(r=>r.ev==="ok"&&r.sha===h))return;
 let t=rows.filter(r=>r.ev==="task"&&r.sha===h&&!failed(r.task)).at(-1)?.task;
 if(!t){if(spent()+j.credits>CAP)return console.log(j.name,"over cap");const p={ev:"task",name:j.name,sha:h,credits:j.credits,task:"pending-"+h};
  const b=(await call("/chat/credit"))?.data;if(!(b>=RESERVE+j.credits))return console.log("balance",b);
  if(spent()+j.credits>CAP)return console.log(j.name,"over cap");const slot={...p};rows.push(slot);
  let c;try{c=await call("/jobs/createTask",{method:"POST",body:JSON.stringify({model:j.model,input:j.input})})}catch(e){fs.appendFileSync(LOG,JSON.stringify(slot)+"\n");return console.log(j.name,"unclear",e.message)}
  t=c?.data?.taskId;if(!t){rows.splice(rows.indexOf(slot),1);return console.log(j.name,"refused",c?.code,c?.msg)}slot.task=t;slot.balance_before=b;fs.appendFileSync(LOG,JSON.stringify(slot)+"\n");console.log(j.name,"task",t,"balance",b)}
 if(t.startsWith("pending-"))return console.log(j.name,"unclear task, needs a look");
 for(let i=0;i<400;i++){await sleep(5000);const p=await call("/jobs/recordInfo?taskId="+t).catch(()=>0),s=p?.data?.state;
  if(s==="fail"||s==="failed"){put({ev:"fail",name:j.name,task:t,error:p.data.failMsg});return console.log(j.name,"FAIL",p.data.failMsg)}
  if(s==="success"){const url=JSON.parse(p.data.resultJson).resultUrls[0],r=await fetch(url),buf=Buffer.from(await r.arrayBuffer());if(!r.ok||buf.length<5e4)return console.log(j.name,"download problem");
   const v=j.kind==="video",f=(v?"vid-":"cov-")+crypto.createHash("sha1").update(buf).digest("hex").slice(0,24)+(v?".mp4":buf[0]===0x89?".png":buf[0]===0xff?".jpg":".webp");
   if(!fs.existsSync(OUT+"/"+f))fs.writeFileSync(OUT+"/"+f,buf,{mode:0o644});put({ev:"ok",name:j.name,sha:h,task:t,file:f,bytes:buf.length});return console.log(j.name,"OK",f,buf.length)}}
 console.log(j.name,"still running; rerun to resume")};
for(let pass=0;pass<3;pass++)for(const j of jobs)try{await run(j)}catch(e){console.log(j.name,"error",e.message);await sleep(20000)}
console.log("QUEUE END");
console.log("spent",spent(),"balance",(await call("/chat/credit"))?.data);
