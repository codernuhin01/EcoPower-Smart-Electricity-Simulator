(function () {
  "use strict";

  const STORAGE_KEY = "ecopower-state-v1";
  const PRIORITIES = { Essential: 3, Normal: 2, Low: 1 };
  const CHART_ERROR = "Charts need an internet connection (Chart.js could not be loaded). All tables and statistics still work.";
  const $ = (id) => document.getElementById(id);

  // SECTION: state
  const state = {
    appliances: [],
    limit: 3000,
    tariff: 8,
    currency: "BDT / Tk",
    algorithm: "priority",
    aging: false,
    agingRate: 3,
    theme: "light",
    sort: { key: "energy", direction: "desc" },
    result: null,
    comparison: null,
    log: [],
    playbackHour: -1,
    playbackTimer: null,
    isRunning: false,
    nextId: 1,
    lastRun: null,
    charts: {},
    exportLocks: {},
    submitGuardUntil: 0
  };

  // SECTION: storage
  function safe(fn, fallback) {
    try {
      return fn();
    } catch (error) {
      console.error(error);
      showToast("Something unexpected happened. Your data is safe. Please try again.");
      return fallback;
    }
  }

  function showToast(message) {
    const toast = $("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove("show"), 4000);
  }

  function announce(message) {
    if (!$("ariaStatus")) return;
    $("ariaStatus").textContent = "";
    setTimeout(() => { $("ariaStatus").textContent = message; }, 10);
  }

  function cleanName(value) {
    return String(value).replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  }

  function validateStoredAppliances(items) {
    if (!Array.isArray(items)) return [];
    const names = new Set();
    const ids = new Set();
    const clean = [];
    let nextId = 1;
    items.slice(0, 40).forEach((item) => {
      if (!item || typeof item !== "object") return;
      const name = typeof item.name === "string" ? cleanName(item.name).slice(0, 50) : "";
      const watts = item.watts;
      const hours = item.hours;
      const start = item.start;
      const id = item.id;
      if (!name || name.length > 50 || names.has(name.toLowerCase()) ||
          !Number.isInteger(watts) || watts < 1 || watts > 100000 ||
          !Number.isInteger(hours) || hours < 1 || hours > 24 ||
          !Number.isInteger(start) || start < 0 || start > 23 ||
          !Object.prototype.hasOwnProperty.call(PRIORITIES, item.priority)) return;
      names.add(name.toLowerCase());
      let useId = Number.isInteger(id) && id > 0 && !ids.has(id) ? id : nextId;
      while (ids.has(useId)) useId++;
      ids.add(useId);
      clean.push({ id: useId, name, watts, hours, start, priority: item.priority });
      nextId = Math.max(nextId, useId + 1);
    });
    state.nextId = nextId;
    return clean;
  }

  function loadState() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (_) {
      $("storageNotice").hidden = false;
      raw = null;
    }
    if (raw === null) return;
    let saved;
    try {
      saved = JSON.parse(raw);
    } catch (_) {
      saved = null;
    }
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    state.appliances = validateStoredAppliances(saved.appliances);
    if (Number.isInteger(saved.nextId) && saved.nextId > state.nextId) state.nextId = saved.nextId;
    if (Number.isInteger(saved.limit) && saved.limit > 0 && saved.limit <= 100000) state.limit = saved.limit;
    if (typeof saved.tariff === "number" && Number.isFinite(saved.tariff) && saved.tariff > 0 && saved.tariff <= 100000) state.tariff = saved.tariff;
    if (typeof saved.currency === "string" && saved.currency.trim().length >= 1 && saved.currency.trim().length <= 12) state.currency = saved.currency.trim();
    if (saved.algorithm === "priority" || saved.algorithm === "sjf") state.algorithm = saved.algorithm;
    if (typeof saved.aging === "boolean") state.aging = saved.aging;
    if (Number.isInteger(saved.agingRate) && saved.agingRate >= 1 && saved.agingRate <= 24) state.agingRate = saved.agingRate;
    if (saved.theme === "dark" || saved.theme === "light") state.theme = saved.theme;
    if (saved.lastRun && typeof saved.lastRun === "object" && (saved.lastRun.algorithm === "priority" || saved.lastRun.algorithm === "sjf")) {
      state.lastRun = { algorithm: saved.lastRun.algorithm };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        appliances: state.appliances,
        nextId: state.nextId,
        limit: state.limit,
        tariff: state.tariff,
        currency: state.currency,
        algorithm: state.algorithm,
        aging: state.aging,
        agingRate: state.agingRate,
        theme: state.theme,
        lastRun: state.lastRun
      }));
      $("storageNotice").hidden = true;
    } catch (_) {
      $("storageNotice").hidden = false;
    }
  }

  // SECTION: validation
  function setError(inputId, errorId, message) {
    const input = $(inputId);
    const error = $(errorId);
    if (input) input.classList.toggle("invalid", Boolean(message));
    if (error) error.textContent = message || "";
  }

  function clearFormErrors() {
    ["nameError", "wattsError", "hoursError", "priorityError", "startError"].forEach((id) => { $(id).textContent = ""; });
    ["applianceName", "applianceWatts", "applianceHours", "appliancePriority", "applianceStart"].forEach((id) => $(id).classList.remove("invalid"));
  }

  function validateApplianceForm() {
    clearFormErrors();
    const name = cleanName($("applianceName").value);
    const wattsRaw = $("applianceWatts").value;
    const hoursRaw = $("applianceHours").value;
    const startRaw = $("applianceStart").value;
    const priority = $("appliancePriority").value;
    let valid = true;
    let firstError = "";

    const editId = $("editId").value ? Number($("editId").value) : null;
    if (!name) { setError("applianceName", "nameError", "Enter an appliance name."); firstError ||= "Enter an appliance name."; valid = false; }
    else if (name.length > 50) { setError("applianceName", "nameError", "Name must be 50 characters or fewer."); firstError ||= "Name must be 50 characters or fewer."; valid = false; }
    else if (state.appliances.some((item) => item.id !== editId && item.name.toLowerCase() === name.toLowerCase())) {
      setError("applianceName", "nameError", "This name is already in use."); firstError ||= "This name is already in use."; valid = false;
    }

    const watts = Number(wattsRaw);
    if (wattsRaw.trim() === "" || !Number.isFinite(watts) || watts <= 0) {
      setError("applianceWatts", "wattsError", "Enter a power rating greater than 0."); firstError ||= "Enter a power rating greater than 0."; valid = false;
    } else if (!Number.isInteger(watts)) {
      setError("applianceWatts", "wattsError", "Power rating must be a whole number."); firstError ||= "Power rating must be a whole number."; valid = false;
    } else if (watts > 100000) {
      setError("applianceWatts", "wattsError", "Power rating cannot exceed 100,000 W."); firstError ||= "Power rating cannot exceed 100,000 W."; valid = false;
    }

    const hours = Number(hoursRaw);
    if (hoursRaw.trim() === "" || !Number.isFinite(hours) || hours <= 0) {
      setError("applianceHours", "hoursError", "Enter operating hours of at least 1."); firstError ||= "Enter operating hours of at least 1."; valid = false;
    } else if (!Number.isInteger(hours)) {
      setError("applianceHours", "hoursError", "Hours must be a whole number."); firstError ||= "Hours must be a whole number."; valid = false;
    } else if (hours > 24) {
      setError("applianceHours", "hoursError", "Operating hours cannot exceed 24."); firstError ||= "Operating hours cannot exceed 24."; valid = false;
    }

    const start = Number(startRaw);
    if (startRaw.trim() === "" || !Number.isFinite(start) || !Number.isInteger(start) || start < 0 || start > 23) {
      setError("applianceStart", "startError", "Start hour must be a whole number from 0 to 23."); firstError ||= "Start hour must be a whole number from 0 to 23."; valid = false;
    }
    if (!Object.prototype.hasOwnProperty.call(PRIORITIES, priority)) { setError("appliancePriority", "priorityError", "Choose a valid priority."); firstError ||= "Choose a valid priority."; valid = false; }
    if (!valid) {
      $("formStatus").textContent = "Please fix the highlighted fields.";
      announce(firstError);
      return null;
    }
    return { name, watts, hours, priority, start };
  }

  function validateSettings(showErrors) {
    const limitRaw = $("powerLimit").value;
    const tariffRaw = $("tariff").value;
    const currency = $("currencyLabel").value;
    const agingRaw = $("agingRate").value;
    const limit = Number(limitRaw);
    const tariff = Number(tariffRaw);
    const agingRate = Number(agingRaw);
    let firstError = "";
    let valid = true;
    if (limitRaw.trim() === "" || !Number.isFinite(limit) || limit <= 0 || limit > 100000) {
      const message = "Power limit must be greater than 0 and at most 100000 W.";
      if (showErrors) setError("powerLimit", "limitError", message); firstError ||= message; valid = false;
    } else if (showErrors) setError("powerLimit", "limitError", "");
    if (tariffRaw.trim() === "" || !Number.isFinite(tariff) || tariff <= 0 || tariff > 100000) {
      const message = "Tariff must be greater than 0 and at most 100000.";
      if (showErrors) setError("tariff", "tariffError", message); firstError ||= message; valid = false;
    } else if (showErrors) setError("tariff", "tariffError", "");
    const currencyValue = currency.trim();
    if (!currencyValue || currencyValue.length > 12) {
      const message = "Currency label must contain 1 to 12 characters.";
      if (showErrors) setError("currencyLabel", "currencyError", message); firstError ||= message; valid = false;
    } else if (showErrors) setError("currencyLabel", "currencyError", "");
    if (agingRaw.trim() === "" || !Number.isInteger(agingRate) || agingRate < 1 || agingRate > 24) {
      const message = "Aging rate must be a whole number from 1 to 24.";
      if (showErrors) setError("agingRate", "agingError", message); firstError ||= message; valid = false;
    } else if (showErrors) setError("agingRate", "agingError", "");
    if (!valid && showErrors) announce(firstError);
    return valid ? { limit, tariff, currency: currencyValue, agingRate } : null;
  }

  // SECTION: calculations
  function applianceEnergy(item) { return item.watts * item.hours / 1000; }
  function applianceCost(item) { return applianceEnergy(item) * state.tariff; }

  function peakConcurrentDemand(items, limitPriority) {
    let peak = 0;
    let peakHour = 0;
    for (let hour = 0; hour < 24; hour++) {
      const demand = items.reduce((sum, item) => {
        if (limitPriority && item.priority !== "Essential") return sum;
        return hour >= item.start && hour < item.start + item.hours ? sum + item.watts : sum;
      }, 0);
      if (demand > peak) { peak = demand; peakHour = hour; }
    }
    return { peak, peakHour };
  }

  function getSuggestion() {
    if (!state.appliances.length) return "Add appliances to receive a suggestion.";
    const peak = peakConcurrentDemand(state.appliances, false).peak;
    if (peak <= state.limit) return "No scheduling is needed because all appliances can run within the power limit; you may still run either algorithm.";
    const mixed = new Set(state.appliances.map((item) => item.priority)).size > 1;
    const hasEssential = state.appliances.some((item) => item.priority === "Essential");
    if (mixed && hasEssential) return "Priority Scheduling is suggested: demand exceeds the limit and mixed priorities include Essential appliances.";
    return "SJF is suggested: the demand is in shortage, but priorities are equal or no Essential appliance has to be protected.";
  }

  function updateSummary() {
    const energy = state.appliances.reduce((sum, item) => sum + applianceEnergy(item), 0);
    const bill = energy * state.tariff;
    const demand = peakConcurrentDemand(state.appliances, false).peak;
    $("totalEnergy").textContent = `${energy.toFixed(3)} kWh`;
    $("estimatedBill").textContent = `${state.currency} ${bill.toFixed(2)}`;
    $("demandLimit").textContent = `${demand.toLocaleString()} / ${state.limit.toLocaleString()} W`;
    $("applianceCount").textContent = String(state.appliances.length);
    $("suggestionText").textContent = getSuggestion();
    $("limitChip").textContent = demand <= state.limit ? "Within limit" : "Over limit: load shedding needed";

    const alerts = [];
    const essentialPeak = peakConcurrentDemand(state.appliances, true);
    if (essentialPeak.peak > state.limit) alerts.push(`Essential appliances alone need up to ${essentialPeak.peak.toLocaleString()} W at ${String(essentialPeak.peakHour).padStart(2, "0")}:00, above your ${state.limit.toLocaleString()} W limit. Some essential loads will be shed.`);
    state.appliances.forEach((item) => {
      if (item.watts > state.limit) alerts.push(`${item.name} needs ${item.watts.toLocaleString()} W, more than your ${state.limit.toLocaleString()} W limit, so it can never run.`);
      if (item.start + item.hours > 24) alerts.push(`${item.name} needs ${item.hours} h from ${String(item.start).padStart(2, "0")}:00, but only ${24 - item.start} h fit in this 24-hour day. The rest will be reported as unfinished.`);
    });
    const container = $("alerts");
    container.textContent = "";
    alerts.forEach((message) => {
      const div = document.createElement("div");
      div.className = "alert";
      div.textContent = message;
      container.appendChild(div);
    });
  }

  // SECTION: shared scheduling helpers
  function fitReadyAppliances(ready, remainingPower) {
    const on = [];
    const shed = [];
    let used = 0;
    ready.forEach((item) => {
      if (item.watts <= remainingPower - used) { on.push(item); used += item.watts; }
      else shed.push(item);
    });
    return { on, shed, used };
  }

  function applianceHourState(item, hour, onSet) {
    if (hour < item.start) return "NOT_STARTED";
    if (onSet.includes(item)) return "ON";
    if (item.remaining <= 0) return "FINISHED";
    return "WAITING";
  }

  function rankPriority(ready) {
    ready.sort((a, b) =>
      (b.effectivePriority - a.effectivePriority) ||
      (a.remaining - b.remaining) ||
      (a.start - b.start) ||
      a.name.localeCompare(b.name) ||
      (a.id - b.id)
    );
  }

  function rankSjf(ready) {
    ready.sort((a, b) =>
      (a.effectiveRemaining - b.effectiveRemaining) ||
      (PRIORITIES[b.priority] - PRIORITIES[a.priority]) ||
      (a.start - b.start) ||
      a.name.localeCompare(b.name) ||
      (a.id - b.id)
    );
  }

  // SECTION: scheduler engine
  function runSchedule(algorithm, appliances, limit, agingEnabled, agingRate) {
    const work = appliances.map((item) => ({ ...item, remaining: item.hours, waited: 0, powered: 0, waitingSlots: 0 }));
    const timeline = [];
    const log = [];
    const previous = Object.fromEntries(work.map((item) => [item.id, "NOT_STARTED"]));
    let previousDemandOver = false;

    for (let hour = 0; hour < 24; hour++) {
      const ready = work.filter((item) => hour >= item.start && item.remaining > 0);
      const demand = ready.reduce((sum, item) => sum + item.watts, 0);
      const demandOver = demand > limit;
      if (demandOver && !previousDemandOver) log.push(`Hour ${hour}: Demand ${demand} W exceeds the ${limit} W limit. Load shedding starts.`);
      if (!demandOver && previousDemandOver) log.push(`Hour ${hour}: Demand ${demand} W is back within the limit.`);
      previousDemandOver = demandOver;

      work.forEach((item) => {
        if (hour === item.start && item.watts > limit) {
          log.push(`Hour ${hour}: ${item.name} needs ${item.watts} W, more than the ${limit} W limit, so it can never run.`);
        }
      });

      ready.forEach((item) => {
        const boost = agingEnabled ? Math.floor(item.waited / agingRate) : 0;
        if (algorithm === "priority") {
          const oldEffective = item.priority === "Essential" ? 3 : Math.min(2, PRIORITIES[item.priority] + Math.max(0, Math.floor(Math.max(0, item.waited - agingRate) / agingRate)));
          const effective = item.priority === "Essential" ? 3 : Math.min(2, PRIORITIES[item.priority] + boost);
          item.effectivePriority = effective;
          if (agingEnabled && effective !== oldEffective) {
            const oldName = Object.keys(PRIORITIES).find((key) => PRIORITIES[key] === oldEffective) || item.priority;
            const newName = effective === 3 ? "Essential" : effective === 2 ? "Normal" : "Low";
            log.push(`Hour ${hour}: ${item.name} waited ${item.waited} h, priority raised from ${oldName} to ${newName}.`);
          }
        } else {
          item.effectiveRemaining = Math.max(1, item.remaining - boost);
          const previousBoost = agingEnabled ? Math.floor(Math.max(0, item.waited - agingRate) / agingRate) : 0;
          if (agingEnabled && boost > previousBoost) log.push(`Hour ${hour}: ${item.name} waited ${item.waited} h, ranked as 1 h shorter.`);
        }
      });
      if (algorithm === "priority") rankPriority(ready); else rankSjf(ready);

      const fit = fitReadyAppliances(ready, limit);
      fit.on.forEach((item) => {
        const before = previous[item.id];
        log.push(before === "WAITING"
          ? `Hour ${hour}: ${item.name} switched back on (${item.watts} W).`
          : `Hour ${hour}: ${item.name} switched on (${item.watts} W).`);
        item.remaining -= 1;
        item.powered += 1;
        if (item.remaining === 0) log.push(`Hour ${hour}: ${item.name} finished its ${item.hours} h run.`);
      });

      fit.shed.forEach((item) => {
        item.waited += 1;
        item.waitingSlots += 1;
        const free = Math.max(0, limit - fit.used);
        if (previous[item.id] === "NOT_STARTED" || previous[item.id] === undefined) {
          log.push(`Hour ${hour}: ${item.name} cannot start. It needs ${item.watts} W but only ${free} W is free.`);
        } else {
          log.push(`Hour ${hour}: ${item.name} shed. It needs ${item.watts} W but only ${free} W is free.`);
        }
      });

      const states = {};
      work.forEach((item) => {
        states[item.id] = applianceHourState(item, hour, fit.on);
        previous[item.id] = states[item.id];
      });
      timeline.push({ hour, demand, used: fit.used, states, on: fit.on.map((item) => item.id), waiting: fit.shed.map((item) => item.id) });
    }

    const shedHours = work.reduce((sum, item) => sum + item.waitingSlots, 0);
    const deliveredEnergy = work.reduce((sum, item) => sum + item.powered * item.watts / 1000, 0);
    const demandedEnergy = work.reduce((sum, item) => sum + applianceEnergy(item), 0);
    const essential = work.filter((item) => item.priority === "Essential");
    const essentialUptimePercent = essential.length
      ? essential.reduce((sum, item) => sum + (item.powered / item.hours), 0) / essential.length * 100
      : 0;
    const essentialById = Object.fromEntries(essential.map((item) => [item.id, item.powered]));

    return {
      algorithm,
      timeline,
      averageWaiting: work.length ? shedHours / work.length : 0,
      shedHours,
      completed: work.filter((item) => item.remaining === 0).length,
      demandedEnergy,
      deliveredEnergy,
      deliveredPercent: demandedEnergy ? deliveredEnergy / demandedEnergy * 100 : 0,
      cost: deliveredEnergy * state.tariff,
      essentialUptimePercent,
      essentialById,
      essentialUptimeText: essential.length ? essential.map((item) => `${item.name}: ${item.powered} of ${item.hours} h`).join("<br>") : "No essential appliances",
      work,
      log: log.slice(0,300).sort((a,b) => {
        const ah = Number(a.match(/^Hour (\d+)/)?.[1] || 0);
        const bh = Number(b.match(/^Hour (\d+)/)?.[1] || 0);
        return ah-bh || a.localeCompare(b);
      }),
      waitingById: Object.fromEntries(work.map((item) => [item.id, item.waitingSlots]))
    };
  }

  // SECTION: thin scheduler functions
  function priorityScheduler(appliances, powerLimit, agingEnabled, agingRate) {
    return runSchedule("priority", appliances, powerLimit, agingEnabled, agingRate);
  }

  function sjfScheduler(appliances, powerLimit, agingEnabled, agingRate) {
    return runSchedule("sjf", appliances, powerLimit, agingEnabled, agingRate);
  }

  // SECTION: rendering
  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
  }

  function updateControls() {
    const hasResult = state.result !== null;
    const playing = state.isRunning;
    const hour = state.playbackHour;
    $("runButton").disabled = playing || (state.appliances.length === 0);
    $("pauseButton").disabled = !playing;
    $("playButton").disabled = !hasResult || playing;
    $("stepButton").disabled = !hasResult || playing || hour === 23;
    $("skipButton").disabled = !hasResult || playing || hour === 23;
    $("resetButton").disabled = !hasResult;
    $("exportJson").disabled = !hasResult || playing;
    $("exportCsv").disabled = !hasResult || playing;
    $("compareButton").disabled = playing;
    $("clearButton").disabled = playing;
    $("presetButton").disabled = playing;
    ["applianceName","applianceWatts","applianceHours","appliancePriority","applianceStart","submitAppliance","cancelEdit","powerLimit","tariff","currencyLabel","algorithmSelect","agingToggle","agingRate","speedSelect"].forEach((id) => {
      if (!$(id)) return;
      if (id === "speedSelect") $(id).disabled = false;
      else $(id).disabled = playing;
    });
    document.querySelectorAll(".action-button").forEach((button) => { button.disabled = playing; });
  }

  function renderAppliances() {
    const tbody = $("applianceTableBody");
    tbody.textContent = "";
    $("emptyAppliances").hidden = state.appliances.length > 0;
    $("tableWrap").hidden = state.appliances.length === 0;
    if (!state.appliances.length) { updateSummary(); updateControls(); return; }

    const sorted = [...state.appliances].sort((a, b) => {
      const av = state.sort.key === "cost" ? applianceCost(a) : applianceEnergy(a);
      const bv = state.sort.key === "cost" ? applianceCost(b) : applianceEnergy(b);
      if (av === bv) return a.id - b.id;
      return state.sort.direction === "asc" ? av - bv : bv - av;
    });
    const top = state.appliances.length >= 2
      ? [...state.appliances].sort((a, b) => applianceEnergy(b) - applianceEnergy(a) || a.id - b.id)[0]
      : null;

    sorted.forEach((item) => {
      const tr = document.createElement("tr");
      if (top && item.id === top.id) tr.className = "top-consumer";
      tr.innerHTML =
        `<td>${escapeHTML(item.name)}${top && item.id === top.id ? ' <span title="Top consumer">★</span>' : ""}</td>` +
        `<td>${item.watts.toLocaleString()} W</td><td>${item.hours} h</td><td>${escapeHTML(item.priority)}</td><td>${item.start}</td>` +
        `<td>${applianceEnergy(item).toFixed(3)} kWh</td><td>${escapeHTML(state.currency)} ${applianceCost(item).toFixed(2)}</td>` +
        `<td><button class="action-button edit" type="button" data-action="edit" data-id="${item.id}">Edit</button> ` +
        `<button class="action-button delete" type="button" data-action="delete" data-id="${item.id}">Delete</button></td>`;
      tbody.appendChild(tr);
    });

    const totalWatts = state.appliances.reduce((sum, item) => sum + item.watts, 0);
    const totalEnergy = state.appliances.reduce((sum, item) => sum + applianceEnergy(item), 0);
    const totalCost = state.appliances.reduce((sum, item) => sum + applianceCost(item), 0);
    const totals = document.createElement("tr");
    totals.className = "table-totals";
    totals.innerHTML = `<td>${state.appliances.length} appliances</td><td>${totalWatts.toLocaleString()} W total</td><td></td><td></td><td></td>` +
      `<td>${totalEnergy.toFixed(3)} kWh</td><td>${escapeHTML(state.currency)} ${totalCost.toFixed(2)}</td><td></td>`;
    tbody.appendChild(totals);
    updateSummary();
    updateControls();
  }

  function renderTimeline(result) {
    const header = $("timelineHeader");
    const body = $("timelineBody");
    header.textContent = "";
    body.textContent = "";
    if (!result) {
      $("timelineEmpty").hidden = false;
      $("timelineContent").hidden = true;
      $("currentHour").textContent = "—";
      return;
    }
    $("timelineEmpty").hidden = true;
    $("timelineContent").hidden = false;
    const nameHeader = document.createElement("th");
    nameHeader.textContent = "Appliance";
    header.appendChild(nameHeader);
    for (let hour = 0; hour < 24; hour++) {
      const th = document.createElement("th");
      th.textContent = String(hour);
      if (hour === state.playbackHour) th.className = "current-hour";
      header.appendChild(th);
    }
    state.appliances.forEach((item) => {
      const tr = document.createElement("tr");
      const name = document.createElement("td");
      name.textContent = `${item.name} (${item.watts}W)`;
      tr.appendChild(name);
      result.timeline.forEach((slot) => {
        const td = document.createElement("td");
        if (slot.hour <= state.playbackHour) {
          const status = slot.states[item.id];
          td.textContent = status === "ON" ? "ON" : status === "WAITING" ? "WAIT" : status === "NOT_STARTED" ? "–" : "FIN";
          td.className = status === "ON" ? "state-on" : status === "WAITING" ? "state-waiting" : status === "NOT_STARTED" ? "state-idle" : "state-finished";
        } else {
          td.textContent = "";
          td.className = "state-future";
        }
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    $("currentHour").textContent = state.playbackHour >= 0 ? String(state.playbackHour) : "—";
  }

  function renderStatistics(result) {
    if (!result) {
      ["statWait","statShed","statEssential","statDemand","statCompleted","statDelivered","statCost","statAlgorithm","statUnfinished"].forEach((id) => $(id).textContent = "—");
      $("perApplianceBody").textContent = "";
      return;
    }
    $("statWait").textContent = `${result.averageWaiting.toFixed(2)} h`;
    $("statShed").textContent = `${result.shedHours} slots`;
    $("statEssential").textContent = "";
    const essentialItems = result.work.filter((item) => item.priority === "Essential");
    if (!essentialItems.length) {
      $("statEssential").textContent = "No essential appliances";
    } else {
      essentialItems.forEach((item, index) => {
        if (index > 0) $("statEssential").appendChild(document.createElement("br"));
        $("statEssential").appendChild(document.createTextNode(`${item.name}: ${item.powered} of ${item.hours} h`));
      });
      $("statEssential").appendChild(document.createElement("br"));
      $("statEssential").appendChild(document.createTextNode(`${result.essentialUptimePercent.toFixed(1)}%`));
    }
    $("statDemand").textContent = `${result.deliveredPercent.toFixed(1)}%`;
    $("statCompleted").textContent = `${result.completed} / ${state.appliances.length}`;
    $("statDelivered").textContent = `${result.deliveredEnergy.toFixed(3)} kWh`;
    $("statCost").textContent = `${state.currency} ${result.cost.toFixed(2)}`;
    $("statAlgorithm").textContent = result.algorithm === "sjf" ? "SJF" : "Priority";
    $("statUnfinished").textContent = `${result.work.reduce((sum, item) => sum + (item.hours - item.powered), 0)} h`;

    const body = $("perApplianceBody");
    body.textContent = "";
    result.work.forEach((item) => {
      const unfinished = item.hours - item.powered;
      let outcome = unfinished === 0 ? "Completed" : unfinished > 0 ? `Unfinished (${unfinished} h short)` : "Completed";
      if (item.powered === 0) outcome = item.watts > state.limit ? "Never fits the limit" : "Never ran";
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${escapeHTML(item.name)}</td><td>${escapeHTML(item.priority)}</td><td>${item.hours}</td><td>${item.powered}</td><td>${item.waitingSlots}</td><td>${outcome}</td>`;
      body.appendChild(tr);
    });
  }

  function renderLog() {
    const log = $("eventLog");
    log.textContent = "";
    if (!state.log.length) {
      const p = document.createElement("p");
      p.className = "log-empty";
      p.textContent = "No events yet. Run a simulation.";
      log.appendChild(p);
      return;
    }
    state.log.forEach((event) => {
      const p = document.createElement("p");
      p.textContent = event;
      log.appendChild(p);
    });
  }

  function destroyChart(name) {
    if (state.charts[name]) {
      try { state.charts[name].destroy(); } catch (_) {}
      delete state.charts[name];
    }
  }

  function chartsAvailable() { return typeof window.Chart === "function"; }

  function setChartFallbacks() {
    ["powerFallback","energyFallback","comparisonFallback"].forEach((id) => {
      $(id).textContent = CHART_ERROR;
      $(id).hidden = chartsAvailable();
    });
  }

  function renderCharts() {
    ["power","energy","comparison"].forEach(destroyChart);
    setChartFallbacks();
    if (!chartsAvailable()) {
      $("powerEmpty").hidden = true;
      $("energyEmpty").hidden = true;
      return;
    }
    if (state.result) {
      $("powerEmpty").hidden = true;
      renderChartSafely("power", "powerFallback", () => renderPowerChart(state.result));
    } else {
      clearCanvas("powerChart");
      $("powerFallback").hidden = true;
      $("powerEmpty").textContent = "Run a simulation to see hourly power use, demand and the limit.";
      $("powerEmpty").hidden = false;
    }
    if (state.appliances.length) {
      $("energyEmpty").hidden = true;
      renderChartSafely("energy", "energyFallback", renderEnergyChart);
    } else {
      clearCanvas("energyChart");
      $("energyFallback").hidden = true;
      $("energyEmpty").textContent = "Add appliances to see their estimated energy use and cost.";
      $("energyEmpty").hidden = false;
    }
  }

  function renderChartSafely(chartName, fallbackId, render) {
    try {
      render();
      $(fallbackId).hidden = true;
    } catch (error) {
      console.error(error);
      destroyChart(chartName);
      $(fallbackId).textContent = "This chart could not be displayed. The tables and statistics are still available.";
      $(fallbackId).hidden = false;
    }
  }

  function clearCanvas(id) {
    const canvas = $(id);
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (context) context.clearRect(0, 0, canvas.width, canvas.height);
  }

  function renderPowerChart(result) {
    destroyChart("power");
    state.charts.power = new Chart($("powerChart"), {
      type: "line",
      data: {
        labels: Array.from({ length: 24 }, (_, i) => String(i)),
        datasets: [
          { label:"Power used (W)", data:result.timeline.map((slot) => slot.used), borderColor:"#2d9487", backgroundColor:"rgba(127,255,212,.25)", fill:true, tension:.25 },
          { label:"Power demanded (W)", data:result.timeline.map((slot) => slot.demand), borderColor:"#f0bd55", borderDash:[6,4], pointRadius:0 },
          { label:"Power limit (W)", data:Array(24).fill(state.limit), borderColor:"#d85d5d", borderDash:[6,4], pointRadius:0 }
        ]
      },
      options: { responsive:true, maintainAspectRatio:false, plugins:{ legend:{ position:"bottom" } }, scales:{ y:{ beginAtZero:true } } }
    });
  }

  function renderEnergyChart() {
    destroyChart("energy");
    state.charts.energy = new Chart($("energyChart"), {
      type:"bar",
      data:{
        labels:state.appliances.map((item) => item.name),
        datasets:[
          { label:"Energy (kWh)", data:state.appliances.map(applianceEnergy), backgroundColor:"#2d9487", yAxisID:"y" },
          { label:`Cost (${state.currency})`, data:state.appliances.map(applianceCost), backgroundColor:"#f0bd55", yAxisID:"y1" }
        ]
      },
      options:{ responsive:true, maintainAspectRatio:false, plugins:{ legend:{ position:"bottom" } }, scales:{
        y:{ beginAtZero:true, position:"left", title:{display:true,text:"kWh"} },
        y1:{ beginAtZero:true, position:"right", grid:{drawOnChartArea:false}, title:{display:true,text:"Cost"} }
      }}
    });
  }

  function metricWinner(a, b, direction) {
    if (Math.abs(a - b) < 0.000001) return "Tie";
    return direction === "lower" ? (a < b ? "Priority" : "SJF") : (a > b ? "Priority" : "SJF");
  }

  function renderComparison(comparison) {
    if (!comparison) {
      $("comparisonEmpty").hidden = false;
      $("comparisonContent").hidden = true;
      destroyChart("comparison");
      return;
    }
    $("comparisonEmpty").hidden = true;
    $("comparisonContent").hidden = false;
    const priorityEssential = comparison.priority.essentialUptimePercent;
    const sjfEssential = comparison.sjf.essentialUptimePercent;
    const priorityCompleted = state.appliances.length ? comparison.priority.completed / state.appliances.length * 100 : 0;
    const sjfCompleted = state.appliances.length ? comparison.sjf.completed / state.appliances.length * 100 : 0;
    const rows = [
      ["Average waiting time", `${comparison.priority.averageWaiting.toFixed(2)} h`, `${comparison.sjf.averageWaiting.toFixed(2)} h`, metricWinner(comparison.priority.averageWaiting, comparison.sjf.averageWaiting, "lower")],
      ["Total shed hours", `${comparison.priority.shedHours}`, `${comparison.sjf.shedHours}`, metricWinner(comparison.priority.shedHours, comparison.sjf.shedHours, "lower")],
      ["Essential uptime", `${priorityEssential.toFixed(1)}%`, `${sjfEssential.toFixed(1)}%`, metricWinner(priorityEssential, sjfEssential, "higher")],
      ["Appliances completed", `${comparison.priority.completed}`, `${comparison.sjf.completed}`, metricWinner(comparison.priority.completed, comparison.sjf.completed, "higher")],
      ["Energy delivered", `${comparison.priority.deliveredEnergy.toFixed(3)} kWh`, `${comparison.sjf.deliveredEnergy.toFixed(3)} kWh`, metricWinner(comparison.priority.deliveredEnergy, comparison.sjf.deliveredEnergy, "higher")],
      ["Demand served", `${comparison.priority.deliveredPercent.toFixed(1)}%`, `${comparison.sjf.deliveredPercent.toFixed(1)}%`, metricWinner(comparison.priority.deliveredPercent, comparison.sjf.deliveredPercent, "higher")]
    ];
    const body = $("comparisonBody");
    body.textContent = "";
    rows.forEach((row) => {
      const tr = document.createElement("tr");
      row.forEach((cell) => { const td = document.createElement("td"); td.textContent = cell; tr.appendChild(td); });
      body.appendChild(tr);
    });
    if (chartsAvailable()) {
      destroyChart("comparison");
      state.charts.comparison = new Chart($("comparisonChart"), {
        type:"bar",
        data:{
          labels:["Essential uptime %","Demand served %","Appliances completed %"],
          datasets:[
            { label:"Priority", data:[priorityEssential,comparison.priority.deliveredPercent,priorityCompleted], backgroundColor:"#2d9487" },
            { label:"SJF", data:[sjfEssential,comparison.sjf.deliveredPercent,sjfCompleted], backgroundColor:"#f0bd55" }
          ]
        },
        options:{ responsive:true, maintainAspectRatio:false, plugins:{legend:{position:"bottom"}}, scales:{y:{beginAtZero:true,max:100,title:{display:true,text:"Percent"}}} }
      });
    }
  }

  // SECTION: playback and stale results
  function stopPlayback() {
    if (state.playbackTimer) { clearInterval(state.playbackTimer); state.playbackTimer = null; }
  }

  function invalidateResults() {
    stopPlayback();
    state.isRunning = false;
    state.result = null;
    state.comparison = null;
    state.log = [];
    state.playbackHour = -1;
    state.lastRun = null;
    renderTimeline(null);
    renderStatistics(null);
    renderLog();
    renderComparison(null);
    renderCharts();
    updateSummary();
    updateControls();
    saveState();
  }

  function showPlaybackHour(hour) {
    if (!state.result) return;
    state.playbackHour = Math.max(-1, Math.min(23, hour));
    renderTimeline(state.result);
    updateControls();
  }

  function timerFinished() {
    stopPlayback();
    state.isRunning = false;
    state.playbackHour = 23;
    showPlaybackHour(23);
    updateControls();
    announce("Simulation finished.");
  }

  function stepPlayback() {
    if (!state.result || state.isRunning) return;
    if (state.playbackHour >= 23) return;
    showPlaybackHour(state.playbackHour + 1);
  }

  function skipPlayback() {
    if (!state.result || state.isRunning) return;
    stopPlayback();
    state.isRunning = false;
    showPlaybackHour(23);
    updateControls();
  }

  function startTimer() {
    stopPlayback();
    if (!state.result) return;
    state.isRunning = true;
    updateControls();
    const tick = () => {
      if (state.playbackHour >= 22) timerFinished();
      else showPlaybackHour(state.playbackHour + 1);
    };
    tick();
    if (state.isRunning) {
      const speed = Number($("speedSelect").value);
      state.playbackTimer = setInterval(tick, Number.isFinite(speed) && speed > 0 ? speed : 800);
    }
  }

  function playPlayback() {
    if (!state.result || state.isRunning) return;
    if (state.playbackHour === 23) state.playbackHour = -1;
    startTimer();
  }

  function pausePlayback() {
    if (!state.isRunning) return;
    stopPlayback();
    state.isRunning = false;
    updateControls();
    announce("Simulation paused.");
  }

  function resetPlayback() {
    if (!state.result) return;
    stopPlayback();
    state.isRunning = false;
    state.playbackHour = -1;
    renderTimeline(state.result);
    updateControls();
    announce("Simulation reset.");
  }

  function buildEventLog(result) {
    return result ? result.log : [];
  }

  function runSimulation(algorithm) {
    if (state.isRunning) return null;
    if (!state.appliances.length) { showToast("Add at least one appliance before running."); return null; }
    if (!validateSettings(true)) { showToast("Fix the settings before running."); return null; }
    const result = algorithm === "sjf"
      ? sjfScheduler(state.appliances, state.limit, state.aging, state.agingRate)
      : priorityScheduler(state.appliances, state.limit, state.aging, state.agingRate);
    state.result = result;
    state.comparison = null;
    state.log = result.log || [];
    state.playbackHour = -1;
    state.lastRun = { algorithm };
    renderStatistics(result);
    renderTimeline(result);
    renderLog();
    renderComparison(null);
    renderCharts();
    updateSummary();
    updateControls();
    saveState();
    announce("Simulation started.");
    state.playbackHour = -1;
    startTimer();
    return result;
  }

  function runComparison() {
    if (state.isRunning) return;
    if (!state.appliances.length) { showToast("Add at least one appliance before comparing."); renderComparison(null); return; }
    const settings = validateSettings(true);
    if (!settings) return;
    state.limit = settings.limit;
    state.tariff = settings.tariff;
    state.currency = settings.currency;
    state.agingRate = settings.agingRate;
    const priority = priorityScheduler(state.appliances, state.limit, state.aging, state.agingRate);
    const sjf = sjfScheduler(state.appliances, state.limit, state.aging, state.agingRate);
    state.comparison = { priority, sjf };
    renderComparison(state.comparison);
    updateControls();
    saveState();
    announce("Comparison complete.");
  }

  function downloadFile(filename, content, type) {
    try {
      const blob = new Blob([content], { type });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 100);
    } catch (_) { showToast("Export could not be started."); }
  }

  function guardExport(id) {
    const now = Date.now();
    if (state.exportLocks[id] && now - state.exportLocks[id] < 700) return false;
    state.exportLocks[id] = now;
    return true;
  }

  function exportJSON() {
    if (!guardExport("json")) return;
    if (!state.result) { showToast("Run a simulation first, then export the results."); return; }
    const appliances = state.result.work.map((item) => {
      const unfinished = item.hours - item.powered;
      let resultName = unfinished === 0 ? "Completed" : `Unfinished (${unfinished} h short)`;
      if (item.powered === 0) resultName = item.watts > state.limit ? "Never fits the limit" : "Never ran";
      return { ...item, hoursPowered: item.powered, hoursWaited: item.waitingSlots, unfinishedHours: unfinished, result: resultName };
    });
    const payload = {
      settings:{ limit:state.limit, tariff:state.tariff, currency:state.currency, algorithm:state.result.algorithm, aging:state.aging, agingRate:state.agingRate },
      appliances,
      statistics:{
        averageWaiting:state.result.averageWaiting, shedHours:state.result.shedHours,
        essentialUptimePercent:state.result.essentialUptimePercent,
        demandServedPercent:state.result.deliveredPercent, completed:state.result.completed,
        deliveredEnergyKWh:state.result.deliveredEnergy, cost:state.result.cost,
        unfinishedHours:state.result.work.reduce((sum,item)=>sum+item.hours-item.powered,0)
      },
      hourlyTimeline:state.result.timeline.map((slot)=>({hour:slot.hour,demand:slot.demand,used:slot.used,on:slot.on.map((id)=>state.appliances.find((item)=>item.id===id)?.name).filter(Boolean),waiting:slot.waiting.map((id)=>state.appliances.find((item)=>item.id===id)?.name).filter(Boolean)})),
      log:state.log
    };
    downloadFile("ecopower-results.json", JSON.stringify(payload,null,2), "application/json");
  }

  function csvCell(value) {
    let text = String(value);
    if (/^[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function exportCSV() {
    if (!guardExport("csv")) return;
    if (!state.result) { showToast("Run a simulation first, then export the results."); return; }
    const section1 = [
      ["Name","Watts","Hours","Priority","Start hour","Hours powered","Hours waited","Completed (yes/no)","Energy delivered kWh","Cost"]
    ];
    state.result.work.forEach((item) => {
      const delivered = item.powered * item.watts / 1000;
      section1.push([item.name,item.watts,item.hours,item.priority,item.start,item.powered,item.waitingSlots,item.remaining===0?"yes":"no",delivered.toFixed(3),(delivered*state.tariff).toFixed(2)]);
    });
    const section2 = [["Hour","Demand W","Supplied W","On","Waiting"]];
    state.result.timeline.forEach((slot) => {
      const onNames = slot.on.map((id) => state.appliances.find((item) => item.id === id)?.name).filter(Boolean).join("; ");
      const waitingNames = slot.waiting.map((id) => state.appliances.find((item) => item.id === id)?.name).filter(Boolean).join("; ");
      section2.push([slot.hour,slot.demand,slot.used,onNames,waitingNames]);
    });
    const csv = "\ufeff" + [...section1, [], ...section2].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
    downloadFile("ecopower-results.csv", csv, "text/csv;charset=utf-8");
  }

  // SECTION: event handlers
  function resetForm() {
    $("editId").value = "";
    $("applianceName").value = "";
    $("applianceWatts").value = "";
    $("applianceHours").value = "";
    $("appliancePriority").value = "Normal";
    $("applianceStart").value = "0";
    $("submitAppliance").textContent = "Add appliance";
    $("cancelEdit").hidden = true;
    clearFormErrors();
  }

  function onApplianceSubmit(event) {
    event.preventDefault();
    if (state.isRunning) return;
    if (Date.now() < state.submitGuardUntil) return;
    const data = validateApplianceForm();
    if (!data) return;
    const editId = $("editId").value ? Number($("editId").value) : null;
    if (editId !== null) {
      const index = state.appliances.findIndex((item) => item.id === editId);
      if (index < 0) {
        showToast("That appliance no longer exists. Please add it again.");
        resetForm();
        return;
      }
      state.appliances[index] = { ...state.appliances[index], ...data };
      $("formStatus").textContent = "Appliance updated.";
    } else {
      if (state.appliances.length >= 40) { showToast("Maximum of 40 appliances reached."); return; }
      state.appliances.push({ id: state.nextId++, ...data });
      $("formStatus").textContent = "Appliance added.";
    }
    state.submitGuardUntil = Date.now() + 400;
    resetForm();
    invalidateResults();
    renderAppliances();
  }

  function editAppliance(id) {
    if (state.isRunning) return;
    const item = state.appliances.find((candidate) => candidate.id === id);
    if (!item) return;
    $("editId").value = String(item.id);
    $("applianceName").value = item.name;
    $("applianceWatts").value = String(item.watts);
    $("applianceHours").value = String(item.hours);
    $("appliancePriority").value = item.priority;
    $("applianceStart").value = String(item.start);
    $("submitAppliance").textContent = "Save changes";
    $("cancelEdit").hidden = false;
    $("applianceName").focus();
  }

  function deleteAppliance(id) {
    if (state.isRunning) return;
    const item = state.appliances.find((candidate) => candidate.id === id);
    if (!item) return;
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    const editing = $("editId").value && Number($("editId").value) === id;
    state.appliances = state.appliances.filter((candidate) => candidate.id !== id);
    if (editing) resetForm();
    invalidateResults();
    renderAppliances();
  }

  function loadPreset() {
    if (state.isRunning) return;
    if (state.appliances.length && !window.confirm("Replace current appliances with the typical-home preset?")) return;
    state.appliances = [
      { id:state.nextId++, name:"Refrigerator", watts:180, hours:24, priority:"Essential", start:0 },
      { id:state.nextId++, name:"Lights", watts:300, hours:6, priority:"Essential", start:18 },
      { id:state.nextId++, name:"Fans", watts:400, hours:10, priority:"Normal", start:12 },
      { id:state.nextId++, name:"TV", watts:120, hours:5, priority:"Normal", start:16 },
      { id:state.nextId++, name:"AC", watts:1500, hours:8, priority:"Low", start:10 },
      { id:state.nextId++, name:"Iron", watts:1000, hours:2, priority:"Low", start:17 },
      { id:state.nextId++, name:"Water Pump", watts:750, hours:3, priority:"Normal", start:6 }
    ];
    state.limit = 1600;
    state.tariff = 8;
    state.currency = "BDT / Tk";
    $("powerLimit").value = "1600";
    $("tariff").value = "8";
    $("currencyLabel").value = "BDT / Tk";
    resetForm();
    invalidateResults();
    renderAppliances();
  }

  function clearAll() {
    if (state.isRunning) return;
    if (!state.appliances.length) return;
    if (!window.confirm("Clear all appliances? This cannot be undone.")) return;
    state.appliances = [];
    resetForm();
    invalidateResults();
    renderAppliances();
  }

  function restoreSettingField(id, errorId, label, lastValue) {
    $(id).value = String(lastValue);
    setError(id, errorId, "");
    showToast(`Invalid ${label} ignored. Kept ${lastValue}.`);
  }

  function applySettingsFromInputs() {
    if (state.isRunning) return;
    const settings = validateSettings(true);
    if (!settings) return;
    let changed = false;
    if (state.limit !== settings.limit) { state.limit = settings.limit; changed = true; }
    if (state.tariff !== settings.tariff) { state.tariff = settings.tariff; changed = true; }
    if (state.currency !== settings.currency) { state.currency = settings.currency; changed = true; }
    if (state.agingRate !== settings.agingRate) { state.agingRate = settings.agingRate; changed = true; }
    if (changed) invalidateResults();
    else saveState();
  }

  function bindSettingInput(id, errorId, label, getLast) {
    $(id).addEventListener("input", () => safe(() => applySettingsFromInputs()));
    $(id).addEventListener("change", () => safe(() => {
      const settings = validateSettings(true);
      if (!settings) restoreSettingField(id, errorId, label, getLast());
      else applySettingsFromInputs();
    }));
  }

  function updateAgingHelper() {
    $("agingRate").disabled = !state.aging;
    $("agingHelper").textContent = !state.aging
      ? "Off: waiting appliances keep their original rank."
      : state.algorithm === "sjf"
        ? "After every N hours an appliance waits, it is ranked as 1 h shorter."
        : "After every N hours an appliance waits, its priority rises one level (never above Normal).";
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.body.classList.toggle("dark", theme === "dark");
    $("themeIcon").textContent = theme === "dark" ? "☀" : "☾";
    $("themeToggle").setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }

  function bindEvents() {
    $("applianceForm").addEventListener("submit", (event) => safe(() => onApplianceSubmit(event)));
    $("cancelEdit").addEventListener("click", () => safe(resetForm));
    $("applianceTableBody").addEventListener("click", (event) => safe(() => {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      const id = Number(button.dataset.id);
      if (button.dataset.action === "edit") editAppliance(id);
      if (button.dataset.action === "delete") deleteAppliance(id);
    }));
    $("sortEnergy").addEventListener("click", () => safe(() => {
      state.sort = state.sort.key === "energy" && state.sort.direction === "desc" ? {key:"energy",direction:"asc"} : {key:"energy",direction:"desc"};
      renderAppliances();
    }));
    $("sortCost").addEventListener("click", () => safe(() => {
      state.sort = state.sort.key === "cost" && state.sort.direction === "desc" ? {key:"cost",direction:"asc"} : {key:"cost",direction:"desc"};
      renderAppliances();
    }));
    $("presetButton").addEventListener("click", () => safe(loadPreset));
    $("clearButton").addEventListener("click", () => safe(clearAll));

    bindSettingInput("powerLimit","limitError","power limit",()=>state.limit);
    bindSettingInput("tariff","tariffError","tariff",()=>state.tariff);
    bindSettingInput("currencyLabel","currencyError","currency label",()=>state.currency);
    bindSettingInput("agingRate","agingError","aging rate",()=>state.agingRate);
    $("algorithmSelect").addEventListener("change", () => safe(() => {
      if (state.isRunning) return;
      state.algorithm = $("algorithmSelect").value;
      updateAgingHelper();
      invalidateResults();
    }));
    $("agingToggle").addEventListener("change", () => safe(() => {
      if (state.isRunning) return;
      state.aging = $("agingToggle").checked;
      updateAgingHelper();
      invalidateResults();
    }));
    $("runButton").addEventListener("click", () => safe(() => runSimulation($("algorithmSelect").value)));
    $("playButton").addEventListener("click", () => safe(playPlayback));
    $("pauseButton").addEventListener("click", () => safe(pausePlayback));
    $("stepButton").addEventListener("click", () => safe(stepPlayback));
    $("skipButton").addEventListener("click", () => safe(skipPlayback));
    $("resetButton").addEventListener("click", () => safe(resetPlayback));
    $("compareButton").addEventListener("click", () => safe(runComparison));
    $("clearLogButton").addEventListener("click", () => safe(() => { state.log=[]; renderLog(); saveState(); }));
    $("exportJson").addEventListener("click", () => safe(exportJSON));
    $("exportCsv").addEventListener("click", () => safe(exportCSV));
    $("printButton").addEventListener("click", () => safe(() => window.print()));
    $("themeToggle").addEventListener("click", () => safe(() => { applyTheme(state.theme==="dark"?"light":"dark"); saveState(); }));
    $("speedSelect").addEventListener("change", () => safe(() => {
      if (state.isRunning) {
        const speed = Number($("speedSelect").value);
        stopPlayback();
        state.playbackTimer = setInterval(() => {
          if (state.playbackHour >= 22) timerFinished();
          else showPlaybackHour(state.playbackHour + 1);
        }, Number.isFinite(speed) && speed > 0 ? speed : 800);
      }
    }));
    ["applianceName","applianceWatts","applianceHours","appliancePriority","applianceStart"].forEach((id) => {
      $(id).addEventListener("input", () => safe(() => { if ($("applianceForm").querySelector(".invalid")) validateApplianceForm(); }));
    });
  }

  function initialize() {
    loadState();
    $("powerLimit").value = String(state.limit);
    $("tariff").value = String(state.tariff);
    $("currencyLabel").value = state.currency;
    $("algorithmSelect").value = state.algorithm;
    $("agingToggle").checked = state.aging;
    $("agingRate").value = String(state.agingRate);
    updateAgingHelper();
    applyTheme(state.theme);
    bindEvents();
    renderAppliances();
    renderStatistics(null);
    renderLog();
    renderComparison(null);
    renderTimeline(null);
    renderCharts();

    if (state.lastRun && state.appliances.length) {
      const result = state.lastRun.algorithm === "sjf"
        ? sjfScheduler(state.appliances, state.limit, state.aging, state.agingRate)
        : priorityScheduler(state.appliances, state.limit, state.aging, state.agingRate);
      state.result = result;
      state.log = result.log || [];
      state.playbackHour = 23;
      renderTimeline(result);
      renderStatistics(result);
      renderLog();
      renderCharts();
    } else {
      state.result = null;
      state.playbackHour = -1;
    }
    updateSummary();
    updateControls();
  }

  window.addEventListener("error", () => showToast("Something unexpected happened. Your data is safe. Please try again."));
  window.addEventListener("unhandledrejection", () => showToast("Something unexpected happened. Your data is safe. Please try again."));

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => safe(initialize));
  } else {
    safe(initialize);
  }
})();

