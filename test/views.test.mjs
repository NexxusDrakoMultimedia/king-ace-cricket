// SPDX-FileCopyrightText: 2026 Nexxus Drako Multimedia
// SPDX-License-Identifier: GPL-3.0-or-later

// Clicks through the built page's Competitions, Ratings and Records screens, the
// match scorecard and the broadcast, in a simulated browser. Like smoke.test.mjs it proves
// the wiring works and escapes hostile names; it cannot judge how the page looks.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

// Each test file builds into its own folder: files run in parallel, and a shared one is a race.
const OUT = "dist-test-views";
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));

before(() => {
  execFileSync(process.execPath, ["scripts/build.mjs"], {
    stdio: "ignore",
    env: { ...process.env, KAC_OUT: OUT, KAC_GA_ID: "", KAC_GAMEANALYTICS_KEY: "", KAC_GAMEANALYTICS_SECRET: "" },
  });
});

async function load(storage = {}) {
  const html = readFileSync(OUT + "/index.html", "utf8").replace(/<script[^>]*src="main\.js"[^>]*><\/script>/, "");
  const dom = new JSDOM(html, { url: "http://localhost/", runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  w.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new w.Event("close")); };
  w.confirm = () => true;
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.eval(readFileSync(OUT + "/main.js", "utf8"));
  await tick();
  return w;
}
const $ = (w, id) => w.document.getElementById(id);
const click = async (w, sel) => {
  const el = sel.startsWith("#") ? w.document.querySelector(sel) : w.document.querySelector(sel);
  assert.ok(el, `no element for ${sel}`);
  el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
  await tick();
};
const act = (w, action, extra = "") => click(w, `[data-action="${action}"]${extra}`);
const submit = async (w, id) => { $(w, id).dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true })); await tick(120); };
const set = (w, id, value) => { $(w, id).value = String(value); $(w, id).dispatchEvent(new w.Event("change", { bubbles: true })); };
const dump = (w) => Object.fromEntries(Array.from({ length: w.localStorage.length }, (_, i) => [w.localStorage.key(i), w.localStorage.getItem(w.localStorage.key(i))]));
const noInjection = (w, root) => {
  const el = $(w, root);
  assert.equal(el.querySelector("img, svg:not(.icon):not(.chart), script, iframe"), null, `${root} has injected elements`);
  // Check real attributes, not text: an escaped attack string is harmless text.
  for (const node of el.querySelectorAll("*")) {
    for (const a of node.attributes) {
      assert.ok(a.name !== "style", `${root}: <${node.tagName.toLowerCase()}> has an inline style, which the CSP blocks`);
      assert.ok(!/^on/i.test(a.name), `${root}: <${node.tagName.toLowerCase()}> has an inline event handler (${a.name})`);
    }
  }
};

/** Browser storage holding `n` saved teams, with strengths 0 to 5 in turn. */
const withTeams = (n) => ({
  "kac:v1:teams": JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: `Side ${i + 1}`, players: [], strength: i % 6 }))),
});

/** Makes a competition from every saved team. */
async function newLeague(w, { kind = "league", name = "Test League", extra } = {}) {
  await act(w, "comp-new");
  set(w, "compName", name);
  set(w, "compKind", kind);
  for (const box of $(w, "compMyTeams").querySelectorAll("input")) box.checked = true;
  extra?.();
  await submit(w, "compForm");
}

