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
  function filterEntries(entries, month, direction) {
    return entries.filter(function(e) {
      return e && e.project==='avitoboss' && entryDay(e).slice(0,7)===month && (!direction || e.direction===direction);
    }).sort(function(a,b){return Date.parse(b.completedAt||b.updatedAt)-Date.parse(a.completedAt||a.updatedAt);});
  }
  var api={dayKey:dayKey,entryDay:entryDay,shiftMonth:shiftMonth,monthGrid:monthGrid,totals:totals,filterEntries:filterEntries};
  if(typeof module==='object'&&module.exports){module.exports=api;return;}
  if(typeof window==='undefined'||!window.document)return;
  function canOpen(){ var ident=typeof window.__avitologBackendIdentity==='function' && window.__avitologBackendIdentity();return !!(window.AVITOLOG_BACKEND_SERVER_ONLY && window.AVITOLOG_KEY_SUFFIX!=='_sasha' && ident && ident.id===OWNER && typeof window.__avitologReadWorkJournal==='function');}
  var button=document.getElementById('btnWorkJournal'), panel, root, month, selected, entries=[],direction='',state='loading',generation=0,identityCheck=null,active=false,chooseDay=true;
  function el(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function add(parent,tag,cls,text){var e=el(tag,cls,text);parent.appendChild(e);return e;}
  function btn(parent,cls,text,fn){var e=add(parent,'button',cls,text);e.type='button';e.addEventListener('click',fn);return e;}
  function metricText(m,total){return m.known ? String(m.sum)+(m.known<total?' · частично ('+m.known+'/'+total+')':'') : 'н/д';}
  function summary(host,rows){
    var t=totals(rows), card=add(host,'div','wj-summary');
    [['Завершено',t.done],['В работе',t.inProgress],['Правки',metricText(t.corrections,t.done)],['Календарные минуты',metricText(t.elapsed,t.done)],['Активные минуты',metricText(t.active,t.done)]].forEach(function(p){var box=add(card,'div','wj-metric');add(box,'div','wj-caption',p[0]);add(box,'strong','wj-number',String(p[1]));});
  }
  function dateLabel(key){return new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(key+'T12:00:00Z'));}
  function render(){
    if(!active||!canOpen())return;
    root.replaceChildren();
    var controls=add(root,'div','wj-controls'),navigation=add(controls,'div','wj-navigation');
    btn(navigation,'wj-action','‹',function(){move(-1);}).setAttribute('aria-label','Предыдущий месяц');
    add(navigation,'h2','wj-month',new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z')));
    btn(navigation,'wj-action','›',function(){move(1);}).setAttribute('aria-label','Следующий месяц');
    btn(controls,'wj-action wj-today','Сегодня',function(){selected=dayKey(new Date());month=selected.slice(0,7);chooseDay=false;direction='';load();});
    btn(controls,'wj-action wj-refresh','Обновить',load);
    if(state!=='ready'){var notice=add(root,'p','wj-notice',state==='loading'?'Загрузка подтверждённых результатов…':'Данные не получены. Проверьте доступ или повторите запрос.');notice.setAttribute('role','status');return;}
    var ds=Array.from(new Set(entries.map(function(e){return e.direction;}))).sort();if(ds.indexOf(direction)<0)direction='';
    var label=add(controls,'label','wj-select');add(label,'span','wj-caption','Направление');var filter=add(label,'select');[['','Все направления']].concat(ds.map(function(d){return [d,d];})).forEach(function(o){var op=add(filter,'option','',o[1]);op.value=o[0];});filter.value=direction;filter.onchange=function(){direction=filter.value;render();};
    var rows=filterEntries(entries,month,direction);
    add(root,'h3','wj-section-title','Итоги месяца');summary(root,rows);
    var board=add(root,'div','wj-board'),calendarPanel=add(board,'section','wj-card wj-calendar-panel');add(calendarPanel,'h3','wj-section-title','Календарь работ');
    var calendar=add(calendarPanel,'div','wj-calendar'),today=dayKey(new Date());
    ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].forEach(function(d){add(calendar,'span','wj-weekday',d);});
    monthGrid(month).forEach(function(day){
      if(!day){add(calendar,'div','wj-empty-day');return;}
      var onDay=rows.filter(function(e){return entryDay(e)===day;}),done=onDay.filter(function(e){return e.status==='done';}).length;
      var cell=btn(calendar,'wj-day'+(day===selected?' wj-selected':'')+(onDay.length?' wj-has-work':'')+(day===today?' wj-current':''),'',function(){selected=day;chooseDay=false;render();var target=root.querySelector('.wj-day[aria-pressed="true"]');if(target)target.focus({preventScroll:true});});
      cell.setAttribute('aria-pressed',String(day===selected));cell.setAttribute('aria-label',day+', записей: '+onDay.length);if(day===today)cell.setAttribute('aria-current','date');
      add(cell,'span','wj-day-number',String(Number(day.slice(8))));
      if(onDay.length){add(cell,'small','wj-day-count',done===onDay.length?done+' ✓':done+'/'+onDay.length);add(cell,'span','wj-day-direction',onDay[0].direction+(onDay.length>1?' +'+(onDay.length-1):''));}
    });
    add(calendarPanel,'p','wj-caption','Цветные ячейки — дни с зафиксированной работой. ✓ — завершённые задачи.');
    var detail=add(board,'section','wj-card wj-detail');add(detail,'h3','wj-section-title',dateLabel(selected));
    var todayRows=rows.filter(function(e){return entryDay(e)===selected;});summary(detail,todayRows);
    if(!todayRows.length){add(detail,'p','wj-notice','Подтверждённых записей за этот день нет.');}
    todayRows.forEach(function(e){
      var card=add(detail,'article','wj-entry');add(card,'div','wj-entry-tag',e.direction+' · '+(e.status==='done'?'Завершено':'В работе'));
      add(card,'h4','wj-entry-title',e.title);add(card,'p','wj-entry-result',e.result||'Результат ещё не зафиксирован.');
      var time=new Intl.DateTimeFormat('ru-RU',{timeZone:TZ,hour:'2-digit',minute:'2-digit'}).format(new Date(e.completedAt||e.updatedAt));
      add(card,'p','wj-caption',time+' МСК · Правки: '+(isCount(e.correctionCount)?e.correctionCount:'н/д')+' · Календарные минуты: '+(isCount(e.elapsedMinutes)?e.elapsedMinutes:'н/д')+' · Активные минуты: '+(isCount(e.activeMinutes)?e.activeMinutes:'н/д'));
    });
    add(root,'p','wj-note','Только задачи AVITOBO$$. МСК · Календарные минуты — от подтверждённого старта до завершения, не активная работа. Н/д означает, что величина не измерена. Частичные итоги складывают только известные значения.');
  }
  function move(delta){month=shiftMonth(month,delta);selected=month+'-01';direction='';chooseDay=true;load();}
  async function load(){
    if(!canOpen()){close(true);return;}
    var g=++generation,currentMonth=month;entries=[];state='loading';render();
    try{
      var data=await window.__avitologReadWorkJournal(month);if(!active||!canOpen()||g!==generation||month!==currentMonth)return;
      if(!data||data.schema!=='work-journal/v1'||data.month!==month||!Array.isArray(data.entries))throw Error('Invalid journal response');
      entries=filterEntries(data.entries.filter(function(e){return e&&typeof e.title==='string'&&typeof e.direction==='string'&&['done','in_progress'].includes(e.status);}),month,'');
      if(chooseDay&&entries.length&&!entries.some(function(e){return entryDay(e)===selected;}))selected=entryDay(entries[0]);chooseDay=false;state='ready';
    }catch(e){if(!active||!canOpen()||g!==generation)return;state='error';}render();
  }
  function navActive(){if(!active)return;document.querySelectorAll('#analyticsTopRow .btn-projects.is-on').forEach(function(b){if(b!==button)b.classList.remove('is-on');});button.classList.add('is-on');button.setAttribute('aria-pressed','true');}
  function close(reset){
    if(!active)return;active=false;generation++;entries=[];if(root)root.replaceChildren();if(panel)panel.hidden=true;document.body.classList.remove('work-journal-mode');if(identityCheck!==null){clearInterval(identityCheck);identityCheck=null;}button.classList.remove('is-on');button.setAttribute('aria-pressed','false');
    if(reset===true){month=selected=null;direction='';chooseDay=true;}
    if(typeof window.updateTopRowButtons==='function')window.updateTopRowButtons();
  }
  function open(){
    if(!canOpen())return;if(active){button.focus();return;}
    if(window.AVITOLOG_MAIN_MENU_SETTINGS)window.AVITOLOG_MAIN_MENU_SETTINGS.closeAccounts();if(window.AVITOLOG_PROTECTION)window.AVITOLOG_PROTECTION.close();
    var main=document.getElementById('mainContent');if(!main)return;
    if(!panel){panel=el('section','work-journal-page');panel.id='workJournalPanel';panel.hidden=true;panel.setAttribute('aria-labelledby','wj-title');var head=add(panel,'header','wj-header'),copy=add(head,'div','wj-head-copy'),h=add(copy,'h1','','Дневник AVITOBO$$');h.id='wj-title';add(copy,'p','wj-caption','Работы по проектам Авито · календарь по Москве');btn(head,'wj-action wj-back','← Вернуться',function(){close(false);button.focus();});root=add(panel,'div','wj-content');main.after(panel);}
    if(!month){selected=dayKey(new Date());month=selected.slice(0,7);chooseDay=true;}
    active=true;panel.hidden=false;document.body.classList.add('work-journal-mode');navActive();identityCheck=setInterval(function(){if(!canOpen())close(true);else navActive();},350);load();
  }
  function refreshVisibility(){button.hidden=!canOpen();if(button.hidden&&active)close(true);}
  // Navigation stays native. Close the diary before the ordinary section opens; no business state is overwritten.
  function wrapNavigation(name){var fn=window[name];if(typeof fn!=='function'||fn.__workJournalWrapped)return;var wrapped=function(){if(active)close(false);return fn.apply(this,arguments);};wrapped.__workJournalWrapped=true;window[name]=wrapped;}
  function installNavigation(){['openGoalsTab','openAnalyticsTab','openProjectsTab','openAssetsTab','openTasksTab','openAdsTab','openStrategyTab','openAgencyTab','openProtectionTab','switchTab'].forEach(wrapNavigation);}
  if(button){button.addEventListener('click',open);document.getElementById('analyticsTopRow').addEventListener('click',function(event){var tab=event.target.closest&&event.target.closest('.btn-projects');if(active&&tab&&tab!==button)close(false);},true);document.addEventListener('keydown',function(e){if(active&&e.key==='Escape'){close(false);button.focus();}});refreshVisibility();installNavigation();setTimeout(installNavigation,1000);document.addEventListener('avitolog:backend-remote-applied',refreshVisibility);window.addEventListener('storage',refreshVisibility);setInterval(refreshVisibility,2000);}
})();
