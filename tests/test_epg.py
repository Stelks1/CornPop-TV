import sys,tempfile,json,time,threading,gzip,base64
from pathlib import Path
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from urllib.parse import urlsplit,parse_qs
sys.path[:0]=[str(Path('app').resolve())]
import desktop,webview,server
import epg
assert epg.timestamp('20261214180000 +0000')==epg.timestamp('20261214120000 -0600')==epg.timestamp('202612141900 +01:00')
now=int(time.time())
calls=[]
singles=[]
missing=False
def xmltime(offset):
    return time.strftime('%Y%m%d%H%M%S +0000',time.gmtime(now+offset))
def title(i):
    return ('Midnight Finale '+str(len(calls)) if i==372 else 'Daily '+str(i))
class Feed(BaseHTTPRequestHandler):
    def log_message(self,*_):pass
    def do_GET(self):
        parsed=urlsplit(self.path)
        query=parse_qs(parsed.query)
        if parsed.path=='/xmltv.php':
            calls.append(time.time())
            assert query['password']==['p&x']
            if missing:
                self.send_error(404)
                return
            text='<tv><channel id="alias"><display-name>Station 371</display-name></channel>'
            for i in range(1,401):
                key='alias' if i==371 else 'c'+str(i)
                for start,end,program in [(-1200,7200,title(i)),(7200,8400,'Future Only'),(-3000,-1200,'Expired Only')]:
                    text+=f'<programme channel="{key}" start="{xmltime(start)}" stop="{xmltime(end)}"><title>{program}</title></programme>'
            content=gzip.compress((text+'</tv>').encode())
            self.send_response(200)
            self.send_header('Content-Type','application/xml')
            self.send_header('Content-Encoding','gzip')
        else:
            action=query.get('action',[''])[0]
            if action=='get_live_categories': data=[dict(category_id='s',category_name='Sports'),dict(category_id='n',category_name='News')]
            elif action=='get_live_streams':data=[dict(stream_id=i,epg_channel_id='C'+str(i),name='Station '+str(i),category_id='s' if i%2 else 'n') for i in range(1,401)]
            elif action=='get_short_epg':
                i=int(query['stream_id'][0]);singles.append(i)
                name='Short Exclusive' if missing and i==31 else 'Short '+str(i)
                data={'epg_listings':[dict(title=base64.b64encode(name.encode()).decode(),start_timestamp=now-900,stop_timestamp=now+7200)]}
            else:data={'user_info':{'auth':1}}
            content=json.dumps(data).encode()
            self.send_response(200)
            self.send_header('Content-Type','application/json')
        self.send_header('Content-Length',str(len(content)))
        self.end_headers()
        self.wfile.write(content)
