/* World Gym WA reel portal: plain JavaScript, no build step. Routes:
   #/  upload   #/choose/<job>   #/working/<job>   #/review/<job>[?v=N]  */
(function () {
  "use strict";

  var BASE = String(window.RUNNER_URL || "").replace(/\/+$/, "");
  var app = document.getElementById("app");
  var overlay = document.getElementById("overlay");
  var timers = [];
  var optionsCache = null;
  var offline = false;
  var healthFails = 0;

  // ------------------------------------------------------------ small helpers
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function store(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; }
  }
  function key() { return store("wg.key") || ""; }
  function media(path, extra) {
    var q = [];
    if (key()) q.push("key=" + encodeURIComponent(key()));
    if (extra) q.push(extra);
    return BASE + path + (q.length ? "?" + q.join("&") : "");
  }
  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function every(fn, ms) { var t = setInterval(fn, ms); timers.push(t); return t; }
  function clearTimers() { timers.forEach(function (t) { clearTimeout(t); clearInterval(t); }); timers = []; }
  function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  }
  function setSteps(active, doneUpTo) {
    document.querySelectorAll(".step").forEach(function (el) {
      var n = Number(el.getAttribute("data-step"));
      el.classList.toggle("active", n === active);
      el.classList.toggle("done", n <= doneUpTo && n !== active);
      if (n === active) el.setAttribute("aria-current", "step"); else el.removeAttribute("aria-current");
    });
  }
  function spinner() { app.innerHTML = '<div class="spinner" role="status" aria-label="Loading"></div>'; }

  // ------------------------------------------------------------ API
  function api(path, opts) {
    opts = opts || {};
    var headers = { "Accept": "application/json" };
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    if (key()) headers["X-Portal-Key"] = key();
    return fetch(BASE + path, {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: "include",
      cache: "no-store"
    }).then(function (res) {
      var type = res.headers.get("Content-Type") || "";
      if (type.indexOf("application/json") === -1) {
        showSignIn();                           // Cloudflare Access login page instead of JSON
        throw { status: 0, message: "Please sign in again" };
      }
      return res.json().then(function (data) {
        if (res.status === 401) { showKey(); throw { status: 401, message: data.error }; }
        if (!res.ok) throw { status: res.status, message: data.error || "Something went wrong" };
        return data;
      });
    }, function () {
      setOffline(true);
      throw { status: 0, message: "offline" };
    });
  }
  function options() {
    if (optionsCache) return Promise.resolve(optionsCache);
    return api("/api/options").then(function (o) { optionsCache = o; return o; });
  }

  // ------------------------------------------------------------ overlays
  function setOffline(on) {
    if (on === offline) return;
    offline = on;
    if (on) {
      overlay.innerHTML = '<div class="box" role="alertdialog" aria-labelledby="off-h">' +
        '<div class="big-emoji" aria-hidden="true">😴</div>' +
        '<h1 id="off-h">Engine is offline: is Tate\'s laptop on?</h1>' +
        '<p class="lead">Your videos and reels are safe. This page will carry on by itself when the laptop is back.</p>' +
        '<button class="btn btn-primary" id="off-retry">🔄 Try again</button></div>';
      overlay.hidden = false;
      document.getElementById("off-retry").onclick = function () { checkHealth(); };
    } else if (overlay.getAttribute("data-kind") !== "key") {
      overlay.hidden = true;
      overlay.innerHTML = "";
      route();
    }
  }
  function checkHealth() {
    return fetch(BASE + "/api/health", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (h) { healthFails = 0; if (h && h.ok) setOffline(false); return h; })
      .catch(function () { healthFails += 1; if (healthFails >= 2 || offline) setOffline(true); });
  }
  function showSignIn() {
    overlay.setAttribute("data-kind", "signin");
    overlay.innerHTML = '<div class="box"><div class="big-emoji" aria-hidden="true">🔐</div>' +
      '<h1>Please sign in again</h1><p class="lead">Your login has run out. Tap below and enter the code from your email.</p>' +
      '<button class="btn btn-primary" id="si">Sign in</button></div>';
    overlay.hidden = false;
    document.getElementById("si").onclick = function () { location.href = BASE ? BASE + "/" : location.href.split("#")[0]; };
  }
  function showKey() {
    overlay.setAttribute("data-kind", "key");
    overlay.innerHTML = '<form class="box" id="kf"><div class="big-emoji" aria-hidden="true">🔑</div>' +
      '<h1>Enter the staff code</h1><p class="lead">Tate can tell you the code. You only need it once on this phone.</p>' +
      '<input id="kin" type="password" autocomplete="current-password" aria-label="Staff code" required>' +
      '<button class="btn btn-primary" type="submit">Let me in</button></form>';
    overlay.hidden = false;
    document.getElementById("kin").focus();
    document.getElementById("kf").onsubmit = function (e) {
      e.preventDefault();
      store("wg.key", document.getElementById("kin").value.trim());
      overlay.hidden = true; overlay.innerHTML = ""; overlay.removeAttribute("data-kind");
      route();
    };
  }

  // ------------------------------------------------------------ router
  function route() {
    clearTimers();
    every(checkHealth, 10000);
    var h = location.hash.replace(/^#/, "") || "/";
    var m;
    if ((m = h.match(/^\/choose\/([a-z0-9-]+)$/))) return screenChoose(m[1]);
    if ((m = h.match(/^\/working\/([a-z0-9-]+)$/))) return screenWorking(m[1]);
    if ((m = h.match(/^\/review\/([a-z0-9-]+)(?:\?v=(\d+))?$/))) return screenReview(m[1], m[2] ? Number(m[2]) : null);
    return screenUpload();
  }
  function routeForJob(j) {
    if (j.status === "uploading") return "#/choose/" + j.id;
    if (j.status === "queued" || j.status === "rendering") return "#/working/" + j.id;
    return "#/review/" + j.id;
  }
  function failed(err) {
    if (!err || err.status === 0 || err.status === 401) return;    // overlay already shown
    app.innerHTML = '<div class="banner banner-bad"><h2>😕 ' + esc(err.message || "Something went wrong") + '</h2>' +
      '<p>Let\'s start from the beginning.</p><a class="btn btn-dark" href="#/">🏠 Start again</a></div>';
  }

  // ------------------------------------------------------------ screen 1: upload
  var up = { jobId: null, items: [], restored: 0, busy: false };

  function screenUpload() {
    setSteps(1, 0);
    spinner();
    var draft = store("wg.draftJob");
    var draftCheck = draft && !up.jobId ? api("/api/jobs/" + draft).then(function (j) {
      if (j.status === "uploading") { up.jobId = j.id; up.restored = j.clip_count; store("wg.club", j.club); }
      else store("wg.draftJob", null);
    }, function () { store("wg.draftJob", null); }) : Promise.resolve();
    Promise.all([options(), draftCheck]).then(function (r) { drawUpload(r[0]); }, failed);
  }

  function drawUpload(opts) {
    var club = store("wg.club") || "";
    var locked = !!up.jobId;
    app.innerHTML =
      '<h1>Make a reel</h1>' +
      '<div class="field"><label for="club">📍 Your club</label>' +
      '<select id="club" class="select"' + (locked ? " disabled" : "") + '>' +
      '<option value="">Pick your club…</option>' +
      opts.clubs.map(function (c) {
        return '<option value="' + esc(c.id) + '"' + (c.id === club ? " selected" : "") + ">" + esc(c.label) + "</option>";
      }).join("") + "</select>" +
      (locked ? '<button class="linkbtn" id="restart">Start a new reel instead</button>' : "") + "</div>" +
      '<label class="drop" id="drop"><span class="big-emoji" aria-hidden="true">🎬</span>' +
      "<strong>Tap to add your videos</strong><span>You can pick more than one</span>" +
      '<input id="files" type="file" accept="video/*" multiple aria-label="Tap to add your videos"></label>' +
      '<div class="tiles" id="tiles"></div>' +
      '<button class="btn btn-primary" id="next" disabled>Next →</button>' +
      '<p class="hint" id="nexthint" aria-live="polite"></p>' +
      '<h2>Your recent reels</h2><ul class="recent" id="recent"><li>Loading…</li></ul>';

    var sel = document.getElementById("club");
    sel.onchange = function () { store("wg.club", sel.value || null); refreshNext(); };
    var restart = document.getElementById("restart");
    if (restart) restart.onclick = function () {
      if (up.busy) return;
      up = { jobId: null, items: [], restored: 0, busy: false };
      store("wg.draftJob", null);
      drawUpload(opts);
    };
    var input = document.getElementById("files");
    input.onchange = function () { addFiles(input.files); input.value = ""; };
    var drop = document.getElementById("drop");
    ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("drag"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function () { drop.classList.remove("drag"); }); });
    drop.addEventListener("drop", function (e) { e.preventDefault(); addFiles(e.dataTransfer.files); });
    document.getElementById("next").onclick = function () { if (up.jobId) go("#/choose/" + up.jobId); };
    drawTiles();
    refreshNext();
    loadRecent();
  }

  function addFiles(list) {
    var club = store("wg.club");
    if (!club) {
      document.getElementById("nexthint").textContent = "👆 Pick your club first.";
      document.getElementById("club").focus();
      return;
    }
    Array.prototype.forEach.call(list || [], function (f) {
      if (f.type && f.type.indexOf("video/") !== 0) return;
      var item = { file: f, status: "waiting", pct: 0, thumb: null };
      try { item.thumb = URL.createObjectURL(f); } catch (e) { item.thumb = null; }
      up.items.push(item);
    });
    drawTiles();
    pump();
  }

  function ensureJob() {
    if (up.jobId) return Promise.resolve(up.jobId);
    return api("/api/jobs", { method: "POST", body: { club: store("wg.club") } }).then(function (r) {
      up.jobId = r.id;
      store("wg.draftJob", r.id);
      var sel = document.getElementById("club");
      if (sel) sel.disabled = true;
      return r.id;
    });
  }

  function pump() {                       // one upload at a time
    if (up.busy) return;
    var item = up.items.filter(function (i) { return i.status === "waiting"; })[0];
    if (!item) { refreshNext(); return; }
    up.busy = true;
    item.status = "uploading";
    drawTiles(); refreshNext();
    ensureJob().then(function (jobId) {
      return new Promise(function (resolve) {
        var xhr = new XMLHttpRequest();
        xhr.open("PUT", BASE + "/api/jobs/" + jobId + "/clips/" + encodeURIComponent(safeName(item.file.name)));
        xhr.withCredentials = true;
        xhr.setRequestHeader("Content-Type", "application/octet-stream");
        if (key()) xhr.setRequestHeader("X-Portal-Key", key());
        xhr.upload.onprogress = function (e) {
          if (e.lengthComputable) { item.pct = Math.round(e.loaded / e.total * 100); updateBar(item); }
        };
        xhr.onload = function () {
          if (xhr.status >= 200 && xhr.status < 300) { item.status = "done"; item.pct = 100; }
          else {
            item.status = "error";
            try { item.error = JSON.parse(xhr.responseText).error; } catch (e) { item.error = null; }
            if (xhr.status === 401) showKey();
          }
          resolve();
        };
        xhr.onerror = function () { item.status = "error"; item.error = "Connection lost"; checkHealth(); resolve(); };
        xhr.send(item.file);              // the browser streams the file; it is never read into memory here
      });
    }).catch(function (err) { item.status = "error"; item.error = err && err.message; })
      .then(function () { up.busy = false; drawTiles(); pump(); });
  }

  function safeName(n) {
    var ext = (n.match(/\.[A-Za-z0-9]{2,5}$/) || [".mp4"])[0];
    var stem = n.slice(0, n.length - ext.length).replace(/[^A-Za-z0-9 _-]/g, "_").replace(/^[ ._]+/, "").slice(0, 60) || "video";
    return stem + ext.toLowerCase();
  }

  function drawTiles() {
    var box = document.getElementById("tiles");
    if (!box) return;
    var html = "";
    for (var r = 0; r < up.restored; r++) {
      html += '<div class="tile"><div class="ph" aria-hidden="true">🎬</div><span class="name">Video ' + (r + 1) +
        '</span><div class="tick"><span aria-label="Uploaded">✓</span></div></div>';
    }
    up.items.forEach(function (it, i) {
      var n = up.restored + i + 1;
      html += '<div class="tile" data-i="' + i + '">' +
        (it.thumb ? '<video muted playsinline preload="metadata" src="' + esc(it.thumb) + '#t=0.5"></video>' : '<div class="ph" aria-hidden="true">🎬</div>') +
        '<span class="name">Video ' + n + "</span>" +
        (it.status === "done" ? '<div class="tick"><span aria-label="Uploaded">✓</span></div>' : "") +
        (it.status === "error" ? '<div class="fail">⚠️ ' + esc(it.error || "Didn't upload") + '<br>Tap to retry</div>' : "") +
        (it.status === "waiting" || it.status === "uploading" ? '<div class="bar" role="progressbar" aria-label="Uploading video ' + n + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + it.pct + '"><i style="width:' + it.pct + '%"></i></div>' : "") +
        "</div>";
    });
    box.innerHTML = html;
    box.querySelectorAll(".tile[data-i]").forEach(function (el) {
      var it = up.items[Number(el.getAttribute("data-i"))];
      if (it.status === "error") el.onclick = function () { it.status = "waiting"; it.pct = 0; drawTiles(); pump(); };
    });
  }
  function updateBar(it) {
    var el = document.querySelector('.tile[data-i="' + up.items.indexOf(it) + '"] .bar');
    if (el) { el.firstChild.style.width = it.pct + "%"; el.setAttribute("aria-valuenow", it.pct); }
  }
  function refreshNext() {
    var btn = document.getElementById("next");
    var hint = document.getElementById("nexthint");
    if (!btn) return;
    var done = up.restored + up.items.filter(function (i) { return i.status === "done"; }).length;
    var moving = up.items.some(function (i) { return i.status === "waiting" || i.status === "uploading"; });
    var club = store("wg.club");
    btn.disabled = !(club && done > 0 && !moving);
    hint.textContent = !club ? "👆 Pick your club first." : moving ? "⏳ Uploading… keep this page open." :
      done === 0 ? "👆 Add at least one video." : "👍 " + done + (done === 1 ? " video" : " videos") + " ready.";
  }

  var STATUS = {
    uploading: ["📤", "Not started"], queued: ["⏳", "Waiting"], rendering: ["🎬", "Being made"],
    review: ["👀", "Ready to check"], approved: ["✅", "Approved"], error: ["⚠️", "Needs a retry"]
  };
  function loadRecent() {
    api("/api/jobs").then(function (r) {
      var ul = document.getElementById("recent");
      if (!ul) return;
      var jobs = r.jobs.filter(function (j) { return j.status !== "uploading" || j.clip_count > 0; }).slice(0, 10);
      if (!jobs.length) { ul.innerHTML = "<li>No reels yet. Your first one will show here.</li>"; return; }
      ul.innerHTML = jobs.map(function (j, i) {
        var s = STATUS[j.status] || ["•", j.status];
        return '<li><button data-i="' + i + '"><span class="em" aria-hidden="true">' + (j.hook_emoji || "🎬") + "</span>" +
          '<span class="what"><b>' + esc(j.club_label) + (j.hook_label ? " · " + esc(j.hook_label) : "") + "</b>" +
          esc(when(j.created)) + '</span><span class="st">' + s[0] + " " + esc(s[1]) + "</span></button></li>";
      }).join("");
      ul.querySelectorAll("button").forEach(function (b) {
        b.onclick = function () { go(routeForJob(jobs[Number(b.getAttribute("data-i"))])); };
      });
    }, function () {});
  }

  // ------------------------------------------------------------ screen 2: choose and go
  function screenChoose(id) {
    setSteps(2, 1);
    spinner();
    Promise.all([options(), api("/api/jobs/" + id)]).then(function (r) {
      var opts = r[0], job = r[1];
      if (job.status !== "uploading") return go(routeForJob(job));
      var MAX = 1500;
      var draftKey = "wg.brief." + id;
      var draft = {};
      try { draft = JSON.parse(store(draftKey) || "{}") || {}; } catch (e) { draft = {}; }
      function ideaChips(kind, items) {
        return '<div class="chips idea-chips" role="group" aria-label="' + (kind === "hook" ? "Hook ideas" : "Call to action ideas") + '">' +
          items.map(function (x, i) {
            return '<button type="button" class="chip chip-idea" data-box="' + kind + '" data-i="' + i + '">' +
              '<span aria-hidden="true">' + esc(x.emoji || (kind === "hook" ? "🎣" : "📣")) + "</span>" + esc(x.label) + "</button>";
          }).join("") + "</div>";
      }
      app.innerHTML =
        '<h1>Describe your reel</h1>' +
        '<p class="lead">📍 ' + esc(job.club_label) + " · " + job.clip_count + (job.clip_count === 1 ? " video" : " videos") + "</p>" +
        '<div class="field"><label for="hook">🎣 Describe your hook in detail</label>' +
        '<p class="hint">The first 2 seconds. The reel will follow your words exactly. Tap an idea to start from it.</p>' +
        ideaChips("hook", opts.hooks) +
        '<textarea id="hook" class="brief-box" rows="6" maxlength="' + MAX + '" placeholder="' +
        esc('e.g. Open on Brody mid-deadlift, then he looks at the camera. On screen: "WHY CANNING VALE TRAINS HERE". First line: "This is my second home."') +
        '"></textarea><div class="count" id="hookcount">0 / ' + MAX + "</div></div>" +
        '<div class="field"><label for="cta">📣 Describe your call to action in detail <span class="opt">(optional)</span></label>' +
        '<p class="hint">How it ends. Leave it blank for "Book a tour today".</p>' +
        ideaChips("cta", opts.ctas) +
        '<textarea id="cta" class="brief-box" rows="5" maxlength="' + MAX + '" placeholder="' +
        esc('e.g. End on the front desk with the team waving. On screen: "BOOK A TOUR TODAY". Brody says: "Come say hi."') +
        '"></textarea><div class="count" id="ctacount">0 / ' + MAX + "</div>" +
        '<div class="notice" id="factnote" hidden><span aria-hidden="true">💡</span><span>Only mention an offer or price if it\'s live. The reel won\'t show one it can\'t check: Tate gets a note instead.</span></div></div>' +
        '<button class="btn btn-primary btn-go" id="go" disabled>GO</button>' +
        '<p class="hint" id="gohint" aria-live="polite"></p>' +
        '<a class="btn" href="#/" style="margin-top:20px">← Add more videos</a>';
      var hook = document.getElementById("hook"), cta = document.getElementById("cta"), btn = document.getElementById("go");
      hook.value = draft.hook || ""; cta.value = draft.cta || "";
      var FACT = /\$|%|\b(free|price[sd]?|offers?|discounts?|deals?|promos?|specials?|sav(e|ing|ings)|joining fee|trial|pass(es)?|half|cheap(er|est)?)\b/i;
      function sync() {
        var h = hook.value.trim(), c = cta.value.trim();
        document.getElementById("hookcount").textContent = hook.value.length + " / " + MAX;
        document.getElementById("ctacount").textContent = cta.value.length + " / " + MAX;
        document.getElementById("factnote").hidden = !(FACT.test(h) || FACT.test(c));
        btn.disabled = !h;
        document.getElementById("gohint").textContent = btn.disabled ? "👆 Describe your hook, then press GO." : "";
        store(draftKey, JSON.stringify({ hook: hook.value, cta: cta.value }));
      }
      app.querySelectorAll(".chip-idea").forEach(function (b) {
        b.onclick = function () {
          var kind = b.getAttribute("data-box"), i = Number(b.getAttribute("data-i"));
          var box = kind === "hook" ? hook : cta;
          var add = kind === "hook" ? (opts.hooks[i].brief || opts.hooks[i].label) : opts.ctas[i].text;
          var cur = box.value.replace(/\s+$/, "");
          box.value = (cur ? cur + "\n" : "") + add;
          box.focus();
          try { box.setSelectionRange(box.value.length, box.value.length); } catch (e) { /* older browsers */ }
          sync();
        };
      });
      hook.oninput = cta.oninput = sync;
      sync();
      btn.onclick = function () {
        if (!hook.value.trim()) return sync();
        btn.disabled = true; btn.textContent = "…";
        api("/api/jobs/" + id + "/go", { method: "POST", body: { hook_text: hook.value, cta_text: cta.value } }).then(function () {
          store(draftKey, null);
          store("wg.draftJob", null);
          up = { jobId: null, items: [], restored: 0, busy: false };
          go("#/working/" + id);
        }, function (err) {
          btn.textContent = "GO"; sync();
          if (err.status === 409) return api("/api/jobs/" + id).then(function (j) { go(routeForJob(j)); });
          document.getElementById("gohint").textContent = "😕 " + (err.message || "That didn't work. Try again.");
        });
      };
    }, failed);
  }

  // ------------------------------------------------------------ working screen
  var STAGES = [
    { id: "cutting", em: "✂️", label: "Cutting" },
    { id: "captions", em: "💬", label: "Captions" },
    { id: "music", em: "🎵", label: "Music" },
    { id: "done", em: "✅", label: "Done" }
  ];
  function screenWorking(id) {
    setSteps(3, 2);
    spinner();
    var drawn = false;
    function tick() {
      api("/api/jobs/" + id).then(function (job) {
        if (job.status === "review" || job.status === "approved" || job.status === "error") return go("#/review/" + id);
        if (job.status === "uploading") return go("#/choose/" + id);
        if (!drawn) {
          app.innerHTML = '<h1>Making your reel…</h1>' +
            '<p class="lead">📍 ' + esc(job.club_label) + (job.hook_label ? " · " + esc(job.hook_emoji || "") + " " + esc(job.hook_label) : "") +
            (job.version > 1 ? " · version " + job.version : "") + "</p>" +
            '<div class="progress" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100"><i id="pbar" style="width:5%"></i></div>' +
            '<p id="qmsg" class="hint"></p>' +
            '<ol class="stages" id="stages"></ol>' +
            '<div class="banner banner-info">⏱️ This can take a few minutes. It\'s fine to close this page: come back later from <b>Your recent reels</b>.</div>' +
            '<a class="btn" href="#/">🏠 Back to start</a>';
          drawn = true;
        }
        var idx = job.stage === "queued" ? -1 : Math.max(0, STAGES.map(function (s) { return s.id; }).indexOf(job.stage));
        var pct = idx < 0 ? 5 : Math.min(100, 12 + idx * 29);
        var bar = document.getElementById("pbar");
        bar.style.width = pct + "%";
        bar.parentNode.setAttribute("aria-valuenow", pct);
        document.getElementById("qmsg").textContent = idx < 0 ?
          (job.queue_position > 0 ? "⏳ Waiting its turn: " + job.queue_position + (job.queue_position === 1 ? " reel" : " reels") + " ahead." : "⏳ Starting…") : "";
        document.getElementById("stages").innerHTML = STAGES.map(function (s, i) {
          var cls = idx < 0 ? "wait" : i < idx ? "done" : i === idx ? "now" : "wait";
          return '<li class="' + cls + '"' + (cls === "now" ? ' aria-current="step"' : "") + '><span class="em" aria-hidden="true">' +
            (cls === "done" ? "✔️" : s.em) + "</span>" + s.label + (cls === "now" ? "…" : "") + "</li>";
        }).join("");
      }, failed);
    }
    tick();
    every(tick, 3000);
  }

  // ------------------------------------------------------------ screen 3: review
  function screenReview(id, wantV) {
    setSteps(3, 2);
    spinner();
    Promise.all([options(), api("/api/jobs/" + id)]).then(function (r) {
      var opts = r[0], job = r[1];
      if (job.status === "uploading") return go("#/choose/" + id);
      var vs = job.versions;
      var making = job.status === "queued" || job.status === "rendering";
      if (!vs.length && making) return go("#/working/" + id);
      var sel = vs.filter(function (v) { return v.version === wantV; })[0] || vs[vs.length - 1];
      var html = "<h1>Check your reel</h1>";
      if (job.status === "error") {
        html += '<div class="banner banner-bad"><h2>😕 ' + esc(job.error || "That one didn't work, tap Try again") + "</h2>" +
          '<button class="btn btn-primary" id="retry">🔄 Try again</button></div>';
      }
      if (making) {
        html += '<div class="banner banner-info"><b>⏳ Version ' + job.version + " is being made.</b> " +
          '<a href="#/working/' + esc(id) + '">Watch progress</a></div>';
      }
      if (job.status === "approved") {
        html += '<div class="banner banner-ok"><h2>✅ Approved (version ' + job.approved_version + ")</h2>" +
          "<p>Saved for Tate. Download it below if you need it.</p>" + downloads(id, job.approved_version, vs) + "</div>";
      }
      if (sel) {
        if (vs.length > 1 || making) {
          html += '<div class="tabs" role="tablist" aria-label="Versions">' + vs.map(function (v) {
            return '<button class="tab" role="tab" aria-selected="' + (v.version === sel.version) + '" data-v="' + v.version + '">v' + v.version + "</button>";
          }).join("") + (making ? '<button class="tab" data-working="1">v' + job.version + " ⏳</button>" : "") + "</div>";
        }
        html += '<video class="player" controls playsinline preload="metadata" poster="' + esc(media("/api/jobs/" + id + "/renders/v" + sel.version + ".jpg")) +
          '" src="' + esc(media("/api/jobs/" + id + "/renders/v" + sel.version + ".mp4")) + '"></video>' +
          '<div class="card" style="margin-top:14px"><div class="label">📝 Caption</div><div class="caption">' + esc(sel.caption || "(no caption)") + "</div>" +
          (sel.hashtags.length ? '<div class="tags">' + esc(sel.hashtags.join(" ")) + "</div>" : "") + "</div>";
        if (!making && job.status !== "error") {
          html += '<div id="actions" class="btn-row">' +
            '<button class="btn btn-green" id="approve">✅ Approve</button>' +
            '<button class="btn btn-dark" id="refine">✏️ Refine</button></div>' +
            '<div id="approved" class="banner banner-ok" hidden></div>' +
            refinePanel(opts);
        }
      }
      html += '<a class="btn" href="#/" style="margin-top:20px">🏠 Make another reel</a>';
      app.innerHTML = html;

      app.querySelectorAll(".tab[data-v]").forEach(function (b) {
        b.onclick = function () { go("#/review/" + id + "?v=" + b.getAttribute("data-v")); };
      });
      var w = app.querySelector(".tab[data-working]");
      if (w) w.onclick = function () { go("#/working/" + id); };
      var retry = document.getElementById("retry");
      if (retry) retry.onclick = function () {
        retry.disabled = true;
        api("/api/jobs/" + id + "/retry", { method: "POST", body: {} }).then(function () { go("#/working/" + id); },
          function (e) { retry.disabled = false; alert(e.message || "That didn't work"); });
      };
      if (making) every(function () {
        api("/api/jobs/" + id).then(function (j) { if (j.status !== job.status) route(); }, function () {});
      }, 5000);
      wireDownloads(app, id, vs);
      if (sel && !making && job.status !== "error") wireActions(id, sel, vs);
    }, failed);
  }

  function downloads(id, v, vs) {
    return '<div class="stack">' +
      '<a class="btn btn-dark" href="' + esc(media("/api/jobs/" + id + "/renders/v" + v + ".mp4", "download=1")) + '" download>⬇️ Download the video</a>' +
      '<button class="btn" data-copy="' + v + '">📋 Copy the caption</button>' +
      '<button class="btn" data-dlcap="' + v + '">⬇️ Download the caption</button></div>';
  }
  function captionText(vs, v) {
    var x = vs.filter(function (y) { return y.version === v; })[0];
    return x ? (x.caption + "\n\n" + x.hashtags.join(" ")).trim() + "\n" : "";
  }
  function wireDownloads(root, id, vs) {
    root.querySelectorAll("[data-copy]").forEach(function (b) {
      b.onclick = function () {
        var t = captionText(vs, Number(b.getAttribute("data-copy")));
        var done = function () { b.textContent = "✔️ Copied!"; };
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(done, function () { fallbackCopy(t); done(); });
        else { fallbackCopy(t); done(); }
      };
    });
    root.querySelectorAll("[data-dlcap]").forEach(function (b) {
      b.onclick = function () {
        var blob = new Blob([captionText(vs, Number(b.getAttribute("data-dlcap")))], { type: "text/plain" });
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "WorldGym-caption-" + id.slice(0, 13) + ".txt";
        document.body.appendChild(a); a.click(); a.remove();
      };
    });
  }
  function fallbackCopy(t) {
    var ta = document.createElement("textarea");
    ta.value = t; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) { /* nothing */ }
    ta.remove();
  }

  function refinePanel(opts) {
    return '<div id="refinebox" class="card" hidden style="margin-top:16px">' +
      '<h2 style="margin-top:0">What should change?</h2><p>Tap one or more.</p>' +
      '<div class="chips">' + opts.chips.map(function (c) {
        return '<button class="chip" aria-pressed="false" data-chip="' + esc(c.id) + '"><span aria-hidden="true">' + esc(c.emoji || "") + "</span>" + esc(c.label) + "</button>";
      }).join("") + "</div>" +
      '<label class="label" for="note">💬 Anything else?</label>' +
      '<textarea id="note" maxlength="280" placeholder="Anything else? e.g. hook is too slow"></textarea>' +
      '<div class="count" id="count">0 / 280</div>' +
      '<button class="btn btn-primary" id="better" disabled>✨ Make it better</button>' +
      '<p class="hint" id="refhint" aria-live="polite"></p></div>';
  }

  function wireActions(id, sel, vs) {
    var approve = document.getElementById("approve");
    var refine = document.getElementById("refine");
    var box = document.getElementById("refinebox");
    var note = document.getElementById("note");
    var better = document.getElementById("better");
    var banner = document.getElementById("approved");
    approve.onclick = function () {
      approve.disabled = true; approve.textContent = "Saving…";
      api("/api/jobs/" + id + "/approve", { method: "POST", body: { version: sel.version } }).then(function () {
        banner.innerHTML = "<h2>✅ Saved! Tate has it.</h2><p>Version " + sel.version + " is approved.</p>" + downloads(id, sel.version, vs);
        banner.hidden = false;
        document.getElementById("actions").hidden = true;
        box.hidden = true;
        wireDownloads(banner, id, vs);
        banner.scrollIntoView({ behavior: "smooth", block: "start" });
      }, function (e) { approve.disabled = false; approve.textContent = "✅ Approve"; alert(e.message || "That didn't work"); });
    };
    refine.onclick = function () {
      box.hidden = !box.hidden;
      if (!box.hidden) box.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    function chosen() {
      return Array.prototype.map.call(box.querySelectorAll('.chip[aria-pressed="true"]'), function (c) { return c.getAttribute("data-chip"); });
    }
    function sync() {
      document.getElementById("count").textContent = note.value.length + " / 280";
      better.disabled = !(chosen().length || note.value.trim());
    }
    box.querySelectorAll(".chip").forEach(function (c) {
      c.onclick = function () { c.setAttribute("aria-pressed", c.getAttribute("aria-pressed") === "true" ? "false" : "true"); sync(); };
    });
    note.oninput = sync;
    better.onclick = function () {
      better.disabled = true; better.textContent = "Sending…";
      api("/api/jobs/" + id + "/refine", { method: "POST", body: { chips: chosen(), text: note.value.slice(0, 280), version: sel.version } })
        .then(function () { go("#/working/" + id); }, function (e) {
          better.textContent = "✨ Make it better"; sync();
          document.getElementById("refhint").textContent = "😕 " + (e.message || "That didn't work. Try again.");
        });
    };
  }

  // ------------------------------------------------------------ start
  window.addEventListener("hashchange", route);
  checkHealth().then(function () { if (!offline) route(); });
})();
