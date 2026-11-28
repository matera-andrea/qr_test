/* --------------------------------------------------------------------------
   qr_test — client-side access-code QR generator
   -------------------------------------------------------------------------- */

(function () {
  'use strict';

  var DEFAULT_PREFIX = '30891';
  var MAX_PREFIX = 24;
  var STORAGE_PREFIX = 'qr_test-prefix';
  var STORAGE_THEME = 'qr_test-theme';
  var QUIET_ZONE = 4;
  var SCREEN_TARGET = 1024;
  var EXPORT_SIZE = 1200;
  var EXPORT_QR_SCALE = 0.84;
  var ERROR_CORRECTION = 'M';
  var LIVE_TTL_MS = 10000;
  var LIVE_TICK_MS = 250;

  var el = {};
  var dateFormatter = null;
  var timeFormatter = null;

  var state = {
    mode: 'live',
    prefix: DEFAULT_PREFIX,
    manualDate: '',
    manualTime: '',
    displayed: null,
    liveDate: null,
    liveExpiresAt: 0,
    livePrefix: '',
    lastQrPayload: null,
    timerId: null,
    wakeLock: null,
    wakeLockPending: false,
    toastTimer: null,
    theme: 'light',
    themeStored: false,
    shareSupported: false,
    frozen: false
  };

  try {
    dateFormatter = new Intl.DateTimeFormat('it-IT', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
    timeFormatter = new Intl.DateTimeFormat('it-IT', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short'
    });
  } catch (error) {
    dateFormatter = null;
    timeFormatter = null;
  }

  /* ------------------------------------------------------------------------
     Small utilities
     ------------------------------------------------------------------------ */

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function pad4(value) {
    var text = String(value);
    while (text.length < 4) text = '0' + text;
    return text;
  }

  function countDigits(value) {
    var matches = String(value).match(/\d/g);
    return matches ? matches.length : 0;
  }

  function sanitizePrefix(value) {
    return String(value == null ? '' : value).replace(/\D/g, '').slice(0, MAX_PREFIX);
  }

  function isPrefixValid() {
    return /^\d{1,24}$/.test(state.prefix);
  }

  function timestampFor(date) {
    return (
      pad4(date.getFullYear()) +
      pad2(date.getMonth() + 1) +
      pad2(date.getDate()) +
      pad2(date.getHours()) +
      pad2(date.getMinutes()) +
      pad2(date.getSeconds())
    );
  }

  function floorToSecond(date) {
    return new Date(date.getTime() - date.getMilliseconds());
  }

  function dateInputValue(date) {
    return (
      pad4(date.getFullYear()) +
      '-' +
      pad2(date.getMonth() + 1) +
      '-' +
      pad2(date.getDate())
    );
  }

  function timeInputValue(date) {
    return pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds());
  }

  function formatHuman(date) {
    if (!date) return '—';
    if (dateFormatter && timeFormatter) {
      try {
        return dateFormatter.format(date) + ', ' + timeFormatter.format(date);
      } catch (error) {
        /* fall through to the native formatter */
      }
    }
    try {
      return date.toLocaleString('it-IT');
    } catch (error) {
      return '—';
    }
  }

  function escapeXml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function caretAfterDigits(text, digitCount) {
    if (digitCount <= 0) return 0;
    var seen = 0;
    for (var index = 0; index < text.length; index += 1) {
      if (/\d/.test(text.charAt(index))) {
        seen += 1;
        if (seen === digitCount) return index + 1;
      }
    }
    return text.length;
  }

  function setFieldError(input, errorNode, message) {
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      errorNode.textContent = message;
      errorNode.hidden = false;
    } else {
      input.removeAttribute('aria-invalid');
      errorNode.textContent = '';
      errorNode.hidden = true;
    }
  }

  /* ------------------------------------------------------------------------
     Local storage, safely
     ------------------------------------------------------------------------ */

  function loadStoredPrefix() {
    try {
      var raw = window.localStorage.getItem(STORAGE_PREFIX);
      if (raw !== null) {
        var clean = sanitizePrefix(raw);
        if (clean) return clean;
      }
    } catch (error) {
      /* localStorage can be unavailable; the default is fine */
    }
    return DEFAULT_PREFIX;
  }

  function persistPrefix(value) {
    try {
      window.localStorage.setItem(STORAGE_PREFIX, value);
    } catch (error) {
      /* ignore quota / privacy mode failures */
    }
  }

  function getStoredTheme() {
    try {
      var value = window.localStorage.getItem(STORAGE_THEME);
      if (value === 'light' || value === 'dark') return value;
    } catch (error) {
      /* ignore */
    }
    return null;
  }

  /* ------------------------------------------------------------------------
     Theme
     ------------------------------------------------------------------------ */

  function applyTheme(persist) {
    var dark = state.theme === 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);

    if (persist) {
      try {
        window.localStorage.setItem(STORAGE_THEME, state.theme);
      } catch (error) {
        /* ignore */
      }
    }

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0D1512' : '#F3EFE4');

    var label = dark ? 'Attiva tema chiaro' : 'Attiva tema scuro';
    el.themeToggle.setAttribute('aria-label', label);
    el.themeToggle.setAttribute('title', label);
  }

  function setupTheme() {
    var stored = getStoredTheme();
    state.themeStored = stored !== null;
    state.theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(false);

    el.themeToggle.addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      state.themeStored = true;
      applyTheme(true);
    });

    if (window.matchMedia) {
      var media = window.matchMedia('(prefers-color-scheme: dark)');
      var onSystemChange = function (event) {
        if (state.themeStored) return;
        state.theme = event.matches ? 'dark' : 'light';
        applyTheme(false);
      };
      if (media.addEventListener) {
        media.addEventListener('change', onSystemChange);
      } else if (media.addListener) {
        media.addListener(onSystemChange);
      }
    }

    window.addEventListener('storage', function (event) {
      if (event.key !== STORAGE_THEME) return;
      var value = getStoredTheme();
      if (value === 'light' || value === 'dark') {
        state.theme = value;
        state.themeStored = true;
        applyTheme(false);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Manual date & time validation
     ------------------------------------------------------------------------ */

  function buildLocalDate(year, month, day, hours, minutes, seconds) {
    var date = new Date(2000, 0, 1, 12, 0, 0, 0);
    date.setFullYear(year, month - 1, day);
    date.setHours(hours, minutes, seconds, 0);

    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day ||
      date.getHours() !== hours ||
      date.getMinutes() !== minutes ||
      date.getSeconds() !== seconds
    ) {
      return null;
    }
    return date;
  }

  function evaluateManualState() {
    var dateError = null;
    var timeError = null;
    var resultDate = null;

    var dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(state.manualDate);
    var year = 0;
    var month = 0;
    var day = 0;

    if (!dateMatch) {
      dateError = 'Scegli una data.';
    } else {
      year = Number(dateMatch[1]);
      month = Number(dateMatch[2]);
      day = Number(dateMatch[3]);

      if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
        dateError = 'Inserisci una data valida.';
      } else {
        var probe = new Date(2000, 0, 1, 12, 0, 0, 0);
        probe.setFullYear(year, month - 1, day);
        if (
          probe.getFullYear() !== year ||
          probe.getMonth() !== month - 1 ||
          probe.getDate() !== day
        ) {
          dateError = 'Inserisci una data valida.';
        }
      }
    }

    var timeMatch = /^(\d{2}):(\d{2}):(\d{2})$/.exec(state.manualTime);
    var hours = 0;
    var minutes = 0;
    var seconds = 0;

    if (!timeMatch) {
      timeError = 'Completa l\'orario in formato HH:MM:SS.';
    } else {
      hours = Number(timeMatch[1]);
      minutes = Number(timeMatch[2]);
      seconds = Number(timeMatch[3]);

      if (hours > 23 || minutes > 59 || seconds > 59) {
        timeError = 'Orario non valido: usa 00-23 per le ore e 00-59 per minuti e secondi.';
      }
    }

    if (!dateError && !timeError) {
      resultDate = buildLocalDate(year, month, day, hours, minutes, seconds);
      if (!resultDate) {
        timeError = 'Quest\'ora non esiste nel fuso locale per il cambio dell\'ora legale.';
      }
    }

    return {
      date: resultDate,
      dateError: dateError,
      timeError: timeError
    };
  }

  /* ------------------------------------------------------------------------
     Input masks
     ------------------------------------------------------------------------ */

  function handlePrefixInput() {
    var input = el.prefix;
    var raw = input.value;
    var caret = input.selectionStart;
    if (caret === null) caret = raw.length;

    var digitsBeforeCaret = countDigits(raw.slice(0, caret));
    var clean = sanitizePrefix(raw);

    input.value = clean;
    var position = Math.min(digitsBeforeCaret, clean.length);
    try {
      input.setSelectionRange(position, position);
    } catch (error) {
      /* some mobile browsers do not implement selectionStart */
    }

    if (clean !== state.prefix) {
      state.prefix = clean;
      persistPrefix(clean);
      resetLiveWindow();
      refresh();
    }
  }

  function handleTimeInput() {
    var input = el.manualTime;
    var raw = input.value;
    var caret = input.selectionStart;
    if (caret === null) caret = raw.length;

    var digitsBeforeCaret = countDigits(raw.slice(0, caret));
    var digits = raw.replace(/\D/g, '').slice(0, 6);
    var formatted = formatTimeDigits(digits);

    input.value = formatted;
    var position = caretAfterDigits(formatted, digitsBeforeCaret);
    try {
      input.setSelectionRange(position, position);
    } catch (error) {
      /* ignore */
    }

    if (formatted !== state.manualTime) {
      state.manualTime = formatted;
      state.frozen = false;
      refresh();
    }
  }

  function formatTimeDigits(digits) {
    var output = digits.slice(0, 2);
    if (digits.length > 2) output += ':' + digits.slice(2, 4);
    if (digits.length > 4) output += ':' + digits.slice(4, 6);
    return output;
  }

  function handleTimeKeydown(event) {
    if (event.key !== 'Backspace') return;
    var input = el.manualTime;
    if (input.selectionStart !== input.selectionEnd) return;

    var caret = input.selectionStart;
    if (caret === 3 || caret === 6) {
      event.preventDefault();
      input.setSelectionRange(caret - 1, caret - 1);
    }
  }

  /* ------------------------------------------------------------------------
     State transitions
     ------------------------------------------------------------------------ */

  function fillManual(date) {
    state.manualDate = dateInputValue(date);
    state.manualTime = timeInputValue(date);
    el.manualDate.value = state.manualDate;
    el.manualTime.value = state.manualTime;
  }

  function updateModeUi() {
    var manual = state.mode === 'manual';
    el.modeLive.checked = !manual;
    el.modeManual.checked = manual;
    el.livePanel.hidden = manual;
    el.manualPanel.hidden = !manual;
    el.manualDate.disabled = !manual;
    el.manualTime.disabled = !manual;
  }

  function handleModeChange() {
    var next = el.modeManual.checked ? 'manual' : 'live';
    if (next === state.mode) return;

    if (next === 'manual') {
      fillManual(new Date());
      state.frozen = false;
    }

    state.mode = next;
    updateModeUi();

    if (next === 'live') {
      resetLiveWindow();
      refresh();
      startTicking();
    } else {
      stopTicking();
      releaseWakeLock();
      refresh();
    }
  }

  function freezeCurrent() {
    if (!state.displayed) return;

    var frozenDate = new Date(state.displayed.date.getTime());
    fillManual(frozenDate);
    state.mode = 'manual';
    state.frozen = true;
    updateModeUi();
    stopTicking();
    releaseWakeLock();
    refresh();

    el.modeManual.focus();
    showToast('Istante fissato. Il codice resta fermo finché non torni in Adesso.');
  }

  function useCurrentTime() {
    fillManual(new Date());
    state.frozen = false;
    refresh();
    showToast('Ora attuale caricata.');
  }

  function handleDateInput() {
    var value = el.manualDate.value;
    if (value === state.manualDate) return;
    state.manualDate = value;
    state.frozen = false;
    refresh();
  }

  /* ------------------------------------------------------------------------
     Live clock & wake lock
     ------------------------------------------------------------------------ */

  function resetLiveWindow() {
    state.liveDate = null;
    state.liveExpiresAt = 0;
    state.livePrefix = '';
  }

  function liveSecondsRemaining() {
    if (!state.liveDate) return 0;
    return Math.max(0, Math.ceil((state.liveExpiresAt - Date.now()) / 1000));
  }

  function startTicking() {
    stopTicking();
    if (state.mode !== 'live' || document.hidden) return;

    tick();
    requestWakeLock();
    state.timerId = window.setInterval(tick, LIVE_TICK_MS);
  }

  function stopTicking() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function tick() {
    if (state.mode !== 'live' || document.hidden) return;
    if (!isPrefixValid()) return;
    refresh();
  }

  function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    if (state.mode !== 'live' || document.hidden) return;
    if (state.wakeLock || state.wakeLockPending) return;

    state.wakeLockPending = true;
    try {
      navigator.wakeLock.request('screen').then(function (lock) {
        state.wakeLockPending = false;
        if (state.mode !== 'live' || document.hidden) {
          try {
            lock.release();
          } catch (error) {
            /* ignore */
          }
          return;
        }
        state.wakeLock = lock;
        lock.addEventListener('release', function () {
          if (state.wakeLock === lock) state.wakeLock = null;
        });
      }).catch(function () {
        state.wakeLockPending = false;
      });
    } catch (error) {
      state.wakeLockPending = false;
    }
  }

  function releaseWakeLock() {
    var lock = state.wakeLock;
    if (!lock) return;
    state.wakeLock = null;
    try {
      var result = lock.release();
      if (result && typeof result.catch === 'function') result.catch(function () {});
    } catch (error) {
      /* ignore */
    }
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      stopTicking();
      releaseWakeLock();
      return;
    }

    if (state.mode === 'live') {
      startTicking();
    }
  }

  /* ------------------------------------------------------------------------
     Rendering
     ------------------------------------------------------------------------ */

  function refresh() {
    var manualState = state.mode === 'manual' ? evaluateManualState() : null;
    syncPrefixState();
    syncManualErrors(manualState);

    var next = null;
    if (isPrefixValid()) {
      if (state.mode === 'live') {
        var now = Date.now();
        if (!state.liveDate || state.livePrefix !== state.prefix || now >= state.liveExpiresAt) {
          state.liveDate = floorToSecond(new Date(now));
          state.liveExpiresAt = now + LIVE_TTL_MS;
          state.livePrefix = state.prefix;
        }

        next = {
          payload: state.prefix + timestampFor(state.liveDate),
          date: new Date(state.liveDate.getTime())
        };
      } else if (manualState && manualState.date) {
        next = {
          payload: state.prefix + timestampFor(manualState.date),
          date: manualState.date
        };
      }
    }

    state.displayed = next;
    updateDisplay(manualState);
    syncQr(next, manualState);
  }

  function syncPrefixState() {
    var valid = isPrefixValid();
    el.prefixCount.textContent = state.prefix.length + ' / ' + MAX_PREFIX;
    el.prefixCount.classList.toggle('is-max', state.prefix.length === MAX_PREFIX);

    if (valid) {
      el.prefix.removeAttribute('aria-invalid');
      el.prefixError.textContent = '';
      el.prefixError.hidden = true;
    } else {
      el.prefix.setAttribute('aria-invalid', 'true');
      // sanitizePrefix() leaves only digits, so empty is the only invalid state.
      el.prefixError.textContent = 'Inserisci almeno una cifra per il prefisso.';
      el.prefixError.hidden = false;
    }
  }

  function syncManualErrors(manualState) {
    var active = state.mode === 'manual' && manualState;
    setFieldError(el.manualDate, el.dateError, active ? manualState.dateError : null);
    setFieldError(el.manualTime, el.timeError, active ? manualState.timeError : null);

    if (manualState && manualState.date) {
      el.dateHelp.textContent = dateFormatter
        ? dateFormatter.format(manualState.date)
        : state.manualDate;
    } else {
      el.dateHelp.textContent = 'Data locale del dispositivo.';
    }
  }

  function updateDisplay(manualState) {
    var displayed = state.displayed;

    if (displayed) {
      el.payloadPrefix.hidden = false;
      el.payloadTime.hidden = false;
      el.payloadPlaceholder.hidden = true;
      el.payloadPrefix.textContent = state.prefix;
      el.payloadTime.textContent = displayed.payload.slice(state.prefix.length);
      el.payload.classList.remove('is-empty');

      var human = formatHuman(displayed.date);
      el.humanTimeText.textContent = human;
      el.qrFrame.setAttribute(
        'aria-label',
        'Codice QR per il prefisso ' + state.prefix +
          ', generato per ' + human +
          '. Contiene ' + displayed.payload.length + ' cifre.'
      );
      setActionsEnabled(true);
    } else {
      el.payloadPrefix.hidden = true;
      el.payloadTime.hidden = true;
      el.payloadPlaceholder.hidden = false;
      el.payload.classList.add('is-empty');
      el.humanTimeText.textContent = '—';
      el.qrFrame.setAttribute(
        'aria-label',
        'Codice QR non disponibile. Controlla il prefisso e, se presente, la data e l\'ora.'
      );
      setActionsEnabled(false);
    }

    syncStatus();
  }

  function syncStatus() {
    var status = 'waiting';
    var label = 'In attesa';

    if (state.displayed) {
      if (state.mode === 'live') {
        status = 'live';
        label = 'In diretta · ' + liveSecondsRemaining() + 's';
      } else if (state.frozen) {
        status = 'frozen';
        label = 'Fermo';
      } else {
        status = 'manual';
        label = 'Manuale';
      }
    }

    el.statusBadge.setAttribute('data-state', status);
    el.statusText.textContent = label;
  }

  function setActionsEnabled(enabled) {
    el.downloadPng.disabled = !enabled;
    el.downloadSvg.disabled = !enabled;
    el.copyBtn.disabled = !enabled;
    el.freezeBtn.disabled = !enabled;
    if (state.shareSupported) el.shareBtn.disabled = !enabled;
  }

  function emptyQrMessage(manualState) {
    if (!isPrefixValid()) {
      return 'Inserisci un prefisso valido per generare il codice.';
    }
    if (state.mode === 'manual' && manualState) {
      if (manualState.dateError) return 'Scegli una data valida per generare il codice.';
      if (manualState.timeError) return 'Completa l\'orario per generare il codice.';
    }
    return 'Il codice non è disponibile.';
  }

  function syncQr(next, manualState) {
    if (!next) {
      state.lastQrPayload = null;
      el.qrCanvas.hidden = true;
      el.qrEmpty.hidden = false;
      el.qrEmptyText.textContent = emptyQrMessage(manualState);
      return;
    }

    if (state.lastQrPayload !== next.payload) {
      var painted = drawScreenQr(next.payload);
      if (!painted) {
        state.lastQrPayload = null;
        el.qrCanvas.hidden = true;
        el.qrEmpty.hidden = false;
        el.qrEmptyText.textContent = 'Non è stato possibile generare il codice QR.';
        return;
      }
      state.lastQrPayload = next.payload;
    }

    el.qrEmpty.hidden = true;
    el.qrCanvas.hidden = false;
  }

  /* ------------------------------------------------------------------------
     QR generation
     ------------------------------------------------------------------------ */

  function generateQr(text) {
    if (typeof window.qrcode !== 'function') {
      throw new Error('QR library unavailable');
    }
    var qr = window.qrcode(0, ERROR_CORRECTION);
    qr.addData(text, 'Numeric');
    qr.make();
    return qr;
  }

  function paintQr(canvas, qr, targetSize, exactSize) {
    var count = qr.getModuleCount();
    var totalModules = count + QUIET_ZONE * 2;
    var modulePx = exactSize
      ? Math.floor((targetSize * EXPORT_QR_SCALE) / totalModules)
      : Math.ceil(targetSize / totalModules);
    if (modulePx < 1) modulePx = 1;

    var size = exactSize ? targetSize : modulePx * totalModules;
    canvas.width = size;
    canvas.height = size;

    var context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is unavailable');

    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, size, size);

    var qrSize = modulePx * totalModules;
    var offset = Math.floor((size - qrSize) / 2);
    var start = offset + QUIET_ZONE * modulePx;

    context.fillStyle = '#000000';
    for (var row = 0; row < count; row += 1) {
      for (var column = 0; column < count; column += 1) {
        if (qr.isDark(row, column)) {
          context.fillRect(
            start + column * modulePx,
            start + row * modulePx,
            modulePx,
            modulePx
          );
        }
      }
    }
  }

  function drawScreenQr(payload) {
    try {
      var qr = generateQr(payload);
      paintQr(el.qrCanvas, qr, SCREEN_TARGET, false);
      return true;
    } catch (error) {
      return false;
    }
  }

  /* ------------------------------------------------------------------------
     Exports & clipboard
     ------------------------------------------------------------------------ */

  function getSnapshot() {
    if (!state.displayed) return null;
    return {
      payload: state.displayed.payload,
      date: new Date(state.displayed.date.getTime()),
      prefix: state.prefix
    };
  }

  function buildFilename(snapshot, extension) {
    var date = snapshot.date;
    return (
      'qr_test-' +
      snapshot.prefix +
      '-' +
      pad4(date.getFullYear()) +
      pad2(date.getMonth() + 1) +
      pad2(date.getDate()) +
      '-' +
      pad2(date.getHours()) +
      pad2(date.getMinutes()) +
      pad2(date.getSeconds()) +
      '.' +
      extension
    );
  }

  function dataUrlToBlob(dataUrl) {
    var pieces = dataUrl.split(',');
    var mimeMatch = pieces[0].match(/:(.*?);/);
    var mime = mimeMatch ? mimeMatch[1] : 'image/png';
    var binary = window.atob(pieces[1]);
    var length = binary.length;
    var bytes = new Uint8Array(length);
    for (var index = 0; index < length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new Blob([bytes], { type: mime });
  }

  function createPngBlob(snapshot, callback) {
    try {
      var qr = generateQr(snapshot.payload);
      var canvas = document.createElement('canvas');
      paintQr(canvas, qr, EXPORT_SIZE, true);

      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob(function (blob) {
          callback(blob);
        }, 'image/png');
      } else {
        callback(dataUrlToBlob(canvas.toDataURL('image/png')));
      }
    } catch (error) {
      callback(null);
    }
  }

  function createPngBlobSync(snapshot) {
    var qr = generateQr(snapshot.payload);
    var canvas = document.createElement('canvas');
    paintQr(canvas, qr, EXPORT_SIZE, true);
    return dataUrlToBlob(canvas.toDataURL('image/png'));
  }

  function triggerDownload(blob, filename) {
    var url = window.URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(function () {
      window.URL.revokeObjectURL(url);
    }, 1500);
  }

  function handleDownloadPng() {
    var snapshot = getSnapshot();
    if (!snapshot) return;

    createPngBlob(snapshot, function (blob) {
      if (!blob) {
        showToast('Non è stato possibile creare il file PNG.', true);
        return;
      }
      triggerDownload(blob, buildFilename(snapshot, 'png'));
      showToast('PNG scaricato.');
    });
  }

  function buildSvg(snapshot) {
    var qr = generateQr(snapshot.payload);
    var count = qr.getModuleCount();
    var totalModules = count + QUIET_ZONE * 2;
    var modulePx = Math.max(1, Math.floor((EXPORT_SIZE * EXPORT_QR_SCALE) / totalModules));
    var qrSize = modulePx * totalModules;
    var offset = Math.floor((EXPORT_SIZE - qrSize) / 2);
    var start = offset + QUIET_ZONE * modulePx;
    var path = [];

    for (var row = 0; row < count; row += 1) {
      for (var column = 0; column < count; column += 1) {
        if (qr.isDark(row, column)) {
          var x = start + column * modulePx;
          var y = start + row * modulePx;
          path.push('M' + x + ' ' + y + 'h' + modulePx + 'v' + modulePx + 'h-' + modulePx + 'z');
        }
      }
    }

    var description =
      'Codice QR di ' + snapshot.payload.length + ' cifre. ' +
      'Prefisso ' + snapshot.prefix + '. ' +
      'Data e ora locali: ' + formatHuman(snapshot.date) + '.';

    return (
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200" role="img" aria-labelledby="qr_test-title qr_test-desc">\n' +
      '  <title id="qr_test-title">Codice QR qr_test</title>\n' +
      '  <desc id="qr_test-desc">' + escapeXml(description) + '</desc>\n' +
      '  <rect width="1200" height="1200" fill="#FFFFFF"/>\n' +
      '  <path fill="#000000" shape-rendering="crispEdges" d="' + path.join('') + '"/>\n' +
      '</svg>\n'
    );
  }

  function handleDownloadSvg() {
    var snapshot = getSnapshot();
    if (!snapshot) return;

    try {
      var blob = new Blob([buildSvg(snapshot)], { type: 'image/svg+xml;charset=utf-8' });
      triggerDownload(blob, buildFilename(snapshot, 'svg'));
      showToast('SVG scaricato.');
    } catch (error) {
      showToast('Non è stato possibile creare il file SVG.', true);
    }
  }

  function copyWithFallback(text) {
    var previousFocus = document.activeElement;
    var textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.setAttribute('aria-hidden', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);

    var copied = false;
    try {
      copied = document.execCommand('copy');
    } catch (error) {
      copied = false;
    }

    document.body.removeChild(textarea);
    if (previousFocus && typeof previousFocus.focus === 'function') {
      try {
        previousFocus.focus();
      } catch (error) {
        /* ignore */
      }
    }

    if (copied) {
      showToast('Codice copiato negli appunti.');
    } else {
      showToast('Copia non riuscita. Seleziona il codice e copialo manualmente.', true);
    }
  }

  function handleCopy() {
    var snapshot = getSnapshot();
    if (!snapshot) return;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(snapshot.payload).then(function () {
        showToast('Codice copiato negli appunti.');
      }).catch(function () {
        copyWithFallback(snapshot.payload);
      });
    } else {
      copyWithFallback(snapshot.payload);
    }
  }

  function detectShareSupport() {
    state.shareSupported = false;
    if (
      typeof navigator.share !== 'function' ||
      typeof navigator.canShare !== 'function' ||
      typeof window.File !== 'function' ||
      typeof window.Blob !== 'function'
    ) {
      el.shareBtn.hidden = true;
      return;
    }

    try {
      var probe = new File([new Blob(['qr_test'], { type: 'image/png' })], 'qr_test.png', {
        type: 'image/png'
      });
      state.shareSupported = navigator.canShare({ files: [probe] }) === true;
    } catch (error) {
      state.shareSupported = false;
    }

    el.shareBtn.hidden = !state.shareSupported;
  }

  function handleShare() {
    var snapshot = getSnapshot();
    if (!snapshot || !state.shareSupported) return;

    el.shareBtn.disabled = true;

    var blob;
    try {
      blob = createPngBlobSync(snapshot);
    } catch (error) {
      el.shareBtn.disabled = false;
      showToast('Non è stato possibile preparare il codice da condividere.', true);
      return;
    }

    try {
      var file = new File([blob], buildFilename(snapshot, 'png'), { type: 'image/png' });
      var data = {
        files: [file],
        title: 'qr_test',
        text: 'Codice QR del ' + formatHuman(snapshot.date) + '.'
      };

      if (!navigator.canShare(data)) {
        el.shareBtn.disabled = !state.displayed;
        showToast('La condivisione del file non è disponibile.', true);
        return;
      }

      navigator.share(data).then(function () {
        el.shareBtn.disabled = !state.displayed;
      }).catch(function (error) {
        el.shareBtn.disabled = !state.displayed;
        if (error && error.name === 'AbortError') return;
        showToast('Condivisione non riuscita.', true);
      });
    } catch (error) {
      el.shareBtn.disabled = !state.displayed;
      showToast('Condivisione non disponibile.', true);
    }
  }

  /* ------------------------------------------------------------------------
     Toast
     ------------------------------------------------------------------------ */

  function showToast(message, isError) {
    el.toast.textContent = message;
    el.toast.classList.toggle('is-error', Boolean(isError));
    el.toast.classList.add('is-visible');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(function () {
      el.toast.classList.remove('is-visible');
    }, 3400);
  }

  /* ------------------------------------------------------------------------
     PWA registration
     ------------------------------------------------------------------------ */

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;

    var register = function () {
      navigator.serviceWorker.register('sw.js').catch(function () {
        /* offline enhancement only; the app still works without it */
      });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }

  /* ------------------------------------------------------------------------
     Initialisation
     ------------------------------------------------------------------------ */

  function cacheElements() {
    el.themeToggle = document.getElementById('theme-toggle');
    el.prefix = document.getElementById('prefix');
    el.prefixCount = document.getElementById('prefix-count');
    el.prefixError = document.getElementById('prefix-error');
    el.modeLive = document.getElementById('mode-live');
    el.modeManual = document.getElementById('mode-manual');
    el.livePanel = document.getElementById('live-panel');
    el.manualPanel = document.getElementById('manual-panel');
    el.manualDate = document.getElementById('manual-date');
    el.dateHelp = document.getElementById('date-help');
    el.dateError = document.getElementById('date-error');
    el.manualTime = document.getElementById('manual-time');
    el.timeError = document.getElementById('time-error');
    el.freezeBtn = document.getElementById('freeze-btn');
    el.useNowBtn = document.getElementById('use-now-btn');
    el.qrFrame = document.getElementById('qr-frame');
    el.qrCanvas = document.getElementById('qr-canvas');
    el.qrEmpty = document.getElementById('qr-empty');
    el.qrEmptyText = document.getElementById('qr-empty-text');
    el.statusBadge = document.getElementById('status-badge');
    el.statusText = document.getElementById('status-text');
    el.payload = document.getElementById('payload');
    el.payloadPrefix = document.getElementById('payload-prefix');
    el.payloadTime = document.getElementById('payload-time');
    el.payloadPlaceholder = document.getElementById('payload-placeholder');
    el.humanTimeText = document.getElementById('human-time-text');
    el.downloadPng = document.getElementById('download-png');
    el.downloadSvg = document.getElementById('download-svg');
    el.shareBtn = document.getElementById('share-btn');
    el.copyBtn = document.getElementById('copy-btn');
    el.toast = document.getElementById('toast');
  }

  function bindEvents() {
    el.prefix.addEventListener('input', handlePrefixInput);
    el.modeLive.addEventListener('change', handleModeChange);
    el.modeManual.addEventListener('change', handleModeChange);
    el.freezeBtn.addEventListener('click', freezeCurrent);
    el.manualDate.addEventListener('input', handleDateInput);
    el.manualDate.addEventListener('change', handleDateInput);
    el.manualTime.addEventListener('input', handleTimeInput);
    el.manualTime.addEventListener('keydown', handleTimeKeydown);
    el.useNowBtn.addEventListener('click', useCurrentTime);
    el.downloadPng.addEventListener('click', handleDownloadPng);
    el.downloadSvg.addEventListener('click', handleDownloadSvg);
    el.copyBtn.addEventListener('click', handleCopy);
    el.shareBtn.addEventListener('click', handleShare);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', function (event) {
      if (!event.persisted) return;
      if (state.mode === 'live') {
        startTicking();
      } else {
        refresh();
      }
    });
  }

  function init() {
    cacheElements();
    state.prefix = loadStoredPrefix();
    el.prefix.value = state.prefix;

    fillManual(new Date());
    setupTheme();
    updateModeUi();
    detectShareSupport();
    bindEvents();

    refresh();
    startTicking();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
