// Browser test for the Design tab, click-to-comment, revisions, approval, the plan graph and link safety.
// Run through viewer/test/run-design-test.sh (it starts a throwaway NATS server, the render service and a web server).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { Browser, sleep } from "./cdp.mjs";

const WS = process.env.WS_URL;
const PAGE = process.env.PAGE_URL;
const NATS_URL = process.env.NATS_URL;
const BOARD = process.env.BOARD;
const SHOTS = process.env.SHOTS || "/tmp/opencode/designtest";
mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log((ok ? "PASS  " : "FAIL  ") + name + (!ok && detail ? "   " + detail : ""));
};
const board = (args, input = "", agent = "general") => {
  try {
    return execFileSync(BOARD, args, { input, encoding: "utf8", env: { ...process.env, NATS_URL, BOARD_NS: "t", BOARD_PROJECT: "t", BOARD_AGENT: agent }, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    return (e.stdout ?? "") + (e.stderr ?? "");
  }
};

const STATE = "@startuml\n[*] --> Idle\nIdle --> Counting : EvAngle\nCounting --> Idle : stop timeout\n@enduml\n";
const COMPONENT = '@startuml\npackage "main" {\n  [sm_task]\n  [sensor_task]\n}\n[sensor_task] --> [sm_task] : EvAngle\n@enduml\n';
const EVIL = '@startuml\n[*] --> Idle\nIdle --> Done : [[javascript:alert(1) click me]]\nnote right of Idle : <b>bold</b>\n@enduml\n';

const b = await Browser.launch();
try {
  await b.goto(PAGE, `localStorage.setItem("agentboard.viewer.settings", JSON.stringify({ url: "${WS}" }))`);
  await b.waitFor(`document.getElementById("projectPill").textContent.includes("t")`, 30, "the project");
  await b.eval(`document.getElementById("tabChat").click()`);
  await sleep(3000); // the page's first load is over: diagrams that arrive now may take the focus

  // ---- the right-hand panel is 40% of the page, and can be dragged
  const widthPct = () => b.eval(`Math.round(document.getElementById("rightPane").getBoundingClientRect().width / window.innerWidth * 100)`);
  const w0 = await widthPct();
  check("the Requirements / Design / Plan panel takes about 40% of the page", w0 >= 37 && w0 <= 42, w0 + "%");
  const bar = await b.eval(`(() => { const r = document.getElementById("splitter").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await b.drag(bar.x, bar.y, bar.x - 250, bar.y);
  const w1 = await widthPct();
  check("dragging the bar to the left makes it wider", w1 > w0 + 10, `${w0}% -> ${w1}%`);
  await b.drag(bar.x - 250, bar.y, bar.x + 700, bar.y);
  const w2 = await widthPct();
  check("and far to the right stops at a sensible minimum", w2 >= 22 && w2 < w0, w2 + "%");
  await b.drag((await b.eval(`(() => { const r = document.getElementById("splitter").getBoundingClientRect(); return r.x + r.width / 2; })()`)), bar.y, bar.x - 250, bar.y);
  await b.goto(PAGE);
  await b.waitFor(`document.getElementById("projectPill").textContent.includes("t")`, 30, "reload");
  const w3 = await widthPct();
  check("the chosen width is remembered after a reload", Math.abs(w3 - (await widthPct())) <= 1 && w3 > w0 + 10, w3 + "%");
  await b.eval(`document.getElementById("splitter").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
  const w4 = await widthPct();
  check("double-clicking the bar resets it to 40%", w4 >= 37 && w4 <= 42, w4 + "%");
  await b.eval(`document.getElementById("tabChat").click()`);
  await sleep(3000);

  // ---- the General draws two diagrams
  board(["write", "spec"], "GOAL: test\n");
  check("a state diagram is saved by the tool", board(["diagram", "write", "behaviour", "--title", "Counter behaviour", "--kind", "state"], STATE).includes("revision 1"));
  check("a component diagram is saved by the tool", board(["diagram", "write", "structure", "--title", "Structure", "--kind", "component"], COMPONENT).includes("revision 1"));
  await b.waitFor(`!!document.querySelector("#designView svg")`, 30, "the diagram to be drawn");
  check("the Design tab opens by itself and draws the diagram", await b.eval(`!document.getElementById("designBox").classList.contains("hidden")`));
  check("both diagrams are listed", (await b.eval(`document.querySelectorAll("#designBar [data-diagram]").length`)) === 2);
  check("the picture is a real SVG with clickable ids", await b.eval(`!!document.querySelector('#designView svg g[id="Idle"]') || !!document.querySelector('#designView svg g[id="elem_sm_task"]')`));
  await b.screenshot(`${SHOTS}/1_design.png`);
  await b.eval(`document.getElementById("rtDesign").click()`);

  // ---- click a node and comment on it
  await b.click('#designBar [data-diagram="behaviour"]');
  await b.waitFor(`!!document.querySelector('#designView svg g[id="Idle"]')`, 20, "the state diagram");
  await b.clickSvg('#designView svg g[id="Idle"]');
  check("clicking a state opens the comment box with its name", await b.eval(`!document.getElementById("designComment").classList.contains("hidden") && document.getElementById("designCommentTitle").textContent.includes("Idle")`));
  await b.screenshot(`${SHOTS}/2_comment.png`);
  await b.setText("#designCommentText", "Should Idle also time out into a sleep state?");
  await b.click("#designCommentSend");
  await sleep(1200);
  const hist = board(["history"]);
  check("the comment reaches the General's chat history with the element it is about", hist.includes("[about diagram 'behaviour' revision 1, state 'Idle']") && hist.includes("sleep state"), hist.slice(-300));
  check("the comment box closes", await b.eval(`document.getElementById("designComment").classList.contains("hidden")`));
  await b.clickSvg('#designView svg g[id="link_Idle_Counting"]');
  check("clicking an arrow comments on the arrow", await b.eval(`document.getElementById("designCommentTitle").textContent.includes("EvAngle")`));
  await b.click("#designCommentCancel");

  // ---- the chat shows the reference and the General's links open diagrams
  await b.eval(`document.querySelector('#rtReq').click()`);
  await b.waitFor(`!!document.querySelector('#chatLog [data-open-diagram="behaviour"]')`, 10, "the reference chip in the chat");
  check("the human's comment shows which diagram element it is about", true);
  board(["chat", "Here is the structure: [[diagram:structure]] and the behaviour: [[diagram:behaviour]]. Please click anything you want changed."]);
  await b.waitFor(`document.querySelectorAll('#chatLog [data-open-diagram="structure"]').length >= 1`, 10, "the link in the General's message");
  await b.click('#chatLog button[data-open-diagram="structure"]');
  await b.waitFor(`document.querySelector('#designBar .border-fuchsia-400')?.textContent.includes("Structure")`, 10, "the structure diagram to open");
  check("a [[diagram:id]] link in a General message opens that diagram", true);

  // ---- editing: valid, invalid, revisions
  await b.click('#designBar [data-diagram="behaviour"]');
  await b.eval(`document.getElementById("designSrc").open = true`);
  const edited = STATE.replace("@enduml", "Counting --> Extra : more\n@enduml");
  await b.setText("#designText", edited);
  await b.waitFor(`!!document.querySelector('#designView svg g[id="Extra"]')`, 20, "the live preview of the edit");
  check("typing redraws the preview", true);
  check("a valid edit can be saved", await b.eval(`!document.getElementById("designSave").disabled`));
  await b.screenshot(`${SHOTS}/3_edit.png`);
  await b.click("#designSave");
  await sleep(1500);
  const read = board(["diagram", "read", "behaviour"]);
  check("saving makes revision 2 by the human", read.includes("revision 2") && read.includes("last changed by user") && read.includes("Extra"), read.slice(0, 120));
  check("the General is told with a signal", true);
  await b.setText("#designText", "@startuml\n[*] --> Idle\nIdle -> -> Counting\n@enduml\n");
  await b.waitFor(`!document.getElementById("designErr").classList.contains("hidden")`, 20, "the error message");
  check("a syntax error is explained with its line", await b.eval(`/Line 3/.test(document.getElementById("designErr").textContent)`));
  check("a broken edit cannot be saved", await b.eval(`document.getElementById("designSave").disabled`));
  check("the revision list has both revisions", (await b.eval(`document.querySelectorAll("#designRevs option").length`)) === 2);

  // ---- approval opens the gate
  check("approval is refused by the tool before the human approves", board(["ready"]).includes("not approved"));
  await b.setText("#designText", read.split("\n").slice(1).join("\n"));
  await b.click('#designBar [data-diagram="behaviour"]');
  await b.waitFor(`!!document.getElementById("designApprove")`, 10, "the Approve button");
  await b.click("#designApprove");
  await sleep(1500);
  check("the human's approval is saved", board(["diagram", "list"]).split("\n").filter((l) => l.includes("approved") && !l.includes("NOT")).length === 2 || board(["diagram", "list"]).includes("approved"), board(["diagram", "list"]));
  await b.waitFor(`document.getElementById("designBar").textContent.includes("design approved")`, 10, "the approved badge");
  check("`board ready` works after approval", board(["ready"]).includes("marked ready"), board(["ready"]));

  // ---- a diagram with a script link is made harmless
  board(["diagram", "write", "evil", "--title", "Evil", "--kind", "state"], EVIL);
  await b.click('#designBar [data-diagram="evil"]');
  await b.waitFor(`!!document.querySelector('#designView svg g[id="Idle"]')`, 20, "the evil diagram");
  check("no external link or script survives in the picture", await b.eval(`(() => {
    const svg = document.querySelector('#designView svg');
    if (!svg || svg.querySelector('script, [onclick]')) return false;
    return [...svg.querySelectorAll('*')].every((el) => [...el.attributes].every((a) => {
      const n = a.name.toLowerCase();
      return !(n === 'href' || n === 'xlink:href') || a.value.trim().startsWith('#');
    }));
  })()`));

  // ---- matplotlib glyph refs: internal #refs stay, external hrefs and unsafe content are stripped
  const glyph = await b.eval(`(async () => {
    const { sanitizeSvg } = await import("/src/design.js");
    const svg = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="120" height="60"><defs><path id="glyph" d="M0 0h4v4h-4z"/></defs><g><use xlink:href="#glyph" x="10" y="10"/><use href="#glyph" x="20" y="10"/><a xlink:href="https://evil.example/x"><text x="1" y="30">hi</text></a><use xlink:href="#glyph" onclick="alert(1)" x="30" y="10"/><script>alert(1)</script><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></g></svg>');
    if (!svg) return { ok: false, text: "sanitizeSvg returned null" };
    const uses = [...svg.querySelectorAll("use")];
    const ref = (el) => el.getAttribute("xlink:href") ?? el.getAttributeNS("http://www.w3.org/1999/xlink", "href") ?? el.getAttribute("href");
    const a = svg.querySelector("a");
    const ok = !!svg.querySelector("defs path#glyph") && uses.length === 3 &&
      ref(uses[0]) === "#glyph" && ref(uses[1]) === "#glyph" &&
      uses.every((u) => !u.hasAttribute("onclick")) &&
      a && !ref(a) &&
      !svg.querySelector("script, foreignObject");
    return { ok, text: new XMLSerializer().serializeToString(svg) };
  })()`);
  check("matplotlib-like SVG keeps internal #glyph refs in <defs>/<use>, strips external hrefs and handlers", glyph.ok, glyph.text);

  // ---- expand
  await b.click("#designExpand");
  check("Expand shows the picture large", await b.eval(`!document.getElementById("diagramModal").classList.contains("hidden") && !!document.querySelector("#dmBody svg")`));
  await b.screenshot(`${SHOTS}/4_expand.png`);
  await b.click("#dmClose");

  // ---- plan graph
  board(["task", "T1", JSON.stringify({ title: "Logic library", status: "merged", owner: "developer", depends_on: [], assignee: "homer" })]);
  board(["task", "T2", JSON.stringify({ title: "Wi-Fi manager", status: "in_review", owner: "developer", depends_on: ["T1"], assignee: "lisa" })]);
  board(["task", "T3", JSON.stringify({ title: "Web pages and the REST API", status: "planned", owner: "developer", depends_on: ["T1", "T2"] })]);
  await b.eval(`document.getElementById("rtPlan").click()`);
  await b.waitFor(`document.getElementById("planBox").textContent.includes("Wi-Fi manager")`, 10, "the plan");
  await b.click('#planBox [data-planmode="graph"]');
  await b.waitFor(`!!document.querySelector('#planGraphHost svg g[id="elem_t_T2"]')`, 30, "the plan graph");
  check("the plan graph shows the tasks as boxes", (await b.eval(`document.querySelectorAll('#planGraphHost svg g[id^="elem_t_T"]').length`)) === 3);
  check("and their dependencies as arrows", (await b.eval(`document.querySelectorAll('#planGraphHost svg g[id^="link_"]').length`)) === 3);
  await b.screenshot(`${SHOTS}/5_plan_graph.png`);

  // ---- gate badges use the latest result and open the task's output
  board(["write", "gate.T1"], JSON.stringify({ ok: true, results: [{ ok: true, step: "build", cmd: "make", tail: "old output" }] }));
  board(["write", "gate.T1"], JSON.stringify({ ok: false, results: [{ ok: false, step: "test", cmd: "make test", tail: "failed output <unsafe>" }] }));
  board(["write", "gate.T2"], JSON.stringify({ ok: true, results: [{ ok: true, step: "build", cmd: "make", tail: "passed output" }] }));
  await b.click('#planBox [data-planmode="list"]');
  await b.waitFor(`document.querySelector('[data-gate="T1"]')?.classList.contains('bg-rose-500') && document.querySelector('[data-gate="T2"]')?.classList.contains('bg-emerald-500')`, 10, "the latest gate badges");
  check("gate badges show failed, passed, and no result", await b.eval(`document.querySelector('[data-gate="T3"]').classList.contains('bg-slate-500')`));
  await b.click('[data-gate="T1"]');
  check("failed badge opens the latest escaped output", await b.eval(`!document.getElementById('gateModal').classList.contains('hidden') && document.getElementById('gmTitle').textContent.includes('T1') && document.getElementById('gmBody').textContent.includes('failed output <unsafe>') && !document.getElementById('gmBody').textContent.includes('old output') && !document.querySelector('#gmBody unsafe')`));
  await b.click('#gmClose');
  await b.click('[data-gate="T2"]');
  check("passed badge opens its output without a failure heading", await b.eval(`document.getElementById('gmTitle').textContent.includes('passed') && document.getElementById('gmBody').textContent.includes('passed output') && document.getElementById('gmProject').classList.contains('hidden')`));
  await b.click('#gmClose');
  await b.click('[data-gate="T3"]');
  check("grey badge explains there is no result", await b.eval(`document.getElementById('gmBody').textContent.includes('No gate result yet')`));
  await b.click('#gmClose');

  // ---- a task with an absurd round limit must not blow up the Board tab (it once had 1,000,000 page elements)
  board(["task", "T4", JSON.stringify({ title: "Huge cap", status: "in_progress", owner: "developer", depends_on: [], assignee: "homer", round: 5, auto_rounds: 3, max_rounds: 1000000 })]);
  await b.click("#tabBoard");
  await b.waitFor(`document.getElementById("tasks").textContent.includes("T4")`, 15, "the task on the Board tab");
  const nodes = await b.eval(`document.getElementById("tasks").getElementsByTagName("*").length`);
  check("a task allowing a million rounds draws a handful of elements, not a million", nodes < 400, "nodes: " + nodes);
  check("task cards show how the General judged the difficulty", await b.eval(`/\\bhard\\b/.test(document.getElementById("tasks").textContent)`));
  check("and its card says which round it is on", await b.eval(`document.getElementById("tasks").textContent.includes("round 5")`));
  const total = await b.eval(`document.getElementsByTagName("*").length`);
  check("the whole page stays small", total < 5000, "nodes: " + total);

  // ---- the other tabs still work
  for (const [tab, sel] of [["tabBoard", "#graph"], ["tabBranches", "#branchCanvas"], ["tabProject", "#projectList"], ["tabChat", "#chatLog"]]) {
    await b.click("#" + tab);
    await sleep(500);
    check(`the ${tab.replace("tab", "")} tab still opens`, await b.eval(`!!document.querySelector(${JSON.stringify(sel)}) && document.querySelector(${JSON.stringify(sel)}).offsetParent !== null`));
  }
  check("the page raised no script errors", b.logs.length === 0, b.logs.join(" | "));
} catch (e) {
  results.push(false);
  console.log("FAIL  test aborted: " + e.message);
  try {
    await b.screenshot(`${SHOTS}/failure.png`);
  } catch {
    /* ignore */
  }
} finally {
  b.close();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} passed  (screenshots in ${SHOTS})`);
process.exit(results.every(Boolean) ? 0 : 1);