test("the tabs switch between sections", async () => {
  const w = await load();
  for (const [view, panel] of [["comps", "viewComps"], ["ratings", "viewRatings"], ["records", "viewRecords"], ["solo", "viewSolo"]]) {
    await click(w, `.tab[data-view="${view}"]`);
    assert.equal($(w, panel).hidden, false, `${view} shown`);
    assert.equal(w.document.querySelector(".tab[aria-current]").dataset.view, view);
    assert.equal(w.document.querySelectorAll(".view:not([hidden])").length, 1);
  }
  assert.match($(w, "viewSolo").textContent, /Play ball/);
  // The statements, word for word from the design system's values.md, each with its flag and credit.
  const foot = w.document.querySelector("footer");
  const statements = [...foot.querySelectorAll(".statements .statement")];
  assert.deepEqual(statements.map((s) => s.querySelector("h2").textContent), ["Acknowledgement of Country", "Queer by design"]);
  // The flags are drawn inline, so no separate request can be blocked or go stale.
  assert.deepEqual(statements.map((s) => s.querySelector("svg.flag[role=img]").getAttribute("aria-label")), ["Australian Aboriginal flag", "Intersex-Inclusive Progress Pride flag"]);
  for (const s of statements) assert.equal(s.querySelector("svg.flag").getAttribute("height"), "48");
  assert.equal(foot.querySelector("img"), null);
  assert.match(statements[0].querySelector(".credit").textContent, /^Australian Aboriginal flag designed by Harold Thomas\. Vector by Trisreed via Wikimedia Commons, copyrighted free use\.$/);
  assert.match(statements[1].querySelector(".credit").textContent, /^Intersex-Inclusive Progress Pride flag designed by Valentino Vecchietti\. Vector by Nikki via Wikimedia Commons, CC0\.$/);
  assert.ok(foot.textContent.includes("Nexxus Drako Multimedia is created on the stolen lands of the Jagera and Turrbal peoples, in what is now called Brisbane. Sovereignty was never ceded. This always was, and always will be, Aboriginal land. I pay my respects to Jagera and Turrbal Elders past and present, to all Aboriginal and Torres Strait Islander peoples, and to Australian South Sea Islander peoples. Colonisation didn't end; it's ongoing, and I back First Nations-led fights for land back, treaty and truth-telling."));
  assert.ok(foot.textContent.includes("Nexxus Drako Multimedia is queer-run and queer-made. Trans, nonbinary, intersex, asexual, aromantic, bi, pan, lesbian, gay and every other queer voice is welcome here, and actively backed. Not tolerated, backed. Transphobia, intersexphobia, homophobia, biphobia, acephobia and any other bigotry get you removed, no warnings and no debate. Trans rights are human rights."));
  assert.ok(foot.querySelector(".statements").compareDocumentPosition(foot.lastElementChild.previousElementSibling) & w.Node.DOCUMENT_POSITION_FOLLOWING, "the statements sit above the copyright line");
  assert.equal(w.document.querySelector('.tab[data-view="systems"]'), null, "tiered league systems are gone");
});

