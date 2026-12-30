(() => {
  const CORE_API_ORIGIN = "https://wedding-core-preview.wedding-core.workers.dev";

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

  function showState(title, message, allowRetry) {
    const curtain = document.getElementById("live-state-curtain");
    const mount = document.getElementById("template-mount");
    if (mount) mount.innerHTML = "";
    if (!curtain) return;
    curtain.hidden = false;
    curtain.classList.remove("is-loading");
    curtain.classList.add("is-error");
    const tEl = document.getElementById("live-state-title");
    const mEl = document.getElementById("live-state-message");
    const retryBtn = document.getElementById("live-retry-btn");
    if (tEl) tEl.textContent = title;
    if (mEl) mEl.textContent = message;
    if (retryBtn) retryBtn.hidden = !allowRetry;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = false;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load script: ${src}`));
      document.body.appendChild(s);
    });
  }

  async function mountRenderer(renderer, dto, rawToken) {
    const htmlRes = await fetch(renderer.guestHtmlPath, { cache: "no-store" });
    if (!htmlRes.ok) {
      showState(
        "Không thể tải giao diện thiệp",
        "Hệ thống tạm thời không tải được mẫu thiệp. Vui lòng thử lại sau.",
        true,
      );
      return;
    }
    const htmlText = await htmlRes.text();
    const doc = new DOMParser().parseFromString(htmlText, "text/html");

    // Load external template stylesheets (if any) before mounting DOM
    const stylesheets = Array.isArray(renderer.stylesheets) ? renderer.stylesheets : [];
    for (const href of stylesheets) {
      await new Promise((resolve) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        link.onload = () => resolve();
        link.onerror = () => resolve();
        document.head.appendChild(link);
      });
    }

    // Rewrite template-relative ./assets/ URLs to absolute paths instead of injecting <base href>
    // so internal anchors (#names) and inline SVG <use href="#photo-icon"> stay on /i/<token>!
    const assetPrefix = `${renderer.baseHref}assets/`;
    doc.head.querySelectorAll("style").forEach((styleNode) => {
      const cloned = document.importNode(styleNode, true);
      if (cloned.textContent) {
        cloned.textContent = cloned.textContent.replaceAll("./assets/", assetPrefix);
      }
      document.head.appendChild(cloned);
    });

    const mount = document.getElementById("template-mount");
    if (!mount) return;
    mount.innerHTML = "";

    const rewriteRelativeAssets = (root) => {
      root.querySelectorAll("img[src^='./assets/']").forEach((imgEl) => {
        const rawSrc = imgEl.getAttribute("src");
        if (rawSrc) imgEl.setAttribute("src", rawSrc.replace("./assets/", assetPrefix));
      });
      root.querySelectorAll("img[srcset]").forEach((imgEl) => {
        const rawSet = imgEl.getAttribute("srcset");
        if (rawSet && rawSet.includes("./assets/")) {
          imgEl.setAttribute("srcset", rawSet.replaceAll("./assets/", assetPrefix));
        }
      });
    };

    if (renderer.mountMode === "champagne-v18") {
      const inv = doc.body.querySelector("main#invitation");
      const cover = doc.body.querySelector("section#cover");
      const audio = doc.body.querySelector("audio#wedding-music");
      if (!inv || !cover) {
        showState("Không thể hiển thị thiệp", "Cấu trúc mẫu Champagne V18 không hợp lệ.", false);
        return;
      }
      inv.dataset.assetPrefix = assetPrefix;
      rewriteRelativeAssets(inv);
      rewriteRelativeAssets(cover);
      mount.appendChild(document.importNode(inv, true));
      mount.appendChild(document.importNode(cover, true));
      if (audio) mount.appendChild(document.importNode(audio, true));
    } else {
      const svgDefs = doc.body.querySelector("svg[aria-hidden='true']");
      if (svgDefs) mount.appendChild(document.importNode(svgDefs, true));
      const sheet = doc.body.querySelector("main.sheet");
      if (!sheet) {
        showState("Không thể hiển thị thiệp", "Cấu trúc mẫu thiệp không hợp lệ.", false);
        return;
      }
      rewriteRelativeAssets(sheet);
      mount.appendChild(document.importNode(sheet, true));
    }

    // Load template-specific hydrator, hydrate with already-resolved DTO (no duplicate /resolve call),
    // then load template choreography scripts (each template uses its own isolated JS!).
    await loadScript(renderer.resolverScript);
    const hydratorName = renderer.hydratorFn || "hydrateWb05Invitation";
    const hydrator = window[hydratorName];
    if (typeof hydrator !== "function") {
      showState("Không thể hiển thị thiệp", "Bộ nạp dữ liệu mẫu không khả dụng.", false);
      return;
    }
    hydrator(dto, rawToken, CORE_API_ORIGIN);

    for (const scriptSrc of renderer.scripts) {
      await loadScript(scriptSrc);
    }

    const curtain = document.getElementById("live-state-curtain");
    if (curtain) curtain.hidden = true;
  }

  async function boot() {
    const token = extractTokenFromPath(window.location.pathname);
    if (!token) {
      showState(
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
        showState(
          "Thiệp mời không còn khả dụng",
          "Đường dẫn thiệp này đã hết hạn sử dụng, bị thu hồi hoặc không tồn tại.",
          false,
        );
        return;
      }

      if (!res.ok) {
        showState(
          "Không thể mở thiệp lúc này",
          "Hệ thống đang tạm bận. Vui lòng thử tải lại sau ít phút.",
          true,
        );
        return;
      }

      const dto = await res.json();
      if (!dto || !dto.wedding || !dto.guest) {
        showState(
          "Thiệp mời không còn khả dụng",
          "Dữ liệu thiệp không hợp lệ hoặc đã ngừng phát hành.",
          false,
        );
        return;
      }

      const tplId = dto.wedding.template?.id;
      const tplVersion = dto.wedding.template?.version;
      const registryApi = window.WeddingTemplateRendererRegistry;
      const renderer = registryApi?.resolveRendererForSnapshot(tplId, tplVersion) ?? null;

      // Strict fail-closed: NEVER fall back to WB-05 V14 for unsupported templates or unknown versions!
      if (!renderer) {
        showState(
          "Mẫu thiệp chưa được hỗ trợ",
          "Phiên bản mẫu thiệp của đường dẫn này chưa có trình hiển thị tương ứng. Vui lòng liên hệ studio.",
          false,
        );
        return;
      }

      await mountRenderer(renderer, dto, token);
    } catch {
      showState(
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
