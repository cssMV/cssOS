import fs from "node:fs";import {createRequire} from "node:module";
const require=createRequire("/srv/cssos/current/package.json");const {S3Client,PutObjectCommand,HeadObjectCommand}=require("@aws-sdk/client-s3");
const env=Object.fromEntries(fs.readFileSync("/etc/cssos.env","utf8").split("\n").map(l=>l.match(/^(R2_[A-Z_]+)=(.*)$/)).filter(Boolean).map(m=>[m[1],m[2].trim().replace(/^["']|["']$/g,"")]));
const s3=new S3Client({region:"auto",endpoint:`https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,credentials:{accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY}});
const f=process.argv[2],Key=process.argv[3],T=process.argv[4],Bucket=env.R2_BUCKET;
const head=()=>s3.send(new HeadObjectCommand({Bucket,Key})).then(r=>r.ContentLength,()=>null);
if(await head()!==null){console.log("exists, not touching",Key);process.exit(0)}
await s3.send(new PutObjectCommand({Bucket,Key,Body:fs.readFileSync(f),ContentType:T,CacheControl:"public, max-age=31536000, immutable"}));
console.log("uploaded",Key,await head());
