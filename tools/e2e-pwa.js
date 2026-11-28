/* R22 + R23: the manifest, the service worker, and first-run guidance. */
const http=require('http'),fs=require('fs'),path=require('path'),puppeteer=require('puppeteer-core');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json','.json':'application/json'};
const srv=http.createServer((req,res)=>{const u=decodeURIComponent(req.url.split('?')[0]);
  const f=path.join(root,u.endsWith('/')?u+'index.html':u);
  fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end('nf');return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'text/plain','Cache-Control':'no-store'});res.end(d);});});
const results=[]; const ok=(n,c,d)=>results.push({n,ok:!!c,d});
(async()=>{
  await new Promise(r=>srv.listen(0,r));
  const port=srv.address().port, base=`http://127.0.0.1:${port}`;
  const b=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,args:['--no-sandbox','--disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR '+e.message));
  await p.setViewport({width:1080,height:800});
  await p.goto(base+'/play/',{waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,800));

  // ---- R23: first run ----
  const first=await p.evaluate(()=>({
    welcome:!!document.querySelector('#list .welcome'),
    create:!!document.getElementById('welcome-create'),
    records:window.__nidhi.state.records.length
  }));
  ok('an empty vault shows guidance rather than one line of text', first.welcome, JSON.stringify(first));
  ok('and offers to create the examples', first.create);
  await p.screenshot({path:require('os').tmpdir()+'/nidhi-shot-welcome.png'});

  await p.click('#welcome-create');
  await new Promise(r=>setTimeout(r,900));
  const made=await p.evaluate(()=>({
    n:window.__nidhi.state.records.length,
    cards:document.querySelectorAll('#list .card').length,
    welcome:!!document.querySelector('#list .welcome'),
    titles:window.__nidhi.state.records.map(r=>r.title)
  }));
  ok('three examples are created', made.n===3, JSON.stringify(made.titles));
  ok('the welcome gives way to the records', !made.welcome && made.cards===3, JSON.stringify({c:made.cards,w:made.welcome}));
  // the examples must not ship with broken links
  const links=await p.evaluate(()=>{
    const N=window.Nidhi, recs=window.__nidhi.state.records;
    const titles=recs.map(r=>r.title.toLowerCase());
    const dead=[];
    recs.forEach(r=>N.parseLinks(r.body).forEach(t=>{ if(titles.indexOf(t.toLowerCase())===-1) dead.push(t); }));
    return dead;
  });
  ok('the example records link to each other, not to nothing', links.length===0, JSON.stringify(links));

  await p.reload({waitUntil:'networkidle0'});
  await new Promise(r=>setTimeout(r,700));
  ok('the welcome does not come back once there are records',
     !(await p.evaluate(()=>!!document.querySelector('#list .welcome'))));

  // ---- R22: manifest and service worker ----
  const link=await p.$eval('link[rel="manifest"]',e=>e.getAttribute('href'));
  ok('the page links a manifest', !!link, link);
  const man=await p.evaluate(async(href)=>{
    const r=await fetch(href); return {status:r.status, body:await r.json()};
  }, base+'/play/'+link.replace(/^\.\.\//,'../'));
  ok('the manifest loads', man.status===200, 'status '+man.status);
  ok('it has a name and a short name', !!(man.body.name&&man.body.short_name), JSON.stringify(man.body).slice(0,80));
  ok('it starts at play/', /play\/?$/.test(man.body.start_url), man.body.start_url);
  ok('it is standalone', man.body.display==='standalone');
  ok('it declares 192 and 512 icons',
     man.body.icons.some(i=>i.sizes==='192x192') && man.body.icons.some(i=>i.sizes==='512x512'),
     JSON.stringify(man.body.icons.map(i=>i.sizes)));
  ok('one icon is maskable', man.body.icons.some(i=>i.purpose==='maskable'));

  const sw=await p.evaluate(async()=>{
    const reg=await navigator.serviceWorker.getRegistration();
    return {registered:!!reg, scope:reg?reg.scope:null, active:!!(reg&&reg.active)};
  });
  ok('a service worker is registered', sw.registered, JSON.stringify(sw));
  await new Promise(r=>setTimeout(r,1200));
  const active=await p.evaluate(async()=>{
    const reg=await navigator.serviceWorker.getRegistration();
    return !!(reg&&(reg.active||reg.installing||reg.waiting));
  });
  ok('and reaches an active or installing state', active);

  // the whole point: it opens with the network off
  await new Promise(r=>setTimeout(r,800));
  await p.setOfflineMode(true);
  try {
    await p.reload({waitUntil:'domcontentloaded'});
    await new Promise(r=>setTimeout(r,1200));
    const offline=await p.evaluate(()=>({
      title:document.title,
      app:typeof window.__nidhi,
      records:window.__nidhi?window.__nidhi.state.records.length:-1
    }));
    ok('the app opens with the network off', offline.app==='object', JSON.stringify(offline));
    ok('and the records are still there', offline.records===3, 'records='+offline.records);
  } catch (e) {
    ok('the app opens with the network off', false, e.message);
  }
  await p.setOfflineMode(false);

  ok('no page errors', errs.length===0, errs.join(' | '));
  const fail=results.filter(r=>!r.ok);
  results.forEach(r=>console.log((r.ok?'PASS ':'FAIL ')+r.n+(r.ok?'':' — '+r.d)));
  console.log(`\n${results.length-fail.length}/${results.length} passed`);
  await b.close(); srv.close();
  process.exit(fail.length?1:0);
})();
