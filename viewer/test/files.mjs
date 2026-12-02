// Browser test for the Files tab: tree, colouring, branches, search, jump to definition, history, line comments, chat chip.
// Run through viewer/test/run-files-test.sh (throwaway NATS, a fixture repo, the operations service and a web server).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { Browser, sleep } from "./cdp.mjs";

const { WS_URL: WS, PAGE_URL: PAGE, NATS_URL, BOARD } = process.env;
const SHOTS = process.env.SHOTS || "/tmp/opencode/filestest";
mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log((ok ? "PASS  " : "FAIL  ") + name + (!ok && detail ? "   " + detail : ""));
};
const board = (args) => {
  try {
    return execFileSync(BOARD, args, { encoding: "utf8", env: { ...process.env, NATS_URL, BOARD_NS: "t", BOARD_PROJECT: "t", BOARD_AGENT: "general" }, stdio: ["pipe", "pipe", "pipe"] });
  } catch (e) {
    return (e.stdout ?? "") + (e.stderr ?? "");
  }
};

const b = await Browser.launch({ port: 9445 });
const textRect = (needle, nth = 0) =>
  b.eval(`(() => { const root = document.querySelector('#filesEditor .cm-content'); const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n, k = 0;
    while ((n = w.nextNode())) { const i = n.data.indexOf(${JSON.stringify(needle)}); if (i >= 0) { if (k++ < ${nth}) continue; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + ${needle.length}); const q = r.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; } } return null; })()`);
const gutterRect = (line) =>
  b.eval(`(() => { const e = [...document.querySelectorAll('#filesEditor .cm-lineNumbers .cm-gutterElement')].find((g) => g.textContent.trim() === "${line}"); if (!e) return null; const q = e.getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; })()`);
const treeHas = (name) => b.eval(`!!document.querySelector('#filesTree [data-file$="${name}"], #filesTree [data-dir$="${name}"]')`);

