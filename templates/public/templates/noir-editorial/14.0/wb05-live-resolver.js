((globalScope) => {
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

  function clampNum(v, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  /**
   * Computes minimum uniform scale so a rotated image completely covers its (boxW x boxH) frame with 0 gaps.
   * Identical geometry formula to Admin Editor (`computeCoverScaleForRotation`).
   */
  function computeCoverScaleForRotation(boxW, boxH, zoom, rotateDeg) {
    const safeZoom = clampNum(zoom, 1, 2);
    const safeRot = clampNum(rotateDeg, -180, 180);
    if (safeRot === 0 || Math.abs(safeRot) === 180) return safeZoom;
    const w = boxW > 0 ? boxW : 300;
    const h = boxH > 0 ? boxH : 400;
    const rad = (Math.abs(safeRot) * Math.PI) / 180;
    const c = Math.abs(Math.cos(rad));
    const s = Math.abs(Math.sin(rad));
    const minCover = Math.max(c + (h / w) * s, c + (w / h) * s);
    return Number((safeZoom * minCover).toFixed(4));
  }

  const ALLOWED_FONT_VARS = {
    condensed: "var(--cond)",
    serif: "var(--serif)",
    sans: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  };

  /**
   * Pure 3-state image slot planner for live WB-05 guest invitations (identical parity with Admin Editor).
   * - Strictly intersects override URLs against `dto.wedding.images` (never renders foreign URLs).
   * - Crop-only override (`mode: "unset"` or `{ posX, posY, zoom }` without url) preserves the slot's
   *   default image AND keeps all sibling gallery slots intact!
   * - Explicit `mode: "cleared"` removes ONLY that slot without affecting sibling slots.
   * - NEVER falls back to demo photos and NEVER guesses venue or dress images.
   */
  function planWb05WeddingImages(images, imageSlotsOverride) {
    const safeUrls = (Array.isArray(images) ? images : [])
      .map((img) =>
        img && typeof img.url === "string" && isSafeHttpsUrl(img.url)
          ? { url: img.url, alt: String(img.alt || "Ảnh cặp đôi"), posX: 50, posY: 50, zoom: 1 }
          : null,
      )
      .filter(Boolean);

    const byUrl = new Map(safeUrls.map((m) => [m.url, m]));
    const slots = imageSlotsOverride && typeof imageSlotsOverride === "object" ? imageSlotsOverride : null;

    const defaults = {
      hero: safeUrls[0] || null,
      arch: safeUrls.length >= 2 ? safeUrls[1] : null,
      "gallery-1": safeUrls.length >= 2 ? safeUrls[0] : null,
      "gallery-2": safeUrls.length >= 2 ? safeUrls[1] : null,
      "gallery-3": safeUrls.length >= 3 ? safeUrls[2] : null,
      "gallery-4": safeUrls.length >= 4 ? safeUrls[3] : null,
    };

    const resolveSlot = (key) => {
      const raw = slots && Object.prototype.hasOwnProperty.call(slots, key) ? slots[key] : null;
      const def = defaults[key];
      const posX = clampNum(raw?.posX ?? 50, 0, 100);
      const posY = clampNum(raw?.posY ?? 50, 0, 100);
      const zoom = clampNum(raw?.zoom ?? 1, 1, 2);
      const rotate = clampNum(raw?.rotate ?? 0, -180, 180);

      if (raw && typeof raw === "object") {
        if (raw.mode === "cleared" || (raw.mode === undefined && raw.url === "")) {
          return null;
        }
        if (raw.mode === "selected" || (typeof raw.url === "string" && raw.url.trim())) {
          const matched = typeof raw.url === "string" ? byUrl.get(raw.url.trim()) : null;
          if (matched) {
            return {
              url: matched.url,
              alt: String((raw.alt && String(raw.alt).trim()) || matched.alt || "Ảnh cặp đôi"),
              posX,
              posY,
              zoom,
              rotate,
            };
          }
          // Foreign/unregistered URL is rejected — fall back safely to default (if any) or null
        }
      }

      if (!def) return null;
      return {
        url: def.url,
        alt: def.alt,
        posX,
        posY,
        zoom,
        rotate,
      };
    };

    const heroImage = resolveSlot("hero");
    const archImage = resolveSlot("arch");
    const albumImages = ["gallery-1", "gallery-2", "gallery-3", "gallery-4"]
      .map((k) => resolveSlot(k))
      .filter(Boolean);

    return {
      heroImage,
      archImage,
      albumImages,
      venueImage: null,
      dressImages: [],
    };
  }

  function applyTextVisualOverrides(vo) {
    if (
      !vo ||
      vo.schemaVersion !== 1 ||
      vo.templateId !== "noir-editorial" ||
      vo.templateVersion !== "14.0" ||
      !vo.textSlots ||
      typeof vo.textSlots !== "object"
    ) {
      return;
    }

    const slotDomMap = {
      "hero.groom": document.getElementById("hero-groom-name"),
      "hero.bride": document.getElementById("hero-bride-name"),
      "names.headline": document.getElementById("names-headline"),
      "names.story": document.getElementById("names-story"),
      "dress.copy": document.getElementById("dress-copy"),
      "footer.copy": document.getElementById("footer-copy"),
    };

    for (const [key, el] of Object.entries(slotDomMap)) {
      const ov = vo.textSlots[key];
      if (!el || !ov || typeof ov !== "object") continue;

      if (
        (key === "names.headline" || key === "dress.copy" || key === "footer.copy") &&
        typeof ov.customText === "string" &&
        ov.customText.trim()
      ) {
        el.textContent = ov.customText.trim();
      }
      if (typeof ov.fontFamily === "string" && ALLOWED_FONT_VARS[ov.fontFamily]) {
        el.style.fontFamily = ALLOWED_FONT_VARS[ov.fontFamily];
      }
      if (typeof ov.color === "string" && /^#[0-9A-Fa-f]{6}$/.test(ov.color)) {
        el.style.color = ov.color;
      }
      if (ov.align === "left" || ov.align === "center" || ov.align === "right") {
        el.style.textAlign = ov.align;
      }
      const scale = ov.fontSizeScale !== undefined ? clampNum(ov.fontSizeScale, 0.75, 1.35) : 1;
      const ox = ov.offsetX !== undefined ? clampNum(ov.offsetX, -24, 24) : 0;
      const oy = ov.offsetY !== undefined ? clampNum(ov.offsetY, -24, 24) : 0;
      if (scale !== 1 || ox !== 0 || oy !== 0) {
        el.style.transform = `translate(${ox}px, ${oy}px) scale(${scale})`;
      }
    }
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

  function applyWeddingWideImages(images, imageSlotsOverride) {
    const plan = planWb05WeddingImages(images, imageSlotsOverride);

    const applyImgCrop = (imgEl, spec, boxEl) => {
      imgEl.style.objectFit = "cover";
      imgEl.style.objectPosition = `${spec.posX}% ${spec.posY}%`;
      const boxW = boxEl?.clientWidth || 300;
      const boxH = boxEl?.clientHeight || 400;
      const effectiveScale = computeCoverScaleForRotation(boxW, boxH, spec.zoom, spec.rotate || 0);
      const parts = [];
      if (effectiveScale !== 1) parts.push(`scale(${effectiveScale})`);
      if (spec.rotate && spec.rotate !== 0) parts.push(`rotate(${spec.rotate}deg)`);
      imgEl.style.transform = parts.join(" ");
    };

    // 1. Hero slot: real wedding-wide image OR keep neutral editorial placeholder (0 demo photos)
    const heroSlot = document.querySelector('[data-photo-slot="hero"]');
    if (heroSlot && plan.heroImage) {
      while (heroSlot.firstChild) heroSlot.removeChild(heroSlot.firstChild);
      const img = document.createElement("img");
      img.src = plan.heroImage.url;
      img.alt = plan.heroImage.alt;
      img.loading = "eager";
      img.decoding = "async";
      heroSlot.appendChild(img);
      applyImgCrop(img, plan.heroImage, heroSlot);
    }

    // 2. Arch section: ONLY show when a real arch image exists; otherwise stay hidden
    const archSection = document.getElementById("arch-section");
    const archSlot = document.querySelector('[data-photo-slot="arch"]');
    if (archSection && archSlot) {
      while (archSlot.firstChild) archSlot.removeChild(archSlot.firstChild);
      if (plan.archImage) {
        archSection.hidden = false;
        const img = document.createElement("img");
        img.src = plan.archImage.url;
        img.alt = plan.archImage.alt;
        img.loading = "lazy";
        img.decoding = "async";
        archSlot.appendChild(img);
        applyImgCrop(img, plan.archImage, archSlot);
      } else {
        archSection.hidden = true;
      }
    }

    // 3. Album section: show when >= 1 real image exists (1 image renders static without carousel; hide ONLY when 0)
    const albumSection = document.getElementById("album-section");
    const albumTrack = document.getElementById("album-track");
    const albumPrev = document.getElementById("album-prev");
    const albumNext = document.getElementById("album-next");
    const albumDots = document.getElementById("album-dots");
    if (albumSection && albumTrack) {
      while (albumTrack.firstChild) albumTrack.removeChild(albumTrack.firstChild);
      if (plan.albumImages.length >= 1) {
        const isSingle = plan.albumImages.length === 1;
        albumSection.classList.toggle("is-single", isSingle);
        if (albumPrev) albumPrev.hidden = isSingle;
        if (albumNext) albumNext.hidden = isSingle;
        if (albumDots) albumDots.hidden = isSingle;
        albumSection.hidden = false;
        plan.albumImages.forEach((item, idx) => {
          const slide = document.createElement("div");
          slide.className = "photo";
          slide.dataset.photoSlot = `album-${idx + 1}`;
          slide.style.setProperty("--stagger", `${(0.16 + idx * 0.16).toFixed(2)}s`);
          const img = document.createElement("img");
          img.src = item.url;
          img.alt = item.alt;
          img.loading = "lazy";
          img.decoding = "async";
          slide.appendChild(img);
          albumTrack.appendChild(slide);
          applyImgCrop(img, item, slide);
        });
      } else {
        albumSection.classList.remove("is-single");
        albumSection.hidden = true;
      }
    }
  }

  function hydrateWb05Invitation(dto, rawToken, coreApiOrigin) {
    const w = dto.wedding;
    const g = dto.guest;
    const events = Array.isArray(w.events) ? w.events : [];
    const primaryEvent = events[0] || null;
    const primaryDate = primaryEvent ? parseVnDateParts(primaryEvent.localDatetime) : null;

    const groomUpper = String(w.couple?.groom || "").trim().toUpperCase();
    const brideUpper = String(w.couple?.bride || "").trim().toUpperCase();
    const pairUpper = `${groomUpper} & ${brideUpper}`;

    const sheet = document.querySelector("main.sheet");
    if (sheet) {
      sheet.dataset.template = "noir-editorial";
      sheet.dataset.version = "14.0";
      sheet.hidden = false;
    }

    document.title = `${w.couple?.groom || ""} & ${w.couple?.bride || ""} — Thiệp Mời`;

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

    const vo =
      w.theme && typeof w.theme === "object" && w.theme.visualOverrides
        ? w.theme.visualOverrides
        : null;
    const matchedImageSlots =
      vo &&
      vo.schemaVersion === 1 &&
      vo.templateId === "noir-editorial" &&
      vo.templateVersion === "14.0"
        ? vo.imageSlots
        : null;

    applyWeddingWideImages(w.images, matchedImageSlots);

    const footerCouple = document.getElementById("footer-couple-name");
    const footerDate = document.getElementById("footer-date");
    if (footerCouple) footerCouple.textContent = pairUpper;
    if (footerDate && primaryDate) {
      footerDate.textContent = `${primaryDate.dd}.${primaryDate.mm}.${primaryDate.year}`;
      footerDate.setAttribute("datetime", `${primaryDate.year}-${primaryDate.mm}-${primaryDate.dd}`);
    }

    applyTextVisualOverrides(vo);

    let openRecorded = false;
    const openBtn = document.getElementById("open-button");
    openBtn?.addEventListener("click", () => {
      if (openRecorded) return;
      openRecorded = true;
      void fetch(`${coreApiOrigin}/api/v1/public/invitation/open`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      }).catch(() => {});
    });

    // Keep internal scroll arrow strictly on /i/<token> (prevent any navigation away from guest URL)
    const scrollArrow = document.querySelector("a.scroll-arrow");
    scrollArrow?.addEventListener("click", (e) => {
      e.preventDefault();
      document.getElementById("names")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  globalScope.hydrateWb05Invitation = hydrateWb05Invitation;
  globalScope.planWb05WeddingImages = planWb05WeddingImages;
  globalScope.computeCoverScaleForRotation = computeCoverScaleForRotation;
})(typeof globalThis !== "undefined" ? globalThis : window);