test("a league can be created, played, and its scorecard and broadcast opened", async () => {
  const w = await load(withTeams(6));
  await click(w, '.tab[data-view="comps"]');
  assert.match($(w, "compRoot").textContent, /No competitions yet/);
  assert.equal($(w, "compGen"), null, "competitions no longer generate teams");
  await newLeague(w);
  assert.match($(w, "compRoot").textContent, /Test League/);
  assert.equal(w.document.querySelectorAll("#compRoot table.tbl tbody tr").length, 6);
  assert.equal(w.document.querySelectorAll("#compRoot .fx li").length, 15);

  await act(w, "comp-next");
  assert.equal(w.document.querySelectorAll("#compRoot .fx li button[data-action='fx-card']").length, 1);
  await act(w, "comp-round");
  await act(w, "comp-all");
  assert.equal(w.document.querySelectorAll("#compRoot .fx li button[data-action='fx-card']").length, 15);
  assert.match($(w, "compRoot").textContent, /Champions/);
  assert.equal($(w, "compRoot").querySelector('[data-action="comp-all"]').disabled, true);
  // Numeric cells: #, P, W, L, T, Pts, NRR. Points is the sixth.
  const pts = [...w.document.querySelectorAll("#compRoot table.tbl tbody tr")].map((tr) => Number(tr.querySelectorAll("td.num")[5].textContent));
  assert.equal(pts.reduce((a, b) => a + b, 0), 30, "15 matches hand out exactly 2 points each, a win or a tie");
  assert.ok(pts.every((p, i) => i === 0 || pts[i - 1] >= p), "sorted by points");

  // Scorecard
  await act(w, "fx-card");
  assert.equal($(w, "matchDialog").open, true);
  assert.equal($(w, "matchRoot").querySelectorAll(".sheet").length, 2);
  assert.match($(w, "matchRoot").textContent, /Player of the match/);
  assert.equal($(w, "matchRoot").querySelectorAll("table.bat tbody tr").length, 22);
  // Both innings have a bowling card with the other side's bowlers, number 11 first.
  const cards = [...$(w, "matchRoot").querySelectorAll("table.bowl")];
  assert.equal(cards.length, 2);
  for (const card of cards) {
    const first = card.querySelector("tbody tr td").textContent;
    assert.equal(first, "Player 11", "the bowling opens with number 11");
  }
  assert.match($(w, "matchRoot").textContent, /b Player (7|8|9|10|11)/, "wickets are credited to a bowler");

  // Broadcast: Pyra Drake is the lead commentator
  await act(w, "mv-switch", '[data-mode="watch"]');
  assert.match($(w, "matchRoot").textContent, /Commentary: Pyra Drake/);
  await act(w, "bc-start");
  await tick(1000);
  assert.match($(w, "matchRoot").querySelector(".lowerthird").textContent, /Pyra Drake.*Lead commentator/);
  assert.ok($(w, "matchRoot").querySelectorAll(".ticker li").length >= 1, "commentary appears");
  assert.match($(w, "matchRoot").querySelector(".ticker .who").textContent, /Pyra Drake/);
  assert.ok($(w, "matchRoot").querySelector(".scorebug .score"));
  await act(w, "bc-skip-inn");
  assert.match($(w, "matchRoot").textContent, /Innings break/);
  await act(w, "bc-continue");
  await tick(400);
  await act(w, "bc-skip-all");
  assert.match($(w, "matchRoot").textContent, /Full time/);
  assert.match($(w, "matchRoot").textContent, /Player of the match/);
  $(w, "matchDialog").close();
  noInjection(w, "matchRoot");
  noInjection(w, "compRoot");
});

test("a Major has playoffs and best-of series, shown in the fixtures", async () => {
  const w = await load(withTeams(6));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "major", name: "Grand Major" });
  assert.equal($(w, "compPlayoffs").value, "4");
  assert.equal($(w, "compBestOf").value, "3");
  assert.equal($(w, "compFinalBestOf").value, "5");
  await act(w, "comp-all");
  assert.match($(w, "compRoot").textContent, /Semi-final/);
  assert.match($(w, "compRoot").textContent, /Final/);
  assert.match($(w, "compRoot").textContent, /best of [35]/);
  assert.ok(w.document.querySelectorAll("#compRoot .tag").length > 0);
  // A series match has game tabs in its scorecard.
  const seriesBtn = [...w.document.querySelectorAll("#compRoot .fx li")].find((li) => /series/.test(li.textContent)).querySelector("[data-action='fx-card']");
  seriesBtn.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await tick();
  assert.ok($(w, "matchRoot").querySelectorAll(".seriesbar button").length >= 2);
});

test("a Major takes any number of playoff spots: six of eight, with byes for the top two seeds", async () => {
  const w = await load(withTeams(8));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "major", name: "Six Spot", extra: () => set(w, "compPlayoffs", 6) });
  assert.match($(w, "compRoot").textContent, /top 6 to playoffs/);
  assert.match($(w, "compRoot").textContent, /Seeds 1 to 2 get a bye/);
  assert.equal(w.document.querySelectorAll("#compRoot tr.zone").length, 6, "the playoff places are marked");
  await act(w, "comp-all");
  const names = [...w.document.querySelectorAll("#compRoot .roundname")].map((h) => h.textContent);
  assert.deepEqual(names.slice(-3), ["Quarter-final", "Semi-final", "Final"]);
  const comp = JSON.parse(w.localStorage.getItem("kac:v1:competitions"))[0];
  assert.equal(comp.fixtures.filter((f) => f.stage !== "league").length, 5, "six teams, five knockout games");
  assert.equal(comp.byes.length, 2);
  // A spot count bigger than the field is refused.
  await act(w, "comp-back");
  await newLeague(w, { kind: "major", extra: () => set(w, "compPlayoffs", 9) });
  assert.match($(w, "compMsg").textContent, /between 2 and 8/);
});

