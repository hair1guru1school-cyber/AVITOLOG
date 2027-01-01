(function () {
  'use strict';
  var MONTH_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;
  var OWNER = 'aa63f3cd-73bc-40c0-9b5f-ce62f3d28e49';
  var TZ = 'Europe/Moscow';
  var fmt = new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'});
  function dayKey(value) {
    var date = new Date(value);
    if (!value || !Number.isFinite(date.getTime())) return '';
    var parts = Object.fromEntries(fmt.formatToParts(date).map(function(p){return [p.type,p.value];}));
    return parts.year+'-'+parts.month+'-'+parts.day;
  }
  function entryDay(entry) { return dayKey(entry.completedAt || entry.updatedAt); }
  function shiftMonth(month,shift) {
    if (!MONTH_RE.test(month)) throw Error('Invalid month');
    var parts=month.split('-').map(Number), result=new Date(Date.UTC(parts[0],parts[1]-1+shift,1));
    return result.toISOString().slice(0,7);
  }
  function monthGrid(month) {
    if (!MONTH_RE.test(month)) throw Error('Invalid month');
    var p=month.split('-').map(Number), first=new Date(Date.UTC(p[0],p[1]-1,1)), lead=(first.getUTCDay()+6)%7;
    var days=new Date(Date.UTC(p[0],p[1],0)).getUTCDate(), out=[];
    for(var n=0;n<lead;n++)out.push(null);
    for(var d=1;d<=days;d++)out.push(month+'-'+String(d).padStart(2,'0'));
    while(out.length%7)out.push(null);
    return out;
  }
  function isCount(n){return Number.isSafeInteger(n)&&n>=0;}
  function totals(entries) {
    var done=entries.filter(function(e){return e.status==='done';});
    function metric(key){return {known:done.filter(function(e){return isCount(e[key]);}).length,sum:done.reduce(function(sum,e){return sum+(isCount(e[key])?e[key]:0);},0)};}
    return {done:done.length,inProgress:entries.length-done.length,corrections:metric('correctionCount'),elapsed:metric('elapsedMinutes'),active:metric('activeMinutes')};
  }
  function filterEntries(entries, month, project, direction) {
    return entries.filter(function(e) {
      return entryDay(e).slice(0,7)===month && (!project || e.project===project) && (!direction || e.direction===direction);
    }).sort(function(a,b){return Date.parse(b.completedAt||b.updatedAt)-Date.parse(a.completedAt||a.updatedAt);});
  }
  var api={dayKey:dayKey,entryDay:entryDay,shiftMonth:shiftMonth,monthGrid:monthGrid,totals:totals,filterEntries:filterEntries};
  if(typeof module==='object'&&module.exports){module.exports=api;return;}
  if(typeof window==='undefined'||!window.document)return;
  function canOpen(){ var ident=typeof window.__avitologBackendIdentity==='function' && window.__avitologBackendIdentity();return !!(window.AVITOLOG_BACKEND_SERVER_ONLY && window.AVITOLOG_KEY_SUFFIX!=='_sasha' && ident && ident.id===OWNER && typeof window.__avitologReadWorkJournal==='function');}
  var button=document.getElementById('btnWorkJournal'),dialog,root,month,selected,entries=[],project='',direction='',state='loading',generation=0,identityCheck=null;
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function add(parent,tag,cls,text){var e=el(tag,cls,text);parent.appendChild(e);return e;}
  function btn(parent,cls,text,fn){var e=add(parent,'button',cls,text);e.type='button';e.addEventListener('click',fn);return e;}
  function metricText(m,total){return m.known ? String(m.sum)+(m.known<total?' · частично ('+m.known+'/'+total+')':'') : 'н/д';}
  function summary(host,rows){
    var t=totals(rows), card=add(host,'div','wj-summary');
    [['Завершено',t.done],['В работе',t.inProgress],['Подтверждённые правки',metricText(t.corrections,t.done)],['Календарные минуты',metricText(t.elapsed,t.done)],['Активные минуты',metricText(t.active,t.done)]].forEach(function(p){var box=add(card,'div','wj-metric');add(box,'div','wj-caption',p[0]);add(box,'strong','wj-number',String(p[1]));});
  }
  function select(host,label,options,current,change){var l=add(host,'label','wj-select');add(l,'span','wj-caption',label);var s=add(l,'select');options.forEach(function(o){var op=add(s,'option','',o[1]);op.value=o[0];});s.value=current;s.onchange=function(){change(s.value);};}
  function render(){
    if(!dialog||!dialog.open||!canOpen())return;
    root.replaceChildren();
    var navigation=add(root,'div','wj-navigation');
    btn(navigation,'wj-action','←',function(){move(-1);}).setAttribute('aria-label','Предыдущий месяц');
    add(navigation,'h2','wj-month',new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z')));
    btn(navigation,'wj-action','→',function(){move(1);}).setAttribute('aria-label','Следующий месяц');
    btn(navigation,'wj-action wj-refresh','Обновить',load);
    if(state!=='ready'){var notice=add(root,'p','wj-notice',state==='loading'?'Загрузка подтверждённых результатов…':'Данные не получены. Проверьте доступ или установку обновления сервера.');notice.setAttribute('role','status');return;}
    var filters=add(root,'div','wj-filters');
    select(filters,'Проект',[['','Все'],['dot','Dot'],['avitoboss','AVITOBO$$']],project,function(v){project=v;direction='';render();});
    var ds=Array.from(new Set(entries.filter(function(e){return !project||e.project===project;}).map(function(e){return e.direction;}))).sort();
    if(ds.indexOf(direction)<0)direction='';
    select(filters,'Направление',[['','Все']].concat(ds.map(function(d){return [d,d];})),direction,function(v){direction=v;render();});
    var rows=filterEntries(entries,month,project,direction);
    add(root,'h3','wj-section-title','Итоги месяца');
    summary(root,rows);
    var calendar=add(root,'div','wj-calendar');
    ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].forEach(function(d){add(calendar,'span','wj-weekday',d);});
    monthGrid(month).forEach(function(day){
      if(!day){add(calendar,'div','wj-empty-day');return;}
      var onDay=rows.filter(function(e){return entryDay(e)===day;});
      var cell=btn(calendar,'wj-day'+(day===selected?' wj-selected':''),String(Number(day.slice(8))),function(){selected=day;render();});
      cell.setAttribute('aria-pressed',String(day===selected));cell.setAttribute('aria-label',day+', записей: '+onDay.length);
      if(onDay.length)add(cell,'small','wj-day-count',String(onDay.length));
    });
    var todayRows=rows.filter(function(e){return entryDay(e)===selected;});
    add(root,'h3','wj-section-title','День: '+selected.split('-').reverse().join('.'));
    summary(root,todayRows);
    if(!todayRows.length)add(root,'p','wj-notice','Подтверждённых записей за этот день нет.');
    todayRows.forEach(function(e){
      var card=add(root,'article','wj-entry');
      add(card,'div','wj-entry-tag',(e.project==='dot'?'Dot':'AVITOBO$$')+' · '+e.direction+' · '+(e.status==='done'?'Завершено':'В работе'));
      add(card,'h4','wj-entry-title',e.title);
      add(card,'p','wj-entry-result',e.result||'Результат ещё не зафиксирован.');
      var offset=new Intl.DateTimeFormat('ru-RU',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).format(new Date(e.completedAt||e.updatedAt));
      add(card,'p','wj-caption',offset+' МСК · Правки: '+(isCount(e.correctionCount)?e.correctionCount:'н/д')+' · Календарные минуты: '+(isCount(e.elapsedMinutes)?e.elapsedMinutes:'н/д')+' · Активные минуты: '+(isCount(e.activeMinutes)?e.activeMinutes:'н/д'));
    });
    add(root,'p','wj-note','МСК · Календарные минуты — от подтверждённого старта до завершения, не активная работа. Н/д означает, что величина не измерена. Частичные итоги складывают только известные значения.');
  }
  function move(delta){month=shiftMonth(month,delta);selected=month+'-01';direction='';load();}
  async function load(){
    if(!canOpen()){close();return;}
    var g=++generation,currentMonth=month;
    entries=[];state='loading';render();
    try {
      var data=await window.__avitologReadWorkJournal(month);
      if(!dialog.open||!canOpen()||g!==generation||month!==currentMonth)return;
      if(!data||data.schema!=='work-journal/v1'||data.month!==month||!Array.isArray(data.entries))throw Error('Invalid journal response');
      entries=data.entries.filter(function(e){return e&&typeof e.title==='string'&&entryDay(e)&&['dot','avitoboss'].includes(e.project)&&['done','in_progress'].includes(e.status);});state='ready';
    }catch(e){if(!dialog.open||!canOpen()||g!==generation)return;state='error';}
    render();
  }
  function clear(){generation++;entries=[];if(root)root.replaceChildren();if(identityCheck!==null){clearInterval(identityCheck);identityCheck=null;} if(button){button.classList.remove('is-on');button.setAttribute('aria-pressed','false');}}
  function close(){clear();if(dialog&&dialog.open)dialog.close();}
  function open(){
    if(!canOpen())return;
    if(!dialog){
      dialog=el('dialog','work-journal-dialog');dialog.setAttribute('aria-labelledby','wj-title');
      var header=add(dialog,'header','wj-header');var h=add(header,'h1','','Дневник работы');h.id='wj-title';
      btn(header,'wj-action','Закрыть ×',close);root=add(dialog,'div','wj-content');
      dialog.addEventListener('close',clear);dialog.addEventListener('cancel',clear);document.body.appendChild(dialog);
    }
    if(dialog.open)return;
    month=dayKey(new Date()).slice(0,7);selected=dayKey(new Date());project='';direction='';
    dialog.showModal();button.classList.add('is-on');button.setAttribute('aria-pressed','true');identityCheck=setInterval(function(){if(!canOpen())close();},350);load();
  }
  function refreshVisibility(){if(button){button.hidden=!canOpen();if(button.hidden&&dialog&&dialog.open)close();}}
  if(button){button.addEventListener('click',open);refreshVisibility();document.addEventListener('avitolog:backend-remote-applied',refreshVisibility);window.addEventListener('storage',refreshVisibility);setInterval(refreshVisibility,2000);}
})();
