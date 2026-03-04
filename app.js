(() => {
  // Guess My Vibe — Identity Engine (PWA, no backend)
  // Flow:
  // - Owner sets self traits (3) locally
  // - Owner shares challenge link with encoded self traits in URL param v (3 chars)
  // - Guesser opens link, picks 3 traits, shares back link with g (3 chars)
  // - Owner opens back link, holds to reveal match (computed from v vs g)

  const $ = (id) => document.getElementById(id);
  const qs = new URLSearchParams(location.search);

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const todayKey = () => new Date().toISOString().slice(0, 10);

  // ---------- Traits ----------
  const TRAITS = [
    { key: "intense",   label: "intense",   emoji: "🔥", accent: "#ff5a5f" },
    { key: "grounded",  label: "grounded",  emoji: "🌿", accent: "#34c759" },
    { key: "romantic",  label: "romantic",  emoji: "💗", accent: "#ff2d55" },
    { key: "chaotic",   label: "chaotic",   emoji: "🌀", accent: "#ff9f0a" },
    { key: "mysterious",label: "mysterious",emoji: "👁", accent: "#af52de" },
    { key: "logical",   label: "logical",   emoji: "🧠", accent: "#0a84ff" },
    { key: "confident", label: "confident", emoji: "⭐", accent: "#ffd60a" },
    { key: "soft",      label: "soft",      emoji: "😌", accent: "#64d2ff" },
    { key: "detached",  label: "detached",  emoji: "🧊", accent: "#5e5ce6" },
    { key: "playful",   label: "playful",   emoji: "🎭", accent: "#ffcc00" },
    { key: "loyal",     label: "loyal",     emoji: "🤍", accent: "#a1a1aa" },
    { key: "ambitious", label: "ambitious", emoji: "🚀", accent: "#30d158" },
  ];

  // 4 internal dimensions (0-100): Energy, Emotion, Stability, Presence
  // Mapping is intentionally hand-tuned for "feels right" rather than scientific claims.
  const DIM = {
    intense:   [85,65,40,70],
    grounded:  [30,40,90,40],
    romantic:  [60,90,50,60],
    chaotic:   [95,55,15,75],
    mysterious:[50,60,55,30],
    logical:   [40,20,85,45],
    confident: [70,50,75,85],
    soft:      [20,85,65,35],
    detached:  [35,15,70,25],
    playful:   [75,60,50,80],
    loyal:     [45,70,85,55],
    ambitious: [65,40,80,70],
  };

  // Encode 12 traits as base36 indices: 0-9,a,b (3 chars for 3 picks)
  const idxToChar = (i) => i.toString(36);
  const charToIdx = (c) => {
    const i = parseInt(c, 36);
    return Number.isFinite(i) ? i : -1;
  };

  function encodePick(idxs){
    const uniq = [...new Set(idxs)].filter(i => i>=0 && i<TRAITS.length);
    if (uniq.length !== 3) return "";
    return uniq.map(idxToChar).join("");
  }
  function decodePick(s){
    if (!s || typeof s !== "string") return null;
    s = s.trim().toLowerCase();
    if (s.length !== 3) return null;
    const idxs = [...s].map(charToIdx);
    if (idxs.some(i => i < 0 || i >= TRAITS.length)) return null;
    // Ensure unique
    if (new Set(idxs).size !== 3) return null;
    return idxs;
  }

  function picksToLabels(idxs){
    return idxs.map(i => `${TRAITS[i].emoji} ${TRAITS[i].label}`.trim());
  }
  function picksToKeys(idxs){
    return idxs.map(i => TRAITS[i].key);
  }

  // ---------- Local storage ----------
  const LS_SELF = "gmv_self_v1"; // string like "03b"
  const LS_SELFIE = "gmv_selfie_v1"; // dataURL
  const LS_GUESS_HIST = "gmv_guess_hist_v1"; // JSON array of encoded picks

  // ---------- Daily lens (simple, no backend) ----------
  // Lens adjusts weighting slightly so repeat plays feel fresh.
  const LENSES = [
    { name: "Energy",    w:[1.55,1.00,1.00,1.05] },
    { name: "Emotion",   w:[1.00,1.55,1.00,1.05] },
    { name: "Stability", w:[1.00,1.00,1.55,1.05] },
    { name: "Social",    w:[1.05,1.00,1.00,1.55] },
  ];
  function todayLens(){
    const d = new Date().getDay(); // 0..6
    return LENSES[d % LENSES.length];
  }

  function getSelfPick(){
    const s = localStorage.getItem(LS_SELF);
    return decodePick(s);
  }
  function setSelfPick(idxs){
    localStorage.setItem(LS_SELF, encodePick(idxs));
  }

  // ---------- Daily guess limit (local, per device) ----------
  // NOTE: For testing builds we disable the daily cap entirely.
  // Set to true for unlimited testing.
  const TEST_UNLIMITED_GUESSES = true;

  const LIMIT_PER_DAY = 3;
  function guessCountKey(){ return `gmv_guess_count_${todayKey()}`; }
  function getGuessCount(){
    if (TEST_UNLIMITED_GUESSES) return 0;
    return parseInt(localStorage.getItem(guessCountKey()) || "0", 10) || 0;
  }
  function incGuessCount(){
    if (TEST_UNLIMITED_GUESSES) return 0;
    const c = getGuessCount() + 1;
    localStorage.setItem(guessCountKey(), String(c));
    return c;
  }
  function guessesLeft(){
    if (TEST_UNLIMITED_GUESSES) return 999;
    return Math.max(0, LIMIT_PER_DAY - getGuessCount());
  }

  // ---------- UI helpers ----------
  function show(screenId){
    document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
    $(screenId).classList.add("active");
  }

  function toast(msg){
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(()=>t.classList.remove("show"), 1400);
  }

  function openModal(title, html){
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = html;
    $("modalBackdrop").classList.add("show");
    $("modalBackdrop").setAttribute("aria-hidden","false");
  }
  function closeModal(){
    $("modalBackdrop").classList.remove("show");
    $("modalBackdrop").setAttribute("aria-hidden","true");
    $("modalBody").innerHTML = "";
  }

  function haptic(ms=18){
    try{ if (navigator.vibrate) navigator.vibrate(ms); }catch(e){}
  }

  // Share helper: never fallback on user cancel
  function isAbortError(err){
    const name = (err && err.name) ? String(err.name) : "";
    const msg = (err && err.message) ? String(err.message) : "";
    if (name === "AbortError") return true;
    // Android / Chromium variants on cancel
    if (name === "NotAllowedError" && /cancel|dismiss|abort/i.test(msg)) return true;
    return false;
  }
  async function tryNativeShare(payload){
    if (!navigator.share) return { ok:false, cancelled:false, reason:"no-share" };
    try{
      await navigator.share(payload);
      return { ok:true, cancelled:false };
    }catch(err){
      if (isAbortError(err)) return { ok:false, cancelled:true, reason:"cancel" };
      return { ok:false, cancelled:false, reason:String(err?.name || err) };
    }
  }

  // ---------- Core math ----------
  function profileFromPick(idxs){
    const keys = picksToKeys(idxs);
    const sum = [0,0,0,0];
    for (const k of keys){
      const v = DIM[k];
      for (let d=0; d<4; d++) sum[d] += v[d];
    }
    return sum.map(v => v/3);
  }

  function matchPct(selfIdxs, guessIdxs){
    const a = profileFromPick(selfIdxs);
    const b = profileFromPick(guessIdxs);
    const diffs = a.map((v,i) => Math.abs(v - b[i]));
    const lens = todayLens();
    const w = lens.w;
    const weighted = diffs.map((d,i)=> d * w[i]);
    const mean = weighted.reduce((x,y)=>x+y,0) / weighted.length; // ~0..155
    const pct = Math.round(clamp(100 - (mean * 0.82), 0, 100));
    return { pct, a, b, diffs };
  }

  function bestInsight(selfProfile, guessProfile){
    // Choose largest dimension gap and phrase it minimally.
    const names = [
      { hi:"more intense", lo:"calmer" },       // Energy
      { hi:"more romantic", lo:"more logical" },// Emotion
      { hi:"more grounded", lo:"more chaotic" },// Stability
      { hi:"more confident", lo:"more reserved" },// Presence
    ];
    let best = { i:0, mag:0, dir:0 };
    for (let i=0;i<4;i++){
      const d = guessProfile[i] - selfProfile[i];
      const mag = Math.abs(d);
      if (mag > best.mag){
        best = { i, mag, dir: Math.sign(d) };
      }
    }
    if (best.mag < 10){
      return "They read you pretty accurately.";
    }
    const phr = best.dir >= 0 ? names[best.i].hi : names[best.i].lo;
    return `They see you as ${phr} than you are.`;
  }

  function interpretationLine(pct){
    // Keep this ultra-minimal (reveal screen should not feel text-heavy)
    if (pct >= 85) return "They almost got you.";
    if (pct >= 65) return "Pretty close.";
    if (pct >= 40) return "Not quite.";
    return "Way off.";
  }

  function animatePercent(el, target){
    // Micro-delight: animate 0 → target for stronger reveal moment
    try{ el.classList.add("popIn"); }catch(e){}
    const start = performance.now();
    const dur = 720;
    const from = 0;
    const tick = (now) => {
      const t = clamp((now - start) / dur, 0, 1);
      // easeOutCubic
      const e = 1 - Math.pow(1 - t, 3);
      const v = Math.round(from + (target - from) * e);
      el.textContent = `${v}%`;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // ---------- Local aggregation ("How others see you") ----------
  function loadGuessHistory(){
    try{
      const raw = localStorage.getItem(LS_GUESS_HIST);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(s => typeof s === "string") : [];
    }catch(e){
      return [];
    }
  }
  function saveGuessHistory(arr){
    localStorage.setItem(LS_GUESS_HIST, JSON.stringify(arr.slice(-40))); // cap
  }
  function recordGuessPick(guessIdxs){
    const enc = encodePick(guessIdxs);
    if (!enc) return;
    const hist = loadGuessHistory();
    hist.push(enc);
    saveGuessHistory(hist);
  }
  function aggregateTopTraits(){
    const hist = loadGuessHistory();
    const counts = new Map();
    for (const enc of hist){
      const idxs = decodePick(enc);
      if (!idxs) continue;
      for (const i of idxs){
        const key = TRAITS[i].key;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    const sorted = [...counts.entries()].sort((a,b)=>b[1]-a[1]);
    const top = sorted.slice(0,4).map(([k,n]) => {
      const t = TRAITS.find(x => x.key === k);
      return { label: `${t?.emoji || ""} ${t?.label || k}`.trim(), n };
    });
    return { top, total: hist.length };
  }

  // ---------- Trait grid component ----------
  function renderTraitGrid(container, state){
    container.innerHTML = "";
    for (let i=0;i<TRAITS.length;i++){
      const btn = document.createElement("button");
      btn.className = "vibeBtn";
      btn.type = "button";
      btn.dataset.idx = String(i);
      btn.style.setProperty("--accent", TRAITS[i].accent);
      btn.innerHTML = `<div class="vTop">TRAIT</div><div class="vMain"><span class="vEm">${TRAITS[i].emoji}</span>${TRAITS[i].label}</div>`;
      btn.addEventListener("click", () => {
        haptic();
        const idx = i;
        const pos = state.selected.indexOf(idx);
        if (pos >= 0){
          state.selected.splice(pos,1);
        } else {
          if (state.selected.length >= 3) return;
          state.selected.push(idx);
        }
        updateTraitSelectionUI(container, state);
        state.onChange?.(state.selected.slice());
      });
      container.appendChild(btn);
    }
    updateTraitSelectionUI(container, state);
  }

  function updateTraitSelectionUI(container, state){
    container.querySelectorAll(".vibeBtn").forEach(btn => {
      const idx = parseInt(btn.dataset.idx,10);
      const on = state.selected.includes(idx);
      btn.classList.toggle("on", on);
    });
    if (state.counterEl){
      const left = state.max - state.selected.length;
      state.counterEl.textContent = state.selected.length >= state.max
        ? "Ready"
        : `${left} left`;
    }
    if (state.submitBtn){
      state.submitBtn.disabled = state.selected.length !== state.max;
    }
  }

  // ---------- Storycard (Dark Premium) ----------
  function drawEyesMark(ctx, x, y, size, opacity){
    ctx.save();
    ctx.globalAlpha = opacity;
    const w = size;
    const h = size * 0.55;
    const gap = size * 0.18;
    const eyeW = (w - gap) / 2;
    const eyeH = h;

    const g = ctx.createRadialGradient(x + w*0.55, y + h*0.45, 0, x + w*0.55, y + h*0.45, w);
    g.addColorStop(0, "rgba(170,120,255,0.35)");
    g.addColorStop(1, "rgba(170,120,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x + w*0.55, y + h*0.45, w*0.75, h*0.9, 0, 0, Math.PI*2);
    ctx.fill();

    const drawEye = (ex) => {
      ctx.fillStyle = "rgba(245,245,247,0.92)";
      ctx.beginPath();
      ctx.ellipse(ex + eyeW/2, y + eyeH/2, eyeW/2, eyeH/2, 0, 0, Math.PI*2);
      ctx.fill();

      ctx.fillStyle = "rgba(170,120,255,0.55)";
      ctx.beginPath();
      ctx.ellipse(ex + eyeW/2, y + eyeH/2, eyeW*0.22, eyeH*0.22, 0, 0, Math.PI*2);
      ctx.fill();

      ctx.fillStyle = "rgba(15,16,20,0.85)";
      ctx.beginPath();
      ctx.ellipse(ex + eyeW/2, y + eyeH/2, eyeW*0.12, eyeH*0.12, 0, 0, Math.PI*2);
      ctx.fill();

      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.beginPath();
      ctx.ellipse(ex + eyeW*0.62, y + eyeH*0.36, eyeW*0.06, eyeH*0.06, 0, 0, Math.PI*2);
      ctx.fill();
    };

    drawEye(x);
    drawEye(x + eyeW + gap);
    ctx.restore();
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight){
    const words = String(text || "").split(/\s+/);
    let line = "";
    for (let n = 0; n < words.length; n++){
      const test = line ? line + " " + words[n] : words[n];
      if (ctx.measureText(test).width > maxWidth && line){
        ctx.fillText(line, x, y);
        line = words[n];
        y += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, y);
    return y;
  }

  function createStoryCardBlob({ pct, selfLabels, guessLabels, twist, selfieDataUrl }){
    const W = 1080, H = 1920;
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");

    ctx.fillStyle = "#0B0C10";
    ctx.fillRect(0,0,W,H);

    const glow = ctx.createRadialGradient(W/2, H*0.34, 0, W/2, H*0.34, 860);
    glow.addColorStop(0, "rgba(170,120,255,0.18)");
    glow.addColorStop(0.55, "rgba(30,16,70,0.12)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0,0,W,H);

    const vig = ctx.createRadialGradient(W/2, H/2, 600, W/2, H/2, 1300);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.35)");
    ctx.fillStyle = vig;
    ctx.fillRect(0,0,W,H);

    ctx.textAlign = "left";

    // top brand
    ctx.fillStyle = "rgba(245,245,247,0.90)";
    ctx.font = "650 56px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    ctx.fillText("👀 Guess my vibe", 96, 170);

    // selfie (optional) top-right circle
    if (selfieDataUrl){
      const img = new Image();
      img.src = selfieDataUrl;
      // draw synchronously if cached; otherwise will still render onload before toBlob via next tick below
      const draw = () => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(W-170, 170, 96, 0, Math.PI*2);
        ctx.clip();
        ctx.drawImage(img, W-266, 74, 192, 192);
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.16)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(W-170, 170, 96, 0, Math.PI*2);
        ctx.stroke();
        ctx.restore();
      };
      if (img.complete) draw();
      else img.onload = draw;
    } else {
      // eyes mark watermark
      drawEyesMark(ctx, W-260, 110, 170, 0.70);
    }

    // big percent
    ctx.fillStyle = "rgba(245,245,247,0.98)";
    ctx.font = "900 260px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    ctx.fillText(`${pct}%`, 96, 610);

    ctx.fillStyle = "rgba(245,245,247,0.65)";
    ctx.font = "750 54px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    ctx.fillText("match", 96, 690);

    // section label
    ctx.fillStyle = "rgba(245,245,247,0.70)";
    ctx.font = "750 44px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    ctx.fillText("They see me as:", 96, 820);

    // traits list (use guess labels)
    ctx.fillStyle = "rgba(245,245,247,0.92)";
    ctx.font = "850 72px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    for (let i=0;i<guessLabels.length;i++){
      ctx.fillText(guessLabels[i], 96, 920 + i*110);
    }

    // twist
    ctx.fillStyle = "rgba(245,245,247,0.70)";
    ctx.font = "700 54px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    const twistText = twist || "Do you see me the same?";
    wrapText(ctx, twistText, 96, 1290, W-192, 64);

    // footer tagline (kept minimal)
    ctx.fillStyle = "rgba(245,245,247,0.58)";
    ctx.font = "750 50px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    ctx.fillText("You think you know me?", 96, H-168);

    ctx.fillStyle = "rgba(245,245,247,0.42)";
    ctx.font = "700 40px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial";
    ctx.fillText("Try it ↓", 96, H-110);

    return new Promise((resolve) => {
      // Let any pending image onload paint first.
      setTimeout(() => c.toBlob((blob)=> resolve(blob), "image/png", 0.92), 30);
    });
  }

  // ---------- Routing / Flow ----------
  const vParam = qs.get("v"); // owner self (encoded)
  const gParam = qs.get("g"); // guess (encoded)

  const state = {
    ownerPick: decodePick(vParam),
    guessPick: decodePick(gParam),
    lastResult: null, // {pct, insight, selfLabels, guessLabels}
  };

  function updateHome(){
    const self = getSelfPick();
    if (!self){
      show("scr_setup");
      return;
    }
    $("home_traits").textContent = picksToLabels(self).join(" • ");
    // selfie chip
    const s = localStorage.getItem(LS_SELFIE);
    if (s){
      $("home_selfie").src = s;
      $("home_selfieChip").style.display = "flex";
    } else {
      $("home_selfieChip").style.display = "none";
    }
    $("btn_challenge").disabled = false;
    show("scr_home");
  }

  function buildChallengeLink(ownerPickIdxs){
    const v = encodePick(ownerPickIdxs);
    const u = new URL(location.href);
    u.search = "";
    u.searchParams.set("v", v);
    return u.toString();
  }

  function buildReturnLink(ownerPickIdxs, guessIdxs){
    const v = encodePick(ownerPickIdxs);
    const g = encodePick(guessIdxs);
    const u = new URL(location.href);
    u.search = "";
    u.searchParams.set("v", v);
    u.searchParams.set("g", g);
    return u.toString();
  }

  async function shareTextLink({ title, text, url }){
    const payload = { title, text, url };
    const res = await tryNativeShare(payload);
    if (res.ok) return true;
    if (res.cancelled) return false;
    // fallback: copy
    try{
      await navigator.clipboard.writeText(url);
      toast("Link copied");
      return true;
    }catch(e){
      toast("Copy failed");
      return false;
    }
  }

  // Share copy (WhatsApp / iMessage etc.)
  const CHALLENGE_TEXT = "Quick challenge.\n\nPick 3 traits that describe me.\n\nLet’s see how close you get 👀";

  // ---------- Setup screen ----------
  function initSetup(){
    const grid = $("setup_grid");
    const counter = $("setup_counter");
    const btnSave = $("btn_saveSelf");

    const st = {
      selected: [],
      max: 3,
      counterEl: counter,
      submitBtn: btnSave,
      onChange: () => {}
    };
    renderTraitGrid(grid, st);

    // Selfie (optional)
    const selfieInput = $("selfieInput");
    const selfieImg = $("setup_selfie");
    const btnAdd = $("btn_add_selfie");
    const btnRemove = $("btn_remove_selfie");

    function refreshSelfieUI(){
      const data = localStorage.getItem(LS_SELFIE);
      if (data){
        selfieImg.src = data;
        selfieImg.style.display = "block";
        btnRemove.style.display = "inline-flex";
        btnAdd.textContent = "Update selfie";
      } else {
        selfieImg.removeAttribute("src");
        selfieImg.style.display = "none";
        btnRemove.style.display = "none";
        btnAdd.textContent = "Add selfie (optional)";
      }
    }
    refreshSelfieUI();

    btnAdd.addEventListener("click", () => selfieInput.click());
    btnRemove.addEventListener("click", () => {
      localStorage.removeItem(LS_SELFIE);
      refreshSelfieUI();
      toast("Selfie removed");
    });

    selfieInput.addEventListener("change", () => {
      const file = selfieInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = String(e.target?.result || "");
        if (!dataUrl.startsWith("data:image")) return;
        localStorage.setItem(LS_SELFIE, dataUrl);
        refreshSelfieUI();
        toast("Selfie saved");
      };
      reader.readAsDataURL(file);
    });

    btnSave.addEventListener("click", () => {
      if (st.selected.length !== 3) return;
      setSelfPick(st.selected);
      haptic(25);
      updateHome();
    });

    $("btn_setup_back").addEventListener("click", () => {
      // Back goes to home if already has self, else stays
      if (getSelfPick()) updateHome();
    });
  }

  // ---------- Guess screen ----------
  function initGuess(){
    const grid = $("guess_grid");
    const counter = $("guess_counter");
    const btnSend = $("btn_sendGuess");
    const leftEl = $("guess_left");

    const st = {
      selected: [],
      max: 3,
      counterEl: counter,
      submitBtn: btnSend,
      onChange: () => {}
    };
    renderTraitGrid(grid, st);

    function refreshLeft(){
      const left = guessesLeft();
      if (TEST_UNLIMITED_GUESSES){
        leftEl.textContent = "Unlimited guesses";
        btnSend.disabled = st.selected.length !== 3;
        $("guess_limit").style.display = "none";
        return;
      }
      leftEl.textContent = `${left} guess${left===1?"":"es"} left today`;
      btnSend.disabled = st.selected.length !== 3 || left <= 0;
      $("guess_limit").style.display = (left <= 0) ? "block" : "none";
    }

    refreshLeft();

    st.onChange = refreshLeft;

    btnSend.addEventListener("click", async () => {
      const left = guessesLeft();
      if (left <= 0) return;
      if (st.selected.length !== 3) return;

      incGuessCount();
      refreshLeft();

      const ownerPick = state.ownerPick;
      const returnLink = buildReturnLink(ownerPick, st.selected);

      const ok = await shareTextLink({
        title: "Guess my vibe",
        text: "I guessed your vibe. Think I’m right?",
        url: returnLink
      });
      if (ok) show("scr_guess_sent");
    });

    $("btn_guess_back").addEventListener("click", () => {
      // If opened as link, allow returning to intro screen (same)
      show("scr_guess_intro");
    });
  }

  // ---------- Guess intro screen ----------
  function initGuessIntro(){
    $("btn_start_guess").addEventListener("click", () => {
      if (!TEST_UNLIMITED_GUESSES && guessesLeft() <= 0){
        toast("No guesses left today");
        return;
      }
      show("scr_guess");
    });
  }

  // ---------- Reveal (owner) ----------
  function initReveal(){
    const hold = $("holdBtn");
    const ring = $("ring");
    const hint = $("holdHint");

    let downAt = 0;
    let raf = 0;
    let timer = 0;
    const HOLD_MS = 850;

    function reset(){
      ring.style.transform = "scale(0)";
      hint.textContent = "release to cancel";
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      raf = 0; timer = 0;
    }

    function animate(){
      const t = performance.now() - downAt;
      const p = clamp(t / HOLD_MS, 0, 1);
      ring.style.transform = `scale(${p})`;
      if (p < 1) raf = requestAnimationFrame(animate);
    }

    function startHold(){
      haptic();
      downAt = performance.now();
      ring.style.transform = "scale(0)";
      hint.textContent = "keep holding…";
      raf = requestAnimationFrame(animate);
      timer = setTimeout(() => {
        completeHold();
      }, HOLD_MS);
    }

    function endHold(){
      if (!timer) return;
      reset();
    }

    function completeHold(){
      reset();
      haptic(28);
      // compute result using v vs g
      const selfIdxs = state.ownerPick;
      const guessIdxs = state.guessPick;
      const { pct, a, b } = matchPct(selfIdxs, guessIdxs);

      const selfLabels = picksToLabels(selfIdxs);
      const guessLabels = picksToLabels(guessIdxs);

      // Stronger reveal moment
      $("res_pct").textContent = `0%`;
      animatePercent($("res_pct"), pct);
      // Keep reveal copy minimal + social prompt
      $("pctMetaText").textContent = "";
      $("res_line1").textContent = interpretationLine(pct);
      $("res_line2").textContent = "One layer stayed hidden.";
      $("res_q").textContent = "Who thinks they know you best?";

      $("res_they").textContent = guessLabels.join(" • ");
      $("res_you").textContent = selfLabels.join(" • ");

      // Record guess locally for "How others see you" (device-only)
      recordGuessPick(guessIdxs);

      const l2 = $("res_line2").textContent;
      // Storycard twist: short, shareable, question-based
      const twist = (pct >= 85)
        ? "Do you see me the same?"
        : (pct >= 65)
          ? "What would you pick for me?"
          : "Do you really know me?";

      state.lastResult = {
        pct,
        selfLabels,
        guessLabels,
        line1: $("res_line1").textContent,
        line2: l2,
        twist,
        lens: todayLens().name,
      };

      show("scr_reveal");
    }

    // pointer events
    hold.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      startHold();
    });
    window.addEventListener("pointerup", () => endHold());
    window.addEventListener("pointercancel", () => endHold());

    $("btn_reveal_back").addEventListener("click", () => {
      // back to home if owner has self, else to setup
      updateHome();
    });

    $("btn_scoreInfo").addEventListener("click", () => {
      openModal("About your score", `
        <div class="mText">
          Your match is based on how your self‑chosen traits align with someone else’s guess.
          The closer those profiles are, the higher your score.
        </div>
      `);
    });
  }

  // ---------- Reveal screen buttons ----------
  function initRevealButtons(){
    $("btn_next").addEventListener("click", () => {
      showPerspective();
    });
    $("btn_challenge_from_reveal").addEventListener("click", async () => {
      const self = getSelfPick();
      if (!self){ show("scr_setup"); return; }
      const link = buildChallengeLink(self);
      await shareTextLink({
        title:"Guess my vibe",
        text: CHALLENGE_TEXT,
        url: link
      });
      showPerspective();
    });

    $("btn_edit_self").addEventListener("click", () => {
      // prefill selection in setup? simplest: open setup fresh
      show("scr_setup");
    });

    $("btn_share_link").addEventListener("click", async () => {
      const self = getSelfPick();
      const link = buildChallengeLink(self || state.ownerPick || [0,1,2]);
      await shareTextLink({
        title:"Guess my vibe",
        text: CHALLENGE_TEXT,
        url: link
      });
      showPerspective();
    });

    $("btn_share_story").addEventListener("click", async () => {
      const r = state.lastResult;
      if (!r){ toast("No result"); return; }
      const selfie = localStorage.getItem(LS_SELFIE) || "";
      const blob = await createStoryCardBlob({
        pct: r.pct,
        selfLabels: r.selfLabels,
        guessLabels: r.guessLabels,
        twist: r.twist,
        selfieDataUrl: selfie || null,
      });
      const file = new File([blob], "guess-my-vibe.png", { type: "image/png" });
      // Important: don't attach caption text here, otherwise WhatsApp overlays a caption
      // and it looks like duplicated text in the image viewer.
      const payload = { files:[file], title:"Guess my vibe" };
      const res = await tryNativeShare(payload);
      if (!res.ok && !res.cancelled){
        // fallback: open image in new tab
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank");
      }

      // After share attempt, show retention nudge
      showPerspective();
    });

    $("btn_closeSent").addEventListener("click", () => {
      updateHome();
    });
  }

  // ---------- Home screen buttons ----------
  function initHome(){
    $("btn_challenge").addEventListener("click", async () => {
      const self = getSelfPick();
      if (!self) return show("scr_setup");
      const link = buildChallengeLink(self);
      await shareTextLink({
        title:"Guess my vibe",
        text: CHALLENGE_TEXT,
        url: link
      });
    });

    $("btn_edit").addEventListener("click", () => show("scr_setup"));

    $("btn_edit_selfie")?.addEventListener("click", () => {
      show("scr_setup");
      // open file picker on next frame
      setTimeout(()=> $("selfieInput")?.click(), 80);
    });

    $("btn_how").addEventListener("click", () => {
      openModal("How it works", `
        <div class="mText">
          Pick 3 traits that describe you. Then challenge someone to guess your vibe.
          When they send it back, hold to reveal how close they were.
        </div>
      `);
    });
  }

  // ---------- Modal close ----------
  function initModal(){
    $("modalClose").addEventListener("click", closeModal);
    $("modalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("modalBackdrop")) closeModal();
    });
  }

  // ---------- Legal / footer links ----------
  function initLegalLinks(){
    const privacy = `
      <div class="mText">
        <b>Privacy Policy (short)</b><br><br>
        We value your privacy. This app stores certain information locally on your device (for example your selected traits and an optional selfie) to provide the core experience. No account is required.<br><br>
        If you share links, they may contain encoded selections required to calculate results. Please share only with people you trust.<br><br>
        This app is intended for users 13+. We do not knowingly collect personal data from children under 13.<br><br>
        Results are for entertainment and self‑reflection purposes.
      </div>
    `;
    const terms = `
      <div class="mText">
        <b>Terms (short)</b><br><br>
        By using this app you agree to use it respectfully. Do not use it for harassment, bullying, or deceptive behavior.<br><br>
        The app is provided “as is” without warranties. Results are not factual statements about a person.
      </div>
    `;
    const imprint = `
      <div class="mText">
        <b>Imprint</b><br><br>
        Operator: <b>[Your Name / Company]</b><br>
        Address: <b>[Your Address]</b><br>
        Email: <b>[Your Email]</b>
      </div>
    `;

    const bind = (id, title, html) => {
      const el = $(id);
      if (!el) return;
      el.addEventListener("click", (e) => {
        e.preventDefault();
        openModal(title, html);
      });
    };

    bind("lnk_privacy", "Privacy", privacy);
    bind("lnk_terms", "Terms", terms);
    bind("lnk_imprint", "Imprint", imprint);
  }

  // ---------- Perspective + Insights ----------
  function renderAggInto(elTop, elMeta){
    const { top, total } = aggregateTopTraits();
    if (total <= 0){
      elTop.textContent = "No data yet";
      elMeta.textContent = "0 people guessed your vibe";
      return;
    }
    elTop.textContent = top.map(t => `${t.label} (${t.n})`).join("  ");
    elMeta.textContent = `${total} ${total===1?"person":"people"} guessed your vibe`;
  }

  function showPerspective(){
    // Only show if we have at least one result
    renderAggInto($("agg_top"), $("agg_meta"));
    show("scr_perspective");
  }

  function initPerspective(){
    $("btn_send_another").addEventListener("click", async () => {
      const self = getSelfPick();
      if (!self) return show("scr_setup");
      const link = buildChallengeLink(self);
      await shareTextLink({
        title:"Guess my vibe",
        text: CHALLENGE_TEXT,
        url: link
      });
    });
    $("btn_view_insights").addEventListener("click", () => {
      renderInsights();
      show("scr_insights");
    });
    $("btn_persp_done").addEventListener("click", () => updateHome());
  }

  function renderInsights(){
    const { top, total } = aggregateTopTraits();
    if (total <= 0){
      $("ins_list").textContent = "No guesses yet.";
      return;
    }
    $("ins_list").textContent = top.map(t => `${t.label} (${t.n})`).join("  ");
  }

  function initInsights(){
    $("btn_ins_share").addEventListener("click", async () => {
      const self = getSelfPick();
      if (!self) return show("scr_setup");
      const link = buildChallengeLink(self);
      await shareTextLink({
        title:"Guess my vibe",
        text: CHALLENGE_TEXT,
        url: link
      });
    });
    $("btn_ins_back").addEventListener("click", () => show("scr_perspective"));
  }

  // ---------- Boot ----------
  function boot(){
    // English-only per user request (HTML already lang=en). Nothing to do.
    initModal();
    initLegalLinks();
    initSetup();
    initHome();
    initGuessIntro();
    initGuess();
    initReveal();
    initRevealButtons();
    initPerspective();
    initInsights();

    // Route
    if (state.ownerPick && !state.guessPick){
      // Guesser path
      // IMPORTANT: do NOT leak the owner's self-traits to the guesser.
      $("guess_owner_traits").textContent = "Locked 🔒";
      $("guess_left").textContent = TEST_UNLIMITED_GUESSES ? "Unlimited guesses" : `${guessesLeft()} guesses left today`;
      show("scr_guess_intro");
      return;
    }

    if (state.ownerPick && state.guessPick){
      // Owner reveal path (requires having self set? not strictly, since v carries it)
      $("incoming_traits").textContent = picksToLabels(state.guessPick).join(" • ");
      show("scr_reveal_hold");
      return;
    }

    // Normal app path
    updateHome();
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