provider=ThreadingHTTPServer(('127.0.0.1',0),Feed)
threading.Thread(target=provider.serve_forever,daemon=True).start()
server.provider_store.load=lambda:dict(server='http://127.0.0.1:'+str(provider.server_port),username='test',password='p&x')
passed=False
def test():
    global passed,missing
    w=webview.windows[0]
    js=w.evaluate_js
    def wait(expr):
        for _ in range(140):
            if js(expr):return
            time.sleep(.08)
        print('Failed',expr,js("[q('#guideProgress').innerText,q('#epgStatus').innerText,q('#epgName').innerText,q('#guideCount').innerText]"),len(calls),len(singles))
        raise AssertionError(expr)
    def init():
        for _ in range(100):
            if js('!!document.querySelector(".card-main")'):break
            time.sleep(.1)
        js("window.q=s=>document.querySelector(s);window.on=(s,v)=>{let t=q(s);t.value=v;t.dispatchEvent(new Event(t.tagName==='SELECT'?'change':'input'))};window.settings=()=>JSON.parse(localStorage.getItem('cornpop-epg-v1-test'));q('#openGuide').click();true")
        wait("!q('#programQuery').disabled")
    try:
        init()
        wait("q('#guideRows').textContent.includes('Short 1')")
        assert js("q('#tvGuide').scrollWidth===q('#tvGuide').clientWidth")
        js("q('#closeGuide').click();true")
        wait("q('#categories').clientHeight>=110 && q('.category-heading').scrollWidth<=q('.category-heading').clientWidth")
        js("on('#categorySearch','sPort');q('#categorySearch').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));true")
        assert js("q('#categoryCount').textContent==='1' && q('#categories .selected').textContent==='Sports'")
        js("q('#manageCategories').click();true")
        assert js("q('#categoryDialog').scrollHeight<=q('#categoryDialog').clientHeight && q('#categoryChoices').clientHeight>90")
        js("q('#categoryChoices input').click();q('#saveCategories').click();true")
        assert js("q('#categoryCount').textContent==='1' && q('#categories .selected').textContent==='All categories' && !q('#categories').textContent.includes('Sports')")
        js("q('#openGuide').click();true")
        wait("!q('#programQuery').disabled && q('#guideGroup').textContent.includes('Sports')")
        print('PASS minimum window size, keyboard selection, hiding active group, guide unaffected')
        js("on('#programQuery','mIdNiGhT');true")
        wait("q('.epg-on-now')?.innerText.includes('Finale 1')")
        assert len(calls)==1 and 372 not in singles,(len(calls),len(singles))
        assert js("q('#guideCount').textContent==='1 channel' && q('.epg-channel-name').innerText==='Station 372'")
        for term in ['Future Only','Expired Only']:
            assert js("on('#programQuery','"+term+"');!q('.epg-on-now')")
        assert js("on('#programQuery','daily 371');q('.epg-channel-name').innerText==='Station 371'")
        assert js("on('#programQuery','midnight');on('#guideGroup','s');!q('.epg-on-now')")
        assert js("on('#guideGroup','n');on('#guideQuery','station 372');!!q('.epg-on-now')")
        print('PASS current-only, offscreen program search, alias, category and channel filters')
        js("q('#refreshGuide').click();q('#refreshGuide').click();true")
        wait("q('#epgName').innerText.includes('Finale 2')")
        assert len(calls)==2
        js("q('#epgSettings').click();on('#epgFrequency','daily');q('#epgTime').value='04:35';q('#epgForm').requestSubmit();true")
        assert js("settings().frequency==='daily' && new Date(settings().next).getHours()===4 && new Date(settings().next).getMinutes()===35")
        js("location.reload();true")
        time.sleep(.6)
        init()
        assert js("q('#categoryCount').textContent==='1' && !q('#categories').textContent.includes('Sports')")
        js("q('#epgSettings').click();true")
        assert js("q('#epgFrequency').value==='daily' && q('#epgTime').value==='04:35'")
        js("on('#epgFrequency','1');q('#epgForm').requestSubmit();q('#closeGuide').click();window.realDateNow=Date.now;Date.now=()=>realDateNow()+3600001;window.dispatchEvent(new Event('focus'));true")
        wait("settings().next>Date.now() && settings().last>realDateNow()")
        assert len(calls)==3
        print('PASS manual refresh coalescing, daily persistence and hourly due with guide closed')
        js("Date.now=realDateNow;q('#openGuide').click();true")
        wait("!q('#programQuery').disabled")
        js("on('#programQuery','midnight');true")
        wait("q('#epgName').innerText.includes('Finale 3')")
        js("q('.epg-on-now').click();true")
        wait("!q('#tvGuide').open && q('#nowTitle').textContent==='Station 372'")
        js("q('#stop').click();q('#openGuide').click();true")
        wait("!q('#programQuery').disabled")
        missing=True
        js("q('#epgSettings').click();on('#epgFrequency','off');q('#epgForm').requestSubmit();q('#refreshGuide').click();true")
        wait("!q('#refreshGuide').disabled")
        js("on('#guideQuery','station 31');on('#programQuery','exclusive');true")
        wait("q('.epg-on-now')?.innerText.includes('Short Exclusive')")
        assert js("settings().next===0")
        print('PASS tuning, turning off schedule, fallback with no XMLTV')
        passed=True
    finally:w.destroy()
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile,desktop.local_server() as address:
    webview.create_window('CornPop TV EPG test',address,width=840,height=640)
    webview.start(func=test,gui='edgechromium',private_mode=False,storage_path=str(Path(profile).resolve()))
assert passed
