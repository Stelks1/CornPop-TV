const sleep = ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function check(){
  const [port,address,mode]=process.argv.slice(2);
  let page;
  for(let i=0;i<120&&!page;i++){
    try {page=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(p=>p.url.startsWith('http://127.0.0.1:'))}catch{}
    if(!page)await sleep(100);
  }
  if(!page)throw Error('App not found');
  const socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(resolve=>socket.onopen=resolve);
  let id=0;
  const js=expression=>new Promise(resolve=>{
    socket.onmessage=e=>{const p=JSON.parse(e.data);if(p.id===id)resolve(p.result?.result?.value)};
    socket.send(JSON.stringify({id:++id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));
  });
  async function wait(expr){
    for(let i=0;i<80;i++){if(await js(expr))return;await sleep(100)}
    throw Error('Failed '+expr);
  }
  await wait("document.readyState==='complete' && document.title==='CornPop TV'");
  await js('window.q=s=>document.querySelector(s)');
  if(mode==='new'){
    await wait("performance.getEntriesByType('resource').some(r=>r.name.endsWith('/api/restore')) && !q('#loginSubmit').disabled && q('#accountText').textContent==='Connect provider' && q('#disconnect').hidden");
    await js("q('#connectHero').click()");
    await wait("q('#loginDialog').open && ['playlist','username','password','server'].every(k=>!q('#'+k).value) && !document.querySelector('.card-main')");
    console.log('PASS release starts signed out with an existing standard profile');
    await js("q('#server').value='"+address+"';q('#username').value='demo';q('#password').value='fixture';q('#loginSubmit').click()");
  }
  await wait("q('#accountText').textContent==='demo' && q('.card-main')?.textContent.includes('Fixture TV')");
  console.log('PASS test account',mode);
  if(mode==='new'){
    await wait("q('#categoryCount').textContent==='229'");
    await js("q('#manageCategories').click();q('#categoryChoices input').click();q('#saveCategories').click()");
  }
  await wait("q('#categoryCount').textContent==='228' && !q('#categories [data-category=\"1\"]')");
  if(mode==='restart'){
    await js("q('#manageCategories').click();q('#hiddenOnly').click();q('#categoryChoices input').click();q('#saveCategories').click()");
    await wait("q('#categoryCount').textContent==='229'");
    console.log('PASS category preference survived restart and restored');
  }
  await js("q('#openGuide').click()");
  await wait("!q('#programQuery').disabled");
  if(mode==='new'){
    await js("q('#programQuery').value='news';q('#programQuery').dispatchEvent(new Event('input'))");
    await wait("q('.epg-on-now')?.textContent.includes('Evening News')");
    await js("q('#epgSettings').click();q('#epgFrequency').value='6';q('#epgForm').requestSubmit()");
    await wait("!q('#epgOptions').open");
  }else{
    await js("q('#epgSettings').click()");
    await wait("q('#epgFrequency').value==='6'");
    await js("q('#epgManual').click()");
    await wait("q('#epgStatus').textContent.includes('Updated listings')");
    await js("q('#cancelEpg').click()");
  }
  await js("q('#closeGuide').click()");
  console.log('PASS packaged guide',mode);
  if(mode==='restart'){
    await js("q('#account').click();q('#disconnect').click()");
    await wait("q('#accountText').textContent==='Connect provider'");
    console.log('PASS forget');
  }
  socket.close();
}
check().catch(e=>{console.error(e);process.exit(1)});
