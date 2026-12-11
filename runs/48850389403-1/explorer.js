"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const svgNS = "http://www.w3.org/2000/svg";
  const state = {
    passed: { name: "Passed", color: "#00883d", ink: "#fff", symbol: "✓" },
    failed: { name: "Failed", color: "#df302b", ink: "#fff", symbol: "×" },
    blocked: { name: "Blocked", color: "#414141", ink: "#fff", symbol: "!" },
    inconclusive: { name: "Inconclusive", color: "#696969", ink: "#fff", symbol: "?" },
    unstarted: { name: "Unstarted", color: "#eee", ink: "#333", symbol: "–" },
    unknown: { name: "Unknown", color: "#777", ink: "#fff", symbol: "?" },
  };

  let report, selected, byId, hosts, cases, caseNumbers;
  let view = "map";
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const svg = (tag, attrs = {}, text) => {
    const node = document.createElementNS(svgNS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text != null) node.textContent = text;
    return node;
  };
  const list = (xs) => (Array.isArray(xs) ? xs : []);
  const status = (value) => (Object.hasOwn(state, value) ? value : "unknown");
  const count = (n, name) => n + " " + name + (n === 1 ? "" : "s");
  function link(label, source, cls) {
    if (!source) return null;
    let url;
    try {
      url = new URL(source);
    } catch {
      return null;
    }
    if (!["https:", "http:"].includes(url.protocol)) return null;
    const a = el("a", cls, label);
    a.href = url.href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function mediaPath(path) {
    if (typeof path !== "string" || !path || path.startsWith("/") || path.includes("\\")) return null;
    const base = new URL("./", location.href);
    const url = new URL(path, base);
    return url.origin === base.origin && url.pathname.startsWith(base.pathname) ? url.href : null;
  }
  function add(parent, ...children) {
    for (const child of children) if (child != null) parent.append(child);
    return parent;
  }
  function action(text, callback, cls) {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", callback);
    return b;
  }
  function statusPill(value) {
    const key = status(value),
      s = state[key];
    const result = el("span", "status " + key);
    const mark = el("span", "", s.symbol);
    mark.setAttribute("aria-hidden", "true");
    return add(result, mark, s.name);
  }
  function attemptUrl(id) {
    return "#attempt=" + encodeURIComponent(id);
  }
  function caseName(c) {
    return c.label || c.id;
  }
  function hostName(h) {
    return h.label || h.id;
  }
  function readHash() {
    const hash = location.hash;
    if (!hash.startsWith("#attempt=")) return null;
    try {
      return byId.get(decodeURIComponent(hash.slice(9)));
    } catch {
      return null;
    }
  }
  function pick(attempt, reveal = false, hash = true) {
    if (!attempt) return;
    const changed = selected?.id !== attempt.id;
    selected = attempt;
    if (hash && location.hash !== attemptUrl(attempt.id)) history.pushState({ view }, "", attemptUrl(attempt.id));
    if (changed) {
      renderPlayer();

      for (const n of document.querySelectorAll("#map .node")) {
        const active = n.dataset.id === selected.id;
        n.classList.toggle("chosen", active);
        n.setAttribute("aria-pressed", String(active));
      }
      for (const n of document.querySelectorAll("#map .route[data-host]"))
        n.classList.toggle("selected", n.dataset.host === selected.host_id);
      for (const row of document.querySelectorAll(".lane-row[data-id]")) {
        const active = row.dataset.id === selected.id;
        row.classList.toggle("chosen", active);
        row.querySelector(".lane-open").setAttribute("aria-current", String(active));
      }
    }
    if (reveal) {
      $("recording").focus({ preventScroll: true });
      $("recording").scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }
  const xy = (cx, cy, r, degrees) => {
    const a = (degrees * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  };
  // Reuse the host silhouettes from the original swarm map.
  function hostShape(id, x, y) {
    const sides = id.includes("codex") ? (id.includes("desktop") ? 4 : 3) : id.includes("desktop") ? 6 : 0;
    if (!sides) return svg("circle", { cx: x, cy: y, r: 5, class: "host-shape" });
    const points = Array.from({ length: sides }, (_, i) => xy(x, y, 6, -90 + (360 * i) / sides).join(","));
    return svg("polygon", { points: points.join(" "), class: "host-shape" });
  }

  function attemptMarker(attempt, host, x, y) {
    const key = status(attempt.status);
    const scenario = cases.get(attempt.case_id);
    const label = [hostName(host), caseName(scenario), state[key].name].join(" · ");
    const node = svg("g", {
      class: "node " + key,
      tabindex: "0",
      role: "button",
      "aria-label": label,
      "aria-pressed": "false",
      "data-id": attempt.id,
    });
    const question = attempt.ask
      ? (attempt.ask_observed === false ? "Planned request: " : "") + attempt.ask
      : scenario.hypothesis;
    node.append(
      svg("title", {}, question ? label + "\n" + question : label),
      svg("circle", { cx: x, cy: y, r: 17, fill: "transparent" }),
      svg("circle", { cx: x, cy: y, r: 14.6, class: "halo" }),
    );
    // A filled circle, a square or a dashed ring distinguishes outcomes with colour turned off.
    if (key === "failed") {
      node.append(svg("rect", { x: x - 9.4, y: y - 9.4, width: 18.8, height: 18.8, rx: 2.5, class: "case-mark" }));
    } else {
      node.append(svg("circle", { cx: x, cy: y, r: 10, class: "case-mark" }));
    }
    node.append(svg("text", { x, y: y + 0.4, class: "case-number" }, caseNumbers.get(attempt.case_id)));
    const activate = () => pick(attempt, window.matchMedia("(max-width:740px)").matches);
    node.addEventListener("click", activate);
    node.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    });
    return node;
  }

  function renderMap() {
    const groups = { terminal: [], desktop: [] };
    const perArc = 4;
    let maxRows = 0;
    for (const host of hosts.values()) {
      const rows = report.attempts.filter((attempt) => attempt.host_id === host.id);
      groups[host.id.includes("desktop") ? "desktop" : "terminal"].push({ host, rows });
      maxRows = Math.max(maxRows, rows.length);
    }
    const rim = 155 + Math.max(0, Math.ceil(maxRows / perArc) - 1) * 32;
    const cx = rim + 36, cy = rim + 32;
    const box = svg("svg", {
      viewBox: "0 0 " + cx * 2 + " " + cy * 2,
      class: "radial",
      role: "group",
      "aria-label": "gstack exploration. Each numbered marker selects a recorded case on one host.",
    });
    box.append(svg("circle", { cx, cy, r: rim, class: "rim" }), svg("circle", { cx, cy, r: 93, class: "guide" }));
    for (let tick = 0; tick < 72; tick++) {
      const angle = tick * 5;
      const [x1, y1] = xy(cx, cy, rim - (tick % 6 ? 3 : 7), angle);
      const [x2, y2] = xy(cx, cy, rim, angle);
      box.append(svg("line", { x1, y1, x2, y2, class: "tick" }));
    }

    for (const [surface, group] of Object.entries(groups)) {
      if (!group.length) continue;
      const desktop = surface === "desktop";
      const surfaceY = desktop ? cy + rim + 19 : cy - rim - 14;
      box.append(svg("text", { x: cx, y: surfaceY, class: "surface-label" }, surface.toUpperCase()));
      const step = 180 / group.length;
      group.forEach(({ host, rows }, index) => {
        const angle = desktop ? 180 - step * (index + 0.5) : -180 + step * (index + 0.5);
        const [hx, hy] = xy(cx, cy, 91, angle);
        const [sx, sy] = xy(cx, cy, 35, angle);
        const branch = svg("g", { class: "radial-sector", style: "--phase:" + (-index * 3 - (desktop ? 5 : 0)) + "s" });
        const wires = svg("g", { class: "route", "data-host": host.id });
        wires.append(svg("line", { x1: sx, y1: sy, x2: hx, y2: hy }));
        branch.append(wires);
        rows.forEach((attempt, i) => {
          const arc = Math.floor(i / perArc);
          const per = Math.min(perArc, rows.length - arc * perArc);
          const spread = Math.min(step * 0.80, 14 * (per - 1));
          const offset = per > 1 ? spread * ((i % perArc) / (per - 1) - 0.5) : 0;
          const [x, y] = xy(cx, cy, 140 + arc * 32, angle + offset);
          wires.append(svg("line", { x1: hx, y1: hy, x2: x, y2: y }));
          branch.append(attemptMarker(attempt, host, x, y));
        });
        branch.append(hostShape(host.id, hx, hy));
        box.append(branch);
        const short = hostName(host).split(" · ")[0];
        const title = svg("text", { x: hx, y: hy + (desktop ? -12 : 20), class: "host-label" }, short);
        title.append(svg("title", {}, hostName(host)));
        box.append(title);
      });
    }
    box.append(
      svg("circle", { cx, cy, r: 35, class: "core" }),
      svg("text", { x: cx, y: cy - 1, class: "core-label" }, "gstack"),
      svg("text", { x: cx, y: cy + 14, class: "core-sub" }, count(report.attempts.length, "attempt")),
    );
    $("map").replaceChildren(box);
    const caseKey = $("map-key");
    caseKey.replaceChildren(el("span", "key-intro", "Select a case"));
    for (const scenario of cases.values()) {
      const label = scenario.session && scenario.wording
        ? scenario.session[0].toUpperCase() + scenario.session.slice(1) + " · " + scenario.wording
        : caseName(scenario);
      const entry = el("span", "key-entry");
      entry.title = caseName(scenario);
      add(caseKey, add(entry, el("b", "", caseNumbers.get(scenario.id)), label));
    }
    const legend = $("legend");
    legend.replaceChildren();
    for (const [key, s] of Object.entries(state)) {
      const total = report.attempts.filter((a) => status(a.status) === key).length;
      if (total) {
        const dot = el("i", "legend-dot result-" + key);
        dot.style.setProperty("--result-color", s.color);
        add(legend, add(el("span", "legend-item"), dot, total + " " + s.name.toLowerCase()));
      }
    }
    if (report.attempts.length) {
      const motion = action("Pause motion", () => {
        const paused = box.classList.toggle("motion-paused");
        motion.textContent = paused ? "Resume motion" : "Pause motion";
      }, "radial-motion");
      legend.append(motion);
    }
  }
  function renderPlayer() {
    const container = $("recording");
    const previous = container.querySelector("video");
    if (previous) previous.pause();
    container.replaceChildren();
    if (!selected) {
      add(container, el("h2", "", "Recordings"), el("p", "empty", "This run has no observed attempts."));
      return;
    }
    const a = selected,
      c = cases.get(a.case_id),
      h = hosts.get(a.host_id);
    add(
      container,
      add(
        el("div", "select-line"),
        el("span", "micro", "Recording · Case " + caseNumbers.get(c.id)),
        statusPill(a.status),
      ),
    );
    const title = el("h2", "", caseName(c));
    title.id = "player-heading";
    const heading = el("div");
    add(
      heading,
      add(el("div", "player-title"), title),
      el("p", "host-line", [hostName(h), h.build, a.model].filter(Boolean).join(" · ")),
    );
    container.append(heading);
    if (a.finding) container.append(el("p", "player-finding", a.finding));
    const media = el("div", "media");
    const videoPath = mediaPath(a.video);
    if (videoPath) {
      const v = document.createElement("video");
      v.controls = true;
      v.playsInline = true;
      v.preload = "metadata";
      v.setAttribute("aria-label", caseName(c) + " recorded on " + hostName(h));
      const poster = mediaPath(a.poster);
      if (poster) v.poster = poster;
      v.src = videoPath;
      v.addEventListener(
        "error",
        () => {
          add(
            media,
            el("span", "media-error", "The recording could not be loaded. "),
            link("Open recording", videoPath, "media-retry"),
          );
        },
        { once: true },
      );
      media.append(v);
    } else
      media.append(
        el(
          "span",
          "empty-video",
          a.status === "unstarted"
            ? "This case did not start."
            : "No recording was captured for this attempt.",
        ),
      );
    container.append(media);
    if (a.ask) {
      const request = el("div", "recorded-request");
      add(request, el("h3", "micro", askLabel(a)), el("blockquote", "request-text", a.ask));
      container.append(request);
    }
    const results = el("dl", "outcomes");
    for (const [k, v] of [
      ["Installed command", a.logger],
      ["Saved learning", a.persistence],
    ])
      if (v != null && v !== "") add(results, add(el("div"), el("dt", "", k), el("dd", "", v)));
    if (results.children.length) container.append(results);
    const facts = [h.os, h.channel].filter(Boolean);
    if (a.completed != null)
      facts.push(a.completed ? "Conversation completed" : "Conversation did not complete");
    if (facts.length || a.hypothesis) {
      const d = el("details", "device-detail");
      add(d, el("summary", "", "Hypothesis and environment"));
      if (a.hypothesis) d.append(el("p", "subtle", a.hypothesis));
      if (facts.length) d.append(el("p", "subtle", facts.join(" · ")));
      container.append(d);
    }
  }
  function askLabel(a) {
    if (a.ask_observed === false) return "Planned request · submission unverified";
    return a.ask_observed === true ? "Request observed in the host" : "Request supplied to the host";
  }
  function clockTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "—";
    const rounded = Math.round(seconds);
    return Math.floor(rounded / 60) + ":" + String(rounded % 60).padStart(2, "0");
  }
  function renderLanes() {
    const laneList = $("lanes");
    if (!report.attempts.length) {
      laneList.append(el("p", "empty", "No conversations were scheduled for this run."));
      return;
    }
    const table = el("table", "lane-table"), head = el("tr"), body = el("tbody");
    table.setAttribute("aria-label", "Requests and recordings by host");
    for (const label of ["Ask", "Host / session", "Result", "Time"]) {
      const th = el("th", "", label);
      th.scope = "col";
      if (label === "Time") th.title = "Elapsed sandbox time, including host setup when reported";
      head.append(th);
    }
    add(table, add(el("thead"), head), body);
    for (const a of report.attempts) {
      const c = cases.get(a.case_id), h = hosts.get(a.host_id);
      const row = el("tr", "lane-row");
      row.dataset.id = a.id;
      const ask = el("th", "lane-ask");
      ask.scope = "row";
      const open = el("a", "lane-open");
      open.href = attemptUrl(a.id);
      const verb = a.video ? "Watch recording" : "Inspect result";
      open.setAttribute("title", verb);
      open.setAttribute("aria-label", [verb, caseName(c), hostName(h), a.ask].filter(Boolean).join(" · "));
      open.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        pick(a, true);
      });
      const line = el("span", "lane-question", a.ask || caseName(c));
      const clip = a.video && Number.isFinite(a.seconds) ? " · " + clockTime(a.seconds) : "";
      add(open, line, el("span", "lane-cta", verb + clip + " →"));
      if (a.ask_observed === false && a.ask)
        ask.append(el("span", "lane-note", askLabel(a)));
      else if (!a.ask)
        ask.append(el("span", "lane-note", "Request unavailable"));
      ask.append(open);
      const host = el("td", "lane-host");
      add(host, el("span", "lane-host-name", hostName(h)),
        el("span", "lane-scenario", c.session && c.wording
          ? c.session[0].toUpperCase() + c.session.slice(1) + " · " + c.wording
          : caseName(c)));
      const result = add(el("td", "lane-result"), statusPill(a.status));
      const duration = el("td", "lane-length");
      duration.title = "Elapsed sandbox time, including host setup when reported";
      add(duration, el("span", "lane-time-label", "Time "), clockTime(a.elapsed_seconds));
      add(row, ask, host, result, duration);
      body.append(row);
    }
    laneList.append(table);
  }
  function setView(next, updateHash = true) {
    view = next;
    for (const name of ["map", "lanes"]) {
      const active = name === view, tab = $(name + "-tab");
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      $(name + "-panel").hidden = !active;
    }
    $("workbench").classList.toggle("show-lanes", view === "lanes");
    if (updateHash && location.hash !== "#" + view)
      history.pushState({ view }, "", "#" + view);
  }
  function setupViews() {
    for (const name of ["map", "lanes"]) {
      const tab = $(name + "-tab");
      tab.addEventListener("click", () => setView(name));
      tab.addEventListener("keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const next = e.key === "Home" ? "map" : e.key === "End" ? "lanes" : name === "map" ? "lanes" : "map";
        setView(next);
        $(next + "-tab").focus();
      });
    }
  }
  function attemptReferences(ids, verb, noun) {
    const attempts = list(ids)
      .map((id) => byId.get(id))
      .filter(Boolean);
    if (!attempts.length) return null;
    const details = el("details", "evidence-attempts");
    const links = el("div", "finding-links");
    for (const a of attempts) {
      const label = hostName(hosts.get(a.host_id)) + " · " + caseName(cases.get(a.case_id));
      links.append(action(label, () => pick(a, true), "text-btn"));
    }
    return add(details, el("summary", "", verb + " " + count(attempts.length, noun)), links);
  }
  function renderDetails() {
    const findings = $("findings-list");
    for (const f of list(report.findings)) {
      const card = add(el("article", "finding"), el("h3", "", f.title));
      if (f.detail) card.append(el("p", "", f.detail));
      add(card, attemptReferences(f.attempt_ids, "Inspect", "attempt"));
      findings.append(card);
    }
    if (!findings.children.length)
      findings.append(el("p", "empty", "No finding was published for this run."));
    const cov = report.coverage || {};
    const box = el("article", "coverage-box");
    add(
      box,
      el(
        "h3",
        "",
        cov.title ||
          (cov.status === "no-gap"
            ? "Existing tests cover the measured behavior"
            : "Coverage comparison unavailable"),
      ),
    );
    const dl = el("dl");
    for (const [label, value] of [
      ["Already covered", cov.existing],
      ["New regression", cov.added],
      ["Proof", cov.proof],
      ["Test environment", cov.runtime],
      ["Control", cov.control],
    ])
      if (typeof value === "string" && value)
        add(dl, add(el("div"), el("dt", "", label), el("dd", "", value)));
    if (dl.children.length) box.append(dl);
    if (cov.review?.rationale) {
      const details = el("details");
      add(
        details,
        el("summary", "", "Why the reviewer proposed this test"),
        el("p", "", cov.review.rationale),
        el("p", "subtle", cov.review.reviewer),
      );
      box.append(details);
    }
    const tests = list(cov.checks).filter((x) => typeof x === "string" && x.length);
    if (tests.length) {
      const d = el("details"),
        ul = el("ul");
      tests.forEach((x) => ul.append(el("li", "", x)));
      add(d, el("summary", "", "Test results"), ul);
      box.append(d);
    }
    add(box, attemptReferences(cov.case_ids, "Watch", "supporting recording"));
    const pr = link(
      "View test PR" + (cov.pr_number ? " #" + cov.pr_number : "") + " ↗",
      cov.pr_url,
      "link-btn primary",
    );
    if (pr) {
      pr.setAttribute("aria-label", pr.textContent + " · Private repository");
      add(box, add(el("div", "private-links"), pr, el("span", "access-note", "Private repository")));
    }
    $("coverage-detail").append(box);
    const run = report.run || {},
      t = report.telemetry || {},
      footer = $("provenance");
    const source = el("details");
    add(source, el("summary", "", "Run provenance"));
    if (t.description) source.append(el("p", "", t.description));
    const signals = [];
    if (Number.isFinite(t.rows)) signals.push(count(t.rows, "event"));
    if (Number.isFinite(t.errors)) signals.push(count(t.errors, "error"));
    if (signals.length) source.append(el("p", "", signals.join(" · ")));
    if (run.environment) source.append(el("p", "", run.environment));
    if (run.commit) source.append(el("p", "", "Source revision " + run.commit));
    add(source, link("Publisher source ↗", run.source_url), link("Private GitHub workflow ↗", run.url));
    footer.append(source);
  }
  function init(data) {
    report = data;
    if (
      !data ||
      !data.run ||
      !Array.isArray(data.hosts) ||
      !Array.isArray(data.cases) ||
      !Array.isArray(data.attempts)
    )
      throw Error("Invalid exploration report");
    hosts = new Map(data.hosts.map((h) => [h.id, h]));
    cases = new Map(data.cases.map((c) => [c.id, c]));
    byId = new Map(data.attempts.map((a) => [a.id, a]));
    caseNumbers = new Map(data.cases.map((c, i) => [c.id, i + 1]));
    if (data.attempts.some((a) => !hosts.has(a.host_id) || !cases.has(a.case_id)))
      throw Error("Unbound attempt in exploration report");
    const run = data.run,
      date = new Date(run.captured_at);
    for (const item of [
      run.version ? "gstack " + run.version : "gstack",
      Number.isNaN(date.getTime())
        ? null
        : new Intl.DateTimeFormat("en-GB", {
            day: "numeric",
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          }).format(date) + " UTC",
    ]) {
      if (item) $("source-line").append(el("span", "", item));
    }
    const filmed = data.attempts.filter((a) => a.video).length;
    $("intro").textContent =
      count(cases.size, "case") + " · " + count(hosts.size, "host") + " · " + count(filmed, "recording");
    if (Number.isFinite(data.telemetry?.rows) && Number.isFinite(data.telemetry?.errors)) {
      const signal = el(
        "span",
        "signal",
        count(data.telemetry.errors, "error") +
          " in " +
          count(data.telemetry.rows, "sandbox telemetry event"),
      );
      $("intro").prepend(signal);
    }
    if (data.coverage) {
      const see = el("a", "link-btn primary", "See test coverage ↓");
      see.href = "#coverage";
      $("run-links").append(see);
    }
    const runLink = link("CI run ↗", run.url, "private-link");
    if (runLink)
      add(
        $("run-links"),
        add(el("span", "private-links"), runLink, el("span", "access-note", "Private repository")),
      );
    $("map-count").textContent = data.attempts.length + " planned";
    const attempted = data.attempts.filter((a) => a.status !== "unstarted").length;
    $("experiment-count").textContent = count(attempted, "attempt") + " in CI";
    renderMap();
    renderLanes();
    setupViews();
    renderDetails();
    const initial =
      readHash() ||
      data.attempts.find((a) => a.video && a.status === "failed") ||
      data.attempts.find((a) => a.video) ||
      data.attempts[0];
    if (initial) pick(initial, false, false);
    else renderPlayer();
    $("loading").hidden = true;
    $("report").hidden = false;
    function locationChanged() {
      const hash = location.hash;
      const attempt = readHash();
      if (attempt) {
        setView(history.state?.view === "lanes" ? "lanes" : "map", false);
        pick(attempt, true, false);
      } else if (hash === "#lanes" || hash === "#experiments" || hash === "#map") {
        setView(hash === "#map" ? "map" : "lanes", false);
        $("experiments").scrollIntoView();
      } else if (hash === "#coverage" || hash === "#findings") {
        document.getElementById(hash.slice(1)).scrollIntoView();
      } else if (!hash) {
        setView("map", false);
      }
    }
    window.addEventListener("hashchange", locationChanged);
    if (location.hash) requestAnimationFrame(locationChanged);
  }
  fetch("./report.json?v=lanes-1")
    .then((r) => {
      if (!r.ok) throw Error("Report unavailable");
      return r.json();
    })
    .then(init)
    .catch(() => {
      $("loading").textContent = "The exploration report could not be loaded. Refresh to try again.";
    });
})();
