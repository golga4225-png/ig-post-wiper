// IG Post Wiper — content script
// Удаляет ваши публикации, имитируя реальные клики: открыть пост -> "..." -> Удалить -> подтвердить.
// Работает на странице вашего профиля instagram.com/<ваш_логин>.
// Многоязычные селекторы, медленный безопасный темп, остановка при Action Blocked.

(() => {
  if (window.__IG_WIPER_LOADED__) return;
  window.__IG_WIPER_LOADED__ = true;

  // Слова для кнопки "Удалить" в разных языках (на случай если UI не на английском).
  const DELETE_WORDS = [
    "delete", "удалить", "удалить публикацию", "delete post",
    "видалити", "löschen", "supprimer", "eliminar", "excluir", "sil", "удалить…"
  ];
  // aria-label кнопки "Ещё / More options" на посте.
  const MORE_LABELS = [
    "more options", "more", "ещё", "еще", "дополнительно", "параметры", "опции",
    "plus d'options", "más opciones", "mais opções", "mehr optionen"
  ];
  // Признаки блокировки действий.
  const BLOCK_WORDS = [
    "action blocked", "try again later", "действие заблокировано",
    "заблокировано", "попробуйте позже", "повторите попытку позже"
  ];

  let running = false;
  let stats = { deleted: 0, errors: 0, status: "idle", message: "" };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => Math.floor(a + Math.random() * (b - a));
  const txt = (el) => (el.textContent || "").trim().toLowerCase();

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }

  async function waitFor(fn, timeout = 8000, step = 200) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try { const v = fn(); if (v) return v; } catch (e) {}
      await sleep(step);
    }
    return null;
  }

  function saveStats() { try { chrome.storage.local.set({ wiperStats: stats }); } catch (e) {} }
  function setStatus(s, m) { stats.status = s; if (m != null) stats.message = m; saveStats(); }

  function findMoreButton() {
    const svgs = [...document.querySelectorAll("svg[aria-label]")].filter(isVisible);
    for (const s of svgs) {
      const lab = (s.getAttribute("aria-label") || "").toLowerCase();
      if (MORE_LABELS.includes(lab)) {
        return s.closest('div[role="button"], button, [role="button"]') || s.parentElement;
      }
    }
    return null;
  }

  function findDialogDeleteButton() {
    const dialogs = [...document.querySelectorAll('div[role="dialog"]')].filter(isVisible);
    // Берём самый верхний (последний открытый) диалог.
    for (let i = dialogs.length - 1; i >= 0; i--) {
      const cand = [...dialogs[i].querySelectorAll('button, [role="button"], [tabindex]')].filter(isVisible);
      for (const b of cand) {
        if (DELETE_WORDS.includes(txt(b))) return b;
      }
    }
    return null;
  }

  function detectBlock() {
    const dialogs = [...document.querySelectorAll('div[role="dialog"]')].filter(isVisible);
    return dialogs.some((d) => {
      const t = txt(d);
      return BLOCK_WORDS.some((w) => t.includes(w));
    });
  }

  function firstPostLink() {
    const a = [...document.querySelectorAll('main a[href*="/p/"], main a[href*="/reel/"]')].filter(isVisible);
    return a[0] || null;
  }

  async function closeAnyDialog() {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, which: 27, bubbles: true }));
    await sleep(300);
  }

  async function deleteOne() {
    const link = firstPostLink();
    if (!link) return "empty";
    const href = link.getAttribute("href");

    link.click(); // открывает пост (модально, без перезагрузки страницы)

    const more = await waitFor(findMoreButton, 8000);
    if (detectBlock()) return "blocked";
    if (!more) { await closeAnyDialog(); return "no-more"; }
    more.click();

    const del = await waitFor(findDialogDeleteButton, 6000);
    if (!del) { await closeAnyDialog(); return "no-delete"; }
    del.click();

    // Диалог подтверждения "Удалить публикацию?" со второй кнопкой "Удалить".
    await sleep(500);
    const confirm = await waitFor(findDialogDeleteButton, 4000);
    if (confirm) confirm.click();

    // Ждём, пока пост реально исчезнет (первая ссылка изменится или пропадёт).
    await waitFor(() => {
      const l = firstPostLink();
      return !l || l.getAttribute("href") !== href;
    }, 9000);

    if (detectBlock()) return "blocked";
    return "deleted";
  }

  async function runLoop(opts) {
    running = true;
    stats = { deleted: 0, errors: 0, status: "running", message: "Старт…" };
    saveStats();

    let consecutiveFail = 0;
    let sinceBreak = 0;

    while (running) {
      if (opts.max && stats.deleted >= opts.max) {
        setStatus("done", `Достигнут лимит за запуск (${opts.max}).`);
        break;
      }

      let res;
      try { res = await deleteOne(); } catch (e) { res = "error"; }

      if (res === "deleted") {
        stats.deleted++; consecutiveFail = 0; sinceBreak++;
        setStatus("running", `Удалено: ${stats.deleted}`);
        await sleep(rand(opts.minDelay, opts.maxDelay));
        if (opts.batch && sinceBreak >= opts.batch) {
          sinceBreak = 0;
          setStatus("running", `Удалено ${stats.deleted}. Пауза ${Math.round(opts.breakMs / 1000)}с (защита от блокировки)…`);
          await sleep(opts.breakMs);
        }
      } else if (res === "empty") {
        setStatus("done", `Готово! Публикаций больше не найдено. Всего удалено: ${stats.deleted}.`);
        break;
      } else if (res === "blocked") {
        setStatus("blocked", `⚠ Instagram временно заблокировал действия. Остановлено на ${stats.deleted}. Подождите 24 часа.`);
        break;
      } else {
        stats.errors++; consecutiveFail++;
        setStatus("running", `Заминка (${res}). Пробую дальше. Ошибок: ${stats.errors}`);
        await closeAnyDialog();
        await sleep(rand(opts.minDelay, opts.maxDelay));
        if (consecutiveFail >= 5) {
          setStatus("error", "5 неудач подряд. Вероятно, вы не на странице своего профиля, либо Instagram изменил вёрстку. Остановлено.");
          break;
        }
      }
    }
    running = false;
    saveStats();
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "start") {
      if (!running) runLoop(msg.opts || {});
      sendResponse({ ok: true });
    } else if (msg.action === "stop") {
      running = false;
      setStatus("stopped", `Остановлено вручную. Удалено: ${stats.deleted}.`);
      sendResponse({ ok: true });
    } else if (msg.action === "status") {
      sendResponse(stats);
    }
    return true;
  });
})();
