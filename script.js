/**
 * HRTC Bus Timetable — Mobile-First Application & PWA Controller
 * Preserves core timetable logic (searchBus, swapStations, getDepartureTime,
 * compareTime, hasBusRoute, calculateTimeTaken) while providing a native-feeling
 * mobile UI, bottom sheets, offline UX, and install/update handling.
 */
(function () {
  "use strict";

  const STORAGE_KEYS = {
    theme: "hrtc_theme",
    timeFormat: "hrtc_time_format",
    recentSearches: "hrtc_recent_searches",
    savedRoutes: "hrtc_saved_routes",
    savedBuses: "hrtc_saved_buses",
    installDismissedAt: "hrtc_install_dismissed_at",
  };

  const POPULAR_HUBS = [
    "CHANDIGARH 43",
    "SHIMLA ISBT TUTIKANDI",
    "DELHI ISBT KASHMIRI GATE",
    "MANALI",
    "DHARAMSHALA",
    "KANGRA",
    "HAMIRPUR",
    "UNA",
    "MANDI",
    "SOLAN",
    "PALAMPUR",
    "PATHANKOT",
  ];

  // =========================================================================
  // Core Timetable Business Logic (Preserved & Unobfuscated)
  // =========================================================================

  function getTimetable() {
    return Array.isArray(window.HRTC_TIMETABLE) ? window.HRTC_TIMETABLE : [];
  }

  /**
   * Returns departure time string for a given stop on a bus route.
   */
  function getDepartureTime(bus, stopName) {
    const entry = bus.route.find((item) => item.stop === stopName);
    return entry ? entry.departureTime : "";
  }

  /**
   * Compares two "HH:MM" time strings chronologically within a 24h day.
   */
  function compareTime(timeA, timeB) {
    const [hourA, minA] = timeA.split(":").map(Number);
    const [hourB, minB] = timeB.split(":").map(Number);
    if (hourA < hourB) return -1;
    if (hourA > hourB) return 1;
    if (minA < minB) return -1;
    if (minA > minB) return 1;
    return 0;
  }

  /**
   * Checks whether a bus travels from sourceStop to destinationStop in order.
   */
  function hasBusRoute(bus, sourceStop, destinationStop) {
    const stops = bus.route.map((item) => item.stop);
    const sourceIndex = stops.indexOf(sourceStop);
    const destIndex = stops.indexOf(destinationStop);
    return sourceIndex !== -1 && destIndex !== -1 && sourceIndex < destIndex;
  }

  /**
   * Calculates elapsed duration in minutes between two "HH:MM" timestamps
   * (assumes overnight rollover if end < start).
   */
  function calculateDurationMinutes(startTime, endTime) {
    const [startH, startM] = startTime.split(":").map(Number);
    const [endH, endM] = endTime.split(":").map(Number);
    let hours = endH - startH;
    let mins = endM - startM;
    if (mins < 0) {
      hours -= 1;
      mins += 60;
    }
    if (hours < 0) {
      hours += 24;
    }
    return hours * 60 + mins;
  }

  /**
   * Formats duration between two "HH:MM" times as "X Hrs Y Mins".
   */
  function calculateTimeTaken(startTime, endTime) {
    const totalMins = calculateDurationMinutes(startTime, endTime);
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return `${hours} Hrs ${mins} Mins`;
  }

  /**
   * Formats a minute count as "X Hrs Y Mins".
   */
  function formatMinutesDuration(totalMins) {
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return `${hours} Hrs ${mins} Mins`;
  }

  /**
   * Converts "HH:MM" to minutes from midnight.
   */
  function timeToMinutes(timeStr) {
    if (!timeStr || !/^\d{1,2}:\d{2}$/.test(timeStr)) return -1;
    const [h, m] = timeStr.split(":").map(Number);
    return h * 60 + m;
  }

  /**
   * Formats minutes from midnight in the user's selected 24h or 12h clock.
   */
  function formatMinutesAsClock(totalMins) {
    const clamped = ((totalMins % 1440) + 1440) % 1440;
    const h = Math.floor(clamped / 60);
    const m = clamped % 60;
    return formatTime(`${h}:${padTwo(m)}`);
  }

  /**
   * Returns current wall-clock minutes from midnight in IST (Asia/Kolkata).
   */
  function getCurrentIstMinutes() {
    try {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).formatToParts(new Date());
      const hour = Number(parts.find((p) => p.type === "hour").value) % 24;
      const minute = Number(parts.find((p) => p.type === "minute").value);
      return hour * 60 + minute;
    } catch (_) {
      const now = new Date();
      return now.getHours() * 60 + now.getMinutes();
    }
  }

  /**
   * Finds real 1-stop connecting bus journeys (Source -> Hub -> Destination)
   * within a layover window (default 20–240 mins).
   */
  function findConnectingRoutes(
    sourceStop,
    destStop,
    minLayoverMins = 20,
    maxLayoverMins = 240
  ) {
    const timetable = getTimetable();
    if (!sourceStop || !destStop || sourceStop === destStop) return [];

    // Pre-index legs arriving at destStop by intermediate hub stop
    const legsToDestByHub = new Map();
    for (const bus2 of timetable) {
      const stops = bus2.route;
      const destIdx = stops.findIndex((s) => s.stop === destStop);
      if (destIdx <= 0) continue;
      for (let i = 0; i < destIdx; i++) {
        const hub = stops[i].stop;
        if (hub === sourceStop || hub === destStop) continue;
        if (!legsToDestByHub.has(hub)) legsToDestByHub.set(hub, []);
        legsToDestByHub.get(hub).push({
          bus: bus2,
          hubDep: stops[i].departureTime,
          destArr: stops[destIdx].departureTime,
        });
      }
    }

    const bestByBusPair = new Map();
    for (const bus1 of timetable) {
      const stops = bus1.route;
      const srcIdx = stops.findIndex((s) => s.stop === sourceStop);
      if (srcIdx === -1 || srcIdx >= stops.length - 1) continue;
      const srcDep = stops[srcIdx].departureTime;
      const bus1Id = getBusId(bus1);

      for (let i = srcIdx + 1; i < stops.length; i++) {
        const hub = stops[i].stop;
        if (hub === destStop) continue;
        const candidates = legsToDestByHub.get(hub);
        if (!candidates) continue;

        const hubArr = stops[i].departureTime;
        const leg1Mins = calculateDurationMinutes(srcDep, hubArr);

        for (const leg2 of candidates) {
          const bus2Id = getBusId(leg2.bus);
          if (bus1Id === bus2Id) continue;

          const layoverMins = calculateDurationMinutes(hubArr, leg2.hubDep);
          if (layoverMins < minLayoverMins || layoverMins > maxLayoverMins) {
            continue;
          }

          const leg2Mins = calculateDurationMinutes(leg2.hubDep, leg2.destArr);
          const totalMins = leg1Mins + layoverMins + leg2Mins;
          const pairKey = `${bus1Id}|||${bus2Id}`;
          const prev = bestByBusPair.get(pairKey);
          if (!prev || totalMins < prev.totalMins) {
            bestByBusPair.set(pairKey, {
              bus1,
              bus2: leg2.bus,
              hub,
              srcDep,
              hubArr,
              hubDep: leg2.hubDep,
              destArr: leg2.destArr,
              layoverMins,
              totalMins,
            });
          }
        }
      }
    }

    return Array.from(bestByBusPair.values())
      .sort((a, b) => {
        if (a.totalMins !== b.totalMins) return a.totalMins - b.totalMins;
        return compareTime(a.srcDep, b.srcDep);
      })
      .slice(0, 15);
  }

  // Expose core helpers globally for compatibility
  window.getDepartureTime = getDepartureTime;
  window.compareTime = compareTime;
  window.hasBusRoute = hasBusRoute;
  window.calculateTimeTaken = calculateTimeTaken;
  window.findConnectingRoutes = findConnectingRoutes;

  // =========================================================================
  // Application State & Indexes
  // =========================================================================

  const state = {
    source: "",
    destination: "",
    activeView: "search",
    exploreTab: "stations",
    exploreQuery: "",
    exploreSelectedStation: "",
    exploreSelectedDepot: "",
    stationPickerTarget: "source",
    stationPickerActiveIdx: -1,
    lastSheetOpener: null,
    activeBusContext: null, // { bus, source, destination }
    filters: {
      sort: "departure",
      timeWindow: "all",
      upcomingOnly: false,
      busTypes: [], // empty means all
    },
    draftFilters: null,
    timeFormat: loadStorage(STORAGE_KEYS.timeFormat, "24h"),
    deferredInstallPrompt: null,
    waitingWorker: null,
    swRegistration: null,
  };

  let allStations = [];
  let stationDepartureCount = new Map();
  let allDepots = [];
  let allBusTypes = [];
  let popularCorridors = [];

  function buildIndexes() {
    const timetable = getTimetable();
    const stationsSet = new Set();
    const depotCounts = new Map();
    const busTypeSet = new Set();
    const corridorCounts = new Map();

    timetable.forEach((bus) => {
      const depot = (bus.depotName || "").trim();
      if (depot) {
        depotCounts.set(depot, (depotCounts.get(depot) || 0) + 1);
      }

      const bType = normalizeBusType(bus.busType);
      busTypeSet.add(bType);

      if (Array.isArray(bus.route) && bus.route.length > 0) {
        bus.route.forEach((r) => {
          stationsSet.add(r.stop);
          stationDepartureCount.set(
            r.stop,
            (stationDepartureCount.get(r.stop) || 0) + 1
          );
        });

        if (bus.route.length >= 2) {
          const first = bus.route[0].stop;
          const last = bus.route[bus.route.length - 1].stop;
          if (first !== last) {
            const key = `${first}|||${last}`;
            corridorCounts.set(key, (corridorCounts.get(key) || 0) + 1);
          }
        }
      }
    });

    allStations = Array.from(stationsSet).sort((a, b) => a.localeCompare(b));
    allDepots = Array.from(depotCounts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
    allBusTypes = Array.from(busTypeSet).sort((a, b) => a.localeCompare(b));
    popularCorridors = Array.from(corridorCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([key, count]) => {
        const [from, to] = key.split("|||");
        return { from, to, count };
      });
  }

  // =========================================================================
  // Formatting & Storage Utilities
  // =========================================================================

  function normalizeBusType(busType) {
    const clean = (busType || "").trim();
    return clean || "STANDARD";
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function loadStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      if (typeof fallback === "string") return raw;
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      const serialized =
        typeof value === "string" ? value : JSON.stringify(value);
      localStorage.setItem(key, serialized);
    } catch (_) {
      // Ignore quota / privacy mode failures
    }
  }

  function padTwo(n) {
    return String(n).padStart(2, "0");
  }

  function formatTime(timeStr) {
    if (!timeStr || !/^\d{1,2}:\d{2}$/.test(timeStr)) return timeStr || "--:--";
    const [h, m] = timeStr.split(":").map(Number);
    if (state.timeFormat === "12h") {
      const suffix = h >= 12 ? "PM" : "AM";
      const hour12 = h % 12 || 12;
      return `${hour12}:${padTwo(m)} ${suffix}`;
    }
    return `${padTwo(h)}:${padTwo(m)}`;
  }

  function isOvernight(startTime, endTime) {
    const [sh, sm] = startTime.split(":").map(Number);
    const [eh, em] = endTime.split(":").map(Number);
    return eh * 60 + em < sh * 60 + sm;
  }

  function getBusTypeBadgeClass(busType) {
    const upper = normalizeBusType(busType).toUpperCase();
    if (upper.includes("AC") || upper.includes("VOLVO")) return "badge--ac";
    if (upper.includes("DELUXE") || upper.includes("SUPER FAST")) {
      return "badge--deluxe";
    }
    return "badge--ordinary";
  }

  function getShortBusTypeLabel(busType) {
    const clean = normalizeBusType(busType);
    if (clean === "HIMSUTA AC VOLVO / SCANIA 2X2") return "HIMSUTA AC VOLVO";
    if (clean === "HIMMANI DELUXE 2X2 NON AC") return "HIMMANI DELUXE";
    return clean;
  }

  function getBusId(bus) {
    const start = bus.route[0] ? bus.route[0].stop : "";
    const time = bus.route[0] ? bus.route[0].departureTime : "";
    return `${bus.serviceNo}__${bus.depotName}__${start}__${time}`;
  }

  let toastTimer = null;
  function showToast(message) {
    const toast = document.getElementById("app-toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 2600);
  }

  // =========================================================================
  // Theme & Preferences
  // =========================================================================

  function applyTheme(choice) {
    const root = document.documentElement;
    if (choice === "light" || choice === "dark") {
      root.setAttribute("data-theme", choice);
      saveStorage(STORAGE_KEYS.theme, choice);
    } else {
      root.removeAttribute("data-theme");
      try {
        localStorage.removeItem(STORAGE_KEYS.theme);
      } catch (_) {}
    }
    syncThemeUI();
  }

  function getEffectiveTheme() {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light" || attr === "dark") return attr;
    return window.matchMedia &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  function syncThemeUI() {
    const saved = loadStorage(STORAGE_KEYS.theme, "system");
    const effective = getEffectiveTheme();
    const sun = document.getElementById("theme-icon-sun");
    const moon = document.getElementById("theme-icon-moon");
    if (sun && moon) {
      sun.classList.toggle("hidden", effective !== "dark");
      moon.classList.toggle("hidden", effective === "dark");
    }
    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.themeChoice === saved);
    });
    document.querySelectorAll("[data-time-choice]").forEach((btn) => {
      btn.classList.toggle(
        "is-active",
        btn.dataset.timeChoice === state.timeFormat
      );
    });
  }

  // =========================================================================
  // Navigation & URL State
  // =========================================================================

  function switchView(viewName, syncHash = true) {
    const validViews = ["search", "explore", "saved", "info"];
    const target = validViews.includes(viewName) ? viewName : "search";
    state.activeView = target;

    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.toggle("is-active", sec.id === `view-${target}`);
    });

    document.querySelectorAll("[data-nav]").forEach((btn) => {
      const isCurrent = btn.dataset.nav === target;
      btn.classList.toggle("is-active", isCurrent);
      btn.setAttribute("aria-current", isCurrent ? "page" : "false");
    });

    if (target === "explore") renderExplore();
    if (target === "saved") renderSavedView();
    if (target === "info") updatePwaStatusUI();

    if (syncHash) {
      updateUrlState();
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function updateUrlState() {
    const url = new URL(window.location.href);
    if (state.source) url.searchParams.set("from", state.source);
    else url.searchParams.delete("from");
    if (state.destination) url.searchParams.set("to", state.destination);
    else url.searchParams.delete("to");
    url.hash = state.activeView === "search" ? "" : `#${state.activeView}`;
    window.history.replaceState({}, "", url.toString());
  }

  function hydrateFromUrl() {
    const url = new URL(window.location.href);
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    const hash = url.hash.replace("#", "");

    if (from && allStations.includes(from)) {
      state.source = from;
    }
    if (to && allStations.includes(to)) {
      state.destination = to;
    }
    updateStationTriggersUI();

    if (state.source && state.destination) {
      searchBus(false);
    }

    if (hash && ["search", "explore", "saved", "info"].includes(hash)) {
      switchView(hash, false);
    }
  }

  // =========================================================================
  // Bottom Sheet Management (Accessible Focus & Escape Handling)
  // =========================================================================

  function openSheet(sheetId, openerEl) {
    const sheet = document.getElementById(sheetId);
    if (!sheet) return;
    state.lastSheetOpener = openerEl || document.activeElement;
    sheet.hidden = false;
    requestAnimationFrame(() => {
      sheet.classList.add("is-open");
    });
    document.body.style.overflow = "hidden";
  }

  function closeSheet(sheetId) {
    const sheet = document.getElementById(sheetId);
    if (!sheet || sheet.hidden) return;
    sheet.classList.remove("is-open");
    setTimeout(() => {
      sheet.hidden = true;
    }, 200);
    document.body.style.overflow = "";
    if (state.lastSheetOpener && typeof state.lastSheetOpener.focus === "function") {
      state.lastSheetOpener.focus();
      state.lastSheetOpener = null;
    }
  }

  function closeAnyOpenSheet() {
    document.querySelectorAll(".sheet-backdrop.is-open").forEach((el) => {
      closeSheet(el.id);
    });
  }

  // =========================================================================
  // Search & Results Rendering
  // =========================================================================

  function updateStationTriggersUI() {
    const srcDisplay = document.getElementById("source-display");
    const dstDisplay = document.getElementById("destination-display");

    if (srcDisplay) {
      srcDisplay.textContent = state.source || "Select departure station";
      srcDisplay.classList.toggle("is-placeholder", !state.source);
    }
    if (dstDisplay) {
      dstDisplay.textContent = state.destination || "Select destination station";
      dstDisplay.classList.toggle("is-placeholder", !state.destination);
    }
  }

  function swapStations() {
    const prevSource = state.source;
    state.source = state.destination;
    state.destination = prevSource;
    updateStationTriggersUI();

    const swapBtn = document.getElementById("swap-btn");
    if (swapBtn) {
      swapBtn.classList.toggle("is-rotated");
    }

    if (state.source && state.destination) {
      searchBus();
    } else {
      updateUrlState();
    }
  }
  window.swapStations = swapStations;

  function matchesTimeWindow(timeStr, windowKey) {
    if (windowKey === "all") return true;
    const hour = Number(timeStr.split(":")[0]);
    if (windowKey === "morning") return hour >= 5 && hour < 12;
    if (windowKey === "afternoon") return hour >= 12 && hour < 17;
    if (windowKey === "evening") return hour >= 17 && hour < 21;
    if (windowKey === "night") return hour >= 21 || hour < 5;
    return true;
  }

  function getActiveFilterCount() {
    let count = 0;
    if (state.filters.sort !== "departure") count += 1;
    if (state.filters.timeWindow !== "all") count += 1;
    if (state.filters.upcomingOnly) count += 1;
    if (state.filters.busTypes.length > 0) count += state.filters.busTypes.length;
    return count;
  }

  function searchBus(recordRecent = true) {
    const resultsSection = document.getElementById("results-section");
    const busListEl = document.getElementById("bus-list");
    const stateEl = document.getElementById("results-state");
    const titleEl = document.getElementById("results-title");
    const subEl = document.getElementById("results-subtitle");

    if (!state.source || !state.destination) {
      showToast("Please select both source and destination stations.");
      return;
    }

    if (state.source === state.destination) {
      resultsSection.classList.remove("hidden");
      busListEl.innerHTML = "";
      titleEl.textContent = "Choose two different stations";
      subEl.textContent = `${state.source} → ${state.destination}`;
      stateEl.innerHTML = `
        <div class="state-box">
          <div class="state-icon">
            <svg class="icon icon-lg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
          <h3 class="state-title">Source and destination match</h3>
          <p class="state-desc">Select two different stations to view scheduled HRTC services.</p>
        </div>
      `;
      return;
    }

    if (recordRecent) {
      addRecentSearch(state.source, state.destination);
      renderRecentSearches();
    }
    updateUrlState();

    resultsSection.classList.remove("hidden");
    const timetable = getTimetable();
    const rawMatches = timetable.filter((bus) =>
      hasBusRoute(bus, state.source, state.destination)
    );

    const nowIstMins = getCurrentIstMinutes();
    const filteredMatches = rawMatches.filter((bus) => {
      const dep = getDepartureTime(bus, state.source);
      if (!matchesTimeWindow(dep, state.filters.timeWindow)) return false;
      if (state.filters.upcomingOnly && timeToMinutes(dep) < nowIstMins) {
        return false;
      }
      if (state.filters.busTypes.length > 0) {
        const normalized = normalizeBusType(bus.busType);
        if (!state.filters.busTypes.includes(normalized)) return false;
      }
      return true;
    });

    filteredMatches.sort((a, b) => {
      const depA = getDepartureTime(a, state.source);
      const depB = getDepartureTime(b, state.source);
      if (state.filters.sort === "duration") {
        const arrA = getDepartureTime(a, state.destination);
        const arrB = getDepartureTime(b, state.destination);
        const diff =
          calculateDurationMinutes(depA, arrA) -
          calculateDurationMinutes(depB, arrB);
        if (diff !== 0) return diff;
      } else if (state.filters.sort === "service") {
        const sCmp = String(a.serviceNo).localeCompare(String(b.serviceNo), undefined, {
          numeric: true,
        });
        if (sCmp !== 0) return sCmp;
      }
      return compareTime(depA, depB);
    });

    // Update filter count & save route button
    const filterCount = getActiveFilterCount();
    const filterBadge = document.getElementById("active-filter-count");
    if (filterBadge) {
      filterBadge.textContent = String(filterCount);
      filterBadge.classList.toggle("hidden", filterCount === 0);
    }
    syncSaveRouteButton();

    titleEl.textContent = `${filteredMatches.length} ${
      filteredMatches.length === 1 ? "bus" : "buses"
    } found`;
    const upcomingNote = state.filters.upcomingOnly
      ? ` · after ${formatMinutesAsClock(nowIstMins)} IST`
      : "";
    subEl.textContent = `${state.source} → ${state.destination}${upcomingNote}${
      rawMatches.length !== filteredMatches.length
        ? ` (${rawMatches.length} total before filters)`
        : ""
    }`;

    busListEl.innerHTML = "";
    stateEl.innerHTML = "";

    if (rawMatches.length === 0) {
      const connecting = findConnectingRoutes(state.source, state.destination);
      if (connecting.length > 0) {
        titleEl.textContent = `0 direct · ${connecting.length} connecting`;
        subEl.textContent = `${state.source} → ${state.destination} (1 transfer)`;
        const fragment = document.createDocumentFragment();
        connecting.forEach((conn) => {
          fragment.appendChild(
            createTransferCard(conn, state.source, state.destination)
          );
        });
        busListEl.appendChild(fragment);
        return;
      }

      stateEl.innerHTML = `
        <div class="state-box">
          <div class="state-icon">
            <svg class="icon icon-lg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          </div>
          <h3 class="state-title">No direct or 1-stop buses found</h3>
          <p class="state-desc">No scheduled direct or single-transfer HRTC service in this dataset runs from ${escapeHtml(
            state.source
          )} to ${escapeHtml(
        state.destination
      )}. Try swapping stations or searching a nearby hub like Chandigarh, Shimla, Mandi, or Una.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="empty-swap-btn">Swap Direction</button>
        </div>
      `;
      const swapRetry = document.getElementById("empty-swap-btn");
      if (swapRetry) swapRetry.addEventListener("click", swapStations);
      return;
    }

    if (filteredMatches.length === 0) {
      stateEl.innerHTML = `
        <div class="state-box">
          <div class="state-icon">
            <svg class="icon icon-lg" viewBox="0 0 24 24" aria-hidden="true"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
          </div>
          <h3 class="state-title">No buses match active filters</h3>
          <p class="state-desc">${rawMatches.length} direct bus${
        rawMatches.length === 1 ? "" : "es"
      } found on this route, hidden by your current filter settings.</p>
          <button type="button" class="btn btn-primary btn-sm" id="empty-reset-filters-btn">Clear Filters</button>
        </div>
      `;
      const resetBtn = document.getElementById("empty-reset-filters-btn");
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          resetFilters();
          searchBus(false);
        });
      }
      return;
    }

    // Identify next upcoming departure in IST
    let nextBusId = null;
    let bestUpcomingMins = Infinity;
    filteredMatches.forEach((bus) => {
      const depMins = timeToMinutes(getDepartureTime(bus, state.source));
      if (depMins >= nowIstMins && depMins < bestUpcomingMins) {
        bestUpcomingMins = depMins;
        nextBusId = getBusId(bus);
      }
    });

    const fragment = document.createDocumentFragment();
    filteredMatches.forEach((bus) => {
      fragment.appendChild(
        createBusCard(
          bus,
          state.source,
          state.destination,
          getBusId(bus) === nextBusId
        )
      );
    });
    busListEl.appendChild(fragment);
  }
  window.searchBus = searchBus;

  function createTransferCard(conn, sourceStop, destStop) {
    const card = document.createElement("article");
    card.className = "transfer-card";
    card.innerHTML = `
      <div class="transfer-header">
        <div class="bus-badges">
          <span class="badge badge--service">1 Transfer</span>
          <span class="badge badge--deluxe">Via ${escapeHtml(conn.hub)}</span>
        </div>
        <span class="duration-label">Total ${escapeHtml(
          formatMinutesDuration(conn.totalMins)
        )}</span>
      </div>

      <button type="button" class="transfer-leg" data-leg="1">
        <div class="list-row-main">
          <div class="list-row-title">${escapeHtml(
            formatTime(conn.srcDep)
          )} ${escapeHtml(sourceStop)} → ${escapeHtml(
      formatTime(conn.hubArr)
    )} ${escapeHtml(conn.hub)}</div>
          <div class="list-row-sub">Svc #${escapeHtml(
            conn.bus1.serviceNo
          )} · ${escapeHtml(conn.bus1.depotName)} · ${escapeHtml(
      getShortBusTypeLabel(conn.bus1.busType)
    )}</div>
        </div>
        <svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </button>

      <div class="transfer-layover">
        <svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <span>Change at ${escapeHtml(conn.hub)} · ${escapeHtml(
      formatMinutesDuration(conn.layoverMins)
    )} layover</span>
      </div>

      <button type="button" class="transfer-leg" data-leg="2">
        <div class="list-row-main">
          <div class="list-row-title">${escapeHtml(
            formatTime(conn.hubDep)
          )} ${escapeHtml(conn.hub)} → ${escapeHtml(
      formatTime(conn.destArr)
    )} ${escapeHtml(destStop)}</div>
          <div class="list-row-sub">Svc #${escapeHtml(
            conn.bus2.serviceNo
          )} · ${escapeHtml(conn.bus2.depotName)} · ${escapeHtml(
      getShortBusTypeLabel(conn.bus2.busType)
    )}</div>
        </div>
        <svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </button>
    `;

    card.querySelector('[data-leg="1"]').addEventListener("click", (e) => {
      openBusDetailSheet(conn.bus1, sourceStop, conn.hub, e.currentTarget);
    });
    card.querySelector('[data-leg="2"]').addEventListener("click", (e) => {
      openBusDetailSheet(conn.bus2, conn.hub, destStop, e.currentTarget);
    });

    return card;
  }

  function createBusCard(bus, sourceStop, destStop, isNextBus = false) {
    const depTime = getDepartureTime(bus, sourceStop);
    const arrTime = getDepartureTime(bus, destStop);
    const overnight = isOvernight(depTime, arrTime);
    const duration = calculateTimeTaken(depTime, arrTime);
    const srcIdx = bus.route.findIndex((s) => s.stop === sourceStop);
    const dstIdx = bus.route.findIndex((s) => s.stop === destStop);
    const stopsBetween = Math.max(0, dstIdx - srcIdx);
    const busId = getBusId(bus);
    const isSaved = isBusSaved(busId);

    const card = document.createElement("article");
    card.className = `bus-card${isNextBus ? " bus-card--next" : ""}`;
    card.innerHTML = `
      <div class="bus-card-top">
        <div class="bus-badges">
          ${
            isNextBus
              ? '<span class="badge badge--next">Next Bus</span>'
              : ""
          }
          <span class="badge ${getBusTypeBadgeClass(bus.busType)}">${escapeHtml(
      getShortBusTypeLabel(bus.busType)
    )}</span>
          <span class="badge badge--service">Svc #${escapeHtml(
            bus.serviceNo
          )}</span>
        </div>
        <button type="button" class="icon-btn bus-save-toggle" aria-label="${
          isSaved ? "Remove bus from saved" : "Save bus schedule"
        }" title="${isSaved ? "Saved" : "Save bus"}" style="width:36px; height:36px;">
          <svg class="icon icon-sm" viewBox="0 0 24 24" style="${
            isSaved ? "fill:currentColor; color:var(--brand-primary);" : ""
          }" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg>
        </button>
      </div>

      <div class="bus-time-row">
        <div class="time-block">
          <span class="time-value">${escapeHtml(formatTime(depTime))}</span>
          <span class="time-station">${escapeHtml(sourceStop)}</span>
        </div>
        <div class="duration-track">
          <span class="duration-label">${escapeHtml(duration)}</span>
          <div class="duration-line" aria-hidden="true"></div>
          <span class="stops-count">${stopsBetween} ${
      stopsBetween === 1 ? "stop" : "stops"
    }</span>
        </div>
        <div class="time-block time-block--end">
          <span class="time-value">${escapeHtml(formatTime(arrTime))}${
      overnight ? '<span class="time-overnight">+1d</span>' : ""
    }</span>
          <span class="time-station">${escapeHtml(destStop)}</span>
        </div>
      </div>

      <div class="bus-card-meta">
        <span class="bus-depot-text">Depot: <strong>${escapeHtml(
          bus.depotName
        )}</strong> · ${escapeHtml(bus.route[0].stop)} → ${escapeHtml(
      bus.route[bus.route.length - 1].stop
    )}</span>
        <div class="bus-card-actions">
          <button type="button" class="btn btn-ghost btn-sm view-route-btn">Route</button>
        </div>
      </div>
    `;

    card.querySelector(".view-route-btn").addEventListener("click", (e) => {
      openBusDetailSheet(bus, sourceStop, destStop, e.currentTarget);
    });

    card.querySelector(".bus-time-row").addEventListener("click", (e) => {
      openBusDetailSheet(bus, sourceStop, destStop, e.currentTarget);
    });
    card.querySelector(".bus-time-row").style.cursor = "pointer";

    card.querySelector(".bus-save-toggle").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleSavedBus(bus, sourceStop, destStop);
      const savedNow = isBusSaved(busId);
      const svg = e.currentTarget.querySelector("svg");
      svg.style.fill = savedNow ? "currentColor" : "";
      svg.style.color = savedNow ? "var(--brand-primary)" : "";
      e.currentTarget.setAttribute(
        "aria-label",
        savedNow ? "Remove bus from saved" : "Save bus schedule"
      );
      showToast(savedNow ? "Bus saved for quick access" : "Removed from saved");
    });

    return card;
  }

  // =========================================================================
  // Quick Routes (Recent & Popular)
  // =========================================================================

  function addRecentSearch(from, to) {
    const existing = loadStorage(STORAGE_KEYS.recentSearches, []);
    const filtered = existing.filter(
      (item) => !(item.from === from && item.to === to)
    );
    const updated = [{ from, to }, ...filtered].slice(0, 6);
    saveStorage(STORAGE_KEYS.recentSearches, updated);
  }

  function renderRecentSearches() {
    const block = document.getElementById("recent-searches-block");
    const container = document.getElementById("recent-chips");
    if (!block || !container) return;

    const recent = loadStorage(STORAGE_KEYS.recentSearches, []);
    if (!recent.length) {
      block.classList.add("hidden");
      return;
    }

    block.classList.remove("hidden");
    container.innerHTML = "";
    recent.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "route-chip";
      btn.textContent = `${item.from} → ${item.to}`;
      btn.addEventListener("click", () => {
        state.source = item.from;
        state.destination = item.to;
        updateStationTriggersUI();
        searchBus();
      });
      container.appendChild(btn);
    });
  }

  function renderPopularCorridors() {
    const container = document.getElementById("popular-chips");
    if (!container) return;
    container.innerHTML = "";
    popularCorridors.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "route-chip";
      btn.innerHTML = `${escapeHtml(item.from)} → ${escapeHtml(
        item.to
      )} <span style="opacity:0.65;">(${item.count})</span>`;
      btn.addEventListener("click", () => {
        state.source = item.from;
        state.destination = item.to;
        updateStationTriggersUI();
        searchBus();
      });
      container.appendChild(btn);
    });
  }

  // =========================================================================
  // Station Picker Bottom Sheet
  // =========================================================================

  function openStationPicker(target, openerEl) {
    state.stationPickerTarget = target;
    const titleEl = document.getElementById("sheet-station-title");
    const inputEl = document.getElementById("station-search-input");
    const clearBtn = document.getElementById("station-search-clear");

    if (titleEl) {
      titleEl.textContent =
        target === "source"
          ? "Select Departure Station"
          : "Select Destination Station";
    }
    if (inputEl) inputEl.value = "";
    if (clearBtn) clearBtn.classList.add("hidden");

    renderStationPickerList("");
    openSheet("sheet-station", openerEl);
    setTimeout(() => {
      if (inputEl) inputEl.focus();
    }, 120);
  }

  function renderStationPickerList(query) {
    const listEl = document.getElementById("station-picker-list");
    if (!listEl) return;
    state.stationPickerActiveIdx = -1;

    const q = query.trim().toUpperCase();
    let matches = [];

    if (!q) {
      const availableHubs = POPULAR_HUBS.filter((hub) =>
        allStations.includes(hub)
      );
      const otherStations = allStations
        .filter((s) => !availableHubs.includes(s))
        .slice(0, 60);

      listEl.innerHTML = `
        <div class="section-header" style="margin-top:4px;">
          <h3 class="section-title">Major Hubs</h3>
          <span class="section-meta">${allStations.length} total stations</span>
        </div>
        <div id="hubs-list" class="list-card"></div>
        <div class="section-header">
          <h3 class="section-title">Alphabetical Stations</h3>
          <span class="section-meta">Type above to filter all</span>
        </div>
        <div id="alpha-list" class="list-card"></div>
      `;

      const hubsList = document.getElementById("hubs-list");
      const alphaList = document.getElementById("alpha-list");
      availableHubs.forEach((s) =>
        hubsList.appendChild(createStationOptionRow(s))
      );
      otherStations.forEach((s) =>
        alphaList.appendChild(createStationOptionRow(s))
      );
      return;
    }

    const prefixMatches = [];
    const containsMatches = [];
    for (const st of allStations) {
      if (st.startsWith(q)) prefixMatches.push(st);
      else if (st.includes(q)) containsMatches.push(st);
    }
    matches = prefixMatches.concat(containsMatches).slice(0, 80);

    if (matches.length === 0) {
      listEl.innerHTML = `
        <div class="state-box">
          <h3 class="state-title">No station matches "${escapeHtml(
            query.trim()
          )}"</h3>
          <p class="state-desc">Check the spelling or try a nearby town or ISBT stop.</p>
        </div>
      `;
      return;
    }

    const card = document.createElement("div");
    card.className = "list-card";
    matches.forEach((s) => card.appendChild(createStationOptionRow(s)));
    listEl.innerHTML = "";
    listEl.appendChild(card);
  }

  function createStationOptionRow(stationName) {
    const count = stationDepartureCount.get(stationName) || 0;
    const isSelected =
      (state.stationPickerTarget === "source" && state.source === stationName) ||
      (state.stationPickerTarget === "destination" &&
        state.destination === stationName);

    const row = document.createElement("button");
    row.type = "button";
    row.className = "list-row";
    row.innerHTML = `
      <div class="list-row-main">
        <div class="list-row-title">${escapeHtml(stationName)}</div>
        <div class="list-row-sub">${count} scheduled service${
      count === 1 ? "" : "s"
    }</div>
      </div>
      ${
        isSelected
          ? '<span class="badge badge--service">Selected</span>'
          : '<svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>'
      }
    `;

    row.addEventListener("click", () => {
      if (state.stationPickerTarget === "source") {
        state.source = stationName;
      } else {
        state.destination = stationName;
      }
      updateStationTriggersUI();
      closeSheet("sheet-station");

      if (state.source && state.destination) {
        searchBus();
      } else if (state.stationPickerTarget === "source" && !state.destination) {
        setTimeout(() => {
          openStationPicker(
            "destination",
            document.getElementById("destination-trigger")
          );
        }, 220);
      }
    });

    return row;
  }

  // =========================================================================
  // Filter & Sort Bottom Sheet
  // =========================================================================

  function resetFilters() {
    state.filters = {
      sort: "departure",
      timeWindow: "all",
      upcomingOnly: false,
      busTypes: [],
    };
  }

  function openFilterSheet(openerEl) {
    state.draftFilters = {
      sort: state.filters.sort,
      timeWindow: state.filters.timeWindow,
      upcomingOnly: state.filters.upcomingOnly,
      busTypes: [...state.filters.busTypes],
    };

    const typeContainer = document.getElementById("filter-type-chips");
    if (typeContainer) {
      typeContainer.innerHTML = "";
      allBusTypes.forEach((bType) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "route-chip";
        btn.dataset.busType = bType;
        btn.textContent = getShortBusTypeLabel(bType);
        btn.addEventListener("click", () => {
          const idx = state.draftFilters.busTypes.indexOf(bType);
          if (idx === -1) state.draftFilters.busTypes.push(bType);
          else state.draftFilters.busTypes.splice(idx, 1);
          syncFilterSheetUI();
        });
        typeContainer.appendChild(btn);
      });
    }

    syncFilterSheetUI();
    openSheet("sheet-filter", openerEl);
  }

  function syncFilterSheetUI() {
    const draft = state.draftFilters;
    if (!draft) return;

    document.querySelectorAll("#filter-sort-chips [data-sort]").forEach((btn) => {
      btn.classList.toggle("route-chip--active", btn.dataset.sort === draft.sort);
    });
    document
      .querySelectorAll("#filter-time-chips [data-time-window]")
      .forEach((btn) => {
        btn.classList.toggle(
          "route-chip--active",
          btn.dataset.timeWindow === draft.timeWindow
        );
      });
    const upcomingBtn = document.getElementById("filter-upcoming-toggle");
    if (upcomingBtn) {
      upcomingBtn.classList.toggle("route-chip--active", Boolean(draft.upcomingOnly));
      upcomingBtn.textContent = `Upcoming only (after ${formatMinutesAsClock(
        getCurrentIstMinutes()
      )} IST)`;
    }
    document
      .querySelectorAll("#filter-type-chips [data-bus-type]")
      .forEach((btn) => {
        btn.classList.toggle(
          "route-chip--active",
          draft.busTypes.includes(btn.dataset.busType)
        );
      });
  }

  // =========================================================================
  // Bus Detail & Route Timeline Sheet
  // =========================================================================

  function openBusDetailSheet(bus, boardStop, alightStop, openerEl) {
    state.activeBusContext = { bus, boardStop, alightStop };

    const titleEl = document.getElementById("sheet-bus-title");
    const subEl = document.getElementById("sheet-bus-subtitle");
    const bodyEl = document.getElementById("sheet-bus-body");
    const saveBtn = document.getElementById("bus-detail-save-btn");

    const firstStop = bus.route[0];
    const lastStop = bus.route[bus.route.length - 1];
    const segStart = boardStop || firstStop.stop;
    const segEnd = alightStop || lastStop.stop;
    const depTime = getDepartureTime(bus, segStart);
    const arrTime = getDepartureTime(bus, segEnd);
    const duration = calculateTimeTaken(depTime, arrTime);

    titleEl.textContent = `Service #${bus.serviceNo} · ${bus.depotName}`;
    subEl.textContent = `${normalizeBusType(bus.busType)} · ${bus.route.length} stops`;

    const boardIdx = bus.route.findIndex((s) => s.stop === segStart);
    const alightIdx = bus.route.findIndex((s) => s.stop === segEnd);

    const timelineItems = bus.route
      .map((stopObj, idx) => {
        let cls = "";
        let tag = "";
        if (idx === boardIdx) {
          cls = "is-board is-segment";
          tag = '<span class="badge badge--service" style="margin-left:6px;">Board</span>';
        } else if (idx === alightIdx) {
          cls = "is-alight";
          tag = '<span class="badge badge--ac" style="margin-left:6px;">Alight</span>';
        } else if (boardIdx !== -1 && alightIdx !== -1 && idx > boardIdx && idx < alightIdx) {
          cls = "is-segment";
        } else if (boardIdx !== -1 && alightIdx !== -1) {
          cls = "is-outside";
        }

        return `
          <li class="timeline-item ${cls}">
            <span class="timeline-stop">${escapeHtml(stopObj.stop)}${tag}</span>
            <span class="timeline-time">${escapeHtml(
              formatTime(stopObj.departureTime)
            )}</span>
          </li>
        `;
      })
      .join("");

    bodyEl.innerHTML = `
      <div class="card" style="margin-bottom:12px; background:var(--bg-surface-subtle);">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <div>
            <div style="font-size:0.75rem; color:var(--text-muted); font-weight:600;">SELECTED SEGMENT</div>
            <div style="font-weight:700; font-size:0.95rem; margin-top:2px;">${escapeHtml(
              segStart
            )} → ${escapeHtml(segEnd)}</div>
          </div>
          <div style="text-align:right; flex-shrink:0;">
            <div style="font-weight:800; color:var(--brand-primary);">${escapeHtml(
              formatTime(depTime)
            )} → ${escapeHtml(formatTime(arrTime))}</div>
            <div style="font-size:0.78rem; color:var(--text-muted);">${escapeHtml(
              duration
            )}</div>
          </div>
        </div>
      </div>

      <div style="font-size:0.8rem; font-weight:700; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em;">
        Full Route Schedule (${bus.transportName})
      </div>
      <ol class="timeline">${timelineItems}</ol>
    `;

    const busId = getBusId(bus);
    saveBtn.textContent = isBusSaved(busId) ? "Saved ✓" : "Save Bus";
    openSheet("sheet-bus", openerEl);
  }

  // =========================================================================
  // Saved Routes & Buses
  // =========================================================================

  function getSavedRoutes() {
    return loadStorage(STORAGE_KEYS.savedRoutes, []);
  }

  function isRouteSaved(from, to) {
    return getSavedRoutes().some((r) => r.from === from && r.to === to);
  }

  function toggleSaveCurrentRoute() {
    if (!state.source || !state.destination) return;
    const list = getSavedRoutes();
    const exists = isRouteSaved(state.source, state.destination);
    const updated = exists
      ? list.filter((r) => !(r.from === state.source && r.to === state.destination))
      : [{ from: state.source, to: state.destination }, ...list];
    saveStorage(STORAGE_KEYS.savedRoutes, updated);
    syncSaveRouteButton();
    showToast(exists ? "Route removed from Saved" : "Route saved");
  }

  function syncSaveRouteButton() {
    const btn = document.getElementById("save-route-btn");
    if (!btn) return;
    const saved = isRouteSaved(state.source, state.destination);
    const svg = btn.querySelector("svg");
    if (svg) {
      svg.style.fill = saved ? "currentColor" : "";
      svg.style.color = saved ? "var(--brand-primary)" : "";
    }
    btn.setAttribute("aria-label", saved ? "Remove saved route" : "Save this route");
  }

  function getSavedBuses() {
    return loadStorage(STORAGE_KEYS.savedBuses, []);
  }

  function isBusSaved(busId) {
    return getSavedBuses().some((b) => b.id === busId);
  }

  function toggleSavedBus(bus, boardStop, alightStop) {
    const id = getBusId(bus);
    const list = getSavedBuses();
    const exists = list.some((b) => b.id === id);
    const updated = exists
      ? list.filter((b) => b.id !== id)
      : [
          {
            id,
            serviceNo: bus.serviceNo,
            depotName: bus.depotName,
            busType: normalizeBusType(bus.busType),
            boardStop: boardStop || bus.route[0].stop,
            alightStop: alightStop || bus.route[bus.route.length - 1].stop,
          },
          ...list,
        ];
    saveStorage(STORAGE_KEYS.savedBuses, updated);
  }

  function renderSavedView() {
    const routesBox = document.getElementById("saved-routes-container");
    const busesBox = document.getElementById("saved-buses-container");
    if (!routesBox || !busesBox) return;

    const savedRoutes = getSavedRoutes();
    const savedBuses = getSavedBuses();

    if (savedRoutes.length === 0) {
      routesBox.innerHTML = `
        <h2 class="section-title" style="margin-bottom:8px;">Saved Routes</h2>
        <div class="state-box">
          <h3 class="state-title">No saved routes yet</h3>
          <p class="state-desc">Search a route and tap the bookmark icon to keep it here for one-tap access.</p>
          <button type="button" class="btn btn-primary btn-sm" id="saved-go-search-btn">Search Routes</button>
        </div>
      `;
      document
        .getElementById("saved-go-search-btn")
        .addEventListener("click", () => switchView("search"));
    } else {
      routesBox.innerHTML = `<h2 class="section-title" style="margin-bottom:8px;">Saved Routes (${savedRoutes.length})</h2><div id="saved-routes-list" class="list-card"></div>`;
      const listEl = document.getElementById("saved-routes-list");
      savedRoutes.forEach((item) => {
        const row = document.createElement("div");
        row.className = "list-row";
        row.innerHTML = `
          <button type="button" class="list-row-main" style="text-align:left;">
            <div class="list-row-title">${escapeHtml(item.from)} → ${escapeHtml(
          item.to
        )}</div>
            <div class="list-row-sub">Tap to view schedule</div>
          </button>
          <button type="button" class="icon-btn remove-saved-route" aria-label="Remove saved route">
            <svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        `;
        row.querySelector(".list-row-main").addEventListener("click", () => {
          state.source = item.from;
          state.destination = item.to;
          updateStationTriggersUI();
          switchView("search");
          searchBus();
        });
        row
          .querySelector(".remove-saved-route")
          .addEventListener("click", () => {
            const next = getSavedRoutes().filter(
              (r) => !(r.from === item.from && r.to === item.to)
            );
            saveStorage(STORAGE_KEYS.savedRoutes, next);
            renderSavedView();
          });
        listEl.appendChild(row);
      });
    }

    if (savedBuses.length === 0) {
      busesBox.innerHTML = `
        <h2 class="section-title" style="margin-bottom:8px;">Saved Buses</h2>
        <div class="state-box">
          <h3 class="state-title">No bookmarked buses</h3>
          <p class="state-desc">Bookmark individual buses from search results to check their stop timings offline.</p>
        </div>
      `;
    } else {
      busesBox.innerHTML = `<h2 class="section-title" style="margin-bottom:8px;">Saved Buses (${savedBuses.length})</h2><div id="saved-buses-list" class="list-card"></div>`;
      const listEl = document.getElementById("saved-buses-list");
      const timetable = getTimetable();
      savedBuses.forEach((saved) => {
        const matchedBus = timetable.find((b) => getBusId(b) === saved.id);
        const row = document.createElement("div");
        row.className = "list-row";
        row.innerHTML = `
          <button type="button" class="list-row-main" style="text-align:left;">
            <div class="list-row-title">Service #${escapeHtml(
              saved.serviceNo
            )} · ${escapeHtml(saved.boardStop)} → ${escapeHtml(
          saved.alightStop
        )}</div>
            <div class="list-row-sub">${escapeHtml(
              saved.depotName
            )} · ${escapeHtml(getShortBusTypeLabel(saved.busType))}</div>
          </button>
          <button type="button" class="icon-btn remove-saved-bus" aria-label="Remove saved bus">
            <svg class="icon icon-sm" viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        `;
        row.querySelector(".list-row-main").addEventListener("click", (e) => {
          if (matchedBus) {
            openBusDetailSheet(
              matchedBus,
              saved.boardStop,
              saved.alightStop,
              e.currentTarget
            );
          } else {
            showToast("Service not found in current timetable.");
          }
        });
        row.querySelector(".remove-saved-bus").addEventListener("click", () => {
          const next = getSavedBuses().filter((b) => b.id !== saved.id);
          saveStorage(STORAGE_KEYS.savedBuses, next);
          renderSavedView();
        });
        listEl.appendChild(row);
      });
    }
  }

  // =========================================================================
  // Explore Network View (Stations, Depots, All Services)
  // =========================================================================

  function renderExplore() {
    const resultsEl = document.getElementById("explore-results");
    const countMeta = document.getElementById("explore-count-meta");
    const detailHeader = document.getElementById("explore-detail-header");
    const detailTitle = document.getElementById("explore-detail-title");
    const detailSub = document.getElementById("explore-detail-sub");
    const stationActions = document.getElementById("explore-station-actions");
    const timetable = getTimetable();

    if (!resultsEl) return;
    const q = state.exploreQuery.trim().toUpperCase();

    // Detail Mode: Station Departures
    if (state.exploreSelectedStation) {
      const station = state.exploreSelectedStation;
      const departures = timetable
        .filter((b) => b.route.some((s) => s.stop === station))
        .map((b) => ({
          bus: b,
          time: getDepartureTime(b, station),
          dest: b.route[b.route.length - 1].stop,
        }))
        .filter((item) => {
          if (!q) return true;
          return (
            item.dest.includes(q) ||
            String(item.bus.serviceNo).toUpperCase().includes(q) ||
            item.bus.depotName.toUpperCase().includes(q)
          );
        })
        .sort((a, b) => compareTime(a.time, b.time));

      detailHeader.classList.remove("hidden");
      if (stationActions) stationActions.classList.remove("hidden");
      detailTitle.textContent = station;
      detailSub.textContent = `${departures.length} departure${
        departures.length === 1 ? "" : "s"
      } passing through this stop`;
      countMeta.textContent = "";

      if (departures.length === 0) {
        resultsEl.innerHTML = `<div class="state-box"><h3 class="state-title">No matching departures</h3><p class="state-desc">Try clearing the filter text above.</p></div>`;
        return;
      }

      const nowIstMins = getCurrentIstMinutes();
      let nextMarked = false;
      const list = document.createElement("div");
      list.className = "list-card";
      departures.slice(0, 120).forEach(({ bus, time, dest }) => {
        const isNext = !nextMarked && timeToMinutes(time) >= nowIstMins;
        if (isNext) nextMarked = true;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "list-row";
        row.innerHTML = `
          <div class="list-row-main">
            <div class="list-row-title">${escapeHtml(
              formatTime(time)
            )} → ${escapeHtml(dest)} ${
          isNext
            ? '<span class="badge badge--next" style="margin-left:6px;">Next</span>'
            : ""
        }</div>
            <div class="list-row-sub">Svc #${escapeHtml(
              bus.serviceNo
            )} · ${escapeHtml(bus.depotName)} · ${escapeHtml(
          getShortBusTypeLabel(bus.busType)
        )}</div>
          </div>
          <svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        `;
        row.addEventListener("click", (e) => {
          openBusDetailSheet(bus, station, dest, e.currentTarget);
        });
        list.appendChild(row);
      });
      resultsEl.innerHTML = "";
      resultsEl.appendChild(list);
      return;
    }

    // Detail Mode: Depot Services
    if (state.exploreSelectedDepot) {
      const depot = state.exploreSelectedDepot;
      const services = timetable
        .filter((b) => b.depotName === depot)
        .filter((b) => {
          if (!q) return true;
          return (
            String(b.serviceNo).toUpperCase().includes(q) ||
            b.route.some((s) => s.stop.includes(q))
          );
        });

      detailHeader.classList.remove("hidden");
      if (stationActions) stationActions.classList.add("hidden");
      detailTitle.textContent = `${depot} Depot`;
      detailSub.textContent = `${services.length} scheduled service${
        services.length === 1 ? "" : "s"
      }`;
      countMeta.textContent = "";

      const list = document.createElement("div");
      list.className = "list-card";
      services.forEach((bus) => {
        const origin = bus.route[0].stop;
        const dest = bus.route[bus.route.length - 1].stop;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "list-row";
        row.innerHTML = `
          <div class="list-row-main">
            <div class="list-row-title">${escapeHtml(origin)} → ${escapeHtml(
          dest
        )}</div>
            <div class="list-row-sub">Dep ${escapeHtml(
              formatTime(bus.route[0].departureTime)
            )} · Svc #${escapeHtml(bus.serviceNo)} · ${escapeHtml(
          getShortBusTypeLabel(bus.busType)
        )}</div>
          </div>
          <svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        `;
        row.addEventListener("click", (e) => {
          openBusDetailSheet(bus, origin, dest, e.currentTarget);
        });
        list.appendChild(row);
      });
      resultsEl.innerHTML = "";
      resultsEl.appendChild(list);
      return;
    }

    detailHeader.classList.add("hidden");
    if (stationActions) stationActions.classList.add("hidden");

    if (state.exploreTab === "stations") {
      const filtered = q
        ? allStations.filter((s) => s.includes(q))
        : allStations;
      countMeta.textContent = `${filtered.length} stations`;
      const visible = filtered.slice(0, 100);
      if (visible.length === 0) {
        resultsEl.innerHTML = `<div class="state-box"><h3 class="state-title">No matching stations</h3><p class="state-desc">Try another stop name.</p></div>`;
        return;
      }
      const list = document.createElement("div");
      list.className = "list-card";
      visible.forEach((st) => {
        const count = stationDepartureCount.get(st) || 0;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "list-row";
        row.innerHTML = `
          <div class="list-row-main">
            <div class="list-row-title">${escapeHtml(st)}</div>
            <div class="list-row-sub">${count} bus service${
          count === 1 ? "" : "s"
        }</div>
          </div>
          <svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        `;
        row.addEventListener("click", () => {
          state.exploreSelectedStation = st;
          state.exploreQuery = "";
          document.getElementById("explore-search-input").value = "";
          document.getElementById("explore-clear-btn").classList.add("hidden");
          renderExplore();
        });
        list.appendChild(row);
      });
      resultsEl.innerHTML = "";
      resultsEl.appendChild(list);
      if (filtered.length > visible.length) {
        const note = document.createElement("p");
        note.className = "results-summary-sub";
        note.style.textAlign = "center";
        note.style.marginTop = "10px";
        note.textContent = `Showing first ${visible.length} of ${filtered.length} stations. Type above to narrow down.`;
        resultsEl.appendChild(note);
      }
    } else if (state.exploreTab === "depots") {
      const filtered = q
        ? allDepots.filter((d) => d.name.includes(q))
        : allDepots;
      countMeta.textContent = `${filtered.length} depots`;
      if (filtered.length === 0) {
        resultsEl.innerHTML = `<div class="state-box"><h3 class="state-title">No matching depots</h3></div>`;
        return;
      }
      const list = document.createElement("div");
      list.className = "list-card";
      filtered.forEach((d) => {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "list-row";
        row.innerHTML = `
          <div class="list-row-main">
            <div class="list-row-title">${escapeHtml(d.name)}</div>
            <div class="list-row-sub">${d.count} scheduled services</div>
          </div>
          <svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        `;
        row.addEventListener("click", () => {
          state.exploreSelectedDepot = d.name;
          state.exploreQuery = "";
          document.getElementById("explore-search-input").value = "";
          document.getElementById("explore-clear-btn").classList.add("hidden");
          renderExplore();
        });
        list.appendChild(row);
      });
      resultsEl.innerHTML = "";
      resultsEl.appendChild(list);
    } else {
      const filtered = q
        ? timetable.filter(
            (b) =>
              String(b.serviceNo).toUpperCase().includes(q) ||
              b.depotName.toUpperCase().includes(q) ||
              b.route[0].stop.includes(q) ||
              b.route[b.route.length - 1].stop.includes(q)
          )
        : timetable;
      countMeta.textContent = `${filtered.length} services`;
      const visible = filtered.slice(0, 80);
      if (visible.length === 0) {
        resultsEl.innerHTML = `<div class="state-box"><h3 class="state-title">No matching services</h3></div>`;
        return;
      }
      const list = document.createElement("div");
      list.className = "list-card";
      visible.forEach((bus) => {
        const origin = bus.route[0].stop;
        const dest = bus.route[bus.route.length - 1].stop;
        const row = document.createElement("button");
        row.type = "button";
        row.className = "list-row";
        row.innerHTML = `
          <div class="list-row-main">
            <div class="list-row-title">Svc #${escapeHtml(
              bus.serviceNo
            )} · ${escapeHtml(origin)} → ${escapeHtml(dest)}</div>
            <div class="list-row-sub">Dep ${escapeHtml(
              formatTime(bus.route[0].departureTime)
            )} · ${escapeHtml(bus.depotName)} · ${escapeHtml(
          getShortBusTypeLabel(bus.busType)
        )}</div>
          </div>
          <svg class="icon icon-sm" style="color:var(--text-muted);" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        `;
        row.addEventListener("click", (e) => {
          openBusDetailSheet(bus, origin, dest, e.currentTarget);
        });
        list.appendChild(row);
      });
      resultsEl.innerHTML = "";
      resultsEl.appendChild(list);
    }
  }

  // =========================================================================
  // Offline Status, PWA Install & Service Worker Update UX
  // =========================================================================

  function updateNetworkUI() {
    const isOffline = !navigator.onLine;
    const pill = document.getElementById("offline-pill");
    const banner = document.getElementById("offline-banner");
    if (pill) pill.classList.toggle("hidden", !isOffline);
    if (banner) banner.classList.toggle("hidden", !isOffline);
  }

  function isAppInstalled() {
    return (
      (window.matchMedia &&
        window.matchMedia("(display-mode: standalone)").matches) ||
      window.navigator.standalone === true
    );
  }

  function isInstallBannerDismissedRecently() {
    const ts = Number(loadStorage(STORAGE_KEYS.installDismissedAt, "0"));
    if (!ts) return false;
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    return Date.now() - ts < sevenDaysMs;
  }

  async function refreshCacheStatusUI() {
    const badge = document.getElementById("pwa-cache-badge");
    if (!badge) return;
    if (!("caches" in window)) {
      badge.classList.remove("is-ready");
      badge.textContent = "Offline cache unsupported in this browser";
      return;
    }
    try {
      const keys = await caches.keys();
      const appKey = keys.find((k) => k.startsWith("hrtc-timetable-"));
      if (!appKey) {
        badge.classList.remove("is-ready");
        badge.textContent = "Offline cache not active yet";
        return;
      }
      const cache = await caches.open(appKey);
      const cachedRequests = await cache.keys();
      badge.classList.add("is-ready");
      badge.textContent = `Offline cache ready · ${cachedRequests.length} assets stored`;
    } catch (_) {
      badge.classList.remove("is-ready");
      badge.textContent = "Could not inspect offline cache";
    }
  }

  function updatePwaStatusUI() {
    refreshCacheStatusUI();
    const installed = isAppInstalled();
    const installBanner = document.getElementById("install-banner");
    const topbarInstall = document.getElementById("topbar-install-btn");
    const infoInstallBtn = document.getElementById("info-install-btn");
    const pwaStatusText = document.getElementById("pwa-status-text");

    if (installed) {
      if (installBanner) installBanner.classList.add("hidden");
      if (topbarInstall) topbarInstall.classList.add("hidden");
      if (infoInstallBtn) infoInstallBtn.classList.add("hidden");
      if (pwaStatusText) {
        pwaStatusText.textContent =
          "Installed as an app. All 980 bus schedules are available offline.";
      }
      return;
    }

    const canNativeInstall = Boolean(state.deferredInstallPrompt);
    if (topbarInstall) {
      topbarInstall.classList.toggle("hidden", !canNativeInstall);
    }
    if (installBanner) {
      installBanner.classList.toggle(
        "hidden",
        !canNativeInstall || isInstallBannerDismissedRecently()
      );
    }
    if (infoInstallBtn) {
      infoInstallBtn.classList.remove("hidden");
    }
    if (pwaStatusText) {
      pwaStatusText.textContent = canNativeInstall
        ? "Ready to install on your home screen for fast, offline access."
        : "Supports offline timetable caching. You can add this app to your home screen from your browser menu.";
    }
  }

  async function triggerInstallFlow(openerEl) {
    if (state.deferredInstallPrompt) {
      const promptEvent = state.deferredInstallPrompt;
      state.deferredInstallPrompt = null;
      promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === "accepted") {
        showToast("Installing HRTC Timetable...");
      }
      updatePwaStatusUI();
      return;
    }

    // Fallback guidance for iOS Safari / browsers without beforeinstallprompt
    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/.test(ua);
    const body = document.getElementById("sheet-install-body");
    if (body) {
      body.innerHTML = isIOS
        ? `
          <p class="card-subtitle">On iPhone or iPad (Safari):</p>
          <ol style="padding-left:20px; margin:0; display:flex; flex-direction:column; gap:10px; font-size:0.92rem;">
            <li>Tap the <strong>Share</strong> button in Safari's toolbar.</li>
            <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
            <li>Tap <strong>Add</strong> to launch HRTC Timetable like a native app.</li>
          </ol>
        `
        : `
          <p class="card-subtitle">To install on your device:</p>
          <ol style="padding-left:20px; margin:0; display:flex; flex-direction:column; gap:10px; font-size:0.92rem;">
            <li>Open your browser's menu (<strong>⋮</strong> or <strong>⋯</strong>).</li>
            <li>Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
            <li>Confirm installation for instant offline schedule access.</li>
          </ol>
        `;
    }
    openSheet("sheet-install-guide", openerEl);
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    if (
      window.location.protocol !== "https:" &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1"
    ) {
      return;
    }

    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("./sw.js", { scope: "./" })
        .then((reg) => {
          state.swRegistration = reg;

          if (reg.waiting) {
            state.waitingWorker = reg.waiting;
            document.getElementById("update-banner").classList.remove("hidden");
          }

          reg.addEventListener("updatefound", () => {
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener("statechange", () => {
              if (newWorker.state === "activated") {
                refreshCacheStatusUI();
              }
              if (
                newWorker.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                state.waitingWorker = newWorker;
                document
                  .getElementById("update-banner")
                  .classList.remove("hidden");
              }
            });
          });
          refreshCacheStatusUI();
        })
        .catch(() => {
          // Non-fatal if SW registration fails in unsupported contexts
        });

      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    });
  }

  // =========================================================================
  // Initialization & Event Wiring
  // =========================================================================

  function bindEvents() {
    // Navigation
    document.querySelectorAll("[data-nav]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.nav));
    });

    // Theme toggle in top bar
    const themeToggleBtn = document.getElementById("theme-toggle-btn");
    if (themeToggleBtn) {
      themeToggleBtn.addEventListener("click", () => {
        const next = getEffectiveTheme() === "dark" ? "light" : "dark";
        applyTheme(next);
      });
    }

    document.querySelectorAll("[data-theme-choice]").forEach((btn) => {
      btn.addEventListener("click", () => applyTheme(btn.dataset.themeChoice));
    });

    document.querySelectorAll("[data-time-choice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.timeFormat = btn.dataset.timeChoice;
        saveStorage(STORAGE_KEYS.timeFormat, state.timeFormat);
        syncThemeUI();
        if (state.source && state.destination) searchBus(false);
        if (state.activeView === "explore") renderExplore();
      });
    });

    // Search form & station triggers
    document
      .getElementById("source-trigger")
      .addEventListener("click", (e) =>
        openStationPicker("source", e.currentTarget)
      );
    document
      .getElementById("destination-trigger")
      .addEventListener("click", (e) =>
        openStationPicker("destination", e.currentTarget)
      );
    document.getElementById("swap-btn").addEventListener("click", swapStations);
    document.getElementById("search-form").addEventListener("submit", (e) => {
      e.preventDefault();
      searchBus(true);
    });

    // Clear recent searches
    document
      .getElementById("clear-recent-btn")
      .addEventListener("click", () => {
        saveStorage(STORAGE_KEYS.recentSearches, []);
        renderRecentSearches();
      });

    // Save current route button
    document
      .getElementById("save-route-btn")
      .addEventListener("click", toggleSaveCurrentRoute);

    // Station picker search
    const stationInput = document.getElementById("station-search-input");
    const stationClear = document.getElementById("station-search-clear");
    stationInput.addEventListener("input", () => {
      stationClear.classList.toggle("hidden", !stationInput.value);
      renderStationPickerList(stationInput.value);
    });
    stationInput.addEventListener("keydown", (e) => {
      const rows = Array.from(
        document.querySelectorAll("#station-picker-list .list-row")
      );
      if (rows.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.stationPickerActiveIdx =
          (state.stationPickerActiveIdx + 1) % rows.length;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.stationPickerActiveIdx =
          state.stationPickerActiveIdx <= 0
            ? rows.length - 1
            : state.stationPickerActiveIdx - 1;
      } else if (e.key === "Enter") {
        e.preventDefault();
        const targetIdx =
          state.stationPickerActiveIdx >= 0 ? state.stationPickerActiveIdx : 0;
        if (rows[targetIdx]) rows[targetIdx].click();
        return;
      } else {
        return;
      }

      rows.forEach((r, idx) => {
        const active = idx === state.stationPickerActiveIdx;
        r.classList.toggle("is-keyboard-active", active);
        if (active) r.scrollIntoView({ block: "nearest" });
      });
    });
    stationClear.addEventListener("click", () => {
      stationInput.value = "";
      stationClear.classList.add("hidden");
      renderStationPickerList("");
      stationInput.focus();
    });

    // Filter sheet triggers
    document
      .getElementById("open-filter-btn")
      .addEventListener("click", (e) => openFilterSheet(e.currentTarget));

    document.querySelectorAll("#filter-sort-chips [data-sort]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.draftFilters) return;
        state.draftFilters.sort = btn.dataset.sort;
        syncFilterSheetUI();
      });
    });

    document
      .querySelectorAll("#filter-time-chips [data-time-window]")
      .forEach((btn) => {
        btn.addEventListener("click", () => {
          if (!state.draftFilters) return;
          state.draftFilters.timeWindow = btn.dataset.timeWindow;
          syncFilterSheetUI();
        });
      });

    document
      .getElementById("filter-upcoming-toggle")
      .addEventListener("click", () => {
        if (!state.draftFilters) return;
        state.draftFilters.upcomingOnly = !state.draftFilters.upcomingOnly;
        syncFilterSheetUI();
      });

    document
      .getElementById("filter-reset-btn")
      .addEventListener("click", () => {
        state.draftFilters = {
          sort: "departure",
          timeWindow: "all",
          upcomingOnly: false,
          busTypes: [],
        };
        syncFilterSheetUI();
      });

    document
      .getElementById("filter-apply-btn")
      .addEventListener("click", () => {
        if (state.draftFilters) {
          state.filters = state.draftFilters;
          state.draftFilters = null;
        }
        closeSheet("sheet-filter");
        searchBus(false);
      });

    // Bus detail footer actions
    document
      .getElementById("bus-detail-save-btn")
      .addEventListener("click", (e) => {
        if (!state.activeBusContext) return;
        const { bus, boardStop, alightStop } = state.activeBusContext;
        toggleSavedBus(bus, boardStop, alightStop);
        const savedNow = isBusSaved(getBusId(bus));
        e.currentTarget.textContent = savedNow ? "Saved ✓" : "Save Bus";
        showToast(savedNow ? "Bus saved" : "Removed from saved");
        if (state.source && state.destination) searchBus(false);
      });

    document
      .getElementById("bus-detail-share-btn")
      .addEventListener("click", async () => {
        if (!state.activeBusContext) return;
        const { bus, boardStop, alightStop } = state.activeBusContext;
        const from = boardStop || bus.route[0].stop;
        const to = alightStop || bus.route[bus.route.length - 1].stop;
        const dep = formatTime(getDepartureTime(bus, from));
        const arr = formatTime(getDepartureTime(bus, to));
        const text = `HRTC Service #${bus.serviceNo} (${bus.depotName} Depot)\n${from} (${dep}) → ${to} (${arr})\nType: ${normalizeBusType(
          bus.busType
        )}`;

        if (navigator.share) {
          try {
            await navigator.share({
              title: `HRTC Bus #${bus.serviceNo}`,
              text,
            });
            return;
          } catch (_) {}
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          try {
            await navigator.clipboard.writeText(text);
            showToast("Bus timing copied to clipboard");
            return;
          } catch (_) {}
        }
        showToast("Sharing unavailable on this browser");
      });

    // Explore view tabs & search
    document.querySelectorAll("[data-explore-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.exploreTab = btn.dataset.exploreTab;
        state.exploreSelectedStation = "";
        state.exploreSelectedDepot = "";
        document.querySelectorAll("[data-explore-tab]").forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", active ? "true" : "false");
        });
        renderExplore();
      });
    });

    const exploreInput = document.getElementById("explore-search-input");
    const exploreClear = document.getElementById("explore-clear-btn");
    exploreInput.addEventListener("input", () => {
      state.exploreQuery = exploreInput.value;
      exploreClear.classList.toggle("hidden", !exploreInput.value);
      renderExplore();
    });
    exploreClear.addEventListener("click", () => {
      exploreInput.value = "";
      state.exploreQuery = "";
      exploreClear.classList.add("hidden");
      renderExplore();
      exploreInput.focus();
    });

    document
      .getElementById("explore-back-btn")
      .addEventListener("click", () => {
        state.exploreSelectedStation = "";
        state.exploreSelectedDepot = "";
        state.exploreQuery = "";
        exploreInput.value = "";
        exploreClear.classList.add("hidden");
        renderExplore();
      });

    document
      .getElementById("explore-set-from-btn")
      .addEventListener("click", () => {
        if (!state.exploreSelectedStation) return;
        state.source = state.exploreSelectedStation;
        updateStationTriggersUI();
        switchView("search");
        if (state.destination) searchBus();
        else {
          showToast(`From set to ${state.source}`);
          openStationPicker(
            "destination",
            document.getElementById("destination-trigger")
          );
        }
      });

    document
      .getElementById("explore-set-to-btn")
      .addEventListener("click", () => {
        if (!state.exploreSelectedStation) return;
        state.destination = state.exploreSelectedStation;
        updateStationTriggersUI();
        switchView("search");
        if (state.source) searchBus();
        else {
          showToast(`To set to ${state.destination}`);
          openStationPicker(
            "source",
            document.getElementById("source-trigger")
          );
        }
      });

    // Sheet close buttons & backdrop clicks
    document.querySelectorAll("[data-close-sheet]").forEach((btn) => {
      btn.addEventListener("click", () => closeSheet(btn.dataset.closeSheet));
    });
    document.querySelectorAll(".sheet-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) closeSheet(backdrop.id);
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeAnyOpenSheet();
    });

    // Network status
    window.addEventListener("online", updateNetworkUI);
    window.addEventListener("offline", updateNetworkUI);

    // PWA Install & Update events
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      updatePwaStatusUI();
    });

    window.addEventListener("appinstalled", () => {
      state.deferredInstallPrompt = null;
      showToast("HRTC Timetable installed");
      updatePwaStatusUI();
    });

    document
      .getElementById("install-accept-btn")
      .addEventListener("click", (e) => triggerInstallFlow(e.currentTarget));
    document
      .getElementById("topbar-install-btn")
      .addEventListener("click", (e) => triggerInstallFlow(e.currentTarget));
    document
      .getElementById("info-install-btn")
      .addEventListener("click", (e) => triggerInstallFlow(e.currentTarget));

    document
      .getElementById("install-dismiss-btn")
      .addEventListener("click", () => {
        saveStorage(STORAGE_KEYS.installDismissedAt, String(Date.now()));
        document.getElementById("install-banner").classList.add("hidden");
      });

    document
      .getElementById("update-apply-btn")
      .addEventListener("click", () => {
        if (state.waitingWorker) {
          state.waitingWorker.postMessage({ type: "SKIP_WAITING" });
        }
      });

    document
      .getElementById("info-check-update-btn")
      .addEventListener("click", async () => {
        if (!state.swRegistration) {
          showToast("Offline service worker is not active here.");
          return;
        }
        try {
          await state.swRegistration.update();
          if (state.swRegistration.waiting) {
            state.waitingWorker = state.swRegistration.waiting;
            document.getElementById("update-banner").classList.remove("hidden");
          } else {
            showToast("You are using the latest version.");
          }
        } catch (_) {
          showToast("Could not check for updates while offline.");
        }
      });

    // Back/forward browser navigation
    window.addEventListener("hashchange", () => {
      const hash = window.location.hash.replace("#", "") || "search";
      switchView(hash, false);
    });
  }

  function init() {
    buildIndexes();
    syncThemeUI();
    updateNetworkUI();
    updatePwaStatusUI();

    const statBuses = document.getElementById("stat-buses");
    const statStations = document.getElementById("stat-stations");
    const statDepots = document.getElementById("stat-depots");
    if (statBuses) statBuses.textContent = String(getTimetable().length);
    if (statStations) statStations.textContent = String(allStations.length);
    if (statDepots) statDepots.textContent = String(allDepots.length);

    renderRecentSearches();
    renderPopularCorridors();
    bindEvents();
    hydrateFromUrl();
    registerServiceWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
