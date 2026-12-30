/**
 * Generates `templates/public/templates/noir-editorial/14.0/guest.html` directly from the pinned
 * WB-05 Noir Editorial V14 `index.html`, preserving 100% of its embedded OFL fonts and CSS verbatim
 * while replacing static placeholder copy with clean live-API hydration hooks (`wb05-live-resolver.js`).
 */
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.cwd(), "templates/public/templates/noir-editorial/14.0");
const srcHtml = fs.readFileSync(path.join(dir, "index.html"), "utf8");

const headEndIdx = srcHtml.indexOf("</head>");
if (headEndIdx === -1) throw new Error("Could not locate </head> in WB-05 index.html");

const originalHead = srcHtml
  .slice(0, headEndIdx)
  .replace(
    "<head>",
    `<head>\n<base href="/templates/noir-editorial/14.0/">`,
  )
  .replace(
    /<title>[^<]*<\/title>/,
    "<title>Thiệp Mời Cưới</title>",
  );

const extraLiveCss = `
<style>
.live-state-curtain{position:fixed;inset:0;z-index:200;display:grid;place-items:center;padding:24px;background:#252120;color:#f8f5ea;text-align:center}
.live-state-curtain[hidden]{display:none!important}
.live-state-box{max-width:380px;width:100%;border:1px solid rgba(217,204,174,.28);padding:32px 24px}
.live-state-box h1{margin:0 0 10px;font:700 28px/1.1 Condensed,Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#f8f5ea}
.live-state-box p{margin:0;font:400 17px/1.55 var(--serif);color:#d9ccae}
.live-retry-btn{margin-top:18px;min-height:44px;padding:0 22px;border:1px solid #d9ccae;background:#f8f5ea;color:#252120;font:700 15px Condensed,Arial,sans-serif;letter-spacing:.1em;text-transform:uppercase;cursor:pointer}
.venue-event-item{padding-bottom:6px}
.venue-event-item+.venue-event-item{border-top:1px solid rgba(37,33,32,.14);padding-top:24px}
</style>`;