test("a cup takes any number of teams and names rounds Round of X", async () => {
  const w = await load(withTeams(40));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "cup", name: "Big Cup" });
  assert.match($(w, "compRoot").textContent, /Round of 64/);
  await act(w, "comp-all");
  const names = [...w.document.querySelectorAll("#compRoot .roundname")].map((h) => h.textContent);
  assert.deepEqual(names.slice(0, 3), ["Round of 64", "Round of 32", "Round of 16"]);
  assert.deepEqual(names.slice(-3), ["Quarter-final", "Semi-final", "Final"]);
  assert.equal(w.document.querySelectorAll("#compRoot .fx li button[data-action='fx-card']").length, 39);
  // A league over 16 teams is refused with a clear message.
  await act(w, "comp-back");
  await newLeague(w, { kind: "league" });
  assert.match($(w, "compMsg").textContent, /at most 16/);
  // And one team isn't enough for anything.
  await act(w, "comp-new");
  $(w, "compMyTeams").querySelector("input").checked = true;
  await submit(w, "compForm");
  assert.match($(w, "compMsg").textContent, /at least two teams/);
});

test("Worlds: groups of four, the top two through, a knockout, and a world champion", async () => {
  const w = await load(withTeams(16));
  await click(w, '.tab[data-view="comps"]');
  await act(w, "comp-new");
  set(w, "compKind", "worlds");
  assert.equal($(w, "compGroupOpts").hidden, false);
  assert.equal($(w, "compPlayoffWrap").hidden, true);
  assert.equal($(w, "compSeedWrap").hidden, false);
  assert.equal($(w, "compGroupSize").value, "4");
  assert.equal($(w, "compGroupAdvance").value, "2");
  for (const box of $(w, "compMyTeams").querySelectorAll("input")) box.checked = true;
  set(w, "compSeeding", "strength");
  await submit(w, "compForm");
  assert.match($(w, "compRoot").textContent, /Worlds/);
  assert.match($(w, "compRoot").textContent, /4 groups, top 2 through/);
  for (const g of ["Group A", "Group B", "Group C", "Group D"]) assert.match($(w, "compRoot").textContent, new RegExp(g));
  assert.equal(w.document.querySelectorAll("#compRoot table.tbl").length, 4, "a table for each group");
  assert.equal(w.document.querySelectorAll("#compRoot tr.zone").length, 8, "two places marked in each group");
  await act(w, "comp-all");
  const names = [...w.document.querySelectorAll("#compRoot .roundname")].map((h) => h.textContent);
  assert.deepEqual(names.slice(0, 3), ["Group stage, round 1", "Group stage, round 2", "Group stage, round 3"]);
  assert.deepEqual(names.slice(-3), ["Quarter-final", "Semi-final", "Final"]);
  assert.match($(w, "compRoot").textContent, /World champions/);
  const comp = JSON.parse(w.localStorage.getItem("kac:v1:competitions"))[0];
  assert.equal(comp.kind, "groups");
  assert.equal(comp.groups.length, 4);
  assert.equal(comp.fixtures.length, 24 + 7, "six games per group, then seven knockout games");
  noInjection(w, "compRoot");
  // Too many through from a group is refused with a clear message.
  await act(w, "comp-back");
  await act(w, "comp-new");
  set(w, "compKind", "worlds");
  for (const box of $(w, "compMyTeams").querySelectorAll("input")) box.checked = true;
  set(w, "compGroupAdvance", 5);
  await submit(w, "compForm");
  assert.match($(w, "compMsg").textContent, /between 1 and 4 can go through/);
  // A Major with no playoff spots is refused too.
  set(w, "compKind", "major");
  set(w, "compPlayoffs", 0);
  await submit(w, "compForm");
  assert.match($(w, "compMsg").textContent, /A Major needs playoff spots/);
});

