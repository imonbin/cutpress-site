import { EmailMessage } from "cloudflare:email";
const FROM = "form@cutpress.net";
const MAX = 15 * 1024 * 1024;
const ITEMS = { "UA-500101": "United Athle 5001-01", "PR-00085-CVT": "Printstar 085-CVT", "PR-00086-DMT": "Printstar 086-DMT", "PR-00087-OET": "Printstar 087-OET" };
const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
const b64 = (s) => { const bytes=new TextEncoder().encode(s); let bin=""; for(let i=0;i<bytes.length;i+=0x8000) bin+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); return btoa(bin); };
const clean = s => String(s||"").replace(/[\r\n\"]/g,"_").slice(0,120);
const idgen = () => "CP"+Date.now().toString().slice(-6)+"-"+crypto.randomUUID().slice(0,4).toUpperCase();
export async function handlePrinteezRequest(request, env, url) {
 if(request.method!=="POST") return json({ok:false,error:"method"},405);
 const origin=request.headers.get("Origin"); if(origin && new URL(origin).host!==url.host) return json({ok:false,error:"origin"},403);
 if(!env.ORDERS||!env.CONTACT_TO||!env.SEND_EMAIL) return json({ok:false,error:"setup"},503);
 let d; try{d=await request.json()}catch{return json({ok:false,error:"format"},400)}
 if(d.website || (Number(d.elapsed)>0&&Number(d.elapsed)<3000)) return json({ok:true});
 const name=String(d.name||"").trim().slice(0,100), email=String(d.email||"").trim().slice(0,200), phone=String(d.phone||"").trim().slice(0,40);
 const code=String(d.item||""), item=code==="other"?String(d.custom_item||"").trim().slice(0,100):ITEMS[code];
 const color=String(d.color||"").slice(0,60), method=String(d.method||"").slice(0,60), place=String(d.place||"").slice(0,60), due=String(d.due||"").slice(0,20), note=String(d.note||"").trim().slice(0,2000);
 if(name.length<1||!/^\S+@\S+\.\S+$/.test(email)||!item||!d.agree) return json({ok:false,error:"fields"},400);
 let sizes; try{sizes=Array.isArray(d.sizes)?d.sizes:JSON.parse(d.sizes||"[]")}catch{return json({ok:false,error:"sizes"},400)}
 sizes=sizes.map(x=>({size:String(x.size||"").slice(0,8),qty:Math.floor(Number(x.qty)||0)})).filter(x=>x.size&&x.qty>0);
 const qty=sizes.reduce((n,x)=>n+x.qty,0); if(qty<1||qty>999) return json({ok:false,error:"quantity"},400);
 const file=d.file||{}; if(!file.data||!file.name||!file.type) return json({ok:false,error:"artwork"},400);
 if(!["image/png","image/jpeg","application/pdf"].includes(file.type)) return json({ok:false,error:"artwork_type"},400);
 let bytes; try{const raw=atob(String(file.data).replace(/^data:[^,]*,/,"")); if(raw.length>MAX)return json({ok:false,error:"artwork_size"},400); bytes=Uint8Array.from(raw,c=>c.charCodeAt(0))}catch{return json({ok:false,error:"artwork"},400)}
 const id=idgen(), token=Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,"0")).join(""), key="printeez-art:"+id;
 await env.ORDERS.put(key,bytes,{expirationTtl:2592000,metadata:{type:file.type,filename:clean(file.name),token}});
 const art=new URL("/api/printeez-art?id="+encodeURIComponent(id)+"&k="+token,url.origin).href;
 const body=["CUTPRESSへのPrinteez制作相談（まだ注文・決済は確定していません）","受付番号："+id,"氏名："+name,"返信先："+email,"電話："+(phone||"未記入"),"商品："+item,"ボディ色："+(color||"未指定"),"サイズ・枚数："+sizes.map(x=>x.size+" "+x.qty+"枚").join("、"),"合計："+qty+"枚","加工："+(method||"相談"),"位置："+(place||"未指定"),"納期："+(due||"未指定"),"備考："+(note||"なし"),"デザイン（30日間）："+art,"内容と金額を確認し、お客さまの了承後にPrinteezへ手動発注してください。"].join("\n");
 const subject="【CUTPRESS】Printeez制作相談 "+id;
 const raw=["From: CUTPRESS <"+FROM+">","To: <"+env.CONTACT_TO+">","Reply-To: <"+email+">","Subject: =?UTF-8?B?"+b64(subject)+"?=","MIME-Version: 1.0","Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",b64(body)].join("\r\n");
 try{await env.SEND_EMAIL.send(new EmailMessage(FROM,env.CONTACT_TO,raw))}catch(e){await env.ORDERS.delete(key);console.error("Printeez mail failed",e);return json({ok:false,error:"mail"},502)}
 return json({ok:true,id});
}
export async function handlePrinteezArt(request,env,url){
 if(request.method!=="GET"||!env.ORDERS)return new Response("not found",{status:404});
 const id=url.searchParams.get("id")||"", token=url.searchParams.get("k")||"";
 if(!/^CP\d{6}-[A-Z0-9]{4}$/.test(id)||! /^[a-f0-9]{48}$/.test(token))return new Response("not found",{status:404});
 const {value,metadata}=await env.ORDERS.getWithMetadata("printeez-art:"+id,"arrayBuffer");
 if(!value||!metadata||metadata.token!==token)return new Response("not found",{status:404});
 return new Response(value,{headers:{"Content-Type":metadata.type||"application/octet-stream","Content-Disposition":"attachment; filename=design; filename*=UTF-8''"+encodeURIComponent(metadata.filename||"design"),"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff"}});
}
