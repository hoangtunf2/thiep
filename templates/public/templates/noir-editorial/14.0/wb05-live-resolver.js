(() => {
  const CORE_API_ORIGIN = "https://wedding-core-preview.wedding-core.workers.dev";
  const ALLOWED_MAPS_HOSTS = new Set([
    "maps.google.com",
    "www.google.com",
    "google.com",
    "maps.app.goo.gl",
    "goo.gl",
  ]);
  const WEEKDAYS_VI = [
    "Chủ Nhật",
    "Thứ Hai",
    "Thứ Ba",
    "Thứ Tư",
    "Thứ Năm",
    "Thứ Sáu",
    "Thứ Bảy",
  ];

  function extractTokenFromPath(pathname) {
    const m = /^\/i\/([^/?#]+)/.exec(pathname || "");
    if (!m) return null;
    try {
      const decoded = decodeURIComponent(m[1]).trim();
      return decoded.length >= 8 ? decoded : null;
    } catch {
      return null;
    }
  }

  function isSafeHttpsUrl(raw) {
    if (!raw || typeof raw !== "string") return false;
    try {
      const u = new URL(raw);
      return u.protocol === "https:";
    } catch {
      return false;
    }
  }

  function buildSafeGoogleMapsDirectionsUrl(mapsUrl, venue, address) {
    if (mapsUrl && typeof mapsUrl === "string") {
      try {
        const u = new URL(mapsUrl);
        if (u.protocol === "https:" || u.protocol === "http:") {
          const host = u.hostname.toLowerCase();
          if (ALLOWED_MAPS_HOSTS.has(host)) {
            if (
              (host !== "www.google.com" && host !== "google.com" && host !== "goo.gl") ||
              u.pathname.startsWith("/maps")
            ) {
              return u.toString();
            }
          }
        }
      } catch {}
    }
    const dest = [venue, address].filter((s) => Boolean(s && String(s).trim())).join(", ").trim();
    if (!dest) return null;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  }

  function parseVnDateParts(isoStr) {
    if (!isoStr || typeof isoStr !== "string") return null;
    const pad = (n) => String(n).padStart(2, "0");
    // Handle Core API local wall-clock format `YYYY-MM-DDTHH:mm(:ss)` directly without browser-tz shift
    const localMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(isoStr.trim());
    if (localMatch) {
      const year = Number(localMatch[1]);
      const month = Number(localMatch[2]);
      const day = Number(localMatch[3]);
      const hour = localMatch[4];
      const minute = localMatch[5];
      const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      return {
        year,
        month,
        day,
        hour,
        minute,
        weekdayVi: WEEKDAYS_VI[utcDay],
        dd: pad(day),
        mm: pad(month),
        yy: String(year).slice(-2),
      };
    }
    const ms = Date.parse(isoStr);
    if (Number.isNaN(ms)) return null;
    const vn = new Date(ms + 7 * 3600 * 1000);
    return {
      year: vn.getUTCFullYear(),
      month: vn.getUTCMonth() + 1,
      day: vn.getUTCDate(),
      hour: pad(vn.getUTCHours()),
      minute: pad(vn.getUTCMinutes()),
      weekdayVi: WEEKDAYS_VI[vn.getUTCDay()],
      dd: pad(vn.getUTCDate()),
      mm: pad(vn.getUTCMonth() + 1),
      yy: String(vn.getUTCFullYear()).slice(-2),
    };
  }

  function renderCalendarGrid(container, year, month, highlightDay) {
    if (!container) return;
    while (container.firstChild) container.removeChild(container.firstChild);

    const dows = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
    for (const d of dows) {
      const span = document.createElement("span");
      span.className = "dow";
      span.textContent = d;
      container.appendChild(span);
    }

    const firstDayUtc = new Date(Date.UTC(year, month - 1, 1));
    // Convert Sunday=0..Saturday=6 into Monday=0..Sunday=6
    const leadingBlanks = (firstDayUtc.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    for (let i = 0; i < leadingBlanks; i++) {
      const blank = document.createElement("span");
      blank.style.setProperty("--stagger", "0.14s");
      container.appendChild(blank);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const cell = document.createElement("span");
      cell.textContent = String(day);
      cell.style.setProperty("--stagger", `${(0.14 + day * 0.015).toFixed(2)}s`);
      if (day === highlightDay) {
        cell.className = "selected";
        cell.setAttribute("aria-label", `Ngày cưới ${day} tháng ${month}`);
      }
      container.appendChild(cell);
    }
  }

  function showErrorState(title, message, allowRetry) {
    const curtain = document.getElementById("live-state-curtain");
    const sheet = document.querySelector("main.sheet");
    if (sheet) sheet.hidden = true;
    if (!curtain) return;
    curtain.hidden = false;
    curtain.classList.remove("is-loading");
    curtain.classList.add("is-error");
    const tEl = document.getElementById("live-state-title");
    const mEl = document.getElementById("live-state-message");
    const retryBtn = document.getElementById("live-retry-btn");
    if (tEl) tEl.textContent = title;
    if (mEl) mEl.textContent = message;
    if (retryBtn) {
      retryBtn.hidden = !allowRetry;
    }
  }

  function applyWeddingWideImages(images) {
    // Strictly wedding-wide images ONLY — NEVER guess a venue photo from images[] index or alt!
    const safeUrls = (Array.isArray(images) ? images : [])
      .map((img) => (img && typeof img.url === "string" && isSafeHttpsUrl(img.url) ? { url: img.url, alt: String(img.alt || "") } : null))
      .filter(Boolean);

    // Venue photo slot MUST remain omitted/decorative in V1 (no per-venue image mapping in Core API yet)
    document.querySelectorAll('[data-photo-slot="venue"]').forEach((el) => {
      el.hidden = true;
    });

    if (safeUrls.length === 0) return;

    const assignSlot = (slotName, imgObj) => {
      const slot = document.querySelector(`[data-photo-slot="${slotName}"] img`);
      if (!slot || !imgObj) return;
      slot.removeAttribute("srcset");
      slot.removeAttribute("sizes");
      slot.src = imgObj.url;
      if (imgObj.alt) slot.alt = imgObj.alt;
    };

    assignSlot("hero", safeUrls[0]);
    if (safeUrls[1]) assignSlot("arch", safeUrls[1]);
    if (safeUrls[2]) assignSlot("dress-1", safeUrls[2]);
    if (safeUrls[3]) assignSlot("dress-2", safeUrls[3]);

    // Populate album slides with wedding-wide images cleanly
    const albumImgs = document.querySelectorAll('#album-track .photo[data-photo-slot^="album-"] img');
    albumImgs.forEach((imgEl, idx) => {
      const pick = safeUrls[idx % safeUrls.length];
      if (!pick) return;
      imgEl.removeAttribute("srcset");
      imgEl.removeAttribute("sizes");
      imgEl.src = pick.url;
      if (pick.alt) imgEl.alt = pick.alt;
    });
  }

  function hydrateInvitation(dto, rawToken) {
    const w = dto.wedding;
    const g = dto.guest;
    const events = Array.isArray(w.events) ? w.events : [];
    const primaryEvent = events[0] || null;
    const primaryDate = primaryEvent ? parseVnDateParts(primaryEvent.localDatetime) : null;

    const groomUpper = String(w.couple?.groom || "").trim().toUpperCase();
    const brideUpper = String(w.couple?.bride || "").trim().toUpperCase();
    const pairUpper = `${groomUpper} & ${brideUpper}`;

    // Pin exact snapshot template metadata onto root sheet
    const sheet = document.querySelector("main.sheet");
    if (sheet) {
      sheet.dataset.template = w.template?.id || "noir-editorial";
      sheet.dataset.version = w.template?.version || "14.0";
      sheet.hidden = false;
    }

    document.title = `${w.couple?.groom || ""} & ${w.couple?.bride || ""} — Thiệp Mời`;

    // 1. Cover greeting (personalized guest salutation + name + primary date)
    const coverSal = document.getElementById("cover-salutation");
    const guestNameEl = document.getElementById("guest-name");
    const coverDateEl = document.getElementById("cover-date");
    if (coverSal) coverSal.textContent = g.salutation || "Trân trọng kính mời";
    if (guestNameEl) guestNameEl.textContent = g.displayName || "Quý khách";
    if (coverDateEl) {
      coverDateEl.textContent = primaryDate
        ? `${primaryDate.dd} · ${primaryDate.mm} · ${primaryDate.year}`
        : "";
    }

    // 2. Hero marquee & half-letter overlapping couple names
    const marqueeBtn = document.getElementById("name-marquee");
    if (marqueeBtn) {
      marqueeBtn.setAttribute(
        "aria-label",
        `Tên cô dâu chú rể ${w.couple?.groom || ""} và ${w.couple?.bride || ""}. Chạm để tạm dừng chữ chạy`,
      );
      marqueeBtn.querySelectorAll(".marquee-group > span").forEach((sp) => {
        sp.textContent = pairUpper;
      });
    }
    const heroTop = document.getElementById("hero-groom-name");
    const heroBottom = document.getElementById("hero-bride-name");
    if (heroTop) heroTop.textContent = groomUpper;
    if (heroBottom) heroBottom.textContent = brideUpper;

    const heroWeekday = document.getElementById("hero-weekday");
    const heroShortDate = document.getElementById("hero-short-date");
    if (primaryDate) {
      if (heroWeekday) heroWeekday.textContent = primaryDate.weekdayVi;
      if (heroShortDate) heroShortDate.textContent = `${primaryDate.dd} / ${primaryDate.mm} / ${primaryDate.yy}`;
    }

    // 3. Names oval section
    const namesHeadline = document.getElementById("names-headline");
    const namesStory = document.getElementById("names-story");
    const ovalGroom = document.getElementById("oval-groom");
    const ovalBride = document.getElementById("oval-bride");
    if (namesHeadline) namesHeadline.textContent = `${(g.salutation || "KÍNH MỜI").toUpperCase()}!`;
    if (namesStory) {
      namesStory.textContent =
        w.story && String(w.story).trim()
          ? String(w.story).trim()
          : `Chúng mình trân trọng kính mời ${g.displayName} đến dự lễ cưới và cùng sẻ chia khoảnh khắc trọng đại.`;
    }
    if (ovalGroom) ovalGroom.textContent = groomUpper;
    if (ovalBride) ovalBride.textContent = brideUpper;

    // 4. Real dynamic Vietnamese month calendar for primary authorized event
    if (primaryDate) {
      const calMonth = document.getElementById("cal-month-num");
      const calDay = document.getElementById("cal-day-num");
      const calYear = document.getElementById("cal-year-num");
      const calGrid = document.getElementById("cal-month-grid");
      const calTime = document.getElementById("cal-time-text");
      if (calMonth) calMonth.textContent = primaryDate.mm;
      if (calDay) calDay.textContent = primaryDate.dd;
      if (calYear) calYear.textContent = String(primaryDate.year);
      if (calGrid) {
        calGrid.setAttribute("aria-label", `Lịch tháng ${primaryDate.month} năm ${primaryDate.year}`);
        renderCalendarGrid(calGrid, primaryDate.year, primaryDate.month, primaryDate.day);
      }
      if (calTime) {
        calTime.textContent = `${primaryDate.weekdayVi} · ${primaryDate.hour}:${primaryDate.minute}`;
      }
    }

    // 5. Venue section — strictly ONLY authorized events in dto.wedding.events, NO guessed venue photos!
    const venueList = document.getElementById("venue-events-list");
    if (venueList) {
      while (venueList.firstChild) venueList.removeChild(venueList.firstChild);
      events.forEach((ev, idx) => {
        const dp = parseVnDateParts(ev.localDatetime);
        const block = document.createElement("div");
        block.className = "venue-event-item";
        if (idx > 0) block.style.marginTop = "28px";

        const titleEl = document.createElement("h3");
        titleEl.textContent = ev.title ? `${ev.title} — ${ev.venue}` : ev.venue;
        block.appendChild(titleEl);

        const addrEl = document.createElement("p");
        const timeStr = dp ? `${dp.hour}:${dp.minute}, ${dp.dd}/${dp.mm}/${dp.year}` : "";
        addrEl.textContent = [ev.address, timeStr].filter(Boolean).join(" · ");
        block.appendChild(addrEl);

        const mapsHref = buildSafeGoogleMapsDirectionsUrl(ev.mapsUrl, ev.venue, ev.address);
        if (mapsHref) {
          const link = document.createElement("a");
          link.className = "maps";
          link.href = mapsHref;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "CHỈ ĐƯỜNG";
          block.appendChild(link);
        }

        venueList.appendChild(block);
      });
    }

    // 6. Timeline section — strictly ONLY authorized events
    const timelineList = document.getElementById("timeline-events-list");
    if (timelineList && events.length > 0) {
      while (timelineList.firstChild) timelineList.removeChild(timelineList.firstChild);
      events.forEach((ev, idx) => {
        const dp = parseVnDateParts(ev.localDatetime);
        const li = document.createElement("li");
        li.style.setProperty("--stagger", `${(0.1 + idx * 0.22).toFixed(2)}s`);

        const copy = document.createElement("div");
        copy.className = "timeline-copy";

        const t = document.createElement("time");
        t.textContent = dp ? `${dp.hour}:${dp.minute} · ${dp.dd}/${dp.mm}` : "";
        copy.appendChild(t);

        const b = document.createElement("b");
        b.textContent = String(ev.title || "SỰ KIỆN").toUpperCase();
        copy.appendChild(b);

        const p = document.createElement("p");
        p.textContent = [ev.venue, ev.address].filter(Boolean).join(" — ");
        copy.appendChild(p);

        li.appendChild(copy);
        timelineList.appendChild(li);
      });
    }

    // 7. Wedding-wide images (no venue photo guessing)
    applyWeddingWideImages(w.images);

    // 8. Footer
    const footerCouple = document.getElementById("footer-couple-name");
    const footerDate = document.getElementById("footer-date");
    if (footerCouple) footerCouple.textContent = pairUpper;
    if (footerDate && primaryDate) {
      footerDate.textContent = `${primaryDate.dd}.${primaryDate.mm}.${primaryDate.year}`;
      footerDate.setAttribute("datetime", `${primaryDate.year}-${primaryDate.mm}-${primaryDate.dd}`);
    }

    // 9. Explicit user-triggered /open tracking ONLY when guest clicks "MỞ THIỆP"
    let openRecorded = false;
    const openBtn = document.getElementById("open-button");
    openBtn?.addEventListener("click", () => {
      if (openRecorded) return;
      openRecorded = true;
      void fetch(`${CORE_API_ORIGIN}/api/v1/public/invitation/open`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      }).catch(() => {});
    });

    // Hide loading curtain cleanly
    const curtain = document.getElementById("live-state-curtain");
    if (curtain) curtain.hidden = true;
  }

  async function boot() {
    const token = extractTokenFromPath(window.location.pathname);
    if (!token) {
      showErrorState(
        "Đường dẫn thiệp không hợp lệ",
        "Vui lòng kiểm tra lại liên kết thiệp mời riêng do gia đình hoặc studio gửi.",
        false,
      );
      return;
    }

    try {
      const res = await fetch(`${CORE_API_ORIGIN}/api/v1/public/invitation/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      if (res.status === 404 || res.status === 410) {
        showErrorState(
          "Thiệp mời không còn khả dụng",
          "Đường dẫn thiệp này đã hết hạn sử dụng, bị thu hồi hoặc không tồn tại.",
          false,
        );
        return;
      }

      if (!res.ok) {
        showErrorState(
          "Không thể mở thiệp lúc này",
          "Hệ thống đang tạm bận. Vui lòng thử tải lại sau ít phút.",
          true,
        );
        return;
      }

      const dto = await res.json();
      if (!dto || !dto.wedding || !dto.guest) {
        showErrorState(
          "Thiệp mời không còn khả dụng",
          "Dữ liệu thiệp không hợp lệ hoặc đã ngừng phát hành.",
          false,
        );
        return;
      }

      hydrateInvitation(dto, token);
    } catch {
      showErrorState(
        "Lỗi kết nối mạng",
        "Không thể kết nối tới máy chủ thiệp mời. Vui lòng kiểm tra kết nối và thử lại.",
        true,
      );
    }
  }

  document.getElementById("live-retry-btn")?.addEventListener("click", () => {
    window.location.reload();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => void boot());
  } else {
    void boot();
  }
})();