test("a cup can be seeded by team strength: the strongest are kept apart and get the byes", async () => {
  const w = await load(withTeams(6));
  await click(w, '.tab[data-view="comps"]');
  await act(w, "comp-new");
  set(w, "compKind", "cup");
  assert.equal($(w, "compSeedWrap").hidden, false);
  assert.equal($(w, "compLeagueOpts").hidden, true);
  for (const box of $(w, "compMyTeams").querySelectorAll("input")) box.checked = true;
  set(w, "compSeeding", "strength");
  await submit(w, "compForm");
  const comp = JSON.parse(w.localStorage.getItem("kac:v1:competitions"))[0];
  // Strengths are 0 to 5 for Side 1 to Side 6: Side 6 is seed 1 and Side 5 seed 2.
  assert.deepEqual(comp.byes, ["t5", "t4"]);
  assert.equal(comp.bracket[0], "t5");
  assert.equal(comp.bracket[comp.bracket.length / 2], "t4", "seeds 1 and 2 are in different halves");
});

test("ratings and records fill in from the matches played", async () => {
  const w = await load(withTeams(4));
  await click(w, '.tab[data-view="ratings"]');
  assert.match($(w, "ratingsRoot").textContent, /No ratings yet/);
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { name: "Ratings League" });
  await act(w, "comp-all");

  await click(w, '.tab[data-view="ratings"]');
  const rows = w.document.querySelectorAll("#ratingsRoot table.tbl")[0].querySelectorAll("tbody tr");
  assert.equal(rows.length, 4);
  const elos = [...rows].map((tr) => Number(tr.querySelectorAll("td.num")[1].textContent));
  assert.ok(elos.every((e, i) => i === 0 || elos[i - 1] >= e), "sorted by Elo");
  assert.ok(Math.abs(elos.reduce((a, b) => a + b, 0) - 6000) < 8, "Elo is conserved (to rounding)");
  assert.equal($(w, "ratingsRoot").querySelector('[data-action="rt-csv"]').disabled, false);

  await click(w, '.tab[data-view="records"]');
  assert.ok(w.document.querySelectorAll("#recList li button").length >= 4);
  await act(w, "rec-open", '[data-kind="teams"]');
  const tables = w.document.querySelectorAll("#recordsRoot table.tbl");
  assert.equal(tables[tables.length - 1].querySelectorAll("tbody tr").length, 11, "the squad has eleven players");
  assert.ok($(w, "recordsRoot").querySelector("svg.chart"), "the team page has an Elo chart");
  assert.match($(w, "recordsRoot").textContent, /Match history/);
  assert.ok($(w, "recordsRoot").querySelector('[data-action="fx-card"]'), "each past match opens its scorecard");
  assert.match($(w, "recordsRoot").textContent, /Honours/);
  await act(w, "rec-open", '[data-kind="players"]');
  assert.match($(w, "recordsRoot").textContent, /Strike rate/);
  await act(w, "rec-back");
  await act(w, "rec-tab", '[data-kind="competitions"]');
  await act(w, "rec-open", '[data-kind="competitions"]');
  assert.match($(w, "recordsRoot").textContent, /Ratings League/);
  assert.match($(w, "recordsRoot").textContent, /Most runs/);
  assert.match($(w, "recordsRoot").textContent, /Champions/);
});

test("competitions persist across a reload, and can be deleted", async () => {
  const w1 = await load(withTeams(4));
  await click(w1, '.tab[data-view="comps"]');
  await newLeague(w1, { name: "Kept League" });
  await act(w1, "comp-all");
  const w2 = await load(dump(w1));
  await click(w2, '.tab[data-view="comps"]');
  assert.match($(w2, "compRoot").textContent, /Kept League/);
  assert.match($(w2, "compRoot").textContent, /Complete/);
  await act(w2, "comp-open");
  await act(w2, "comp-delete");
  assert.match($(w2, "compRoot").textContent, /No competitions yet/);
  assert.equal(JSON.parse(w2.localStorage.getItem("kac:v1:competitions")).length, 0);
});

