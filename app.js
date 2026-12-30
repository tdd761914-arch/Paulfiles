const get = (id) => document.getElementById(id);
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const tonLabels = { E: "TON: прямо", C: "TON: контекст", N: "TON: не найден" };
const tgLabels = { D: "Telegram: по существу", P: "Telegram: процессуально", N: "Telegram: не найден" };
const forgejoRepo = "https://git-public.rldv1.dev/rldv1/paul";
const publicEdition = document.documentElement.hasAttribute("data-public");
const archiveLabel = (name) => name.split("_2026_").at(-1).replace(".tar", "");
const normalized = (text) => text.toLowerCase().replaceAll("ё", "е").normalize("NFD").replace(/\p{M}/gu, "");
const fetchFile = async (path) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
};

let docs = new Map();
let state;
let request;
let scanUrl;
const reader = get("reader");
const body = get("reader-body");

function forgejoLink(doc, page, label) {
  const isPdf = page !== undefined;
  const link = element("a", label ?? (isPdf ? `PDF в Forgejo · с. ${page}` : "Оригинал в Forgejo"));
  const route = isPdf ? "raw" : "src";
  link.href = `${forgejoRepo}/${route}/commit/${doc.forgejo.commit}/${doc.forgejo.path}` +
    (isPdf ? `#page=${page}` : "");
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function refs(items) {
  const list = element("div", undefined, "refs");
  for (const [id, page] of items) {
    const doc = docs.get(id);
    const link = element("a", `${id} · с. ${page}`);
    link.href = `#${id}/${page}/${publicEdition || doc?.supplement ? "summary" : "scan"}`;
    const citation = element("span", undefined, "citation");
    citation.append(link);
    if (doc?.forgejo) {
      const original = forgejoLink(doc, page, "PDF");
      original.setAttribute("aria-label", `Оригинал ${id}, с. ${page}, на Forgejo`);
      citation.append(original);
    }
    list.append(citation);
  }
  return list;
}

function renderList() {
  const terms = normalized(get("query").value).trim().split(/\s+/);
  const visible = [...docs.values()].filter((doc) =>
    terms.every((term) => doc.search.includes(term)) &&
    (!get("ton-filter").value || doc.ton === get("ton-filter").value) &&
    (!get("tg-filter").value || doc.telegram === get("tg-filter").value) &&
    (!get("bundle").value || doc.archive === get("bundle").value)
  );
  get("status").textContent = `Найдено: ${visible.length} из ${docs.size}`;
  const entries = document.createDocumentFragment();
  for (const doc of visible) {
    const row = element("article", undefined, "entry");
    const lead = element("div");
    const link = element("a", doc.title, "entry-title");
    link.href = `#${doc.id}/1/summary`;
    lead.append(link, element("p", doc.summary));
    if (doc.forgejo) lead.append(forgejoLink(doc));
    row.append(element("span", doc.id, "code"), lead,
      element("span", tonLabels[doc.ton], `badge${doc.ton === "E" ? " direct" : ""}`));
    entries.append(row);
  }
  get("entries").replaceChildren(entries);
}

function openPage(page, mode = state.mode) {
  location.hash = `${state.doc.id}/${page}/${mode}`;
}

async function renderReader() {
  request?.abort();
  const controller = new AbortController();
  request = controller;
  if (scanUrl) {
    URL.revokeObjectURL(scanUrl);
    scanUrl = undefined;
  }
  const match = /^#([A-Za-z][A-Za-z0-9-]*)\/(\d+)\/(summary|scan|text|raw)$/.exec(location.hash);
  const doc = match && docs.get(match[1]);
  if (!doc) {
    if (reader.open) reader.close();
    return;
  }
  const page = Math.min(doc.pages, Math.max(1, Number(match[2])));
  const mode = match[3];
  state = { doc, page, mode };
  get("reader-title").textContent = `${doc.id}: ${doc.title}`;
  for (const button of reader.querySelectorAll("[data-mode]")) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }
  get("pagination").hidden = mode === "summary" || publicEdition || doc.supplement;
  get("page").max = doc.pages;
  get("page").value = page;
  get("max-page").textContent = `из ${doc.pages}`;
  get("prev").disabled = page === 1;
  get("next").disabled = page === doc.pages;
  if (!reader.open) reader.showModal();
  body.replaceChildren();
  body.scrollTop = 0;
  if (mode === "summary") {
    body.append(element("p", doc.summary), element("p", `${tgLabels[doc.telegram]} · ${tonLabels[doc.ton]} · ${doc.pages} стр.`));
    if (page > 1) body.append(element("p", `Страница по ссылке: ${page}.`));
    if (doc.forgejo) {
      const actions = element("div", undefined, "raw-actions");
      actions.append(forgejoLink(doc), forgejoLink(doc, page));
      body.append(actions);
    }
    return;
  }
  if (publicEdition || doc.supplement) {
    if (doc.forgejo) {
      const actions = element("div", undefined, "raw-actions");
      actions.append(forgejoLink(doc), forgejoLink(doc, page));
      body.append(actions);
      if (mode === "scan") body.append(element("p", "Откройте PDF в Forgejo, чтобы посмотреть скан страницы."));
      if (mode === "text") body.append(element("p", "Отдельной текстовой копии на сайте нет. Документ можно прочитать в PDF на Forgejo."));
    } else {
      body.append(element("p", "Для этого документа в веб-версии доступно саммари. Ссылка на оригинал не добавлена."));
    }
    if (mode === "raw") body.append(element("pre", `${doc.id} · ${doc.pages} стр.\n${doc.supplement ? "Дополнение Forgejo" : `Комплект: ${archiveLabel(doc.archive)}`}`));
    return;
  }
  if (mode === "raw") {
    const actions = element("div", undefined, "raw-actions");
    const original = element("a", "Открыть оригинал PDF");
    original.href = `/source/${doc.id}/pdf/${page}#page=${page}`;
    original.target = "_blank";
    original.rel = "noopener noreferrer";
    const download = element("a", "Скачать PDF");
    download.href = original.href;
    download.download = `${doc.id}.pdf`;
    const raw = element("a", "Текст страницы (.txt)");
    raw.href = `/source/${doc.id}/text/${page}`;
    raw.download = `${doc.id}-${page}.txt`;
    actions.append(original, download, raw);
    if (doc.forgejo) actions.append(forgejoLink(doc));
    body.append(actions, element("pre", `Архив: ${doc.archive}\nФайл: ${doc.member}\nСтраниц: ${doc.pages}\nSHA-256: ${doc.sha256}`));
    return;
  }
  body.append(element("p", "Загрузка страницы…"));
  try {
    const kind = mode === "scan" ? "page" : "text";
    const suffix = mode === "text" ? "?ocr=1" : "";
    const response = await fetch(`/source/${doc.id}/${kind}/${page}${suffix}`, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const content = mode === "scan" ? await response.blob() : await response.text();
    if (controller.signal.aborted) return;
    if (mode === "scan") {
      scanUrl = URL.createObjectURL(content);
      const image = element("img");
      image.alt = `${doc.id}, скан страницы ${page}`;
      image.src = scanUrl;
      body.replaceChildren(image);
    } else {
      body.replaceChildren(element("pre", content.trim() ? content : "В PDF нет текста на этой странице. Откройте «Скан»."));
    }
  } catch (error) {
    if (!controller.signal.aborted) body.replaceChildren(element("p", "Не удалось открыть страницу. Проверьте локальные TAR-архивы и наличие Poppler."));
  }
}

get("close").addEventListener("click", () => reader.close());
reader.addEventListener("close", () => {
  if (/^#[A-Za-z][A-Za-z0-9-]*\/\d+\//.test(location.hash)) history.replaceState(null, "", `${location.pathname}${location.search}${state.doc.supplement ? "#supplement" : "#catalog"}`);
  request?.abort();
  if (scanUrl) URL.revokeObjectURL(scanUrl);
  scanUrl = undefined;
});
reader.querySelector(".modes").addEventListener("click", (event) => {
  if (event.target.dataset.mode) openPage(state.page, event.target.dataset.mode);
});
get("prev").addEventListener("click", () => openPage(state.page - 1));
get("next").addEventListener("click", () => openPage(state.page + 1));
get("page").addEventListener("change", (event) => {
  const page = Math.max(1, Math.min(state.doc.pages, Math.trunc(Number(event.target.value))));
  event.target.value = page;
  openPage(page);
});
get("filters").addEventListener("input", renderList);
get("filters").addEventListener("submit", (event) => event.preventDefault());
window.addEventListener("hashchange", renderReader);

function appendFinding(target, finding) {
  const article = element("article", undefined, "finding");
  const note = element("div");
  for (const paragraph of finding.body) note.append(element("p", paragraph));
  note.append(refs(finding.refs));
  article.append(element("h3", finding.title), note);
  target.append(article);
}

async function init() {
  const [manifest, catalog, analysis, supplement, forgejo] = await Promise.all([
    fetchFile("manifest.json").then((response) => response.json()),
    fetchFile("catalog.tsv").then((response) => response.text()),
    fetchFile("analysis.json").then((response) => response.json()),
    fetchFile("supplement.json").then((response) => response.json()),
    fetchFile("forgejo.json").then((response) => response.json()),
  ]);
  if (publicEdition) {
    get("edition").textContent = "Публичное исследовательское досье";
    get("catalog-description").textContent = "Саммари, ссылки на страницы и оригиналы на Forgejo. Локальный читальный зал открывает сканы и текст из исходных TAR.";
    get("footer").textContent = "Paulfiles · публичная версия";
  }
  for (const line of catalog.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [id, telegram, ton, title, summary] = line.split("|");
    const info = manifest[id];
    docs.set(id, { id, telegram, ton, title, summary, ...info, search: normalized(`${id} ${title} ${summary} ${info.member ?? ""}`) });
  }
  const counts = [...docs.values()];
  const archives = [...new Set(counts.map((doc) => doc.archive))].sort((a, b) => archiveLabel(a).localeCompare(archiveLabel(b), undefined, { numeric: true }));
  get("archive-count").textContent = archives.length;
  get("doc-count").textContent = counts.length;
  get("page-count").textContent = counts.reduce((sum, doc) => sum + doc.pages, 0).toLocaleString("ru");
  get("ton-count").textContent = counts.filter((doc) => doc.ton === "E").length;
  for (const name of archives) get("bundle").append(new Option(archiveLabel(name), name));
  for (const file of supplement.documents) {
    docs.set(file.id, { ...file, supplement: true, archive: "Forgejo", search: normalized(`${file.id} ${file.title} ${file.summary}`) });
  }
  for (const [id, path] of Object.entries(forgejo.documents)) {
    docs.get(id).forgejo = { commit: forgejo.commit, path: path.split("/").map(encodeURIComponent).join("/") };
  }
  get("bundle").append(new Option("Forgejo: разобранные", "Forgejo"));
  get("supplement-coverage").textContent = supplement.coverage;
  for (const [folder, count] of supplement.inventory) {
    get("supplement-inventory").append(element("li", `${folder}: ${count}`));
  }
  for (const finding of analysis.findings) appendFinding(get("analysis"), finding);
  for (const finding of supplement.findings) appendFinding(get("supplement-findings"), finding);
  for (const [date, title, citations] of analysis.timeline) {
    const item = element("li");
    const detail = element("div", title);
    detail.append(refs(citations));
    item.append(element("time", date), detail);
    get("events").append(item);
  }
  for (const [title, url] of analysis.sources) {
    const item = element("li");
    const link = element("a", title);
    link.href = url;
    item.append(link);
    get("external").append(item);
  }
  renderList();
  renderReader();
}

init().catch(() => { get("status").textContent = "Не удалось загрузить данные. Откройте сайт через serve.py."; });
