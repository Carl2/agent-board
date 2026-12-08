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

  // ---- editing on your own branch
  await b.eval(`window.confirm = () => true; window.prompt = () => "docs/note.txt"`);
  const botCommit = (file, text, msg) => execFileSync("bash", ["-c", `cd "$GENERAL" && git -c user.email=b@b -c user.name=Bot checkout -q feature/x && printf %s ${JSON.stringify(text)} > ${file} && git add -A && git -c user.email=b@b -c user.name=Bot commit -qm ${JSON.stringify(msg)}`], { env: { ...process.env, GENERAL: process.env.GENERAL_CLONE } });
  await b.eval(`(() => { const s = document.getElementById("filesRef"); s.value = "feature/x"; s.dispatchEvent(new Event("change")); })()`);
  await b.waitFor(`!!document.querySelector('#filesTree [data-file="src/store.h"]')`, 10, "feature tree");
  await b.click('#filesTree [data-file="src/store.h"]');
  await b.waitFor(`document.querySelector("#filesEditor .cm-content")?.textContent.includes("virtual bool load") && !document.getElementById("filesEditBtn").classList.contains("hidden")`, 10, "the Edit button");
  check("a file on a branch offers Edit", true);
  await b.click("#filesEditBtn");
  check("Edit shows Save (disabled until something changes) and a commit message field", await b.eval(`!document.getElementById("filesSaveBtn").classList.contains("hidden") && document.getElementById("filesSaveBtn").disabled && !document.getElementById("filesMsg").classList.contains("hidden")`));
  await b.eval(`document.querySelector("#filesEditor .cm-content").focus(); document.execCommand("selectAll")`);
  const human1 = "#pragma once // human edit\nclass Store {\npublic:\n    virtual ~Store() = default;\n    virtual bool load(int *code, size_t max_len, int *out_len) = 0;\n    int size() const;\n};\n";
  await b.type(human1);
  await b.waitFor(`!document.getElementById("filesSaveBtn").disabled`, 5, "Save to become enabled");
  check("typing enables Save", true);
  await b.setText("#filesMsg", "Use size_t for max_len");
  await b.screenshot(`${SHOTS}/5_editing.png`);
  await b.click("#filesSaveBtn");
  await b.waitFor(`document.getElementById("filesRef").value === "user/1" && document.getElementById("filesUserBar").textContent.includes("Your branch user/1")`, 20, "the branch bar");
  check("the first save starts your branch from the viewed branch and switches to it", await b.eval(`document.getElementById("filesUserBar").textContent.includes("based on feature/x") && document.getElementById("filesUserBar").textContent.includes("1 ahead, 0 behind")`));
  check("the edit is what the branch now shows", await b.eval(`document.querySelector("#filesEditor .cm-content").textContent.includes("size_t max_len")`));
  check("it is a commit with your message in the General's clone", execFileSync("git", ["-C", process.env.GENERAL_CLONE, "log", "-1", "--format=%s", "user/1"], { encoding: "utf8" }).trim() === "Use size_t for max_len");
  check("the merge button names the target", await b.eval(`document.querySelector('#filesUserBar [data-user="merge"]')?.textContent.includes("Merge into feature/x")`));
  await b.screenshot(`${SHOTS}/6_branch.png`);

  // a bot merges into the same lines of the feature branch
  botCommit("src/store.h", "#pragma once // bot edit\nclass Store {\npublic:\n    virtual ~Store() = default;\n    virtual bool load(int *code, int max_len, int *out_len) = 0;\n    int size() const;\n};\n", "Merge T1 (by homer)");
  await b.waitFor(`document.querySelector('#filesUserBar [data-user="update"]')`, 20, "the update button (the bar polls)");
  check("when a bot moves the feature branch on, the bar offers Update and shows it is behind", await b.eval(`document.getElementById("filesUserBar").textContent.includes("1 behind") && !document.querySelector('#filesUserBar [data-user="merge"]')`));
  await b.click('#filesUserBar [data-user="update"]');
  await b.waitFor(`document.querySelector('#filesUserBar [data-user="resolve"]')`, 30, "the conflict");
  check("an update that clashes shows which file conflicts", await b.eval(`document.querySelector('#filesUserBar [data-user="resolve"]').dataset.path === "src/store.h"`));
  await b.screenshot(`${SHOTS}/7_conflict_bar.png`);
  await b.click('#filesUserBar [data-user="resolve"]');
  await b.waitFor(`document.querySelector("#filesEditor .cm-content")?.textContent.includes("<<<<<<<")`, 10, "the conflict markers in the editor");
  check("the conflicting file opens editable with its markers", await b.eval(`document.getElementById("filesSaveBtn").textContent === "Mark resolved"`));
  await b.click("#filesSaveBtn");
  await b.waitFor(`document.getElementById("filesToast").textContent.includes("markers")`, 10, "the refusal");
  check("marking it resolved with markers left in is refused with an explanation", true);
  await b.eval(`document.querySelector("#filesEditor .cm-content").focus(); document.execCommand("selectAll")`);
  await b.type("#pragma once // human and bot\nclass Store {\npublic:\n    virtual ~Store() = default;\n    virtual bool load(int *code, size_t max_len, int *out_len) = 0;\n    int size() const;\n};\n");
  await b.screenshot(`${SHOTS}/8_resolving.png`);
  await b.click("#filesSaveBtn");
  await b.waitFor(`document.getElementById("filesToast").textContent.includes("All conflicts resolved")`, 10, "the resolution");
  await b.waitFor(`document.querySelector('#filesUserBar [data-user="finish"]')?.className.includes("emerald")`, 10, "Finish update to light up");
  await b.click('#filesUserBar [data-user="finish"]');
  await b.waitFor(`document.querySelector('#filesUserBar [data-user="merge"]')`, 20, "the merge button after the update");
  check("finishing the update brings the branch level with the feature branch", await b.eval(`document.getElementById("filesUserBar").textContent.includes("0 behind")`));
  check("and the resolution is committed", execFileSync("git", ["-C", process.env.GENERAL_CLONE, "show", "user/1:src/store.h"], { encoding: "utf8" }).includes("human and bot"));

  // a new file, then merge
  await b.click("#filesNewBtn");
  await b.waitFor(`document.getElementById("filesPath").textContent.includes("docs/note.txt") && !document.getElementById("filesSaveBtn").classList.contains("hidden")`, 10, "the new-file editor");
  await b.type("notes from the human\n");
  await b.click("#filesSaveBtn");
  await b.waitFor(`document.getElementById("filesToast").textContent.includes("Saved on user/1")`, 20, "the new file to be saved");
  check("a new file can be created and saved on the branch", execFileSync("git", ["-C", process.env.GENERAL_CLONE, "show", "user/1:docs/note.txt"], { encoding: "utf8" }).includes("notes from the human"));
  await b.click('#filesUserBar [data-user="merge"]');
  await b.waitFor(`document.getElementById("filesUserBar").textContent.includes("Waiting for the General")`, 20, "the waiting state");
  check("Merge asks the General and the bar says it is waiting", true);
  const merged = board(["merge-user"]);
  check("the General's tool merges it into the feature branch", merged.includes("merged U1"), merged);
  await b.waitFor(`document.getElementById("filesUserBar").textContent.includes("was merged into feature/x")`, 20, "the merged notice");
  check("the bar then says it was merged", true);
  check("the feature branch has the human's work", execFileSync("git", ["-C", process.env.GENERAL_CLONE, "show", "feature/x:docs/note.txt"], { encoding: "utf8" }).includes("notes from the human"));
  await b.screenshot(`${SHOTS}/9_merged.png`);

  // ---- delete branch
  await b.eval(`window.confirm = () => true; (() => { const s = document.getElementById("filesRef"); s.value = "origin/main"; s.dispatchEvent(new Event("change")); })()`);
  await b.waitFor(`document.getElementById("filesRef").value === "origin/main"`, 10, "origin/main");
  check("Delete branch is disabled for origin/* refs", await b.eval(`document.getElementById("filesDelBranch").disabled`));
  execFileSync("git", ["-C", process.env.GENERAL_CLONE, "branch", "stale/x", "feature/x"]);
  await b.click("#filesReload");
  await b.waitFor(`[...document.querySelectorAll("#filesRef option")].some((o) => o.value === "stale/x")`, 20, "stale/x in the picker");
  await b.eval(`(() => { const s = document.getElementById("filesRef"); s.value = "stale/x"; s.dispatchEvent(new Event("change")); })()`);
  await b.waitFor(`!document.getElementById("filesDelBranch").disabled`, 10, "the button to enable");
  await b.click("#filesDelBranch");
  await b.waitFor(`document.getElementById("filesRef").value === "feature/x" && ![...document.querySelectorAll("#filesRef option")].some((o) => o.value === "stale/x")`, 20, "the picker to refresh");
  check("Delete branch removes the branch and falls back to the feature branch", execFileSync("git", ["-C", process.env.GENERAL_CLONE, "branch", "--list", "stale/x"], { encoding: "utf8" }).trim() === "");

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
