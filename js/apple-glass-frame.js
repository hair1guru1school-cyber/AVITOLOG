(function(){
  'use strict';
  // Appearance only. Never transmit or store credentials, user IDs, content or business data.
  var origins=['https://hair1guru1school-cyber.github.io','https://avitoboss.online','https://www.avitoboss.online'];
  var embedded=window.parent!==window,allowed=function(v){return v==='classic'||v==='apple-glass';};
  if(embedded){document.documentElement.dataset.appSkinEmbed='true';window.addEventListener('message',function(event){var d=event.data;if(event.source!==window.parent||!origins.includes(event.origin)||!d||d.type!=='avitolog:skin:set'||!allowed(d.value)||Object.keys(d).sort().join(',')!=='type,value')return;document.documentElement.dataset.appSkin=d.value;});return;}
  function endpoint(frame){try{var u=new URL(frame.src,window.location.href),p=u.pathname.replace(/\/$/,'');if(!origins.includes(u.origin))return null;if(frame.id==='avitoAccountsFrame'&&(p==='/integrations/avito-accounts'||p==='/AVITOLOG/integrations/avito-accounts'))return u.origin;if(frame.closest('#avitoProtectionPanel')&&(p==='/integrations/avito-protection'||p==='/AVITOLOG/integrations/avito-protection'))return u.origin;}catch(_){}return null;}
  var watched=new WeakSet();function send(frame){var origin=endpoint(frame),skin=document.documentElement.dataset.appSkin||'classic';if(origin&&allowed(skin)&&frame.contentWindow)frame.contentWindow.postMessage({type:'avitolog:skin:set',value:skin},origin);}
  function watch(frame){if(!endpoint(frame)||watched.has(frame))return;watched.add(frame);frame.addEventListener('load',function(){send(frame);});send(frame);}
  function sync(){document.querySelectorAll('iframe#avitoAccountsFrame,#avitoProtectionPanel iframe').forEach(function(f){watch(f);send(f);});}
  document.addEventListener('avitolog:skin-changed',sync);sync();
  if(document.body)new MutationObserver(function(records){if(records.some(function(r){return Array.from(r.addedNodes).some(function(n){return n.nodeType===1&&(n.tagName==='IFRAME'||n.querySelector('iframe'));});}))sync();}).observe(document.body,{childList:true,subtree:true});
})();