test("hostile team and player names are text everywhere in competitions and records", async () => {
  const w = await load(withTeams(3));
  await click(w, "#btnTeams");
  await click(w, "#teamNew");
  $(w, "teamName").value = '<img src=x onerror="window.pwned=1">';
  const inputs = [...$(w, "playerInputs").querySelectorAll("input")];
  inputs[0].value = "<script>window.pwned=2</script>";
  inputs[1].value = '"><svg onload="window.pwned=3">';
  await submit(w, "teamForm");
  $(w, "teamsDialog").close();
  await click(w, '.tab[data-view="comps"]');
  await act(w, "comp-new");
  const box = [...$(w, "compMyTeams").querySelectorAll("input")].find((i) => i.parentElement.textContent.includes("<img"));
  assert.ok(box, "the hostile team is offered as plain text");
  for (const b of $(w, "compMyTeams").querySelectorAll("input")) b.checked = true;
  set(w, "compName", '<b onmouseover="window.pwned=4">Cup</b>');
  await submit(w, "compForm");
  await act(w, "comp-all");
  noInjection(w, "compRoot");
  await act(w, "fx-card");
  noInjection(w, "matchRoot");
  $(w, "matchDialog").close();
  await click(w, '.tab[data-view="ratings"]');
  noInjection(w, "ratingsRoot");
  await click(w, '.tab[data-view="records"]');
  noInjection(w, "recordsRoot");
  await act(w, "rec-open", '[data-kind="teams"]');
  noInjection(w, "recordsRoot");
  await act(w, "rec-back");
  await act(w, "rec-tab", '[data-kind="leaderboards"]');
  assert.ok($(w, "recordsRoot").querySelectorAll("table.almanack").length > 0);
  noInjection(w, "recordsRoot");
  assert.equal(w.pwned, undefined);
});

test("strength can be turned on per team and per competition", async () => {
  const w = await load(withTeams(4));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { name: "Strong League", extra: () => { $(w, "compStrength").checked = true; } });
  assert.match($(w, "compRoot").textContent, /strength on/);
  assert.ok([...w.document.querySelectorAll("#compRoot thead th")].some((th) => th.textContent === "Str"), "strength column shown");
  await click(w, "#btnTeams");
  set(w, "teamStrength", 5);
  assert.equal($(w, "teamStrength").value, "5");
});

test("the pages ship no inline scripts or styles, and the brand fonts are self-hosted", () => {
  const html = readFileSync(OUT + "/index.html", "utf8");
  // A JSON-LD block is data the browser never runs, so the CSP does not apply to it.
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)(?![^>]*\btype="application\/ld\+json")[^>]*>/);
  assert.doesNotMatch(html, /<style/);
  assert.doesNotMatch(html, /\sstyle=/);
  assert.match(html, /<link rel="stylesheet" href="fonts\.css">/);
  const csp = readFileSync(OUT + "/_headers", "utf8");
  assert.match(csp, /style-src 'self';/);
  assert.match(csp, /font-src 'self';/);
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  // Nothing in the shipped site refers to Google: no Google Fonts, no outside requests at load.
  for (const f of ["index.html", "fonts.css", "style.css", "tokens.css", "main.js", "_headers"]) {
    assert.doesNotMatch(readFileSync(`${OUT}/${f}`, "utf8"), /googleapis|gstatic|google\.com/i, `${f} mentions Google`);
  }
  // Every font file the stylesheet names is really shipped, and is WOFF2, with its licence.
  const fontsCss = readFileSync(OUT + "/fonts.css", "utf8");
  const files = [...fontsCss.matchAll(/url\((fonts\/[a-z0-9-]+\.woff2)\)/g)].map((m) => m[1]);
  assert.ok(files.length >= 3, "the display and body fonts are declared");
  for (const f of files) assert.equal(readFileSync(`${OUT}/${f}`).subarray(0, 4).toString("latin1"), "wOF2", `${f} is WOFF2`);
  assert.match(fontsCss, /font-family: 'Orbitron'/);
  assert.match(fontsCss, /font-family: 'Exo 2'/);
  for (const l of ["OFL-exo2.txt", "OFL-orbitron.txt"]) assert.match(readFileSync(`${OUT}/fonts/${l}`, "utf8"), /SIL OPEN FONT LICENSE/);
  // The flags are inlined from the official artwork with the drawing copied unchanged, and nothing that could run.
  for (const file of ["aboriginal-flag", "intersex-inclusive-pride-flag"]) {
    const art = readFileSync(`web/flags/${file}.svg`, "utf8");
    const body = art.slice(art.indexOf(">", art.indexOf("<svg")) + 1).trim();
    assert.ok(html.includes(body), `${file} artwork is inlined unchanged`);
    assert.doesNotMatch(art, /<script|\son[a-z]+=|href=/i, `${file} is plain artwork`);
  }
  assert.equal([...html.matchAll(/<svg class="flag"/g)].length, 2);
  assert.doesNotMatch(html, /src="flags\//);
});