const liveBody = `
<body>
<div id="live-state-curtain" class="live-state-curtain is-loading" role="status" aria-live="polite">
  <div class="live-state-box">
    <h1 id="live-state-title">Đang mở thiệp mời</h1>
    <p id="live-state-message">Vui lòng chờ trong giây lát...</p>
    <button type="button" id="live-retry-btn" class="live-retry-btn" hidden>Thử lại</button>
  </div>
</div>
<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><defs><symbol id="photo-icon" viewBox="0 0 48 48"><rect x="5" y="8" width="38" height="32" rx="2" fill="none" stroke="currentColor"/><circle cx="16" cy="18" r="3.5" fill="none" stroke="currentColor"/><path d="M6 34l11-10 7 6 7-10 12 14" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></symbol></defs></svg>
<main class="sheet" data-template="noir-editorial" data-version="14.0" hidden>
<section id="cover" class="cover" aria-label="Lời mời">
  <div class="panel left"></div>
  <div class="panel right"></div>
  <div class="cover-text">
    <p class="eyebrow">You're invited</p>
    <div class="cover-title">SAVE<small>the</small>DATE</div>
    <p class="eyebrow" id="cover-salutation">Trân trọng kính mời</p>
    <p class="guest" id="guest-name"></p>
    <button class="open-button" id="open-button" type="button" aria-label="Mở thiệp có hiệu ứng">MỞ THIỆP</button>
    <p class="cover-date" id="cover-date"></p>
  </div>
</section>
<article id="content">
<section class="hero" id="hero" data-section="photo" tabindex="-1" aria-label="Ảnh cô dâu chú rể">
  <button id="name-marquee" type="button" class="name-marquee" aria-label="Tên cô dâu chú rể. Chạm để tạm dừng chữ chạy" aria-pressed="false">
    <span class="name-marquee-track" aria-hidden="true">
      <span class="marquee-group"><span></span><i aria-hidden="true">•</i><span></span><i aria-hidden="true">•</i></span>
      <span class="marquee-group"><span></span><i aria-hidden="true">•</i><span></span><i aria-hidden="true">•</i></span>
    </span>
  </button>
  <div class="save" aria-label="Save the date"><span>SAVE</span><span>THE</span><span>DATE</span></div>
  <div class="portrait-stack">
    <h1 class="name-over top"><span id="hero-groom-name"></span></h1>
    <div class="photo" data-photo-slot="hero"><img src="./assets/wb05-reference/couple-main-reconstructed-720.webp" srcset="./assets/wb05-reference/couple-main-reconstructed-720.webp 720w, ./assets/wb05-reference/couple-main-reconstructed-1080.webp 1080w, ./assets/wb05-reference/couple-main-reconstructed-1440.webp 1440w" sizes="(max-width: 460px) 100vw, 460px" alt="Ảnh cặp đôi" width="1440" height="1920" loading="eager" decoding="async"></div>
    <div class="name-over bottom"><span id="hero-bride-name"></span></div>
  </div>
  <div class="date-footer"><span id="hero-weekday"></span><b id="hero-short-date"></b><a class="scroll-arrow" href="#names" aria-label="Cuộn xem lời mời">↓</a></div>
</section>
<section class="names-section" id="names" data-section="names" data-motion>
  <div class="oval">
    <h2 class="headline" id="names-headline">KÍNH MỜI BẠN!</h2>
    <p id="names-story"></p>
    <h2 class="couple"><span id="oval-groom"></span><i>&amp;</i><span id="oval-bride"></span></h2>
    <div class="thin-line" aria-hidden="true"></div>
  </div>
</section>
<section class="section calendar" data-section="calendar" data-motion>
  <h2 class="headline">SAVE THE DATE</h2>
  <div class="date-large">
    <div class="month"><span id="cal-month-num"></span><small>THÁNG</small></div>
    <div class="num" id="cal-day-num"></div>
    <div class="year"><span id="cal-year-num"></span><small>NĂM</small></div>
  </div>
  <div class="month-grid" id="cal-month-grid" role="group" aria-label="Lịch ngày cưới"></div>
  <p class="time-text" id="cal-time-text"></p>
</section>
<section class="section venue" data-section="venue" data-motion>
  <h2 class="headline">ĐỊA ĐIỂM</h2>
  <div id="venue-events-list"></div>
</section>
<section class="arc-panel" data-section="portrait" data-motion aria-label="Ảnh cô dâu chú rể thứ hai">
  <div class="arch-border">
    <div class="photo" data-photo-slot="arch"><img src="./assets/wb05-reference/couple-arch-reconstructed-720.webp" srcset="./assets/wb05-reference/couple-arch-reconstructed-720.webp 720w, ./assets/wb05-reference/couple-arch-reconstructed-1080.webp 1080w, ./assets/wb05-reference/couple-arch-reconstructed-1440.webp 1440w" sizes="(max-width: 460px) 100vw, 460px" alt="Ảnh cặp đôi" width="1440" height="1920" loading="lazy" decoding="async"></div>
  </div>
  <div class="arch-florals photographic user-layer" aria-hidden="true">
    <img class="floral-full user-floral-img" src="./assets/wb05-reference/user-floral-original.jpeg" width="710" height="1536" alt="" decoding="async">
    <div class="floral-bands">
      <img class="floral-band user-floral-img" src="./assets/wb05-reference/user-floral-original.jpeg" alt="" aria-hidden="true" style="clip-path:inset(0% 0 80% 0);transform-origin:22% 10%" decoding="async">
      <img class="floral-band user-floral-img" src="./assets/wb05-reference/user-floral-original.jpeg" alt="" aria-hidden="true" style="clip-path:inset(20% 0 60% 0);transform-origin:22% 30%" decoding="async">
      <img class="floral-band user-floral-img" src="./assets/wb05-reference/user-floral-original.jpeg" alt="" aria-hidden="true" style="clip-path:inset(40% 0 40% 0);transform-origin:22% 50%" decoding="async">
      <img class="floral-band user-floral-img" src="./assets/wb05-reference/user-floral-original.jpeg" alt="" aria-hidden="true" style="clip-path:inset(60% 0 20% 0);transform-origin:22% 70%" decoding="async">
      <img class="floral-band user-floral-img" src="./assets/wb05-reference/user-floral-original.jpeg" alt="" aria-hidden="true" style="clip-path:inset(80% 0 0% 0);transform-origin:22% 90%" decoding="async">
    </div>
  </div>
  <svg class="wave" aria-hidden="true" viewBox="0 0 400 27" preserveAspectRatio="none"><path d="M0 13 Q25 2 50 13 T100 13 T150 13 T200 13 T250 13 T300 13 T350 13 T400 13 V27 H0 Z" fill="currentColor"/></svg>
</section>
<section class="section timeline" data-section="timeline" data-motion>
  <h2 class="headline">LỊCH TRÌNH</h2>
  <ol id="timeline-events-list"></ol>
</section>
<section class="section dress" data-section="dress" data-motion>
  <h2 class="headline">DRESS CODE</h2>
  <p>Sự hiện diện của bạn là niềm vui của chúng mình. Hãy chọn trang phục theo những tông màu nhẹ nhàng này nếu thuận tiện.</p>
  <div class="swatches" aria-label="Bảng màu đen, nâu và kem"><span style="background:#252120;--stagger:.1s"></span><span style="background:#695a4a;--stagger:.22s"></span><span style="background:#d9ccae;--stagger:.34s"></span></div>
  <div class="dress-grid">
    <div class="photo" data-photo-slot="dress-1" style="--stagger:0.15s"><img src="./assets/wb05-reference/dress-detail-reconstructed-720.webp" srcset="./assets/wb05-reference/dress-detail-reconstructed-720.webp 720w, ./assets/wb05-reference/dress-detail-reconstructed-1080.webp 1080w" sizes="(max-width: 460px) 100vw, 460px" alt="Trang phục gợi ý" width="1080" height="2358" loading="lazy" decoding="async"></div>
    <div class="photo" data-photo-slot="dress-2" style="--stagger:0.35s"><img src="./assets/wb05-reference/suit-detail-reconstructed-720.webp" srcset="./assets/wb05-reference/suit-detail-reconstructed-720.webp 720w, ./assets/wb05-reference/suit-detail-reconstructed-1080.webp 1080w" sizes="(max-width: 460px) 100vw, 460px" alt="Trang phục gợi ý" width="1080" height="2663" loading="lazy" decoding="async"></div>
  </div>
</section>
<section class="section album" data-section="album" data-motion>
  <h2 class="headline">ALBUM <small>of us</small></h2>
  <div class="album-carousel" id="album-carousel" role="region" aria-roledescription="băng chuyền ảnh" aria-label="Album cưới tự chạy ngang">
    <div class="album-viewport" id="album-viewport" role="button" tabindex="0" aria-label="Album ảnh. Chạm để tạm dừng ảnh tự chạy" aria-pressed="false" title="Chạm vào ảnh để tạm dừng hoặc phát tiếp">
      <div class="album-track" id="album-track">
        <div class="photo" data-photo-slot="album-1" style="--stagger:0.16s"><img src="./assets/wb05-reference/couple-main-reconstructed-720.webp" srcset="./assets/wb05-reference/couple-main-reconstructed-720.webp 720w, ./assets/wb05-reference/couple-main-reconstructed-1080.webp 1080w" sizes="(max-width: 460px) 100vw, 460px" alt="Ảnh cặp đôi 1" width="1080" height="1440" loading="lazy" decoding="async"></div>
        <div class="photo" data-photo-slot="album-2" style="--stagger:0.32s"><img src="./assets/wb05-reference/couple-arch-reconstructed-720.webp" srcset="./assets/wb05-reference/couple-arch-reconstructed-720.webp 720w, ./assets/wb05-reference/couple-arch-reconstructed-1080.webp 1080w" sizes="(max-width: 460px) 100vw, 460px" alt="Ảnh cặp đôi 2" width="1080" height="1440" loading="lazy" decoding="async"></div>
        <div class="photo" data-photo-slot="album-3" style="--stagger:0.48s"><img src="./assets/wb05-reference/couple-close-main-720.webp" srcset="./assets/wb05-reference/couple-close-main-720.webp 720w, ./assets/wb05-reference/couple-close-main-1080.webp 1080w" sizes="(max-width: 460px) 100vw, 460px" alt="Ảnh cặp đôi 3" width="1080" height="1394" loading="lazy" decoding="async"></div>
        <div class="photo" data-photo-slot="album-4" style="--stagger:0.64s"><img src="./assets/wb05-reference/couple-close-arch-720.webp" srcset="./assets/wb05-reference/couple-close-arch-720.webp 720w, ./assets/wb05-reference/couple-close-arch-1080.webp 1080w" sizes="(max-width: 460px) 100vw, 460px" alt="Ảnh cặp đôi 4" width="1080" height="1540" loading="lazy" decoding="async"></div>
      </div>
    </div>
    <div class="album-navigation">
      <button type="button" class="album-arrow" id="album-prev" aria-label="Ảnh trước">‹</button>
      <div class="album-dots" id="album-dots" aria-label="Chọn ảnh"></div>
      <button type="button" class="album-arrow" id="album-next" aria-label="Ảnh tiếp theo">›</button>
    </div>
  </div>
</section>
</article>
<footer class="footer closing-invitation">
  <h2 id="footer-couple-name"></h2>
  <p>Trân trọng kính mời bạn đến chung vui cùng chúng mình trong ngày trọng đại.</p>
  <time id="footer-date"></time>
</footer>
</main>
<noscript><p style="padding:24px;background:#fff;color:#161616">JavaScript đang bị tắt. Bật JavaScript trong trình duyệt để xem thiệp mời.</p></noscript>
<script src="./wb05-live-resolver.js" defer></script>
<script src="./motion-v13.js?v=13" defer></script>
<script src="./album-carousel-v7.js?v=7" defer></script>
</body></html>
`;

const outHtml = `${originalHead}${extraLiveCss}\n</head>${liveBody}`;
fs.writeFileSync(path.join(dir, "guest.html"), outHtml, "utf8");
console.log(`Generated guest.html (${outHtml.length} bytes)`);
