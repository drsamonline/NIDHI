const http=require('http'),fs=require('fs'),path=require('path'),puppeteer=require('puppeteer-core');
const {createHost}=require('../kits/lan-host.js');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
const srv=http.createServer((req,res)=>{const u=decodeURIComponent(req.url.split('?')[0]);
  fs.readFile(path.join(root,u==='/'?'index.html':u),(e,d)=>{if(e){res.writeHead(404);res.end('nf');return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(u)]||'text/plain'});res.end(d);});});
const results=[]; const ok=(n,c,d)=>results.push({n,ok:!!c,d});
(async()=>{
  await new Promise(r=>srv.listen(0,r));
  const port=srv.address().port, url=`http://127.0.0.1:${port}/play/index.html`;
  const host=createHost({room:'nidhi',app:'nidhi',pin:'4821',history:20});
  const hport=await host.listen(0);
  const hostUrl=`http://127.0.0.1:${hport}`;

  const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,args:['--no-sandbox','--disable-gpu']});
  const errs=[]; const expected=[];
  const mk=async()=>{
    const ctx=await b.createBrowserContext();
    const p=await ctx.newPage();
    p.on('pageerror',e=>errs.push('PAGEERROR '+e.message));
    p.on('console',m=>{if(m.type()==='error'){
      const t=m.text();
      /* a 403 from the host's /send is what a wrong PIN looks like; the probe
         makes exactly one of them on purpose */
      if(/403/.test(t)) expected.push(t); else errs.push('CONSOLE '+t);
    }});
    await p.setViewport({width:900,height:800});
    await p.goto(url,{waitUntil:'networkidle0'});
    await new Promise(r=>setTimeout(r,500));
    return p;
  };
  const A=await mk(), B=await mk();

  async function connect(p){
    await p.evaluate(()=>document.querySelector('[data-view="sync"]').click());
    await new Promise(r=>setTimeout(r,200));
    await p.type('#sync-url', hostUrl);
    await p.type('#sync-pin','4821');
    await p.evaluate(()=>document.getElementById('sync-form').dispatchEvent(new Event('submit',{cancelable:true})));
    await new Promise(r=>setTimeout(r,900));
    return p.$eval('#sync-status',e=>e.textContent);
  }
  const stA=await connect(A);
  ok('device A connects', /connected/.test(stA), stA);
  const stB=await connect(B);
  ok('device B connects', /connected/.test(stB), stB);

  // A creates a record
  await A.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,200));
  await A.click('#new');
  await A.waitForSelector('#editor:not([hidden])');
  await A.type('#e-title','From the laptop');
  await A.type('#e-body','this should reach the phone');
  await A.click('#e-save');
  await new Promise(r=>setTimeout(r,1200));

  const bCards=await B.$$('#list .card');
  const bTitles=await B.evaluate(()=>[...document.querySelectorAll('#list .card h3')].map(h=>h.textContent.trim()));
  ok('the record reaches the other device', bTitles.some(t=>t.startsWith('From the laptop')), JSON.stringify(bTitles));

  // B edits it back
  await B.evaluate(()=>{ [...document.querySelectorAll('#list .card')]
    .find(c=>c.querySelector('h3').textContent.includes('From the laptop')).click(); });
  await B.waitForSelector('#editor:not([hidden])');
  await B.evaluate(()=>{const t=document.getElementById('e-body');t.value='edited on the phone';});
  await B.click('#e-save');
  await new Promise(r=>setTimeout(r,1200));
  const aBody=await A.evaluate(()=>{
    const r=window.__nidhi.state.records.find(x=>x.title==='From the laptop');
    return r?r.body:'(missing)';
  });
  ok('the edit comes back to the first device', /edited on the phone/.test(aBody), aBody);

  // the log records what arrived
  const log=await A.evaluate(()=>document.getElementById('sync-log').textContent);
  ok('the log says what arrived', /merged|new/.test(log), log.slice(0,120));

  // a wrong PIN is refused, and the app says so
  const C=await mk();
  await C.evaluate(()=>document.querySelector('[data-view="sync"]').click());
  await new Promise(r=>setTimeout(r,200));
  await C.type('#sync-url', hostUrl);
  await C.type('#sync-pin','0000');
  await C.evaluate(()=>document.getElementById('sync-form').dispatchEvent(new Event('submit',{cancelable:true})));
  await new Promise(r=>setTimeout(r,900));
  const stC=await C.$eval('#sync-status',e=>e.textContent);
  const cCards=(await C.$$('#list .card')).length;
  ok('a wrong PIN does not join', /^not connected/.test(stC), stC);
  ok('and receives nothing', cCards===0, 'cards='+cCards);

  // ---- R49: vectors tell an ordinary edit from a real branch ----
  // an edit on one device propagates without a review
  await B.evaluate(()=>{const c=document.querySelector('#list .card'); c.focus(); c.click();});
  await B.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  await B.evaluate(()=>{document.getElementById('e-body').value='edited on B'; window.__nidhi.state.draftTouched=true;});
  await B.click('#e-save');
  await new Promise(r=>setTimeout(r,1500));
  const syncedBody=await A.evaluate(()=>{
    const r=window.__nidhi.state.records.filter(x=>x.body&&x.body.indexOf('edited on B')!==-1)[0];
    return r ? r.body : '';
  });
  ok('an ordinary edit propagates', syncedBody==='edited on B', syncedBody);
  ok('and asks nothing', (await A.evaluate(()=>window.__nidhi.state.conflicts.length))===0,
     'conflicts='+(await A.evaluate(()=>window.__nidhi.state.conflicts.length)));

  // two devices editing the same record without seeing each other is a branch
  await B.evaluate(()=>document.getElementById('sync-stop').click());
  await new Promise(r=>setTimeout(r,600));
  await A.evaluate(()=>{const c=document.querySelector('#list .card'); c.focus(); c.click();});
  await A.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  await A.evaluate(()=>{document.getElementById('e-body').value='edited on A'; window.__nidhi.state.draftTouched=true;});
  await A.click('#e-save');
  await new Promise(r=>setTimeout(r,700));
  await B.evaluate(()=>{const c=document.querySelector('#list .card'); c.focus(); c.click();});
  await B.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  await B.evaluate(()=>{document.getElementById('e-body').value='edited on B twice'; window.__nidhi.state.draftTouched=true;});
  await B.click('#e-save');
  await new Promise(r=>setTimeout(r,700));

  // B comes back and offers its vault
  await B.evaluate(()=>document.querySelector('[data-view="sync"]').click());
  await new Promise(r=>setTimeout(r,300));
  await B.evaluate((h)=>{
    document.getElementById('sync-url').value=h;
    document.getElementById('sync-pin').value='4821';
    document.getElementById('sync-form').dispatchEvent(new Event('submit',{cancelable:true}));
  }, hostUrl);
  await new Promise(r=>setTimeout(r,2500));

  const branch=await A.evaluate(()=>({
    conflicts: window.__nidhi.state.conflicts.length,
    review: !document.getElementById('review').hidden,
    body: (window.__nidhi.state.records[0]||{}).body
  }));
  ok('a genuine branch is held for review', branch.conflicts>0, JSON.stringify(branch));
  ok('and the review is open', branch.review, JSON.stringify(branch));
  ok('with the local copy left alone', branch.body==='edited on A', branch.body);

  // ---- R48: a pair line fills all three fields ----
  await A.evaluate(()=>document.querySelector('[data-view="sync"]').click());
  await new Promise(r=>setTimeout(r,300));
  await A.evaluate((h)=>{
    const code = window.NidhiSync.pairCode({ url: h, pin: '4821', room: 'nidhi' });
    const u = document.getElementById('sync-url');
    u.value = code;
    document.getElementById('sync-pin').value = '';
    document.getElementById('sync-form').dispatchEvent(new Event('submit',{cancelable:true}));
  }, hostUrl);
  await new Promise(r=>setTimeout(r,900));
  const filled=await A.evaluate(()=>({
    url:document.getElementById('sync-url').value,
    pin:document.getElementById('sync-pin').value,
    room:document.getElementById('sync-room').value
  }));
  ok('a pair line fills the address', filled.url===hostUrl, filled.url);
  ok('and the pin', filled.pin==='4821', filled.pin);
  ok('and the room', filled.room==='nidhi', filled.room);

  // ---- R47: discovery says why it cannot scan from localhost ----
  const scanNote=await A.evaluate(()=>{
    document.getElementById('sync-find').click();
    return true;
  });
  await new Promise(r=>setTimeout(r,600));
  const scanMsg=await A.evaluate(()=>document.getElementById('toast').textContent);
  ok('discovery explains that localhost has no subnet to scan',
     /network address|no subnet|नेटवर्क|નેટવર્ક/i.test(scanMsg), scanMsg.slice(0,100));

  // ---- R08: the log of what arrived survives a reload ----
  await A.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,800));
  await A.evaluate(()=>document.querySelector('[data-view="sync"]').click());
  await new Promise(r=>setTimeout(r,400));
  const keptLog=await A.evaluate(()=>document.getElementById('sync-log').textContent);
  ok('the sync log survives a reload', /merged|new/.test(keptLog), keptLog.slice(0,120));

  await A.evaluate(()=>document.querySelector('[data-view="sync"]').click());
  await new Promise(r=>setTimeout(r,400));
  await A.screenshot({path:require('os').tmpdir()+'/nidhi-shot-sync.png'});
  ok('the wrong PIN was refused by the host', expected.length>=1, 'expected='+expected.length);
  ok('no unexpected page errors', errs.length===0, errs.join(' | '));

  const fail=results.filter(r=>!r.ok);
  results.forEach(r=>console.log((r.ok?'PASS ':'FAIL ')+r.n+(r.ok?'':' — '+r.d)));
  console.log(`\n${results.length-fail.length}/${results.length} passed`);
  await b.close(); srv.close(); host.close();
  process.exit(fail.length?1:0);
})();
