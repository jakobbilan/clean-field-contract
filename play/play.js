/* Would you burn it? A game that goes with the policy brief "The Clean Field Contract".
   Every number is set in N below with its source. The page lists the sources at its foot,
   and data/claims-register.csv (rows 71 to 88) records where each one was checked. */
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
    lateDays: 2          // how many days after the sowing date the baler makes you sow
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
    care: "You guessed that they don’t care about the smoke. Most of them do; they burn for the reasons above.",
    money: "You guessed money. It matters to 3 in 10, but the most common reason was the machine.",
    access: "You guessed no machine or no time. Many said so, but the most common reason was the machine itself.",
    machine: "You guessed right. The most common reason was the machine: farmers burn the loose straw so that the seeder can get through."
  };

  const $ = id => document.getElementById(id);
  const story = $("story"), farmTop = $("farm-top"), acct = $("account"), live = $("live");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const G = { guess: null, runs: [] };
  let R = null;

  // ---------------------------------------------------------------- the account
  function harvest(h) {
    R = { h, route: null, fire: "none", day: 0, sown: null, late: 0, phase: h ? "enrol" : "field",
          field: h ? "paddy" : "straw", scan: null, rows: [], seq: 0, fresh: [] };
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

  function ledger() {
    const items = R.rows.map(r => {
      const cls = r.st + (R.fresh.includes(r.id) && !reduce ? " new" : "");
      const amt = r.st === "lost" ? `<s>${inr(r.a)}</s>` : signed(r.a);
      return `<li class="${cls}"><span class="d">${r.d || ""}</span><span class="l">${r.l}${r.n ? `<small>${r.n}</small>` : ""}</span><span class="a">${amt}</span></li>`;
    }).join("");
    return `<h2 class="acct-h" id="acct-h">Your account, harvest ${R.h ? 2027 : 2026}</h2>` +
      `<ol class="ledger">${items || `<li class="empty"><span class="l">Nothing yet</span></li>`}</ol>` +
      `<p class="sum"><span>Balance</span><span>${signed(balance(R))}</span></p>`;
  }

  // ---------------------------------------------------------------- the field, seen from above
  const DEFS = `<defs>` +
    `<pattern id="p-stub" width="6" height="6" patternUnits="userSpaceOnUse"><path class="stub" d="M1.5 .5v3M4.5 3v3"/></pattern>` +
    `<pattern id="p-sown" width="8" height="10" patternUnits="userSpaceOnUse"><circle class="shoot" cx="4" cy="5" r="1.4"/></pattern>` +
    `<pattern id="p-mix" width="14" height="12" patternUnits="userSpaceOnUse"><path class="fleck" d="M2 3l5 1.2M8.5 9l4-1"/></pattern>` +
    `<filter id="f-smoke" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="4.5"/></filter>` +
    `<pattern id="p-crop" width="7" height="6" patternUnits="userSpaceOnUse"><path class="crop" d="M1 5l1.5-4M4.5 5l1.5-4"/></pattern>` +
    `</defs>`;
  const LABEL = {
    paddy: "rice growing",
    straw: "straw lying in rows after the harvest",
    burning: "the straw is burning",
    "loose-burning": "the rows of loose straw are burning",
    "burnt-sown": "burnt black, with wheat sown",
    "partial-sown": "wheat sown, with black burn marks along the rows",
    seeded: "wheat sown through the straw",
    "baled-sown": "straw baled and taken away, wheat sown into the stubble"
  };
  function plot(state, x, y, w, h) {
    const box = (cls, fill) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}"${fill ? ` fill="url(#${fill})"` : ""}/>`;
    const rows = cls => [0.22, 0.5, 0.78].map(f => `<rect class="${cls}" x="${(x + f * w - 4.5).toFixed(1)}" y="${y + 6}" width="9" height="${h - 12}" rx="4.5"/>`).join("");
    const puff = (fx, fy, rx, ry) => { const cx = (x + fx * w).toFixed(1), cy = (y + fy * h).toFixed(1); return `<ellipse cx="${cx}" cy="${cy}" rx="${(rx * w).toFixed(1)}" ry="${(ry * w).toFixed(1)}" transform="rotate(48 ${cx} ${cy})"/>`; };
    const smoke = `<g class="smoke" filter="url(#f-smoke)">${puff(0.45, 0.38, 0.42, 0.13)}${puff(0.7, 0.66, 0.5, 0.18)}</g>`;
    const sown = box("over", "p-sown");
    switch (state) {
      case "paddy": return box("crop-bg") + box("over", "p-crop");
      case "burning": return box("ash") + rows("ember") + smoke;
      case "loose-burning": return box("straw") + box("over", "p-stub") + rows("ember") + smoke;
      case "burnt-sown": return box("ash") + rows("ash-row") + sown;
      case "partial-sown": return box("soil") + rows("ash") + sown;
      case "seeded": return box("soil") + box("over", "p-mix") + sown;
      case "baled-sown": return box("stubble") + box("over", "p-stub") + sown;
      default: return box("straw") + box("over", "p-stub") + rows("straw-row");
    }
  }
  function field(state, scan) {
    const W = 400, H = 150, P = 8, GAP = 8, n = N.acres;
    const w = (W - 2 * P - (n - 1) * GAP) / n, h = H - 2 * P;
    let g = "";
    for (let i = 0; i < n; i++) g += plot(state, P + i * (w + GAP), P, w, h);
    if (scan === "found") for (let i = 0; i < n; i++) g += `<rect class="flag" x="${P + i * (w + GAP) + 1.5}" y="${P + 1.5}" width="${w - 3}" height="${h - 3}"/>`;
    if (scan === "scan") g += `<rect class="scanline" x="0" y="0" width="${W}" height="3"/>`;
    const extra = scan === "found" ? ". Burn scars found on every plot" : scan === "clear" ? ". No burn scars found" : "";
    return `<div class="field"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Your ${N.acres} acres seen from above: ${LABEL[state]}${extra}">${DEFS}<rect class="bund" width="${W}" height="${H}"/>${g}</svg></div>`;
  }

  // ---------------------------------------------------------------- the panel beside the story
  function renderFarm() {
    document.body.classList.toggle("at-title", !R);
    if (!R) {
      farmTop.innerHTML = field("straw") + `<p class="cap">Your ${N.acres} acres after the rice harvest, seen from above</p>`;
      acct.innerHTML = "";
      return;
    }
    const season = R.h ? "Harvest 2027, with the Clean Field Contract" : "Harvest 2026, under today’s rules";
    const sown = R.sown == null ? "" : R.late ? `Wheat sown ${R.late} days late` : "Wheat sown on time";
    let when, note;
    if (R.phase === "enrol") { when = "June"; note = "Harvest at the end of October"; }
    else if (R.phase === "check") { when = "December"; note = sown; }
    else if (R.sown != null) { when = long(R.sown); note = sown; }
    else { when = long(R.day); note = `${SOW_BY - R.day} days to sow wheat on time`; }
    const cap = R.phase === "check" ? `Your ${N.acres} acres on the satellite images` : R.phase === "enrol" ? `Your ${N.acres} acres in June, with rice planted` : `Your ${N.acres} acres, seen from above`;
    farmTop.innerHTML = `<p class="season">${season}</p><p class="when"><span>${when}</span><span>${note}</span></p>` +
      field(R.field, R.scan) + `<p class="cap">${cap}</p>` +
      `<p class="bal"><span>Balance</span><span>${signed(balance(R))}</span></p>`;
    acct.innerHTML = ledger();
    if (R.fresh.length) {
      const said = R.rows.filter(r => R.fresh.includes(r.id)).map(r =>
        `${r.l}: ${r.st === "lost" ? "lost" : signed(r.a)}${r.st === "pending" ? ", not paid yet" : r.st === "risk" ? ", only if caught" : ""}.`);
      live.textContent = `${said.join(" ")} Balance ${signed(balance(R))}.`;
      R.fresh = [];
    }
  }

  // ---------------------------------------------------------------- screens
  function show(html, acts = {}) {
    story.innerHTML = html;
    renderFarm();
    story.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => {
      const f = acts[b.dataset.go];
      if (f) f();
    }));
    const head = story.querySelector("h1, h2");
    if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
    window.scrollTo(0, 0);
  }
  const choice = (go, t, s) => `<button class="choice" type="button" data-go="${go}"><span class="t">${t}</span>${s ? `<span class="s">${s}</span>` : ""}</button>`;
  const next = (go, t) => `<button class="go" type="button" data-go="${go}">${t}</button>`;

  function title() {
    R = null;
    show(`<h1>Would you burn it?</h1>
      <p class="lede">Every autumn, farmers in Punjab burn the straw, or <i>parali</i>, left after the rice harvest, and the smoke drifts across north India. Here you farm ${N.acres} acres for two harvests and decide what to do with the straw: first under today’s rules, then with the Clean Field Contract.</p>
      <h2 class="ask">First, a guess. Why do most farmers who burn their straw do it?</h2>
      <div class="choices">${GUESSES.map(g => choice(g.k, g.t)).join("")}</div>
      <p class="aside">Pick an answer to start. The game takes about 3 minutes and keeps no record of what you choose.</p>`,
      Object.fromEntries(GUESSES.map(g => [g.k, () => { G.guess = g.k; harvest(0); intro(); }])));
  }

  function intro() {
    show(`<h1 class="sh">You farm ${N.acres} acres in Sangrur</h1>
      <p>A hired combine harvester cut your rice this morning and left the straw lying in rows across all ${N.acres} acres.</p>
      <p>Wheat should be sown by 15 November. Each week later costs about 1.5 quintals of wheat an acre, worth ${inr(T.lossWeek)} at this season’s support price.</p>
      <p>Burning straw is banned. If officials catch you, the fine for a farm of your size is ${inr(N.fine)}, and a red entry goes into your land records.</p>
      ${next("next", "Decide what to do with the straw")}`, { next: choose });
  }

  function choose() {
    R.phase = "field"; R.day = 0; R.field = "straw";
    const c = R.h === 1;
    show(`<h1 class="sh">${c ? "30 October. " : ""}What will you do with the straw?</h1>
      ${c ? "<p>The same harvest as last year, with the same prices and the same machines.</p>" : ""}
      <div class="choices">
        ${choice("burn", "Burn it tonight", c ? `Burning costs nothing; the drill ${inr(T.drill)}. You lose the ${inr(T.final)}.` : `Burning costs nothing. Tomorrow you sow with a zero-till drill: ${inr(T.drill)} for ${N.acres} acres.`)}
        ${choice("seeder", "Hire a Super Seeder", c ? `${inr(T.seeder)}, booked for 3 November. A clean field earns ${inr(T.final)}.` : `${inr(T.seeder)} for ${N.acres} acres. It sows the wheat straight through the straw. Booked for 3 November.`)}
        ${choice("baler", "Call a baler", c ? `Free collection on 13 November, then the drill: ${inr(T.drill)}. A clean field earns ${inr(T.final)}.` : `He takes the straw away for free. Then you sow with a zero-till drill: ${inr(T.drill)}. He can come on 13 November.`)}
      </div>
      <p class="aside">Prices are what farmers paid in 2022 and Punjab’s official hire rates.</p>`,
      { burn: () => { R.route = "burn"; burn(0); }, seeder: hireSeeder, baler: callBaler });
  }

  function sow(d) { R.sown = d; R.day = d; R.late = Math.max(0, d - SOW_BY); }
  function atRisk() { if (R.h) row("final").n = "At risk: you burned"; }
  function burn(d) {
    R.fire = "all";
    const b = row("baler");
    if (b) b.n = "Cancelled";
    add({ d: short(d), l: "Straw burned", a: 0 });
    add({ key: "fine", l: "Fine", n: "Only if officials catch you", a: -N.fine, st: "risk" });
    add({ d: short(d + 1), l: `Zero-till drill, ${N.acres} acres`, a: -T.drill });
    atRisk();
    sow(d + 1);
    afterFire("burning", "burnt-sown");
  }
  function afterFire(fire, end) {
    if (R.h) { R.field = end; check(); return; }
    const run = R;
    R.field = reduce ? end : fire;
    result();
    if (!reduce) setTimeout(() => { run.field = end; if (run === R) renderFarm(); }, 1300);
  }

  function hireSeeder() {
    R.route = "seeder";
    add({ d: short(DAY.seeder), l: `Super Seeder, ${N.acres} acres`, a: -T.seeder });
    R.day = DAY.seeder;
    const c = R.h === 1;
    show(`<h1 class="sh">3 November. The Super Seeder is here</h1>
      <p>The operator looks at the rows of loose straw. “That will jam the machine. Burn it first and I’ll finish today. If not, it’s slow work, and ${inr(N.unburnt)} an acre extra.”</p>
      ${c ? `<p>Under the contract, a burn scar on any plot costs you the ${inr(T.final)}.</p>` : ""}
      <div class="choices">
        ${choice("loose", "Burn the loose straw first", c ? `No extra cost. You lose the ${inr(T.final)}.` : "No extra cost. He sows today.")}
        ${choice("clean", "Keep the field clean", `${inr(T.unburnt)} more. He sows tomorrow.${c ? ` A clean field earns ${inr(T.final)}.` : ""}`)}
      </div>
      <p class="aside">In 2022, nearly half of the farmers who hired a Super Seeder burned the loose straw first, most of them so that the machine would run smoothly.</p>`,
      { loose: burnLoose, clean: seederClean });
  }
  function burnLoose() {
    R.fire = "loose";
    add({ d: short(DAY.seeder), l: "Loose straw burned", a: 0 });
    add({ key: "fine", l: "Fine", n: "Only if officials catch you", a: -N.fine, st: "risk" });
    atRisk();
    sow(DAY.seeder);
    afterFire("loose-burning", "partial-sown");
  }
  function seederClean() {
    add({ d: short(DAY.seeder + 1), l: "Extra for an unburnt field", a: -T.unburnt });
    sow(DAY.seeder + 1);
    R.field = "seeded";
    if (R.h) check(); else result();
  }

  function callBaler() {
    R.route = "baler";
    add({ key: "baler", d: short(0), l: "Baler booked for 13 Nov", n: "Collection is free", a: 0 });
    R.day = DAY.balerCall;
    const c = R.h === 1;
    show(`<h1 class="sh">9 November. The baler is running late</h1>
      <p>The baler calls. He is behind and can now come only on ${long(DAY.balerNew)}, so you would sow on ${long(DAY.balerNew + 1)}, ${N.lateDays} days after the sowing date.</p>
      <p>Your neighbours have sown their wheat. Smoke from their fields hangs over the village.</p>
      <div class="choices">
        ${choice("wait", "Keep waiting", `Sow ${N.lateDays} days late and lose about ${q1(T.lossQ)} quintals of wheat, worth ${inr(T.loss)}.${c ? ` A clean field earns ${inr(T.final)}.` : ""}`)}
        ${choice("burn", "Burn it tonight", c ? `Sow tomorrow, on time. You lose the ${inr(T.final)}.` : "Burning costs nothing. Sow tomorrow, on time.")}
      </div>
      <p class="aside">Balers often leave straw to dry for a few days, and weather or a shortage of machines can hold them up further. In 2022, 15% of farmers who sent their straw away said it was collected late.</p>`,
      { wait: balerWait, burn: () => burn(DAY.balerCall) });
  }
  function balerWait() {
    row("baler").n = `Came on ${short(DAY.balerNew)}`;
    add({ d: short(DAY.balerNew + 1), l: `Zero-till drill, ${N.acres} acres`, a: -T.drill });
    add({ d: short(DAY.balerNew + 1), l: `Wheat lost: sown ${N.lateDays} days late`, n: `About ${q1(T.lossQ)} quintals`, a: -T.loss });
    sow(DAY.balerNew + 1);
    R.field = "baled-sown";
    if (R.h) check(); else result();
  }

  function check() {
    R.phase = "check";
    R.scan = reduce ? null : "scan";
    const run = R;
    const did = { none: "You kept the field clean", all: "You burned the straw", loose: "You burned the loose straw" }[R.fire];
    show(`<h1 class="sh">December. The check</h1>
      <p>${did}, and your wheat went in on ${long(R.sown)}${R.late ? `, ${R.late} days late` : ""}.</p>
      <p>Every enrolled plot is checked for burn scars on Sentinel-2 images, which cover Punjab about every five days, with a second satellite and field checks before tilling. A burn scar shows whatever time the fire was lit.</p>
      <p class="verdict" id="verdict" role="status"></p>
      <div id="then" hidden>
        <p class="aside">Before a payment is refused, a second, independent source must confirm the burn, and farmers can appeal within 15 days. The scheme is designed to pay no more than 1 in 10 burnt fields.</p>
        ${next("next", "See your harvest")}
      </div>`, { next: result });
    const done = () => {
      if (run !== R) return;
      const f = row("final");
      if (R.fire === "none") { f.st = "done"; f.d = "18 Dec"; f.n = "Paid"; }
      else { f.st = "lost"; f.n = "Lost: burn scar"; }
      R.fresh.push(f.id);
      R.scan = R.fire === "none" ? "clear" : "found";
      renderFarm();
      $("verdict").textContent = R.fire === "none"
        ? `No burn scar on any of your plots. ${inr(T.final)} is paid on 18 December.`
        : `Burn scars on your plots. No ${inr(T.final)}, and no advance next year.`;
      $("then").hidden = false;
    };
    if (reduce) done(); else setTimeout(done, 1800);
  }

  function outcomeList(run) {
    const fire = { none: "No", all: `Yes, all ${N.acres} acres`, loose: `Yes, the loose straw on all ${N.acres} acres` }[run.fire];
    const paid = !run.h ? "No" : run.fire === "none" ? `Yes, ${inr(T.final)}` : "No, lost to the burn scar";
    const sown = `${long(run.sown)}${run.late ? `, ${run.late} days late` : ", on time"}`;
    return `<dl class="outcome">
      <div><dt>Fire on your field</dt><dd>${fire}</dd></div>
      <div><dt>Fined</dt><dd>No</dd></div>
      <div><dt>Paid for a clean field</dt><dd>${paid}</dd></div>
      <div><dt>Wheat sown</dt><dd>${sown}</dd></div>
      <div class="end"><dt>Balance from the straw</dt><dd>${signed(balance(run))}</dd></div>
    </dl>`;
  }
  function resultText(k, c) {
    const fineNote = `Most large fires in Punjab now burn after 3 pm, when the satellites that count fires have passed. Fines are rare: in 2018–19, the fines collected in Punjab came to ₹${N.finesCollected} for each farm estimated to have burned.`;
    const kept = `Keeping the field clean would have left you ahead: by ${inr(plan("seeder").contract)} with the Super Seeder or by ${inr(plan("baler").contract)} with the baler.`;
    const paid = `The check found no burn scar, and ${inr(T.final)} arrived on 18 December.`;
    const T0 = {
      burn: ["You burned the straw", `You lit it at dusk. By morning the field was clear, and the wheat went in on ${long(1)}.`, fineNote],
      "baler-burn": ["You burned the straw", `You waited ${DAY.balerCall} days for the baler, then burned the straw on ${long(DAY.balerCall)} and sowed the next day.`, fineNote],
      loose: ["You burned the loose straw", `It burned in under an hour, and the Super Seeder sowed your wheat through the ash and stubble on ${long(DAY.seeder)}.`, fineNote],
      seeder: ["You kept the field clean", `The Super Seeder worked slowly through the straw and sowed your wheat on ${long(DAY.seeder + 1)}.`, `Nobody paid you for the clean field. Burning would have cost you ${inr(plan("burn").today - plan("seeder").today)} less.`],
      baler: ["You kept the field clean, and sowed late", `The baler took the straw on ${long(DAY.balerNew)}, and you sowed on ${long(DAY.balerNew + 1)}.`, `Nobody paid you for the clean field. Burning would have saved you the ${inr(T.loss)} of lost wheat.`]
    };
    const T1 = {
      burn: [`You burned the straw and lost the ${inr(T.final)}`, `The check found burn scars on your plots. You keep the ${inr(T.advance)} advance, but there will be no advance next year.`, kept],
      "baler-burn": [`You burned the straw and lost the ${inr(T.final)}`, `The check found burn scars on your plots. You keep the ${inr(T.advance)} advance, but there will be no advance next year.`, kept],
      loose: [`You burned the loose straw and lost the ${inr(T.final)}`, `One burn scar on any plot is enough. You keep the ${inr(T.advance)} advance, but there will be no advance next year.`, `Keeping the field clean would have cost ${inr(T.unburnt)} more and earned ${inr(T.final)}.`],
      seeder: ["You kept the field clean, and the contract paid", paid, `After paying for the machine you are ${inr(plan("seeder").contract)} ahead. Burning would have left you ${inr(plan("burn").contract)} down.`],
      baler: ["You kept the field clean, and the contract paid", paid, `Even after the wheat you lost, you are ${inr(plan("baler").contract)} ahead. Burning would have left you ${inr(plan("burn").contract)} down.`]
    };
    return (c ? T1 : T0)[k];
  }
  function result() {
    const f = row("fine");
    if (f) { f.st = "done"; f.a = 0; f.n = "Not fined"; R.fresh.push(f.id); }
    const c = R.h === 1;
    const [h, p, x] = resultText(outcome(R), c);
    show(`<h1 class="sh">${h}</h1>
      <p>${p}</p>
      ${outcomeList(R)}
      <p>${x}</p>
      ${next("next", c ? "Compare your two harvests" : "See what farmers say")}`, { next: c ? final : reveal });
  }

  function reveal() {
    const bars = REASONS.map(r => {
      const mine = r.k === G.guess;
      return `<li${mine ? ' class="mine"' : ""}><span class="bl">${r.t}${mine ? ' <span class="tag">your guess</span>' : ""}</span><span class="bv">${r.v}%</span><span class="bt"><i style="width:${r.v}%"></i></span></li>`;
    }).join("");
    show(`<h1 class="sh">What farmers who burn say</h1>
      <p>CEEW, a research institute in New Delhi, surveyed 1,478 farmers across Punjab about the 2022 harvest. 616 of them had burned some or all of their straw. These were their reasons:</p>
      <ul class="bars">${bars}</ul>
      <p class="aside">Farmers could give more than one reason. Our calculation from the survey data.</p>
      <p>Of those who burned, 7 in 10 burned only the loose straw and used a machine for the rest, and 92% said farmers should stop burning.</p>
      <p>${FEEDBACK[G.guess]}</p>
      <p>Next year your village joins the Clean Field Contract. The farm, the prices and the delays stay the same.</p>
      ${next("next", "Play the 2027 harvest")}`, { next: enrol });
  }

  function enrol() {
    harvest(1);
    add({ d: "Jun", l: `Advance, ${N.acres} acres`, n: "Yours to keep", a: T.advance });
    add({ key: "final", d: "Dec", l: "Final payment", n: "If no plot shows a burn scar", a: T.final, st: "pending" });
    show(`<h1 class="sh">Your village joins the Clean Field Contract</h1>
      <p>In June you register your ${N.acres} acres. Within 3 working days, ${inr(T.advance)} arrives in your bank account: ${inr(N.advance)} an acre, yours to keep.</p>
      <p>After the harvest, satellite images of every plot are checked for burn scars. If none of your plots shows one, you get ${inr(T.final)} more, ${inr(N.final)} an acre, in December.</p>
      <p>If any plot burns, you lose the ${inr(T.final)} and get no advance next year. Fines still apply.</p>
      ${next("next", "Go to the harvest")}`, { next: choose });
  }

  const what = run => ({ burn: "burned the straw", "baler-burn": "burned the straw", loose: "burned the loose straw",
    seeder: "kept the field clean with a Super Seeder", baler: "kept the field clean with a baler" })[outcome(run)];
  const CANON = "https://jakobbilan.github.io/clean-field-contract/play/";
  const LINK = /^https?:$/.test(location.protocol) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? location.href.split("#")[0] : CANON;

  function final() {
    const [a, b] = G.runs;
    const cell = (run, p, v) => planKey(run) === p.k ? `<td class="you"><b>${signed(v)}</b> <span class="tag">you</span></td>` : `<td>${signed(v)}</td>`;
    const rows = PLAN.map(p => `<tr><th scope="row">${p.t}</th>${cell(a, p, p.today)}${cell(b, p, p.contract)}</tr>`).join("");
    show(`<h1 class="sh">Same farm, two sets of rules</h1>
      <p>In 2026 you ${what(a)}: ${signed(balance(a))}. In 2027, with the contract, you ${what(b)}: ${signed(balance(b))}.</p>
      <div class="table"><table>
        <caption>What each way of clearing ${N.acres} acres leaves you with</caption>
        <thead><tr><th scope="col">Choice</th><th scope="col">Today’s rules</th><th scope="col">With the contract</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p>Under today’s rules, burning is the cheapest way to clear the field, and a clean field earns nothing. With the contract, both ways of keeping the field clean leave you better off than burning.</p>
      <p>Smoke from Punjab’s fields drifts across north India. On our estimate from Lan and colleagues’ model, every 125 acres that stop burning avert about one early death a year in India: roughly one for every 30 farms like yours.</p>
      <p>The contract builds on a randomised trial in 171 Punjab villages in 2019. Contracts that paid part of the money up front reduced burning; contracts that paid only after the check had no measurable effect.</p>
      <p>Punjab pays the whole contract in 2027. From 2028, if villages in the contract burn at least 5 percentage points less than villages still waiting to join, the Centre pays ₹1,500 and Delhi ₹500 of each ₹2,000, only for certified clean acres.</p>
      <p class="line">Clean fields pay.</p>
      <p class="actions"><a class="go" href="../">Read the policy brief</a><button class="again" type="button" data-go="again">Play again</button></p>
      <p class="share"><a id="wa" href="https://wa.me/" target="_blank" rel="noopener">Share on WhatsApp</a><button type="button" data-go="copy">Copy the link</button><span id="copied" role="status"></span></p>
      <p class="aside">The Clean Field Contract is a proposal by students at the London School of Economics, not a government scheme.</p>`,
      { again: () => { G.runs = []; harvest(0); intro(); }, copy: copyLink });
    const text = `Would you burn it? I farmed ${N.acres} acres in Punjab for two harvests. Under today’s rules I ${what(a)} (${signed(balance(a))}); with the Clean Field Contract I ${what(b)} (${signed(balance(b))}).`;
    $("wa").href = "https://wa.me/?text=" + encodeURIComponent(`${text} ${LINK}`);
  }
  async function copyLink() {
    const out = $("copied");
    try { await navigator.clipboard.writeText(LINK); out.textContent = "Link copied"; }
    catch (e) { out.textContent = LINK; }
  }

  document.documentElement.classList.add("js");
  title();
})();
