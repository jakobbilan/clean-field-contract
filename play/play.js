/* Would you burn it? A game that goes with the policy brief "The Clean Field Contract".
   Every number is set in N below with its source. The page lists the sources at its foot,
   and data/claims-register.csv (rows 71 to 89) records where each one was checked. */
(() => {
  "use strict";

  const N = {
    acres: 4,            // a farm of 2 to 5 acres; semi-medium holdings grow about 4.2 acres of non-basmati paddy
    seeder: 2200,        // ₹ an acre: Super Seeder with tractor, median price paid in 2022 (CEEW survey microdata)
    unburnt: 200,        // ₹ an acre: what some hire centres add for a field not burnt first (CEEW 2025)
    drill: 800,          // ₹ an acre: zero-till drill with tractor and operator, Punjab's fixed rate (CEEW 2025, Table 8)
    lossPerWeek: 1.5,    // quintals of wheat an acre lost for each week of late sowing (Gandhi 2025, p. 8, note 2)
    msp: 2610,           // ₹ a quintal: wheat support price for 2027-28 (Cabinet decision, 30 September 2026)
    advance: 500,        // ₹ an acre: the contract's payment on enrolment
    final: 2000,         // ₹ an acre: the contract's payment after a season with no burn scar
    fine: 10000,         // ₹ per incident, farmers with 2 acres or more but less than 5 (G.S.R. 690(E), 2024)
    finesCollected: 29,  // ₹ collected per landholding estimated to have burned, Punjab 2018-19 (Khanna et al. 2025)
    lateDays: 2,         // how many days after the sowing date the baler makes you sow
    riceYield: 30,       // quintals of paddy an acre (Kemanth et al. 2024, as used by Gandhi 2025, note 4)
    paddyMsp: 2441       // ₹ a quintal, common paddy, 2026-27 (Cabinet decision, 13 May 2026)
  };

  const round100 = x => Math.round(x / 100) * 100;
  const T = {
    seeder: N.seeder * N.acres,
    unburnt: N.unburnt * N.acres,
    drill: N.drill * N.acres,
    advance: N.advance * N.acres,
    final: N.final * N.acres,
    lossQ: N.lossPerWeek * N.lateDays / 7 * N.acres
  };
  T.loss = round100(T.lossQ * N.msp);            // 1.71 quintals: ₹4,474, shown as ₹4,500
  T.lossWeek = round100(N.lossPerWeek * N.msp);  // ₹3,915 an acre a week, shown as ₹3,900
  T.rice = N.acres * N.riceYield * N.paddyMsp;   // ₹2,92,920: the same whatever happens to the straw, so not in the account

  // What each way of clearing the field leaves the farmer with, under each set of rules
  const PLAN = [
    { k: "burn", t: "Burn all the straw", today: -T.drill, contract: T.advance - T.drill },
    { k: "loose", t: "Burn the loose straw, then a Super Seeder", today: -T.seeder, contract: T.advance - T.seeder },
    { k: "seeder", t: "Super Seeder, no fire", today: -T.seeder - T.unburnt, contract: T.advance + T.final - T.seeder - T.unburnt },
    { k: "baler", t: `Baler, no fire, sown ${N.lateDays} days late`, today: -T.drill - T.loss, contract: T.advance + T.final - T.drill - T.loss }
  ];
  const plan = k => PLAN.find(p => p.k === k);

  const inr = n => "₹" + Math.abs(Math.round(n)).toLocaleString("en-IN");
  const signed = n => (n > 0 ? "+" : n < 0 ? "\u2212" : "") + inr(n);
  const q1 = x => (Math.round(x * 10) / 10).toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  // Day 0 is 30 October, the day of the harvest; wheat should be sown by 15 November (day 16)
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const date = n => new Date(Date.UTC(2026, 9, 30 + n));
  const long = n => { const d = date(n); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
  const short = n => { const d = date(n); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`; };
  const SOW_BY = 16;
  const DAY = { seeder: 4, balerCall: 10, balerNew: SOW_BY + N.lateDays - 1 };

  const GUESSES = [
    { k: "care", t: "They don’t care about the smoke" },
    { k: "money", t: "Burning saves them money" },
    { k: "access", t: "They have no machine, or no time" },
    { k: "machine", t: "Machines work better on a burnt field" }
  ];
  // CEEW survey microdata: the 611 farmers who burned in 2022 and gave reasons (more than one allowed)
  const REASONS = [
    { k: "machine", t: "So that the machine runs smoothly", v: 59 },
    { k: "access", t: "No machine to manage the straw", v: 42 },
    { k: "access", t: "Too little time before sowing", v: 34 },
    { k: "money", t: "It saves money", v: 30 },
    { k: "soil", t: "It improves the soil or controls pests", v: 11 }
  ];
  const FEEDBACK = {
    care: "You guessed that they don’t care about the smoke. Most of them do.",
    money: "You guessed money. It matters to 3 in 10, but the most common reason was the machine.",
    access: "You guessed no machine or no time. Many said so, but the most common reason was the machine.",
    machine: "You guessed right."
  };

  const $ = id => document.getElementById(id);
  const story = $("story"), acct = $("account"), live = $("live");
  const fSeason = $("f-season"), fWhen = $("f-when"), fCap = $("f-cap"), fBal = $("f-bal"), mBar = $("moneybar");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const G = { guess: null, runs: [] };
  let R = null;

  // The field: four plots of one acre, drawn at a tilt
  // Each choice plays one short animation of what it does to the field; the December check tilts the view up to the satellite's.
  const scene = (() => {
    const svg = $("f-svg"), g = $("f-g");
    const S = 120, H = 124, O = [[-H, -H], [H - S, -H], [-H, H - S], [H - S, H - S]], RF = [0.22, 0.5, 0.78], RF7 = [0.08, 0.22, 0.36, 0.5, 0.64, 0.78, 0.92];
    const LOOK = { ripe: ["#c7a646", "#a5862f"], straw: ["#d8b763", "#b98f3b"], stubble: ["#cdb67a", "#bfa363"], stubAsh: ["#cdb67a", "#3a3734"], ash: ["#33312e", "#4e4a45"],
                   soil: ["#7a5a3e", null], partial: ["#7a5a3e", "#3a3734"], paddy: ["#5e8f46", "#4a7a37"] };
    const FINAL = { ripe: ["ripe", false], straw: ["straw", false], paddy: ["paddy", false], "burnt-sown": ["ash", true], "partial-sown": ["partial", true],
                    seeded: ["soil", true], "baled-sown": ["stubble", true] };
    const WORDS = { ripe: "rice ready for harvest", straw: "straw lying in rows after the harvest", paddy: "rice growing", "burnt-sown": "burnt black, with wheat sown",
                    "partial-sown": "wheat sown, with black burn marks along the rows", seeded: "wheat sown through the straw",
                    "baled-sown": "straw baled and taken away, wheat sown into the stubble" };
    const END = { burn: "burnt-sown", loose: "partial-sown", seeder: "seeded", baler: "baled-sown" };
    let cam = 0, plots = [], puffs = [], bales = [], mach = null, fire = false, scan = -1, flags = false, lift = 0;
    let task = null, looping = false, token = 0, now0 = "straw";
    const f1 = v => v.toFixed(1);
    const P = a => a.map(p => f1(p[0]) + "," + f1(p[1])).join(" ");
    function pr(x, y, z) {
      const a = (1 - cam) * Math.PI / 4, c = Math.cos(a), s = Math.sin(a), q = 0.5 + 0.5 * cam, f = 0.95 - 0.1 * cam;
      const xr = x * c - y * s, yr = x * s + y * c;
      return [200 + f * xr, 150 - 25 * cam + f * (yr * q - z * (1 - cam))];
    }
    const pg = (pts, fill, ex = "") => `<polygon points="${P(pts)}" fill="${fill}"${ex}/>`;
    const quad = (x1, y1, x2, y2, z, fill, ex) => pg([pr(x1, y1, z), pr(x2, y1, z), pr(x2, y2, z), pr(x1, y2, z)], fill, ex);
    function box(x1, y1, x2, y2, h, top, sx, sy, zb = 0) {
      return pg([pr(x2, y1, zb), pr(x2, y2, zb), pr(x2, y2, zb + h), pr(x2, y1, zb + h)], sx) +
        pg([pr(x1, y2, zb), pr(x2, y2, zb), pr(x2, y2, zb + h), pr(x1, y2, zb + h)], sy) + quad(x1, y1, x2, y2, zb + h, top);
    }
    function region(o, ya, yb, look, sown) {
      if (yb - ya < 0.5) return "";
      const [x0, y0] = o, [base, row] = LOOK[look];
      let s = quad(x0, ya, x0 + S, yb, 0, base);
      if (row) {
        const fine = look === "ripe" || look === "stubble", hw = look === "ripe" ? 3 : fine ? 1.5 : 5, z = look === "ripe" ? 4 : fine ? 0.5 : 2;
        for (const f of fine ? RF7 : RF) { const a = Math.max(ya, y0 + 8), b = Math.min(yb, y0 + S - 8); if (b > a) s += quad(x0 + f * S - hw, a, x0 + f * S + hw, b, z, row); }
      }
      if (sown) for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
        const y = y0 + (j + 0.5) * S / 9;
        if (y < ya || y >= yb) continue;
        const p = pr(x0 + (i + 0.5) * S / 9, y, 0);
        s += `<circle cx="${f1(p[0])}" cy="${f1(p[1])}" r="1.8" fill="#6aa13f"/>`;
      }
      return s;
    }
    function draw(now) {
      let s = "";
      if (cam < 1) s += pg([pr(H, -H, 0), pr(H, H, 0), pr(H, H, -12), pr(H, -H, -12)], "#6f5236") + pg([pr(-H, H, 0), pr(H, H, 0), pr(H, H, -12), pr(-H, H, -12)], "#8a6a48");
      s += pg([pr(-H, -H, 0), pr(H, -H, 0), pr(H, H, 0), pr(-H, H, 0)], "#e3ddce");
      for (const p of plots) { const yf = p.o[1] + p.u * S; s += region(p.o, p.o[1], yf, p.to, p.st) + region(p.o, yf, p.o[1] + S, p.from, p.sf); }
      for (const b of bales) if (b.on) s += `<g opacity="${(1 - lift / 40).toFixed(2)}">` + box(b.x - 6, b.y - 4, b.x + 6, b.y + 4, 7, "#dcb35c", "#9c7a32", "#b48d3e", lift) + "</g>";
      if (mach) {
        const { x, y, kind } = mach, cx = x + S / 2;
        if (kind === "combine") {
          s += box(cx - 15, y - 34, cx + 15, y - 4, 16, "#3d7a56", "#1f4f36", "#2c6346") + box(cx - 8, y - 16, cx + 8, y - 6, 9, "#e7e2d6", "#9aa0a3", "#b8bdc0", 16) +
               box(x + 4, y - 3, x + S - 4, y + 4, 6, "#9aa0a3", "#5d6367", "#7a8186");
        } else {
          s += kind === "seeder" ? box(x + 6, y - 4, x + S - 6, y + 3, 5, "#7a8186", "#4a4f52", "#5d6367") : box(cx - 12, y - 16, cx + 12, y + 2, 11, "#d9b25a", "#9c7a32", "#b48d3e");
          s += box(cx - 10, y + 5, cx + 10, y + 29, 12, "#3d7a56", "#1f4f36", "#2c6346") + box(cx - 7, y + 15, cx + 7, y + 27, 9, "#e7e2d6", "#9aa0a3", "#b8bdc0", 12);
        }
      }
      if (fire) for (const p of plots) if (p.u > 0 && p.u < 1) for (const f of RF) {
        const [px, py] = pr(p.o[0] + f * S, p.o[1] + p.u * S, 0), h = (11 + 6 * Math.random()) * (1 - cam) + 3;
        s += `<path d="M${f1(px - 5)} ${f1(py)}Q${f1(px - 4)} ${f1(py - h * 0.5)} ${f1(px)} ${f1(py - h)}Q${f1(px + 4)} ${f1(py - h * 0.5)} ${f1(px + 5)} ${f1(py)}Z" fill="#ff8f45"/>` +
             `<path d="M${f1(px - 2.5)} ${f1(py)}Q${f1(px - 2)} ${f1(py - h * 0.3)} ${f1(px)} ${f1(py - h * 0.55)}Q${f1(px + 2)} ${f1(py - h * 0.3)} ${f1(px + 2.5)} ${f1(py)}Z" fill="#ffd27a"/>`;
      }
      for (const q of puffs) { const t = (now - q.t0) / q.life; if (t < 1) s += `<circle cx="${f1(q.x + q.dx * t)}" cy="${f1(q.y - 8 + q.dy * t)}" r="${f1(q.r0 + (q.r1 - q.r0) * t)}" fill="#8c8c8c" opacity="${(q.a * (1 - t)).toFixed(2)}"/>`; }
      if (scan >= 0) { const a = pr(-H, -H, 0), b = pr(H, H, 0), y = a[1] + scan * (b[1] - a[1]); s += `<rect x="${f1(a[0])}" y="${f1(y - 1.5)}" width="${f1(b[0] - a[0])}" height="3" fill="#ffffff" opacity="0.9"/>`; }
      if (flags) for (const p of plots) if (p.to === "ash" || p.to === "partial") { const [x0, y0] = p.o; s += quad(x0 + 2, y0 + 2, x0 + S - 2, y0 + S - 2, 0, "none", ' class="flag"'); }
      g.innerHTML = s;
    }
    function frame(now) {
      try {
        if (task) {
          if (task.t0 === null) task.t0 = now;          // the clock starts on the first frame drawn
          const t = Math.max(0, Math.min(1, (now - task.t0) / task.d));
          task.f(t, now);
          if (t >= 1) { const n = task.n; task = null; if (n) n(); }
        }
        puffs = puffs.filter(q => now - q.t0 < q.life);
        draw(now);
      } catch (e) {
        task = null;                                    // never leave the loop stuck: drop the step that failed
        if (window.console) console.error(e);
      }
      if (task || puffs.length) requestAnimationFrame(frame); else looping = false;
    }
    function run(d, f, n) { task = { t0: null, d, f, n }; if (!looping) { looping = true; requestAnimationFrame(frame); } }
    function label(extra = "") { svg.setAttribute("aria-label", `Your ${N.acres} acres seen at a tilt: ${WORDS[now0]}${extra}`); }
    function setAll(name) { const [look, sown] = FINAL[name]; now0 = name; plots.forEach(p => { p.from = p.to = look; p.sf = p.st = sown; p.u = 1; }); }
    function reset(name) {
      token++; task = null; puffs = []; bales = []; mach = null; fire = false; scan = -1; flags = false; lift = 0; cam = 0;
      plots = O.map(o => ({ o, from: "straw", to: "straw", u: 1, sf: false, st: false }));
      setAll(name); label(); draw(performance.now());
    }
    const begin = (look, sown) => plots.forEach(p => { p.from = p.to; p.sf = p.st; p.to = look; p.st = sown; p.u = 0; });
    function burnRows(look, d, n) {        // the fire runs along the rows of every plot at once; smoke drifts south-east
      begin(look, false); fire = true;
      run(d, (t, now) => {
        plots.forEach(p => { p.u = t; });
        for (let i = 0; i < 2; i++) if (Math.random() < 0.45) {
          const p = plots[Math.random() * 4 | 0], f = RF[Math.random() * 3 | 0], [x, y] = pr(p.o[0] + f * S, p.o[1] + t * S, 0);
          puffs.push({ x, y, t0: now, life: 1600, dx: 34, dy: -74, r0: 5, r1: 20, a: 0.42 });
        }
      }, () => { fire = false; if (n) n(); });
    }
    function pass(kind, look, d, n) {      // a machine works the field plot by plot
      begin(look, kind === "seeder");
      if (kind === "baler") { bales = []; for (const p of plots) for (const f of RF) for (const dy of [24, 56, 88]) bales.push({ x: p.o[0] + f * S, y: p.o[1] + dy, p, on: false }); }
      run(d, t => {
        const v = t * 4, i = Math.min(3, Math.floor(v)), u = Math.min(1, v - i);
        plots.forEach((p, j) => { p.u = j < i ? 1 : j === i ? u : 0; });
        mach = { kind, x: plots[i].o[0], y: plots[i].o[1] + plots[i].u * S };
        for (const b of bales) b.on = b.y < b.p.o[1] + b.p.u * S;
      }, () => { mach = null; if (n) n(); });
    }
    function drill(d, n) { plots.forEach(p => { p.from = p.to; p.sf = p.st; p.st = true; p.u = 0; }); run(d, t => plots.forEach(p => { p.u = t; }), n); }
    function cart(d, n) { run(d, t => { lift = 40 * t; }, () => { bales = []; lift = 0; if (n) n(); }); }
    function play(anim, then, speed = 1) {
      const my = token, k = d => d * speed;
      const ok = f => () => { if (my === token) f(); };
      const fin = ok(() => { mach = null; setAll(END[anim]); label(); draw(performance.now()); if (then) then(); });
      if (!(anim === "loose" && mach && mach.kind === "seeder")) mach = null;   // the parked seeder waits while the loose straw burns
      if (reduce) { fin(); return; }
      if (anim === "burn") burnRows("ash", k(1800), ok(() => drill(k(600), fin)));
      else if (anim === "loose") burnRows("stubAsh", k(1300), ok(() => pass("seeder", "partial", k(2000), fin)));
      else if (anim === "seeder") pass("seeder", "soil", k(2400), fin);
      else pass("baler", "stubble", k(2200), ok(() => cart(k(600), ok(() => drill(k(600), fin)))));
    }
    function check(burnt, then) {          // December: the view tilts up to the satellite's, a scan passes, burn scars are outlined
      const my = token;
      const fin = () => { if (my !== token) return; scan = -1; cam = 1; flags = burnt; label(burnt ? ". Burn scars found on every plot" : ". No burn scars found"); draw(performance.now()); if (then) then(); };
      if (reduce) { fin(); return; }
      run(1300, t => { cam = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }, () => { if (my === token) run(900, t => { scan = t; }, fin); });
    }
    function harvest() {                    // a combine cuts the rice and leaves the straw in rows
      if (reduce) { setAll("straw"); label(); draw(performance.now()); return; }
      const my = token;
      pass("combine", "straw", 1800, () => { if (my === token) { setAll("straw"); label(); } });
    }
    function arrive() {                     // the Super Seeder drives up to the first plot and waits
      const x = O[0][0], y0 = O[0][1];
      if (reduce) { mach = { kind: "seeder", x, y: y0 }; draw(performance.now()); return; }
      run(1000, t => { const e = 1 - Math.pow(1 - t, 3); mach = { kind: "seeder", x, y: y0 - 80 * (1 - e) }; });
    }
    function neighbours() {                 // smoke from the neighbours' fires drifts across the field
      if (reduce) return;
      run(2600, (t, now) => {
        if (Math.random() < 0.55) puffs.push({ x: 8 + Math.random() * 70, y: 120 + Math.random() * 120, t0: now, life: 2800, dx: 170 + Math.random() * 60, dy: -30 - Math.random() * 30, r0: 7, r1: 24, a: 0.3 });
      });
    }
    return { reset, play, check, harvest, arrive, neighbours };
  })();

  // The account
  function harvest(h) {
    R = { h, route: null, fire: "none", anim: null, played: false, day: 0, sown: null, late: 0, phase: h ? "enrol" : "field", rows: [], seq: 0, fresh: [] };
    G.runs[h] = R;
  }
  function add(row) {
    row.id = ++R.seq;
    row.st = row.st || "done";
    R.rows.push(row);
    R.fresh.push(row.id);
    return row;
  }
  const row = key => R.rows.find(r => r.key === key);
  const balance = run => run.rows.reduce((s, r) => s + (r.st === "done" ? r.a : 0), 0);
  const outcome = run => run.fire === "all" ? (run.route === "baler" ? "baler-burn" : "burn") : run.fire === "loose" ? "loose" : run.route;
  const planKey = run => run.fire === "all" ? "burn" : run.fire === "loose" ? "loose" : run.route;
  const tone = v => v < 0 ? "neg" : v > 0 ? "pos" : "";
  const money = v => `<span class="${tone(v)}">${signed(v)}</span>`;
  const lakh = v => `₹${(v / 1e5).toFixed(1)} lakh`;

  function ledger() {
    const items = R.rows.map(r => {
      const cls = r.st + (R.fresh.includes(r.id) && !reduce ? (r.a < 0 ? " new down" : " new") : "");
      const amt = r.st === "lost" ? `<s>${inr(r.a)}</s>` : r.st === "done" ? money(r.a) : signed(r.a);
      return `<li class="${cls}"><span class="d">${r.d || ""}</span><span class="l">${r.l}${r.n ? `<small>${r.n}</small>` : ""}</span><span class="a">${amt}</span></li>`;
    }).join("");
    return `<h2 class="acct-h" id="acct-h">Your account, harvest ${R.h ? 2027 : 2026}</h2>` +
      `<p class="acct-note">Only what your straw choice changes. The rice you sell is the same either way.</p>` +
      `<ol class="ledger">${items || `<li class="empty"><span class="l">Nothing yet</span></li>`}</ol>` +
      `<p class="sum"><span>Balance</span><span>${money(balance(R))}</span></p>`;
  }
  function stake(short) {                  // what the contract still holds for this harvest
    if (!R.h) return short ? "" : "Today nobody pays for a clean field.";
    const f = row("final");
    if (!f) return "";
    if (f.st === "done") return short ? `Paid <b class="pos">+${inr(T.final)}</b>` : `Paid on 18 December: <b class="pos">+${inr(T.final)}</b>`;
    if (f.st === "lost") return short ? `Lost <b class="neg">${inr(T.final)}</b>` : `Lost to the burn scar: <b class="neg">${inr(T.final)}</b>`;
    if (R.fire !== "none") return short ? `At risk <b>${inr(T.final)}</b>` : `At risk, because you burned: <b>${inr(T.final)}</b>`;
    return short ? `Due in December <b class="pos">+${inr(T.final)}</b>` : `Due in December if no plot shows a burn scar: <b class="pos">+${inr(T.final)}</b>`;
  }

  // The panel beside the story
  let ticker = null;
  const deadline = d => { const left = SOW_BY - d; return left > 1 ? `Sow by 15 November: <b>${left} days left</b>` : left === 1 ? "Sow by 15 November: <b>1 day left</b>" : left === 0 ? "<b>Last day to sow on time</b>" : '<b class="neg">Sowing date passed</b>'; };
  const sownNote = () => R.late ? `<b class="neg">Wheat sown ${R.late} days late</b>` : "Wheat sown on time";
  function dateRun(from, to, ms) {         // the late baler: the date runs past the last day for sowing
    if (reduce) return;
    const run = R;
    let d = from;
    const paint = () => { fWhen.innerHTML = `<span>${long(d)}</span><span>${deadline(d)}</span>`; };
    paint();
    ticker = setInterval(() => {
      if (run !== R || ++d > to) { clearInterval(ticker); ticker = null; if (run === R) renderFarm(); return; }
      paint();
    }, ms / (to - from));
  }
  function pulse(el, value, num) {          // the balance flashes green when money comes in, red when it goes out
    if (el.dataset.v && el.dataset.v !== value && !reduce) {
      el.classList.remove("new", "down"); void el.offsetWidth;
      el.classList.add("new"); if (num < +el.dataset.n) el.classList.add("down");
    }
    el.dataset.v = value; el.dataset.n = num;
  }
  function renderFarm() {
    document.body.classList.toggle("at-title", !R);
    if (!R) { fCap.textContent = `Your ${N.acres} acres, ready for harvest`; acct.innerHTML = ""; mBar.innerHTML = ""; return; }
    fSeason.textContent = R.h ? "Harvest 2027, with the Clean Field Contract" : "Harvest 2026, under today’s rules";
    let when, note;
    if (R.phase === "enrol") { when = "June"; note = "Harvest at the end of October"; }
    else if (R.phase === "check") { when = "December"; note = sownNote(); }
    else if (R.sown != null) { when = long(R.sown); note = sownNote(); }
    else { when = long(R.day); note = deadline(R.day); }
    fWhen.innerHTML = `<span>${when}</span><span>${note}</span>`;
    if (R.phase !== "check") fCap.textContent = R.phase === "enrol" ? `Your ${N.acres} acres in June, with rice planted` : `Your ${N.acres} acres`;
    const v = balance(R), s = stake(true);
    fBal.innerHTML = `<span class="lbl">Your balance</span><span class="num ${tone(v)}">${signed(v)}</span><span class="stake">${stake(false)}</span>`;
    mBar.innerHTML = `<span class="lbl">Balance</span><span class="num ${tone(v)}">${signed(v)}</span>${s ? `<span class="stake">${s}</span>` : ""}`;
    pulse(fBal, signed(v), v); pulse(mBar, signed(v), v);
    acct.innerHTML = ledger();
    if (R.fresh.length) {
      const said = R.rows.filter(r => R.fresh.includes(r.id)).map(r =>
        `${r.l}: ${r.st === "lost" ? "lost" : signed(r.a)}${r.st === "pending" ? ", not paid yet" : r.st === "risk" ? ", only if caught" : ""}.`);
      live.textContent = `${said.join(" ")} Balance ${signed(v)}.`;
      R.fresh = [];
    }
  }

  // Screens
  // Where the player is. A second decision in the same season stays on its step.
  const STEPS = ["your guess", "the 2026 harvest", "your choice in 2026", "your 2026 result", "what farmers say",
                 "the contract", "your choice in 2027", "the December check", "the end"];
  const prog = $("progress"), dockAct = $("dock-act");
  function progress(i) {
    if (!prog) return;
    prog.innerHTML = `<ol aria-hidden="true">${STEPS.map((s, k) => `<li class="${k < i ? "done" : k === i ? "now" : ""}"></li>`).join("")}</ol>` +
      `<p><b>Step ${i + 1} of ${STEPS.length}</b>: ${STEPS[i]}</p>`;
  }
  // On phones the bar at the foot of the screen carries the next step, so it is always in reach
  function dock(p, hint) {
    if (!dockAct) return;
    dockAct.innerHTML = p ? (p.href ? `<a class="go" href="${p.href}">${p.label}</a>`
        : `<button class="go" type="button" data-go="${p.go}"${p.wait ? ` disabled data-label="${p.label}"` : ""}>${p.wait || p.label}</button>`)
      : hint ? `<p class="dock-hint">${hint}</p>` : "";
  }
  function show(html, acts = {}, opt = {}) {
    clearInterval(ticker); ticker = null;
    story.innerHTML = html;
    if (!reduce) { story.classList.remove("enter"); void story.offsetWidth; story.classList.add("enter"); }
    renderFarm();
    progress(opt.step || 0);
    dock(opt.primary, opt.hint);
    const bind = root => root.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => {
      if (b.disabled) return;
      const f = acts[b.dataset.go];
      if (f) f();
    }));
    bind(story);
    if (dockAct) bind(dockAct);
    const head = story.querySelector("h1, h2");
    if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }
  function ready() {                       // the wait is over: the next step can be taken
    document.querySelectorAll(".go[disabled]").forEach(b => { b.disabled = false; if (b.dataset.label) b.textContent = b.dataset.label; });
  }
  const fact = (k, v) => `<span class="f"><span class="k">${k}</span> ${v}</span>`;
  const choice = (go, t, s, fs) => `<button class="choice" type="button" data-go="${go}"><span class="t">${t}</span>${s ? `<span class="s">${s}</span>` : ""}${fs && fs.length ? `<span class="facts">${fs.join("")}</span>` : ""}</button>`;
  const next = (go, t, wait) => `<button class="go primary" type="button" data-go="${go}"${wait ? ` disabled data-label="${t}"` : ""}>${wait || t}</button>`;
  const B = v => `<b>${v}</b>`, NEG = v => `<b class="neg">${v}</b>`, POS = v => `<b class="pos">${v}</b>`;
  const FIRE = v => `<b class="burn">${v}</b>`, CLEAN = v => `<b class="clean">${v}</b>`;
  const gain = () => R.h ? [fact("Contract", POS(`+${inr(T.final)} if no burn scar`))] : [];
  const lose = () => R.h ? [fact("Contract", NEG(`you lose ${inr(T.final)}`))] : [];

  function title() {
    R = null;
    scene.reset("ripe");
    show(`<h1>Would you burn it?</h1>
      <p class="lede">Each autumn, farmers in Punjab burn the straw, or <i>parali</i>, left after the rice harvest, and the smoke spreads across north India. You farm ${N.acres} acres for two harvests: first under today’s rules, then with the Clean Field Contract.</p>
      <h2 class="ask">Before you start: why do you think most farmers burn their straw?</h2>
      <div class="choices">${GUESSES.map(g => choice(g.k, g.t)).join("")}</div>
      <p class="aside">Pick one to start. It takes about 3 minutes, and nothing you choose is stored.</p>`,
      Object.fromEntries(GUESSES.map(g => [g.k, () => { G.guess = g.k; harvest(0); intro(); }])), { step: 0 });
  }

  function intro() {
    show(`<h1 class="sh">You farm ${N.acres} acres in Sangrur</h1>
      <p>A combine harvester has just cut your rice and left the straw in rows across all ${N.acres} acres. The rice sells for about ${lakh(T.rice)}, whatever you do next.</p>
      <ul class="rules">
        <li>Sow your wheat by ${B("15 November")}. Each week later costs about ${inr(T.lossWeek)} an acre in lost wheat.</li>
        <li>Burning is banned, with a fine of ${B(inr(N.fine))} for a farm your size. Few farmers are ever fined.</li>
        <li>Under today’s rules, nobody pays you for a clean field.</li>
      </ul>
      ${next("next", "Decide what to do with the straw")}`, { next: choose },
      { step: 1, primary: { go: "next", label: "Decide what to do with the straw" } });
    scene.harvest();
  }

  function choose() {
    R.phase = "field"; R.day = 0;
    if (R.h) scene.reset("ripe");
    const c = R.h === 1;
    show(`<h1 class="sh">What will you do with the straw?</h1>
      <p>${c ? `The harvest, prices and machines are the same as last year. This time a clean field earns ${B(inr(T.final))}.` : `You have until ${B("15 November")} to sow your wheat.`}</p>
      <div class="choices">
        ${choice("burn", "Burn it tonight", "Burning is free. Tomorrow you sow with a zero-till drill.", [fact("Cost", B(inr(T.drill))), fact("Wheat sown", "31 Oct, on time"), fact("Fire", FIRE(`all ${N.acres} acres`)), ...lose()])}
        ${choice("seeder", "Hire a Super Seeder", "It sows the wheat straight through the straw. Booked for 3 November.", [fact("Cost", B(inr(T.seeder))), fact("Wheat sown", "3 Nov, on time"), fact("Fire", CLEAN("none")), ...gain()])}
        ${choice("baler", "Call a baler", "He takes the straw away for free on 13 November. Then you sow with a zero-till drill.", [fact("Cost", B(inr(T.drill))), fact("Wheat sown", "14 Nov, on time"), fact("Fire", CLEAN("none")), ...gain()])}
      </div>
      <p class="aside">Prices are what farmers paid in 2022 and Punjab’s official hire rates.</p>`,
      { burn: () => { R.route = "burn"; burn(0); }, seeder: hireSeeder, baler: callBaler },
      { step: c ? 6 : 2, hint: "Pick one of the three options" });
    if (R.h) scene.harvest();
  }

  function sow(d) { R.sown = d; R.day = d; R.late = Math.max(0, d - SOW_BY); }
  function atRisk() { if (R.h) row("final").n = "At risk: you burned"; }
  function proceed() { if (R.h) check(); else result(); }
  function burn(d) {
    R.fire = "all"; R.anim = "burn";
    const b = row("baler");
    if (b) b.n = "Cancelled";
    add({ d: short(d), l: "Straw burned", a: 0 });
    add({ key: "fine", l: "Fine", n: "Only if officials catch you", a: -N.fine, st: "risk" });
    add({ d: short(d + 1), l: `Zero-till drill, ${N.acres} acres`, a: -T.drill });
    atRisk();
    sow(d + 1);
    proceed();
  }

  function hireSeeder() {
    R.route = "seeder";
    add({ d: short(DAY.seeder), l: `Super Seeder, ${N.acres} acres`, a: -T.seeder });
    R.day = DAY.seeder;
    show(`<h1 class="sh">3 November: the Super Seeder is here</h1>
      <p>The operator looks at the rows of loose straw. “That will jam the machine. Burn it first and I’ll finish today. If not, it’s slow work, and ${inr(N.unburnt)} an acre extra.”</p>
      <div class="choices">
        ${choice("loose", "Burn the loose straw first", "He finishes today.", [fact("Extra cost", B("₹0")), fact("Fire", FIRE(`loose straw on all ${N.acres} acres`)), ...lose()])}
        ${choice("clean", "Keep the field clean", "He sows tomorrow, 4 November.", [fact("Extra cost", B(inr(T.unburnt))), fact("Fire", CLEAN("none")), ...gain()])}
      </div>
      <p class="aside">${B("Nearly half")} of the farmers who hired a Super Seeder in 2022 burned the loose straw first, most of them so that the machine would run smoothly.</p>`,
      { loose: burnLoose, clean: seederClean }, { step: R.h ? 6 : 2, hint: "Pick one of the two options" });
    scene.arrive();
  }
  function burnLoose() {
    R.fire = "loose"; R.anim = "loose";
    add({ d: short(DAY.seeder), l: "Loose straw burned", a: 0 });
    add({ key: "fine", l: "Fine", n: "Only if officials catch you", a: -N.fine, st: "risk" });
    atRisk();
    sow(DAY.seeder);
    proceed();
  }
  function seederClean() {
    add({ d: short(DAY.seeder + 1), l: "Extra for an unburnt field", a: -T.unburnt });
    sow(DAY.seeder + 1);
    R.anim = "seeder";
    proceed();
  }

  function callBaler() {
    R.route = "baler";
    add({ key: "baler", d: short(0), l: "Baler booked for 13 Nov", n: "Collection is free", a: 0 });
    R.day = DAY.balerCall;
    show(`<h1 class="sh">9 November: the baler is late</h1>
      <p>He can now come only on ${long(DAY.balerNew)}. You would sow on ${long(DAY.balerNew + 1)}, ${B(N.lateDays + " days after the deadline")}. Smoke from your neighbours’ fields drifts over yours.</p>
      <div class="choices">
        ${choice("wait", "Keep waiting", `He comes on ${long(DAY.balerNew)}, and you sow the next day.`, [fact("Wheat lost", NEG(inr(T.loss))), fact("Wheat sown", NEG(N.lateDays + " days late")), fact("Fire", CLEAN("none")), ...gain()])}
        ${choice("burn", "Burn it tonight", `You sow tomorrow, ${long(DAY.balerCall + 1)}.`, [fact("Extra cost", B("₹0")), fact("Wheat sown", "on time"), fact("Fire", FIRE(`all ${N.acres} acres`)), ...lose()])}
      </div>
      <p class="aside">In 2022, ${B("15%")} of farmers who sent their straw away said it was collected late.</p>`,
      { wait: balerWait, burn: () => burn(DAY.balerCall) }, { step: R.h ? 6 : 2, hint: "Pick one of the two options" });
    scene.neighbours();
  }
  function balerWait() {
    row("baler").n = `Came on ${short(DAY.balerNew)}`;
    add({ d: short(DAY.balerNew + 1), l: `Zero-till drill, ${N.acres} acres`, a: -T.drill });
    add({ d: short(DAY.balerNew + 1), l: `Wheat lost: sown ${N.lateDays} days late`, n: `About ${q1(T.lossQ)} quintals`, a: -T.loss });
    sow(DAY.balerNew + 1);
    R.anim = "baler";
    proceed();
  }

  function check() {
    R.phase = "clear";                      // the field is cleared first; the view moves to December for the check
    const run = R;
    show(`<h1 class="sh">December: the check</h1>
      <p>Two agencies check satellite images of every enrolled plot for burn scars. A scar shows whatever time the fire was lit.</p>
      <p class="verdict" id="verdict" role="status"></p>
      <p class="aside" id="then" hidden>A burn must be seen twice, by both agencies or by one of them and a third image, before any payment is refused. Farmers can appeal within 15 days.</p>
      ${next("next", "See how your season ended", "Checking your fields")}`, { next: final },
      { step: 7, primary: { go: "next", label: "See how your season ended", wait: "Checking your fields" } });
    fCap.textContent = `Your ${N.acres} acres`;
    if (R.anim === "baler") dateRun(DAY.balerCall, DAY.balerNew + 1, 2700);
    const done = () => {
      if (run !== R) return;
      const f = row("final");
      if (R.fire === "none") { f.st = "done"; f.d = "18 Dec"; f.n = "Paid"; }
      else { f.st = "lost"; f.n = "Lost: burn scar"; }
      R.fresh.push(f.id);
      renderFarm();
      $("verdict").innerHTML = R.fire === "none"
        ? `No burn scar on any of your plots: ${POS("+" + inr(T.final))} is paid on 18 December.`
        : `Burn scars found: ${NEG("no " + inr(T.final))}, and no advance next year.`;
      $("then").hidden = false;
      ready();
    };
    scene.play(R.anim, () => setTimeout(() => {
      if (run !== R) return;
      clearInterval(ticker); ticker = null;
      R.phase = "check"; renderFarm();
      fCap.textContent = `Your ${N.acres} acres as the satellite sees them`;
      scene.check(R.fire !== "none", done);
    }, reduce ? 0 : 400), 0.8);
  }

  function outcomeList(run) {
    const fire = { none: CLEAN("No"), all: FIRE(`Yes, all ${N.acres} acres`), loose: FIRE(`Yes, the loose straw on all ${N.acres} acres`) }[run.fire];
    const paid = !run.h ? "No" : run.fire === "none" ? POS(`Yes, +${inr(T.final)}`) : NEG(`No, ${inr(T.final)} lost`);
    const sown = `${long(run.sown)}, ${run.late ? NEG(run.late + " days late") : "on time"}`;
    return `<dl class="outcome">
      <div><dt>Fire on your field</dt><dd>${fire}</dd></div>
      <div><dt>Fined</dt><dd>No</dd></div>
      <div><dt>Paid for a clean field</dt><dd>${paid}</dd></div>
      <div><dt>Wheat sown</dt><dd>${sown}</dd></div>
      <div class="end"><dt>Your balance</dt><dd>${money(balance(run))}</dd></div>
    </dl>`;
  }
  function resultText(k) {
    const fines = `Most large fires in Punjab now burn after 3 pm, when the satellites that count fires have passed. In 2018–19, fines collected came to ${B("₹" + N.finesCollected)} for each farm estimated to have burned.`;
    const T0 = {
      burn: ["You burned the straw", `Burning was the cheapest choice: ${B(inr(T.drill))} in all, and no fine.`, fines],
      "baler-burn": ["You burned the straw", `Burning saved you ${B(inr(T.loss))} of lost wheat, and nobody fined you.`, fines],
      loose: ["You burned the loose straw", `Burning the loose straw saved you ${B(inr(T.unburnt))} and a day, and nobody fined you.`, fines],
      seeder: ["You kept the field clean", `It cost you ${NEG(inr(plan("burn").today - plan("seeder").today))} more than burning, and nobody paid you for it.`, ""],
      baler: ["You kept the field clean, and sowed late", `Waiting cost you ${NEG(inr(T.loss))} of wheat, and nobody paid you for the clean field.`, ""]
    };
    return T0[k];
  }
  function result() {
    const f = row("fine");
    if (f) { f.st = "done"; f.a = 0; f.n = "Not fined"; R.fresh.push(f.id); }
    const [h, key, note] = resultText(outcome(R));
    show(`<h1 class="sh">${h}</h1>
      <p class="key">${key}</p>
      ${outcomeList(R)}
      ${note ? `<p class="aside">${note}</p>` : ""}
      ${next("next", "See what farmers say")}`, { next: reveal },
      { step: 3, primary: { go: "next", label: "See what farmers say" } });
    if (R.anim && !R.played) {
      R.played = true;
      scene.play(R.anim);
      if (R.anim === "baler") dateRun(DAY.balerCall, DAY.balerNew + 1, 3400);
    }
  }

  function reveal() {
    const bars = REASONS.map(r => {
      const mine = r.k === G.guess;
      return `<li${mine ? ' class="mine"' : ""}><span class="bl">${r.t}${mine ? ' <span class="tag">your guess</span>' : ""}</span><span class="bv">${r.v}%</span><span class="bt"><i style="width:${r.v}%"></i></span></li>`;
    }).join("");
    show(`<h1 class="sh">What farmers who burn say</h1>
      <p class="key">${B("More than 9 in 10")} farmers who burned their straw said farmers need to stop burning.</p>
      <p>Their reasons, from a survey of 1,478 Punjab farmers about the 2022 harvest, 616 of whom had burned:</p>
      <ul class="bars">${bars}</ul>
      <p class="aside">Farmers could give more than one reason.</p>
      <p>The most common reason was the machine: ${B("7 in 10")} of these farmers burned only the loose straw and used a machine for the rest.</p>
      <p>${FEEDBACK[G.guess]}</p>
      ${next("next", "Play the 2027 harvest")}`, { next: enrol },
      { step: 4, primary: { go: "next", label: "Play the 2027 harvest" } });
  }

  function enrol() {
    harvest(1);
    scene.reset("paddy");
    add({ d: "Jun", l: `Advance, ${N.acres} acres`, n: "Yours to keep", a: T.advance });
    add({ key: "final", d: "Dec", l: "Final payment", n: "If no plot shows a burn scar", a: T.final, st: "pending" });
    show(`<h1 class="sh">2027: your village joins the Clean Field Contract</h1>
      <ul class="rules">
        <li>In June, ${B(inr(T.advance))} arrives in your bank account, ${inr(N.advance)} an acre. You keep it whatever happens.</li>
        <li>In December, you get ${B(inr(T.final))} more, ${inr(N.final)} an acre, if satellites find no burn scar on any of your plots.</li>
        <li>If any plot burns, you lose the ${inr(T.final)} and get no advance next year. Fines still apply.</li>
      </ul>
      ${next("next", "Go to the harvest")}`, { next: choose },
      { step: 5, primary: { go: "next", label: "Go to the harvest" } });
  }

  const what = run => ({ burn: "burned the straw", "baler-burn": "burned the straw", loose: "burned the loose straw",
    seeder: "kept the field clean with a Super Seeder", baler: "kept the field clean with a baler" })[outcome(run)];
  const CANON = "https://jakobbilan.github.io/clean-field-contract/play/";
  const LINK = /^https?:$/.test(location.protocol) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.href.split("#")[0] : CANON;

  function final() {
    const [a, b] = G.runs;
    const f = row("fine");
    if (f && f.st === "risk") { f.st = "done"; f.a = 0; f.n = "Not fined"; R.fresh.push(f.id); }
    const won = b.fire === "none", k = outcome(b);
    const cell = (run, p, v) => planKey(run) === p.k ? `<td class="you"><b>${money(v)}</b> <span class="tag">you</span></td>` : `<td>${money(v)}</td>`;
    const rows = PLAN.map(p => `<tr><th scope="row">${p.t}</th>${cell(a, p, p.today)}${cell(b, p, p.contract)}</tr>`).join("");
    const head = won ? "Congratulations, your field stayed clean" : "Your field burned, and the contract did not pay";
    const key = won
      ? `The satellites found no burn scar, so the contract paid you ${POS("+" + inr(T.final))} on 18 December, and next June you get the advance again.`
      : `The satellites found burn scars, so you lost the ${NEG(inr(T.final))} final payment, and there is no advance next year.`;
    const then = won
      ? (k === "seeder" ? `After paying for the machine you end ${POS("+" + inr(plan("seeder").contract))}.` : `Even after the lost wheat you end ${POS("+" + inr(plan("baler").contract))}.`) +
        ` Burning would have left you ${NEG(signed(plan("burn").contract))}.`
      : k === "loose" ? `To save ${inr(T.unburnt)}, you lost ${inr(T.final)}: one burn scar on any plot is enough.`
      : `A clean field would have left you ahead: ${POS("+" + inr(plan("seeder").contract))} with the Super Seeder, ${POS("+" + inr(plan("baler").contract))} with the baler.`;
    const arc = a.fire !== "none" && won ? "The contract changed your choice: you burned when nobody paid for a clean field, and kept it clean when someone did."
      : a.fire === "none" && won ? "You kept the field clean both times. Under today’s rules that cost you money; with the contract it paid."
      : a.fire !== "none" ? `You burned both times. With the contract, that cost you the ${inr(T.final)} final payment.`
      : `You kept the field clean when nobody paid for it, then burned when a clean field would have paid ${inr(T.final)}.`;
    show(`<h1 class="sh">${head}</h1>
      <p class="key">${key}</p>
      <p>${then}</p>
      ${outcomeList(b)}
      <h2 class="sum-h">Your two harvests</h2>
      <p>In 2026, under today’s rules, you ${what(a)}: ${money(balance(a))}. In 2027, with the contract, you ${what(b)}: ${money(balance(b))}. ${arc}</p>
      <div class="table"><table>
        <caption>What each way of clearing ${N.acres} acres leaves you with</caption>
        <thead><tr><th scope="col">Choice</th><th scope="col">Today’s rules</th><th scope="col">With the contract</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p>Under today’s rules, burning is the cheapest choice. With the contract, keeping the field clean pays more.</p>
      <p>Every 125 acres that stop burning avert about ${B("one early death a year")} in India, on our estimate: roughly one for every 30 farms like yours.</p>
      <p>A 2019 trial in 171 Punjab villages found that paying part of the money up front reduced burning, while paying only after the check did not.</p>
      <p>Punjab pays the contract in 2027. From 2028, if villages in the contract burn at least 3 percentage points less than villages waiting to join, the Centre pays ₹1,500 and Delhi ₹500 of each ₹2,000, for certified clean acres only.</p>
      <p class="line">Clean fields pay.</p>
      <p class="actions">${won ? `<a class="go primary" href="../">Read the policy brief</a><button class="again" type="button" data-go="again">Play again</button>`
        : `<button class="go primary" type="button" data-go="again">Try again</button><a class="again" href="../">Read the policy brief</a>`}</p>
      <p class="share"><a id="wa" href="https://wa.me/" target="_blank" rel="noopener">Share on WhatsApp</a><button type="button" data-go="copy">Copy the link</button><span id="copied" role="status"></span></p>
      <p class="aside">The Clean Field Contract is a proposal by students at the London School of Economics, not a government scheme.</p>`,
      { again: () => { G.runs = []; harvest(0); scene.reset("ripe"); intro(); }, copy: copyLink },
      { step: 8, primary: won ? { href: "../", label: "Read the policy brief" } : { go: "again", label: "Try again" } });
    const text = `Would you burn it? I farmed ${N.acres} acres in Punjab for two harvests. Under today’s rules I ${what(a)} (${signed(balance(a))}); with the Clean Field Contract I ${what(b)} (${signed(balance(b))}).`;
    $("wa").href = "https://wa.me/?text=" + encodeURIComponent(`${text} ${LINK}`);
    live.textContent = won ? "You won: your field stayed clean and the contract paid." : "You lost the final payment: your field burned.";
    burst(won);
  }

  // Confetti for a clean field, smoke for a burnt one. Off for anyone who asks for less motion.
  function burst(won) {
    if (reduce) return;
    const cv = document.createElement("canvas");
    cv.className = "fx"; cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    const W = window.innerWidth, H = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    const c = cv.getContext("2d"); c.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement), col = n => css.getPropertyValue(n).trim();
    const dark = css.getPropertyValue("color-scheme").trim() === "dark";
    const t0 = performance.now(), life = won ? 3400 : 3800;
    const pal = [col("--accent"), col("--green-2"), col("--straw"), col("--straw-row"), col("--crop")];
    const parts = won
      ? Array.from({ length: 160 }, (_, i) => {
          const left = i % 2 === 0, a = (left ? -62 : -118) * Math.PI / 180 + (Math.random() - 0.5) * 0.55, v = 0.55 + Math.random() * 0.45;
          return { x: left ? W * 0.08 : W * 0.92, y: H + 10, vx: Math.cos(a) * v * Math.min(W, 900) / 55, vy: Math.sin(a) * v * H / 38,
                   w: 5 + Math.random() * 5, h: 8 + Math.random() * 7, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35, k: pal[i % pal.length] };
        })
      : Array.from({ length: 54 }, () => ({ x: -60 + Math.random() * W * 0.6, y: H * (0.45 + Math.random() * 0.6), vx: W / 900 + Math.random() * 1.4,
          vy: -0.5 - Math.random() * 0.8, r0: 22 + Math.random() * 26, d: Math.random() * 1100 }));
    let last = t0;
    function frame(now) {
      const t = now - t0, s = Math.min(3, (now - last) / 16.7); last = now;
      c.clearRect(0, 0, W, H);
      if (won) {
        const fade = t > life * 0.7 ? 1 - (t - life * 0.7) / (life * 0.3) : 1;
        for (const p of parts) {
          p.vy += 0.36 * s; p.vx *= Math.pow(0.988, s); p.vy *= Math.pow(0.988, s);
          p.x += p.vx * s; p.y += p.vy * s; p.r += p.vr * s;
          c.save(); c.globalAlpha = Math.max(0, fade); c.translate(p.x, p.y); c.rotate(p.r);
          c.fillStyle = p.k; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 0.7)) + 1); c.restore();
        }
      } else {
        const tone = dark ? "196, 198, 196" : "104, 106, 104";
        for (const p of parts) {
          const u = (t - p.d) / 2700;
          if (u < 0 || u > 1) continue;
          const x = p.x + p.vx * 162 * u, y = p.y + p.vy * 162 * u, r = p.r0 * (1 + 2.2 * u), a = (dark ? 0.32 : 0.28) * Math.sin(Math.PI * u);
          const g = c.createRadialGradient(x, y, 0, x, y, r);         // soft puffs, densest at the centre
          g.addColorStop(0, `rgba(${tone}, ${a.toFixed(3)})`); g.addColorStop(0.55, `rgba(${tone}, ${(a * 0.55).toFixed(3)})`); g.addColorStop(1, `rgba(${tone}, 0)`);
          c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill();
        }
      }
      if (t < life) requestAnimationFrame(frame); else cv.remove();
    }
    requestAnimationFrame(frame);
  }
  async function copyLink() {
    const out = $("copied");
    try { await navigator.clipboard.writeText(LINK); out.textContent = "Link copied"; }
    catch (e) { out.textContent = LINK; }
  }

  const sources = document.querySelector("#sources details");
  document.querySelectorAll('a[href="#sources"]').forEach(a => a.addEventListener("click", () => { if (sources) sources.open = true; }));
  document.documentElement.classList.add("js");
  title();
})();
