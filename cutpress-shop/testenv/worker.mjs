// 音楽ショップの決済テスト用。本番と同じ ../worker.mjs を、Stripe のテスト鍵とダミーの音で動かす
import shop from '../worker.mjs'
import page from '../page.html'
import catalog from '../static/shop/catalog.json'
import mp3 from './dummy.mp3'
import flac from './dummy-flac.bin'
const body=page.replace(/^---[\s\S]*?---\s*/,'')
const html=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>【テスト環境】音楽ショップ</title>
<style>body{margin:0;font:16px/1.8 sans-serif;background:#F5F3ED;color:#171819}.wrap{max-width:1000px;margin:auto;padding:0 20px}.page-hero{padding:40px 0}.btn{padding:10px 20px;border:1px solid currentColor;background:#fff;color:#171819;font:inherit}.test{background:#B4472A;color:#fff;padding:12px 20px;margin:0}</style>
<p class="test">テスト環境です。実際の商品は買えません。音はダミーで、本物のカードは使わないでください。</p><main>${body}</main></html>`
const ASSETS={async fetch(input){
 const p=new URL(typeof input==='string'?input:input.url).pathname
 if(p==='/shop/')return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','X-Robots-Tag':'noindex'}})
 if(p==='/shop/catalog.json')return Response.json(catalog)
 if(p.startsWith('/shop/art/'))return Response.redirect('https://cutpress.net'+p,302)
 return new Response('',{status:404})
}}
// 80曲分のダミーをテスト用バケットに置く（すでにあれば何もしない）
async function seed(store){
 if(await store.head('seeded'))return
 const ids=catalog.flatMap(r=>r.tracks.map(t=>t.id)),jobs=[]
 for(const id of ids){
  const dir=id.startsWith('ritual-protocol-')?'05_Ritual_Protocol_20_FLAC/':'cutpress-private-audio/masters/'
  jobs.push([dir+id+'.flac',flac],['mp3/'+id+'.mp3',mp3])
 }
 while(jobs.length)await Promise.all(jobs.splice(0,6).map(([k,v])=>store.put(k,v)))
 await store.put('seeded',String(ids.length))
}
export default {async fetch(req,env){
 const {pathname,origin}=new URL(req.url)
 if(pathname==='/')return Response.redirect(origin+'/shop/',302)
 // 本番の鍵では動かさない
 const key=/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY||'')?env.STRIPE_SECRET_KEY:undefined
 if(pathname==='/shop/')await seed(env.VAULT)
 return shop.fetch(req,{SALES:env.SALES,ORIGIN:env.ORIGIN,VAULT:env.VAULT,ASSETS,STRIPE_SECRET_KEY:key})
}}
