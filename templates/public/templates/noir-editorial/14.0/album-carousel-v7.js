(()=>{
const carousel=document.getElementById('album-carousel');if(!carousel)return;
const $=id=>document.getElementById(id),track=$('album-track'),viewport=$('album-viewport'),dots=$('album-dots'),cover=$('cover');
const originals=Array.from(track.children),n=originals.length;if(n<2)return;
const reduce=matchMedia('(prefers-reduced-motion: reduce)');let localPlay=false;const motionOK=()=>localPlay||!reduce.matches||document.documentElement.classList.contains('force-preview-motion');
function clone(slide){const c=slide.cloneNode(true);c.removeAttribute('data-photo-slot');c.removeAttribute('id');c.setAttribute('aria-hidden','true');c.dataset.clone='true';return c}
track.prepend(clone(originals[n-1]));track.append(clone(originals[0]));
let index=1,busy=false,visible=false,userPaused=false,timer=null,settleTimer=null,epoch=0,swipeStart=null,suppressClick=false;
function logical(){return (index-1+n)%n}function current(){return logical()+1}
const buttons=originals.map((el,i)=>{const b=document.createElement('button');b.type='button';b.className='album-dot';b.setAttribute('aria-label','Xem ảnh '+(i+1));b.addEventListener('click',()=>jump(i+1));dots.append(b);return b});
function update(){const actual=logical();buttons.forEach((b,i)=>b.setAttribute('aria-current',i===actual?'true':'false'));originals.forEach((el,i)=>el.setAttribute('aria-hidden',i===actual?'false':'true'));const paused=userPaused||!motionOK();viewport.setAttribute('aria-pressed',String(paused));viewport.setAttribute('aria-label','Ảnh '+current()+' trên '+n+'. '+(paused?'Chạm để phát ảnh tự động':'Chạm để tạm dừng ảnh tự chạy'))}
function draw(smooth){track.style.transition=smooth&&motionOK()?'transform 650ms cubic-bezier(.22,.74,.21,1)':'none';track.style.transform='translate3d('+(-index*100)+'%,0,0)'}
function stopTimer(){clearTimeout(timer);timer=null}
function canAuto(){return visible&&!userPaused&&motionOK()&&!document.hidden&&(!cover||cover.hidden)}
function schedule(){stopTimer();if(canAuto()&&!busy)timer=setTimeout(()=>move(1),2600)}
function finish(id){if(!busy||id!==epoch)return;clearTimeout(settleTimer);settleTimer=null;busy=false;if(index===n+1){index=1;draw(false)}else if(index===0){index=n;draw(false)}update();schedule()}
function transition(to){if(busy)return;stopTimer();index=to;busy=true;const id=++epoch;draw(true);update();if(!motionOK()){finish(id);return}settleTimer=setTimeout(()=>finish(id),720)}
function move(dir){transition(index+dir)}
function jump(to){if(busy||to===index)return;transition(to)}
track.addEventListener('transitionend',e=>{if(e.target===track&&e.propertyName==='transform')finish(epoch)});
$('album-next').addEventListener('click',()=>move(1));$('album-prev').addEventListener('click',()=>move(-1));function togglePlay(){if(!motionOK()){localPlay=true;userPaused=false;}else userPaused=!userPaused;update();schedule()}viewport.addEventListener('click',()=>{if(suppressClick){suppressClick=false;return}togglePlay()});viewport.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();togglePlay()}});

viewport.addEventListener('pointerdown',e=>{swipeStart={x:e.clientX,y:e.clientY};suppressClick=false;stopTimer()},{passive:true});
viewport.addEventListener('pointerup',e=>{if(!swipeStart)return;const dx=e.clientX-swipeStart.x,dy=e.clientY-swipeStart.y;swipeStart=null;suppressClick=Math.abs(dx)>12||Math.abs(dy)>12;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.25)move(dx<0?1:-1);schedule()},{passive:true});
viewport.addEventListener('pointercancel',()=>{swipeStart=null;suppressClick=true;schedule()},{passive:true});
document.addEventListener('visibilitychange',()=>schedule());reduce.addEventListener?.('change',()=>{if(reduce.matches)localPlay=false;update();schedule()});
if('IntersectionObserver' in window){const ob=new IntersectionObserver(es=>{visible=es.some(e=>e.isIntersecting&&e.intersectionRatio>=.25);schedule()},{threshold:[0,.25]});ob.observe(carousel)}else{visible=true;schedule()}
if(cover&&'MutationObserver' in window)new MutationObserver(schedule).observe(cover,{attributes:true,attributeFilter:['hidden']});if('MutationObserver' in window)new MutationObserver(()=>{update();schedule()}).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
draw(false);update();schedule();
})();