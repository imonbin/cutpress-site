import app from './worker.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const catalog=JSON.parse(fs.readFileSync('static/shop/catalog.json'))
assert.equal(catalog.length,9)
for(const r of catalog)assert.ok(fs.statSync('static/shop/'+r.cover).size>10000)
for(const r of catalog)assert.equal(createHash('sha256').update(fs.readFileSync('static/shop/'+r.preview_path)).digest('hex'),r.sha256)
const flac=i=>(i.startsWith('ritual-protocol-')?'05_Ritual_Protocol_20_FLAC/':'cutpress-private-audio/masters/')+i+'.flac'
const ids=catalog[0].tracks.map(t=>t.id),oldIds=catalog.slice(1).flatMap(r=>r.tracks.map(t=>t.id)),allIds=catalog.flatMap(r=>r.tracks.map(t=>t.id)),map=new Map(allIds.flatMap(i=>[[flac(i),'FLAC'],['mp3/'+i+'.mp3','MP3']]))
assert.equal(map.size,360)
const origin='https://cutpress.net'
const env={ORIGIN:origin,SALES:'off',STRIPE_SECRET_KEY:'sk_live_mock',ASSETS:{fetch:async()=>Response.json(catalog)},VAULT:{list:async({prefix})=>({objects:[...map.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key,size:4}))}),put:async(k,v)=>map.set(k,v),get:async k=>map.has(k)?new Response(map.get(k)):null}}
let token,total,charge,s
globalThis.fetch=async(url,{body,headers})=>{
 assert.equal(headers['Stripe-Version'],'2026-09-30.endive')
 if(body){assert.ok(!body.has('payment_method_types[0]'));assert.equal(body.get('allowed_payment_method_types[0]'),'card')}
 assert.ok(url.startsWith('https://api.stripe.com/'))
 if(body){
 token=body.get('success_url').split('#order=')[1]
 total=Array.from(body).filter(([k])=>k.endsWith('[unit_amount]')).reduce((n,[k,v])=>n+Number(v),0)
 charge={paid:true,amount_refunded:0,disputed:false}
 s={id:'mock',status:'complete',payment_status:'paid',currency:'jpy',amount_total:total,metadata:{store:'cutpress60'},payment_intent:{latest_charge:charge}}
 return Response.json({id:s.id,url:'https://example.org/'})
 }
 return Response.json(s)
}
const get=(p,data)=>{const body=JSON.stringify(data);return app.fetch(Object.assign(new Request(origin+'/shop/'+p,body?{method:'POST',headers:{origin,'content-type':'application/json','content-length':String(body.length)},body}:{headers:{authorization:'Bearer '+token}}),{cf:{country:'JP'}}),env)}
const check=async(p,status,data)=>assert.equal((await get(p,data)).status,status,p)
await check('checkout',503,ids)
await check('private/test.flac',404)
env.SALES='on'
// 鍵の種類が違えば販売しない
env.STRIPE_SECRET_KEY='sk_test_mock';await check('checkout',503,ids);assert.deepEqual(await (await get('status')).json(),{active:false,key:false,region:true})
env.STRIPE_TEST=true;assert.deepEqual(await (await get('status')).json(),{active:true,key:true,region:true})
env.STRIPE_SECRET_KEY='sk_live_mock';await check('checkout',503,ids);delete env.STRIPE_TEST
await check('checkout',400,['unknown'])
await check('checkout',400,[ids[0],ids[0]])
await check('checkout',200,ids)
assert.equal(total,5000)
assert.equal(ids.length,100)
for(const id of ids)for(const f of ['flac','mp3'])await check('download?id='+id+'&format='+f,200)
await check('checkout',400,[...ids,oldIds[0]])
await check('checkout',200,oldIds)
assert.equal(total,4000)
await check('checkout',200,[ids.at(-1),oldIds[0]])
assert.equal(total,100)
await check('checkout',200,ids.slice(0,20))
assert.equal(total,1000)
map.delete(flac(ids[1]))
await check('checkout',409,ids)
map.delete('mp3/'+ids[2]+'.mp3')
await check('checkout',409,[ids[2]])
await check('checkout',200,[ids[0]])
assert.equal(total,50)
assert.ok(ids[0]==='night-routing-001')
await check('order',200)
const path='download?id='+ids[0]
await check(path,200)
for(const [f,type,body] of [['flac','audio/flac','FLAC'],['mp3','audio/mpeg','MP3']]){const r=await get(path+'&format='+f);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),type);assert.equal(await r.text(),body)}
for(const f of ['wav','constructor','../orders'])await check(path+'&format='+f,403)
await check('download?id='+ids[1],403)
await check('download?format=mp3&id='+ids[1],403)
for(const [obj,key,val] of [[s,'payment_status','unpaid'],[s,'amount_total',25],[charge,'amount_refunded',50],[charge,'disputed',true]]){
 const old=obj[key];obj[key]=val;await check(path,403);obj[key]=old
}
const k='orders/'+token
map.set(k,JSON.stringify({...JSON.parse(map.get(k)),expires:0}))
await check(path,403)
// 販売を止めても、購入済みの曲は受け取れる
map.set(k,JSON.stringify({...JSON.parse(map.get(k)),expires:Date.now()+1000}))
env.SALES='off';await check(path,200);await check('checkout',503,ids);env.SALES='on'
// 注文番号のない・違う番号のアクセスは断る
const good=token;token='0'.repeat(64);await check(path,403);token='x';await check(path,403);token=good
// マスターや注文データは、どのURLからも出さない
for(const p of ['masters/switchyard-01.flac','orders/'+token,'audio/../../masters/switchyard-01.flac','audio/x.flac'])assert.ok([404].includes((await get(p)).status),p)
// 試聴の部分読み込み
const before=env.ASSETS
env.ASSETS={fetch:async()=>new Response('0123456789')}
for(const [range,status,text,cr] of [[null,200,'0123456789',null],['bytes=0-1',206,'01','bytes 0-1/10'],['bytes=4-',206,'456789','bytes 4-9/10'],['bytes=-3',206,'789','bytes 7-9/10'],['bytes=8-99',206,'89','bytes 8-9/10'],['bytes=10-',416,'','bytes */10']]){
 const r=await app.fetch(new Request(origin+'/shop/audio/a.mp3',{headers:{'sec-fetch-dest':'audio','sec-fetch-site':'same-origin',...(range?{range}:{})}}),env)
 assert.equal(r.status,status,range);assert.equal(await r.text(),text);assert.equal(r.headers.get('content-range'),cr)
}
env.ASSETS={fetch:async()=>new Response('',{status:404})}
await check('audio/x.mp3',404)
env.ASSETS=before
// 1曲まるごとの試聴：プレーヤーからだけ再生でき、直接開く・別サイト・保存は断る
const v=env.VAULT,song=Buffer.from('0123456789')
env.VAULT={...v,list:async o=>o.prefix==='listen/'?(o.cursor?{objects:[{key:'listen/b-02.mp3',size:10}]}:{objects:[{key:'listen/a-01.mp3',size:10},{key:'listen/',size:0}],truncated:true,cursor:'x'}):v.list(o),head:async k=>k==='listen/a-01.mp3'?{size:10}:null,get:async(k,o)=>o?.range?{body:song.subarray(o.range.offset,o.range.offset+o.range.length)}:v.get(k)}
const play=(p,h)=>app.fetch(new Request(origin+'/shop/'+p,{headers:h}),env),ok={'sec-fetch-dest':'audio','sec-fetch-site':'same-origin'}
assert.deepEqual(await (await play('listen')).json(),['a-01','b-02'])
for(const [h,status,text] of [[ok,200,'0123456789'],[{...ok,range:'bytes=0-1'},206,'01'],[{...ok,range:'bytes=-3'},206,'789'],[{...ok,range:'bytes=8-99'},206,'89'],[{...ok,range:'bytes=10-'},416,''],[{range:'bytes=0-1'},206,'01']]){
 const r=await play('listen/a-01',h);assert.equal(r.status,status);assert.equal(await r.text(),text)
}
for(const h of [{'sec-fetch-dest':'document','sec-fetch-site':'none'},{'sec-fetch-dest':'audio','sec-fetch-site':'cross-site'}])assert.equal((await play('listen/a-01',h)).status,403)
// iPhone の再生は Sec-Fetch や Range が付かないことがある
assert.equal((await play('listen/a-01',{})).status,200)
for(const p of ['listen/zz','listen/a-01.mp3','listen/../mp3/a-01'])assert.equal((await play(p,ok)).status,404)
env.VAULT=v
// 英語版：支払い画面と戻り先が英語になる
{const keep=globalThis.fetch;let b;globalThis.fetch=async(u,o)=>{b=o.body;return keep(u,o)}
const r=await app.fetch(Object.assign(new Request(origin+'/shop/checkout?lang=en',{method:'POST',headers:{origin,'content-type':'application/json','content-length':'20'},body:JSON.stringify([ids[0]])}),{cf:{country:'JP'}}),env)
assert.equal(r.status,200);assert.equal(b.get('locale'),'en');assert.ok(b.get('success_url').startsWith(origin+'/shop/en/#order='));assert.equal(b.get('cancel_url'),origin+'/shop/en/')
globalThis.fetch=keep}
// 国：EUとイギリス、国の分からない接続からは購入できない。購入済みの受け取りは国で止めない
for(const [country,active,code] of [['JP',true,200],['US',true,200],['KR',true,200],['CH',true,200],['DE',false,451],['FR',false,451],['GR',false,451],['GB',false,451],['T1',false,451],[undefined,false,451]]){
 const at=(p,o)=>app.fetch(Object.assign(new Request(origin+'/shop/'+p,o),{cf:{country}}),env)
 assert.deepEqual(await (await at('status')).json(),{active,key:true,region:active})
 assert.equal((await at('checkout',{method:'POST',headers:{origin,'content-type':'application/json','content-length':'20'},body:JSON.stringify([ids[0]])})).status,code)
}
// 以前からの60曲も受け取れる
const last=oldIds.at(-1);await check('checkout',200,[last]);for(const f of ['flac','mp3'])await check('download?id='+last+'&format='+f,200)
console.log('PASS 9 previews, 180 items, checkout and access controls (mock)')
