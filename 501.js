"use strict";
const PROFILE_KEY='darts-cricket-profiles-v1',ACTIVE_KEY='darts-501-active-v3',HISTORY_KEY='darts-501-history-v1',THEME_KEY='darts-trainer-theme';
const LEVELS=[['rookie','Anfänger',28.7],['casual','Leicht',19.3],['normal','Mittel',13.5],['strong','Schwer',9.5],['expert','Profi',6.15]];
const $=id=>document.getElementById(id),load=(k,f)=>{try{return JSON.parse(localStorage.getItem(k))??f}catch{return f}},save=(k,v)=>localStorage.setItem(k,JSON.stringify(v)),clone=x=>JSON.parse(JSON.stringify(x)),uid=p=>`${p}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
let profiles=load(PROFILE_KEY,[]),lineup=[],game=null,mult=1,botTimer=null,botBusy=false;
function theme(){document.body.classList.toggle('dark',localStorage.getItem(THEME_KEY)==='dark')}theme();$('themeToggle').onclick=()=>{localStorage.setItem(THEME_KEY,document.body.classList.contains('dark')?'light':'dark');theme()};
function levelInfo(k){return LEVELS.find(x=>x[0]===k)||LEVELS[2]}function human(p){return{id:uid('seat'),profileId:p.id,name:p.name,type:'human'}}function bot(k){let l=levelInfo(k);return{id:uid('bot'),name:`Bot ${l[1]}`,type:'bot',level:k}}
function typeLabel(p){return p.type==='bot'?`Bot · ${levelInfo(p.level)[1]}`:'Mensch'}
function renderSetup(){
 $('savedPlayers').innerHTML=profiles.map(p=>`<div class="profile-row"><strong>${esc(p.name)}</strong><button class="mini" data-add="${p.id}">+</button></div>`).join('');
 $('lineup').className=lineup.length?'':'empty';
 $('lineup').innerHTML=lineup.length?lineup.map((p,i)=>`<div class="lineup-row"><span><strong>${i+1}. ${esc(p.name)}</strong><br><small class="muted">${typeLabel(p)}</small></span><button class="mini" data-rm="${p.id}">×</button></div>`).join(''):'Noch niemand ausgewählt.';
 $('startBtn').disabled=lineup.length<1
}
$('nameForm').onsubmit=e=>{e.preventDefault();let n=$('nameInput').value.trim();if(!n)return;let p=profiles.find(x=>x.name.toLowerCase()===n.toLowerCase());if(!p){p={id:uid('human'),name:n};profiles.push(p);save(PROFILE_KEY,profiles)}if(!lineup.some(x=>x.profileId===p.id))lineup.push(human(p));$('nameInput').value='';renderSetup()};
$('savedPlayers').onclick=e=>{let b=e.target.closest('[data-add]');if(!b)return;let p=profiles.find(x=>x.id===b.dataset.add);if(p&&!lineup.some(x=>x.profileId===p.id))lineup.push(human(p));renderSetup()};
$('lineup').onclick=e=>{let b=e.target.closest('[data-rm]');if(b){lineup=lineup.filter(x=>x.id!==b.dataset.rm);renderSetup()}};
$('addBotBtn').onclick=()=>{lineup.push(bot($('botLevel').value));renderSetup()};$('addAllBotsBtn').onclick=()=>{LEVELS.forEach(l=>lineup.push(bot(l[0])));renderSetup()};
function newGame(){return{id:uid('501'),log:[],players:lineup.map(p=>({...clone(p),score:501,visits:0,darts:0,lastThrows:[],placement:null})),current:0,dartsTurn:[],turnStart:501,undo:[],placements:[],finished:false,startedAt:Date.now()}}
function label(n,m){if(!n||!m)return'Miss';if(n===25)return m===2?'DBull':'Bull';return`${m===3?'T':m===2?'D':''}${n}`}
function renderNumberRows(){
 if($('numbersRow1').children.length)return;
 $('numbersRow1').innerHTML=[1,2,3,4,5,6,7].map(n=>`<button data-n="${n}" type="button">${n}</button>`).join('');
 $('numbersRow2').innerHTML=[8,9,10,11,12,13,14].map(n=>`<button data-n="${n}" type="button">${n}</button>`).join('');
 $('numbersRow3').innerHTML=[15,16,17,18,19,20,25].map(n=>`<button data-n="${n}" type="button">${n===25?'Bull':n}</button>`).join('');
}
function shownThrows(p){let arr=game.dartsTurn.length?game.dartsTurn.map(d=>label(d.n,d.m)):(p.lastThrows||[]);arr=arr.slice(-3);while(arr.length<3)arr.push('–');return arr}
function isActive501(p){return !Number(p.placement)}
function active501Indices(){return game.players.map((p,i)=>isActive501(p)?i:-1).filter(i=>i>=0)}
function nextActive501(from){
 for(let o=1;o<=game.players.length;o++){
  const i=(from+o)%game.players.length;
  if(isActive501(game.players[i]))return i;
 }
 return -1;
}
function scrollCurrent501(behavior='smooth'){
 requestAnimationFrame(()=>{
  if(!game)return;const list=$('scores');
  const row=list?.querySelector(`[data-player-row="${game.current}"]`);
  if(!list||!row)return;

  const listRect=list.getBoundingClientRect();
  const rowRect=row.getBoundingClientRect();
  const padding=4;

  // Move only as far as necessary to keep the active player fully visible.
  if(rowRect.top < listRect.top + padding){
    list.scrollBy({
      top: rowRect.top - listRect.top - padding,
      behavior
    });
  }else if(rowRect.bottom > listRect.bottom - padding){
    list.scrollBy({
      top: rowRect.bottom - listRect.bottom + padding,
      behavior
    });
  }
 });
}
function assign501Placement(index){
 const p=game.players[index];
 if(p.placement)return;
 p.placement=(game.placements?.length||0)+1;
 game.placements=game.placements||[];
 game.placements.push(index);
}
// One record per leg. Keep legacy summaries in their original store.
function archiveDB(action,key){
 return new Promise((resolve,reject)=>{
  const db=indexedDB.open('darts-501-legs',1);
  db.onupgradeneeded=()=>db.result.createObjectStore('legs',{keyPath:'id'});
  db.onerror=()=>reject(db.error);
  db.onsuccess=()=>{
   const tx=db.result.transaction('legs',action==='getAll'?'readonly':'readwrite');
   const request=tx.objectStore('legs')[action](key);
   tx.oncomplete=()=>{db.result.close();resolve(request.result)};
   tx.onabort=()=>{db.result.close();reject(tx.error)};
  };
 });
}
let writing=Promise.resolve();
function save501History(){
 const ranking=[...game.players].sort((a,b)=>a.placement-b.placement);
 const leg={id:game.id,winner:ranking[0].name,startedAt:game.startedAt,finishedAt:Date.now(),
  log:game.log||[],complete:!game.partial,players:ranking.map(({lastThrows,...p})=>p)};
 game.finishedAt=leg.finishedAt;
 save(ACTIVE_KEY,game);
 writing=archiveDB('put',leg).then(()=>{
   if(load(ACTIVE_KEY,null)?.id===leg.id)localStorage.removeItem(ACTIVE_KEY);
 }).catch(()=>{
   try{
    const h=load(HISTORY_KEY,[]).filter(l=>l.id!==leg.id);
    save(HISTORY_KEY,[...h,leg]);
    if(load(ACTIVE_KEY,null)?.id===leg.id)localStorage.removeItem(ACTIVE_KEY);
   }catch{alert('Speicher voll. Leg konnte nicht archiviert werden. Bitte vor einem neuen Spiel Speicher freigeben.')}
 });
}
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=t=>new Date(t).toLocaleString('de-AT',{dateStyle:'short',timeStyle:'short'});
const fmt=n=>n.toFixed(2).replace('.',',');
const keyOf=p=>p.type==='bot'?'bot:'+p.level:'human:'+p.name.trim().toLowerCase();
let legs=[], selected='', returnScroll=0;
function page(id){
 for(const name of ['setup','archive','stats','detail','game'])$(name).hidden=name!==id;
 $('tabs').hidden=id==='game'||id==='detail';
 document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('on',b.dataset.page===id));
 $('resume').hidden=!game||game.finished;
 window.scrollTo(0,0);
}
async function openPage(id){
 page(id);
 if(id==='setup'){renderSetup();return}
 $('exportLegs').hidden=true; $('legs').innerHTML='';
 await writing;
 let records=[];
 try{records=await archiveDB('getAll')}catch{alert('Lokales Archiv nicht erreichbar. Es werden nur ältere oder separat gesicherte Legs angezeigt.')}
 legs=[...new Map([...load(HISTORY_KEY,[]),...records].map(l=>[l.id,l])).values()].sort((a,b)=>b.finishedAt-a.finishedAt);
 if(id==='stats')renderStats();
 else renderArchive();
}
function renderArchive(){
 $('exportLegs').hidden=!legs.length;
 $('legs').innerHTML=legs.map((l,i)=>`<button class="leg" data-leg="${i}"><small>${date(l.finishedAt)} · ${l.players.length} Spieler</small><b>${esc(l.winner)} · Ø ${legAverage(l.players[0])}</b><small>${l.players.map(p=>esc(p.name)).join(' · ')}</small></button>`).join('')||'Noch keine abgeschlossenen Legs.';
}
function detail(i){
 const l=legs[i];
 returnScroll=window.scrollY;
 page('detail');
 const names=new Map(l.players.map(p=>[p.id,esc(p.name)]));
 const turns=[];
 for(const d of l.log||[]){
  if(!turns.length||d.position===1)turns.push([]);
  turns.at(-1).push(d);
 }
 $('detail').innerHTML=`<button class="secondary" id="closeLeg">← Verlauf</button>
 <h3>${date(l.finishedAt)}</h3>
 <article class="card">${l.players.map(p=>`<b>${p.placement}. ${esc(p.name)}</b><small>Ø ${legAverage(p)} · ${p.darts} Darts · ${p.score} Rest</small>`).join('')}</article>
 ${!l.complete?'<small>Älteres Leg · Wurfprotokoll fehlt oder ist unvollständig.</small>':''}
 ${turns.length?'<h3>Aufnahmen</h3>':''}
 ${turns.map(t=>{
  const a=t[0],z=t.at(-1);
  return `<details><summary>${names.get(a.player)} · ${t.map(d=>label(d.n,d.m)).join(' / ')}
  <small>Aufnahme ${a.visit} · ${a.before} → ${z.after} · ${z.bust?'Bust':z.after===0?'Checkout':(a.before-z.after)+' Punkte'}</small></summary>
  ${t.map(d=>`<p>${d.position}. <b>${label(d.n,d.m)}</b> · ${d.before} → ${d.after}${d.bust?' · Bust':''}
  <small>${new Date(d.time).toLocaleTimeString('de-AT')}${d.target?' · Ziel '+d.target:''}${d.route?' · Weg '+d.route:''}</small></p>`).join('')}</details>`;
 }).join('')}
 <button id="deleteLeg" class="secondary danger full">Leg löschen</button>`;
 $('closeLeg').onclick=()=>{page('archive');window.scrollTo(0,returnScroll)};
 $('deleteLeg').onclick=async()=>{
  if(!confirm('Leg vom '+date(l.finishedAt)+' endgültig löschen?'))return;
  try{
   const h=load(HISTORY_KEY,[]);
   if(h.some(x=>x.id===l.id))save(HISTORY_KEY,h.filter(x=>x.id!==l.id));
   else await archiveDB('delete',l.id);
   await openPage('archive');
  }catch{alert('Löschen fehlgeschlagen.')}
 };
}
function renderStats(){
 const people=new Map(legs.flatMap(l=>l.players.map(p=>[keyOf(p),p.name])));
 $('who').hidden=!people.size;
 $('who').innerHTML=[...people].map(([k,n])=>`<option value="${esc(k)}">${esc(n)}</option>`).join('');
 if(!people.size){$('metrics').textContent='Noch keine abgeschlossenen Legs.';return}
 if(!people.has(selected))selected=people.keys().next().value;
 $('who').value=selected;
 const rows=legs.flatMap(l=>l.players.filter(p=>keyOf(p)===selected).map(p=>({p,l})));
 const total=f=>rows.reduce((s,{p})=>s+f(p),0);
 const count=total(p=>p.darts);
 const full=rows.filter(({l})=>l.complete);
 const logs=full.map(({p,l})=>l.log.filter(d=>d.player===p.id));
 const darts=logs.flat();
 const first=logs.filter(t=>t.length>=9).map(t=>501-t[8].after);
 const finishes=darts.filter(d=>!d.after);
 const tiles=values=>'<div class="tiles">'+values.map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')+'</div>';
 const bar=(name,n)=>`<div class="bar"><b>${name}</b><i style="width:${100*n/darts.length}%"></i><span>${(100*n/darts.length).toFixed(1).replace('.',',')} %</span></div>`;
 $('metrics').innerHTML=tiles([['Legs',rows.length],['Siege',total(p=>+(p.placement===1))],['3-Dart-Average',count?fmt(3*total(p=>501-p.score)/count):'–'],['Darts',count]])+
 `<small>Mit vollständigem Wurfprotokoll · ${full.length} von ${rows.length} Legs</small>`+
 (darts.length?tiles([['First 9',first.length?fmt(first.reduce((a,b)=>a+b,0)/first.length/3):'–'],['Busts',darts.filter(d=>d.bust).length],['180er',darts.filter(d=>d.start-d.after===180).length],['Höchstes Finish',finishes.reduce((m,d)=>Math.max(m,d.start),0)||'–']])+
 '<article class="card"><h3>Treffer pro Dart</h3>'+['Miss','Single','Double','Triple'].map((name,m)=>bar(name,darts.filter(d=>d.m===m).length)).join('')+
 '<h3>Felder</h3>'+[25,...board.slice().sort((a,b)=>b-a)].map(n=>bar(n===25?'Bull':n,darts.filter(d=>d.n===n).length)).join('')+'</article>':'');
}
$('who').onchange=e=>{selected=e.target.value;renderStats()};
$('tabs').onclick=e=>{if(e.target.dataset.page)openPage(e.target.dataset.page)};
$('legs').onclick=e=>{const b=e.target.closest('[data-leg]');if(b)detail(+b.dataset.leg)};
$('review').onclick=async()=>{$('winDialog').close();await openPage('archive');const i=legs.findIndex(l=>l.id===game.id);if(i>=0)detail(i)};
$('resume').onclick=()=>{page('game');renderGame();scrollCurrent501('auto')};
$('winDialog').oncancel=e=>e.preventDefault();
function legAverage(player){
 return player.darts ? (3*(501-player.score)/player.darts).toFixed(2).replace('.',',') : '–';
}
function lastVisit(player,active){
 const turn=player.visits-(active && game.dartsTurn.length ? 1 : 0);
 if(!turn)return '';
 const darts=[];
 for(let i=game.log.length-1;i>=0;i--){
  const d=game.log[i];
  if(d.player!==player.id || d.visit!==turn)continue;
  darts.unshift(d);
  if(d.position===1)break;
 }
 if(!darts.length || darts[0].position!==1)return '';
 const end=darts.at(-1);
 const score=end.bust?'0 (Bust)':end.start-end.after;
 const line=darts.map(d=>label(d.n,d.m)).join(' · ')+' | '+score;
 return '<div class="previous-visit" aria-label="Letzte Aufnahme">'+line+'</div>';
}
function renderGame(){
 if(!game)return;
 const p=game.players[game.current];



 const active=game.players.filter(isActive501).sort((a,b)=>a.score-b.score);
 const ranks=new Map();
 active.forEach((p,i)=>{if(!ranks.has(p.score))ranks.set(p.score,game.players.length-active.length+i+1)});
 const scores=$('scores');
 const rows=game.players.map((x,i)=>{
   const recent=(x.lastThrows||[]).slice(-3).map(v=>String(v).replace(/^S(?=\d)/,''));
   while(recent.length<3)recent.push('–');

   return `<div class="score-row ${i===game.current&&!x.placement?'current':''} ${x.placement?'placed-player':''}" data-player-row="${i}">
     <div class="player-row-main">
       <div class="player-row-name"><span class="player-name-text">${esc(x.name)}</span><span class="player-rank ${x.placement?'fixed':''}" aria-label="${x.placement?'Endgültiger Platz':'Vorläufiger Platz'} ${x.placement||ranks.get(x.score)}">${x.placement||ranks.get(x.score)}.</span></div>
       <div class="player-row-dartcount"><strong style="white-space:nowrap">Ø ${legAverage(x)}</strong> · ${x.darts} Darts</div>
       ${lastVisit(x,i===game.current&&!x.placement)}
     </div>
     <div class="dart-stack"><div class="player-row-darts">${recent.map(v=>`<span class="${v.length>3?'long':''}">${esc(v)}</span>`).join('')}</div></div>
     <div class="player-row-score">${x.score}</div>
   </div>`;
 });
 if(scores.children.length!==rows.length){
  scores.innerHTML=rows.join('');
 }else{
  rows.forEach((html,i)=>{
   if(scores.lastRows?.[i]!==html)scores.children[i].outerHTML=html;
  });
 }
 scores.lastRows=rows;
 renderNumberRows();

 updateMultiplier();
 const remainingDarts=3-game.dartsTurn.length;
 $('checkoutHint').className='checkout-route';
 $('checkoutHint').textContent=isActive501(p)?checkoutRoute(p.score,remainingDarts):'';

 const isBot=p.type==='bot'&&isActive501(p);
 document.querySelector('.throw-card').hidden=false;
 $('botStatus').hidden=true;
 document.querySelector('.throw-card').classList.toggle('bot-turn',isBot);

 $('undoBtn').disabled=isBot||!game.undo.length||game.finished;
 if(isBot)scheduleBot();
}
const board = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];
const routes = new Map();
function checkout(score,left){
 if(score<2 || left<1 || score>50+60*(left-1)) return null;
 const key=score*4+left;
 if(routes.has(key)) return routes.get(key);
 let best=null, cost=Infinity;
 function visit(rest,path,penalty){
   if(rest===50 || (rest<=40 && rest%2===0)){
     const n=rest/2;
     const order=[16,20,8,12,18,10,4,14,6,2];
     const rank=order.indexOf(n);
     const weight=penalty+(n===25 && path.length && left===3?110:n===25?38:rank<0?15:rank);
     if(weight<cost){best=[...path,{n,m:2}];cost=weight}
   }
   if(path.length+1>=left || penalty+100>=cost)return;
   for(const m of [1,3,2]){
     for(let n=m===3?20:25;n>=1;n--){
       if(n>20 && n!==25)continue;
       const next=rest-n*m;
       if(next<2 || next>50+60*(left-path.length-2))continue;
       // Prefer singles for setup, play the difficult setup dart first.
       const difficulty=n===25?(m===2?90:36):m===1?0:m===3?30:37;
       const late=path.length && path[0].m===1 && m!==1?20:0;
       visit(next,[...path,{n,m}],penalty+100+difficulty+late+(20-n)*(m===3?1.5:0.22));
     }
   }
 }
 visit(score,[],0);
 routes.set(key,best);
 return best;
}
function checkoutRoute(score,left){
 return checkout(score,left)?.map(d=>label(d.n,d.m)).join(' → ') || '';
}
function aim(score,left){
 const route=checkout(score,left);
 if(route)return route[0];
 if(score<=60)return checkout(score,3)[0];
 // Avoid leaving a bogey number after a treble.
 const on19=[169,168,166,165,163,162,159].includes(score-60) ||
   [169,166,163,139,119,99,79].includes(score);
 return {n:on19 || (score>230 && Math.random()<.14)?19:20,m:3};
}
// Two-dimensional normal dispersion around the target, distances in mm.
function simulateDart(target,sigma){
 const {n,m}=target;
 const step=Math.PI/10, angle=board.indexOf(n)*step;
 const radius=n===25?0:m===3?103:m===2?166:134;
 const offset=sigma*Math.sqrt(-2*Math.log(1-Math.random()));
 const phi=Math.random()*2*Math.PI;
 const x=radius*Math.cos(angle)+offset*Math.cos(phi);
 const y=radius*Math.sin(angle)+offset*Math.sin(phi);
 const r=Math.hypot(x,y);
 if(r>170)return {n:null,m:0};
 if(r<=15.9)return {n:25,m:r<=6.35?2:1};
 return {n:board[(Math.round(Math.atan2(y,x)/step)+20)%20],
         m:r>=162?2:r>=99 && r<=107?3:1};
}
function resolveBot(p){
 const a=aim(p.score,3-game.dartsTurn.length);
 return {...simulateDart(a,levelInfo(p.level)[2]),target:label(a.n,a.m)};
}
function val(n,m){return n===25?(m===2?50:25):n*m}
function pushUndo(){game.undo.push(clone({...game,log:undefined,logLength:game.log.length,undo:[]}));if(game.undo.length>120)game.undo.shift()}
function advance(){
 const p=game.players[game.current];
 p.lastThrows=game.dartsTurn.map(d=>label(d.n,d.m)).slice(-3);

 const next=nextActive501(game.current);
 if(next<0)return;

 game.current=next;
 game.dartsTurn=[];
 game.players[game.current].lastThrows=[];
 game.turnStart=game.players[game.current].score;
 mult=1;
 save(ACTIVE_KEY,game);
 renderGame();
 scrollCurrent501('auto');
}
function win(p){
 p.lastThrows=game.dartsTurn.map(d=>label(d.n,d.m)).slice(-3);
 const finisherIndex=game.current;
 assign501Placement(finisherIndex);

 const remaining=active501Indices();

 // Like Cricket: if only one player remains, the last place is automatic.
 if(remaining.length===1){
   assign501Placement(remaining[0]);
   game.finished=true;
   save501History();

   $('winTitle').textContent=`${p.name} wird ${p.placement}.`;
   $('winSummary').textContent=`${p.name} checkt aus. ${game.players[remaining[0]].name} belegt automatisch Platz ${game.players[remaining[0]].placement}.`;
   $('continue501Btn').hidden=true;
   $('againBtn').hidden=false;
   $('setupBtn').hidden=false;
   $('review').hidden=!game.finished;$('winDialog').showModal();
   renderGame();
   return;
 }

 // Single-player game or everyone already placed.
 if(remaining.length===0){
   game.finished=true;
   save501History();

   $('winTitle').textContent=`${p.name} gewinnt`;
   $('winSummary').textContent=`Double Out geschafft nach ${p.darts} Darts.`;
   $('continue501Btn').hidden=true;
   $('againBtn').hidden=false;
   $('setupBtn').hidden=false;
   $('review').hidden=!game.finished;$('winDialog').showModal();
   renderGame();
   return;
 }

 // More players remain: pause exactly like Cricket and continue on button.
 save(ACTIVE_KEY,game);
 $('winTitle').textContent=`${p.name} wird ${p.placement}.`;
 $('winSummary').textContent=`Double Out geschafft nach ${p.darts} Darts. Die übrigen Spieler spielen weiter.`;
 $('continue501Btn').hidden=false;
 $('againBtn').hidden=true;
 $('setupBtn').hidden=false;
 $('review').hidden=!game.finished;$('winDialog').showModal();
 renderGame();
}
function throwDart(n,m,source='human',target=null){
 if(!game||game.finished||game.dartsTurn.length>=3)return;let p=game.players[game.current];if(!isActive501(p))return;if(source==='human'&&p.type==='bot')return;
 if(source==='human')pushUndo();
 if(!game.dartsTurn.length){game.turnStart=p.score;p.visits=(p.visits||0)+1}
 let v=n?val(n,m):0;p.darts++;game.dartsTurn.push({n,m,v});p.lastThrows=game.dartsTurn.map(d=>label(d.n,d.m)).slice(-3);let next=p.score-v;
 const bust=next<0||next===1||(next===0&&m!==2);
 game.log.push({player:p.id,visit:p.visits,position:game.dartsTurn.length,n,m,value:v,
  start:game.turnStart,before:p.score,after:bust?game.turnStart:next,bust,time:Date.now(),
  route:checkoutRoute(p.score,4-game.dartsTurn.length),target});
 if(next===0&&m===2){p.score=0;win(p);return}
 if(bust){p.score=game.turnStart;advance();return}
 p.score=next;if(game.dartsTurn.length===3)advance();else{save(ACTIVE_KEY,game);renderGame()}
}
function scheduleBot(){clearTimeout(botTimer);if(!game||game.finished||botBusy||!isActive501(game.players[game.current])||game.players[game.current].type!=='bot')return;botTimer=setTimeout(botTurn,20)}
async function botTurn(){
 const match=game, player=match?.players[match.current];
 if(!player || player.type!=='bot' || match.finished || !isActive501(player))return;
 botBusy=true;
 const turn=match.dartsTurn;
 while(turn.length<3 && match.dartsTurn===turn && !match.finished && isActive501(player)){
   await new Promise(r=>setTimeout(r,160));
   if(game!==match || !botBusy || $('game').hidden)return;
   if(match.finished || match.dartsTurn!==turn || !isActive501(player))break;
   const dart=resolveBot(player);
   throwDart(dart.n,dart.m,'bot',dart.target);
 }
 botBusy=false;
 if(!match.finished)scheduleBot();
}
function canEnter(){
 return game && !game.finished && !checkingBot() && isActive501(game.players[game.current]);
}
function checkingBot(){return game.players[game.current].type==='bot'}
const flashes=new WeakMap();
function pulse(key){
 if(!key.animate)return;
 flashes.get(key)?.cancel();
 const color=key.id==='missBtn'?'239,68,68':'59,130,246';
 const frames=[.29,0].map(alpha=>({boxShadow:'inset 0 0 0 100px rgba('+color+','+alpha+')'}));
 flashes.set(key,key.animate(frames,{duration:85,easing:'ease-out'}));
}
function updateMultiplier(){
 document.querySelectorAll('[data-m]').forEach(b=>{
  const selected=Number(b.dataset.m)===mult;
  b.classList.toggle('selected',selected);
  b.setAttribute('aria-pressed',String(selected));
 });
}
document.querySelector('.throw-card').onclick=e=>{
 const key=e.target.closest('button[data-n],button[data-m],#missBtn');
 if(!key||!canEnter())return;
 pulse(key);
 if(key.dataset.m){
  const choice=Number(key.dataset.m);
  mult=mult===choice?1:choice;
  updateMultiplier();
  return;
 }
 const n=Number(key.dataset.n)||null;
 const m=!n?0:n===25?Math.min(2,mult):mult;
 mult=1;
 throwDart(n,m);
};
$('undoBtn').onclick=()=>{
 if(!game?.undo.length||botBusy||game.finished)return;
 const stack=game.undo, log=game.log;
 let i=stack.length-1;
 while(i>=0 && stack[i].players[stack[i].current].type==='bot')i--;
 if(i<0)return;
 game=stack[i];stack.length=i;
 log.length=game.logLength||0;game.log=log;game.undo=stack;
 mult=1;save(ACTIVE_KEY,game);renderGame();scrollCurrent501('auto');
};
$('backBtn').onclick=()=>{clearTimeout(botTimer);botBusy=false;openPage('setup')};
$('continue501Btn').onclick=()=>{
 clearTimeout(botTimer);
 botBusy=false;
 $('winDialog').close();
 const next=nextActive501(game.current);
 if(next<0)return;
 game.current=next;
 game.dartsTurn=[];
 game.players[next].lastThrows=[];
 game.turnStart=game.players[next].score;
 mult=1;
 save(ACTIVE_KEY,game);
 renderGame();
 scrollCurrent501('auto');
};
$('resetBtn').onclick=()=>{if(confirm('501 neu starten?')){clearTimeout(botTimer);botBusy=false;game=newGame();save(ACTIVE_KEY,game);renderGame();scrollCurrent501('auto')}};
$('startBtn').onclick=()=>{if(game&&!game.finished&&!confirm('Laufendes Leg ersetzen?'))return;mult=1;game=newGame();save(ACTIVE_KEY,game);page('game');renderGame();scrollCurrent501('auto')};
$('againBtn').onclick=()=>{$('winDialog').close();game=newGame();save(ACTIVE_KEY,game);renderGame();scrollCurrent501('auto')};$('setupBtn').onclick=()=>{clearTimeout(botTimer);botBusy=false;$('winDialog').close();game=null;openPage('setup')};
let a=load(ACTIVE_KEY,null);
if(a?.finished){game=a;save501History()}
if(a&&!a.finished){game=a;
 if(!a.log){a.partial=true;a.log=[];a.undo=[];a.players.forEach(p=>p.visits=Math.ceil(p.darts/3))}
 game.placements=Array.isArray(game.placements)?game.placements:[];game.players.forEach(p=>{p.lastThrows=Array.isArray(p.lastThrows)?p.lastThrows:[];p.type=p.type||'human';p.placement=Number(p.placement)||null});lineup=game.players.map(p=>({id:p.id,profileId:p.profileId||null,name:p.name,type:p.type,level:p.level||null}));page('game');if(game.players[game.current].placement)$('continue501Btn').onclick();else{renderGame();scrollCurrent501('auto')}}else renderSetup();

$('exportLegs').onclick=()=>{
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([JSON.stringify({version:49,legs})],{type:'application/json'}));
 link.download='501-'+new Date().toISOString().slice(0,10)+'.json';
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),10000);
};

// Keep the keypad above Android Chrome's visible lower edge.
if(window.visualViewport){
 const fit501=()=>{
  const viewport=window.visualViewport;
  if(viewport.scale===1){
   document.documentElement.style.setProperty('--visible501',Math.floor(viewport.height)+'px');
  }
 };
 window.visualViewport.addEventListener('resize',fit501);
 fit501();
}
