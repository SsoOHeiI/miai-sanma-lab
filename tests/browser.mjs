import {chromium} from "playwright"
import assert from "node:assert/strict"
const browser=await chromium.launch()
try {
 const page=await browser.newPage({viewport:{width:390,height:844}})
 page.on('console',m=>console.log(m.text()))
 page.on('pageerror',e=>console.error(e))
 await page.goto('http://127.0.0.1:8111/')
 const result=await page.evaluate(async()=>{
   const {Riichi3P}=await import('./engine/dist/index.js')
   const url=f=>new URL('./engine/'+f,location.href).href
   const client=await Riichi3P.create({modelUrl:url('riichi-3p-2612.safetensors'),expectedSha256:'a5e36dd77e476705a3f0f54f508a3d48d8472cf13945b261e148e90afb12ac24',wasmUrl:url('dist/mikiri.mjs'),seat:0,bot:'A',backend:'wasm',topK:40})
   const h='1p 2p 3p 4p 5p 6p 7p 8p 2s 3s 4s 7s 7s'.split(' '),hidden=Array(13).fill('?')
   const r=await client.feed([{type:'start_game',id:0},{type:'start_kyoku',bakaze:'E',kyoku:1,honba:0,kyotaku:0,oya:0,dora_marker:'4s',scores:[35000,35000,35000],tehais:[h,hidden,hidden]},{type:'tsumo',actor:0,pai:'N'}],{withOutcome:false})
   await client.close()
   return r
 })
 console.log(JSON.stringify(result.top_k.slice(0,4)))
 assert(result.acted && result.top_k.length>1 && Number.isFinite(result.top_k[0].prob))
} finally {await browser.close()}
