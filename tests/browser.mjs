import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
for (const engine of [chromium,webkit]) {
  const port=engine===chromium ? 8111 : 8112;
  const base='http://127.0.0.1:'+port+'/';
  const server=spawn('python3',['-u','-m','http.server',String(port),'--bind','127.0.0.1']);
  await once(server.stdout,'data');
  const browser=await engine.launch();
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)});
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,300))});
  const tab=t=>page.click('[data-tab="'+t+'"]');
  const btn=t=>page.getByRole('button',{name:t,exact:true}).first().click();
  try {
    await page.goto(base);
    await page.waitForSelector('#palette .tile');
    await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    assert.equal(await page.locator('#palette .tile').count(),29);
    await page.locator('#palette .tile').first().click();
    assert.equal(await page.locator('#hand .tile').count(),1);
    await btn('取り消し');
    assert.equal(await page.locator('#hand .tile').count(),0);
    await tab('data');await btn('サンプル局面');
    for (const [width,height] of [[320,640],[390,844],[844,390],[1280,820]]) {
      await page.setViewportSize({width,height});
      const dims=await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,...[...document.querySelectorAll('.river')].map(x=>x.scrollWidth-x.clientWidth)]);
      console.log(engine.name(),width,dims);
      assert(dims.every(n=>n<=1));
    }
    await page.setViewportSize({width:390,height:844});
    await tab('simple');
    assert(await page.locator('#simple-result .cand').count()>1);
    await tab('ai');
    await page.locator('#ai-setup input[type=checkbox]').first().check();
    await page.locator('.model-guide input').setInputFiles('models/riichi-3p-2612.safetensors');
    await page.waitForFunction(()=>document.querySelector('.model-guide summary')?.textContent.includes('確認済み') || !!document.querySelector('#install-status .error'),null,{timeout:45000}).catch(async e=>{console.log(await page.innerText('#ai-setup'));throw e});
    console.log('install',engine.name(),await page.innerText('.model-guide'));
    assert((await page.innerText('.model-guide')).includes('確認済み'));
    await btn('練習用の履歴で試す');
    const infer=async()=>{
      await btn('この時点の判断を分析');
      await page.waitForSelector('#ai-result .cand, #ai-result .error',{timeout:90000});
      console.log(engine.name(),(await page.innerText('#ai-result')).slice(0,200));
      assert(await page.locator('#ai-result .cand').count()>1);
    };
    await infer();
    await btn('局全体の自家の判断を分析');
    await page.waitForSelector('#ai-result .cand, #ai-result .error',{timeout:60000});
    assert(await page.locator('#ai-result .cand').count()>0);
    await page.reload();
    await page.waitForSelector('#palette .tile');
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    console.log('SW control',engine.name(),await page.evaluate(async()=>[navigator.serviceWorker.controller.scriptURL,(await (await caches.open('sanma-lab-v0.2.1')).keys()).length]));
    // Stop the actual HTTP origin; WebKit's simulated offline mode can abort navigation before SW dispatch.
    server.kill();await once(server,'exit');
    if(engine===chromium) await page.context().setOffline(true);
    await page.reload();
    await tab('ai');await btn('練習用の履歴で試す');
    await page.waitForFunction(()=>document.querySelector('.model-guide summary')?.textContent.includes('確認済み'));
    await infer();
    if(engine===chromium) {
      const results=await page.evaluate(async()=>{
        const api=await import('./js/ai.js'), review=await import('./js/review.js');
        const rows=[];
        for(const bot of ['A','B','C']){
          const opts={source:'cache',seat:0,bot,eastOnly:false,backend:'wasm'};
          const {result:r,backend,manifest}=await api.analyze(review.practiceLog(),opts);
          rows.push([bot,backend,manifest.game,r.top_k[0].mjai.type,r.top_k[0].prob,r.tile_danger?.classes,api.expectedReward(r,manifest)]);
          await api.closeClient();
        }
        return rows;
      });
      console.log('official 3p offline',JSON.stringify(results));
      assert(results.every(r=>r[1]==='wasm'&&r[2]==='riichi_3p'&&Number.isFinite(r[4])));
    }
    assert.deepEqual(errors,[]);
  } finally {if(!server.killed)server.kill();await browser.close()}
}