test("page copy uses no em dashes or middle-dot separators (design system voice)", () => {
  for (const f of ["index.html", "main.js"]) {
    assert.doesNotMatch(readFileSync(`${OUT}/${f}`, "utf8"), /[—·]/, `${f} has an em dash or a middle dot`);
  }
});

test("a cup shows its bracket, and a tie opens its scorecard with charts", async () => {
  const w = await load(withTeams(6));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "cup", name: "Bracket Cup" });
  const svg = () => $(w, "compRoot").querySelector("svg.bracket-svg, .bracket svg");
  assert.ok(svg(), "the bracket is there from the draw");
  assert.equal(w.document.querySelectorAll("#compRoot .bracket .tie").length, 4 + 2 + 1, "four quarter-finals, two semi-finals, a final");
  assert.equal(w.document.querySelectorAll("#compRoot .bracket .tie.bye").length, 2, "two byes for six teams");
  assert.equal(w.document.querySelectorAll("#compRoot .bracket .tie.open").length, 0, "nothing to open before a ball is bowled");
  await act(w, "comp-all");
  const open = w.document.querySelectorAll("#compRoot .bracket .tie.open");
  assert.equal(open.length, 5, "five games, five scorecards");
  assert.match($(w, "compRoot").querySelector(".bracket").textContent, /Final/);
  // Enter on a focused tie opens it, like a click.
  open[0].dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await tick();
  assert.ok($(w, "matchRoot").querySelectorAll("svg.chart").length >= 3, "worm, Manhattan and ball mix");
  assert.match($(w, "matchRoot").textContent, /Worm/);
  assert.match($(w, "matchRoot").textContent, /Manhattan/);
  assert.ok($(w, "compRoot").querySelector(".statgrid"), "competition stats");
  assert.ok($(w, "compRoot").querySelectorAll("svg.chart").length >= 3, "bracket, histogram and chase map");
  noInjection(w, "matchRoot");
  noInjection(w, "compRoot");
});

test("a league shows its points chart, and a Major's bracket appears when the league stage ends", async () => {
  const w = await load(withTeams(6));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "major", name: "Chart Major" });
  assert.match($(w, "compRoot").textContent, /The bracket is drawn when the league stage ends/);
  assert.equal($(w, "compRoot").querySelector(".bracket"), null);
  await act(w, "comp-all");
  assert.ok($(w, "compRoot").querySelector(".bracket"), "playoff bracket");
  assert.match($(w, "compRoot").textContent, /League points/);
  assert.match($(w, "compRoot").textContent, /Points race/);
});

test("ratings show Elo charts and recent matches", async () => {
  const w = await load(withTeams(5));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { name: "Elo League" });
  await act(w, "comp-all");
  await click(w, '.tab[data-view="ratings"]');
  assert.match($(w, "ratingsRoot").textContent, /Elo against the 1500 starting line/);
  assert.match($(w, "ratingsRoot").textContent, /Elo race/);
  assert.match($(w, "ratingsRoot").textContent, /Recent matches/);
  assert.ok($(w, "ratingsRoot").querySelectorAll('[data-action="fx-card"]').length > 0);
  noInjection(w, "ratingsRoot");
});

