/**
 * Champagne Paper V18 (`champagne-paper@18.0`) — Live Guest Data Hydrator.
 *
 * Strictly preserves approved V18 layout, tear-paper one-way choreography, two independent alpha hands,
 * hero-line progressive reveal, grapheme-by-grapheme welcome reveal, and Vietnamese fonts.
 *
 * Security & correctness invariants:
 * - Zero demo couple/venue photos (missing photos hide or render neutral editorial surface).
 * - All text rendered via textContent (zero innerHTML).
 * - Hero copy multi-line rebuilds `<span class="hero-line" style="--line-start:...">` cleanly.
 * - Calendar, date, day-of-week, venue, timeline, Google Maps & countdown strictly sync to invited events + timezone.
 * - Optional per-wedding music: default silent; only attaches authorized Core public media URL; 1-shot ~20s after full tear;
 *   network/autoplay errors NEVER block opening.
 * - `/api/v1/public/invitation/open` fires ONCE only after full tear completes (`#cover` hidden).
 */
(function (globalScope) {
  function isSafeHttpsUrl(raw) {
    if (typeof raw !== "string") return false;
    try {
      const u = new URL(raw);
      return u.protocol === "https:" || u.protocol === "http:";
    } catch {
      return false;
    }
  }

  function buildSafeGoogleMapsDirectionsUrl(mapsUrl, venue, address) {
    if (typeof mapsUrl === "string" && mapsUrl.trim()) {
      try {
        const u = new URL(mapsUrl.trim());
        const host = u.hostname.toLowerCase();
        if (
          u.protocol === "https:" &&
          (host === "maps.google.com" ||
            host === "www.google.com" ||
            host === "google.com" ||
            host === "maps.app.goo.gl" ||
            host === "goo.gl")
        ) {
          return u.toString();
        }
      } catch {}
    }
    const q = [venue, address].filter(Boolean).join(", ").trim();
    if (!q) return null;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}`;
  }

  function clampNum(v, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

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

  const VN_WEEKDAYS = ["CHỦ NHẬT", "THỨ HAI", "THỨ BA", "THỨ TƯ", "THỨ NĂM", "THỨ SÁU", "THỨ BẢY"];

  function parseEventLocalParts(localDatetime, timezone) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(localDatetime || ""));
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = Number(m[6] || "0");
    const pad = (n) => String(n).padStart(2, "0");
    const utcDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    const dow = VN_WEEKDAYS[utcDate.getUTCDay()] || "";

    // Compute exact ISO instant in the event's timezone (defaults to +07:00 for Asia/Ho_Chi_Minh)
    let offsetStr = "+07:00";
    if (typeof timezone === "string" && timezone !== "Asia/Ho_Chi_Minh") {
      try {
        const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: timezone,
          timeZoneName: "shortOffset",
        }).formatToParts(probe);
        const tzName = parts.find((p) => p.type === "timeZoneName")?.value || "";
        const om = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(tzName);
        if (om) {
          offsetStr = `${om[1]}${pad(Number(om[2]))}:${pad(Number(om[3] || "0"))}`;
        }
      } catch {}
    }

    return {
      year,
      month,
      day,
      hour,
      minute,
      dd: pad(day),
      mm: pad(month),
      hhmm: `${pad(hour)}:${pad(minute)}`,
      dow,
      isoWithOffset: `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}${offsetStr}`,
    };
  }

  /**
   * Pure 3-state image slot planner for Champagne Paper V18.
   * - Strictly intersects override URLs against `dto.wedding.images` (never renders foreign URLs).
   * - NEVER falls back to demo couple or venue photos.
   * - `venue.photo` stays null unless explicitly assigned an authorized photo in imageSlots.
   */
  function planChampagneV18Images(images, imageSlotsOverride) {
    const safeUrls = (Array.isArray(images) ? images : [])
      .map((img) =>
        img && typeof img.url === "string" && isSafeHttpsUrl(img.url)
          ? { url: img.url, alt: String(img.alt || "Ảnh cưới"), posX: 50, posY: 50, zoom: 1, rotate: 0 }
          : null,
      )
      .filter(Boolean);

    const byUrl = new Map(safeUrls.map((m) => [m.url, m]));
    const slots = imageSlotsOverride && typeof imageSlotsOverride === "object" ? imageSlotsOverride : null;

    const resolveSlot = (slotKey, fallbackDefault) => {
      const raw = slots && Object.prototype.hasOwnProperty.call(slots, slotKey) ? slots[slotKey] : null;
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
              alt: String((raw.alt && String(raw.alt).trim()) || matched.alt || "Ảnh cưới"),
              posX,
              posY,
              zoom,
              rotate,
            };
          }
        }
      }

      if (!fallbackDefault) return null;
      return {
        url: fallbackDefault.url,
        alt: fallbackDefault.alt,
        posX,
        posY,
        zoom,
        rotate,
      };
    };

    const heroPhoto = resolveSlot("hero.photo", safeUrls[0] || null);
    const venuePhoto = resolveSlot("venue.photo", null);
    const handsPhoto = resolveSlot("hands.photo", null);

    return {
      heroPhoto,
      venuePhoto,
      handsPhoto,
    };
  }

  function applyImageTransform(imgEl, spec, boxEl) {
    imgEl.style.objectFit = "cover";
    imgEl.style.objectPosition = `${spec.posX}% ${spec.posY}%`;
    const boxW = boxEl?.clientWidth || 390;
    const boxH = boxEl?.clientHeight || 520;
    const effectiveScale = computeCoverScaleForRotation(boxW, boxH, spec.zoom, spec.rotate || 0);
    const parts = [];
    if (effectiveScale !== 1) parts.push(`scale(${effectiveScale})`);
    if (spec.rotate && spec.rotate !== 0) parts.push(`rotate(${spec.rotate}deg)`);
    imgEl.style.transform = parts.join(" ");
  }

  function renderHeroCopyLines(el, text) {
    if (!el) return;
    const lines = String(text || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const frag = document.createDocumentFragment();
    lines.forEach((line, idx) => {
      if (idx > 0) frag.appendChild(document.createElement("br"));
      const span = document.createElement("span");
      span.className = "hero-line";
      span.style.setProperty("--line-start", (0.08 + idx * 0.06).toFixed(2));
      span.textContent = line;
      frag.appendChild(span);
    });
    el.replaceChildren(frag);
  }

  function renderCalendarGrid(container, year, month, highlightDay) {
    if (!container) return;
    const frag = document.createDocumentFragment();
    for (const d of ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]) {
      const sp = document.createElement("span");
      sp.textContent = d;
      frag.appendChild(sp);
    }
    const firstUtc = new Date(Date.UTC(year, month - 1, 1));
    const leadingBlanks = (firstUtc.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let i = 0; i < leadingBlanks; i++) {
      frag.appendChild(document.createElement("i"));
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const b = document.createElement("b");
      b.textContent = String(day);
      if (day === highlightDay) {
        b.className = "marked";
        b.setAttribute("aria-label", `${day} tháng ${month}, ngày cưới`);
      }
      frag.appendChild(b);
    }
    container.setAttribute("aria-label", `Lịch tháng ${month} năm ${year}`);
    container.replaceChildren(frag);
  }

  const ALLOWED_FONT_MAP = {
    condensed: 'var(--serif)',
    serif: 'var(--serif)',
    sans: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    script: 'var(--script)',
  };

  function applyTextVisualOverrides(vo) {
    if (
      !vo ||
      vo.schemaVersion !== 1 ||
      vo.templateId !== "champagne-paper" ||
      vo.templateVersion !== "18.0" ||
      !vo.textSlots ||
      typeof vo.textSlots !== "object"
    ) {
      return;
    }

    const slotDomMap = {
      "hero.copy": document.querySelector('[data-edit-slot="hero.copy"]'),
      "couple.groom": document.querySelector('[data-edit-slot="couple.groom"]'),
      "couple.bride": document.querySelector('[data-edit-slot="couple.bride"]'),
      "welcome.copy": document.querySelector('[data-edit-slot="welcome.copy"]'),
      "dress.copy": document.querySelector('[data-edit-slot="dress.copy"]'),
      "footer.copy": document.querySelector('[data-edit-slot="footer.copy"]'),
    };

    for (const [key, el] of Object.entries(slotDomMap)) {
      const ov = vo.textSlots[key];
      if (!el || !ov || typeof ov !== "object") continue;

      if (typeof ov.customText === "string" && ov.customText.trim()) {
        if (key === "hero.copy") {
          renderHeroCopyLines(el, ov.customText.trim());
        } else if (key === "dress.copy" || key === "footer.copy") {
          el.textContent = ov.customText.trim();
        }
      }
      if (typeof ov.fontFamily === "string" && ALLOWED_FONT_MAP[ov.fontFamily]) {
        el.style.fontFamily = ALLOWED_FONT_MAP[ov.fontFamily];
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

  function hydrateChampagneV18Invitation(dto, rawToken, coreApiOrigin) {
    const wedding = dto.wedding || {};
    const guest = dto.guest || {};
    const couple = wedding.couple || {};
    const events = Array.isArray(wedding.events) ? wedding.events : [];
    const theme = wedding.theme && typeof wedding.theme === "object" ? wedding.theme : {};
    const vo = theme.visualOverrides && typeof theme.visualOverrides === "object" ? theme.visualOverrides : null;

    const groomName = String(couple.groom || "").trim() || "Chú rể";
    const brideName = String(couple.bride || "").trim() || "Cô dâu";
    const guestName = String(guest.displayName || "").trim() || "Quý khách";
    const guestSalutation = String(guest.salutation || "").trim() || "Trân trọng kính mời";

    document.title = `Champagne Paper · ${groomName} & ${brideName}`;

    // 1. Cover guest name & salutation
    const guestEl = document.getElementById("guest");
    const mirrorEl = document.querySelector("#cover [data-guest-mirror]");
    document.querySelectorAll("#cover .tear-letter > p").forEach((p) => {
      p.textContent = guestSalutation;
    });
    if (guestEl) guestEl.textContent = guestName;
    if (mirrorEl) mirrorEl.textContent = guestName;

    // 2. Couple names & synced footer signature
    const groomEl = document.querySelector('[data-edit-slot="couple.groom"]');
    const brideEl = document.querySelector('[data-edit-slot="couple.bride"]');
    const signGroomEl = document.querySelector("[data-sign-groom]");
    const signBrideEl = document.querySelector("[data-sign-bride]");
    if (groomEl) groomEl.textContent = groomName;
    if (brideEl) brideEl.textContent = brideName;
    if (signGroomEl) signGroomEl.textContent = groomName;
    if (signBrideEl) signBrideEl.textContent = brideName;

    // 3. Welcome story
    const welcomeEl = document.querySelector('[data-edit-slot="welcome.copy"]');
    if (welcomeEl && typeof wedding.story === "string" && wedding.story.trim()) {
      welcomeEl.textContent = wedding.story.trim();
    }

    // 4. Primary invited event -> dates, calendar, venue, Google Maps, timeline, countdown
    const primaryEvent = events[0] || null;
    const primaryDate = primaryEvent
      ? parseEventLocalParts(primaryEvent.localDatetime, primaryEvent.timezone)
      : null;

    const inv = document.getElementById("invitation");
    if (inv && primaryDate) {
      inv.dataset.countdownIso = primaryDate.isoWithOffset;
    }

    const heroDateEl = document.querySelector(".hero-date");
    const welcomeDateEl = document.querySelector(".welcome .date-sign");
    const footerDateEl = document.querySelector(".footer .date-sign");
    if (primaryDate) {
      if (heroDateEl) heroDateEl.textContent = `${primaryDate.dd} · ${primaryDate.mm} · ${primaryDate.year}`;
      if (welcomeDateEl) {
        welcomeDateEl.textContent = `${primaryDate.dow}, ${primaryDate.dd} THÁNG ${primaryDate.mm}, ${primaryDate.year}`;
      }
      if (footerDateEl) footerDateEl.textContent = `${primaryDate.dd}.${primaryDate.mm}.${primaryDate.year}`;

      const dateNumberEl = document.querySelector(".calendar .date-number");
      if (dateNumberEl) {
        const daySpan = dateNumberEl.querySelector("span:first-child");
        const monthYearDiv = dateNumberEl.querySelector("div");
        if (daySpan) daySpan.textContent = primaryDate.dd;
        if (monthYearDiv) {
          const strong = document.createElement("strong");
          strong.textContent = String(primaryDate.year);
          monthYearDiv.replaceChildren(
            document.createTextNode(`THÁNG ${primaryDate.mm}`),
            document.createElement("br"),
            strong,
          );
        }
      }
      renderCalendarGrid(
        document.querySelector(".calendar .calendar-grid"),
        primaryDate.year,
        primaryDate.month,
        primaryDate.day,
      );
    }

    // Venue section (strictly from guest's invited primary event)
    if (primaryEvent) {
      const venueNameEl = document.querySelector('[data-edit-slot="venue.name"]');
      const venueAddrEl = document.querySelector('[data-edit-slot="venue.address"]');
      const mapsLinkEl = document.querySelector(".venue-copy a.outline");
      if (venueNameEl) venueNameEl.textContent = primaryEvent.venue || "";
      if (venueAddrEl) {
        const line1 = String(primaryEvent.address || "").trim();
        const line2 = primaryDate
          ? `${primaryDate.hhmm} · ${primaryDate.dd}.${primaryDate.mm}.${primaryDate.year}`
          : "";
        const frag = document.createDocumentFragment();
        if (line1) frag.appendChild(document.createTextNode(line1));
        if (line1 && line2) frag.appendChild(document.createElement("br"));
        if (line2) frag.appendChild(document.createTextNode(line2));
        venueAddrEl.replaceChildren(frag);
      }
      if (mapsLinkEl) {
        const href = buildSafeGoogleMapsDirectionsUrl(
          primaryEvent.mapsUrl,
          primaryEvent.venue,
          primaryEvent.address,
        );
        if (href) {
          mapsLinkEl.setAttribute("href", href);
          mapsLinkEl.hidden = false;
        } else {
          mapsLinkEl.hidden = true;
        }
      }
    }

    // Schedule timeline: render ALL invited events (supports single or multi-event guests cleanly!)
    const timelineEl = document.querySelector(".schedule .timeline");
    if (timelineEl && events.length > 0) {
      const frag = document.createDocumentFragment();
      for (const ev of events) {
        const d = parseEventLocalParts(ev.localDatetime, ev.timezone);
        const row = document.createElement("div");
        const timeEl = document.createElement("time");
        timeEl.textContent = d ? d.hhmm : "--:--";
        const p = document.createElement("p");
        const strong = document.createElement("strong");
        strong.textContent = ev.title || "Lễ cưới";
        const span = document.createElement("span");
        span.textContent = [
          ev.venue,
          d ? `${d.dd}.${d.mm}.${d.year}` : "",
        ]
          .filter(Boolean)
          .join(" · ");
        p.appendChild(strong);
        p.appendChild(span);
        row.appendChild(timeEl);
        row.appendChild(p);
        frag.appendChild(row);
      }
      timelineEl.replaceChildren(frag);
    }

    // 5. Images (ZERO demo couple/venue photos!)
    const imgPlan = planChampagneV18Images(wedding.images, vo?.imageSlots);
    const heroImg = document.querySelector('[data-edit-slot="hero.photo"]');
    const coverPhoto = document.querySelector("#cover img.cover-photo");
    if (heroImg) {
      heroImg.removeAttribute("srcset");
      if (imgPlan.heroPhoto) {
        heroImg.src = imgPlan.heroPhoto.url;
        heroImg.alt = imgPlan.heroPhoto.alt;
        heroImg.hidden = false;
        applyImageTransform(heroImg, imgPlan.heroPhoto, heroImg.parentElement);
        if (coverPhoto) {
          coverPhoto.src = imgPlan.heroPhoto.url;
          coverPhoto.hidden = false;
        }
      } else {
        heroImg.removeAttribute("src");
        heroImg.hidden = true;
        if (coverPhoto) {
          coverPhoto.removeAttribute("src");
          coverPhoto.hidden = true;
        }
      }
    }

    const venueImg = document.querySelector('[data-edit-slot="venue.photo"]');
    if (venueImg) {
      venueImg.removeAttribute("srcset");
      if (imgPlan.venuePhoto) {
        venueImg.src = imgPlan.venuePhoto.url;
        venueImg.alt = imgPlan.venuePhoto.alt;
        venueImg.hidden = false;
        applyImageTransform(venueImg, imgPlan.venuePhoto, venueImg.parentElement);
      } else {
        venueImg.removeAttribute("src");
        venueImg.hidden = true;
      }
    }

    // 6. Text visual overrides (font, color, scale, offset, hero.copy lines, dress/footer copy)
    applyTextVisualOverrides(vo);

    // 7. Optional per-wedding authorized music (default silent; 1-shot ~20s after full tear; errors never block!)
    const musicEl = document.getElementById("wedding-music");
    const optMusic = theme.optionalMusic && typeof theme.optionalMusic === "object" ? theme.optionalMusic : null;
    if (musicEl) {
      musicEl.removeAttribute("src");
      if (
        optMusic &&
        optMusic.enabled === true &&
        typeof optMusic.url === "string" &&
        isSafeHttpsUrl(optMusic.url) &&
        optMusic.url.includes("/api/v1/public/media/")
      ) {
        musicEl.setAttribute("src", optMusic.url);
        musicEl.dataset.maxDuration = String(clampNum(optMusic.durationSeconds ?? 20, 5, 25));
      }
    }

    // 8. Record /open ONCE only after full tear completes (#cover becomes hidden)
    const coverEl = document.getElementById("cover");
    let openRecorded = false;
    const recordOpenOnce = () => {
      if (openRecorded || !coverEl || !coverEl.hidden) return;
      openRecorded = true;
      void fetch(`${coreApiOrigin}/api/v1/public/invitation/open`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      }).catch(() => {});
    };
    if (coverEl && "MutationObserver" in window) {
      const mo = new MutationObserver(() => {
        if (coverEl.hidden) {
          recordOpenOnce();
          mo.disconnect();
        }
      });
      mo.observe(coverEl, { attributes: true, attributeFilter: ["hidden"] });
    }
  }

  globalScope.hydrateChampagneV18Invitation = hydrateChampagneV18Invitation;
  globalScope.planChampagneV18Images = planChampagneV18Images;
})(typeof globalThis !== "undefined" ? globalThis : window);
