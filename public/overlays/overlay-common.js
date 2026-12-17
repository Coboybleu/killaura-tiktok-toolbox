(function () {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') === 'horizontal' ? 'horizontal' : 'vertical';
  const debug = params.get('debug') === '1' || params.get('debug') === 'true';

  document.documentElement.dataset.mode = mode;
  document.body.classList.add(`mode-${mode}`);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, startOffset, duration, type = 'sine', gainVal = 0.2, slideTo = null) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const activeAudios = new Set();

  function playSound(src, volume = 0.85) {
    if (!src || volume <= 0) return;
    const vol = Math.max(0, Math.min(1, Number(volume)));
    if (src.startsWith('synth:')) {
      const key = src.slice(6);
      const g = 0.25 * vol;
      switch (key) {
        case 'rose':
          playTone(523.25, 0, 0.14, 'triangle', g);
          playTone(659.25, 0.1, 0.2, 'triangle', g);
          break;
        case 'heart':
          playTone(587.33, 0, 0.12, 'sine', g);
          playTone(880, 0.1, 0.25, 'sine', g);
          break;
        case 'donut':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, i * 0.08, 0.28, 'triangle', g));
          break;
        case 'galaxy':
          playTone(220, 0, 0.7, 'sawtooth', g * 0.7, 880);
          playTone(440, 0.2, 0.7, 'sine', g, 1320);
          break;
        case 'lion':
          playTone(110, 0, 0.6, 'sawtooth', g, 55);
          playTone(330, 0.15, 0.4, 'square', g * 0.6, 660);
          playTone(660, 0.4, 0.5, 'triangle', g);
          break;
        case 'universe':
          [261.6, 329.6, 392.0, 523.25, 659.25, 1046.5].forEach((f, i) => playTone(f, i * 0.09, 0.5, 'sawtooth', g * 0.6));
          break;
        case 'overtake':
          playTone(440, 0, 0.12, 'square', g * 0.6);
          playTone(660, 0.1, 0.12, 'square', g * 0.6);
          playTone(880, 0.2, 0.3, 'triangle', g);
          break;
        case 'airhorn':
          playTone(466, 0, 0.45, 'sawtooth', g * 0.7);
          playTone(472, 0, 0.45, 'sawtooth', g * 0.7);
          break;
        case 'boom':
          playTone(130, 0, 0.55, 'sine', g * 1.4, 32);
          break;
        case 'victory':
          [523, 659, 784, 1046].forEach((f, i) => playTone(f, i * 0.1, 0.25, 'triangle', g));
          break;
        case 'fail':
          [392, 370, 349, 311].forEach((f, i) => playTone(f, i * 0.18, 0.28, 'sawtooth', g * 0.6));
          break;
        case 'coin':
          playTone(987.77, 0, 0.08, 'square', g * 0.5);
          playTone(1318.51, 0.08, 0.25, 'square', g * 0.5);
          break;
        case 'laser':
          playTone(1200, 0, 0.25, 'sawtooth', g * 0.6, 180);
          break;
        default:
          playTone(660, 0, 0.18, 'sine', g);
      }
      return;
    }

    try {
      const audio = new Audio(src);
      audio.volume = vol;
      activeAudios.add(audio);
      audio.onended = () => activeAudios.delete(audio);
      audio.onerror = () => activeAudios.delete(audio);
      audio.play().catch(() => {});
    } catch {
      // Ignore autoplay errors
    }
  }

  function stopAllAudio() {
    for (const a of activeAudios) {
      try { a.pause(); a.currentTime = 0; } catch {}
    }
    activeAudios.clear();
  }

  function createDebugBadge() {
    if (!debug) return { setStatus() {} };
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:8px;right:8px;z-index:99999;padding:4px 10px;border-radius:999px;font:600 12px/1.2 system-ui;background:rgba(12,15,24,0.82);color:#9ef01a;border:1px solid rgba(255,255,255,0.18);pointer-events:none;';
    el.textContent = `OVERLAY (${mode}) • Connecting...`;
    document.body.appendChild(el);
    return {
      setStatus(text, ok = true) {
        el.textContent = `OVERLAY (${mode}) • ${text}`;
        el.style.color = ok ? '#9ef01a' : '#ff5c8a';
      }
    };
  }

  function connectOverlaySocket() {
    const badge = createDebugBadge();
    const socket = window.io({
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000
    });
    socket.on('connect', () => badge.setStatus('Connected', true));
    socket.on('disconnect', () => badge.setStatus('Reconnecting...', false));
    socket.on('connect_error', () => badge.setStatus('Connection error', false));
    return socket;
  }

  window.KillauraOverlay = {
    mode,
    debug,
    escapeHtml,
    playSound,
    stopAllAudio,
    connectOverlaySocket
  };
})();
