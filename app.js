(function () {
  const BOARD_WIDTH = 1920;
  const BOARD_HEIGHT = 1080;
  const CONFIG = window.APP_CONFIG || {};
  const STORAGE_KEYS = {
    pixels: "pixel-battle-pixels",
    users: "pixel-battle-users",
    session: "pixel-battle-session",
    cooldownUntil: "pixel-battle-cooldown-until",
    lastNickname: "pixel-battle-last-nickname"
  };
  const COLOR_PALETTE = [
    "#ffffff", "#f8fafc", "#dbeafe", "#93c5fd", "#3b82f6", "#1d4ed8",
    "#c4b5fd", "#8b5cf6", "#6d28d9", "#fbcfe8", "#f472b6", "#db2777",
    "#fecdd3", "#fb7185", "#e11d48", "#fee2e2", "#ef4444", "#991b1b",
    "#fed7aa", "#fb923c", "#ea580c", "#fef3c7", "#facc15", "#ca8a04",
    "#dcfce7", "#4ade80", "#15803d", "#bbf7d0", "#22c55e", "#166534",
    "#a7f3d0", "#2dd4bf", "#0f766e", "#bae6fd", "#06b6d4", "#0f172a",
    "#e5e7eb", "#9ca3af", "#6b7280", "#111827"
  ];

  const state = {
    pixels: new Map(),
    history: [],
    users: [],
    selectedX: null,
    selectedY: null,
    hoverX: null,
    hoverY: null,
    selectedColor: CONFIG.defaultColor || "#ff5d73",
    nickname: localStorage.getItem(STORAGE_KEYS.lastNickname) || "",
    cooldownUntil: Number(localStorage.getItem(STORAGE_KEYS.cooldownUntil) || 0),
    zoom: 1,
    replayOpen: false,
    replayIndex: 0,
    adminUnlocked: false,
    historyFilterText: "",
    historyFilterColor: "",
    userSearchText: "",
    currentUser: loadSessionUser(),
    dataMode: "Локальный",
    adapter: null
  };

  const els = {
    canvas: document.getElementById("battleCanvas"),
    minimapCanvas: document.getElementById("minimapCanvas"),
    viewport: document.getElementById("canvasViewport"),
    nicknameInput: document.getElementById("nicknameInput"),
    colorPicker: document.getElementById("colorPicker"),
    paletteGrid: document.getElementById("paletteGrid"),
    placePixelBtn: document.getElementById("placePixelBtn"),
    cooldownLabel: document.getElementById("cooldownLabel"),
    cooldownFill: document.getElementById("cooldownFill"),
    hoverLabel: document.getElementById("hoverLabel"),
    previewLabel: document.getElementById("previewLabel"),
    selectionLabel: document.getElementById("selectionLabel"),
    statusLabel: document.getElementById("statusLabel"),
    historyList: document.getElementById("historyList"),
    historyFilterInput: document.getElementById("historyFilterInput"),
    historyColorFilter: document.getElementById("historyColorFilter"),
    clearHistoryFiltersBtn: document.getElementById("clearHistoryFiltersBtn"),
    replayPanel: document.getElementById("replayPanel"),
    replayRange: document.getElementById("replayRange"),
    replayMeta: document.getElementById("replayMeta"),
    toggleReplayBtn: document.getElementById("toggleReplayBtn"),
    refreshHistoryBtn: document.getElementById("refreshHistoryBtn"),
    zoomInBtn: document.getElementById("zoomInBtn"),
    zoomOutBtn: document.getElementById("zoomOutBtn"),
    centerViewBtn: document.getElementById("centerViewBtn"),
    zoomLabel: document.getElementById("zoomLabel"),
    dataModeLabel: document.getElementById("dataModeLabel"),
    adminCodeInput: document.getElementById("adminCodeInput"),
    adminLoginBtn: document.getElementById("adminLoginBtn"),
    adminStateLabel: document.getElementById("adminStateLabel"),
    adminPanelBody: document.getElementById("adminPanelBody"),
    refreshUsersBtn: document.getElementById("refreshUsersBtn"),
    userSearchInput: document.getElementById("userSearchInput"),
    usersList: document.getElementById("usersList")
  };

  const ctx = els.canvas.getContext("2d", { alpha: false });
  const minimapCtx = els.minimapCanvas.getContext("2d", { alpha: false });

  init().catch((error) => {
    console.error(error);
    setStatus(`Ошибка инициализации: ${error.message}`);
  });

  async function init() {
    buildPalette();
    bindEvents();
    restoreNickname();
    applyZoom();
    centerCanvasView();

    state.adapter = await createAdapter();
    state.dataMode = state.adapter.modeLabel;
    els.dataModeLabel.textContent = state.dataMode;

    await registerCurrentUser();
    await refreshAllData();

    if (state.adapter.subscribe) {
      state.adapter.subscribe(async () => {
        await refreshAllData();
      });
    }

    setInterval(updateCooldownUi, 100);
    setInterval(async () => {
      if (state.adapter.isRemote) {
        await refreshAllData();
      }
    }, 10000);
  }

  function bindEvents() {
    els.nicknameInput.addEventListener("input", () => {
      state.nickname = sanitizeNickname(els.nicknameInput.value);
      localStorage.setItem(STORAGE_KEYS.lastNickname, state.nickname);
    });

    els.colorPicker.addEventListener("input", (event) => {
      state.selectedColor = event.target.value;
      syncPaletteSelection();
      renderBoard();
    });

    els.placePixelBtn.addEventListener("click", placeSelectedPixel);
    els.refreshHistoryBtn.addEventListener("click", () => refreshAllData());
    els.historyFilterInput.addEventListener("input", () => {
      state.historyFilterText = els.historyFilterInput.value.trim().toLowerCase();
      renderHistory();
    });
    els.historyColorFilter.addEventListener("input", () => {
      const nextColor = els.historyColorFilter.value.toLowerCase();
      state.historyFilterColor = nextColor === "#ffffff" ? "" : nextColor;
      renderHistory();
    });
    els.clearHistoryFiltersBtn.addEventListener("click", () => {
      state.historyFilterText = "";
      state.historyFilterColor = "";
      els.historyFilterInput.value = "";
      els.historyColorFilter.value = "#ffffff";
      renderHistory();
    });
    els.toggleReplayBtn.addEventListener("click", toggleReplayPanel);
    els.replayRange.addEventListener("input", () => {
      state.replayIndex = Number(els.replayRange.value);
      renderBoard();
      renderReplayMeta();
    });

    els.zoomInBtn.addEventListener("click", () => setZoom(state.zoom + 0.25));
    els.zoomOutBtn.addEventListener("click", () => setZoom(state.zoom - 0.25));
    els.centerViewBtn.addEventListener("click", centerCanvasView);

    els.adminLoginBtn.addEventListener("click", unlockAdminMode);
    els.refreshUsersBtn.addEventListener("click", async () => {
      state.users = await state.adapter.getUsers();
      renderUsersList();
    });
    els.userSearchInput.addEventListener("input", () => {
      state.userSearchText = els.userSearchInput.value.trim().toLowerCase();
      renderUsersList();
    });

    els.canvas.addEventListener("mousemove", onCanvasMove);
    els.canvas.addEventListener("mouseleave", () => {
      state.hoverX = null;
      state.hoverY = null;
      els.hoverLabel.textContent = "x: -, y: -";
      els.previewLabel.textContent = "Наведи на холст для превью пикселя";
      renderBoard();
    });
    els.canvas.addEventListener("click", (event) => {
      const point = getCanvasPixel(event);
      if (!point) {
        return;
      }
      state.selectedX = point.x;
      state.selectedY = point.y;
      els.selectionLabel.textContent = `Текущая точка: x ${point.x}, y ${point.y}`;
      renderBoard();
    });
    els.minimapCanvas.addEventListener("click", (event) => {
      const rect = els.minimapCanvas.getBoundingClientRect();
      const x = Math.floor(((event.clientX - rect.left) / rect.width) * BOARD_WIDTH);
      const y = Math.floor(((event.clientY - rect.top) / rect.height) * BOARD_HEIGHT);
      state.selectedX = Math.max(0, Math.min(BOARD_WIDTH - 1, x));
      state.selectedY = Math.max(0, Math.min(BOARD_HEIGHT - 1, y));
      els.selectionLabel.textContent = `Текущая точка: x ${state.selectedX}, y ${state.selectedY}`;
      centerOnPixel(state.selectedX, state.selectedY);
      renderBoard();
    });
    els.viewport.addEventListener("scroll", renderMinimap);
  }

  function restoreNickname() {
    els.nicknameInput.value = state.nickname;
    els.colorPicker.value = state.selectedColor;
    updateCooldownUi();
  }

  function buildPalette() {
    const fragment = document.createDocumentFragment();
    COLOR_PALETTE.forEach((color) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.style.background = color;
      button.title = color;
      button.dataset.color = color;
      button.addEventListener("click", () => {
        state.selectedColor = color;
        els.colorPicker.value = color;
        syncPaletteSelection();
        renderBoard();
      });
      fragment.appendChild(button);
    });
    els.paletteGrid.appendChild(fragment);
    syncPaletteSelection();
  }

  function syncPaletteSelection() {
    Array.from(els.paletteGrid.children).forEach((child) => {
      child.classList.toggle("active", child.dataset.color === state.selectedColor);
    });
  }

  async function createAdapter() {
    if (CONFIG.supabaseUrl && CONFIG.supabaseAnonKey) {
      try {
        await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2");
        const supabase = window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
          auth: { persistSession: false }
        });
        setStatus("Подключен бесплатный Supabase. Холст общий для всех посетителей.");
        return createSupabaseAdapter(supabase);
      } catch (error) {
        console.warn("Supabase недоступен, включаю локальный режим.", error);
      }
    }
    setStatus("Сохранение в браузере. Для общего онлайна подключи Supabase в config.js.");
    return createLocalAdapter();
  }

  function createLocalAdapter() {
    return {
      isRemote: false,
      modeLabel: "Локальный",
      async registerUser(user) {
        const users = readLocalUsers();
        const existing = users.find((item) => item.id === user.id);
        if (existing) {
          existing.nickname = user.nickname;
          existing.last_seen_at = new Date().toISOString();
        } else {
          users.push({
            id: user.id,
            nickname: user.nickname,
            is_banned: false,
            ban_reason: "",
            created_at: new Date().toISOString(),
            last_seen_at: new Date().toISOString()
          });
        }
        localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(users));
      },
      async getUsers() {
        return readLocalUsers().sort((a, b) => new Date(b.last_seen_at) - new Date(a.last_seen_at));
      },
      async upsertPixel(payload) {
        const pixels = readLocalPixels();
        const nextPixel = {
          id: crypto.randomUUID(),
          x: payload.x,
          y: payload.y,
          color: payload.color,
          user_id: payload.user_id,
          nickname: payload.nickname,
          created_at: new Date().toISOString()
        };
        pixels.push(nextPixel);
        localStorage.setItem(STORAGE_KEYS.pixels, JSON.stringify(pixels));

        const users = readLocalUsers();
        const user = users.find((item) => item.id === payload.user_id);
        if (user) {
          user.last_seen_at = nextPixel.created_at;
          user.nickname = payload.nickname;
          localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(users));
        }
        return nextPixel;
      },
      async getPixels(limit) {
        const pixels = readLocalPixels()
          .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
        const board = new Map();
        pixels.forEach((pixel) => {
          board.set(`${pixel.x}:${pixel.y}`, pixel);
        });
        return {
          boardPixels: Array.from(board.values()),
          history: pixels.slice(-limit).reverse()
        };
      },
      async setBan(userId, isBanned) {
        const users = readLocalUsers();
        const user = users.find((item) => item.id === userId);
        if (!user) {
          throw new Error("Пользователь не найден");
        }
        user.is_banned = isBanned;
        user.ban_reason = isBanned ? "Заблокирован администратором" : "";
        localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(users));
      }
    };
  }

  function createSupabaseAdapter(supabase) {
    return {
      isRemote: true,
      modeLabel: "Supabase Online",
      subscribe(onChange) {
        supabase.channel("pixel-battle-live")
          .on("postgres_changes", { event: "*", schema: "public", table: "pixels" }, onChange)
          .on("postgres_changes", { event: "*", schema: "public", table: "users" }, onChange)
          .subscribe();
      },
      async registerUser(user) {
        const { error } = await supabase.from("users").upsert({
          id: user.id,
          nickname: user.nickname,
          last_seen_at: new Date().toISOString()
        });
        if (error) {
          throw error;
        }
      },
      async getUsers() {
        const { data, error } = await supabase
          .from("users")
          .select("*")
          .order("last_seen_at", { ascending: false });
        if (error) {
          throw error;
        }
        return data || [];
      },
      async upsertPixel(payload) {
        const { data, error } = await supabase
          .from("pixels")
          .insert(payload)
          .select()
          .single();
        if (error) {
          throw error;
        }
        await supabase.from("users").update({
          nickname: payload.nickname,
          last_seen_at: new Date().toISOString()
        }).eq("id", payload.user_id);
        return data;
      },
      async getPixels(limit) {
        const [{ data: boardPixels, error: boardError }, { data: history, error: historyError }] = await Promise.all([
          supabase.from("latest_pixels").select("*"),
          supabase.from("pixels").select("*").order("created_at", { ascending: false }).limit(limit)
        ]);
        if (boardError) {
          throw boardError;
        }
        if (historyError) {
          throw historyError;
        }
        return {
          boardPixels: boardPixels || [],
          history: history || []
        };
      },
      async setBan(userId, isBanned) {
        const { error } = await supabase
          .from("users")
          .update({
            is_banned: isBanned,
            ban_reason: isBanned ? "Заблокирован администратором" : ""
          })
          .eq("id", userId);
        if (error) {
          throw error;
        }
      }
    };
  }

  async function refreshAllData(withUsers = true) {
    const result = await state.adapter.getPixels(CONFIG.historyLimit || 120);
    state.pixels = new Map(result.boardPixels.map((pixel) => [`${pixel.x}:${pixel.y}`, pixel]));
    state.history = result.history || [];
    renderBoard();
    renderMinimap();
    renderHistory();
    renderReplayControls();

    if (withUsers) {
      state.users = await state.adapter.getUsers();
      validateBanState();
      renderUsersList();
    }
  }

  function renderBoard() {
    ctx.fillStyle = "#0b1220";
    ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);

    const showReplay = state.replayOpen && state.history.length > 0;
    const pixelsToRender = showReplay ? buildReplayPixels(state.replayIndex) : Array.from(state.pixels.values());

    pixelsToRender.forEach((pixel) => {
      ctx.fillStyle = pixel.color;
      ctx.fillRect(pixel.x, pixel.y, 1, 1);
    });

    drawGrid();
    drawSelection();
    drawHoverPreview();
  }

  function renderMinimap() {
    minimapCtx.fillStyle = "#0b1220";
    minimapCtx.fillRect(0, 0, els.minimapCanvas.width, els.minimapCanvas.height);

    const scaleX = els.minimapCanvas.width / BOARD_WIDTH;
    const scaleY = els.minimapCanvas.height / BOARD_HEIGHT;

    Array.from(state.pixels.values()).forEach((pixel) => {
      minimapCtx.fillStyle = pixel.color;
      minimapCtx.fillRect(
        Math.floor(pixel.x * scaleX),
        Math.floor(pixel.y * scaleY),
        Math.max(1, Math.ceil(scaleX)),
        Math.max(1, Math.ceil(scaleY))
      );
    });

    const visibleWidth = (els.viewport.clientWidth / Math.max(els.canvas.clientWidth, 1)) * els.minimapCanvas.width;
    const visibleHeight = (els.viewport.clientHeight / Math.max(els.canvas.clientHeight, 1)) * els.minimapCanvas.height;
    const visibleLeft = (els.viewport.scrollLeft / Math.max(els.canvas.clientWidth, 1)) * els.minimapCanvas.width;
    const visibleTop = (els.viewport.scrollTop / Math.max(els.canvas.clientHeight, 1)) * els.minimapCanvas.height;

    minimapCtx.strokeStyle = "#ffe66d";
    minimapCtx.lineWidth = 2;
    minimapCtx.strokeRect(visibleLeft, visibleTop, Math.max(12, visibleWidth), Math.max(12, visibleHeight));

    if (state.selectedX !== null && state.selectedY !== null) {
      minimapCtx.fillStyle = "#ffffff";
      minimapCtx.fillRect(Math.floor(state.selectedX * scaleX), Math.floor(state.selectedY * scaleY), 3, 3);
    }
  }

  function drawGrid() {
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= BOARD_WIDTH; x += 120) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, BOARD_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= BOARD_HEIGHT; y += 120) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(BOARD_WIDTH, y + 0.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSelection() {
    if (state.selectedX === null || state.selectedY === null) {
      return;
    }
    ctx.save();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.strokeRect(state.selectedX - 2.5, state.selectedY - 2.5, 5, 5);
    ctx.restore();
  }

  function drawHoverPreview() {
    if (state.hoverX === null || state.hoverY === null) {
      return;
    }
    ctx.save();
    ctx.fillStyle = hexToRgba(state.selectedColor, 0.75);
    ctx.fillRect(state.hoverX, state.hoverY, 1, 1);
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 1;
    ctx.strokeRect(state.hoverX - 3.5, state.hoverY - 3.5, 7, 7);
    ctx.restore();
  }

  function renderHistory() {
    const filteredHistory = getFilteredHistory();
    if (!filteredHistory.length) {
      const emptyMessage = state.history.length
        ? "По текущим фильтрам ничего не найдено."
        : "История пока пустая. Поставь первый пиксель.";
      els.historyList.innerHTML = `<div class="history-item"><div class="history-meta">${emptyMessage}</div></div>`;
      return;
    }
    els.historyList.innerHTML = filteredHistory.map((item) => `
      <article class="history-item" data-x="${item.x}" data-y="${item.y}">
        <div class="history-item-top">
          <div>
            <strong>${escapeHtml(item.nickname || "Без имени")}</strong>
            <div class="history-meta">x: ${item.x}, y: ${item.y}</div>
          </div>
          <span class="history-color" style="background:${item.color}"></span>
        </div>
        <div class="history-meta">${formatDate(item.created_at)}</div>
      </article>
    `).join("");

    Array.from(els.historyList.children).forEach((item) => {
      item.addEventListener("click", () => {
        state.selectedX = Number(item.dataset.x);
        state.selectedY = Number(item.dataset.y);
        els.selectionLabel.textContent = `Текущая точка: x ${state.selectedX}, y ${state.selectedY}`;
        centerOnPixel(state.selectedX, state.selectedY);
        renderBoard();
      });
    });
  }

  function renderReplayControls() {
    const max = Math.max(state.history.length - 1, 0);
    els.replayRange.max = String(max);
    state.replayIndex = Math.min(state.replayIndex, max);
    els.replayRange.value = String(state.replayIndex);
    renderReplayMeta();
  }

  function renderReplayMeta() {
    if (!state.history.length) {
      els.replayMeta.textContent = "История ещё не загружена";
      return;
    }
    const reverseIndex = state.history.length - 1 - state.replayIndex;
    const item = state.history[reverseIndex];
    if (!item) {
      els.replayMeta.textContent = "Нет данных для показа";
      return;
    }
    els.replayMeta.textContent = `${state.replayIndex + 1}/${state.history.length}: ${item.nickname} поставил ${item.color} в (${item.x}, ${item.y}) ${formatDate(item.created_at)}`;
  }

  function renderUsersList() {
    if (!state.adminUnlocked) {
      return;
    }
    const filteredUsers = getFilteredUsers();
    if (!filteredUsers.length) {
      els.usersList.innerHTML = '<div class="user-item"><div class="user-meta">Список пользователей пуст.</div></div>';
      return;
    }
    els.usersList.innerHTML = filteredUsers.map((user) => `
      <article class="user-item">
        <div class="user-item-top">
          <div>
            <strong>${escapeHtml(user.nickname || "Без имени")}</strong>
            <div class="user-meta">ID: ${user.id}</div>
          </div>
          <span class="pill ${user.is_banned ? "bad" : "ok"}">${user.is_banned ? "Ban" : "Active"}</span>
        </div>
        <div class="user-meta">Создан: ${formatDate(user.created_at)}</div>
        <div class="user-meta">Последняя активность: ${formatDate(user.last_seen_at)}</div>
        <div class="user-actions">
          <button class="button ${user.is_banned ? "ghost" : "primary"}" data-user-id="${user.id}" data-ban="${user.is_banned ? "0" : "1"}">
            ${user.is_banned ? "Разбанить" : "Забанить"}
          </button>
        </div>
      </article>
    `).join("");

    els.usersList.querySelectorAll("button[data-user-id]").forEach((button) => {
      button.addEventListener("click", async () => {
        const userId = button.dataset.userId;
        const nextBan = button.dataset.ban === "1";
        try {
          await state.adapter.setBan(userId, nextBan);
          state.users = await state.adapter.getUsers();
          validateBanState();
          renderUsersList();
          setStatus(nextBan ? "Пользователь забанен." : "Пользователь разбанен.");
        } catch (error) {
          setStatus(`Не удалось обновить бан: ${error.message}`);
        }
      });
    });
  }

  function validateBanState() {
    const current = state.users.find((user) => user.id === state.currentUser.id);
    if (current && current.is_banned) {
      els.placePixelBtn.disabled = true;
      setStatus("Текущий пользователь заблокирован администратором.");
    } else {
      updateCooldownUi();
    }
  }

  async function placeSelectedPixel() {
    const nickname = sanitizeNickname(els.nicknameInput.value);
    if (!nickname) {
      setStatus("Сначала введи никнейм.");
      els.nicknameInput.focus();
      return;
    }
    if (state.selectedX === null || state.selectedY === null) {
      setStatus("Сначала выбери точку на холсте.");
      return;
    }
    const currentUser = state.users.find((user) => user.id === state.currentUser.id);
    if (currentUser && currentUser.is_banned) {
      setStatus("Ты заблокирован и не можешь ставить пиксели.");
      return;
    }
    const now = Date.now();
    if (now < state.cooldownUntil) {
      setStatus("Перезарядка ещё не закончилась.");
      return;
    }

    state.nickname = nickname;
    state.currentUser.nickname = nickname;
    localStorage.setItem(STORAGE_KEYS.lastNickname, nickname);

    try {
      await state.adapter.registerUser(state.currentUser);
      await state.adapter.upsertPixel({
        x: state.selectedX,
        y: state.selectedY,
        color: state.selectedColor,
        user_id: state.currentUser.id,
        nickname
      });
      state.cooldownUntil = Date.now() + (CONFIG.cooldownSeconds || 5) * 1000;
      localStorage.setItem(STORAGE_KEYS.cooldownUntil, String(state.cooldownUntil));
      updateCooldownUi();
      await refreshAllData();
      setStatus(`Пиксель поставлен: (${state.selectedX}, ${state.selectedY}) ${state.selectedColor}`);
    } catch (error) {
      setStatus(`Не удалось поставить пиксель: ${error.message}`);
    }
  }

  async function registerCurrentUser() {
    state.currentUser.nickname = sanitizeNickname(state.nickname) || state.currentUser.nickname;
    try {
      await state.adapter.registerUser(state.currentUser);
      state.users = await state.adapter.getUsers();
      validateBanState();
    } catch (error) {
      setStatus(`Пользователь не зарегистрирован: ${error.message}`);
    }
  }

  function updateCooldownUi() {
    const now = Date.now();
    const totalMs = (CONFIG.cooldownSeconds || 5) * 1000;
    const left = Math.max(0, state.cooldownUntil - now);
    const progress = left === 0 ? 1 : 1 - left / totalMs;
    els.cooldownFill.style.width = `${Math.max(0, Math.min(100, progress * 100))}%`;

    const current = state.users.find((user) => user.id === state.currentUser.id);
    if (current && current.is_banned) {
      els.cooldownLabel.textContent = "Бан";
      els.placePixelBtn.disabled = true;
      return;
    }

    if (left === 0) {
      els.cooldownLabel.textContent = "Готово";
      els.placePixelBtn.disabled = false;
    } else {
      els.cooldownLabel.textContent = `${(left / 1000).toFixed(1)} сек`;
      els.placePixelBtn.disabled = true;
    }
  }

  function onCanvasMove(event) {
    const point = getCanvasPixel(event);
    if (!point) {
      return;
    }
    state.hoverX = point.x;
    state.hoverY = point.y;
    els.hoverLabel.textContent = `x: ${point.x}, y: ${point.y}`;
    els.previewLabel.textContent = `Превью цвета ${state.selectedColor}`;
    renderBoard();
  }

  function getCanvasPixel(event) {
    const rect = els.canvas.getBoundingClientRect();
    const scaleX = BOARD_WIDTH / rect.width;
    const scaleY = BOARD_HEIGHT / rect.height;
    const x = Math.floor((event.clientX - rect.left) * scaleX);
    const y = Math.floor((event.clientY - rect.top) * scaleY);
    if (x < 0 || y < 0 || x >= BOARD_WIDTH || y >= BOARD_HEIGHT) {
      return null;
    }
    return { x, y };
  }

  function setZoom(nextZoom) {
    state.zoom = Math.max(0.5, Math.min(8, Number(nextZoom.toFixed(2))));
    applyZoom();
  }

  function applyZoom() {
    els.canvas.style.width = `${BOARD_WIDTH * state.zoom}px`;
    els.canvas.style.height = `${BOARD_HEIGHT * state.zoom}px`;
    els.zoomLabel.textContent = `Масштаб ${state.zoom.toFixed(2)}x`;
    renderMinimap();
  }

  function centerCanvasView() {
    const left = (els.canvas.clientWidth - els.viewport.clientWidth) / 2;
    const top = (els.canvas.clientHeight - els.viewport.clientHeight) / 2;
    els.viewport.scrollLeft = Math.max(0, left);
    els.viewport.scrollTop = Math.max(0, top);
  }

  function centerOnPixel(x, y) {
    const scaledX = x * state.zoom;
    const scaledY = y * state.zoom;
    els.viewport.scrollLeft = Math.max(0, scaledX - els.viewport.clientWidth / 2);
    els.viewport.scrollTop = Math.max(0, scaledY - els.viewport.clientHeight / 2);
  }

  function toggleReplayPanel() {
    state.replayOpen = !state.replayOpen;
    els.replayPanel.classList.toggle("hidden", !state.replayOpen);
    els.toggleReplayBtn.textContent = state.replayOpen ? "Скрыть реплей" : "Показать реплей";
    renderBoard();
  }

  async function unlockAdminMode() {
    const code = els.adminCodeInput.value.trim();
    if (!code || code !== CONFIG.adminCode) {
      setStatus("Неверный код администратора.");
      return;
    }
    state.adminUnlocked = true;
    els.adminStateLabel.textContent = "Админ-режим активен";
    els.adminPanelBody.classList.remove("hidden");
    state.users = await state.adapter.getUsers();
    renderUsersList();
  }

  function buildReplayPixels(index) {
    const items = [...state.history].reverse().slice(0, index + 1);
    const replayMap = new Map();
    items.forEach((pixel) => {
      replayMap.set(`${pixel.x}:${pixel.y}`, pixel);
    });
    return Array.from(replayMap.values());
  }

  function getFilteredHistory() {
    return state.history.filter((item) => {
      const matchesText = !state.historyFilterText || String(item.nickname || "").toLowerCase().includes(state.historyFilterText);
      const matchesColor = !state.historyFilterColor || String(item.color || "").toLowerCase() === state.historyFilterColor;
      return matchesText && matchesColor;
    });
  }

  function getFilteredUsers() {
    return state.users.filter((user) => {
      if (!state.userSearchText) {
        return true;
      }
      const nickname = String(user.nickname || "").toLowerCase();
      const id = String(user.id || "").toLowerCase();
      return nickname.includes(state.userSearchText) || id.includes(state.userSearchText);
    });
  }

  function loadSessionUser() {
    const raw = localStorage.getItem(STORAGE_KEYS.session);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (error) {
        console.warn("Не удалось прочитать сессию", error);
      }
    }
    const user = {
      id: crypto.randomUUID(),
      nickname: "Guest",
      created_at: new Date().toISOString()
    };
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(user));
    return user;
  }

  function readLocalPixels() {
    return parseJson(localStorage.getItem(STORAGE_KEYS.pixels), []);
  }

  function readLocalUsers() {
    return parseJson(localStorage.getItem(STORAGE_KEYS.users), []);
  }

  function parseJson(value, fallback) {
    if (!value) {
      return fallback;
    }
    try {
      return JSON.parse(value);
    } catch (error) {
      console.warn("Некорректный JSON в localStorage", error);
      return fallback;
    }
  }

  function sanitizeNickname(value) {
    return String(value || "")
      .replace(/\s+/g, " ")
      .replace(/[<>]/g, "")
      .trim()
      .slice(0, 24);
  }

  function setStatus(message) {
    els.statusLabel.textContent = message;
  }

  function formatDate(value) {
    if (!value) {
      return "нет данных";
    }
    return new Date(value).toLocaleString("ru-RU");
  }

  function hexToRgba(hex, alpha) {
    const normalized = hex.replace("#", "");
    const parsed = parseInt(normalized, 16);
    const r = (parsed >> 16) & 255;
    const g = (parsed >> 8) & 255;
    const b = parsed & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        existing.addEventListener("load", resolve, { once: true });
        existing.addEventListener("error", reject, { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }
})();
