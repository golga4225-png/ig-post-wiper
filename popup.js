// IG Post Wiper — popup
const $ = (id) => document.getElementById(id);

const FIELDS = ["batch", "minDelay", "maxDelay", "breakSec", "max"];

// Восстановить сохранённые настройки.
chrome.storage.local.get("wiperOpts", ({ wiperOpts }) => {
  if (!wiperOpts) return;
  for (const f of FIELDS) if (wiperOpts[f] != null) $(f).value = wiperOpts[f];
});

function readOpts() {
  const opts = {
    batch: parseInt($("batch").value) || 0,
    minDelay: parseInt($("minDelay").value) || 1500,
    maxDelay: parseInt($("maxDelay").value) || 3500,
    breakMs: (parseInt($("breakSec").value) || 0) * 1000,
    max: parseInt($("max").value) || 0,
  };
  if (opts.maxDelay < opts.minDelay) opts.maxDelay = opts.minDelay + 500;
  chrome.storage.local.set({ wiperOpts: { batch: opts.batch, minDelay: opts.minDelay, maxDelay: opts.maxDelay, breakSec: $("breakSec").value, max: opts.max } });
  return opts;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function send(action, extra = {}) {
  const tab = await activeTab();
  if (!tab || !/^https:\/\/www\.instagram\.com\//.test(tab.url || "")) {
    $("status").innerHTML = "Открой вкладку <b>instagram.com</b> и свой профиль, потом нажми Старт.";
    return;
  }
  chrome.tabs.sendMessage(tab.id, { action, ...extra }, () => {
    if (chrome.runtime.lastError) {
      $("status").textContent = "Не вижу страницу Instagram. Обнови вкладку (F5) и попробуй снова.";
    }
  });
}

$("start").addEventListener("click", () => send("start", { opts: readOpts() }));
$("stop").addEventListener("click", () => send("stop"));

// Опрашиваем прогресс.
function render(s) {
  if (!s) return;
  const icon = { running: "⏳", done: "✅", blocked: "⛔", error: "❗", stopped: "⏹", idle: "•" }[s.status] || "•";
  $("status").innerHTML = `<div class="count">${icon} ${s.deleted || 0}</div>${s.message || ""}`;
}
setInterval(() => chrome.storage.local.get("wiperStats", ({ wiperStats }) => render(wiperStats)), 700);
chrome.storage.local.get("wiperStats", ({ wiperStats }) => render(wiperStats));