test("a solo innings draws its charts as it goes", async () => {
  const w = await load();
  await click(w, '.tab[data-view="solo"]');
  assert.equal($(w, "charts").querySelector("svg"), null, "nothing before the first ball");
  await click(w, "#btnInnings");
  assert.ok($(w, "charts").querySelectorAll("svg.chart").length >= 3);
});

test("the Records leaderboards fill in, link to profiles, and Back returns to them", async () => {
  const w = await load(withTeams(6));
  await click(w, '.tab[data-view="records"]');
  await act(w, "rec-tab", '[data-kind="leaderboards"]');
  assert.match($(w, "recordsRoot").textContent, /record books are empty/);
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "major", name: "Almanack Major" });
  await act(w, "comp-all");
  await click(w, '.tab[data-view="records"]');
  await act(w, "rec-tab", '[data-kind="leaderboards"]');
  const root = $(w, "recordsRoot");
  for (const t of ["Roll of honour", "Most runs", "Highest scores", "Best strike rate", "Most wickets", "Best bowling in an innings", "Highest team totals", "Biggest wins by runs"]) {
    assert.match(root.textContent, new RegExp(t), t);
  }
  assert.match(root.textContent, /Almanack Major/);
  assert.equal(root.querySelector('.tabs2 [aria-current="true"]').textContent, "leaderboards");
  const first = root.querySelector('table.almanack tbody th.who [data-action="rec-open"]');
  first.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
  await tick();
  assert.equal($(w, "recordsRoot").querySelector("table.almanack"), null, "a profile opened");
  await act(w, "rec-back");
  assert.ok($(w, "recordsRoot").querySelector("table.almanack"), "Back returns to the leaderboards");
  noInjection(w, "recordsRoot");
});

test("every dialog has a close button at the top, and a click on the backdrop closes it", async () => {
  const w = await load(withTeams(4));
  for (const d of w.document.querySelectorAll("dialog")) {
    assert.ok(d.querySelector(":scope > .dialog-bar [data-close]"), `${d.id} has a close button up top`);
  }
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "cup", name: "Close Cup" });
  await act(w, "comp-all");
  await act(w, "fx-card");
  const d = $(w, "matchDialog");
  assert.equal(d.hasAttribute("open"), true);
  await click(w, "#matchDialog .dialog-bar [data-close] svg"); // a real click lands on the icon, not the button
  assert.equal(d.hasAttribute("open"), false, "the top button closes it");
  await act(w, "fx-card");
  assert.equal(d.hasAttribute("open"), true);
  // jsdom has no layout, so give the dialog a box and click outside it.
  d.getBoundingClientRect = () => ({ left: 100, right: 500, top: 100, bottom: 400, width: 400, height: 300 });
  d.dispatchEvent(new w.MouseEvent("click", { bubbles: true, clientX: 10, clientY: 10 }));
  assert.equal(d.hasAttribute("open"), false, "a click on the backdrop closes it");
  await act(w, "fx-card");
  d.dispatchEvent(new w.MouseEvent("click", { bubbles: true, clientX: 200, clientY: 200 }));
  assert.equal(d.hasAttribute("open"), true, "a click inside the dialog leaves it open");
});

test("chart and bracket SVG never reuse a class name the rest of the stylesheet already styles", async () => {
  const w = await load(withTeams(8));
  await click(w, '.tab[data-view="comps"]');
  await newLeague(w, { kind: "major", name: "Class Check" });
  await act(w, "comp-all");
  // These names style scorebook boxes, page grids, flex rows, layout splits and fixture results.
  // On an SVG shape they would override its own size and position.
  const taken = new Set(["box", "split", "grid", "bar", "res", "row", "list", "stat", "tag"]);
  const used = new Set();
  const scan = (root) => root.querySelectorAll("svg.chart *").forEach((el) => el.classList.forEach((c) => used.add(c)));
  scan($(w, "compRoot"));
  await act(w, "fx-card");
  scan($(w, "matchRoot"));
  assert.ok(used.has("tbox") || used.has("cbar"), "the charts were scanned");
  for (const c of used) assert.ok(!taken.has(c), `.${c} is already styled elsewhere`);
});
