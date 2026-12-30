
(()=>{
const $=id=>document.getElementById(id);
const cover=$('cover'),hero=$('hero'),content=$('content'),openBtn=$('open-button'),status=$('motion-status');
const sections=[...document.querySelectorAll('[data-motion]')],reduced=matchMedia('(prefers-reduced-motion: reduce)'),supports=typeof Element.prototype.animate==='function';
const ease='cubic-bezier(.18,.76,.24,1)',sharp='cubic-bezier(.72,0,.2,1)';
let generation=0,state='closed',observer=null,animCount=0,forced=false;const active=new Set();
const live=status;
const ribbon=$('name-marquee'),ribbonTrack=ribbon?.querySelector('.name-marquee-track');let ribbonAnimation=null,ribbonPaused=false;
function stopRibbon(){if(ribbonAnimation){ribbonAnimation.cancel();ribbonAnimation=null}ribbonPaused=false;ribbon?.setAttribute('aria-pressed','false')}
function startRibbon(){stopRibbon();if(!ribbonTrack||!motionAllowed())return;
 try{ribbonAnimation=ribbonTrack.animate([{transform:'translate3d(0,0,0)'},{transform:'translate3d(-50%,0,0)'}],{duration:15000,iterations:Infinity,easing:'linear'});}catch(e){report('không chạy được dải tên')}
}
ribbon?.addEventListener('click',()=>{if(!ribbonAnimation){forced=true;document.documentElement.classList.add('force-preview-motion');startRibbon();return}ribbonPaused=!ribbonPaused;if(ribbonPaused)ribbonAnimation.pause();else ribbonAnimation.play();ribbon.setAttribute('aria-pressed',String(ribbonPaused));ribbon.setAttribute('aria-label',ribbonPaused?'Tên cô dâu chú rể. Chạm để tiếp tục chữ chạy':'Tên cô dâu chú rể. Chạm để tạm dừng chữ chạy')});
document.addEventListener('visibilitychange',()=>{if(!ribbonAnimation)return;if(document.hidden||ribbonPaused)ribbonAnimation.pause();else ribbonAnimation.play()});

const motionAllowed=()=>supports&&(!reduced.matches||forced);
function report(note=''){const msg='V13 · JS ĐANG CHẠY · '+animCount+' hiệu ứng'+(reduced.matches&&!forced?' · giảm chuyển động':forced?' · mở thiệp có hiệu ứng':'');if(status)status.textContent=msg+(note?' · '+note:'');if(live)live.textContent=msg}
window.addEventListener('error',e=>{if(live)live.textContent='V13 · Lỗi JavaScript: '+String(e.message||'không xác định').slice(0,120)});window.addEventListener('unhandledrejection',e=>{if(live)live.textContent='V13 · Lỗi chuyển động: '+String(e.reason?.message||e.reason||'không xác định').slice(0,100)});
function cancelAll(){observer?.disconnect();observer=null;for(const a of active){try{a.cancel()}catch{}}active.clear();document.querySelectorAll('.arch-florals.blooming').forEach(el=>el.classList.remove('blooming'))}
function animate(el,k,duration,delay=0,easing=ease,retain=false){
 if(!el||!motionAllowed())return Promise.resolve();
 try{const a=el.animate(k,{duration,delay,easing,fill:'both'});active.add(a);animCount++;report();return a.finished.catch(()=>{}).finally(()=>{if(!retain){active.delete(a);try{a.cancel()}catch{}}})}catch{return Promise.resolve()}
}
const up=[{opacity:0,transform:'translateY(34px)'},{opacity:1,transform:'translateY(0)'}],
left=[{opacity:0,transform:'translateX(-42px)'},{opacity:1,transform:'translateX(0)'}],
right=[{opacity:0,transform:'translateX(42px)'},{opacity:1,transform:'translateX(0)'}],
mask=[{opacity:.05,clipPath:'inset(0 100% 0 0)',transform:'scale(.98)'},{opacity:1,clipPath:'inset(0 0 0 0)',transform:'scale(1)'}];
function visibleAll(){observer?.disconnect();observer=null;sections.forEach(s=>s.classList.remove('motion-pending','reveal'));hero.classList.remove('hero-preparing');document.body.classList.remove('lock')}
function revealSection(s){
 s.classList.remove('motion-pending');s.classList.add('motion-visible');
 const kind=s.dataset.section,q=x=>s.querySelector(x),qs=x=>[...s.querySelectorAll(x)];
 if(!motionAllowed())return;
 // A different choreography for each editorial panel; direct JavaScript keyframes.
 if(kind==='names'){
  animate(q('.oval'),[{opacity:0,transform:'scale(.9)',clipPath:'inset(30% 0 30% 0 round 48%)'},{opacity:1,transform:'scale(1)',clipPath:'inset(0 round 0)'}],900);
  animate(q('.headline'),up,660,380);animate(q('p'),up,600,790);
  animate(q('.couple'),[{opacity:0,transform:'translateY(36px) scaleY(.9)'},{opacity:1,transform:'translateY(0) scaleY(1)'}],760,1190);
  animate(q('.thin-line'),[{transform:'scaleY(0)'},{transform:'scaleY(1)'}],700,1600);
 }else if(kind==='calendar'){
  animate(q('.headline'),up,600);animate(q('.month'),left,740,220);animate(q('.num'),[{opacity:0,transform:'translateY(-35px) scale(.75)'},{opacity:1,transform:'translateY(0) scale(1)'}],700,350);animate(q('.year'),right,740,500);
  qs('.month-grid span:not(.dow):not(.selected)').forEach((el,i)=>animate(el,up,420,660+i*23));
  animate(q('.selected'),[{opacity:.2,transform:'scale(.45)'},{opacity:1,transform:'scale(1.24)'},{opacity:1,transform:'scale(1)'}],700,1520);animate(q('.time-text'),up,550,1750);
 }else if(kind==='venue'){
  animate(q('.headline'),left,620);animate(q('h3'),up,650,260);animate(q('p'),up,620,440);animate(q('.photo'),mask,1000,620);animate(q('.maps'),up,570,1330);
 }else if(kind==='portrait'){
  animate(q('.arch-border'),[{opacity:0,clipPath:'inset(100% 0 0 0)',transform:'translateY(24px)'},{opacity:1,clipPath:'inset(0 0 0 0)',transform:'translateY(0)'}],850);
  const florals=q('.arch-florals.photographic');
  if(florals){
    florals.classList.add('blooming');const bloomGeneration=generation;
    const bands=qs('.floral-band');
    const jobs=bands.map((el,i)=>animate(el,[{opacity:0,transform:'translateX(-8px) scale(.72)'},{opacity:1,transform:'translateX(0) scale(1.04)'},{opacity:1,transform:'none'}],900,750+i*240));
    Promise.all(jobs).then(()=>{if(bloomGeneration===generation)florals.classList.remove('blooming')});
  }
 }else if(kind==='timeline'){
  animate(q('.headline'),left,650);qs('li').forEach((el,i)=>animate(el,i%2?right:left,660,400+i*390));
 }else if(kind==='dress'){
  animate(q('.headline'),up,650);animate(q('p'),up,600,280);qs('.swatches span').forEach((el,i)=>animate(el,[{opacity:0,transform:'scaleX(0)'},{opacity:1,transform:'scaleX(1)'}],500,650+i*140));qs('.dress-grid .photo').forEach((el,i)=>animate(el,i?right:left,880,960+i*200));
 }else if(kind==='album'){
  animate(q('.headline'),up,650);
 }else{
  animate(q('.headline'),up,640);qs('form').forEach((el,i)=>animate(el,up,700,390+i*260));
 }
}
function prepareScroll(){
 if(!motionAllowed()||!('IntersectionObserver' in window)){visibleAll();return}
 observer?.disconnect();
 sections.forEach(s=>{s.classList.remove('motion-visible','reveal');s.classList.add('motion-pending')});
 observer=new IntersectionObserver(entries=>{for(const e of entries){if(!e.isIntersecting)continue;observer.unobserve(e.target);revealSection(e.target)}},{threshold:.10,rootMargin:'0px 0px -7% 0px'});
 sections.forEach(s=>observer.observe(s))
}
async function heroSequence(id){
 hero.classList.remove('hero-preparing');
 // All dependent animations start AFTER the cover becomes hidden.
 const q=x=>hero.querySelector(x);
 const jobs=[
  animate(q('.save'),up,560,0),
  animate(q('.name-over.top span'),[{opacity:0,clipPath:'inset(100% 0 0 0)',transform:'translateY(-65px)'},{opacity:1,clipPath:'inset(0)',transform:'translateY(0)'}],850,240),
  animate(q('.portrait-stack .photo'),[{opacity:.12,clipPath:'inset(50% 0 50% 0)',transform:'scale(.98)'},{opacity:1,clipPath:'inset(0)',transform:'scale(1)'}],1100,540),
  animate(q('.name-over.bottom span'),[{opacity:0,transform:'translateY(65px)'},{opacity:1,transform:'translateY(0)'}],900,1180),
  animate(q('.date-footer'),up,620,1730)
 ];
 await Promise.all(jobs);if(id===generation)report('mở thiệp xong');
}
function show(id,doHero){
 if(id!==generation)return;cover.hidden=true;cancelAll();cover.classList.remove('cover-open');state='open';openBtn.disabled=false;content.inert=false;document.body.classList.remove('lock');window.scrollTo({top:0,behavior:'instant'});hero.focus({preventScroll:true});prepareScroll();hero.classList.remove('hero-preparing');startRibbon();
 if(doHero&&motionAllowed())heroSequence(id);else report('đã bỏ qua mở đầu');
}
async function open(){
 if(state!=='closed')return;state='opening';const id=++generation;openBtn.disabled=true;
 if(!motionAllowed()){show(id,false);return}
 hero.classList.add('hero-preparing');
 await Promise.all([
  animate(cover.querySelector('.cover-text'),[{opacity:1,transform:'scale(1)'},{opacity:0,transform:'translateY(-34px) scale(.95)'}],420,0,ease,true),
  animate(cover.querySelector('.panel.left'),[{transform:'translateX(0)'},{transform:'translateX(-105%)'}],1150,240,sharp,true),
  animate(cover.querySelector('.panel.right'),[{transform:'translateX(0)'},{transform:'translateX(105%)'}],1150,310,sharp,true)
 ]);
 if(id===generation)show(id,true)
}
function reset(){
 ++generation;cancelAll();stopRibbon();forced=false;document.documentElement.classList.remove('force-preview-motion');state='closed';animCount=0;sections.forEach(s=>s.classList.remove('motion-visible','motion-pending','reveal'));hero.classList.remove('hero-preparing');cover.hidden=false;cover.classList.remove('cover-open');content.inert=true;openBtn.disabled=false;document.body.classList.add('lock');window.scrollTo({top:0,behavior:'instant'});openBtn.focus({preventScroll:true});report('bấm mở thiệp');
}
openBtn.addEventListener('click',()=>{forced=true;document.documentElement.classList.add('force-preview-motion');open()});$('replay')?.addEventListener('click',reset);


reduced.addEventListener?.('change',()=>{if(reduced.matches&&!forced){if(state!=='open')show(++generation,false);else{cancelAll();stopRibbon();visibleAll();report()}}});

// Fallback to readable content if animated APIs are unavailable.
document.documentElement.classList.add('enhanced');document.body.classList.add('lock');content.inert=true;report(supports?'bấm mở thiệp':'trình duyệt không hỗ trợ Web Animations; vẫn xem được');
})();
