from playwright.sync_api import sync_playwright
from pathlib import Path
import json
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome',headless=True)
 p=b.new_page(viewport={'width':390,'height':820},locale='ru-RU')
 p.set_default_timeout(2500)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.add_init_script('window.Android={write:t=>window.copy=t,read(){},night(){}};window.alert=s=>window.error=s')
 click=lambda s:p.locator(s).first.click()
 fill=p.fill
 ev=p.evaluate
 def money(n):
  got=''.join(p.inner_text('#totalMoney').split())
  assert got==str(n)+'₽',(got,n)
 def state():return ev("JSON.parse(localStorage.getItem('shifts-app-v1'))")
 def day(d):click('.day:not(.other)[data-k$="-%02d"]'%d)
 def rate(n):click('#rateBtn');fill('#rateInp',str(n));click('#rateSave')
 def add(d,h):day(d);fill('#hoursInp',str(h));click('#daySave')
 def shot(n):
  p.wait_for_timeout(400)
  Path('build').mkdir(exist_ok=True)
  p.screenshot(path='build/'+n+'.png')
 def load(file):p.goto(Path(file).resolve().as_uri())
 load('www/index.html')
 rate(300);add(1,8);add(2,6);money(4200)
 day(3);click('#tabTime');fill('#fromInp','22:00');fill('#toInp','06:00');fill('#breakInp','30');click('#daySave');money(6450)
 old=state()
 old.pop('theme',None)
 assert old['rate']==300 and sorted(s['hours'] for s in old['shifts'].values())==[6,7.5,8]
 load('www/index.html')
 ev("s=>localStorage.setItem('shifts-app-v1',JSON.stringify(s))",old);p.reload();money(6450)
 assert state()==old
 day(2);click('#own');fill('#customRate','500');click('#daySave');money(7650)
 rate(400);money(9200)
 p.reload();money(9200);day(2);assert p.input_value('#customRate')=='500';shot('edit')
 click('#own');click('#daySave');money(8600)
 day(2);click('#own');fill('#customRate','0');click('#daySave');money(6200)
 day(2);fill('#customRate','500');click('#daySave')
 click('#periodChip');click('[value=cycle]');fill('#cycStart','2');fill('#cycEnd','3');click('#periodSave');money(6000)
 click('#periodChip');click('[value=custom]');ks=sorted(old['shifts']);fill('#cusFrom',ks[1]);fill('#cusTo',ks[0]);click('#periodSave');money(6200)
 click('#periodChip');click('[value=month]');click('#periodSave');money(9200)
 click('nav button:last-child');click('#themes button:last-child');click('#export');backup=ev('window.copy')
 click('nav button');day(1);click('#dayDelete');money(6000)
 ev("receive('bad')");money(6000);assert ev('!!window.error')
 ev("s=>receive(s)",backup);click('#accept');money(9200);assert json.loads(backup)==state()
 p.reload();assert ev("document.documentElement.classList.contains('dark')")
 click('nav button:nth-child(2)');assert '9200₽' in ''.join(p.inner_text('#caption').split())
 print('Old data, hours, rate, individual prices, periods, backup, chart OK')
 click('nav button')
 for i in range(5):
  click('#prev');add(4,4+i);add(8,10);add(10,6+i)
 click('#today');click('nav button:nth-child(2)');shot('stats')
 click('nav button')
 for d in [5,6,9,10,14,15,16,19,21,24,25,26]:add(d,8)
 shot('dark')
 click('nav button:last-child');click('#themes button:nth-child(2)');click('nav button');shot('light')
 p.set_viewport_size({'width':320,'height':540})
 for sel in ['#periodChip','[value=custom]','#periodModal [data-close]','.day:not(.other)','#tabTime','#own']:
  click(sel)
  assert ev('document.documentElement.scrollWidth<=320 && [...document.querySelectorAll(".open .sheet")].every(e=>e.scrollWidth<=e.clientWidth)'),sel
 assert not errors,errors
 print('Navigation, themes, small width OK')
 b.close()
