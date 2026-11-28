/* The optional model: off by default, the demo runs in-tab, and a configured
   local provider drafts through a fake endpoint. */
const http=require('http'),fs=require('fs'),path=require('path'),puppeteer=require('puppeteer-core');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.wasm':'application/wasm','.lmk':'application/octet-stream','.webmanifest':'application/manifest+json'};
const srv=http.createServer((req,res)=>{const u=decodeURIComponent(req.url.split('?')[0]);
  const f=path.join(root,u.endsWith('/')?u+'index.html':u);
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end('nf');return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'text/plain'});res.end(d);});});
const results=[]; const ok=(n,c,d)=>results.push({n,ok:!!c,d});
(async()=>{
  await new Promise(r=>srv.listen(0,r));
  const port=srv.address().port, base=`http://127.0.0.1:${port}`;
  const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,args:['--no-sandbox','--disable-gpu']});
  const p=await b.newPage();
  const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.setViewport({width:1080,height:820});
  await p.goto(base+'/play/',{waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,600));
  await p.click('#welcome-create');
  await new Promise(r=>setTimeout(r,900));

  // off by default
  await p.evaluate(()=>{const c=document.querySelector('#list .card'); c.focus(); c.click();});
  await p.waitForSelector('#editor:not([hidden])');
  ok('no draft button while the model is off', await p.$eval('#e-draft-btn', e=>e.hidden));

  // the sheet opens and says what leaves the device
  await p.click('#model-btn');
  await new Promise(r=>setTimeout(r,350));
  const sheet=await p.evaluate(()=>({
    open:!document.getElementById('model-sheet').hidden,
    providers:[...document.querySelectorAll('#lm-provider option')].map(o=>o.value),
    note:document.getElementById('lm-note').textContent
  }));
  ok('the model sheet opens', sheet.open, JSON.stringify(sheet).slice(0,90));
  ok('it lists four providers', sheet.providers.length===4, JSON.stringify(sheet.providers));
  ok('it says the vault works without it', /without it|complete/i.test(sheet.note), sheet.note);

  // pick byok: the note must say the text leaves
  await p.select('#lm-provider','byok');
  await new Promise(r=>setTimeout(r,250));
  const byok=await p.evaluate(()=>({
    note:document.getElementById('lm-provider-note').textContent,
    keyShown:!document.getElementById('lm-key-row').hidden,
    fields:!document.getElementById('lm-fields').hidden
  }));
  ok('byok says the text is sent', /sent to the endpoint/i.test(byok.note), byok.note);
  ok('byok asks for a key', byok.keyShown);
  ok('byok shows the endpoint fields', byok.fields);

  // lm-kit: the demo runs here, with no key
  await p.select('#lm-provider','lm-kit');
  await new Promise(r=>setTimeout(r,250));
  const kit=await p.evaluate(()=>({
    demo:!document.getElementById('lm-demo').hidden,
    note:document.getElementById('lm-provider-note').textContent
  }));
  ok('lm-kit shows a demo panel', kit.demo);
  ok('lm-kit admits the values are wrong', /mostly wrong/i.test(kit.note), kit.note);
  await p.click('#lm-try');
  await new Promise(r=>setTimeout(r,4000));
  const demo=await p.evaluate(()=>document.getElementById('lm-demo-out').textContent);
  ok('the demo model runs in this tab', demo.indexOf('{') !== -1 && /ms/.test(demo), demo.slice(0,120));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-model.png'});

  // choose the local provider and draft through a stubbed endpoint
  await p.select('#lm-provider','local');
  await new Promise(r=>setTimeout(r,200));
  await p.evaluate(()=>{document.getElementById('lm-endpoint').value='http://127.0.0.1:11434/api/generate';});
  await p.click('#lm-save');
  await new Promise(r=>setTimeout(r,400));
  ok('saving closes the sheet', await p.$eval('#model-sheet', e=>e.hidden));

  // with a provider on, the draft button appears
  await p.evaluate(()=>{const c=document.querySelector('#list .card'); c.focus(); c.click();});
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  ok('the draft button appears when a provider is on', !(await p.$eval('#e-draft-btn', e=>e.hidden)));

  // stub the endpoint and draft
  await p.evaluate(()=>{
    window.fetch = function(url, init){
      if (String(url).indexOf('11434') === -1) return Promise.reject(new Error('unexpected host '+url));
      return Promise.resolve({ok:true, json:()=>Promise.resolve({response:'{"title":"Drafted by the model","folder":"finance","tags":["budget","household"]}'})});
    };
  });
  await p.evaluate(()=>{document.getElementById('e-title').value='';document.getElementById('e-tags').value='';});
  await p.click('#e-draft-btn');
  await new Promise(r=>setTimeout(r,900));
  const drafted=await p.evaluate(()=>({
    title:document.getElementById('e-title').value,
    tags:document.getElementById('e-tags').value,
    folder:document.getElementById('e-folder').value
  }));
  ok('the draft fills the title', drafted.title==='Drafted by the model', drafted.title);
  ok('and the tags', /budget/.test(drafted.tags) && /household/.test(drafted.tags), drafted.tags);
  ok('and the folder', drafted.folder==='finance', drafted.folder);

  // a model that answers with prose changes nothing
  await p.evaluate(()=>{window.fetch = ()=>Promise.resolve({ok:true, json:()=>Promise.resolve({response:'I am sorry, I cannot help.'})});});
  await p.evaluate(()=>{document.getElementById('e-title').value='';});
  await p.click('#e-draft-btn');
  await new Promise(r=>setTimeout(r,700));
  ok('prose instead of JSON fills nothing',
     (await p.evaluate(()=>document.getElementById('e-title').value))==='');

  // turning it off removes the button again
  await new Promise(r=>setTimeout(r,400));
  const cover=await p.evaluate(()=>{
    const el=document.getElementById('model-btn'); const r=el.getBoundingClientRect();
    const top=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2);
    return {id:top?top.id||top.tagName:null, sheets:[...document.querySelectorAll('.sheet')].filter(s=>!s.hidden).map(s=>s.id)};
  });
  ok('the model button is reachable with the editor open', cover.id==='model-btn', JSON.stringify(cover));
  await p.click('#model-btn');
  await new Promise(r=>setTimeout(r,300));
  await p.select('#lm-provider','none');
  await p.click('#lm-save');
  await new Promise(r=>setTimeout(r,400));
  ok('turning the model off hides the button', await p.$eval('#e-draft-btn', e=>e.hidden));

  ok('no page errors', errs.length===0, errs.join(' | '));
  await b.close(); srv.close();
  report();
})().catch(async (e) => { results.push({n:'no exception escaped', ok:false, d:e.message}); try{await b.close();}catch(_){}; srv.close(); report(); });

function report(){
  const fail=results.filter(r=>!r.ok);
  results.forEach(r=>console.log((r.ok?'PASS ':'FAIL ')+r.n+(r.ok?'':' — '+r.d)));
  console.log(`\n${results.length-fail.length}/${results.length} passed`);
  process.exit(fail.length?1:0);
}
