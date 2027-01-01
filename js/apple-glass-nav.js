(function () {
  'use strict';
  // Original 24x24 line icons, no downloaded fonts or external logos.
  var icon = {
    btnGoals: ['CRM','M3 9h18 M3 15h18 M8 4v16 M3 4h18v16H3z'],
    btnProjectsReturn: ['Клиент','M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8 M4 21v-2a8 6 0 0 1 16 0v2'],
    btnProjects: ['Проекты','M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
    btnAvitoAccounts: ['Аккаунты','M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 15h6 M12 8a2 2 0 1 0 0 4 2 2 0 1 0 0-4'],
    btnAssets: ['Касса','M5 5h13a2 2 0 0 1 2 2v12H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M20 10h-6a2 2 0 0 0 0 4h6 M15 12h.1'],
    btnTasks: ['Задачи','M8 5h11v15H5V5h3 M9 3h6v4H9z M8 11l1.5 1.5L12 10 M14 11h2 M8 16l1.5 1.5L12 15 M14 16h2'],
    btnWorkJournal: ['Дневник','M7 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 8h9 M8 12h9 M8 16h6 M3 7h4 M3 12h4 M3 17h4'],
    btnAds: ['ADS','M3 10v5h4l10 4V6L7 10z M7 15l2 5h3 M20 9l2-1 M20 15l2 1'],
    btnAvitoProtection: ['Антискрутка','M12 3 20 6v6c0 4.5-3.3 7.2-8 9-4.7-1.8-8-4.5-8-9V6z M8.5 12l2.5 2.5 4.5-5'],
    btnStrategy: ['Стратегия','M12 3 21 12 12 21 3 12z M12 7v5l3 3'],
    btnAgency: ['Агентство','M3 21h18 M5 21V7l7-4 7 4v14 M9 10h1 M14 10h1 M9 14h1 M14 14h1 M11 21v-4h2v4']
  };
  var selected='classic', observer=null, row=null, originals=new WeakMap();
  function decorate(button) {
    var config=icon[button.id];if(!config||originals.has(button))return;
    originals.set(button,{children:Array.from(button.childNodes),aria:button.getAttribute('aria-label')});
    var ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');svg.setAttribute('class','apple-nav-icon');
    path.setAttribute('d',config[1]);path.setAttribute('fill','none');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.65');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');svg.appendChild(path);
    var label=document.createElement('span');label.className='apple-nav-label';label.textContent=config[0];
    if(!button.getAttribute('aria-label'))button.setAttribute('aria-label',config[0]);
    if(button.id==='btnWorkJournal'||button.id==='btnAvitoProtection')button.replaceChildren(svg);else button.replaceChildren(svg,label);
  }
  function refresh(){if(!row)return;
    var shield=row.querySelector('#btnAvitoProtection'),journal=row.querySelector('#btnWorkJournal');
    if(shield&&journal&&shield.nextElementSibling!==journal)row.insertBefore(journal,shield.nextSibling);
    Array.from(row.children).forEach(function(button){
    if(selected==='apple-glass')decorate(button);
    else if(originals.has(button)){var saved=originals.get(button);button.replaceChildren.apply(button,saved.children);if(saved.aria===null)button.removeAttribute('aria-label');else button.setAttribute('aria-label',saved.aria);originals.delete(button);}
  });}
  function apply(value){selected=value==='apple-glass'?value:'classic';document.documentElement.dataset.appSkin=selected;document.dispatchEvent(new CustomEvent('avitolog:skin-changed',{detail:selected}));var next=document.getElementById('analyticsTopRow');if(!next)return;
    if(row!==next){if(observer)observer.disconnect();row=next;observer=new MutationObserver(refresh);observer.observe(row,{childList:true});}
    row.dataset.navSkin=selected;refresh();
  }
  window.AVITOLOG_NAV_SKIN=Object.freeze({apply:apply});
})();
