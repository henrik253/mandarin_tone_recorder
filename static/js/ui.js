"use strict";

/*
 * Shared, framework-free helpers used by every page.
 *
 * - Pinyin: numbered pinyin from the backend ("wo3") rendered as tone marks
 *   ("wǒ") with tone colours, or kept as numbers (user preference).
 * - Contours: Chao tone-letter shapes as inline SVG.
 * - Speech: browser speech synthesis with a Mandarin voice, when the device
 *   has one. Nothing is sent to this site's server.
 * - Shortcuts: single-key shortcuts that ignore form fields and modifiers.
 */
(function () {
  document.documentElement.classList.add("has-js");

  const MTR = (window.MTR = window.MTR || {});

  /* ------------------------------------------------------------- network */

  MTR.csrfToken = function csrfToken() {
    const match = document.cookie.match(/(?:^|; )csrftoken=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  };

  /**
   * POST and return parsed JSON. The participant/login decorators answer an
   * expired session with a redirect to an HTML page, which fetch follows
   * silently; treat that as an expired session instead of "success".
   */
  MTR.postJSON = async function postJSON(url, { body, headers } = {}) {
    let response;
    try {
      response = await fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers: { "X-CSRFToken": MTR.csrfToken(), ...(headers || {}) },
        body,
      });
    } catch (networkError) {
      throw new Error("Could not reach the server. Check your connection and try again.");
    }
    const isJSON = (response.headers.get("content-type") || "").includes("application/json");
    if (response.redirected || !isJSON) {
      if (response.status === 403) {
        throw new Error("This page is out of date. Reload it and try again.");
      }
      if (response.redirected || response.ok) {
        throw new Error("Your session has expired. Reload the page to continue.");
      }
      throw new Error(`The server could not handle that request (status ${response.status}).`);
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error || `Request failed with status ${response.status}.`);
    }
    return payload;
  };

  /* -------------------------------------------------------------- pinyin */

  const MARKS = {
    a: "āáǎà",
    e: "ēéěè",
    i: "īíǐì",
    o: "ōóǒò",
    u: "ūúǔù",
    ü: "ǖǘǚǜ",
  };
  const SYLLABLE = /^([a-zü]+|[a-z]*(?:u:|v)[a-z]*)([0-5])$/i;

  /** Return the tone (1-5) of a numbered pinyin token, or null. */
  MTR.toneOf = function toneOf(token) {
    const match = SYLLABLE.exec(token);
    if (!match || token.length > 8) return null;
    const tone = Number(match[2]);
    return tone === 0 ? 5 : tone;
  };

  /** "lv4" -> "lǜ", "hao3" -> "hǎo", "de5" -> "de". Non-syllables pass through. */
  MTR.toMarked = function toMarked(token) {
    const match = SYLLABLE.exec(token);
    if (!match || token.length > 8) return token;
    const base = match[1].replace(/u:|v/g, "ü").replace(/U:|V/g, "Ü");
    const tone = Number(match[2]);
    if (tone === 0 || tone === 5) return base;

    const lower = base.toLowerCase();
    let index = lower.indexOf("a");
    if (index < 0) index = lower.indexOf("e");
    if (index < 0) index = lower.indexOf("ou");
    if (index < 0) {
      for (let i = lower.length - 1; i >= 0; i -= 1) {
        if ("iouü".includes(lower[i])) {
          index = i;
          break;
        }
      }
    }
    if (index < 0) return base;
    const vowel = lower[index];
    const marked = MARKS[vowel][tone - 1];
    const glyph = base[index] === vowel ? marked : marked.toUpperCase();
    return base.slice(0, index) + glyph + base.slice(index + 1);
  };

  const STYLE_KEY = "mtr.pinyinStyle";

  MTR.pinyinStyle = function pinyinStyle() {
    try {
      return localStorage.getItem(STYLE_KEY) === "numbers" ? "numbers" : "marks";
    } catch (error) {
      return "marks";
    }
  };

  /**
   * Render an element whose text is numbered pinyin into tone-coloured
   * syllables. The original text is kept in data-pinyin-source so the
   * element can be re-rendered when the style preference changes.
   */
  MTR.renderPinyin = function renderPinyin(element, style = MTR.pinyinStyle()) {
    if (!element) return;
    if (element.dataset.pinyinSource === undefined) {
      element.dataset.pinyinSource = element.textContent.trim().replace(/\s+/g, " ");
    }
    const source = element.dataset.pinyinSource;
    element.textContent = "";
    if (!source) return;
    element.setAttribute("lang", "zh-Latn-pinyin");
    for (const part of source.split(/(\s+)/)) {
      if (!part) continue;
      const tone = MTR.toneOf(part);
      if (tone === null) {
        element.append(document.createTextNode(part));
        continue;
      }
      const span = document.createElement("span");
      span.className = `py tone-${tone}`;
      span.textContent = style === "numbers" ? part : MTR.toMarked(part);
      element.append(span);
    }
  };

  MTR.renderAllPinyin = function renderAllPinyin(root = document) {
    for (const element of root.querySelectorAll("[data-pinyin-render]")) {
      MTR.renderPinyin(element);
    }
  };

  function syncStyleToggles() {
    const style = MTR.pinyinStyle();
    for (const button of document.querySelectorAll("[data-pinyin-style]")) {
      button.setAttribute("aria-pressed", String(button.dataset.pinyinStyle === style));
    }
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-pinyin-style]");
    if (!button) return;
    try {
      localStorage.setItem(STYLE_KEY, button.dataset.pinyinStyle);
    } catch (error) {
      /* Private mode: preference lasts for this page only. */
    }
    syncStyleToggles();
    MTR.renderAllPinyin();
    document.dispatchEvent(new CustomEvent("mtr:pinyin-style"));
  });

  /* ------------------------------------------------------------ contours */

  const CONTOURS = {
    1: "M6 6H42",
    2: "M6 20C20 19 32 14 42 6",
    3: "M6 27C14 34 22 36 28 33S38 20 42 13",
    4: "M6 6C18 10 32 22 42 34",
    5: "M21 27H27",
  };

  MTR.TONE_NAMES = {
    1: "high and level",
    2: "rising",
    3: "dipping",
    4: "falling",
    5: "neutral",
  };

  MTR.contourSVG = function contourSVG(tone) {
    const path = CONTOURS[tone] || CONTOURS[5];
    return (
      '<svg class="contour" viewBox="0 0 48 40" aria-hidden="true" focusable="false">' +
      '<path class="contour-guide" d="M2 6H46M2 34H46"/>' +
      `<path class="contour-line" d="${path}"/></svg>`
    );
  };

  /** Prepare contour lines for a stroke-draw animation. */
  MTR.primeContour = function primeContour(line) {
    if (!line || typeof line.getTotalLength !== "function") return;
    const total = line.getTotalLength();
    if (!total) return;
    const length = Math.ceil(total) + 1;
    line.style.setProperty("--len", String(length));
    line.style.strokeDasharray = String(length);
  };

  MTR.drawContour = function drawContour(line) {
    if (!line) return;
    MTR.primeContour(line);
    line.classList.remove("is-drawing");
    // Restart the keyframe animation on repeat taps.
    void line.getBoundingClientRect();
    line.classList.add("is-drawing");
  };

  /* -------------------------------------------------------------- speech */

  function pickVoice(voices) {
    const mandarin = voices.filter(
      (voice) => /^(zh|cmn)/i.test(voice.lang) && !/(HK|yue)/i.test(voice.lang),
    );
    const score = (voice) =>
      (/(CN|Hans)/i.test(voice.lang) ? 4 : 0) +
      (/(TW|Hant)/i.test(voice.lang) ? 2 : 0) +
      (voice.localService ? 1 : 0);
    return mandarin.sort((a, b) => score(b) - score(a))[0] || null;
  }

  const voiceReady = new Promise((resolve) => {
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      resolve(null);
      return;
    }
    const attempt = () => {
      const voice = pickVoice(window.speechSynthesis.getVoices());
      if (voice) resolve(voice);
      return Boolean(voice);
    };
    if (attempt()) return;
    window.speechSynthesis.addEventListener("voiceschanged", attempt);
    window.setTimeout(() => resolve(pickVoice(window.speechSynthesis.getVoices())), 2500);
  });

  let activeSpeaker = null;

  MTR.speech = {
    ready: voiceReady,
    cancel() {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      if (activeSpeaker) activeSpeaker.classList.remove("is-speaking");
      activeSpeaker = null;
    },
    async speak(text, { rate = 0.9, source = null } = {}) {
      const voice = await voiceReady;
      if (!voice || !text) return false;
      MTR.speech.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      utterance.rate = rate;
      if (source) {
        activeSpeaker = source;
        source.classList.add("is-speaking");
        const clear = () => {
          source.classList.remove("is-speaking");
          if (activeSpeaker === source) activeSpeaker = null;
        };
        utterance.onend = clear;
        utterance.onerror = clear;
      }
      window.speechSynthesis.speak(utterance);
      return true;
    },
  };

  function speakTextFor(button) {
    if (button.dataset.speak) return button.dataset.speak;
    const target = button.dataset.speakFrom && document.querySelector(button.dataset.speakFrom);
    if (!target) return "";
    return target.dataset.speakText || target.getAttribute("aria-label") || target.textContent;
  }

  voiceReady.then((voice) => {
    for (const element of document.querySelectorAll("[data-needs-voice]")) {
      element.hidden = !voice;
    }
    for (const element of document.querySelectorAll("[data-no-voice]")) {
      element.hidden = Boolean(voice);
    }
    document.documentElement.classList.toggle("has-voice", Boolean(voice));
  });

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-speak], [data-speak-from]");
    if (!button) return;
    const rate = Number(button.dataset.rate || 0.9);
    MTR.speech.speak(speakTextFor(button).trim(), { rate, source: button });
  });

  /* Home: tone tiles draw their contour and speak, if a voice exists. */
  document.addEventListener("click", (event) => {
    const tile = event.target.closest("[data-tone-demo]");
    if (!tile) return;
    MTR.drawContour(tile.querySelector(".contour-line"));
    tile.classList.add("is-playing");
    window.setTimeout(() => tile.classList.remove("is-playing"), 700);
  });

  /* ----------------------------------------------------------- shortcuts */

  /**
   * Register a single-key shortcut handler. Ignores typing in form fields
   * and any key combined with Ctrl/Cmd/Alt so browser shortcuts still work.
   */
  MTR.onShortcut = function onShortcut(handler) {
    document.addEventListener("keydown", (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.isComposing) return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }
      handler(event);
    });
  };

  /** True when Enter/Space on the focused element already means something. */
  MTR.focusIsInteractive = function focusIsInteractive() {
    const active = document.activeElement;
    return Boolean(
      active && active !== document.body && active.closest("button, a, summary, [role='button']"),
    );
  };

  /** Turn a getUserMedia error into a message that says how to recover. */
  MTR.microphoneErrorMessage = function microphoneErrorMessage(error) {
    switch (error && error.name) {
      case "NotAllowedError":
      case "SecurityError":
        return "Microphone access is blocked. Allow it from the icon in your browser's address bar, then try again.";
      case "NotFoundError":
      case "OverconstrainedError":
        return "No microphone was found. Connect one, then try again.";
      case "NotReadableError":
      case "AbortError":
        return "Your microphone is busy in another app. Close that app, then try again.";
      default:
        return (error && error.message) || "The microphone could not be started.";
    }
  };

  MTR.formatClock = function formatClock(totalSeconds) {
    const bounded = Math.max(0, Math.floor(totalSeconds));
    const minutes = Math.floor(bounded / 60);
    const seconds = String(bounded % 60).padStart(2, "0");
    return `${minutes}:${seconds}`;
  };

  /* ---------------------------------------------------------------- init */

  function init() {
    syncStyleToggles();
    MTR.renderAllPinyin();
    for (const line of document.querySelectorAll("[data-prime-contours] .contour-line")) {
      MTR.primeContour(line);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
