(function () {
  "use strict";

  const CATEGORY_META = {
    pothole: { label: "Yol Çukuru", symbol: "!", color: "#E05A5A" },
    transit: { label: "Tramvay / Ulaşım", symbol: "T", color: "#F2994A" },
    lighting: { label: "Aydınlatma", symbol: "L", color: "#E5B80B" },
    infra: { label: "Altyapı", symbol: "+", color: "#17B897" }
  };

  const STALE_INSTANT_HOURS = 4;
  const RESOLVE_THRESHOLD = 2;
  const FLAG_HIDE_THRESHOLD = 3;
  const DUPLICATE_RADIUS_M = 300;
  const STORAGE_REPORTS_KEY = "sehrin_sesi_demo_reports_v1";
  const STORAGE_VOTES_KEY = "sehrin_sesi_demo_votes_v1";
  const STORAGE_TOKEN_KEY = "sehrin_sesi_client_token";

  const RE_TCKN = /\b[1-9]\d{10}\b/;
  const RE_PHONE = /(?:\+90[\s\-]?)?\b0?5\d{2}[\s\-]?\d{3}[\s\-]?\d{2}[\s\-]?\d{2}\b/;
  const RE_EMAIL = /\S+@\S+\.\S+/;

  const rtf =
    typeof Intl !== "undefined" && Intl.RelativeTimeFormat
      ? new Intl.RelativeTimeFormat("tr-TR", { numeric: "auto" })
      : null;

  const state = {
    mode: "demo",
    reports: [],
    selectedCategory: "all",
    searchQuery: "",
    showResolved: true,
    sortBy: "support",
    activeReportId: null,
    pickingLocation: false,
    pickedMarker: null,
    photoData: null,
    duplicateId: null,
    map: null,
    markersLayer: null,
    toastTimer: null,
    clientToken: getOrCreateClientToken()
  };

  const dom = {};

  function $(id) {
    return document.getElementById(id);
  }

  function cacheDom() {
    dom.workspace = $("workspace");
    dom.regionNav = $("regionNav");
    dom.refreshBtn = $("refreshBtn");
    dom.modeBadge = $("modeBadge");
    dom.openCreateBtn = $("openCreateBtn");
    dom.categoryFilters = $("categoryFilters");
    dom.searchInput = $("searchInput");
    dom.showResolvedToggle = $("showResolvedToggle");
    dom.pickBanner = $("pickBanner");
    dom.cancelPickBtn = $("cancelPickBtn");
    dom.mapEl = $("map");
    dom.mapFallback = $("mapFallback");
    dom.tabFeed = $("tabFeed");
    dom.tabStats = $("tabStats");
    dom.feedPanel = $("feedPanel");
    dom.statsPanel = $("statsPanel");
    dom.visibleCount = $("visibleCount");
    dom.sortSelect = $("sortSelect");
    dom.reportList = $("reportList");
    dom.kpiSupports = $("kpiSupports");
    dom.kpiOpen = $("kpiOpen");
    dom.kpiResolved = $("kpiResolved");
    dom.categoryBars = $("categoryBars");
    dom.neighborhoodList = $("neighborhoodList");
    dom.exportCsvBtn = $("exportCsvBtn");
    dom.exportJsonBtn = $("exportJsonBtn");
    dom.detailDialog = $("detailDialog");
    dom.detailBadges = $("detailBadges");
    dom.detailTitle = $("detailTitle");
    dom.detailLocation = $("detailLocation");
    dom.detailPhotoWrap = $("detailPhotoWrap");
    dom.detailPhoto = $("detailPhoto");
    dom.detailDescription = $("detailDescription");
    dom.detailTimes = $("detailTimes");
    dom.detailStaleNote = $("detailStaleNote");
    dom.supportBtn = $("supportBtn");
    dom.resolveBtn = $("resolveBtn");
    dom.moderationDetails = $("moderationDetails");
    dom.flagReasonSelect = $("flagReasonSelect");
    dom.flagSubmitBtn = $("flagSubmitBtn");
    dom.flagStatusText = $("flagStatusText");
    dom.createDialog = $("createDialog");
    dom.createForm = $("createForm");
    dom.pickMapBtn = $("pickMapBtn");
    dom.useGpsBtn = $("useGpsBtn");
    dom.coordsPreview = $("coordsPreview");
    dom.latInput = $("latInput");
    dom.lngInput = $("lngInput");
    dom.neighborhoodInput = $("neighborhoodInput");
    dom.duplicateCallout = $("duplicateCallout");
    dom.duplicateText = $("duplicateText");
    dom.openDuplicateBtn = $("openDuplicateBtn");
    dom.titleInput = $("titleInput");
    dom.titleCount = $("titleCount");
    dom.descInput = $("descInput");
    dom.descCount = $("descCount");
    dom.photoInput = $("photoInput");
    dom.photoPreviewWrap = $("photoPreviewWrap");
    dom.photoPreview = $("photoPreview");
    dom.removePhotoBtn = $("removePhotoBtn");
    dom.formError = $("formError");
    dom.toast = $("toast");
  }

  function getOrCreateClientToken() {
    try {
      let token = localStorage.getItem(STORAGE_TOKEN_KEY);
      if (!token) {
        if (window.crypto && window.crypto.randomUUID) {
          token = window.crypto.randomUUID();
        } else {
          token = "t_" + Date.now() + "_" + Math.random().toString(36).slice(2, 12);
        }
        localStorage.setItem(STORAGE_TOKEN_KEY, token);
      }
      return token;
    } catch (_) {
      return "ephemeral_" + Date.now();
    }
  }

  function containsPII(text) {
    return RE_TCKN.test(text) || RE_PHONE.test(text) || RE_EMAIL.test(text);
  }

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function guessNeighborhood(lat, lng) {
    const zones = window.SEHRIN_SESI_ZONES || [];
    let best = null;
    let bestDist = Infinity;
    for (const z of zones) {
      const d = haversineMeters(lat, lng, z.lat, z.lng);
      if (d < bestDist) {
        bestDist = d;
        best = z;
      }
    }
    return best && bestDist < 12000 ? best.name : "Konya · Seçilen Nokta";
  }

  function formatRelative(iso) {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return "";
    const diffSec = Math.round((ms - Date.now()) / 1000);
    const abs = Math.abs(diffSec);
    if (abs < 60) return "az önce";
    if (rtf) {
      if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
      if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
      return rtf.format(Math.round(diffSec / 86400), "day");
    }
    if (abs < 3600) return `${Math.round(abs / 60)} dk önce`;
    if (abs < 86400) return `${Math.round(abs / 3600)} sa önce`;
    return `${Math.round(abs / 86400)} gün önce`;
  }

  function formatWaitingText(report) {
    if (report.status === "resolved") return "Çözüldü";
    if (report.is_stale) return "Güncelliğini yitirmiş olabilir";
    const hours = Number(report.age_hours || 0);
    if (hours >= 24) {
      return `${Math.floor(hours / 24)} gündür çözüm bekliyor`;
    }
    if (hours >= 1) {
      return `${Math.floor(hours)} saattir açık`;
    }
    return `${Math.max(1, Math.round(hours * 60))} dakikadır açık`;
  }

  function formatExactTime(iso) {
    try {
      return new Intl.DateTimeFormat("tr-TR", {
        dateStyle: "short",
        timeStyle: "short"
      }).format(new Date(iso));
    } catch (_) {
      return iso;
    }
  }

  function computeLocalMeta(raw, votes) {
    const now = Date.now();
    const createdMs = Date.parse(raw.created_at) || now;
    const confirmedMs = Date.parse(raw.last_confirmed_at) || createdMs;
    const ageHours = Math.max(0, (now - createdMs) / 3600000);
    const confirmedAgeHours = Math.max(0, (now - confirmedMs) / 3600000);
    const isStale =
      raw.status === "open" &&
      raw.lifecycle === "instant" &&
      confirmedAgeHours > STALE_INSTANT_HOURS;
    return {
      ...raw,
      age_hours: Number(ageHours.toFixed(2)),
      is_stale: isStale,
      viewer_supported: votes.supported.includes(raw.id),
      viewer_resolved: votes.resolved.includes(raw.id),
      viewer_flagged: votes.flagged.includes(raw.id)
    };
  }

  function showToast(msg) {
    clearTimeout(state.toastTimer);
    dom.toast.textContent = msg;
    dom.toast.hidden = false;
    state.toastTimer = setTimeout(() => {
      dom.toast.hidden = true;
    }, 3200);
  }

  /* -------------------------------------------------------------------------
   * Dual-Mode Data Service (Python/SQLite REST API veya GitHub Pages LocalStorage)
   * ------------------------------------------------------------------------- */
  function loadDemoVotes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_VOTES_KEY) || "{}");
      return {
        supported: Array.isArray(parsed.supported) ? parsed.supported : [],
        resolved: Array.isArray(parsed.resolved) ? parsed.resolved : [],
        flagged: Array.isArray(parsed.flagged) ? parsed.flagged : []
      };
    } catch (_) {
      return { supported: [], resolved: [], flagged: [] };
    }
  }

  function saveDemoVotes(votes) {
    try {
      localStorage.setItem(STORAGE_VOTES_KEY, JSON.stringify(votes));
    } catch (_) {}
  }

  function loadDemoReports() {
    try {
      const raw = localStorage.getItem(STORAGE_REPORTS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    const seeded = window.SEHRIN_SESI_SEED();
    saveDemoReports(seeded);
    return seeded;
  }

  function saveDemoReports(rows) {
    try {
      localStorage.setItem(STORAGE_REPORTS_KEY, JSON.stringify(rows));
    } catch (_) {}
  }

  async function getVoterHash() {
    const raw = `sehrin-sesi::${state.clientToken}`;
    if (window.crypto && window.crypto.subtle) {
      try {
        const bytes = new TextEncoder().encode(raw);
        const digest = await window.crypto.subtle.digest("SHA-256", bytes);
        return Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      } catch (_) {}
    }
    return `fallback_${state.clientToken}`.replace(/[^a-zA-Z0-9_-]/g, "").padEnd(32, "0").slice(0, 64);
  }

  function getSupabaseConfig() {
    const cfg = window.SEHRIN_SESI_CONFIG || {};
    const url = String(cfg.SUPABASE_URL || "")
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/rest\/v1$/i, "");
    const key = String(cfg.SUPABASE_ANON_KEY || "").trim();
    if (!url || !key) return null;
    return { url, key };
  }

  async function supabaseRpc(fnName, params) {
    const cfg = getSupabaseConfig();
    if (!cfg) throw new Error("Supabase yapılandırması eksik.");
    const res = await fetch(`${cfg.url}/rest/v1/rpc/${fnName}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: cfg.key,
        Authorization: `Bearer ${cfg.key}`
      },
      body: JSON.stringify(params || {})
    });
    let data = null;
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      const msg = (data && (data.message || data.error || data.hint)) || "Bulut veritabanı isteği başarısız.";
      throw new Error(msg);
    }
    return data;
  }

  const DataService = {
    async detectBackend() {
      if (getSupabaseConfig()) {
        try {
          const voterHash = await getVoterHash();
          const data = await supabaseRpc("list_public_reports", { p_voter_hash: voterHash });
          if (Array.isArray(data)) {
            state.mode = "cloud";
            state.initialCloudRows = data;
            return;
          }
        } catch (_) {
          // Bulut erişilemiyorsa yerel API veya demo moduna düş
        }
      }
      if (location.protocol === "file:") {
        state.mode = "demo";
        return;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1400);
      try {
        const res = await fetch("/api/health", { signal: ctrl.signal });
        if (res.ok) {
          const data = await res.json();
          if (data && data.status === "ok") {
            state.mode = "live";
            return;
          }
        }
      } catch (_) {
        // Standalone / GitHub Pages demo mode
      } finally {
        clearTimeout(timer);
      }
      state.mode = "demo";
    },

    async listReports() {
      if (state.mode === "cloud") {
        if (state.initialCloudRows) {
          const rows = state.initialCloudRows;
          state.initialCloudRows = null;
          return rows;
        }
        const voterHash = await getVoterHash();
        const data = await supabaseRpc("list_public_reports", { p_voter_hash: voterHash });
        return Array.isArray(data) ? data : [];
      }
      if (state.mode === "live") {
        const res = await fetch("/api/reports", {
          headers: { "X-Client-Token": state.clientToken }
        });
        if (!res.ok) throw new Error("Bildirimler alınamadı.");
        const data = await res.json();
        return data.reports || [];
      }
      const votes = loadDemoVotes();
      return loadDemoReports()
        .filter((r) => r.status !== "flagged")
        .map((r) => computeLocalMeta(r, votes));
    },

    async createReport(payload) {
      if (state.mode === "cloud") {
        const voterHash = await getVoterHash();
        return supabaseRpc("create_public_report", {
          p_title: payload.title,
          p_description: payload.description,
          p_category: payload.category,
          p_lifecycle: payload.lifecycle,
          p_neighborhood: payload.neighborhood,
          p_lat: payload.lat,
          p_lng: payload.lng,
          p_photo_data: payload.photo_data || null,
          p_voter_hash: voterHash
        });
      }
      if (state.mode === "live") {
        const res = await fetch("/api/reports", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Client-Token": state.clientToken
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Kayıt oluşturulamadı.");
        return data;
      }
      const rows = loadDemoReports();
      const votes = loadDemoVotes();
      const nextId = rows.reduce((m, r) => Math.max(m, r.id), 0) + 1;
      const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
      const created = {
        id: nextId,
        ...payload,
        status: "open",
        support_count: 1,
        resolve_votes: 0,
        flag_count: 0,
        created_at: nowIso,
        last_confirmed_at: nowIso
      };
      rows.unshift(created);
      votes.supported.push(nextId);
      saveDemoReports(rows);
      saveDemoVotes(votes);
      return computeLocalMeta(created, votes);
    },

    async toggleSupport(id) {
      if (state.mode === "cloud") {
        const voterHash = await getVoterHash();
        return supabaseRpc("toggle_report_support", {
          p_report_id: id,
          p_voter_hash: voterHash
        });
      }
      if (state.mode === "live") {
        const res = await fetch(`/api/reports/${id}/support`, {
          method: "POST",
          headers: { "X-Client-Token": state.clientToken }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "İşlem başarısız.");
        return data;
      }
      const rows = loadDemoReports();
      const votes = loadDemoVotes();
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("Bildirim bulunamadı.");
      const idx = votes.supported.indexOf(id);
      if (idx >= 0) {
        votes.supported.splice(idx, 1);
        row.support_count = Math.max(1, row.support_count - 1);
      } else {
        votes.supported.push(id);
        row.support_count += 1;
        row.last_confirmed_at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
      }
      saveDemoReports(rows);
      saveDemoVotes(votes);
      return computeLocalMeta(row, votes);
    },

    async voteResolve(id) {
      if (state.mode === "cloud") {
        const voterHash = await getVoterHash();
        return supabaseRpc("vote_report_resolve", {
          p_report_id: id,
          p_voter_hash: voterHash
        });
      }
      if (state.mode === "live") {
        const res = await fetch(`/api/reports/${id}/resolve`, {
          method: "POST",
          headers: { "X-Client-Token": state.clientToken }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "İşlem başarısız.");
        return data;
      }
      const rows = loadDemoReports();
      const votes = loadDemoVotes();
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("Bildirim bulunamadı.");
      if (!votes.resolved.includes(id)) {
        votes.resolved.push(id);
        row.resolve_votes += 1;
        row.last_confirmed_at = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
        if (row.resolve_votes >= RESOLVE_THRESHOLD) {
          row.status = "resolved";
        }
        saveDemoReports(rows);
        saveDemoVotes(votes);
      }
      return computeLocalMeta(row, votes);
    },

    async submitFlag(id, reason) {
      if (state.mode === "cloud") {
        const voterHash = await getVoterHash();
        return supabaseRpc("submit_report_flag", {
          p_report_id: id,
          p_voter_hash: voterHash,
          p_reason: reason
        });
      }
      if (state.mode === "live") {
        const res = await fetch(`/api/reports/${id}/flag`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Client-Token": state.clientToken
          },
          body: JSON.stringify({ reason })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Rapor gönderilemedi.");
        return data;
      }
      const rows = loadDemoReports();
      const votes = loadDemoVotes();
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error("Bildirim bulunamadı.");
      if (!votes.flagged.includes(id)) {
        votes.flagged.push(id);
        row.flag_count += 1;
        if (row.flag_count >= FLAG_HIDE_THRESHOLD) {
          row.status = "flagged";
        }
        saveDemoReports(rows);
        saveDemoVotes(votes);
      }
      return computeLocalMeta(row, votes);
    }
  };

  /* -------------------------------------------------------------------------
   * Map Setup (OpenStreetMap + Leaflet)
   * ------------------------------------------------------------------------- */
  function initMap() {
    if (typeof window.L === "undefined") {
      dom.mapFallback.hidden = false;
      return;
    }
    const map = window.L.map(dom.mapEl, {
      zoomControl: false
    }).setView([37.942, 32.502], 12);

    window.L.control.zoom({ position: "bottomright" }).addTo(map);

    const tileLayer = window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> katkıcıları'
    });
    tileLayer.on("tileerror", () => {
      if (!map._tileErrorShown) {
        map._tileErrorShown = true;
        dom.mapFallback.hidden = false;
      }
    });
    tileLayer.on("tileload", () => {
      dom.mapFallback.hidden = true;
    });
    tileLayer.addTo(map);

    state.map = map;
    state.markersLayer = window.L.layerGroup().addTo(map);

    map.on("click", (evt) => {
      if (!state.pickingLocation) return;
      applyPickedCoords(evt.latlng.lat, evt.latlng.lng);
      stopLocationPicking();
      if (!dom.createDialog.open) {
        dom.createDialog.showModal();
      }
    });
  }

  function renderRegionNav() {
    dom.regionNav.textContent = "";
    const regions = window.SEHRIN_SESI_REGIONS || [];
    regions.forEach((reg, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "region-chip" + (idx === 0 ? " active" : "");
      btn.textContent = reg.label;
      btn.addEventListener("click", () => {
        dom.regionNav.querySelectorAll(".region-chip").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        if (state.map) {
          state.map.flyTo(reg.center, reg.zoom, { duration: 0.7 });
        }
        setMobileView("map");
      });
      dom.regionNav.appendChild(btn);
    });
  }

  function updateModeBadge() {
    if (state.mode === "cloud") {
      dom.modeBadge.textContent = "● Canlı Bulut (Supabase)";
      dom.modeBadge.className = "mode-badge live";
      dom.modeBadge.title = "Herkesin aynı haritayı gördüğü ortak Supabase bulut veritabanı bağlı.";
    } else if (state.mode === "live") {
      dom.modeBadge.textContent = "● Canlı Sunucu (SQLite)";
      dom.modeBadge.className = "mode-badge live";
      dom.modeBadge.title = "Ortak Python/SQLite sunucusu bağlı.";
    } else {
      dom.modeBadge.textContent = "● Tarayıcı Demo Modu";
      dom.modeBadge.className = "mode-badge demo";
      dom.modeBadge.title = "Ortak veritabanı bağlı değil; veriler bu tarayıcıda saklanır.";
    }
  }

  /* -------------------------------------------------------------------------
   * Filtering & Rendering
   * ------------------------------------------------------------------------- */
  function getFilteredReports() {
    const q = state.searchQuery.trim().toLocaleLowerCase("tr-TR");
    const list = state.reports.filter((r) => {
      if (r.status === "flagged") return false;
      if (!state.showResolved && r.status === "resolved") return false;
      if (state.selectedCategory !== "all" && r.category !== state.selectedCategory) return false;
      if (q) {
        const hay = `${r.title} ${r.description} ${r.neighborhood}`.toLocaleLowerCase("tr-TR");
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.sortBy === "newest") {
      list.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    } else if (state.sortBy === "oldest_open") {
      list.sort((a, b) => {
        if (a.status !== b.status) return a.status === "open" ? -1 : 1;
        return Date.parse(a.created_at) - Date.parse(b.created_at);
      });
    } else {
      list.sort((a, b) => {
        if (a.status !== b.status) return a.status === "open" ? -1 : 1;
        if (b.support_count !== a.support_count) return b.support_count - a.support_count;
        return Date.parse(b.created_at) - Date.parse(a.created_at);
      });
    }
    return list;
  }

  function renderMarkers(reports) {
    if (!state.map || !state.markersLayer) return;
    state.markersLayer.clearLayers();
    for (const r of reports) {
      const meta = CATEGORY_META[r.category] || CATEGORY_META.infra;
      const classes = ["ss-pin", `cat-${r.category}`];
      if (r.status === "resolved") classes.push("is-resolved");
      else if (r.is_stale) classes.push("is-stale");
      else if (r.support_count >= 15) classes.push("is-hot");

      const wrap = document.createElement("div");
      wrap.className = classes.join(" ");
      wrap.style.color = r.category === "lighting" && r.status !== "resolved" ? "#2D2200" : "#FFFFFF";
      wrap.textContent = r.status === "resolved" ? "✓" : meta.symbol;
      wrap.setAttribute("aria-label", `${r.title} (${r.support_count} destek)`);

      if (r.support_count > 1) {
        const badge = document.createElement("span");
        badge.className = "ss-pin-badge";
        badge.textContent = String(r.support_count);
        wrap.appendChild(badge);
      }

      const icon = window.L.divIcon({
        className: "ss-marker-wrap",
        html: wrap.outerHTML,
        iconSize: [34, 34],
        iconAnchor: [17, 17]
      });

      const marker = window.L.marker([r.lat, r.lng], { icon });
      marker.on("click", () => {
        if (state.pickingLocation) return;
        openDetailDialog(r.id);
      });
      marker.addTo(state.markersLayer);
    }
  }

  function createChip(text, cls) {
    const span = document.createElement("span");
    span.className = `chip ${cls}`;
    span.textContent = text;
    return span;
  }

  function renderFeed(reports) {
    dom.visibleCount.textContent = String(reports.length);
    dom.reportList.textContent = "";

    if (reports.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Bu filtrelerle eşleşen bildirim bulunamadı. Haritadan yeni bildirim ekleyebilirsiniz.";
      dom.reportList.appendChild(empty);
      return;
    }

    for (const r of reports) {
      const meta = CATEGORY_META[r.category] || CATEGORY_META.infra;
      const card = document.createElement("button");
      card.type = "button";
      card.className = `report-card cat-${r.category}` + (r.status === "resolved" ? " is-resolved" : "");

      const top = document.createElement("div");
      top.className = "card-top";

      const chipRow = document.createElement("div");
      chipRow.className = "chip-row";
      chipRow.appendChild(createChip(meta.label, `chip-${r.category}`));
      if (r.status === "resolved") {
        chipRow.appendChild(createChip("✓ Çözüldü", "chip-resolved"));
      } else if (r.is_stale) {
        chipRow.appendChild(createChip("⏱ Güncel olmayabilir", "chip-stale"));
      } else if (r.lifecycle === "instant") {
        chipRow.appendChild(createChip("⚡ Anlık", "chip-instant"));
      } else {
        chipRow.appendChild(createChip("Kalıcı", "chip-persistent"));
      }

      const sup = document.createElement("span");
      sup.className = "support-pill" + (r.viewer_supported ? " supported" : "");
      sup.textContent = `👍 ${r.support_count}`;

      top.appendChild(chipRow);
      top.appendChild(sup);

      const title = document.createElement("h3");
      title.className = "card-title";
      title.textContent = r.title;

      const desc = document.createElement("p");
      desc.className = "card-desc";
      desc.textContent = r.description;

      const footer = document.createElement("div");
      footer.className = "card-footer";
      const nb = document.createElement("span");
      nb.textContent = r.neighborhood;
      const wait = document.createElement("span");
      wait.textContent = formatWaitingText(r);
      footer.appendChild(nb);
      footer.appendChild(wait);

      card.appendChild(top);
      card.appendChild(title);
      card.appendChild(desc);
      card.appendChild(footer);

      card.addEventListener("click", () => {
        if (state.map) {
          state.map.flyTo([r.lat, r.lng], Math.max(state.map.getZoom(), 15), { duration: 0.6 });
        }
        openDetailDialog(r.id);
      });

      dom.reportList.appendChild(card);
    }
  }

  function renderStats() {
    const visible = state.reports.filter((r) => r.status !== "flagged");
    const totalSupports = visible.reduce((sum, r) => sum + r.support_count, 0);
    const openCount = visible.filter((r) => r.status === "open").length;
    const resolvedCount = visible.filter((r) => r.status === "resolved").length;

    dom.kpiSupports.textContent = String(totalSupports);
    dom.kpiOpen.textContent = String(openCount);
    dom.kpiResolved.textContent = String(resolvedCount);

    // Kategori çubukları
    const catTotals = { pothole: 0, transit: 0, lighting: 0, infra: 0 };
    const catCounts = { pothole: 0, transit: 0, lighting: 0, infra: 0 };
    for (const r of visible) {
      if (catTotals[r.category] !== undefined) {
        catTotals[r.category] += r.support_count;
        catCounts[r.category] += 1;
      }
    }
    const maxCat = Math.max(1, ...Object.values(catTotals));
    dom.categoryBars.textContent = "";
    for (const key of ["transit", "pothole", "infra", "lighting"]) {
      const meta = CATEGORY_META[key];
      const row = document.createElement("div");
      const head = document.createElement("div");
      head.className = "bar-row-head";
      const lbl = document.createElement("span");
      lbl.textContent = `${meta.label} (${catCounts[key]} kayıt)`;
      const val = document.createElement("span");
      val.textContent = `${catTotals[key]} destek`;
      head.appendChild(lbl);
      head.appendChild(val);

      const track = document.createElement("div");
      track.className = "bar-track";
      const fill = document.createElement("div");
      fill.className = `bar-fill cat-${key}`;
      fill.style.width = `${Math.round((catTotals[key] / maxCat) * 100)}%`;
      track.appendChild(fill);

      row.appendChild(head);
      row.appendChild(track);
      dom.categoryBars.appendChild(row);
    }

    // Mahalle yoğunluğu
    const byNb = new Map();
    for (const r of visible) {
      const entry = byNb.get(r.neighborhood) || { name: r.neighborhood, count: 0, supports: 0 };
      entry.count += 1;
      entry.supports += r.support_count;
      byNb.set(r.neighborhood, entry);
    }
    const sortedNb = Array.from(byNb.values()).sort((a, b) => b.supports - a.supports);
    dom.neighborhoodList.textContent = "";
    for (const nb of sortedNb) {
      const item = document.createElement("div");
      item.className = "nb-row";
      const name = document.createElement("span");
      name.className = "nb-name";
      name.textContent = nb.name;
      const meta = document.createElement("span");
      meta.className = "nb-meta";
      meta.textContent = `${nb.count} bildirim · ${nb.supports} destek`;
      item.appendChild(name);
      item.appendChild(meta);
      dom.neighborhoodList.appendChild(item);
    }
  }

  function renderAll() {
    const filtered = getFilteredReports();
    renderMarkers(filtered);
    renderFeed(filtered);
    renderStats();
  }

  async function refreshReports() {
    try {
      state.reports = await DataService.listReports();
      renderAll();
    } catch (err) {
      showToast(err.message || "Veriler yüklenemedi.");
    }
  }

  /* -------------------------------------------------------------------------
   * Detail Dialog
   * ------------------------------------------------------------------------- */
  function openDetailDialog(reportId) {
    const r = state.reports.find((x) => x.id === reportId);
    if (!r) return;
    state.activeReportId = r.id;
    const meta = CATEGORY_META[r.category] || CATEGORY_META.infra;

    dom.detailBadges.textContent = "";
    dom.detailBadges.appendChild(createChip(`${meta.symbol} ${meta.label}`, `chip-${r.category}`));
    if (r.status === "resolved") {
      dom.detailBadges.appendChild(createChip("✓ Topluluk Onayıyla Çözüldü", "chip-resolved"));
    } else if (r.lifecycle === "instant") {
      dom.detailBadges.appendChild(createChip("⚡ Anlık Uyarı", "chip-instant"));
    } else {
      dom.detailBadges.appendChild(createChip("🏗️ Kalıcı Sorun", "chip-persistent"));
    }

    dom.detailTitle.textContent = r.title;
    dom.detailLocation.textContent = `📍 ${r.neighborhood}  (${r.lat.toFixed(4)}, ${r.lng.toFixed(4)})`;
    dom.detailDescription.textContent = r.description;

    if (r.photo_data) {
      dom.detailPhoto.src = r.photo_data;
      dom.detailPhotoWrap.hidden = false;
    } else {
      dom.detailPhoto.removeAttribute("src");
      dom.detailPhotoWrap.hidden = true;
    }

    dom.detailTimes.textContent = "";
    const t1 = document.createElement("span");
    t1.textContent = `🕒 Oluşturulma: ${formatExactTime(r.created_at)} (${formatRelative(r.created_at)})`;
    const t2 = document.createElement("span");
    t2.textContent = `🔄 Son doğrulama: ${formatRelative(r.last_confirmed_at)}`;
    dom.detailTimes.appendChild(t1);
    dom.detailTimes.appendChild(t2);

    dom.detailStaleNote.hidden = !r.is_stale;

    if (r.viewer_supported) {
      dom.supportBtn.textContent = `✓ Desteklediniz (${r.support_count} destek)`;
      dom.supportBtn.classList.add("btn-outline");
      dom.supportBtn.classList.remove("btn-primary");
    } else {
      dom.supportBtn.textContent = `👍 Bildirimi Destekle (+1 · ${r.support_count})`;
      dom.supportBtn.classList.add("btn-primary");
      dom.supportBtn.classList.remove("btn-outline");
    }

    if (r.status === "resolved") {
      dom.resolveBtn.textContent = `✅ Çözüldü (${r.resolve_votes} onay)`;
      dom.resolveBtn.disabled = true;
      dom.resolveBtn.classList.add("active");
    } else if (r.viewer_resolved) {
      dom.resolveBtn.textContent = `✓ Çözüm Oyunuz Alındı (${r.resolve_votes}/${RESOLVE_THRESHOLD})`;
      dom.resolveBtn.disabled = true;
      dom.resolveBtn.classList.add("active");
    } else {
      dom.resolveBtn.textContent = `✅ Çözüldü Bildir (${r.resolve_votes}/${RESOLVE_THRESHOLD})`;
      dom.resolveBtn.disabled = false;
      dom.resolveBtn.classList.remove("active");
    }

    dom.moderationDetails.open = false;
    dom.flagSubmitBtn.disabled = Boolean(r.viewer_flagged);
    dom.flagStatusText.textContent = r.viewer_flagged
      ? "Bu bildirim için daha önce moderasyon raporu gönderdiniz."
      : `${FLAG_HIDE_THRESHOLD} farklı rapor geldiğinde kayıt inceleme için haritadan gizlenir.`;

    if (!dom.detailDialog.open) {
      dom.detailDialog.showModal();
    }
  }

  /* -------------------------------------------------------------------------
   * Create Dialog & Duplicate Cluster Detector
   * ------------------------------------------------------------------------- */
  function startLocationPicking() {
    state.pickingLocation = true;
    dom.pickBanner.hidden = false;
    if (dom.mapEl) dom.mapEl.classList.add("picking-mode");
    setMobileView("map");
    if (dom.createDialog.open) {
      dom.createDialog.close();
    }
  }

  function stopLocationPicking() {
    state.pickingLocation = false;
    dom.pickBanner.hidden = true;
    if (dom.mapEl) dom.mapEl.classList.remove("picking-mode");
  }

  function applyPickedCoords(lat, lng) {
    const fLat = Number(lat.toFixed(6));
    const fLng = Number(lng.toFixed(6));
    dom.latInput.value = String(fLat);
    dom.lngInput.value = String(fLng);
    dom.coordsPreview.textContent = `Seçilen konum: ${fLat.toFixed(5)}, ${fLng.toFixed(5)}`;
    if (!dom.neighborhoodInput.value.trim()) {
      dom.neighborhoodInput.value = guessNeighborhood(fLat, fLng);
    }
    if (state.map) {
      if (state.pickedMarker) state.map.removeLayer(state.pickedMarker);
      state.pickedMarker = window.L.circleMarker([fLat, fLng], {
        radius: 9,
        color: "#0D1829",
        weight: 3,
        fillColor: "#17B897",
        fillOpacity: 0.9
      }).addTo(state.map);
      state.map.panTo([fLat, fLng]);
    }
    checkDuplicates();
  }

  function checkDuplicates() {
    const lat = parseFloat(dom.latInput.value);
    const lng = parseFloat(dom.lngInput.value);
    const cat = dom.createForm.elements.category.value;
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      dom.duplicateCallout.hidden = true;
      state.duplicateId = null;
      return;
    }
    let found = null;
    let minDist = Infinity;
    for (const r of state.reports) {
      if (r.status !== "open" || r.category !== cat) continue;
      const d = haversineMeters(lat, lng, r.lat, r.lng);
      if (d <= DUPLICATE_RADIUS_M && d < minDist) {
        minDist = d;
        found = r;
      }
    }
    if (found) {
      state.duplicateId = found.id;
      dom.duplicateText.textContent =
        `${Math.round(minDist)} m yakınınızda "${found.title}" (${found.support_count} destek) açık durumda. Yeni pin yerine mevcut kayda destek verebilirsiniz.`;
      dom.duplicateCallout.hidden = false;
    } else {
      state.duplicateId = null;
      dom.duplicateCallout.hidden = true;
    }
  }

  function resetCreateForm() {
    dom.createForm.reset();
    dom.latInput.value = "";
    dom.lngInput.value = "";
    dom.coordsPreview.textContent = "Henüz konum seçilmedi (haritadan tıklayın).";
    dom.titleCount.textContent = "0/100";
    dom.descCount.textContent = "0/600";
    dom.formError.hidden = true;
    dom.duplicateCallout.hidden = true;
    state.duplicateId = null;
    state.photoData = null;
    dom.photoPreviewWrap.hidden = true;
    dom.photoPreview.removeAttribute("src");
    if (state.pickedMarker && state.map) {
      state.map.removeLayer(state.pickedMarker);
      state.pickedMarker = null;
    }
  }

  function showFormError(msg) {
    dom.formError.textContent = msg;
    dom.formError.hidden = false;
  }

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        reject(new Error("Yalnızca JPEG, PNG veya WebP görseller eklenebilir."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Görsel okunamadı."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Görsel işlenemedi."));
        img.onload = () => {
          const maxSide = 800;
          let { width, height } = img;
          if (width > maxSide || height > maxSide) {
            if (width >= height) {
              height = Math.round((height * maxSide) / width);
              width = maxSide;
            } else {
              width = Math.round((width * maxSide) / height);
              height = maxSide;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
          if (dataUrl.length > 350000) {
            resolve(canvas.toDataURL("image/jpeg", 0.58));
          } else {
            resolve(dataUrl);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /* -------------------------------------------------------------------------
   * Export Open Data (Slide 8)
   * ------------------------------------------------------------------------- */
  function downloadBlob(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function exportCsv() {
    const headers = [
      "id",
      "baslik",
      "kategori",
      "yasam_dongusu",
      "mahalle",
      "enlem",
      "boylam",
      "durum",
      "destek_sayisi",
      "olusturulma",
      "son_dogrulama"
    ];
    const esc = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const rows = state.reports.map((r) =>
      [
        r.id,
        r.title,
        CATEGORY_META[r.category]?.label || r.category,
        r.lifecycle === "instant" ? "Anlık" : "Kalıcı",
        r.neighborhood,
        r.lat,
        r.lng,
        r.status,
        r.support_count,
        r.created_at,
        r.last_confirmed_at
      ]
        .map(esc)
        .join(",")
    );
    const csv = "\uFEFF" + headers.join(",") + "\n" + rows.join("\n");
    downloadBlob("sehrin-sesi-konya-veri.csv", csv, "text/csv;charset=utf-8");
    showToast("CSV açık veri dosyası indirildi.");
  }

  function exportJson() {
    const clean = state.reports.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      category: r.category,
      lifecycle: r.lifecycle,
      neighborhood: r.neighborhood,
      lat: r.lat,
      lng: r.lng,
      status: r.status,
      support_count: r.support_count,
      created_at: r.created_at,
      last_confirmed_at: r.last_confirmed_at
    }));
    downloadBlob(
      "sehrin-sesi-konya-veri.json",
      JSON.stringify({ exported_at: new Date().toISOString(), city: "Konya", reports: clean }, null, 2),
      "application/json;charset=utf-8"
    );
    showToast("JSON açık veri dosyası indirildi.");
  }

  /* -------------------------------------------------------------------------
   * Tabs & Events
   * ------------------------------------------------------------------------- */
  function setDesktopTab(tabName) {
    const isFeed = tabName === "feed";
    dom.tabFeed.classList.toggle("active", isFeed);
    dom.tabFeed.setAttribute("aria-selected", String(isFeed));
    dom.tabStats.classList.toggle("active", !isFeed);
    dom.tabStats.setAttribute("aria-selected", String(!isFeed));
    dom.feedPanel.hidden = !isFeed;
    dom.statsPanel.hidden = isFeed;
    dom.feedPanel.classList.toggle("active", isFeed);
    dom.statsPanel.classList.toggle("active", !isFeed);
  }

  function setMobileView(view) {
    dom.workspace.dataset.mobileView = view;
    document.querySelectorAll(".mobile-nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === view);
    });
    if (view === "feed") setDesktopTab("feed");
    if (view === "stats") setDesktopTab("stats");
    if (view === "map" && state.map) {
      setTimeout(() => state.map.invalidateSize(), 60);
    }
  }

  function bindEvents() {
    dom.openCreateBtn.addEventListener("click", () => {
      if (!dom.latInput.value && state.map) {
        const c = state.map.getCenter();
        applyPickedCoords(c.lat, c.lng);
      }
      dom.formError.hidden = true;
      dom.createDialog.showModal();
    });

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const dlg = $(btn.dataset.close);
        if (dlg && dlg.open) dlg.close();
      });
    });

    [dom.detailDialog, dom.createDialog].forEach((dlg) => {
      dlg.addEventListener("click", (evt) => {
        if (evt.target === dlg) dlg.close();
      });
    });

    dom.categoryFilters.querySelectorAll(".pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        dom.categoryFilters.querySelectorAll(".pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        state.selectedCategory = pill.dataset.category;
        renderAll();
      });
    });

    dom.searchInput.addEventListener("input", () => {
      state.searchQuery = dom.searchInput.value;
      renderAll();
    });

    dom.showResolvedToggle.addEventListener("change", () => {
      state.showResolved = dom.showResolvedToggle.checked;
      renderAll();
    });

    dom.sortSelect.addEventListener("change", () => {
      state.sortBy = dom.sortSelect.value;
      renderFeed(getFilteredReports());
    });

    dom.tabFeed.addEventListener("click", () => setDesktopTab("feed"));
    dom.tabStats.addEventListener("click", () => setDesktopTab("stats"));

    document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => setMobileView(btn.dataset.view));
    });

    dom.pickMapBtn.addEventListener("click", startLocationPicking);
    dom.cancelPickBtn.addEventListener("click", () => {
      stopLocationPicking();
      dom.createDialog.showModal();
    });

    dom.useGpsBtn.addEventListener("click", () => {
      if (!navigator.geolocation) {
        showToast("Tarayıcınız GPS konumunu desteklemiyor.");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          applyPickedCoords(pos.coords.latitude, pos.coords.longitude);
          showToast("GPS konumunuz alındı.");
        },
        () => showToast("GPS izni verilmedi. Lütfen haritadan nokta seçin."),
        { timeout: 6000 }
      );
    });

    dom.createForm.querySelectorAll('input[name="category"]').forEach((radio) => {
      radio.addEventListener("change", () => {
        const lifeTarget = radio.value === "transit" ? "instant" : "persistent";
        dom.createForm.querySelector(`input[name="lifecycle"][value="${lifeTarget}"]`).checked = true;
        checkDuplicates();
      });
    });

    dom.titleInput.addEventListener("input", () => {
      dom.titleCount.textContent = `${dom.titleInput.value.length}/100`;
    });

    dom.descInput.addEventListener("input", () => {
      dom.descCount.textContent = `${dom.descInput.value.length}/600`;
    });

    dom.openDuplicateBtn.addEventListener("click", () => {
      if (!state.duplicateId) return;
      const dupId = state.duplicateId;
      dom.createDialog.close();
      openDetailDialog(dupId);
    });

    dom.photoInput.addEventListener("change", async () => {
      const file = dom.photoInput.files && dom.photoInput.files[0];
      if (!file) return;
      try {
        const compressed = await compressImage(file);
        state.photoData = compressed;
        dom.photoPreview.src = compressed;
        dom.photoPreviewWrap.hidden = false;
      } catch (err) {
        showFormError(err.message);
      }
    });

    dom.removePhotoBtn.addEventListener("click", () => {
      state.photoData = null;
      dom.photoInput.value = "";
      dom.photoPreview.removeAttribute("src");
      dom.photoPreviewWrap.hidden = true;
    });

    dom.createForm.addEventListener("submit", async (evt) => {
      evt.preventDefault();
      dom.formError.hidden = true;
      const title = dom.titleInput.value.trim();
      const description = dom.descInput.value.trim();
      const neighborhood = dom.neighborhoodInput.value.trim();
      const lat = parseFloat(dom.latInput.value);
      const lng = parseFloat(dom.lngInput.value);
      const category = dom.createForm.elements.category.value;
      const lifecycle = dom.createForm.elements.lifecycle.value;

      if (Number.isNaN(lat) || Number.isNaN(lng)) {
        showFormError("Lütfen haritadan veya GPS ile bir konum seçin.");
        return;
      }
      if (lat < 36.5 || lat > 39.5 || lng < 31.0 || lng > 34.5) {
        showFormError("Seçilen konum Konya pilot hizmet bölgesi dışında görünüyor.");
        return;
      }
      if (title.length < 4 || description.length < 8 || neighborhood.length < 2) {
        showFormError("Lütfen başlık (en az 4), açıklama (en az 8) ve mahalle bilgilerini eksiksiz doldurun.");
        return;
      }
      if (containsPII(title) || containsPII(description) || containsPII(neighborhood)) {
        showFormError("Gizlilik ilkesi gereği bildirim metninde telefon numarası, T.C. kimlik no veya e-posta paylaşılamaz.");
        return;
      }

      try {
        const created = await DataService.createReport({
          title,
          description,
          category,
          lifecycle,
          neighborhood,
          lat,
          lng,
          photo_data: state.photoData
        });
        await refreshReports();
        resetCreateForm();
        dom.createDialog.close();
        if (state.map) state.map.flyTo([created.lat, created.lng], 15, { duration: 0.7 });
        showToast("Bildiriminiz haritaya eklendi. Teşekkürler!");
      } catch (err) {
        showFormError(err.message || "Bildirim kaydedilemedi.");
      }
    });

    dom.supportBtn.addEventListener("click", async () => {
      if (!state.activeReportId) return;
      try {
        const updated = await DataService.toggleSupport(state.activeReportId);
        await refreshReports();
        openDetailDialog(updated.id);
        showToast(updated.viewer_supported ? "Bildirime +1 destek verdiniz." : "Desteğiniz geri alındı.");
      } catch (err) {
        showToast(err.message);
      }
    });

    dom.resolveBtn.addEventListener("click", async () => {
      if (!state.activeReportId) return;
      try {
        const updated = await DataService.voteResolve(state.activeReportId);
        await refreshReports();
        openDetailDialog(updated.id);
        showToast(
          updated.status === "resolved"
            ? "Topluluk oylarıyla sorun çözüldü olarak işaretlendi!"
            : "Çözüm onayınız kaydedildi."
        );
      } catch (err) {
        showToast(err.message);
      }
    });

    dom.flagSubmitBtn.addEventListener("click", async () => {
      if (!state.activeReportId) return;
      const reason = dom.flagReasonSelect.value;
      try {
        const updated = await DataService.submitFlag(state.activeReportId, reason);
        await refreshReports();
        if (updated.status === "flagged") {
          dom.detailDialog.close();
          showToast("Bildirim moderasyon incelemesine alındı ve haritadan gizlendi.");
        } else {
          openDetailDialog(updated.id);
          showToast("Moderasyon raporunuz kaydedildi.");
        }
      } catch (err) {
        showToast(err.message);
      }
    });

    dom.exportCsvBtn.addEventListener("click", exportCsv);
    dom.exportJsonBtn.addEventListener("click", exportJson);

    if (dom.refreshBtn) {
      dom.refreshBtn.addEventListener("click", async () => {
        dom.refreshBtn.classList.add("spinning");
        await refreshReports();
        showToast("Harita güncellendi.");
        setTimeout(() => dom.refreshBtn.classList.remove("spinning"), 300);
      });
    }
  }

  async function boot() {
    cacheDom();
    renderRegionNav();
    initMap();
    bindEvents();
    await DataService.detectBackend();
    updateModeBadge();
    await refreshReports();

    // Çok kullanıcılı modlarda (Supabase veya canlı sunucu) 25 sn'de bir sessiz senkron
    setInterval(() => {
      if (state.mode === "demo") return;
      if (document.visibilityState !== "visible") return;
      if (state.pickingLocation || dom.createDialog.open || dom.detailDialog.open) return;
      refreshReports();
    }, 25000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
