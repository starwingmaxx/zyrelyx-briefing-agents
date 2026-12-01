"use strict";

const byId = id => document.getElementById(id);
const topicField = byId("topic");
const modelField = byId("model");
const keyField = byId("key");
const storageKey = "briefing-agents.gemini-key";
const log = [];
let active = false;
let markdownToCopy = "";
let modeChanged = false;
let proxyReady = false;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const stages = agentNames.map(name => {
  const row = element("li");
  const status = element("span", "Pending");
  row.append(element("strong", name), status);
  byId("stages").append(row);
  return { row, status };
});

function stageState(index, state, timing) {
  const { row, status } = stages[index];
  row.dataset.state = state;
  status.textContent = timing == null ? state : `${state} · ${(timing / 1000).toFixed(2)} s`;
}

function setMode(label) {
  modeChanged = true;
  byId("mode").textContent = label;
}

function showAvailableMode() {
  byId("mode").textContent = proxyReady ? "Proxy" : keyField.value.trim() ? "BYOK" : "Demo available";
}

try {
  keyField.value = localStorage.getItem(storageKey) ?? "";
} catch {
  byId("key-note").textContent = "Local browser storage is unavailable. Re-enter your key after reloading. BYOK sends it directly to Google.";
}

const proxyProbe = probeProxy().then(available => {
  proxyReady = available;
  if (!modeChanged) showAvailableMode();
  if (!available && !active && !keyField.value) byId("key-settings").open = true;
});

keyField.addEventListener("input", () => {
  const value = keyField.value.trim();
  try {
    if (value) localStorage.setItem(storageKey, value);
    else localStorage.removeItem(storageKey);
  } catch {
    byId("key-note").textContent = "Local browser storage is unavailable. Re-enter your key after reloading. BYOK sends it directly to Google.";
  }
  showAvailableMode();
});

function addLog(message) {
  const timestamp = new Date().toISOString();
  const row = element("li");
  const time = element("time", timestamp.slice(11, 23) + "Z");
  time.dateTime = timestamp;
  row.append(time, document.createTextNode(" " + message));
  const list = byId("run-log");
  list.append(row);
  list.scrollTop = list.scrollHeight;
  log.push({ timestamp, message });
  byId("download").disabled = false;
}

async function stage(index, task, summary) {
  const name = agentNames[index];
  const start = performance.now();
  stageState(index, "Running");
  byId("run-status").textContent = `${name} is running…`;
  addLog(`${name} · started.`);
  try {
    const result = await task();
    const duration = performance.now() - start;
    stageState(index, "Complete", duration);
    byId("progress").value = index + 1;
    addLog(`${name} · ${summary(result)} (${(duration / 1000).toFixed(2)} s).`);
    return result;
  } catch (error) {
    stageState(index, "Failed", performance.now() - start);
    throw new Error(`${name} failed. ${error.message}`);
  }
}

async function readSample() {
  if (location.protocol === "file:") return JSON.parse(byId("offline-sample").textContent);
  const response = await fetch("sample-briefing.json");
  if (!response.ok) throw new Error("Could not load sample-briefing.json.");
  return response.json();
}

async function replay(output) {
  await new Promise(resolve => setTimeout(resolve, 320));
  return output;
}

function countVerified(report) {
  return report.filter(row => row.verdict === "VERIFIED").length;
}

function appendInline(parent, text, offset, reportByOffset) {
  const pattern = /\[(\d+)\]|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    parent.append(document.createTextNode(text.slice(cursor, match.index)));
    if (match[1]) {
      const citation = reportByOffset.get(offset + match.index);
      const link = element("a", match[0], "citation");
      if (citation) {
        link.href = `#citation-${citation.id}`;
        if (citation.verdict === "FLAGGED") link.classList.add("flagged");
        link.setAttribute("aria-label", `Citation ${match[1]}, ${citation.verdict.toLowerCase()}`);
      }
      parent.append(link);
    } else {
      const styled = element(match[2] ? "strong" : "code");
      appendInline(styled, match[2] || match[3], offset + match.index + (match[2] ? 2 : 1), reportByOffset);
      parent.append(styled);
    }
    cursor = match.index + match[0].length;
  }
  parent.append(document.createTextNode(text.slice(cursor)));
}