try {
  await b.goto(PAGE, `localStorage.setItem("agentboard.viewer.settings", JSON.stringify({ url: "${WS}" }))`);
  await b.waitFor(`document.getElementById("projectPill").textContent.includes("t")`, 30, "the project");
  await b.click("#tabFiles");
  await b.waitFor(`document.querySelectorAll("#filesRef option").length > 2`, 20, "the branch list");

  // ---- branches
  const options = await b.eval(`[...document.querySelectorAll("#filesRef option")].map((o) => o.value)`);
  check("the branch picker lists the run's branches and the repo's", options.includes("feature/x") && options.includes("bot/homer/T1") && options.includes("origin/main"), JSON.stringify(options));
  check("it starts on the run's feature branch", (await b.eval(`document.getElementById("filesRef").value`)) === "feature/x");
  check("the commit it is looking at is shown", /at [0-9a-f]{7,}/.test(await b.eval(`document.getElementById("filesCommit").textContent`)));

  // ---- tree and file
  await b.waitFor(`!!document.querySelector('#filesTree [data-dir="src"]')`, 10, "the src folder");
  check("the tree lists folders first", await b.eval(`document.querySelector("#filesTree > div").dataset.dir === "src"`));
  await b.click('#filesTree [data-dir="src"]');
  await b.waitFor(`!!document.querySelector('#filesTree [data-file="src/store.h"]')`, 10, "src/store.h");
  check("a folder opens when clicked", await treeHas("src/web.cpp"));
  await b.click('#filesTree [data-file="src/store.h"]');
  await b.waitFor(`document.querySelector("#filesEditor .cm-content")?.textContent.includes("virtual bool load")`, 10, "the file");
  check("a file opens in the editor", true);
  check("the code is syntax coloured", (await b.eval(`new Set([...document.querySelectorAll("#filesEditor .cm-line span[class]")].map((s) => getComputedStyle(s).color)).size`)) >= 3);
  check("the file is read-only", await b.eval(`document.querySelector("#filesEditor .cm-content").getAttribute("aria-readonly") === "true"`));
  check("it has line numbers", !!(await gutterRect(5)));
  await b.screenshot(`${SHOTS}/1_file.png`);

  // ---- another branch
  await b.eval(`(() => { const s = document.getElementById("filesRef"); s.value = "origin/main"; s.dispatchEvent(new Event("change")); })()`);
  await b.waitFor(`document.getElementById("filesCommit").textContent.length > 3 && !document.querySelector('#filesTree [data-file="src/web.cpp"]')`, 10, "the tree of origin/main");
  check("another branch shows its own tree (web.cpp is only on the feature branch)", !(await treeHas("src/web.cpp")) && (await treeHas("src/store.h")));
  check("and the open file stays open on it", await b.eval(`document.getElementById("filesPath").textContent.includes("src/store.h")`));
  await b.eval(`(() => { const s = document.getElementById("filesRef"); s.value = "feature/x"; s.dispatchEvent(new Event("change")); })()`);
  await b.waitFor(`!!document.querySelector('#filesTree [data-file="src/web.cpp"]')`, 10, "the feature tree again");

  // ---- search
  await b.setText("#filesQuery", "web");
  await b.waitFor(`!document.getElementById("filesResults").classList.contains("hidden") && document.getElementById("filesResults").textContent.includes("src/web.cpp")`, 10, "the file-name results");
  check("searching by file name finds the file", true);
  await b.eval(`document.getElementById("filesMode").value = "text"; document.getElementById("filesMode").dispatchEvent(new Event("change"))`);
  await b.setText("#filesQuery", "load(");
  await b.eval(`document.getElementById("filesQuery").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }))`);
  await b.waitFor(`document.querySelectorAll('#filesResults [data-jump]').length >= 3`, 10, "the text results");
  check("searching text finds every place", await b.eval(`document.getElementById("filesResults").textContent.includes("src/store.cpp") && document.getElementById("filesResults").textContent.includes("src/store.h")`));
  await b.screenshot(`${SHOTS}/2_search.png`);
  await b.eval(`[...document.querySelectorAll('#filesResults [data-jump][data-line]')].find((e) => e.textContent.includes("Store::load")).click()`);
  await b.waitFor(`document.getElementById("filesPath").textContent.includes("src/store.cpp")`, 10, "store.cpp");
  await b.waitFor(`document.getElementById("filesCommentBtn").textContent.includes("line 8")`, 10, "the jump to line 8");
  check("a result opens the file at that line", true);
  await b.click("#filesResults [data-clear]");
  check("clearing the search brings the tree back", await b.eval(`!document.getElementById("filesTree").classList.contains("hidden")`));

  // ---- jump to definition: double-click on a word
  const at = await textRect("load", 0);
  await b.mouse(at.x, at.y, 2);
  await b.waitFor(`!document.getElementById("filesSide").classList.contains("hidden") && document.querySelectorAll("#filesSide [data-jump]").length >= 3`, 10, "the definitions list");
  const defs = await b.eval(`[...document.querySelectorAll("#filesSide [data-jump]")].map((e) => (e.querySelector("span.bg-emerald-500\\\\/20") ? "D " : "  ") + e.dataset.jump + ":" + e.dataset.line)`);
  check("double-click on a name lists where it is defined, definitions first", defs[0].startsWith("D ") && defs.filter((d) => d.startsWith("D ")).length >= 3 && !defs.find((d) => d.includes("store.cpp:9"))?.startsWith("D "), JSON.stringify(defs));
  await b.screenshot(`${SHOTS}/3_definitions.png`);
  await b.eval(`document.querySelector('#filesSide [data-jump="src/store.h"]').click()`);
  await b.waitFor(`document.getElementById("filesPath").textContent.includes("src/store.h") && document.getElementById("filesCommentBtn").textContent.includes("line 5")`, 10, "the jump to the base method");
  check("clicking a definition opens it (the base method in the header)", true);

  // ---- history
  await b.click("#filesHistoryBtn");
  await b.waitFor(`document.querySelectorAll("#filesSide [data-sha]").length >= 1`, 10, "the history");
  await b.eval(`document.querySelector("#filesSide [data-sha]").click()`);
  await b.waitFor(`document.querySelector("#filesSide [data-diff]").textContent.includes("virtual bool load")`, 10, "the diff");
  check("the file's history lists commits and shows what each changed", true);

  // ---- comment on a line
  await b.mouse((await gutterRect(5)).x, (await gutterRect(5)).y);
  await b.waitFor(`document.getElementById("filesCommentBtn").textContent.includes("line 5")`, 5, "line 5 selected");
  await b.click("#filesCommentBtn");
  check("clicking a line number then Comment opens the box for that line", await b.eval(`!document.getElementById("filesComment").classList.contains("hidden") && document.getElementById("filesCommentTitle").textContent.includes("line 5") && document.getElementById("filesCommentCode").textContent.includes("virtual bool load")`));
  await b.screenshot(`${SHOTS}/4_comment.png`);
  await b.setText("#filesCommentText", "Why is max_len an int and not size_t?");
  await b.click("#filesCommentSend");
  await sleep(1500);
  const hist = board(["history"]);
  check("the comment reaches the General with the file, line, branch and commit", /\[about file 'src\/store\.h' line 5, branch feature\/x at commit [0-9a-f]{7,}\]/.test(hist) && hist.includes("size_t"), hist.slice(-400));
  check("and the code it is about is quoted for the General", hist.includes("| ") && hist.includes("virtual bool load"));
  check("the comment box closes", await b.eval(`document.getElementById("filesComment").classList.contains("hidden")`));

  // ---- the General can read the same code
  const shown = board(["file", "src/store.h", "--lines", "4-6"]);
  check("`board file` prints numbered lines from the feature branch", /feature\/x at [0-9a-f]{7,}, lines 4-6 of 8/.test(shown) && /\n\s+5\s+virtual bool load/.test(shown), shown);
  check("`board file --ref` reads another branch", board(["file", "src/web.cpp", "--ref", "origin/main"]).includes("does not exist") && board(["file", "README.md", "--ref", "main"]).includes("# Demo"));
  check("`board file` refuses paths that leave the repo", board(["file", "../../etc/passwd"]).includes("bad path"));

  // ---- the chip in the chat opens the code
  await b.click("#tabChat");
  await b.waitFor(`!!document.querySelector("#chatLog [data-open-file]")`, 10, "the file chip in the chat");
  await b.click("#chatLog [data-open-file]");
  await b.waitFor(`!document.getElementById("viewFiles").classList.contains("hidden") && document.getElementById("filesPath").textContent.includes("src/store.h")`, 10, "the Files tab to open from the chip");
  check("a file chip in the chat opens the code where the comment was made", await b.eval(`document.getElementById("filesCommentBtn").textContent.includes("line 5")`));

  // ---- binary file and the rest of the page
  await b.eval(`document.querySelector('#filesTree [data-file="blob.bin"]').click()`);
  await b.waitFor(`document.getElementById("filesNote").textContent.includes("binary")`, 10, "the binary note");
  check("a binary file is not dumped on the screen", true);
  for (const [tab, sel] of [["tabBoard", "#graph"], ["tabBranches", "#branchCanvas"], ["tabProject", "#projectList"], ["tabChat", "#chatLog"], ["tabFiles", "#filesTree"]]) {
    await b.click("#" + tab);
    await sleep(400);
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
