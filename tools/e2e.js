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
  const port=srv.address().port, url=`http://127.0.0.1:${port}/play/index.html`;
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
  /* "Newest wins" needs a remote that IS newer, and a fixed date stops being newer
     as the calendar moves: pinned at 2026-12-01 this assertion started failing on
     2026-12-02, when the record the test had just typed became the newer copy and the
     merge correctly kept it. The fixture is relative to now for that reason. */
  const remoteUpdated=new Date(Date.now()-1000).toISOString();
  const ids=await p.evaluate(()=>window.__nidhi.state.records.map(r=>({id:r.id,title:r.title,updated:r.updated})));
  const target=ids.find(r=>r.title.startsWith('Glucose'));
  ok('the local copy is older than the incoming one', new Date(target.updated) < new Date(remoteUpdated), target.updated);
  const payload={format:'nidhi/records',version:1,records:[
    {id:target.id,title:'Glucose log — November',body:'Fasting 96, post-meal 128. FROM THE OTHER DEVICE.',folder:'health',tags:['sugar','walk'],created:'2026-11-01T00:00:00.000Z',updated:remoteUpdated},
    {id:'r-imported-1',title:'Imported note',body:'came from the other device',folder:'notes',tags:['sync'],created:'2026-11-20T00:00:00.000Z',updated:'2026-11-20T00:00:00.000Z'}
  ]};
  const tmp=path.join(os.tmpdir(),'nidhi-import-'+Date.now()+'.json');
  fs.writeFileSync(tmp,JSON.stringify(payload,null,2));
  const input=await p.$('#import');
  await input.uploadFile(tmp);
  await new Promise(r=>setTimeout(r,700));
  // R17: the import asks first — confirm it, then the conflict review appears
  ok('the import asks before writing', !(await p.$eval('#import-sheet',e=>e.hidden)));
  await p.click('#import-confirm');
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
  ok('the merged record is not stamped older than the copy it took', new Date(after.rec.updated) >= new Date(remoteUpdated), after.rec.updated+' vs '+remoteUpdated);
  ok('merge unioned the tags', (after.rec.tags||[]).includes('walk') && (after.rec.tags||[]).includes('sugar'), JSON.stringify(after.rec.tags));

  // ---- R02: undelete ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,250));
  const before=await p.$$('#list .card');
  const toDelete=await p.evaluate(()=>{
    const c=[...document.querySelectorAll('#list .card')].find(x=>x.querySelector('h3').textContent.includes('Household budget'));
    return c?c.dataset.id:null;
  });
  await p.evaluate(()=>{[...document.querySelectorAll('#list .card')]
    .find(c=>c.querySelector('h3').textContent.includes('Household budget')).click();});
  await p.waitForSelector('#editor:not([hidden])');
  p.once('dialog', async d=>{ await d.accept(); });
  await p.click('#e-del');
  await new Promise(r=>setTimeout(r,600));
  ok('deleting removes it from the list', (await p.$$('#list .card')).length===before.length-1);
  ok('a recently-deleted chip appears', !!(await p.$('#folders [data-folder="__deleted"]')));
  await p.evaluate(()=>document.querySelector('#folders [data-folder="__deleted"]').click());
  await new Promise(r=>setTimeout(r,300));
  const tombs=await p.$$('#list .card.tomb');
  ok('the deleted record is in Recently deleted', tombs.length===1, 'tombs='+tombs.length);
  const tombText=await p.$eval('#list .card.tomb',e=>e.textContent);
  ok('the tombstone kept its text', /Transport up/.test(tombText), tombText.slice(0,80));
  await p.evaluate(()=>document.querySelector('[data-act="restore"]').click());
  await new Promise(r=>setTimeout(r,500));
  ok('restoring empties Recently deleted', (await p.$$('#list .card.tomb')).length===0);
  await p.evaluate(()=>document.querySelector('#folders [data-folder="all"]').click());
  await new Promise(r=>setTimeout(r,300));
  const backIds=await p.evaluate(()=>[...document.querySelectorAll('#list .card')].map(c=>c.dataset.id));
  ok('the restored record is back in the list', backIds.includes(toDelete), JSON.stringify(backIds).slice(0,80));
  const restoredBody=await p.evaluate((id)=>{
    const r=window.__nidhi.state.records.find(x=>x.id===id);
    return r?{body:r.body,deleted:!!r.deleted}:null;
  }, toDelete);
  ok('restored with its text intact', restoredBody && /Transport up/.test(restoredBody.body), JSON.stringify(restoredBody));

  // purge is the real delete
  await p.evaluate(()=>{[...document.querySelectorAll('#list .card')]
    .find(c=>c.querySelector('h3').textContent.includes('Household budget')).click();});
  await p.waitForSelector('#editor:not([hidden])');
  p.once('dialog', async d=>{ await d.accept(); });
  await p.click('#e-del');
  await new Promise(r=>setTimeout(r,600));
  await p.evaluate(()=>document.querySelector('#folders [data-folder="__deleted"]').click());
  await new Promise(r=>setTimeout(r,300));
  p.once('dialog', async d=>{ await d.accept(); });
  await p.evaluate(()=>document.querySelector('[data-act="purge"]').click());
  await new Promise(r=>setTimeout(r,600));
  const purged=await p.evaluate((id)=>{
    const r=window.__nidhi.state.records.find(x=>x.id===id);
    return r?{body:r.body,tags:r.tags,purged:!!r.purged}:null;
  }, toDelete);
  ok('purging erases the text', purged && purged.body==='' && purged.tags.length===0, JSON.stringify(purged));
  await p.evaluate(()=>document.querySelector('#folders [data-folder="all"]').click());
  await new Promise(r=>setTimeout(r,250));

  // ---- R03: draft autosave ----
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await p.type('#e-title','Half-written note');
  await p.type('#e-body','this text was never saved');
  await new Promise(r=>setTimeout(r,700));
  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,700));
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  const banner=await p.evaluate(()=>({hidden:document.getElementById('e-draft').hidden,
    text:document.getElementById('e-draft').textContent}));
  ok('an unsaved draft is offered after a reload', !banner.hidden && /draft/i.test(banner.text), JSON.stringify(banner));
  await p.evaluate(()=>document.getElementById('draft-restore').click());
  await new Promise(r=>setTimeout(r,300));
  ok('restoring the draft fills the editor', /never saved/.test(await p.$eval('#e-body',e=>e.value)));
  await p.click('#e-cancel');
  await new Promise(r=>setTimeout(r,400));
  ok('closing the editor keeps the draft rather than losing it', await p.evaluate(()=>{
    return Object.keys(localStorage).filter(k=>k.indexOf('draft:')!==-1).length>0;
  }));
  // and Discard is how you actually throw it away
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate(()=>document.getElementById('draft-discard').click());
  await new Promise(r=>setTimeout(r,300));
  const keysLeft=await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.indexOf('draft')!==-1));
  ok('discarding clears it', keysLeft.length===0, JSON.stringify(keysLeft));
  await p.click('#e-cancel');
  await new Promise(r=>setTimeout(r,300));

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
  // ---- R18: search highlights matches and counts them ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,250));
  await p.click('#q');
  await p.type('#q','glucose');
  await new Promise(r=>setTimeout(r,350));
  const hl=await p.evaluate(()=>({
    marks:document.querySelectorAll('#list mark').length,
    markText:[...document.querySelectorAll('#list mark')].map(m=>m.textContent),
    count:document.getElementById('result-count').textContent,
    shown:!document.getElementById('result-count').hidden
  }));
  ok('matches are highlighted', hl.marks>0, JSON.stringify(hl.markText).slice(0,80));
  ok('the highlight is the query, in its original case', hl.markText.every(t=>/glucose/i.test(t)), JSON.stringify(hl.markText));
  ok('a result count is shown', hl.shown && /\d/.test(hl.count), hl.count);
  await p.evaluate(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input'));});
  await new Promise(r=>setTimeout(r,250));
  ok('clearing the query hides the count', await p.$eval('#result-count',e=>e.hidden));

  // ---- R12: rename a tag across the vault ----
  const tagBefore=await p.evaluate(()=>{
    const c=window.Nidhi.tagCounts(window.__nidhi.state.records)[0];
    return {tag:c.tag, count:c.count};
  });
  await p.evaluate((t)=>document.querySelector('#tags [data-tag="'+t+'"]').click(), tagBefore.tag);
  await new Promise(r=>setTimeout(r,300));
  p.once('dialog', async d=>{ await d.accept('renamed'); });
  await p.evaluate(()=>document.querySelector('#tags [data-rename]').click());
  await new Promise(r=>setTimeout(r,2200));
  const renamed=await p.evaluate((old)=>({
    old:window.__nidhi.state.records.filter(r=>(r.tags||[]).includes(old)).length,
    fresh:window.__nidhi.state.records.filter(r=>(r.tags||[]).includes('renamed')).length,
    active:document.querySelector('#tags .tagchip.on')?document.querySelector('#tags .tagchip.on').textContent:''
  }), tagBefore.tag);
  ok('the old tag is gone', renamed.old===0, 'left='+renamed.old);
  ok('every record carries the new one', renamed.fresh===tagBefore.count, renamed.fresh+' vs '+tagBefore.count);
  ok('the filter follows the rename', renamed.active.indexOf('renamed')!==-1, renamed.active);
  ok('the rename offers an undo', await p.evaluate(()=>{const b=document.getElementById('toast-undo'); return !!b && !b.hidden;}));
  await p.click('#toast-undo');
  await new Promise(r=>setTimeout(r,1200));
  ok('undo puts the old tag back',
     (await p.evaluate((o)=>window.__nidhi.state.records.filter(r=>(r.tags||[]).includes(o)).length, tagBefore.tag))===tagBefore.count);
  await p.evaluate(()=>document.querySelector('#tags .tagchip.on')?.click());
  await new Promise(r=>setTimeout(r,250));

  // ---- R14/R15: preview and editor state ----
  await p.evaluate(()=>{const c=document.querySelector('#list .card'); c.focus(); c.click();});
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  const stats0=await p.evaluate(()=>({
    stats:document.getElementById('e-stats').textContent,
    dirty:document.getElementById('e-dirty').textContent,
    cls:document.getElementById('e-dirty').className
  }));
  ok('the editor shows a word count', /\d+ words/.test(stats0.stats), stats0.stats);
  ok('and says the record is saved', /saved/i.test(stats0.dirty), stats0.dirty+' '+stats0.cls);
  await p.type('#e-body',' more words');
  await new Promise(r=>setTimeout(r,400));
  const stats1=await p.evaluate(()=>({
    dirty:document.getElementById('e-dirty').textContent,
    cls:document.getElementById('e-dirty').className
  }));
  ok('typing marks it unsaved', /unsaved/i.test(stats1.dirty) && stats1.cls==='dirty', JSON.stringify(stats1));
  await p.click('#e-preview-btn');
  await new Promise(r=>setTimeout(r,300));
  const prev=await p.evaluate(()=>({
    visible:!document.getElementById('e-preview').hidden,
    bodyHidden:document.getElementById('e-body').hidden,
    html:document.getElementById('e-preview').innerHTML.slice(0,160),
    button:document.getElementById('e-preview-btn').textContent
  }));
  ok('preview replaces the textarea', prev.visible && prev.bodyHidden, JSON.stringify(prev).slice(0,100));
  ok('it renders markup', /<(p|h[1-6]|ul|blockquote)/.test(prev.html), prev.html.slice(0,60));
  ok('the button now says write', /write|लिखें|લખો/i.test(prev.button), prev.button);
  await p.click('#e-preview-btn');
  await new Promise(r=>setTimeout(r,250));
  ok('toggling back shows the textarea', await p.$eval('#e-body',e=>!e.hidden));
  await p.click('#e-cancel');
  await new Promise(r=>setTimeout(r,300));

  // ---- R17: the import shows counts before it writes ----
  const beforeImport=await p.evaluate(()=>window.__nidhi.state.records.length);
  const previewPayload={format:'nidhi/records',version:1,records:[
    {id:'r-preview-1',title:'From the file',body:'one',folder:'notes',tags:['x'],created:'2026-11-01T00:00:00.000Z',updated:'2026-11-01T00:00:00.000Z'},
    {id:'r-preview-2',title:'Also from the file',body:'two',folder:'notes',tags:[],created:'2026-11-02T00:00:00.000Z',updated:'2026-11-02T00:00:00.000Z'},
    {id:'r-bad',title:'',folder:'inbox',tags:[]}
  ]};
  const pf=require('path').join(require('os').tmpdir(),'nidhi-preview-'+Date.now()+'.json');
  require('fs').writeFileSync(pf, JSON.stringify(previewPayload,null,2));
  await (await p.$('#import')).uploadFile(pf);
  await new Promise(r=>setTimeout(r,700));
  const sheet=await p.evaluate(()=>({
    open:!document.getElementById('import-sheet').hidden,
    counts:document.getElementById('import-counts').textContent,
    written:window.__nidhi.state.records.length,
    focused:document.activeElement.id
  }));
  ok('the import opens a preview', sheet.open, JSON.stringify(sheet).slice(0,140));
  ok('the preview shows the counts', /2/.test(sheet.counts)&&/unreadable|अपठनीय|ન વંચાય/i.test(sheet.counts), sheet.counts);
  ok('nothing is written before confirming', sheet.written===beforeImport, sheet.written+' vs '+beforeImport);
  ok('focus is on the confirm button', sheet.focused==='import-confirm', sheet.focused);
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-import.png'});
  // cancel writes nothing
  await p.click('#import-cancel');
  await new Promise(r=>setTimeout(r,400));
  ok('cancelling writes nothing',
     (await p.evaluate(()=>window.__nidhi.state.records.length))===beforeImport);
  ok('and closes the sheet', await p.$eval('#import-sheet',e=>e.hidden));
  // confirm writes
  await (await p.$('#import')).uploadFile(pf);
  await new Promise(r=>setTimeout(r,700));
  await p.click('#import-confirm');
  await new Promise(r=>setTimeout(r,800));
  ok('confirming writes the new records',
     (await p.evaluate(()=>window.__nidhi.state.records.length))===beforeImport+2,
     'now '+(await p.evaluate(()=>window.__nidhi.state.records.length)));

  // ---- R16: the export sheet offers three formats ----
  await p.click('#export');
  await new Promise(r=>setTimeout(r,400));
  const ex=await p.evaluate(()=>({
    open:!document.getElementById('export-sheet').hidden,
    buttons:['export-json','export-md','export-csv'].map(id=>document.getElementById(id).textContent.trim()),
    note:document.getElementById('export-note').textContent
  }));
  ok('the export sheet opens', ex.open);
  ok('it offers three formats', ex.buttons.filter(Boolean).length===3, JSON.stringify(ex.buttons));
  ok('it says which one is the backup', /backup/i.test(ex.note), ex.note.slice(0,80));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-export.png'});
  await p.click('#export-close');
  await new Promise(r=>setTimeout(r,300));

  // ---- R19/R20/R21: help, focus, keyboard ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,300));
  ok('a skip link exists', !!(await p.$('#skip-link')));
  ok('the active view is marked for a screen reader',
     (await p.$eval('[data-view="records"]',e=>e.getAttribute('aria-current')))==='page');

  // ? opens the help, and it traps focus
  await p.evaluate(()=>{ if (document.activeElement) document.activeElement.blur(); });
  await new Promise(r=>setTimeout(r,150));
  await p.keyboard.down('Shift'); await p.keyboard.press('Slash'); await p.keyboard.up('Shift');
  await new Promise(r=>setTimeout(r,350));
  const help=await p.evaluate(()=>({
    open:!document.getElementById('help').hidden,
    rows:document.querySelectorAll('#help-list dt').length,
    focused:document.activeElement.id,
    title:document.getElementById('help-title').textContent
  }));
  ok('? opens the shortcut list', help.open, JSON.stringify(help).slice(0,120));
  ok('the list has entries', help.rows>=6, 'rows='+help.rows);
  ok('focus moves into the sheet', help.focused==='help-close', 'focus='+help.focused);
  ok('the sheet is titled', help.title.length>0, help.title);
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-help.png'});

  // Escape closes it and focus goes back to the button that opened it
  await p.keyboard.press('Escape');
  await new Promise(r=>setTimeout(r,300));
  const closed=await p.evaluate(()=>({open:!document.getElementById('help').hidden, focus:document.activeElement.id}));
  ok('Escape closes the help', !closed.open);
  ok('and focus returns to the opener', closed.focus==='help-btn', 'focus='+closed.focus);

  // 1-5 switch views
  await p.keyboard.press('Digit2');
  await new Promise(r=>setTimeout(r,350));
  ok('2 opens Review', !(await p.$eval('#review-view',e=>e.hidden)));
  ok('the tab is marked', (await p.$eval('[data-view="review"]',e=>e.getAttribute('aria-current')))==='page');
  await p.keyboard.press('Digit1');
  await new Promise(r=>setTimeout(r,300));
  ok('1 goes back to Records', !(await p.$eval('#list',e=>e.hidden)));

  // typing in a field must not trigger the shortcuts
  await p.click('#q');
  await p.type('#q','2');
  await new Promise(r=>setTimeout(r,250));
  ok('a digit typed into search does not switch views',
     !(await p.$eval('#list',e=>e.hidden)) && (await p.$eval('#q',e=>e.value))==='2');
  await p.evaluate(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input'));});
  await p.evaluate(()=>document.activeElement.blur());
  await new Promise(r=>setTimeout(r,250));

  // the editor gives focus back to the card it came from
  const opener=await p.evaluate(()=>{
    const card=document.querySelector('#list .card');
    card.focus(); card.click(); return card.dataset.id;
  });
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,200));
  ok('the editor takes focus', (await p.evaluate(()=>document.activeElement.id))==='e-title');
  await p.keyboard.press('Escape');
  await new Promise(r=>setTimeout(r,350));
  const returned=await p.evaluate((id)=>{
    const el=document.activeElement;
    return { id: el && el.dataset ? el.dataset.id : null, isCard: !!(el && el.classList && el.classList.contains('card')) };
  }, opener);
  ok('closing the editor returns focus to that record', returned.isCard && returned.id===opener,
     JSON.stringify(returned));

  // ---- R10/R11/R13: tags, bulk edits, undo ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,300));
  const tagRow=await p.evaluate(()=>({
    chips:[...document.querySelectorAll('#tags .tagchip')].map(c=>c.textContent.replace(/\s+/g,' ').trim()),
    count:document.querySelectorAll('#tags .tagchip').length
  }));
  ok('tags appear as a filter row', tagRow.count>0, JSON.stringify(tagRow.chips).slice(0,120));
  ok('a tag shows its count', tagRow.chips.some(c=>/#\w+ \d/.test(c)), JSON.stringify(tagRow.chips).slice(0,120));

  // filter by a tag that at least two records carry
  const tagName=await p.evaluate(()=>{
    const counts=window.Nidhi.tagCounts(window.__nidhi.state.records);
    return (counts.find(c=>c.count>1)||counts[0]).tag;
  });
  await p.evaluate((tag)=>document.querySelector('#tags [data-tag="'+tag+'"]').click(), tagName);
  await new Promise(r=>setTimeout(r,350));
  const filtered=await p.evaluate((tag)=>({
    cards:[...document.querySelectorAll('#list .card')].map(c=>c.querySelector('h3').textContent.trim()),
    all:window.__nidhi.state.records.filter(r=>!r.deleted).length,
    withTag:window.__nidhi.state.records.filter(r=>!r.deleted&&(r.tags||[]).includes(tag)).length,
    active:document.querySelector('#tags .tagchip.on')?document.querySelector('#tags .tagchip.on').textContent.trim():''
  }), tagName);
  ok('filtering by a tag narrows the list',
     filtered.cards.length===Math.min(60, filtered.withTag) && filtered.withTag<filtered.all,
     JSON.stringify(filtered).slice(0,140));
  ok('the active tag is marked', filtered.active.indexOf('#'+tagName)!==-1, filtered.active);
  await p.evaluate(()=>document.querySelector('#tags .tagchip.on').click());
  await new Promise(r=>setTimeout(r,300));
  ok('clicking it again clears the filter',
     (await p.$$('#list .card')).length===Math.min(60, filtered.all), 'cards='+(await p.$$('#list .card')).length);

  // bulk select
  await p.click('#select-btn');
  await new Promise(r=>setTimeout(r,300));
  ok('selecting shows checkboxes', (await p.$$('#list .card .pick')).length>0);
  ok('the bulk bar appears', !(await p.$eval('#bulkbar',e=>e.hidden)));
  await p.evaluate(()=>{const b=document.querySelectorAll('#list .card .pick'); b[0].click(); b[1].click();});
  await new Promise(r=>setTimeout(r,300));
  const bulk=await p.evaluate(()=>({
    count:document.getElementById('bulk-count').textContent,
    picked:Object.keys(window.__nidhi.state.picked).length,
    pickedClass:document.querySelectorAll('#list .card.picked').length
  }));
  ok('two records are picked', bulk.picked===2, JSON.stringify(bulk));
  ok('the bar shows how many', /2/.test(bulk.count), bulk.count);
  ok('picked cards are marked', bulk.pickedClass===2, String(bulk.pickedClass));

  // move them, then undo
  const beforeFolders=await p.evaluate(()=>Object.assign({},...Object.keys(window.__nidhi.state.picked).map(id=>{
    const r=window.__nidhi.state.records.find(x=>x.id===id); return {[id]:r.folder};
  })));
  await p.evaluate(()=>{const s=document.getElementById('bulk-folder'); s.value='learning'; s.dispatchEvent(new Event('change'));});
  await new Promise(r=>setTimeout(r,700));
  const moved=await p.evaluate((ids)=>ids.map(id=>window.__nidhi.state.records.find(r=>r.id===id).folder), Object.keys(beforeFolders));
  ok('the picked records moved', moved.every(f=>f==='learning'), JSON.stringify(moved));
  ok('an undo is offered', !(await p.$eval('#toast-undo',e=>e.hidden)));
  await p.click('#toast-undo');
  await new Promise(r=>setTimeout(r,700));
  const undone=await p.evaluate((ids)=>ids.map(id=>window.__nidhi.state.records.find(r=>r.id===id).folder), Object.keys(beforeFolders));
  ok('undo puts them back', JSON.stringify(undone)===JSON.stringify(Object.values(beforeFolders)),
     JSON.stringify(undone)+' vs '+JSON.stringify(Object.values(beforeFolders)));

  // bulk tag
  await p.evaluate(()=>{const b=document.querySelectorAll('#list .card .pick'); b[0].click();});
  await new Promise(r=>setTimeout(r,250));
  const pickedNow=await p.evaluate(()=>Object.keys(window.__nidhi.state.picked).length);
  ok('exactly one record is picked for tagging', pickedNow===1, 'picked='+pickedNow);
  await p.type('#bulk-tag','bulkadded');
  await p.click('#bulk-tag-add');
  await new Promise(r=>setTimeout(r,700));
  const taggedCount=await p.evaluate(()=>window.__nidhi.state.records.filter(r=>(r.tags||[]).includes('bulkadded')).length);
  ok('bulk tagging applies to the picked records', taggedCount===1, 'tagged='+taggedCount);
  await p.click('#toast-undo');
  await new Promise(r=>setTimeout(r,600));
  const untagged=await p.evaluate(()=>window.__nidhi.state.records.filter(r=>(r.tags||[]).includes('bulkadded')).length);
  ok('undo removes the tag again', untagged===0, 'tagged='+untagged);
  await p.click('#select-btn');
  await new Promise(r=>setTimeout(r,250));

  // ---- R06: dates are words, not ISO slices ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,300));
  const dateTexts=await p.evaluate(()=>[...document.querySelectorAll('#list .card .when')].map(e=>e.textContent.trim()));
  ok('dates render as words or a locale date, never a bare ISO slice',
     dateTexts.length>0 && dateTexts.every(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d)), JSON.stringify(dateTexts).slice(0,120));
  ok('a record saved today says today', dateTexts.some(d=>/today|आज|આજે/i.test(d)), JSON.stringify(dateTexts).slice(0,120));

  // ---- R07/R08: conflicts and the sync log survive a reload ----
  // stage it through the real import path, not by writing storage directly
  const victim=await p.evaluate(()=>{
    const rec=window.__nidhi.state.records.find(r=>!r.deleted);
    return {id:rec.id, title:rec.title, folder:rec.folder, tags:rec.tags, created:rec.created};
  });
  const conflicting={format:'nidhi/records',version:1,records:[
    Object.assign({}, victim, {body:'EDITED ELSEWHERE', updated:'2026-12-31T00:00:00.000Z'})
  ]};
  const cfile=require('path').join(require('os').tmpdir(),'nidhi-conflict-'+Date.now()+'.json');
  require('fs').writeFileSync(cfile, JSON.stringify(conflicting,null,2));
  await (await p.$('#import')).uploadFile(cfile);
  await new Promise(r=>setTimeout(r,700));
  await p.click('#import-confirm');
  await new Promise(r=>setTimeout(r,900));
  const pending=await p.evaluate(()=>({
    open:!document.getElementById('review').hidden,
    count:document.querySelectorAll('#review .conflict').length,
    stored:(localStorage.getItem('nidhi:pending-conflicts')||'').length
  }));
  ok('an import leaves a conflict open', pending.open && pending.count===1, JSON.stringify(pending));
  ok('and it is written to storage straight away', pending.stored>0, 'stored='+pending.stored);
  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,900));
  const restored=await p.evaluate(()=>({
    open:!document.getElementById('review').hidden,
    count:document.querySelectorAll('#review .conflict').length
  }));
  ok('the conflict is still there after a reload', restored.open && restored.count===1, JSON.stringify(restored));
  // resolve it and check it does not come back
  await p.evaluate(()=>document.querySelector('#review button[data-act="mine"]').click());
  await new Promise(r=>setTimeout(r,600));
  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,800));
  const gone=await p.evaluate(()=>({
    open:!document.getElementById('review').hidden,
    stored:localStorage.getItem('nidhi:pending-conflicts')
  }));
  ok('a resolved conflict does not come back', !gone.open && !gone.stored, JSON.stringify(gone));

  // ---- R04: the interface actually changes language ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,250));
  const setLang=async(l)=>{
    await p.select('#lang', l);
    await new Promise(r=>setTimeout(r,400));
  };
  await setLang('hi');
  const hi=await p.evaluate(()=>({
    nav:document.getElementById('v-records').textContent.trim(),
    newBtn:document.getElementById('new').textContent.trim(),
    chip:(document.querySelector('#folders [data-folder="inbox"]')||{}).textContent||'',
    save:document.getElementById('e-save').textContent.trim(),
    placeholder:document.getElementById('q').placeholder,
    brand:(document.querySelector('.brand small')||{}).textContent||''
  }));
  ok('nav switches to Hindi', hi.nav==='अभिलेख', JSON.stringify(hi.nav));
  ok('buttons switch to Hindi', hi.newBtn==='नया अभिलेख', JSON.stringify(hi.newBtn));
  ok('folder chips switch to Hindi', /इनबॉक्स/.test(hi.chip), JSON.stringify(hi.chip));
  ok('editor labels switch to Hindi', hi.save==='सहेजें', JSON.stringify(hi.save));
  ok('the search placeholder switches', /खोजें/.test(hi.placeholder), JSON.stringify(hi.placeholder));
  ok('the tagline switches', hi.brand.length>0 && !/private record vault/.test(hi.brand), JSON.stringify(hi.brand));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-hindi.png'});
  // a toast in Hindi
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await p.type('#e-title','हिंदी परीक्षण');
  await p.click('#e-save');
  await new Promise(r=>setTimeout(r,600));
  const hiToast=await p.$eval('#toast',e=>e.textContent);
  ok('a toast comes out in Hindi', /सहेजा गया/.test(hiToast), hiToast);

  await setLang('gu');
  const gu=await p.evaluate(()=>({
    nav:document.getElementById('v-records').textContent.trim(),
    newBtn:document.getElementById('new').textContent.trim(),
    chip:(document.querySelector('#folders [data-folder="inbox"]')||{}).textContent||''
  }));
  ok('nav switches to Gujarati', gu.nav==='રેકોર્ડ', JSON.stringify(gu.nav));
  ok('buttons switch to Gujarati', gu.newBtn==='નવો રેકોર્ડ', JSON.stringify(gu.newBtn));
  ok('folder chips switch to Gujarati', /ઇનબોક્સ/.test(gu.chip), JSON.stringify(gu.chip));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-gujarati.png'});
  await setLang('en');
  const backEn=await p.evaluate(()=>document.getElementById('v-records').textContent.trim());
  ok('and back to English', backEn==='Records', backEn);

  await p.setViewport({width:360,height:800});
  await new Promise(r=>setTimeout(r,400));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-mobile.png'});

  // ---- R01: attachments ----
  await p.evaluate(()=>{const c=document.querySelector('#list .card'); c.focus(); c.click();});
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  ok('a record with no files says so', /No files attached/i.test(await p.$eval('#e-files',e=>e.textContent)));
  const png=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000002000100ffff03000006000557bfabd40000000049454e44ae426082','hex');
  const fp=require('path').join(require('os').tmpdir(),'nidhi-attach-'+Date.now()+'.png');
  require('fs').writeFileSync(fp, png);
  await (await p.$('#e-file-input')).uploadFile(fp);
  await new Promise(r=>setTimeout(r,900));
  const attached=await p.evaluate(()=>({
    items:document.querySelectorAll('#e-files .fileitem').length,
    name:(document.querySelector('#e-files .fname')||{}).textContent||'',
    size:(document.querySelector('#e-files .fsize')||{}).textContent||'',
    meta:(window.__nidhi.state.editing.files||[]).length
  }));
  ok('the file is listed', attached.items===1, JSON.stringify(attached));
  ok('with its name', /\.png$/.test(attached.name), attached.name);
  ok('and its size', /B|KB|MB/.test(attached.size), attached.size);
  ok('the metadata is on the record', attached.meta===1);

  // the bytes really are in IndexedDB, not in the record
  const stored=await p.evaluate(async ()=>{
    const f=(window.__nidhi.state.editing.files||[])[0];
    const buf=await window.__nidhi.getFile(f.id);
    return {bytes: buf ? (buf.byteLength||buf.size) : null, recJson:JSON.stringify(window.__nidhi.state.editing)};
  });
  ok('the bytes are stored beside the vault', stored.bytes>0, 'bytes='+stored.bytes);
  ok('and not inside the record', stored.recJson.length < 2000 && stored.recJson.indexOf('iVBOR') === -1, String(stored.recJson.length));

  const attachedTo=await p.evaluate(()=>window.__nidhi.state.editing.id);
  await p.click('#e-save');
  await new Promise(r=>setTimeout(r,700));
  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,900));
  await p.evaluate((id)=>{const c=document.querySelector('#list .card[data-id="'+id+'"]'); c.focus(); c.click();}, attachedTo);
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,700));
  const afterReload=await p.evaluate(()=>document.querySelectorAll('#e-files .fileitem').length);
  ok('the attachment survives a reload', afterReload===1, 'items='+afterReload);

  await p.evaluate(()=>document.querySelector('[data-file="remove"]').click());
  await new Promise(r=>setTimeout(r,700));
  ok('removing it clears the list', (await p.evaluate(()=>document.querySelectorAll('#e-files .fileitem').length))===0);
  ok('and the record no longer refers to it',
     (await p.evaluate(()=>((window.__nidhi.state.editing.files)||[]).length))===0);
  await p.click('#e-cancel');
  await new Promise(r=>setTimeout(r,300));

  // ---- R39: the severity chart has a real axis, real dates and a tooltip ----
  await p.evaluate(()=>{
    const mk=(daysAgo,sev,title)=>{
      const d=new Date(); d.setDate(d.getDate()-daysAgo);
      const rec=window.Nidhi.newRecord({title, folder:'health', body:'note'},{id:'chart-'+daysAgo});
      rec.created=d.toISOString(); rec.severity=sev;
      return window.__nidhi.put(rec);
    };
    return Promise.all([mk(40,4,'first'), mk(30,3,'second'), mk(2,1,'third')]);
  });
  await new Promise(r=>setTimeout(r,800));
  await p.evaluate(()=>document.querySelector('[data-view="health"]').click());
  await new Promise(r=>setTimeout(r,600));

  const chart = await p.evaluate(()=>{
    const svg=document.querySelector('#health-spark svg');
    if(!svg) return null;
    const dots=[...svg.querySelectorAll('circle')];
    const box=svg.getBoundingClientRect();
    return {
      points:dots.length,
      tooltips:dots.filter(d=>d.querySelector('title')).length,
      alt:svg.getAttribute('aria-label'),
      width:Math.round(box.width),
      height:Math.round(box.height),
      axisLabels:[...svg.querySelectorAll('text.tick.x')].map(t=>t.textContent),
      yTicks:[...svg.querySelectorAll('text.tick')].length,
      xs:dots.map(d=>Math.round(Number(d.getAttribute('cx'))))
    };
  });
  ok('the health view draws a chart', !!chart, 'no svg');
  ok('with a point per reading', chart.points===3, 'points='+(chart&&chart.points));
  ok('and a tooltip on each', chart.tooltips===3, 'tooltips='+(chart&&chart.tooltips));
  ok('the axis is dated at both ends', chart.axisLabels.length===2 && /\d/.test(chart.axisLabels.join('')), JSON.stringify(chart.axisLabels));
  ok('the y axis is labelled', chart.yTicks>=3, 'ticks='+(chart&&chart.yTicks));
  ok('the chart has a text description', /Severity over time/.test(chart.alt||''), chart.alt);
  ok('the points are placed by date, not by index',
     chart.xs[1]-chart.xs[0] < chart.xs[2]-chart.xs[1],
     JSON.stringify(chart.xs));
  ok('the chart keeps its shape at any width',
     chart.width>200 && chart.height>50 && Math.abs(chart.width/chart.height - 640/150) < 0.8,
     chart.width+'x'+chart.height+' ratio '+(chart.width/chart.height).toFixed(2));

  // ---- R40: a follow-up belongs to the episode it followed up ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,300));
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  ok('the follow-up fields are hidden for a note', await p.$eval('#e-followup', e=>e.hidden));

  await p.evaluate(()=>{
    document.getElementById('e-title').value='Migraine episode';
    document.getElementById('e-body').value='left sided, worse at night';
    document.getElementById('e-folder').value='health';
    document.getElementById('e-folder').dispatchEvent(new Event('change',{bubbles:true}));
  });
  await new Promise(r=>setTimeout(r,400));
  ok('and appear when the folder becomes health', !(await p.$eval('#e-followup', e=>e.hidden)));

  await p.evaluate(()=>{
    document.getElementById('e-remedy').value='Ars. alb.';
    document.getElementById('e-potency').value='30C';
    document.getElementById('e-response').value='better in two days';
  });
  await p.click('#e-save');
  await new Promise(r=>setTimeout(r,1000));

  const storedFu = await p.evaluate(()=>{
    const r=window.__nidhi.state.records.find(x=>x.title==='Migraine episode');
    return r ? r.followUp : null;
  });
  ok('the follow-up is saved with the record', storedFu && storedFu.remedy==='Ars. alb.',
     JSON.stringify(storedFu));
  ok('with its potency and response', storedFu && storedFu.potency==='30C' && /better/.test(storedFu.response),
     JSON.stringify(storedFu));

  await p.evaluate(()=>document.querySelector('[data-view="health"]').click());
  await new Promise(r=>setTimeout(r,600));
  const shownFu = await p.evaluate(()=>document.getElementById('health-followups').textContent);
  ok('the health view lists it', /Migraine episode/.test(shownFu), shownFu.slice(0,80));
  ok('with the remedy and potency', /Ars\. alb\. 30C/.test(shownFu), shownFu.slice(0,80));
  ok('and the response', /better in two days/.test(shownFu), shownFu.slice(0,80));

  // ---- R34: the currency is a setting, not an assumption ----
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,400));
  const rupeesFirst = await p.evaluate(()=>document.getElementById('money-stats').textContent);
  ok('money shows rupees by default', /₹/.test(rupeesFirst), rupeesFirst.slice(0, 60));

  await p.select('#currency', '$');
  await new Promise(r=>setTimeout(r,500));
  const dollars = await p.evaluate(()=>({
    stats:document.getElementById('money-stats').textContent,
    body:document.getElementById('money-body').textContent,
    stored:localStorage.getItem('nidhi:currency')
  }));
  ok('choosing a currency changes the display', /\$/.test(dollars.stats) && !/₹/.test(dollars.body),
     dollars.stats.slice(0, 60));
  ok('and it is remembered', dollars.stored === '"$"', String(dollars.stored));

  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,900));
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,500));
  const currencyKept = await p.evaluate(()=>({
    picked:document.getElementById('currency').value,
    stats:document.getElementById('money-stats').textContent
  }));
  ok('the choice survives a reload', currencyKept.picked === '$', currencyKept.picked);
  ok('and the money is still in dollars', /\$/.test(currencyKept.stats), currencyKept.stats.slice(0, 60));

  await p.select('#currency', '₹');
  await new Promise(r=>setTimeout(r,400));

  // ---- R73: the model key is not stored in the clear when a passphrase is given ----
  await p.click('#model-btn');
  await new Promise(r=>setTimeout(r,400));
  await p.select('#lm-provider','byok');
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate(()=>{
    document.getElementById('lm-key').value='sk-test-abcdef1234567890';
    document.getElementById('lm-passphrase').value='correct horse battery';
  });
  await p.click('#lm-save');
  await new Promise(r=>setTimeout(r,1500));

  const wrappedKey = await p.evaluate(()=>{
    const raw = localStorage.getItem('nidhi:lm') || '{}';
    const c = JSON.parse(raw);
    return { plain: !!c.key, wrapped: !!c.keyCipher, hint: (c.keyCipher||{}).hint, leak: raw.indexOf('sk-test') !== -1 };
  });
  ok('the key is not stored as typed', !wrappedKey.plain);
  ok('it is stored wrapped', wrappedKey.wrapped);
  ok('with a hint and not the key', wrappedKey.hint === '\u20267890', String(wrappedKey.hint));
  ok('and the key itself is nowhere in storage', !wrappedKey.leak);

  // a short passphrase is refused rather than silently ignored
  await p.click('#model-btn');
  await new Promise(r=>setTimeout(r,400));
  await p.select('#lm-provider','byok');
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate(()=>{
    document.getElementById('lm-key').value='sk-test-zzz';
    document.getElementById('lm-passphrase').value='short';
  });
  await p.click('#lm-save');
  await new Promise(r=>setTimeout(r,900));
  const refused = await p.evaluate(()=>({
    toast: document.getElementById('toast').textContent,
    stillWrapped: !!(JSON.parse(localStorage.getItem('nidhi:lm')||'{}').keyCipher)
  }));
  ok('a short passphrase is refused', /wrap|passphrase/i.test(refused.toast), refused.toast.trim());
  ok('and the old wrapped key is left alone', refused.stillWrapped);

  // turning the model off clears it
  await p.evaluate(()=>document.getElementById('lm-close').click());
  await new Promise(r=>setTimeout(r,300));
  await p.click('#model-btn');
  await new Promise(r=>setTimeout(r,400));
  await p.select('#lm-provider','none');
  await p.click('#lm-save');
  await new Promise(r=>setTimeout(r,600));

  // ---- R72: asking the vault works with no model at all ----
  await p.click('#ask-btn');
  await new Promise(r=>setTimeout(r,400));
  await p.evaluate(()=>{document.getElementById('ask-q').value='what did the walk do to my sugar';});
  await p.click('#ask-go');
  await new Promise(r=>setTimeout(r,800));

  const asked = await p.evaluate(()=>({
    hits:document.querySelectorAll('#ask-out .hit').length,
    first:(document.querySelector('#ask-out .hit')||{}).textContent||'',
    note:(document.querySelector('#ask-out p')||{}).textContent||'',
    working:!!document.getElementById('ask-working')
  }));
  ok('a question returns the matching records', asked.hits>=1, JSON.stringify(asked.hits));
  ok('with a snippet of where it matched', /walk|sugar|glucose/i.test(asked.first), asked.first.slice(0,80));
  ok('and no model was needed', !asked.working);
  ok('it says a model would give a written answer', /model/i.test(asked.note), asked.note);

  const hitId = await p.evaluate(()=>{
    const h=document.querySelector('#ask-out .hit');
    return h ? h.getAttribute('data-open') : null;
  });
  await p.evaluate(()=>document.querySelector('#ask-out .hit').dispatchEvent(new MouseEvent('click',{bubbles:true})));
  await new Promise(r=>setTimeout(r,600));
  const openedHit = await p.evaluate(()=>({
    sheet:document.getElementById('ask-sheet').hidden,
    editor:!document.getElementById('editor').hidden,
    id:window.__nidhi.state.editing ? window.__nidhi.state.editing.id : null
  }));
  ok('clicking a hit opens that record', openedHit.editor && openedHit.id===hitId, JSON.stringify(openedHit));
  await p.evaluate(()=>{const c=document.getElementById('e-cancel'); if(c) c.click();});
  await new Promise(r=>setTimeout(r,300));

  // a question nothing matches says so
  await p.click('#ask-btn');
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate(()=>{document.getElementById('ask-q').value='zebra quantum banana';});
  await p.click('#ask-go');
  await new Promise(r=>setTimeout(r,500));
  const none = await p.evaluate(()=>({
    hits:document.querySelectorAll('#ask-out .hit').length,
    text:document.getElementById('ask-out').textContent
  }));
  ok('a question with no match says so', none.hits===0 && /Nothing|कुछ नहीं|કંઈ નથી/.test(none.text), none.text);
  await p.evaluate(()=>document.getElementById('ask-close').click());
  await new Promise(r=>setTimeout(r,300));

  // ---- R42: a rejected suggestion does not come back unchanged ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,300));
  await p.click('#new');
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate(()=>{
    document.getElementById('e-title').value = 'Sugar reading';
    document.getElementById('e-body').value = 'sugar reading after dinner, fasting glucose';
  });
  await p.click('#e-suggest-btn');
  await new Promise(r=>setTimeout(r,900));

  const suggested = await p.evaluate(()=>({
    tags:[...document.querySelectorAll('#e-suggest [data-tag]')].map(b=>b.getAttribute('data-tag')),
    rejects:document.querySelectorAll('#e-suggest [data-reject-tag]').length
  }));
  ok('suggestions are offered', suggested.tags.length >= 1, JSON.stringify(suggested));
  ok('each one can be turned down', suggested.rejects === suggested.tags.length, JSON.stringify(suggested));

  const firstTag = suggested.tags[0];
  await p.evaluate(()=>document.querySelector('#e-suggest [data-reject-tag]').click());
  await new Promise(r=>setTimeout(r,700));
  const afterReject = await p.evaluate(()=>({
    tags:[...document.querySelectorAll('#e-suggest [data-tag]')].map(b=>b.getAttribute('data-tag')),
    stored:JSON.parse(localStorage.getItem('nidhi:suggest-suppressed')||'{}'),
    feedback:JSON.parse(localStorage.getItem('nidhi:suggest-feedback')||'{}')
  }));
  ok('the rejected tag is gone from this note', afterReject.tags.indexOf(firstTag) === -1,
     JSON.stringify(afterReject.tags));
  ok('and the rejection is remembered', JSON.stringify(afterReject.stored).indexOf(firstTag) !== -1,
     JSON.stringify(afterReject.stored));
  ok('and counted', (afterReject.feedback.tags||{})[firstTag] &&
     afterReject.feedback.tags[firstTag].rejected === 1,
     JSON.stringify(afterReject.feedback));

  // ---- R44: renaming rewrites the links that pointed at the old title ----
  await p.evaluate(()=>{
    const mk=(t,body)=>{const r=window.Nidhi.newRecord({title:t,body,folder:'notes'},{});return window.__nidhi.put(r);};
    return Promise.all([mk('Rename me','the original'), mk('Pointer','see [[Rename me]] for the numbers')]);
  });
  await new Promise(r=>setTimeout(r,800));
  await p.evaluate(()=>document.querySelector('[data-view="review"]').click());
  await new Promise(r=>setTimeout(r,200));
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,400));

  const danglingBefore = await p.evaluate(()=>window.NidhiGraph.build(window.__nidhi.state.records).dangling.length);
  await p.evaluate(()=>{
    const rec=window.__nidhi.state.records.find(r=>r.title==='Rename me');
    const card=document.querySelector('#list .card[data-id="'+rec.id+'"]');
    card.focus(); card.click();
  });
  await p.waitForSelector('#editor:not([hidden])');
  await new Promise(r=>setTimeout(r,400));
  await p.evaluate(()=>{document.getElementById('e-title').value='Renamed already';});
  await p.click('#e-save');
  await new Promise(r=>setTimeout(r,1200));

  const afterRename = await p.evaluate(()=>({
    titles:window.__nidhi.state.records.map(r=>r.title),
    body:(window.__nidhi.state.records.find(r=>r.title==='Pointer')||{}).body||'',
    dangling:window.NidhiGraph.build(window.__nidhi.state.records).dangling.length,
    toast:document.getElementById('toast').textContent
  }));
  ok('the record is renamed', afterRename.titles.indexOf('Renamed already') !== -1, JSON.stringify(afterRename.titles));
  ok('the link that pointed at it is rewritten', /\[\[Renamed already\]\]/.test(afterRename.body), afterRename.body);
  ok('and the old title is gone from the link', !/\[\[Rename me\]\]/.test(afterRename.body), afterRename.body);
  ok('so nothing dangles afterwards', afterRename.dangling===danglingBefore, danglingBefore+' -> '+afterRename.dangling);
  ok('and it says how many links moved', /link/.test(afterRename.toast), afterRename.toast.trim());

  // ---- R45: the map shows the shape of the vault ----
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,300));
  await p.click('#map-btn');
  await new Promise(r=>setTimeout(r,700));

  const map = await p.evaluate(()=>{
    const svg=document.querySelector('#map-body svg.map');
    if(!svg) return null;
    return {
      nodes:svg.querySelectorAll('g.node').length,
      edges:svg.querySelectorAll('line.edge').length,
      orphans:svg.querySelectorAll('g.node.orphan').length,
      ring:!!svg.querySelector('circle.orphan-ring'),
      labels:svg.querySelectorAll('text.label').length,
      alt:svg.getAttribute('aria-label'),
      note:document.getElementById('map-note').textContent
    };
  });
  ok('the map draws a node per record', map && map.nodes >= 3, JSON.stringify(map && map.nodes));
  ok('and a line per link', map && map.edges >= 1, JSON.stringify(map && map.edges));
  ok('an unlinked record is drawn as an orphan', map && map.orphans >= 1, JSON.stringify(map && map.orphans));
  ok('with a ring marking where they sit', map && map.ring);
  ok('the busiest notes are labelled', map && map.labels >= 1, JSON.stringify(map && map.labels));
  ok('the map describes itself', /A map of/.test(map.alt || ''), map && map.alt);
  ok('and counts what it drew', /records, .* links/.test(map.note || ''), map && map.note);

  const openId = await p.evaluate(()=>{
    const g=document.querySelector('#map-body g.node:not(.orphan)');
    return g ? g.getAttribute('data-open') : null;
  });
  await p.evaluate(()=>{
    const g=document.querySelector('#map-body g.node:not(.orphan)');
    g.dispatchEvent(new MouseEvent('click',{bubbles:true}));
  });
  await new Promise(r=>setTimeout(r,700));
  const opened = await p.evaluate(()=>({
    sheet:document.getElementById('map-sheet').hidden,
    editor:!document.getElementById('editor').hidden,
    id:window.__nidhi.state.editing ? window.__nidhi.state.editing.id : null
  }));
  ok('clicking a node opens that record', opened.editor && opened.id===openId, JSON.stringify(opened));
  ok('and closes the map', opened.sheet);
  await p.evaluate(()=>{const c=document.getElementById('e-cancel'); if(c) c.click();});
  await new Promise(r=>setTimeout(r,300));

  // ---- R37/R38: review history, and a leech that can be set aside ----
  await p.evaluate(()=>{
    const now = Date.now();
    let bad = window.Nidhi.newRecord({title:'Leech card', folder:'learning', body:'answer', tags:['bio']},{id:'leech-e2e'});
    for (let i = 0; i < 9; i++) bad = window.NidhiCards.grade(bad, 1, now - (18 - i) * 86400000);
    return window.__nidhi.put(bad);
  });
  await new Promise(r=>setTimeout(r,900));
  await p.evaluate(()=>document.querySelector('[data-view="review"]').click());
  await new Promise(r=>setTimeout(r,600));

  const hist = await p.evaluate(()=>{
    const host = document.getElementById('review-history');
    return {
      text: host.textContent,
      bars: host.querySelectorAll('.bars i').length,
      filled: host.querySelectorAll('.bars i.has').length,
      hard: host.querySelectorAll('ul.hardest li').length,
      hasAction: !!host.querySelector('[data-suspend]')
    };
  });
  ok('the review history is shown', /Last 14 days|पिछले 14|છેલ્લા 14/.test(hist.text), hist.text.slice(0,60));
  ok('with a bar per day', hist.bars===14, 'bars='+hist.bars);
  ok('and the days with reviews marked', hist.filled>=1 && hist.filled<=14, 'filled='+hist.filled);
  ok('the hardest cards are listed', hist.hard>=1, 'hard='+hist.hard);
  ok('a leech offers to be set aside', hist.hasAction, hist.text.slice(0,120));

  const suspendedBefore = await p.evaluate(()=>window.__nidhi.state.records.filter(r=>r.srs && r.srs.suspended).length);
  await p.evaluate(()=>document.querySelector('[data-suspend]').click());
  await new Promise(r=>setTimeout(r,1200));
  const leechAfter = await p.evaluate(()=>({
    suspended: window.__nidhi.state.records.filter(r=>r.srs && r.srs.suspended).length,
    inQueue: window.__nidhi.state.records.some(r=>r.id==='leech-e2e' && r.srs && r.srs.suspended)
  }));
  ok('setting it aside suspends it', leechAfter.suspended===suspendedBefore+1, suspendedBefore+' -> '+leechAfter.suspended);
  ok('and it is marked on the record', leechAfter.inQueue);

  // ---- R36: a deck is a tag, and the queue can be one deck ----
  await p.evaluate(()=>{
    const mk=(t,tags)=>{
      const rec=window.Nidhi.newRecord({title:t, folder:'learning', body:'answer', tags},{});
      return window.__nidhi.put(rec);
    };
    return Promise.all([mk('Deck card A','bio'), mk('Deck card B','bio, chem'), mk('Deck card C','chem')]);
  });
  await new Promise(r=>setTimeout(r,900));
  await p.evaluate(()=>document.querySelector('[data-view="review"]').click());
  await new Promise(r=>setTimeout(r,600));

  const deckRow = await p.evaluate(()=>[...document.querySelectorAll('#review-decks .deck')].map(d=>d.textContent.trim()));
  ok('decks are listed with their counts', deckRow.length >= 3 && deckRow.some(d=>/bio/.test(d)), JSON.stringify(deckRow));
  ok('there is an all deck', deckRow.some(d=>/^All/.test(d)), JSON.stringify(deckRow));
  const statsText = await p.evaluate(()=>document.getElementById('review-stats').textContent);
  ok('the stats line reads properly', !/undefined/.test(statsText), statsText);

  await p.evaluate(()=>[...document.querySelectorAll('#review-decks .deck')].find(d=>/chem/.test(d.textContent)).click());
  await new Promise(r=>setTimeout(r,500));
  const inDeck = await p.evaluate(()=>({
    on:(document.querySelector('#review-decks .deck.on')||{}).textContent||'',
    front:(document.querySelector('#review-card .front')||{}).textContent||'',
    cards:[...document.querySelectorAll('#review-card .front')].length
  }));
  ok('choosing a deck selects it', /chem/.test(inDeck.on), inDeck.on);
  ok('and the queue is that deck only', /Deck card (B|C)/.test(inDeck.front), inDeck.front);
  ok('the stats follow the deck', /2 cards/.test(await p.evaluate(()=>document.getElementById('review-stats').textContent)),
     await p.evaluate(()=>document.getElementById('review-stats').textContent));

  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,900));
  await p.evaluate(()=>document.querySelector('[data-view="review"]').click());
  await new Promise(r=>setTimeout(r,500));
  const remembered = await p.evaluate(()=>(document.querySelector('#review-decks .deck.on')||{}).textContent||'');
  ok('the chosen deck survives a reload', /chem/.test(remembered), remembered);

  // ---- R41: a clinician summary is a printable page, not a JSON file ----
  await p.evaluate(()=>document.querySelector('[data-view="health"]').click());
  await new Promise(r=>setTimeout(r,400));
  const clinicianHtml = await p.evaluate(()=>{
    const recs = window.__nidhi.state.records;
    return window.NidhiClinician.report(recs, { name: 'Dr Test', today: '2026-11-29' });
  });
  ok('the summary is a whole document', /^<!doctype html>/i.test(clinicianHtml));
  ok('it carries the disclaimer', /not a diagnosis/i.test(clinicianHtml));
  ok('it names the patient', /Dr Test/.test(clinicianHtml));
  ok('it has a table of entries', /<table>/.test(clinicianHtml));
  ok('it states the severity scale', /1 \(mild\) to 5 \(severe\)/.test(clinicianHtml));
  ok('it carries no script', !/<script/i.test(clinicianHtml));
  ok('it loads nothing from outside', !/(src|href)=["']https?:/i.test(clinicianHtml));
  ok('it is set up to print', /@media print/.test(clinicianHtml));

  // the button is wired and the file arrives
  const dl = require('path').join(require('os').tmpdir(), 'nidhi-dl-' + Date.now());
  require('fs').mkdirSync(dl, { recursive: true });
  const cdp = await p.createCDPSession();
  await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  p.once('dialog', async d => { await d.accept('Dr Test'); });
  await p.click('#clinician-btn');
  await new Promise(r=>setTimeout(r,1800));
  const got = require('fs').readdirSync(dl);
  ok('pressing the button produces a file', got.length===1 && /\.html$/.test(got[0]), JSON.stringify(got));
  if (got.length) {
    const text = require('fs').readFileSync(require('path').join(dl, got[0]), 'utf8');
    ok('and the file is the summary', /not a diagnosis/i.test(text) && /<table>/.test(text), String(text.length));
  }

  // ---- R32b: a recurring rule posts only what is due, and only once ----
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,400));
  const txCountBefore = await p.evaluate(()=>window.__nidhi.state.records.filter(r=>r.tx && !r.tx.repeat).length);
  await p.evaluate(()=>{
    const two = new Date(); two.setMonth(two.getMonth() - 2);
    const day = two.toISOString().slice(0, 10);
    const rec = window.Nidhi.newRecord({ title: 'Rent', folder: 'finance' }, { id: 'rule-e2e' });
    rec.tx = { amount: 2000000, from: 'bank', to: 'expense', date: day, note: 'Rent',
               repeat: 'monthly', anchor: day, posted: 0 };
    return window.__nidhi.put(rec);
  });
  await new Promise(r=>setTimeout(r,800));
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,500));

  const recPanel = await p.evaluate(()=>{
    const host=document.getElementById('recurring');
    return { text: host.textContent, due: !!document.getElementById('post-due') };
  });
  ok('a rule appears in the money view', /Rent/.test(recPanel.text), recPanel.text.slice(0,80));
  ok('it says what is due', /3 due|due now/.test(recPanel.text), recPanel.text.slice(0,80));
  ok('and offers to post them', recPanel.due);

  await p.evaluate(()=>document.getElementById('post-due').click());
  await new Promise(r=>setTimeout(r,1500));
  const afterPost = await p.evaluate(()=>({
    txs: window.__nidhi.state.records.filter(r=>r.tx && !r.tx.repeat).length,
    posted: (window.__nidhi.state.records.find(r=>r.tx && r.tx.repeat) || { tx: {} }).tx.posted
  }));
  ok('posting writes one transaction per missed period', afterPost.txs === txCountBefore + 3,
     txCountBefore + ' -> ' + afterPost.txs);
  ok('and the rule remembers how many', afterPost.posted === 3, 'posted=' + afterPost.posted);

  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,500));
  const afterPanel = await p.evaluate(()=>({
    text: document.getElementById('recurring').textContent,
    due: !!document.getElementById('post-due')
  }));
  ok('nothing is due twice', !afterPanel.due, afterPanel.text.slice(0,80));
  ok('and the next date is shown', /next due/.test(afterPanel.text), afterPanel.text.slice(0,80));

  // ---- R33: a bank statement, read and imported once ----
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,400));
  const txBeforeImport = await p.evaluate(()=>window.__nidhi.state.records.filter(r=>r.tx).length);
  await p.click('#statement-open');
  await new Promise(r=>setTimeout(r,300));
  const csv = ['Date,Description,Amount',
    '01/11/2026,UPI/SWIGGY,450.00',
    '02/11/2026,ELECTRICITY,"1,200.50"',
    'xx/11/2026,BROKEN,99'].join('\n');
  await p.evaluate((text)=>{document.getElementById('statement-text').value=text;}, csv);
  await p.click('#statement-preview');
  await new Promise(r=>setTimeout(r,600));

  const preview=await p.evaluate(()=>{
    const out=document.getElementById('statement-out');
    return {
      rows:out.querySelectorAll('tbody tr').length,
      text:out.textContent,
      importShown:!document.getElementById('statement-import').hidden
    };
  });
  ok('the statement previews its rows', preview.rows===2, 'rows='+preview.rows);
  ok('and says how many are already there', /already in the ledger/.test(preview.text), preview.text.slice(0,160));
  ok('and counts the row it could not read', /1 unreadable/.test(preview.text), preview.text.slice(0,160));
  ok('the import button appears only after a preview', preview.importShown);
  ok('nothing was written by previewing',
     (await p.evaluate(()=>window.__nidhi.state.records.filter(r=>r.tx).length))===txBeforeImport);

  await p.click('#statement-import');
  await new Promise(r=>setTimeout(r,1200));
  const txAfterImport = await p.evaluate(()=>window.__nidhi.state.records.filter(r=>r.tx).length);
  ok('importing writes the rows', txAfterImport===txBeforeImport+2, txBeforeImport+' -> '+txAfterImport);
  ok('the imported transaction has a date and an amount',
     (await p.evaluate(()=>{
       const r=window.__nidhi.state.records.filter(x=>x.tx && x.tx.note==='UPI/SWIGGY')[0];
       return !!(r && r.tx.date==='2026-11-01' && r.tx.amount===45000);
     })));

  // the same statement again adds nothing
  await p.click('#statement-open');
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate((text)=>{document.getElementById('statement-text').value=text;}, csv);
  await p.click('#statement-preview');
  await new Promise(r=>setTimeout(r,700));
  const again=await p.evaluate(()=>({
    text:document.getElementById('statement-out').textContent,
    importShown:!document.getElementById('statement-import').hidden
  }));
  ok('a second import of the same file finds everything already there', /0 to import, 2 already/.test(again.text), again.text.slice(0,160));
  ok('and offers nothing to import', !again.importShown);
  await p.click('#statement-close');
  await new Promise(r=>setTimeout(r,300));

  // ---- R32: a budget is a limit on a tag, and it knows what is left ----
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,400));
  // tag the transaction that was posted earlier
  await p.evaluate(()=>{
    const r = window.__nidhi.state.records.filter(x=>x.tx && !x.deleted)[0];
    r.tags = ['groceries'];
    return window.__nidhi.put(r);
  });
  await new Promise(r=>setTimeout(r,600));
  const answerPrompt = async (d) => {
    const m = d.message();
    if (/Which tag|कौन|કયો/.test(m)) await d.accept('groceries');
    else await d.accept('500');
  };
  p.on('dialog', answerPrompt);
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate(()=>document.getElementById('budget-add').click());
  await new Promise(r=>setTimeout(r,900));

  const budget=await p.evaluate(()=>{
    const row=document.querySelector('.budget');
    if(!row) return null;
    return {
      text:row.textContent,
      pct:(row.querySelector('.bbar i')||{}).style ? row.querySelector('.bbar i').style.width : '',
      over:row.classList.contains('over')
    };
  });
  ok('a budget appears once it is set', !!budget, 'no .budget row');
  ok('it names the tag', /groceries/.test(budget.text), budget.text);
  ok('it shows the limit and what is spent', /500/.test(budget.text), budget.text);
  ok('it says what is left', /left|बचे|બાકી/.test(budget.text), budget.text);

  p.off('dialog', answerPrompt);

  // spending past the limit marks it over
  await p.evaluate(()=>{
    const today=new Date().toISOString().slice(0,10);
    const rec=window.Nidhi.newRecord({title:'Big shop',tags:['groceries']},{});
    rec.tx={amount:60000,from:'bank',to:'expense',date:today,note:'big shop'};
    return window.__nidhi.put(rec);
  });
  await new Promise(r=>setTimeout(r,700));
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,400));
  const over=await p.evaluate(()=>{
    const row=document.querySelector('.budget');
    return row ? {over:row.classList.contains('over'), text:row.textContent} : null;
  });
  ok('spending past the limit marks the budget over', over && over.over, JSON.stringify(over));
  ok('and says how far over', over && /over|अधिक|વધુ/.test(over.text), over ? over.text : '');

  // ---- R31/R35: edit a posted transaction, and closing balances ----
  await p.evaluate(()=>document.querySelector('[data-view="money"]').click());
  await new Promise(r=>setTimeout(r,400));
  const monthTable=await p.evaluate(()=>{
    const heads=[...document.querySelectorAll('#money-body table th')].map(h=>h.textContent.trim());
    const rows=[...document.querySelectorAll('#money-body table tbody tr')].map(tr=>[...tr.children].map(td=>td.textContent.trim()));
    return {heads, rows, hasRecent:/Recent|हाल|તાજેતરના/i.test(document.getElementById('money-body').textContent)};
  });
  ok('the month table has a closing column', monthTable.heads.some(h=>/Closing|शेष|બાકી/i.test(h)), JSON.stringify(monthTable.heads));
  ok('a closing balance is shown', monthTable.rows.some(r=>r.length===5 && r[4].indexOf('₹')!==-1), JSON.stringify(monthTable.rows).slice(0,140));
  ok('individual transactions are listed', monthTable.hasRecent);

  const txBefore=await p.evaluate(()=>{
    const r=window.__nidhi.state.records.filter(x=>x.tx&&!x.deleted)[0];
    return {id:r.id, amount:r.tx.amount, net:window.NidhiLedger.netWorth(window.__nidhi.state.records)};
  });
  await p.evaluate((id)=>document.querySelector('[data-tx="edit"][data-id="'+id+'"]').click(), txBefore.id);
  await new Promise(r=>setTimeout(r,350));
  ok('editing opens an inline form', !!(await p.$('#txe-amount')));
  await p.evaluate(()=>{const i=document.getElementById('txe-amount'); i.value='999.99';});
  await p.click('[data-tx="save"]');
  await new Promise(r=>setTimeout(r,800));
  const txAfter=await p.evaluate((id)=>{
    const r=window.__nidhi.state.records.find(x=>x.id===id);
    return {amount:r.tx.amount, net:window.NidhiLedger.netWorth(window.__nidhi.state.records)};
  }, txBefore.id);
  ok('the amount changed', txAfter.amount===99999, 'amount='+txAfter.amount);
  ok('and net worth moved with it', txAfter.net!==txBefore.net, txBefore.net+' -> '+txAfter.net);
  ok('the edit offers an undo', !(await p.$eval('#toast-undo',e=>e.hidden)));
  await p.click('#toast-undo');
  await new Promise(r=>setTimeout(r,700));
  ok('undo restores the original amount',
     (await p.evaluate((id)=>window.__nidhi.state.records.find(x=>x.id===id).tx.amount, txBefore.id))===txBefore.amount);

  // an edit that would unbalance the books is refused
  await p.evaluate((id)=>document.querySelector('[data-tx="edit"][data-id="'+id+'"]').click(), txBefore.id);
  await new Promise(r=>setTimeout(r,300));
  await p.evaluate(()=>{const i=document.getElementById('txe-amount'); i.value='0';});
  await p.click('[data-tx="save"]');
  await new Promise(r=>setTimeout(r,500));
  ok('an edit that cannot balance is refused',
     (await p.evaluate((id)=>window.__nidhi.state.records.find(x=>x.id===id).tx.amount, txBefore.id))===txBefore.amount);
  await p.evaluate(()=>{const b=document.querySelector('[data-tx="cancel"]'); if(b) b.click();});
  await new Promise(r=>setTimeout(r,300));

  // ---- R27/R29: a big vault renders a page, and the index is not built on save ----
  const big=await p.evaluate(async ()=>{
    const N=window.Nidhi;
    // seed 400 records straight into the store, the way a decade would look
    const made=[];
    for (let i=0;i<400;i++){
      const r=N.newRecord({title:'Record '+i, body:'body text number '+i+(i%7===0?' glucose':''), folder:['notes','health','finance','learning'][i%4], tags:'bulk, t'+(i%5)});
      made.push(r);
    }
    await Promise.all(made.map(r=>window.__nidhi.put(r)));
    return window.__nidhi.state.records.length;
  });
  ok('the vault now holds hundreds of records', big>=400, 'records='+big);
  await p.evaluate(()=>document.querySelector('[data-view="records"]').click());
  await new Promise(r=>setTimeout(r,400));
  const page1=await p.evaluate(()=>({
    cards:document.querySelectorAll('#list .card').length,
    more:!!document.getElementById('show-more'),
    total:window.__nidhi.state.records.length
  }));
  ok('only a page of cards is rendered', page1.cards<=60, 'cards='+page1.cards);
  ok('and it says how many are left', page1.more, JSON.stringify(page1));
  await p.click('#show-more');
  await new Promise(r=>setTimeout(r,300));
  const page2=await p.evaluate(()=>document.querySelectorAll('#list .card').length);
  ok('showing more appends a page', page2>page1.cards && page2<=120, 'cards='+page2);

  // the index is lazy: a save must not build it
  await p.evaluate(()=>{
    window.__counts={index:0};
    const si=window.Search.index;
    window.Search.index=function(){ window.__counts.index++; return si.apply(this,arguments); };
  });
  await p.evaluate(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input'));});
  /* The old assertion here was "a save does not build the index". That is no longer
     the design: a save schedules an idle build, which may run before the next line
     of this test. What matters is that the build never blocks a save, and the
     boot-order check below measures that in the way a person feels it. */

  await p.click('#q'); await p.type('#q','glucose');
  await new Promise(r=>setTimeout(r,400));
  /* no assertion on the build count here: with idle building the index may already
     be fresh, so "searching built it" is no longer a fact about the design. What
     matters is that the search answers, which is the next check. */
  const found=await p.evaluate(()=>document.querySelectorAll('#list .card').length);
  ok('and finds the records', found>0, 'found='+found);
  await p.evaluate(()=>{const q=document.getElementById('q');q.value='';q.dispatchEvent(new Event('input'));});
  await new Promise(r=>setTimeout(r,250));


  ok('no page errors', errs.length===0, errs.join(' | '));

  // ---- R29: the index is built when idle, not at boot ----
  await p.evaluate(async ()=>{
    const recs = Array.from({length: 400}, (_, i) => ({
      id: 'idx-'+i, title: 'Index record '+i, body: 'sugar reading budgets notes '.repeat(6)+i,
      folder: 'notes', tags: ['t'+(i%10)], created: new Date().toISOString(), updated: new Date().toISOString()
    }));
    return Promise.all(recs.map(r=>window.__nidhi.put(r)));
  });
  await new Promise(r=>setTimeout(r,1500));
  await p.reload({waitUntil:'domcontentloaded'});
  await new Promise(r=>setTimeout(r,120));
  const atBoot = await p.evaluate(()=>({
    cards: document.querySelectorAll('#list .card').length,
    indexed: !!(window.__nidhi && window.__nidhi.state.index)
  }));
  ok('a big vault shows its records before the index is built', atBoot.cards > 0, JSON.stringify(atBoot));

  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) {
    ready = await p.evaluate(()=>!!(window.__nidhi && window.__nidhi.state.index)).catch(()=>false);
    if (!ready) await new Promise(r=>setTimeout(r,100));
  }
  ok('and the index arrives when the browser is idle', ready);

  const fail=results.filter(r=>!r.ok);
  results.forEach(r=>console.log((r.ok?'PASS ':'FAIL ')+r.n+(r.ok?'':' — '+r.d)));
  console.log(`\n${results.length-fail.length}/${results.length} passed`);
  await b.close(); srv.close();
  process.exit(fail.length?1:0);
});
