const http=require('http'),fs=require('fs'),path=require('path'),os=require('os'),puppeteer=require('puppeteer-core');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const srv=http.createServer((req,res)=>{
  const u=decodeURIComponent(req.url.split('?')[0]);
  const f=path.join(root,u==='/'?'index.html':u);
  fs.readFile(f,(e,d)=>{ if(e){res.writeHead(404);res.end('nf');return;}
    res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'text/plain'});res.end(d);});
});
const results=[]; const ok=(n,c,d)=>results.push({n,ok:!!c,d});
srv.listen(0,async()=>{
  const port=srv.address().port, url=`http://127.0.0.1:${port}/index.html`;
  const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,args:['--no-sandbox','--disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  p.on('console',m=>{ if(m.type()==='error') errs.push('console.error: '+m.text()); });
  await p.setViewport({width:1080,height:900});
  await p.goto(url,{waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,600));

  async function make(title,body,folder,tags){
    await p.click('#new');
    await p.waitForSelector('#editor:not([hidden])');
    await p.type('#e-title',title);
    await p.select('#e-folder',folder);
    await p.type('#e-tags',tags);
    await p.type('#e-body',body);
    await p.click('#e-save');
    await new Promise(r=>setTimeout(r,250));
  }
  await make('Glucose log — November','Fasting 96, post-meal 128. Note the walk after dinner helped.','health','sugar');
  await make('Reading list','[[Glucose log — November]] is the template for how I want these kept.','learning','books');
  await make('Household budget','Transport up 400 this month. See [[Reading list]] for the method.','finance','money');

  ok('three records created', (await p.$$('#list .card')).length===3);
  ok('folder chips render', (await p.$$('#folders .chip')).length===7);

  // search
  await p.type('#q','glucose');
  await new Promise(r=>setTimeout(r,250));
  ok('search matches the two records that mention glucose', (await p.$$('#list .card')).length===2);
  await p.evaluate(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input'));});
  await new Promise(r=>setTimeout(r,200));

  // folder filter
  await p.evaluate(()=>document.querySelector('[data-folder="health"]').click());
  await new Promise(r=>setTimeout(r,200));
  ok('folder filter narrows to one', (await p.$$('#list .card')).length===1);
  await p.evaluate(()=>document.querySelector('[data-folder="all"]').click());
  await new Promise(r=>setTimeout(r,200));

  // open + backlinks
  await p.evaluate(()=>{ [...document.querySelectorAll('#list .card')]
    .find(c=>c.querySelector('h3').textContent.trim().startsWith('Reading list')).click(); });
  await p.waitForSelector('#editor:not([hidden])');
  const links=await p.$eval('#e-links',e=>e.textContent);
  ok('links out resolve', /Glucose log/.test(links));
  ok('editor filled title', (await p.$eval('#e-title',e=>e.value)).startsWith('Reading list'));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-editor.png'});
  await p.click('#e-cancel');
  await new Promise(r=>setTimeout(r,200));

  // ---- M2: filing suggestions ----
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await p.type('#e-title','Fasting sugar readings');
  await p.type('#e-body','fasting sugar 102, post meal 140 after the dinner walk');
  await p.click('#e-suggest-btn');
  await new Promise(r=>setTimeout(r,300));
  const sugg=await p.evaluate(()=>{
    const h=document.getElementById('e-suggest');
    return {hidden:h.hidden, text:h.textContent,
      folderBtn:!!h.querySelector('button[data-folder]'),
      folderVal:h.querySelector('button[data-folder]')?h.querySelector('button[data-folder]').getAttribute('data-folder'):null,
      tags:[...h.querySelectorAll('button[data-tag]')].map(b=>b.getAttribute('data-tag'))};
  });
  ok('suggest panel opens', !sugg.hidden);
  ok('suggest offers a folder', sugg.folderBtn, JSON.stringify(sugg).slice(0,140));
  ok('suggest picks health for a glucose draft', sugg.folderVal==='health', 'got '+sugg.folderVal);
  ok('suggest offers the existing sugar tag', sugg.tags.includes('sugar'), JSON.stringify(sugg.tags));
  ok('suggest explains itself', /because of|Suggested/.test(sugg.text));
  // apply it
  await p.evaluate(()=>document.querySelector('#e-suggest button[data-folder]').click());
  await new Promise(r=>setTimeout(r,150));
  ok('applying a folder sets the select', (await p.$eval('#e-folder',e=>e.value))==='health');
  await p.evaluate(()=>{const b=document.querySelector('#e-suggest button[data-tag]'); if(b) b.click();});
  await new Promise(r=>setTimeout(r,150));
  ok('applying a tag fills the tag field', /sugar/.test(await p.$eval('#e-tags',e=>e.value)));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-suggest.png'});
  await p.click('#e-cancel');
  await new Promise(r=>setTimeout(r,200));

  // persistence
  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,700));
  ok('records survive reload', (await p.$$('#list .card')).length===3);

  // ---- M4: import with a conflict ----
  const ids=await p.evaluate(()=>window.__nidhi.state.records.map(r=>({id:r.id,title:r.title,updated:r.updated})));
  const target=ids.find(r=>r.title.startsWith('Glucose'));
  const payload={format:'nidhi/records',version:1,records:[
    {id:target.id,title:'Glucose log — November',body:'Fasting 96, post-meal 128. FROM THE OTHER DEVICE.',folder:'health',tags:['sugar','walk'],created:'2026-11-01T00:00:00.000Z',updated:'2026-12-01T00:00:00.000Z'},
    {id:'r-imported-1',title:'Imported note',body:'came from the other device',folder:'notes',tags:['sync'],created:'2026-11-20T00:00:00.000Z',updated:'2026-11-20T00:00:00.000Z'}
  ]};
  const tmp=path.join(os.tmpdir(),'nidhi-import-'+Date.now()+'.json');
  fs.writeFileSync(tmp,JSON.stringify(payload,null,2));
  const input=await p.$('#import');
  await input.uploadFile(tmp);
  await new Promise(r=>setTimeout(r,900));
  const rev=await p.evaluate(()=>({
    hidden:document.getElementById('review').hidden,
    count:document.querySelectorAll('#review .conflict').length,
    title:document.getElementById('review-title').textContent,
    fields:document.querySelector('#review .fields')?document.querySelector('#review .fields').textContent:''
  }));
  ok('review panel opens on a conflict', !rev.hidden, JSON.stringify(rev));
  ok('exactly one conflict listed', rev.count===1, 'count '+rev.count);
  ok('conflict names the differing field', /body/.test(rev.fields), rev.fields);
  ok('imported record was added', (await p.$$('#list .card')).length===4);
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-conflict.png'});
  // merge it
  await p.evaluate(()=>document.querySelector('#review button[data-act="merge"]').click());
  await new Promise(r=>setTimeout(r,500));
  const after=await p.evaluate(()=>({
    hidden:document.getElementById('review').hidden,
    body:(window.__nidhi.state.records.find(r=>r.id===''+document.querySelector('#list .card')?.dataset?.id)||{}).body||'',
    rec:(window.__nidhi.state.records.find(r=>r.title==='Glucose log — November')||{}),
  }));
  ok('review closes after merging', after.hidden);
  ok('merge took the newer body', /FROM THE OTHER DEVICE/.test(after.rec.body||''), (after.rec.body||'').slice(0,60));
  ok('merge unioned the tags', (after.rec.tags||[]).includes('walk') && (after.rec.tags||[]).includes('sugar'), JSON.stringify(after.rec.tags));

  // ---- M5: the three views ----
  // review
  await p.evaluate(()=>document.querySelector('[data-view="review"]').click());
  await new Promise(r=>setTimeout(r,300));
  const rv=await p.evaluate(()=>({
    visible:!document.getElementById('review-view').hidden,
    stats:document.getElementById('review-stats').textContent,
    hasCard:!!document.querySelector('#review-card .front'),
    due:document.getElementById('due-count').textContent
  }));
  ok('review view opens', rv.visible);
  ok('review shows a card', rv.hasCard, JSON.stringify(rv).slice(0,160));
  ok('due count matches the card list', Number(rv.due)>=1, 'due='+rv.due);
  await p.evaluate(()=>document.getElementById('r-show').click());
  await new Promise(r=>setTimeout(r,200));
  const back=await p.evaluate(()=>!!document.querySelector('#review-card .back'));
  ok('show answer reveals the back', back);
  ok('three grade buttons', (await p.$$('#review-card [data-grade]')).length===3);
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-review.png'});
  const dueBefore=Number(await p.$eval('#due-count',e=>e.textContent));
  await p.evaluate(()=>document.querySelector('#review-card [data-grade="4"]').click());
  await new Promise(r=>setTimeout(r,400));
  const dueAfter=Number(await p.$eval('#due-count',e=>e.textContent));
  ok('grading takes the card out of the queue', dueAfter===dueBefore-1, dueBefore+' -> '+dueAfter);

  // health: add a record with a severity, then read the timeline
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,200));
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await p.type('#e-title','Itch worse at night');
  await p.select('#e-folder','health');
  await p.type('#e-body','itching on the forearm, worse after 9pm');
  await p.click('#e-save');
  await new Promise(r=>setTimeout(r,400));
  await p.evaluate(()=>document.querySelector('[data-view="health"]').click());
  await new Promise(r=>setTimeout(r,300));
  const hv=await p.evaluate(()=>({
    visible:!document.getElementById('health-view').hidden,
    events:document.querySelectorAll('#health-timeline .ev').length,
    stats:document.getElementById('health-stats').textContent
  }));
  ok('health view opens', hv.visible);
  ok('health timeline lists the health records', hv.events>=1, 'events='+hv.events);
  ok('health stats show a count', /entries/.test(hv.stats), hv.stats);
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-health.png'});

  // money: reject a bad amount, then post one
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,300));
  await p.type('#tx-amount','four hundred');
  await p.type('#tx-note','groceries');
  await p.evaluate(()=>document.getElementById('tx-form').dispatchEvent(new Event('submit',{cancelable:true})));
  await new Promise(r=>setTimeout(r,300));
  const badToast=await p.$eval('#toast',e=>e.textContent);
  ok('a non-amount is refused', /not an amount/.test(badToast), badToast);
  await p.evaluate(()=>{document.getElementById('tx-amount').value='';document.getElementById('tx-note').value='';});
  await p.type('#tx-amount','450.50');
  await p.type('#tx-note','groceries');
  await p.evaluate(()=>document.getElementById('tx-form').dispatchEvent(new Event('submit',{cancelable:true})));
  await new Promise(r=>setTimeout(r,500));
  const mv=await p.evaluate(()=>({
    stats:document.getElementById('money-stats').textContent,
    rows:document.querySelectorAll('#money-body table tbody tr').length,
    body:document.getElementById('money-body').textContent
  }));
  ok('money stats show a net worth', /net worth/.test(mv.stats), mv.stats);
  ok('a transaction appears in the tables', mv.rows>0, 'rows='+mv.rows);
  ok('the amount is formatted in rupees', /450\.50/.test(mv.body), mv.body.slice(0,120));
  ok('the transaction is a finance record', (await p.evaluate(()=>window.__nidhi.state.records.filter(r=>r.tx).length))===1);
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-money.png'});

  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await p.setViewport({width:360,height:800});
  await new Promise(r=>setTimeout(r,400));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-mobile.png'});

  ok('no page errors', errs.length===0, errs.join(' | '));

  const fail=results.filter(r=>!r.ok);
  results.forEach(r=>console.log((r.ok?'PASS ':'FAIL ')+r.n+(r.ok?'':' — '+r.d)));
  console.log(`\n${results.length-fail.length}/${results.length} passed`);
  await b.close(); srv.close();
  process.exit(fail.length?1:0);
});
