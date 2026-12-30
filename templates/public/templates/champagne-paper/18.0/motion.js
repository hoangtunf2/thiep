(()=>{"use strict";
const cover=document.getElementById('cover'),inv=document.getElementById('invitation'),left=document.getElementById('paper-left'),right=document.getElementById('paper-right'),roll=document.getElementById('tear-roll');
if(!cover||!inv||!left||!right||!roll)return;
document.body.classList.add('lock');inv.inert=true;window.scrollTo(0,0);const qaw=new URLSearchParams(location.search).get("qa");if(["360","390","430"].includes(qaw))document.documentElement.dataset.qaWidth=qaw;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
// One-shot music, armed only after the full tear. Plays once (~20s) with smooth fade-in/out; errors never block opening.
const music=document.getElementById('wedding-music');let musicStarted=false,musicPending=false;
function beginMusic(){
 if(!music?.getAttribute?.('src')||musicStarted||musicPending||(!opening&&!opened))return;
 musicPending=true;
 const maxSec=Math.max(5,Math.min(25,Number(music.dataset.maxDuration)||20));
 try{
  music.loop=false;
  music.volume=0;
  Promise.resolve(music.play()).then(()=>{
   musicStarted=true;musicPending=false;
   const startMs=performance.now(),fadeInMs=1200,fadeOutMs=2000,totalMs=maxSec*1000;
   const stepVol=()=>{
    if(music.paused||music.ended)return;
    const elapsed=performance.now()-startMs;
    if(elapsed>=totalMs){try{music.volume=0;music.pause();}catch{}return}
    if(elapsed<fadeInMs){music.volume=Math.min(1,elapsed/fadeInMs);}
    else if(elapsed>totalMs-fadeOutMs){music.volume=Math.max(0,(totalMs-elapsed)/fadeOutMs);}
    else{music.volume=1;}
    requestAnimationFrame(stepVol);
   };
   requestAnimationFrame(stepVol);
  }).catch(()=>{musicPending=false});
 }catch{musicPending=false}
}
let progress=0,opened=false,opening=false,drag=null,raf=0;const distance=()=>Math.max(200,cover.clientHeight*.93);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
// A seeded multiscale irregular tear: independent coarse undulations and fine paper fibers.
function rand(n,seed){let h=Math.imul(n+seed*977,0x45d9f3b);h=Math.imul((h^(h>>>16)),0x45d9f3b);return ((h^(h>>>16))>>>0)/4294967295*2-1}
function noise(y,span,seed){const u=y/span,i=Math.floor(u),t=u-i;return rand(i,seed)*(1-t)+rand(i+1,seed)*t}
function edgePoint(y,side,tip,forceOpen=false){
 const active=progress>0&&(forceOpen||y<tip);
 const open=active?clamp(progress*9):0;
 const base=active?18.5*open:0;
 const torn=3.9*noise(y,8.6,21+side)+1.55*noise(y,2.2,36+side)+.75*noise(y,.61,52+side)+.27*noise(y,.23,91+side);
 const center=50+.075*noise(y,.6,12)+open*(1.6*noise(y,12.2,19)+.7*noise(y,3.2,45));
 return clamp(center+side*Math.max(0,base+open*torn),1,99);
}
const edgeEls={};
for(const k of ['shadow-l','shadow-r','band-l','band-r','grain-l','grain-r','rim-l','rim-r','detail-l','detail-r','loose'])edgeEls[k]=document.getElementById('tear-'+k);
function svgPath(points){return points.map(([x,y],i)=>(i?'L':'M')+x.toFixed(3)+' '+y.toFixed(3)).join(' ')}
function renderFibers(tip){
 for(const [side,key] of [[-1,'l'],[1,'r']]){
 const ys=Array.from({length:Math.max(1,Math.ceil(tip*3.4))},(_,i)=>Math.min(tip,i/3.4));ys.push(tip);
 const points=ys.map(y=>[edgePoint(y,side,tip,true),y]);
 const d=tip>.2?svgPath(points):'';
 // Delamination: rough, visibly wide pulp along the edge, with independent
 // thickness changes and occasional torn-away patches on the paper side.
 const outer=ys.map(y=>{
  const w=clamp(2.5+1.9*noise(y,11.4,210+side)+1.35*noise(y,3.1,220+side)+.72*noise(y,.66,230+side),.35,5.8)*clamp(progress*10);
  return [edgePoint(y,side,tip,true)+side*w,y]
 });
 const band=tip>.2?svgPath(points)+' '+svgPath(outer.reverse()).replace(/^M/,'L')+' Z':'';
 edgeEls['band-'+key]?.setAttribute('d',band);edgeEls['grain-'+key]?.setAttribute('d',band);

 edgeEls['shadow-'+key]?.setAttribute('d',d);edgeEls['rim-'+key]?.setAttribute('d',d);
 let fibers='';
 for(let i=2;i<tip*2.7;i++){
  const y=i/2.7+(rand(i,54+side)+1)*.13;if(y>tip-1.5)continue;
  const x=edgePoint(y,side,tip),len=.2+(rand(i,80+side)+1)*.43,dy=rand(i,97+side)*.32;
  if(rand(i,109+side)>-.45)fibers+='M'+(x+side*.12).toFixed(3)+' '+y.toFixed(3)+'q'+(-side*len*.52).toFixed(3)+' '+(dy*.35).toFixed(3)+' '+(-side*len).toFixed(3)+' '+dy.toFixed(3)+' ';
 }
 edgeEls['detail-'+key]?.setAttribute('d',fibers);
 }
 let loose='';
 for(let i=1;i<30;i++){
 const y=i*3.48+rand(i,153)*.92;if(y>tip-2.4||rand(i,161)<-.3)continue;
 const side=i%2?1:-1,x=edgePoint(y,side,tip),len=.48+(rand(i,167)+1)*.7,dy=rand(i,181)*.66;
 loose+='M'+x.toFixed(3)+' '+y.toFixed(3)+'q'+(-side*len*.7).toFixed(3)+' '+(dy-.22).toFixed(3)+' '+(-side*len).toFixed(3)+' '+dy.toFixed(3)+' ';
 }
 edgeEls.loose?.setAttribute('d',loose)
}
function setTear(p){
 progress=clamp(p);cover.style.setProperty('--tear-p',String(progress));inv.style.setProperty('--hero-reveal',String(reduced.matches?1:progress));
 const tip=progress*100;
 // At the front, include two points with the same y coordinate. This forms a
 // horizontal tear lip instead of tapering both sides to a single pointed tip.
 const openedYs=Array.from({length:301},(_,i)=>i/3).filter(y=>y<tip);
 const closedYs=Array.from({length:301},(_,i)=>i/3).filter(y=>y>tip);
 const xy=(y,side,open=false)=>edgePoint(y,side,tip,open).toFixed(3)+'% '+y.toFixed(3)+'%';
 const edge=side=>[...openedYs.map(y=>xy(y,side,true)),xy(tip,side,true),xy(tip,side,false),...closedYs.map(y=>xy(y,side,false))];
 const l=edge(-1),r=edge(1);
 left.style.clipPath='polygon(0% 0%,'+l.join(',')+',0% 100%)';
 right.style.clipPath='polygon('+r[0]+',100% 0%,100% 100%,'+r.slice().reverse().join(',')+')';
 renderFibers(tip);
 const xl=edgePoint(tip,-1,tip,true),xr=edgePoint(tip,1,tip,true);
 // The curled strip always spans the exact exposed width, with 1.5% overlap
 // at either end to cover the fiber rim. No independent width animation.
 roll.style.top=tip+'%';roll.style.left=((xl+xr)/2)+'%';
 roll.style.width=(xr-xl+(progress>0?3:0))+'%';
 roll.style.opacity=progress>.012&&progress<.985?'1':'0';
 const rollHeight=Math.min(72,Math.max(20,(cover.clientWidth||390)*(.058+.105*Math.sqrt(progress))));
 roll.style.height=rollHeight+'px';
 roll.style.transform='translate(-50%,-48%) rotate('+(Math.sin(progress*51)*.85).toFixed(2)+'deg)';
 // Rolling without free-running: project circumferential paper folds onto the
 // front of the cylinder. A fold travels top -> front -> bottom, disappears
 // on the hidden backside, then reappears at the top on the next turn.
 const radius=Math.max(8,rollHeight*.35);
 const angle=(cover.clientHeight||800)*progress/(radius*.85);
 const spiral=document.getElementById('roll-spiral'), moving=document.getElementById('roll-fibers-moving');
 spiral?.setAttribute('transform','rotate('+(angle*180/Math.PI).toFixed(2)+')');
 moving?.setAttribute('transform','translate(0 '+((angle/(2*Math.PI)*44)%44).toFixed(2)+')');
 for(let i=0;i<3;i++){
  const t=angle+i*2*Math.PI/3,front=Math.cos(t),y=42+31*Math.sin(t);
  const g=document.getElementById('roll-wrap-'+i);
  if(!g)continue;
  g.setAttribute('opacity',front<=0?'0':Math.min(1,front*1.9).toFixed(3));
  const pts=Array.from({length:49},(_,k)=>{const x=11+k*4.5;return [x,y+(noise(x,19,90+i)*2.8+noise(x,2.9,100+i)*.85)*Math.max(.15,front)]});
  const d=svgPath(pts);
  document.getElementById('roll-wrap-face-'+i)?.setAttribute('d',d);
  document.getElementById('roll-wrap-shadow-'+i)?.setAttribute('d',svgPath(pts.map(([x,y])=>[x,y+2.4*Math.max(0,front)])));
  let fuzz='';
  for(let k=1;k<pts.length-1;k++){if(rand(k,305+i)>.18){const [x,y]=pts[k];fuzz+='M'+x.toFixed(2)+' '+y.toFixed(2)+'l'+(rand(k,314+i)*1.4).toFixed(2)+' '+(1+Math.abs(rand(k,322+i))*2.3).toFixed(2)+' ';}}
  document.getElementById('roll-wrap-frays-'+i)?.setAttribute('d',fuzz);
 }
 cover.dataset.rollAngle=angle.toFixed(3);

 cover.dataset.tearFrontWidth=(xr-xl).toFixed(3);
}
function glide(to,ms,done){
 cancelAnimationFrame(raf);if(reduced.matches||!ms){setTear(to);done?.();return}
 const from=progress,start=performance.now();
 const step=now=>{const t=clamp((now-start)/ms);const eased=1-Math.pow(1-t,3);setTear(from+(to-from)*eased);if(t<1)raf=requestAnimationFrame(step);else done?.()};
 raf=requestAnimationFrame(step)
}
function scene(el,kind='champagne-rise',delay=0,duration=850){
 if(!el||reduced.matches)return;
 el.style.setProperty('--scene',kind);el.style.setProperty('--scene-delay',delay+'ms');el.style.setProperty('--scene-duration',duration+'ms');el.classList.add('scene-animate');
}
// Use the original photo for the two separate masked hands and a new clean background.
const handsScene=document.querySelector('.hands');
let handsAssetsReady=false,handsEntered=false,handsPlayed=false;
function playHands(){
 if(!handsScene||!handsAssetsReady||!handsEntered||handsPlayed||reduced.matches)return;
 handsPlayed=true;handsScene.classList.add('hands-touch');handsScene.dataset.handsMotion='playing';handsScene.querySelector('.groom-arm')?.addEventListener('animationend',()=>{handsScene.dataset.handsMotion='complete'},{once:true});
}
if(handsScene&&!reduced.matches&&'IntersectionObserver'in window){
 const handsAssetPrefix=inv.dataset.assetPrefix||'./assets/';
 const preloads=[handsAssetPrefix+'hands-background-1080.webp',handsAssetPrefix+'hands-groom-alpha.webp',handsAssetPrefix+'hands-bride-alpha.webp'].map(url=>new Promise((resolve,reject)=>{const img=new Image();img.onload=resolve;img.onerror=reject;img.src=url}));
 Promise.all(preloads).then(()=>{handsAssetsReady=true;handsScene.classList.add('hands-layer-ready');playHands()}).catch(()=>{handsScene.dataset.handsMotion='fallback'});
 const handObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting&&entry.intersectionRatio>=.38){handsEntered=true;playHands();handObserver.unobserve(handsScene)}}},{threshold:.38});
 handObserver.observe(handsScene);
}
// A line-preserving handwritten/type-on reveal for the welcome message only.
function typeWelcome(el,delay){
 if(reduced.matches)return;
 const original=el.textContent;
 if(!original.trim())return;
 const graphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter('vi',{granularity:'grapheme'}):null;
 const frag=document.createDocumentFragment();let step=0;
 for(const token of original.split(/(\s+)/)){
  if(!token)continue;
  if(/^\s+$/.test(token)){frag.append(document.createTextNode(token));continue}
  const word=document.createElement('span');word.className='welcome-word';
  const letters=graphemes?[...graphemes.segment(token)].map(x=>x.segment):Array.from(token.normalize('NFC'));
  for(const letter of letters){const ch=document.createElement('span');ch.className='welcome-letter';ch.textContent=letter;ch.style.setProperty('--letter-delay',(delay+step*24)+'ms');word.append(ch);step++}
  frag.append(word);
 }
 el.replaceChildren(frag);el.classList.add('welcome-writing');
}
function revealSection(section){
 section.classList.add('revealed');
 const photo=section.querySelector('.fill-photo');
 if(photo&&section!==handsScene)scene(photo,'champagne-photo',0,1350);
 const children=section.querySelectorAll('.eyebrow,.tiny-caps,.script-heading,.couple,.marriage-label,.fine-line,.body-copy,.date-sign,.date-number,.calendar-grid,.venue-name,.venue-copy p:not(.tiny-caps):not(.venue-name),.venue-copy a,.venue-note,.timeline > div,.swatches,.count-grid > div,.couple-sign');
 [...children].forEach((el,i)=>{const delay=Math.min(i*135,675);if(el.getAttribute('data-edit-slot')==='welcome.copy')typeWelcome(el,delay);else scene(el,'champagne-rise',delay,850)});
 const marker=section.querySelector('.marked');if(marker)scene(marker,'champagne-marker',650,650);
}
function finish(){if(opened)return;opened=true;beginMusic();cover.hidden=true;inv.inert=false;inv.removeAttribute('inert');document.body.classList.remove('lock');window.scrollTo(0,0);if(!reduced.matches&&'IntersectionObserver'in window){document.documentElement.classList.add('motion-ready');const observer=new IntersectionObserver(entries=>{for(const e of entries){if(e.isIntersecting){revealSection(e.target);observer.unobserve(e.target)}}},{threshold:.25});document.querySelectorAll('[data-reveal]').forEach(el=>observer.observe(el));}else document.querySelectorAll('[data-reveal]').forEach(el=>el.classList.add('revealed'));
 const hero=inv.querySelector('.hero');if(hero&&!reduced.matches){scene(hero.querySelector('.fill-photo'),'champagne-photo-settle',0,1000);}
}

