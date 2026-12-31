
(function(){
  'use strict';
  var KEY = 'shifts-app-v1';
  var MONTHS = ['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
  var MONTHS_GEN = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  var MONTHS_SHORT = ['янв','фев','мар','апр','мая','июн','июл','авг','сен','окт','ноя','дек'];
  var WD = ['воскресенье','понедельник','вторник','среда','четверг','пятница','суббота'];

  function $(id){ return document.getElementById(id); }

  // ---------- хранилище ----------
  var state = { shifts:{}, rate:0, period:{ mode:'month', start:5, end:5, from:'', to:'' } };
  try {
    var raw = localStorage.getItem(KEY);
    if (raw) {
      var s = JSON.parse(raw);
      if (s && typeof s === 'object') {
        state.shifts = s.shifts || {};
        state.rate = +s.rate || 0;
        state.theme = [1,2].includes(s.theme) ? s.theme : 0;
        if (s.period) for (var k in s.period) state.period[k] = s.period[k];
      }
    }
  } catch(e){}
  function save(){ try { localStorage.setItem(KEY, JSON.stringify(state)); } catch(e){ alert('Не удалось сохранить изменения. Проверьте свободное место.') } }

  // ---------- даты ----------
  function pad(n){ return (n<10?'0':'')+n; }
  function key(d){ return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate()); }
  function parseKey(s){ var p=s.split('-'); return new Date(+p[0], +p[1]-1, +p[2]); }
  function daysIn(y,m){ return new Date(y, m+1, 0).getDate(); }
  function dateClamped(y,m,day){
    var d = new Date(y, m, 1); y = d.getFullYear(); m = d.getMonth();
    return new Date(y, m, Math.min(day, daysIn(y,m)));
  }
  var now = new Date();
  var viewY = now.getFullYear(), viewM = now.getMonth();

  // Период, привязанный к просматриваемому месяцу
  function periodRange(){
    var p = state.period;
    if (p.mode === 'cycle') {
      var s = +p.start || 1, e = +p.end || 1;
      var from = dateClamped(viewY, viewM, s);
      var to = e > s ? dateClamped(viewY, viewM, e) : dateClamped(viewY, viewM+1, e);
      return [from, to];
    }
    if (p.mode === 'custom' && p.from && p.to) {
      var a = parseKey(p.from), b = parseKey(p.to);
      return a <= b ? [a,b] : [b,a];
    }
    return [new Date(viewY, viewM, 1), new Date(viewY, viewM, daysIn(viewY, viewM))];
  }
  function fmtShort(d){ return d.getDate()+' '+MONTHS_SHORT[d.getMonth()] + (d.getFullYear()!==now.getFullYear() ? ' '+d.getFullYear() : ''); }

  // ---------- числа ----------
  function fmtHours(h){
    var r = Math.round(h*100)/100;
    return String(r).replace('.', ',');
  }
  function fmtMoney(x){
    var r = Math.round(x*100)/100;
    var s = r.toFixed(r % 1 ? 2 : 0).split('.');
    s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return s.join(',') + ' ₽';
  }
  function hoursWord(h){
    if (h % 1) return 'ч';
    var n = Math.abs(h) % 100, n1 = n % 10;
    if (n > 10 && n < 20) return 'часов';
    if (n1 === 1) return 'час';
    if (n1 >= 2 && n1 <= 4) return 'часа';
    return 'часов';
  }
  function num(v){ v = String(v).replace(',', '.'); var x = parseFloat(v); return isFinite(x) ? x : NaN; }
  function timeToMin(t){ if(!t) return NaN; var p=t.split(':'); return (+p[0])*60 + (+p[1]); }
  function hoursFromTime(from, to, brk){
    var a = timeToMin(from), b = timeToMin(to);
    if (isNaN(a) || isNaN(b)) return NaN;
    var diff = b - a; if (diff <= 0) diff += 24*60;   // ночная смена через полночь
    diff -= (+brk || 0);
    return Math.max(0, diff) / 60;
  }

  // ---------- отрисовка ----------
  function special(h){return h && h.rate!==undefined}
  function income(keys){
    let regular=0,custom=0;
    for(const k of keys){
      const h=state.shifts[k];
      if(special(h)) custom+=h.hours*h.rate; else regular+=h.hours;
    }
    return regular*state.rate+custom;
  }
  function render(){
    $('title').textContent = MONTHS[viewM] + ' ' + viewY;
    var range = periodRange(), pFrom = key(range[0]), pTo = key(range[1]);
    $('periodText').textContent = fmtShort(range[0]) + ' — ' + fmtShort(range[1]);

    now=new Date(); var grid = $('grid'); grid.innerHTML = '';
    var first = new Date(viewY, viewM, 1);
    var offset = (first.getDay() + 6) % 7;
    var total = Math.ceil((offset + daysIn(viewY, viewM)) / 7) * 7;
    var todayK = key(now);
    for (var i = 0; i < total; i++) {
      var d = new Date(viewY, viewM, 1 - offset + i), k = key(d);
      var cell = document.createElement('button');
      cell.className = 'day';
      if (d.getMonth() !== viewM) cell.className += ' other';
      var inP = k >= pFrom && k <= pTo;
      if (inP) cell.className += ' in-period';
      if (k === todayK) cell.className += ' today';
      cell.innerHTML = '<span class="n">'+d.getDate()+'</span>';
      var sh = state.shifts[k];
      if (sh) {
        if(special(sh)){cell.classList.add('special');cell.title='Своя ставка '+fmtMoney(sh.rate)+'/ч'}
        if (!inP) cell.className += ' out';
        var tag = document.createElement('span');
        tag.className = 'h'; tag.textContent = fmtHours(sh.hours) + ' ч';
        cell.appendChild(tag);
      }
      cell.setAttribute('data-k', k);
      cell.setAttribute('aria-label',fmtShort(d)+(sh?', '+tag.textContent:'')); grid.appendChild(cell);
    }

    var sum = 0;
    for (var kk in state.shifts) if (kk >= pFrom && kk <= pTo) sum += +state.shifts[kk].hours || 0;
    $('totalHours').textContent = fmtHours(sum) + ' ' + hoursWord(Math.round(sum*100)/100);
    const selected=Object.keys(state.shifts).filter(k=>k>=pFrom&&k<=pTo);
    $('totalMoney').textContent = state.rate||selected.some(k=>special(state.shifts[k])) ? fmtMoney(income(selected)) : 'Ставка не задана';
    $('rateText').textContent = state.rate ? fmtMoney(state.rate) + '/ч' : 'Задать';
    summary(pFrom,pTo,sum);
  }

  // ---------- модальные окна ----------
  var openStack = [];
  function openModal(id){ $(id).classList.add('open'); openStack.push(id); }
  function closeModal(){
    var id = openStack.pop(); if (id) $(id).classList.remove('open');
    if (document.activeElement) document.activeElement.blur();
    return !!id;
  }
  Array.prototype.forEach.call(document.querySelectorAll('.backdrop'), function(b){
    b.addEventListener('click', function(e){ if (e.target === b) closeModal(); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function(b){
    b.addEventListener('click', closeModal);
  });
  // для кнопки «назад» в Android
  window.onAndroidBack = function(){ if(closeModal())return true; if(active!==0){page(0);return true}return false; };

  // ---------- окно смены ----------
  var curKey = null, mode = 'hours';
  [4,6,8,10,11,12].forEach(function(h){
    var b = document.createElement('button'); b.textContent = h + ' ч';
    b.addEventListener('click', function(){ $('hoursInp').value = h; updateCalc(); });
    $('quick').appendChild(b);
  });
  function setMode(m){
    mode = m;
    $('tabHours').classList.toggle('on', m === 'hours');
    $('tabTime').classList.toggle('on', m === 'time');
    $('paneHours').classList.toggle('hidden', m !== 'hours');
    $('paneTime').classList.toggle('hidden', m !== 'time');
    updateCalc();
  }
  function currentHours(){
    if (mode === 'hours') return num($('hoursInp').value);
    return hoursFromTime($('fromInp').value, $('toInp').value, $('breakInp').value);
  }
  function updateCalc(){
    var h = currentHours(), c = $('dayCalc');
    if (isNaN(h) || h <= 0) { c.innerHTML = 'Введите часы'; return; }
    var txt = 'Итого: <b>' + fmtHours(h) + ' ' + hoursWord(Math.round(h*100)/100) + '</b>';
    let price=$('own').checked?num($('customRate').value):state.rate;
    if($('own').checked&&!(price>=0)){c.textContent='Укажите ставку за час';return}
    if (price||$('own').checked) txt += ' · <b>' + fmtMoney(h * price) + '</b>';
    if (mode === 'time' && timeToMin($('toInp').value) <= timeToMin($('fromInp').value)) txt += '<br>Смена через полночь';
    c.innerHTML = txt;
  }
  ['hoursInp','fromInp','toInp','breakInp'].forEach(function(id){ $(id).addEventListener('input', updateCalc); });
  $('own').onchange=()=>{$('override').hidden=!$('own').checked;updateCalc()};
  $('customRate').oninput=updateCalc;
  $('tabHours').addEventListener('click', function(){ setMode('hours'); });
  $('tabTime').addEventListener('click', function(){ setMode('time'); });

  $('grid').addEventListener('click', function(e){
    var cell = e.target.closest('.day'); if (!cell) return;
    curKey = cell.getAttribute('data-k');
    var d = parseKey(curKey), sh = state.shifts[curKey];
    var wd = WD[d.getDay()];
    $('dayTitle').textContent = wd.charAt(0).toUpperCase() + wd.slice(1) + ', ' + d.getDate() + ' ' + MONTHS_GEN[d.getMonth()];
    $('hoursInp').value = sh && !sh.from ? sh.hours : '';
    $('fromInp').value = sh && sh.from ? sh.from : '09:00';
    $('toInp').value = sh && sh.to ? sh.to : '18:00';
    $('breakInp').value = sh && sh.brk ? sh.brk : '';
    $('own').checked=!!special(sh);
    $('override').hidden=!$('own').checked;
    $('customRate').value=special(sh)?sh.rate:state.rate||'';
    $('dayDelete').classList.toggle('hidden', !sh);
    setMode(sh && sh.from ? 'time' : 'hours');
    openModal('dayModal');
  });
  $('daySave').addEventListener('click', function(){
    var h = currentHours();
    if (isNaN(h) || h < 0 || h > 24) { $('dayCalc').innerHTML = '<span style="color:var(--danger)">Укажите от 0 до 24 часов</span>'; return; }
    if(h>0&&$('own').checked&&!(num($('customRate').value)>=0)){updateCalc();return}
    if (h === 0) { delete state.shifts[curKey]; }
    else if (mode === 'time') {
      state.shifts[curKey] = { hours: Math.round(h*100)/100, from: $('fromInp').value, to: $('toInp').value, brk: +$('breakInp').value || 0 };
    } else {
      state.shifts[curKey] = { hours: Math.round(h*100)/100 };
    }
    if(h>0&&$('own').checked)state.shifts[curKey].rate=num($('customRate').value);
    save(); closeModal(); render();
  });
  $('dayDelete').addEventListener('click', function(){
    delete state.shifts[curKey]; save(); closeModal(); render();
  });

  // ---------- ставка ----------
  $('rateBtn').addEventListener('click', function(){
    $('rateInp').value = state.rate || '';
    openModal('rateModal');
    setTimeout(function(){ $('rateInp').focus(); }, 150);
  });
  $('rateSave').addEventListener('click', function(){
    var r = num($('rateInp').value);
    state.rate = isNaN(r) || r < 0 ? 0 : r;
    save(); closeModal(); render();
  });

  // ---------- период ----------
  function radios(){ return document.querySelectorAll('input[name=pm]'); }
  function selectedMode(){ var m='month'; Array.prototype.forEach.call(radios(), function(r){ if(r.checked) m=r.value; }); return m; }
  function syncPeriodUI(){
    var m = selectedMode();
    $('subCycle').classList.toggle('hidden', m !== 'cycle');
    $('subCustom').classList.toggle('hidden', m !== 'custom');
    var s = parseInt($('cycStart').value,10), e = parseInt($('cycEnd').value,10);
    if (s >= 1 && s <= 31 && e >= 1 && e <= 31) {
      $('cycNote').textContent = e > s
        ? 'С ' + s + ' по ' + e + ' число того же месяца'
        : 'С ' + s + ' числа по ' + e + ' число следующего месяца';
    } else $('cycNote').textContent = 'Числа от 1 до 31';
  }
  Array.prototype.forEach.call(radios(), function(r){ r.addEventListener('change', syncPeriodUI); });
  ['cycStart','cycEnd'].forEach(function(id){ $(id).addEventListener('input', syncPeriodUI); });
  function openPeriod(){
    var p = state.period, range = periodRange();
    Array.prototype.forEach.call(radios(), function(r){ r.checked = r.value === p.mode; });
    $('cycStart').value = p.start; $('cycEnd').value = p.end;
    $('cusFrom').value = p.from || key(range[0]); $('cusTo').value = p.to || key(range[1]);
    syncPeriodUI(); openModal('periodModal');
  }
  $('periodChip').addEventListener('click', openPeriod);
  $('totalsBtn').addEventListener('click', openPeriod);
  $('periodSave').addEventListener('click', function(){
    var m = selectedMode(), p = state.period;
    if (m === 'cycle') {
      var s = parseInt($('cycStart').value,10), e = parseInt($('cycEnd').value,10);
      if (!(s>=1 && s<=31 && e>=1 && e<=31)) { $('cycNote').innerHTML = '<span style="color:var(--danger)">Числа от 1 до 31</span>'; return; }
      p.start = s; p.end = e;
    }
    if (m === 'custom') {
      if (!$('cusFrom').value || !$('cusTo').value) return;
      p.from = $('cusFrom').value; p.to = $('cusTo').value;
      var a = parseKey(p.from); viewY = a.getFullYear(); viewM = a.getMonth();
    }
    p.mode = m; save(); closeModal(); render();
  });

  // ---------- листание месяцев ----------
  function shift(n){ var d = new Date(viewY, viewM + n, 1); viewY = d.getFullYear(); viewM = d.getMonth(); render(); }
  $('prev').addEventListener('click', function(){ shift(-1); });
  $('next').addEventListener('click', function(){ shift(1); });
  var tx = null, ty = null;
  $('grid').addEventListener('touchstart', function(e){ tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, {passive:true});
  $('grid').addEventListener('touchend', function(e){
    if (tx === null) return;
    var dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1);
    tx = null;
  });

let active=0, pending=null;
const nav=[...document.querySelectorAll('nav button')], themes=[...$('themes').children];
function page(i){
  active=i;
  nav.forEach((b,j)=>b.classList.toggle('on',i===j));
  $('heading').textContent=['Мои смены','Статистика','Настройки'][i];
  $('dash').hidden=$('today').hidden=i===2;
  $('prefs').hidden=i!==2; $('stats').hidden=i!==1; $('calendar').hidden=i!==0;
  scrollTo(0,0); render();
}
nav.forEach((b,i)=>b.onclick=()=>page(i));
$('today').onclick=()=>{now=new Date();viewY=now.getFullYear();viewM=now.getMonth();render()};
const dark=matchMedia('(prefers-color-scheme: dark)');
function theme(){
  const choice=state.theme||0, night=choice===2||(!choice&&dark.matches);
  document.documentElement.classList.toggle('dark',night);
  themes.forEach((b,i)=>b.classList.toggle('on',i===choice));
  if(window.Android) Android.night(night);
}
themes.forEach((b,i)=>b.onclick=()=>{state.theme=i;theme();save()});
dark.addListener(theme);theme();
document.addEventListener('visibilitychange',()=>{if(!document.hidden){let d=new Date();if(key(d)!==key(now)&&viewY===now.getFullYear()&&viewM===now.getMonth())$('today').click();else render()}});
function shiftCount(n){return n+' '+(n%100>=11&&n%100<=14?'смен':n%10===1?'смена':n%10>=2&&n%10<=4?'смены':'смен')}
function summary(start,end,sum){
  const keys=Object.keys(state.shifts), days=keys.filter(k=>k>=start&&k<=end);
  $('count').textContent=shiftCount(days.length);
  $('totalMoney').style.fontSize=!state.rate?'21px':$('totalMoney').textContent.length>11?'22px':'';
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
    $(active===1?'stats':'grid').animate([{opacity:.5,transform:'translateY(4px)'},{opacity:1,transform:'none'}],{duration:190});
  $('legend').hidden=!document.querySelector('.special');
  if(active!==1)return;
  const money=state.rate||keys.some(k=>special(state.shifts[k]));
  const months=Array.from({length:6},(_,i)=>{
    let date=new Date(viewY,viewM+i-5,1),prefix=key(date).slice(0,7);
    let hours=keys.filter(k=>k.startsWith(prefix)).reduce((a,k)=>a+state.shifts[k].hours,0);
    return {date,hours,value:money?income(keys.filter(k=>k.startsWith(prefix))):hours};
  });
  const max=Math.max(...months.map(m=>m.value))||1;
  $('chart').textContent='';
  months.forEach(({date,hours,value},i)=>{
    const b=document.createElement('button');b.className='bar';
    b.innerHTML='<i style="height:'+Math.max(3,110*value/max)+'px"></i>'+MONTHS_SHORT[date.getMonth()];
    b.onclick=()=>{
      for(const el of $('chart').children)el.classList.toggle('on',el===b);
      $('caption').textContent=MONTHS[date.getMonth()]+' '+date.getFullYear()+' · '+fmtHours(hours)+' ч'+(money?' · '+fmtMoney(value):' · задайте ставку');
    };
    $('chart').appendChild(b);if(i===5)b.click();
  });
  $('stats').querySelector('h3').textContent=money?'Доход по месяцам':'Часы по месяцам';
  const n=days.length;
  $('details').textContent='';
  for(const [label,value] of [['Смены',n],['Со своей ставкой',days.filter(k=>special(state.shifts[k])).length],['В среднем за смену',n?fmtHours(sum/n)+' ч':'—'],['Доход за смену',n&&money?fmtMoney(income(days)/n):'—'],['Самая длинная смена',n?fmtHours(days.reduce((m,k)=>Math.max(m,state.shifts[k].hours),0))+' ч':'—']]){
    let el=document.createElement('div');el.className='metric';el.textContent=label;
    el.appendChild(document.createElement('b')).textContent=value;$('details').appendChild(el);
  }
}
$('export').onclick=()=>Android.write(JSON.stringify(state));
$('import').onclick=()=>Android.read();
window.receive=text=>{
  try{
    const data=JSON.parse(text),p=data.period;
    const validDate=k=>typeof k==='string'&&/^\d{4}-\d\d-\d\d$/.test(k)&&key(parseKey(k))===k;
    const day=n=>Number.isInteger(n)&&n>=1&&n<=31;
    const time=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(t);
    if(!Number.isFinite(data.rate)||data.rate<0||!['month','cycle','custom'].includes(p.mode)||!day(p.start)||!day(p.end)||
       ((p.mode==='custom'||p.from||p.to)&&(!validDate(p.from)||!validDate(p.to)))||
       !data.shifts||typeof data.shifts!=='object'||Array.isArray(data.shifts))throw Error();
    let shifts={};
    for(const [k,h] of Object.entries(data.shifts)){
      if(!validDate(k)||!Number.isFinite(h.hours)||h.hours<0||h.hours>24)throw Error();
      shifts[k]={hours:h.hours};
      if(special(h)){
        if(!Number.isFinite(h.rate)||h.rate<0)throw Error();
        shifts[k].rate=h.rate;
      }
      if(h.from!=null||h.to!=null||h.brk!=null){
        if(!time(h.from)||!time(h.to)||!Number.isFinite(h.brk))throw Error();
        Object.assign(shifts[k],{from:h.from,to:h.to,brk:h.brk});
      }
    }
    const {mode,start,end,from,to}=p;
    pending={shifts,rate:data.rate,period:{mode,start,end,from:from||'',to:to||''},theme:[1,2].includes(data.theme)?data.theme:0};
    $('info').textContent='В копии '+shiftCount(Object.keys(shifts).length)+', ставка '+fmtMoney(data.rate)+'/ч. Текущие смены и настройки будут заменены.';
    openModal('restore');
  }catch(e){pending=null;alert('Файл не подходит. Смены не изменены.')}
};
$('accept').onclick=()=>{
  if(!pending)return;
  try{localStorage.setItem(KEY,JSON.stringify(pending))}catch(e){alert('Нет места для восстановления');return}
  state=pending;pending=null;closeModal();theme();page(0);
};

render();})();