function renderDocument(markdown, report) {
  const container = byId("document");
  container.replaceChildren();
  const reportByOffset = new Map(report.map(row => [row.offset, row]));
  let offset = 0;
  let list;
  for (const line of markdown.split("\n")) {
    const heading = /^#{1,6}\s+/.exec(line);
    const bullet = /^(?:[-*]\s+|\d+\.\s+)/.exec(line);
    if (!bullet) list = null;
    if (line.trim()) {
      const prefix = heading?.[0] ?? bullet?.[0] ?? "";
      const node = element(heading ? "h3" : bullet ? "li" : "p");
      appendInline(node, line.slice(prefix.length), offset + prefix.length, reportByOffset);
      if (bullet) {
        const tag = /^\d/.test(prefix) ? "OL" : "UL";
        if (list?.tagName !== tag) {
          list = element(tag.toLowerCase());
          container.append(list);
        }
        list.append(node);
      } else container.append(node);
    }
    offset += line.length + 1;
  }
}

function sourceLink(source) {
  const link = element("a", source.url, "source-url");
  const url = new URL(source.url);
  if (url.origin === wikiOrigin) link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function renderResult(topic, markdown, sources, report, sample) {
  const verified = countVerified(report);
  const flagged = report.length - verified;
  byId("delivery").textContent = sample ? "SAMPLE · Delivered" : "Delivered";
  byId("result-title").textContent = topic;
  byId("score").textContent = `${verified}/${report.length} verified`;
  byId("score").classList.toggle("flagged", flagged > 0);
  byId("report-note").textContent = [
    sample ? "Sample verdicts replay bundled evidence checks." : "Verdicts use independently fetched evidence. Gemini assessments are advisory.",
    flagged ? `${flagged} flagged citation${flagged === 1 ? "" : "s"} excluded from the verified count.` : "",
    report.length ? "" : "No inline citations were available to check."
  ].filter(Boolean).join(" ");
  renderDocument(markdown, report);
  byId("sources").replaceChildren(...sources.map(source => {
    const row = element("li");
    row.append(element("strong", source.title), sourceLink(source), element("blockquote", source.excerpt));
    return row;
  }));
  if (!sources.length) byId("sources").append(element("li", "No Wikipedia sources were retrieved."));
  byId("verdicts").replaceChildren(...report.map(row => {
    const tr = element("tr");
    tr.id = `citation-${row.id}`;
    tr.tabIndex = -1;
    const citation = element("th", `[${row.number}]`);
    citation.scope = "row";
    citation.append(element("small", row.claim));
    const verdict = element("td");
    verdict.append(element("strong", row.verdict, row.verdict === "FLAGGED" ? "badge flagged" : "badge"));
    const detail = element("td", row.detail);
    if (row.advisory) detail.append(element("small", `Gemini · ${row.advisory}`));
    tr.append(citation, element("td", row.source || "Unavailable"), verdict, detail);
    return tr;
  }));
  if (!report.length) {
    const row = element("tr");
    const message = element("td", "No citations to verify.");
    message.colSpan = 4;
    row.append(message);
    byId("verdicts").append(row);
  }

  const sourceMarkdown = sources.map(({ title, url, excerpt }, index) =>
    `${index + 1}. ${title} — ${url}\n\n   > ${excerpt}`).join("\n\n");
  const verificationMarkdown = report.map(row => `- [${row.number}] ${row.verdict} — ${row.claim}\n  ${row.detail}${row.advisory ? ` Gemini: ${row.advisory}` : ""}`).join("\n");
  markdownToCopy = `# ${topic}\n\n${sample ? "SAMPLE — bundled evidence checks\n\n" : ""}${markdown}\n\n## Sources\n\n${sourceMarkdown || "No sources retrieved."}\n\n## Verification report\n\n${verified}/${report.length} verified\n\n${verificationMarkdown || "No citations to verify."}\n`;
  byId("copy").textContent = "Copy Markdown";
  byId("result").hidden = false;
}

function validate(message) {
  byId("validation").textContent = message;
  byId("validation").hidden = !message;
  topicField.setAttribute("aria-invalid", Boolean(message));
}

async function run(sampleMode) {
  if (active) return;
  let topic = topicField.value.trim();
  validate("");
  if (!sampleMode && (!/[\p{L}\p{N}]/u.test(topic) || topic.length > 500)) {
    validate("Enter a research topic with at least one letter or number (up to 500 characters).");
    topicField.focus();
    return;
  }

  active = true;
  const controls = [byId("generate"), byId("sample"), topicField, modelField, keyField];
  controls.forEach(control => { control.disabled = true; });
  log.length = 0;
  byId("run-log").replaceChildren();
  byId("download").disabled = true;
  byId("result").hidden = true;
  byId("progress").value = 0;
  stages.forEach((_, index) => stageState(index, "Pending"));
  const status = byId("run-status");
  status.classList.remove("error");
  status.textContent = "Preparing briefing…";

  try {
    let sample;
    const model = modelField.value;
    const connection = { key: keyField.value.trim(), notify: addLog, setMode, proxy: false };
    const generate = prompt => callGemini(prompt, model, connection);
    if (sampleMode) {
      setMode("Demo · SAMPLE");
      sample = await readSample();
      topic = sample.topic;
      topicField.value = topic;
    } else {
      await proxyProbe;
      // Recheck a previously unavailable proxy so deployment changes take effect without reloading.
      connection.proxy = proxyReady || await probeProxy();
      proxyReady = connection.proxy;
      if (!connection.proxy && !connection.key) {
        setMode("Demo available");
        byId("key-settings").open = true;
        throw new Error("Gemini proxy unavailable. Add a Gemini key to generate a live briefing, or run the sample.");
      }
      setMode(connection.proxy ? "Proxy" : "BYOK");
    }
    addLog(sample ? "SAMPLE · replaying bundled agent outputs." : `Live run · ${model}.`);
    const plan = await stage(0, () => sample ? replay(sample.planner) : planTopic(topic, generate, addLog),
      value => `decomposed into ${value.questions.length} questions`);
    const research = await stage(1, () => sample ? replay(sample.researcher) : researchTopic(plan, generate, addLog),
      value => `${sample ? "loaded" : "collected"} ${value.sources.length} sources`);
    const markdown = await stage(2, () => sample ? replay(sample.writer) : writeBriefing(topic, plan, research, generate),
      value => `drafted ${value.split("\n").filter(line => /^#{1,6}\s/.test(line)).length} sections`);
    const citations = findCitations(markdown);
    const report = await stage(3, () => sample
      ? replay(citations.map((citation, index) => ({ ...citation, ...sample.verifier[index] })))
      : verifyBriefing(citations, research.sources, generate, addLog),
    value => `${countVerified(value)}/${value.length} citations verified`);
    renderResult(topic, markdown, research.sources, report, Boolean(sample));
    status.textContent = sample ? "Sample briefing delivered." : "Briefing delivered.";
    addLog(status.textContent);
  } catch (error) {
    status.textContent = error.message;
    status.classList.add("error");
    addLog(error.message);
  } finally {
    controls.forEach(control => { control.disabled = false; });
    active = false;
  }
}

byId("briefing-form").addEventListener("submit", event => {
  event.preventDefault();
  void run(false);
});
topicField.addEventListener("input", () => validate(""));
byId("sample").addEventListener("click", () => void run(true));
byId("download").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(log, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = element("a");
  link.href = url;
  link.download = "briefing-run-log.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
byId("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(markdownToCopy);
    byId("copy").textContent = "Copied";
  } catch {
    const selection = element("textarea", markdownToCopy);
    selection.setAttribute("aria-label", "Briefing Markdown");
    selection.readOnly = true;
    byId("copy").after(selection);
    selection.select();
    const copied = document.execCommand("copy");
    if (copied) selection.remove();
    byId("copy").textContent = copied ? "Copied" : "Copy selected text";
  }
});