function clearWings(){
 roll.style.opacity='0';cover.classList.add('is-unfolding');
 if(reduced.matches){finish();return}
 try{
  left.animate([{transform:'translateX(0)'},{transform:'translateX(-108%) rotate(-5deg)'}],{duration:640,fill:'forwards',easing:'cubic-bezier(.2,.7,.25,1)'});
  right.animate([{transform:'translateX(0)'},{transform:'translateX(108%) rotate(5deg)'}],{duration:640,fill:'forwards',easing:'cubic-bezier(.2,.7,.25,1)'});
 }catch{left.style.transition=right.style.transition='transform .64s ease-out';left.style.transform='translateX(-108%)';right.style.transform='translateX(108%)'}
 setTimeout(finish,690)
}
function complete(){if(opening||opened)return;opening=true;cover.classList.add('is-opening');beginMusic();glide(1,Math.max(250,650*(1-progress)),clearWings)}
function start(e){
 if(opening||opened||drag||e.button>0)return;
 if(e.cancelable)e.preventDefault();cancelAnimationFrame(raf);drag={id:e.pointerId,y:e.clientY,start:progress};cover.dataset.tearPhase='dragging';cover.classList.add('is-tearing');try{cover.setPointerCapture(e.pointerId)}catch{}
}
function move(e){
 if(!drag||e.pointerId!==drag.id||opening)return;
 if(e.cancelable)e.preventDefault();const delta=e.clientY-drag.y;
 setTear(Math.max(progress,drag.start+delta/distance()));
 if(progress>=.985){drag=null;complete()}
}
function release(e,cancelled=false){
 if(!drag||e.pointerId!==drag.id)return;const last=drag;if(!cancelled&&Number.isFinite(e.clientY))setTear(Math.max(progress,last.start+(e.clientY-last.y)/distance()));drag=null;try{cover.releasePointerCapture(e.pointerId)}catch{}
 if(!cancelled&&progress>=.985){cover.dataset.tearPhase='opening';complete();return}
 // Real torn paper cannot heal: keep the exact last position, even on cancel.
 cover.dataset.tearPhase=progress>0?'paused':'closed';if(progress===0)cover.classList.remove('is-tearing')
}
cover.addEventListener('dragstart',e=>e.preventDefault());
cover.addEventListener('pointerdown',start);
cover.addEventListener('pointermove',move,{passive:false});
cover.addEventListener('pointerup',e=>{release(e);beginMusic()});
// A final touch may be released after the cover has disappeared; retry within genuine user activation.
document.addEventListener?.('pointerup',beginMusic);
document.addEventListener?.('touchend',beginMusic,{passive:true});
cover.addEventListener('pointercancel',e=>release(e,true));
cover.addEventListener('lostpointercapture',e=>release(e,true));
cover.addEventListener('click',e=>{if(e.detail===0){e.preventDefault();complete()}});
cover.addEventListener('keydown',e=>{if(['Enter',' ','ArrowDown'].includes(e.key)){e.preventDefault();complete()}});
const guest=document.getElementById('guest'),mirror=cover.querySelector('[data-guest-mirror]');
if(guest&&mirror){const syncGuest=()=>{mirror.textContent=guest.textContent;cover.setAttribute('aria-label','Trân trọng kính mời '+guest.textContent+'. Vuốt xuống để xé giấy mở thiệp. Nhấn Enter nếu dùng bàn phím.')};syncGuest();new MutationObserver(syncGuest).observe(guest,{childList:true,characterData:true,subtree:true})}
// Keep the signature synchronized with the editable couple fields, fit it without clipping.
const signature=document.querySelector('.couple-sign');
if(signature){
 const groom=document.querySelector('[data-edit-slot="couple.groom"]'),bride=document.querySelector('[data-edit-slot="couple.bride"]');
 const sg=signature.querySelector('[data-sign-groom]'),sb=signature.querySelector('[data-sign-bride]');
 const fitSignature=()=>{
  signature.style.fontSize='';signature.classList.remove('sign-stacked');
  const width=signature.clientWidth-6;if(width<=0)return;
  const max=parseFloat(getComputedStyle(signature).fontSize);
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');if(!ctx)return;
  ctx.font=max+'px '+getComputedStyle(signature).fontFamily;
  const full=ctx.measureText(signature.textContent.replace(/\s+/g,' ').trim()).width+8;
  const fitted=Math.min(max,Math.floor(max*width/Math.max(1,full)));
  if(fitted>=23)signature.style.fontSize=fitted+'px';
  else {signature.style.fontSize=Math.max(23,Math.min(max,29))+'px';signature.classList.add('sign-stacked')}
 };
 const syncNames=()=>{if(groom&&sg)sg.textContent=groom.textContent;if(bride&&sb)sb.textContent=bride.textContent;fitSignature()};
 syncNames();if(groom&&bride){const mo=new MutationObserver(syncNames);for(const node of [groom,bride])mo.observe(node,{childList:true,characterData:true,subtree:true})}
 if(document.fonts)document.fonts.ready.then(fitSignature);
 if('ResizeObserver' in window){let oldWidth=0;new ResizeObserver(()=>{if(signature.clientWidth!==oldWidth){oldWidth=signature.clientWidth;fitSignature()}}).observe(signature)}
 window.addEventListener('resize',fitSignature);
}
setTear(0);document.documentElement.dataset.motionReady='1';
const rawEndIso=inv.dataset.countdownIso||'2027-06-20T17:30:00+07:00';
const end=Date.parse(rawEndIso);function tick(){let n=Number.isFinite(end)?Math.max(0,Math.floor((end-Date.now())/1000)):0;for(const [id,num] of [['days',Math.floor(n/86400)],['hours',Math.floor(n/3600)%24],['minutes',Math.floor(n/60)%60],['seconds',n%60]]){const el=document.getElementById(id);if(el)el.textContent=String(num).padStart(2,'0')}}tick();setInterval(tick,1000);
})();
