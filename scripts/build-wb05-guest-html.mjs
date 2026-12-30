/**
 * Generates `templates/public/templates/noir-editorial/14.0/guest.html` directly from the pinned
 * WB-05 Noir Editorial V14 `index.html`, preserving 100% of its embedded OFL fonts and CSS verbatim.
 *
 * P1 Image Hygiene (Dot T0 R1):
 * - Contains ZERO demo couple/venue/dress/album image URLs! Demo reference images live ONLY in static `index.html`.
 * - Missing wedding-wide image slots use a neutral editorial placeholder (hero) or stay hidden (arch/album).
 * - Never guesses venue or dress photos from `wedding.images[]`.
 * - Decorative one-side floral alpha mask (`user-floral-original.jpeg` + `user-floral-alpha-mask.png`) is retained
 *   purely as the V14 frame motif and only shown when a real wedding-wide arch image is present.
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
.venue-event-item{padding-bottom:6px}
.venue-event-item+.venue-event-item{border-top:1px solid rgba(37,33,32,.14);padding-top:24px}
.photo-placeholder-neutral{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;height:100%;color:#685b4d;font:600 11px/1.3 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;text-align:center;padding:24px}
.photo-placeholder-neutral svg{width:34px;height:34px;opacity:.55}
section[hidden]{display:none!important}
</style>`;

const liveBody = `
<body>
<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden"><defs><symbol id="photo-icon" viewBox="0 0 48 48"><rect x="5" y="8" width="38" height="32" rx="2" fill="none" stroke="currentColor"/><circle cx="16" cy="18" r="3.5" fill="none" stroke="currentColor"/><path d="M6 34l11-10 7 6 7-10 12 14" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></symbol></defs></svg>
<main class="sheet" data-template="noir-editorial" data-version="14.0">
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
    <div class="photo" data-photo-slot="hero">
      <div class="photo-placeholder-neutral" data-placeholder="hero">
        <svg aria-hidden="true"><use href="#photo-icon"></use></svg>
        <span>Save the Date</span>
      </div>
    </div>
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
<section class="arc-panel" id="arch-section" data-section="portrait" data-motion aria-label="Ảnh cô dâu chú rể thứ hai" hidden>
  <div class="arch-border">
    <div class="photo" data-photo-slot="arch"></div>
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
</section>
<section class="section album" id="album-section" data-section="album" data-motion hidden>
  <h2 class="headline">ALBUM <small>of us</small></h2>
  <div class="album-carousel" id="album-carousel" role="region" aria-roledescription="băng chuyền ảnh" aria-label="Album cưới tự chạy ngang">
    <div class="album-viewport" id="album-viewport" role="button" tabindex="0" aria-label="Album ảnh. Chạm để tạm dừng ảnh tự chạy" aria-pressed="false" title="Chạm vào ảnh để tạm dừng hoặc phát tiếp">
      <div class="album-track" id="album-track"></div>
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
</body></html>
`;

const outHtml = `${originalHead}${extraLiveCss}\n</head>${liveBody}`;
fs.writeFileSync(path.join(dir, "guest.html"), outHtml, "utf8");
console.log(`Generated clean zero-demo-image guest.html (${outHtml.length} bytes)`);
