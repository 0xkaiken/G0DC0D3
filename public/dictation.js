'use strict';
(() => {
  const native = window.webkit?.messageHandlers?.dictation;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function normalizeWords(text) {
    return String(text || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .filter(Boolean);
  }

  function joinSegments(left, right) {
    const a = String(left || '').trim();
    const b = String(right || '').trim();
    if (!a) return b;
    if (!b) return a;
    const al = a.toLowerCase();
    const bl = b.toLowerCase();
    if (al.endsWith(bl)) return a;
    if (bl.startsWith(al)) return b;
    const joiner = /^[,.;:!?)]/.test(b) ? '' : ' ';
    return a + joiner + b;
  }

  function didResetUtterance(previous, incoming) {
    const prev = String(previous || '').trim();
    const next = String(incoming || '').trim();
    if (!prev || !next) return false;
    const prevWords = normalizeWords(prev);
    const nextWords = normalizeWords(next);
    if (!prevWords.length || !nextWords.length) return false;

    const checkCount = Math.min(2, prevWords.length, nextWords.length);
    let prefixMatches = 0;
    for (let i = 0; i < checkCount; i++) {
      if (
        prevWords[i] === nextWords[i] ||
        prevWords[i].startsWith(nextWords[i]) ||
        nextWords[i].startsWith(prevWords[i])
      ) {
        prefixMatches += 1;
      }
    }
    if (prefixMatches === checkCount && nextWords.length >= Math.max(1, prevWords.length - 2)) {
      return false;
    }
    const prevSet = new Set(prevWords);
    let shared = 0;
    for (const w of nextWords) {
      if (prevSet.has(w)) shared += 1;
    }
    const overlapRatio = shared / Math.max(1, Math.min(prevWords.length, nextWords.length));
    if (prevWords.length >= 3 && nextWords.length >= 2 && prefixMatches === 0 && overlapRatio < 0.25) {
      return true;
    }
    if (prev.length >= 6 && next.length < Math.floor(prev.length * 0.7) && prefixMatches === 0) {
      return true;
    }
    if (prevWords.length >= 3 && nextWords.length <= Math.max(2, Math.floor(prevWords.length / 2)) && prefixMatches === 0) {
      return true;
    }
    return false;
  }

  function createSessionState({ before = '', after = '' } = {}) {
    return {
      before: String(before),
      after: String(after),
      needsLeadingSpace: before.length > 0 && !/[\s(\[{'"`/-]$/.test(before),
      needsTrailingSpace: after.length > 0 && !/^[\s.,!?;:)\]}'"`]/.test(after),
      committed: '',
      live: '',
    };
  }

  function commitLive(state) {
    const trimmed = String(state.live || '').trim();
    if (trimmed) {
      state.committed = joinSegments(state.committed, trimmed);
    }
    state.live = '';
    return state;
  }

  function applyUpdate(state, incoming, { isFinal = false, lockPrevious = false } = {}) {
    const text = String(incoming || '').trim();
    if (lockPrevious) {
      commitLive(state);
    }
    if (!text) {
      // Never erase already-dictated text on an empty interim/pause event.
      if (state.live) commitLive(state);
      return state;
    }
    if (state.live && didResetUtterance(state.live, text)) {
      commitLive(state);
    }
    if (isFinal) {
      // Finalized chunk or full native transcript
      if (state.committed && text.toLowerCase().startsWith(state.committed.toLowerCase())) {
        state.committed = text;
      } else {
        state.committed = joinSegments(state.committed, text);
      }
      state.live = '';
    } else {
      // If upstream already sends the full accumulated transcript (native Dictation.swift),
      // avoid duplicating state.committed into state.live.
      if (state.committed && text.toLowerCase().startsWith(state.committed.toLowerCase())) {
        const tail = text.slice(state.committed.length).trim();
        state.live = tail;
      } else {
        state.live = text;
      }
    }
    return state;
  }

  function fullTranscript(state) {
    return joinSegments(state.committed, state.live);
  }

  function composeValue(state) {
    const spoken = fullTranscript(state);
    if (!spoken) {
      return { value: state.before + state.after, caret: state.before.length, spoken: '' };
    }
    const lead = state.needsLeadingSpace ? ' ' : '';
    const trail = state.needsTrailingSpace ? ' ' : '';
    const head = state.before + lead + spoken;
    return {
      value: head + trail + state.after,
      caret: head.length,
      spoken,
    };
  }

  window.G0DDictationCore = Object.freeze({
    joinSegments,
    didResetUtterance,
    createSessionState,
    commitLive,
    applyUpdate,
    fullTranscript,
    composeValue,
  });

  if (typeof document === 'undefined') return;

  const buttons = document.querySelectorAll('[data-dictate]');
  let active = null;

  const makeSessionId = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

  function formatElapsed(ms) {
    const secs = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function countWords(text) {
    const trimmed = String(text || '').trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }

  function mountBar(session) {
    if (typeof document.createElement !== 'function') return null;
    const host = session.input.closest?.('form') || session.input.parentElement;
    if (!host || typeof host.querySelector !== 'function') return null;
    let bar = host.querySelector('.dictation-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'dictation-bar';
      bar.setAttribute('role', 'status');
      bar.setAttribute('aria-live', 'polite');
      bar.innerHTML =
        '<span class="dictation-dot" aria-hidden="true"></span>' +
        '<span class="dictation-meter" data-level="1" aria-hidden="true">' +
          '<span class="dictation-bar-col"></span>' +
          '<span class="dictation-bar-col"></span>' +
          '<span class="dictation-bar-col"></span>' +
          '<span class="dictation-bar-col"></span>' +
          '<span class="dictation-bar-col"></span>' +
        '</span>' +
        '<span class="dictation-status-text">Listening · pause anytime</span>' +
        '<span class="dictation-meta">0:00</span>' +
        '<div class="dictation-bar-actions">' +
          '<button type="button" class="button button-quiet dictation-discard-btn" data-dictate-discard>Discard</button>' +
          '<button type="button" class="button button-secondary dictation-done-btn" data-dictate-done>Done</button>' +
        '</div>';
      const entry = host.querySelector('.composer-entry') || session.input;
      if (entry && entry.parentElement === host) {
        host.insertBefore(bar, entry);
      } else {
        host.prepend(bar);
      }
    }
    bar.hidden = false;
    bar.classList.remove('hidden');
    const doneBtn = bar.querySelector('[data-dictate-done]');
    const discardBtn = bar.querySelector('[data-dictate-discard]');
    if (doneBtn) doneBtn.onclick = () => stop({ discard: false });
    if (discardBtn) discardBtn.onclick = () => stop({ discard: true });
    return bar;
  }

  function updateBar(session, statusText) {
    const bar = session?.bar;
    if (!bar) return;
    const label = bar.querySelector('.dictation-status-text');
    const meta = bar.querySelector('.dictation-meta');
    const words = countWords(fullTranscript(session.textState));
    if (label && statusText) label.textContent = statusText;
    if (meta) {
      const elapsed = formatElapsed(Date.now() - session.startedAt);
      meta.textContent = words > 0 ? `${elapsed} · ${words} ${words === 1 ? 'word' : 'words'}` : elapsed;
    }
  }

  function setMeterLevel(session, level01) {
    const meter = session?.bar?.querySelector('.dictation-meter');
    if (!meter) return;
    const clamped = Math.max(0, Math.min(1, Number(level01) || 0));
    const bucket = clamped < 0.08 ? 0 : clamped < 0.22 ? 1 : clamped < 0.42 ? 2 : clamped < 0.65 ? 3 : clamped < 0.85 ? 4 : 5;
    meter.dataset.level = String(bucket);
  }

  function writeTranscript(session) {
    if (!session.input.isConnected || session.input.disabled || session.input.readOnly) return;
    const { value, caret } = composeValue(session.textState);
    if (session.input.value !== value) {
      session.writing = true;
      session.input.value = value;
      try {
        session.input.setSelectionRange(caret, caret);
      } catch {}
      session.input.dispatchEvent(new Event('input', { bubbles: true }));
      session.writing = false;
    }
    updateBar(session);
  }

  function cleanupSession(session) {
    if (session.stopTimer) { typeof clearTimeout === 'function' && clearTimeout(session.stopTimer); session.stopTimer = null; }
    if (session.restartTimer) { typeof clearTimeout === 'function' && clearTimeout(session.restartTimer); session.restartTimer = null; }
    if (session.clockTimer) { typeof clearInterval === 'function' && clearInterval(session.clockTimer); session.clockTimer = null; }
    if (session.pulseTimer) { typeof clearTimeout === 'function' && clearTimeout(session.pulseTimer); session.pulseTimer = null; }
    if (session.bar) {
      session.bar.remove?.();
      session.bar = null;
    }
    if (active !== session) return;
    session.button.setAttribute('aria-pressed', 'false');
    session.button.classList?.remove('is-recording');
    session.button.title = 'Dictate message';
    active = null;
  }

  function stop({ discard = false, immediate = false } = {}) {
    if (!active) return;
    const session = active;
    if (session.stopping && !discard && !immediate) return;
    session.stopping = true;

    if (session.restartTimer) {
      clearTimeout(session.restartTimer);
      session.restartTimer = null;
    }
    if (session.stopTimer) {
      clearTimeout(session.stopTimer);
      session.stopTimer = null;
    }

    if (discard) {
      session.writing = true;
      session.input.value = session.originalValue;
      try {
        session.input.setSelectionRange(session.originalStart, session.originalEnd);
      } catch {}
      session.input.dispatchEvent(new Event('input', { bubbles: true }));
      session.writing = false;
    } else {
      commitLive(session.textState);
      writeTranscript(session);
    }

    try {
      if (native) {
        native.postMessage({ id: session.id, action: discard || immediate ? 'cancel' : 'stop' });
        if (!discard && !immediate) {
          updateBar(session, 'Finishing…');
          session.stopTimer = setTimeout(() => cleanupSession(session), 1200);
          return;
        }
      } else if (session.recognition) {
        const rec = session.recognition;
        session.recognition = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        if (discard || immediate) rec.abort?.();
        else rec.stop?.();
      }
    } catch {}
    cleanupSession(session);
  }

  function handleNativeUpdate(session, text, isFinal, error) {
    if (active !== session) return;
    const scopeNow = typeof selectedId !== 'undefined' ? selectedId : null;
    if (
      session.scope !== scopeNow ||
      !session.input.isConnected ||
      session.input.disabled ||
      session.input.readOnly
    ) {
      stop({ discard: false, immediate: true });
      return;
    }
    if (typeof text === 'string' && text.trim()) {
      applyUpdate(session.textState, text, { isFinal: Boolean(isFinal) });
      writeTranscript(session);
      updateBar(session, session.stopping ? 'Finishing…' : 'Listening · pause anytime');
    } else if (isFinal) {
      commitLive(session.textState);
      writeTranscript(session);
    }
    if (error && !session.stopping && typeof toast === 'function') {
      toast(error);
    }
    if (isFinal) {
      cleanupSession(session);
    }
  }

  function startWebRecognition(session) {
    if (active !== session || session.stopping) return;
    const speech = new Recognition();
    session.recognition = speech;
    session.resultCommittedUpTo = 0;
    speech.continuous = true;
    speech.interimResults = true;
    speech.maxAlternatives = 1;
    speech.lang = navigator.language || 'en-US';

    speech.onspeechstart = () => {
      if (active !== session) return;
      setMeterLevel(session, 0.72);
      updateBar(session, 'Listening · speaking');
    };
    speech.onspeechend = () => {
      if (active !== session) return;
      setMeterLevel(session, 0.12);
      updateBar(session, 'Listening · paused (still recording)');
    };

    speech.onresult = (event) => {
      if (active !== session) return;
      session.consecutiveErrors = 0;
      let interimChunk = '';
      for (let i = event.resultIndex || 0; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = String(res?.[0]?.transcript || '').trim();
        if (!transcript) continue;
        if (res.isFinal) {
          if (i >= session.resultCommittedUpTo) {
            applyUpdate(session.textState, transcript, { isFinal: true });
            session.resultCommittedUpTo = i + 1;
          }
        } else {
          interimChunk = joinSegments(interimChunk, transcript);
        }
      }
      if (interimChunk) {
        applyUpdate(session.textState, interimChunk, { isFinal: false });
      }
      writeTranscript(session);
      setMeterLevel(session, interimChunk ? 0.68 : 0.35);
      if (session.pulseTimer) clearTimeout(session.pulseTimer);
      session.pulseTimer = setTimeout(() => {
        if (active === session) setMeterLevel(session, 0.14);
      }, 350);
    };

    speech.onerror = (event) => {
      if (active !== session) return;
      const errCode = String(event?.error || '');
      // Benign pause / silence / restart errors must NEVER wipe text or kill the session.
      if (errCode === 'no-speech' || errCode === 'aborted') {
        commitLive(session.textState);
        writeTranscript(session);
        setMeterLevel(session, 0.06);
        updateBar(session, 'Listening · pause anytime');
        return;
      }
      if (errCode === 'not-allowed' || errCode === 'service-not-allowed' || errCode === 'audio-capture') {
        if (typeof toast === 'function') {
          toast('Allow microphone access in your browser or System Settings to dictate.');
        }
        stop({ discard: false, immediate: true });
        return;
      }
      session.consecutiveErrors = (session.consecutiveErrors || 0) + 1;
      if (session.consecutiveErrors >= 4) {
        if (typeof toast === 'function') toast('Dictation paused: ' + errCode);
        stop({ discard: false, immediate: true });
      }
    };

    speech.onend = () => {
      if (active !== session) return;
      commitLive(session.textState);
      writeTranscript(session);
      if (session.stopping) {
        cleanupSession(session);
        return;
      }
      // Browser auto-stopped after a pause or timeout — seamlessly resume without losing words!
      setMeterLevel(session, 0.08);
      updateBar(session, 'Listening · pause anytime');
      session.restartTimer = setTimeout(() => {
        if (active === session && !session.stopping) {
          try {
            startWebRecognition(session);
          } catch {
            cleanupSession(session);
          }
        }
      }, 150);
    };

    speech.start();
  }

  for (const button of buttons) {
    button.innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 20 20"><rect x="7.5" y="2.8" width="5" height="9.4" rx="2.5"/><path d="M4.8 9.8a5.2 5.2 0 0 0 10.4 0M10 15v2.5M7.5 17.5h5"/></svg>';
    button.setAttribute('aria-pressed', 'false');
    const input = document.getElementById(button.dataset.dictate);
    if (!input) continue;

    input.addEventListener('input', () => {
      // If user manually types while dictating, keep all transcribed text and stop cleanly.
      if (active?.input === input && !active.writing) {
        stop({ discard: false, immediate: true });
      }
    });

    button.onclick = () => {
      if (active?.button === button) {
        stop({ discard: false });
        return;
      }
      if (input.disabled || input.readOnly) return;
      if (active) stop({ discard: false, immediate: true });
      input.focus();

      if (!native && !Recognition) {
        if (typeof toast === 'function') {
          toast('Use system dictation in this field, or open the Mac app for microphone input.');
        }
        return;
      }

      const selStart = Number.isInteger(input.selectionStart) ? input.selectionStart : input.value.length;
      const selEnd = Number.isInteger(input.selectionEnd) ? input.selectionEnd : input.value.length;
      const session = {
        id: makeSessionId(),
        input,
        button,
        originalValue: input.value,
        originalStart: selStart,
        originalEnd: selEnd,
        textState: createSessionState({
          before: input.value.slice(0, selStart),
          after: input.value.slice(selEnd),
        }),
        scope: typeof selectedId !== 'undefined' ? selectedId : null,
        startedAt: Date.now(),
        stopping: false,
        writing: false,
        consecutiveErrors: 0,
        bar: null,
        clockTimer: null,
        restartTimer: null,
        stopTimer: null,
        pulseTimer: null,
        recognition: null,
      };
      active = session;
      button.setAttribute('aria-pressed', 'true');
      button.classList?.add('is-recording');
      button.title = 'Stop dictation (keeps text · Esc)';
      session.bar = mountBar(session);
      updateBar(session, 'Listening · pause anytime');
      if (typeof setInterval === 'function') {
        session.clockTimer = setInterval(() => {
          if (active === session) updateBar(session);
        }, 1000);
      }

      try {
        if (native) {
          native.postMessage({ id: session.id, action: 'start' });
        } else {
          startWebRecognition(session);
        }
      } catch (error) {
        if (typeof toast === 'function') toast(error?.message || 'Could not start dictation.');
        cleanupSession(session);
      }
    };
  }

  window.addEventListener('godcode-dictation', (e) => {
    const d = e.detail;
    if (d && active?.id === d.id) {
      handleNativeUpdate(active, d.text, d.final, d.error);
    }
  });

  window.addEventListener('godcode-dictation-level', (e) => {
    const d = e.detail;
    if (d && active?.id === d.id && !active.stopping) {
      setMeterLevel(active, d.level);
    }
  });

  // Escape finishes dictation cleanly (keeping all transcribed text) before other handlers run.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && active) {
      event.preventDefault();
      event.stopImmediatePropagation();
      stop({ discard: false });
    }
  }, true);

  // Submitting the composer keeps everything dictated so far and cleanly ends the mic session.
  document.addEventListener('submit', () => {
    if (active) stop({ discard: false, immediate: true });
  }, true);

  document.getElementById('tree-dialog')?.addEventListener('close', () => {
    if (active) stop({ discard: false, immediate: true });
  });
  document.addEventListener('visibilitychange', () => {
    // Only stop if hidden AND not native macOS (on macOS user may glance at another window while dictating!).
    if (document.hidden && active && !native) {
      stop({ discard: false, immediate: true });
    }
  });
  for (const id of ['tree-new', 'tree-list', 'tree-folder']) {
    const control = document.getElementById(id);
    control?.addEventListener(id === 'tree-new' ? 'click' : 'change', () => {
      if (active) stop({ discard: false, immediate: true });
    });
  }
  window.addEventListener('pagehide', () => {
    if (active) stop({ discard: false, immediate: true });
  });
})();
