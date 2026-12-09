"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const svgNS = "http://www.w3.org/2000/svg";
  const state = {
    passed: { name: "Passed", color: "#a4d69b", ink: "#1b3924", symbol: "✓" },
    failed: { name: "Failed", color: "#f4ac91", ink: "#44251e", symbol: "×" },
    blocked: { name: "Blocked", color: "#efcb83", ink: "#433518", symbol: "!" },
    inconclusive: { name: "Inconclusive", color: "#dac58f", ink: "#40351e", symbol: "?" },
    unstarted: { name: "Unstarted", color: "#a5b8ac", ink: "#293c31", symbol: "–" },
    unknown: { name: "Unknown", color: "#b2c1b8", ink: "#27392f", symbol: "?" },
  };

  let report, selected, byId, hosts, cases, caseNumbers;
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
    if (hash && location.hash !== attemptUrl(attempt.id)) history.pushState(null, "", attemptUrl(attempt.id));
    if (changed) {
      renderPlayer();

      for (const n of document.querySelectorAll("#map .node")) {
        const active = n.dataset.id === selected.id;
        n.classList.toggle("chosen", active);
        n.setAttribute("aria-pressed", String(active));
      }
      for (const n of document.querySelectorAll("#map .route[data-host]"))
        n.classList.toggle("selected", n.dataset.host === selected.host_id);
      for (const b of document.querySelectorAll(".matrix-btn[data-id]"))
        b.setAttribute("aria-current", String(b.dataset.id === selected.id));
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
  // Preserve the host shapes, concentric guide rings and perimeter ticks from the live swarm view.
  function hostShape(id, x, y, r) {
    let sides = 0,
      angle = 0;
    if (id.includes("codex")) {
      sides = id.includes("desktop") ? 4 : 3;
      angle = sides === 4 ? 45 : -90;
    }
    if (id.includes("claude") && id.includes("desktop")) sides = 6;
    if (!sides) return svg("circle", { cx: x, cy: y, r, class: "host-shape" });
    const points = Array.from({ length: sides }, (_, i) =>
      xy(x, y, r, angle + (360 * i) / sides)
        .map((v) => v.toFixed(2))
        .join(","),
    ).join(" ");
    return svg("polygon", { points, class: "host-shape" });
  }
  function renderMap() {
    const hostList = [...hosts.values()];
    const box = svg("svg", {
      viewBox: "0 0 548 360",
      class: "radial",
      role: "group",
      "aria-label": "gstack exploration. Each numbered marker selects one case on a host.",
    });
    const cx = 274,
      cy = 180,
      rim = 145;
    for (const r of [62, 100, rim])
      box.append(svg("circle", { cx, cy, r, class: r === rim ? "ring" : "ring soft" }));
    for (let i = 0; i < 72; i++) {
      const angle = i * 5,
        [x1, y1] = xy(cx, cy, rim - (i % 6 ? 3 : 6), angle),
        [x2, y2] = xy(cx, cy, rim, angle);
      box.append(svg("line", { x1, y1, x2, y2, class: "tick" }));
    }
    hostList.forEach((host, idx) => {
      const angle = hostList.length === 1 ? -90 : -135 + (idx * 360) / hostList.length;
      const [hx, hy] = xy(cx, cy, 84, angle);
      const [sx, sy] = xy(cx, cy, 38, angle);
      const isLeft = hx < cx - 0.1,
        isFlat = Math.abs(hx - cx) < 1;
      const rows = report.attempts.filter((a) => a.host_id === host.id);
      const titleX = isFlat ? cx : isLeft ? 12 : 536;
      const titleY = isFlat ? (hy < cy ? 15 : 347) : hy < cy ? 42 : 323;
      const anchor = isFlat ? "middle" : isLeft ? "start" : "end";
      const leader = svg("line", { x1: sx, y1: sy, x2: hx, y2: hy, class: "route", "data-host": host.id });
      box.append(leader);
      const span = Math.min(46, (360 / hostList.length) * 0.74);
      const points = rows.map((_, i) =>
        xy(cx, cy, rim, angle + (rows.length > 1 ? span * (i / (rows.length - 1) - 0.5) : 0)),
      );
      points.forEach(([px, py]) => {
        box.append(svg("path", { d: "M " + hx + " " + hy + " L " + px + " " + py, class: "route" }));
      });
      box.append(hostShape(host.id, hx, hy, 8));
      const short = hostName(host)
        .replace(/\s*[·(]\s*Code tab\)?/i, "")
        .replace(/\s*Code tab$/i, "");
      const title = svg("text", { x: titleX, y: titleY, "text-anchor": anchor, class: "host-label" }, short);
      title.append(svg("title", {}, hostName(host)));
      box.append(title);
      if (!isFlat) {
        const textWidth = Math.min(135, short.length * 6.8);
        const x1 = titleX + (isLeft ? textWidth + 6 : -(textWidth + 6));
        const [x2, y2] = xy(cx, cy, rim + 6, angle);
        box.append(
          svg("path", {
            d: "M " + x1 + " " + (titleY - 4) + " L " + x2 + " " + (titleY - 4) + " L " + x2 + " " + y2,
            class: "ring soft",
          }),
        );
      }
      rows.forEach((a, i) => {
        const [x, y] = points[i],
          s = state[status(a.status)],
          c = cases.get(a.case_id);
        const label = hostName(host) + " · " + caseName(c) + " · " + s.name;
        const g = svg("g", {
          class: "node",
          tabindex: "0",
          role: "button",
          "aria-pressed": "false",
          "aria-label": label,
          "data-id": a.id,
        });
        g.append(
          svg("title", {}, label),
          svg("circle", { cx: x, cy: y, r: 21, fill: "transparent" }),
          svg("circle", { cx: x, cy: y, r: 16, class: "halo" }),
          svg("circle", { cx: x, cy: y, r: 11.7, fill: s.color }),
          svg(
            "text",
            { x, y: y + 0.8, fill: s.ink, "text-anchor": "middle", "dominant-baseline": "middle" },
            caseNumbers.get(a.case_id),
          ),
        );
        const activate = () => pick(a, window.matchMedia("(max-width:740px)").matches);
        g.addEventListener("click", activate);
        g.addEventListener("keydown", (ev) => {
          if (["Enter", " "].includes(ev.key)) {
            ev.preventDefault();
            activate();
          }
        });
        box.append(g);
      });
    });
    box.append(
      svg("circle", { cx, cy, r: 41, class: "core" }),
      svg("text", { x: cx, y: cy + 1, "text-anchor": "middle", class: "core-label" }, "gstack"),
      svg("text", { x: cx, y: cy + 16, "text-anchor": "middle", class: "core-sub" }, "PLUGIN"),
    );
    $("map").replaceChildren(box);
    for (const [key, s] of Object.entries(state)) {
      const total = report.attempts.filter((a) => status(a.status) === key).length;
      if (total) {
        const dot = el("i", "legend-dot");
        dot.style.background = s.color;
        add($("legend"), add(el("span", "legend-item"), dot, total + " " + s.name.toLowerCase()));
      }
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
      add(d, el("summary", "", "Question and environment"));
      if (a.hypothesis) d.append(el("p", "subtle", a.hypothesis));
      if (facts.length) d.append(el("p", "subtle", facts.join(" · ")));
      container.append(d);
    }
  }
  function renderMatrix() {
    const table = el("table", "matrix"),
      thead = el("thead"),
      head = el("tr"),
      tbody = el("tbody");
    table.setAttribute("aria-label", "Explore each case by host");
    for (const text of ["Test case", ...[...hosts.values()].map(hostName)]) {
      const th = el("th", "", text);
      th.scope = "col";
      head.append(th);
    }
    add(table, add(thead, head), tbody);
    for (const [id, c] of cases) {
      const row = el("tr"),
        th = el("th");
      th.scope = "row";
      add(
        th,
        add(
          el("div", "case-label"),
          el("span", "case-num", String(caseNumbers.get(id)).padStart(2, "0")),
          caseName(c),
        ),
      );

      row.append(th);
      for (const [hid, h] of hosts) {
        const td = el("td"),
          a = report.attempts.find((x) => x.case_id === id && x.host_id === hid);
        if (a) {
          const s = state[status(a.status)],
            b = action("", () => pick(a, true), "matrix-btn");
          b.dataset.id = a.id;
          b.setAttribute("aria-current", "false");
          b.setAttribute(
            "aria-label",
            [caseName(c), hostName(h), s.name, a.video ? "Watch recording" : "Inspect result"].join(" · "),
          );
          const icon = el("span", "matrix-icon", a.video ? "▷" : s.symbol);
          icon.setAttribute("aria-hidden", "true");
          add(b, el("span", "mini-host", hostName(h)), icon, s.name);
          td.append(b);
        } else add(td, add(el("span", "subtle"), el("span", "mini-host", hostName(h)), "Not scheduled"));
        row.append(td);
      }
      tbody.append(row);
    }
    if (table.tBodies[0].rows.length) add($("matrix"), add(el("div", "matrix-wrap"), table));
    else $("matrix").append(el("p", "empty", "The runner did not schedule any cases."));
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
    renderMatrix();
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
      const attempt = readHash();
      if (attempt) pick(attempt, true, false);
    }
    window.addEventListener("hashchange", locationChanged);
    if (location.hash)
      requestAnimationFrame(() => {
        if (readHash()) locationChanged();
        else if (["#coverage", "#findings", "#experiments"].includes(location.hash))
          document.getElementById(location.hash.slice(1)).scrollIntoView();
      });
  }
  fetch("./report.json")
    .then((r) => {
      if (!r.ok) throw Error("Report unavailable");
      return r.json();
    })
    .then(init)
    .catch(() => {
      $("loading").textContent = "The exploration report could not be loaded. Refresh to try again.";
    });
})();
