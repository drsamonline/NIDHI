const http=require('http'),fs=require('fs'),path=require('path'),puppeteer=require('puppeteer-core');
const root=require("path").resolve(__dirname,"..");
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
  await make('Glucose log — November','Fasting 96, post-meal 128. Note the walk after dinner helped.','health','sugar, log');
  await make('Reading list','[[Glucose log — November]] is the template for how I want these kept.','learning','books');
  await make('Household budget','Transport up ₹400 this month. See [[Reading list]] for the method.','finance','money');

  ok('three records created', (await p.$$('#list .card')).length===3);
  ok('folder chips render', (await p.$$('#folders .chip')).length===7);

  // search
  await p.click('#q'); await p.type('#q','glucose');
  await new Promise(r=>setTimeout(r,250));
  ok('search matches the two records that mention glucose', (await p.$$('#list .card')).length===2);
  await p.evaluate(()=>{document.getElementById('q').value='';document.getElementById('q').dispatchEvent(new Event('input'));});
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
  const dbg=await p.evaluate(()=>({title:document.getElementById('e-title').value,
      links:document.getElementById('e-links').textContent,
      cards:[...document.querySelectorAll('#list .card')].map(c=>c.getAttribute('data-id'))}));
  console.log('DEBUG', JSON.stringify(dbg));
  const links=await p.$eval('#e-links',e=>e.textContent);
  ok('links out resolve', /Glucose log/.test(links));
  ok('editor filled title', (await p.$eval('#e-title',e=>e.value)).startsWith('Reading list'));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-editor.png'});
  await p.click('#e-cancel');
  await new Promise(r=>setTimeout(r,200));

  // persistence across reload
  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,700));
  ok('records survive reload', (await p.$$('#list .card')).length===3);

  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-desktop.png'});
  await p.setViewport({width:360,height:800});
  await new Promise(r=>setTimeout(r,400));
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-mobile.png'});

  ok('no page errors', errs.length===0, errs.join(' | '));

  const fail=results.filter(r=>!r.ok);
  results.forEach(r=>console.log((r.ok?'PASS ':'FAIL ')+r.n+(r.d?' — '+r.d:'')));
  console.log(`\n${results.length-fail.length}/${results.length} passed`);
  await b.close(); srv.close();
  process.exit(fail.length?1:0);
});
