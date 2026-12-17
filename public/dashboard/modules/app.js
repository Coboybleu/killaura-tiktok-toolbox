(function () {
  const socket = window.io();
  let appConfig = null;
  let paused = false;
  let muted = false;

  const $ = (id) => document.getElementById(id);
  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // Tab navigation
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
      if (btn.dataset.tab === 'stats-history') refreshStatsAndHistory();
      if (btn.dataset.tab === 'profiles-settings') refreshProfilesBackupsPlugins();
    });
  });

  function pushFeed(text, cls = '') {
    const el = $('liveFeed');
    const div = document.createElement('div');
    div.className = `feed-item ${cls}`;
    div.innerHTML = `<span>${esc(text)}</span><span class="muted">${new Date().toLocaleTimeString()}</span>`;
    el.prepend(div);
    while (el.children.length > 80) el.removeChild(el.lastChild);
  }

  function renderOverlayLinks() {
    const names = ['alerts', 'tts', 'scoreboard', 'chat', 'goals', 'events'];
    const origin = window.location.origin;
    $('overlayLinks').innerHTML = names.map((n) => {
      const v = `${origin}/overlay/${n}?mode=vertical`;
      const h = `${origin}/overlay/${n}?mode=horizontal`;
      return `
        <div class="feed-item">
          <span><strong>${n.toUpperCase()}</strong></span>
          <div class="row">
            <button onclick="navigator.clipboard.writeText('${v}')">Copy Vertical</button>
            <button onclick="navigator.clipboard.writeText('${h}')">Copy Horizontal</button>
            <a href="${v}&debug=1" target="_blank"><button>Open</button></a>
          </div>
        </div>
      `;
    }).join('');
  }
  renderOverlayLinks();

  // Global controls
  function sendControl(action) {
    socket.emit('control:action', { action }, (res) => {
      if (res?.ok) toast(`Action: ${action}`);
      else toast(`Error: ${res?.error || 'Failed'}`);
    });
  }

  document.querySelectorAll('[data-ctrl]').forEach((btn) => {
    btn.addEventListener('click', () => sendControl(btn.dataset.ctrl));
  });

  $('btnConnect').onclick = () => {
    const username = $('ttUsername').value.trim();
    if (!username) return toast('Enter a TikTok @username first');
    socket.emit('tiktok:connect', { username }, (res) => {
      if (res?.ok) toast(`Connected to @${username}`);
      else toast(`TikTok connect error: ${res?.error}`);
    });
  };
  $('btnDisconnect').onclick = () => sendControl('tiktok:disconnect');

  $('btnPauseAll').onclick = () => {
    paused = !paused;
    sendControl(paused ? 'alerts:pause' : 'alerts:resume');
    sendControl(paused ? 'tts:pause' : 'tts:resume');
    $('btnPauseAll').textContent = paused ? 'Resume Queues' : 'Pause Queues';
  };

  $('btnMuteAll').onclick = () => {
    muted = !muted;
    sendControl(muted ? 'audio:mute_all' : 'audio:unmute_all');
    $('btnMuteAll').textContent = muted ? 'Unmute All' : 'Mute All';
  };

  $('btnKillSwitch').onclick = () => sendControl('game:kill_switch');

  // Simulator buttons
  document.querySelectorAll('[data-sim]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const spec = btn.dataset.sim;
      const user = $('simUser').value.trim() || 'KillauraFan';
      const message = $('simMsg').value.trim() || 'GG Killaura!';
      if (spec.startsWith('gift:')) {
        const [, giftName, coins] = spec.split(':');
        socket.emit('toolbox:simulate', { type: 'gift', data: { user, giftName, coins: Number(coins), repeatCount: 1 } });
      } else {
        socket.emit('toolbox:simulate', { type: spec, data: { user, message } });
      }
      toast(`Simulated ${spec}`);
    });
  });

  // TTS controls
  $('btnSpeakManual').onclick = () => {
    const text = $('ttsTestText').value.trim();
    if (!text) return;
    socket.emit('tts:manual', { text, user: 'Killaura' }, (res) => {
      if (res?.ok) { $('ttsTestText').value = ''; toast('Queued manual TTS'); }
      else toast(`TTS rejected: ${res?.reason || res?.error}`);
    });
  };

  $('btnSaveTts').onclick = async () => {
    const patch = {
      tts: {
        engine: $('ttsEngine').value,
        voice: $('ttsVoice').value,
        readAllChat: $('ttsReadChat').checked,
        readGifts: $('ttsReadGifts').checked
      }
    };
    const res = await fetch('/api/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
    const data = await res.json();
    toast(data.ok ? 'TTS settings saved' : `Error: ${data.error}`);
  };

  // Alert volume/silent
  $('alertVol').onchange = () => fetch('/api/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alerts: { volume: Number($('alertVol').value) } }) });
  $('alertSilent').onchange = () => fetch('/api/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alerts: { silentMode: $('alertSilent').checked } }) });

  // Game Chaos controls
  $('btnGcEnable').onclick = () => {
    if (!confirm('Confirm enabling Game Chaos? Keep F12 Kill Switch ready.')) return;
    sendControl('game:enable');
  };
  $('btnGcDisable').onclick = () => sendControl('game:disable');
  $('btnGcInspect').onclick = async () => {
    const res = await fetch('/api/game/foreground');
    const d = await res.json();
    $('gcForeground').textContent = `Foreground: ${d.process || 'unknown'} — "${d.title || ''}"`;
  };
  $('btnSaveGc').onclick = async () => {
    const allowedProcesses = $('gcProcs').value.split(',').map((s) => s.trim()).filter(Boolean);
    const simulationMode = $('gcSimMode').checked;
    const res = await fetch('/api/config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameChaos: { simulationMode, allowedProcesses } })
    });
    const d = await res.json();
    toast(d.ok ? 'Game Chaos settings saved' : `Error: ${d.error}`);
  };
  document.querySelectorAll('[data-gc-test]').forEach((btn) => {
    btn.addEventListener('click', () => {
      socket.emit('game:test', { action: btn.dataset.gcTest, durationMs: 1500, simulate: $('gcSimMode').checked }, (res) => {
        toast(res?.ok ? `Game action OK (${res.mode})` : `Blocked: ${res?.error}`);
      });
    });
  });

  // Soundboard upload
  $('sbUpload').addEventListener('change', async () => {
    const file = $('sbUpload').files[0];
    if (!file || !appConfig) return;
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/media/sounds', { method: 'POST', body: fd });
    const data = await res.json();
    if (!data.ok) return toast(`Upload error: ${data.error}`);
    const sounds = [...(appConfig.soundboard?.sounds || []), {
      id: `custom-${Date.now()}`,
      name: file.name.replace(/\.[^.]+$/, '').slice(0, 24),
      category: 'Custom',
      src: data.file.url,
      favorite: false
    }];
    await fetch('/api/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ soundboard: { sounds } }) });
    toast(`Added sound: ${file.name}`);
  });

  // Profiles, backups, settings
  $('btnCreateProfile').onclick = async () => {
    const name = $('newProfileName').value.trim();
    if (!name) return;
    const res = await fetch('/api/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    const d = await res.json();
    toast(d.ok ? `Created profile ${d.id}` : `Error: ${d.error}`);
    $('newProfileName').value = '';
    refreshProfilesBackupsPlugins();
  };
  $('btnCreateBackup').onclick = async () => {
    const res = await fetch('/api/backups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'manual' }) });
    const d = await res.json();
    toast(d.ok ? `Backup created: ${d.backup.filename}` : 'Backup failed');
    refreshProfilesBackupsPlugins();
  };
  $('btnResetDefaults').onclick = async () => {
    if (!confirm('Reset configuration to defaults? A backup will be created first.')) return;
    await fetch('/api/config/reset', { method: 'POST' });
    toast('Restored defaults');
  };
  $('btnSaveGeneral').onclick = async () => {
    const performanceMode = $('chkPerfMode').checked;
    const compactMode = $('chkCompactMode').checked;
    document.body.classList.toggle('compact', compactMode);
    await fetch('/api/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ general: { performanceMode, compactMode } }) });
    toast('UI & performance settings saved');
  };
  $('btnRefreshStats').onclick = () => refreshStatsAndHistory();

  // Renderers
  function renderConfig(cfg) {
    if (!cfg) return;
    appConfig = cfg;
    muted = Boolean(cfg.general?.muteAll);
    $('btnMuteAll').textContent = muted ? 'Unmute All' : 'Mute All';
    document.body.classList.toggle('compact', Boolean(cfg.general?.compactMode));
    $('chkPerfMode').checked = Boolean(cfg.general?.performanceMode);
    $('chkCompactMode').checked = Boolean(cfg.general?.compactMode);

    $('alertVol').value = cfg.alerts?.volume ?? 0.85;
    $('alertSilent').checked = Boolean(cfg.alerts?.silentMode);
    $('ttsEngine').value = cfg.tts?.engine || 'edge';
    $('ttsVoice').value = cfg.tts?.voice || 'en-US-GuyNeural';
    $('ttsReadChat').checked = Boolean(cfg.tts?.readAllChat);
    $('ttsReadGifts').checked = cfg.tts?.readGifts !== false;

    $('gcSimMode').checked = cfg.gameChaos?.simulationMode !== false;
    $('gcProcs').value = (cfg.gameChaos?.allowedProcesses || []).join(', ');

    // Presets
    $('presetsList').innerHTML = (cfg.alerts?.presets || []).map((p) => `
      <div class="stat-box">
        <div class="row" style="justify-content:space-between">
          <strong>${esc(p.name || p.id)}</strong>
          <span class="pill">${esc(p.tier || 'alert')}</span>
        </div>
        <div class="muted" style="margin:6px 0">${esc(p.titleTemplate || '')}</div>
        <div class="muted">Duration: ${p.durationMs || 4000}ms • Sound: ${esc(p.sound || 'none')}</div>
      </div>
    `).join('');

    // Soundboard
    $('soundGrid').innerHTML = (cfg.soundboard?.sounds || []).map((s) => `
      <button class="sound-btn" data-play-sound="${esc(s.id)}">
        <strong>${esc(s.name)}</strong>
        <span class="muted">${esc(s.category || 'SFX')}</span>
      </button>
    `).join('');
    document.querySelectorAll('[data-play-sound]').forEach((b) => {
      b.onclick = () => socket.emit('soundboard:play', { soundId: b.dataset.playSound }, (r) => {
        if (!r?.ok) toast(`Sound error: ${r?.error}`);
      });
    });

    // Interactions
    $('interactionsList').innerHTML = (cfg.interactions || []).map((r) => `
      <div class="stat-box">
        <div class="row" style="justify-content:space-between">
          <strong>${esc(r.name)}</strong>
          <span class="pill ${r.enabled !== false ? 'live' : ''}">${r.enabled !== false ? 'ENABLED' : 'OFF'}</span>
        </div>
        <div class="muted" style="margin:6px 0">Trigger: ${esc(r.trigger?.type)} • Cooldown: ${r.cooldownMs || 0}ms</div>
        <button data-test-rule="${esc(r.id)}">Test Rule</button>
      </div>
    `).join('');
    document.querySelectorAll('[data-test-rule]').forEach((b) => {
      b.onclick = () => socket.emit('interaction:test', { ruleId: b.dataset.testRule }, (r) => toast(r?.ok ? 'Rule executed!' : `Error: ${r?.error}`));
    });
  }

  function renderScoreboard(sb) {
    if (!sb) return;
    const fmt = (arr, unit) => (arr && arr.length)
      ? arr.map((x, i) => `<div class="feed-item"><span>#${i + 1} ${esc(x.user)}</span><strong>${x.value} ${unit}</strong></div>`).join('')
      : '<div class="muted">No entries yet</div>';
    $('sbCoins').innerHTML = fmt(sb.topCoins, 'c');
    $('sbLikes').innerHTML = fmt(sb.topLikes, '♥');
    $('sbSupporters').innerHTML = fmt(sb.topSupporters, 'pts');
  }

  function renderGoals(goals) {
    $('goalsList').innerHTML = (goals || []).map((g) => `
      <div class="stat-box" style="margin-bottom:8px">
        <div class="row" style="justify-content:space-between">
          <strong>${esc(g.title)} (${esc(g.type)})</strong>
          <span>${g.current} / ${g.target} (${g.percent || 0}%)</span>
        </div>
      </div>
    `).join('');
  }

  function renderVip(vip) {
    if (!vip) return;
    $('vipArmed').innerHTML = (vip.armed || []).length
      ? vip.armed.map((a) => `<div class="feed-item vip"><span>👑 ${esc(a.user)} (${esc(a.giftName)})</span><span>Expires ${new Date(a.expiresAt).toLocaleTimeString()}</span></div>`).join('')
      : '<div class="muted">No viewers currently armed</div>';
    $('vipHistory').innerHTML = (vip.history || []).slice(0, 20).map((h) => `
      <div class="feed-item"><span>[${esc(h.action)}] ${esc(h.user)}: ${esc(h.detail)}</span></div>
    `).join('');
  }

  function renderGameChaos(gc) {
    if (!gc) return;
    const pill = $('gcStatusPill');
    pill.textContent = gc.killSwitchEngaged ? 'KILL SWITCH ENGAGED' : (gc.enabled ? (gc.simulationMode ? 'ARMED (SIMULATION)' : 'ARMED (LIVE)') : 'DISABLED');
    pill.className = `pill ${gc.enabled ? 'warn' : 'danger'}`;
    $('gcHistory').innerHTML = (gc.history || []).map((h) => `
      <div class="feed-item ${h.ok ? '' : 'error'}"><span>${esc(h.action)} (${esc(h.triggeredBy)}) — ${esc(h.detail)}</span></div>
    `).join('');
  }

  function renderHealth(h) {
    if (!h) return;
    const aSize = h.queue?.alerts?.size ?? 0;
    const tSize = h.queue?.tts?.size ?? 0;
    $('queueBadge').textContent = `Alerts: ${aSize} | TTS: ${tSize}`;
    $('healthGrid').innerHTML = `
      <div class="stat-box"><div class="stat-val">${h.uptimeSec}s</div><div class="stat-lbl">Uptime</div></div>
      <div class="stat-box"><div class="stat-val">${h.memory?.rssMb ?? 0} MB</div><div class="stat-lbl">RSS Memory</div></div>
      <div class="stat-box"><div class="stat-val">${h.eventBus?.emitted ?? 0}</div><div class="stat-lbl">Events Emitted</div></div>
      <div class="stat-box"><div class="stat-val">${h.watchdog?.recoveries ?? 0}</div><div class="stat-lbl">Watchdog Recoveries</div></div>
    `;
  }

  function renderTikTokStatus(tt) {
    if (!tt) return;
    $('liveDot').classList.toggle('live', Boolean(tt.connected));
    $('viewerBadge').textContent = `Viewers: ${tt.viewerCount ?? 'unavailable'}`;
    if (tt.username && !$('ttUsername').value) $('ttUsername').value = tt.username;
  }

  async function refreshStatsAndHistory() {
    const [sRes, hRes] = await Promise.all([fetch('/api/stats'), fetch('/api/history/events?limit=60')]);
    const stats = await sRes.json();
    const hist = await hRes.json();
    const tt = stats.sourceDistinction.tiktokProvided;
    const lc = stats.sourceDistinction.locallyComputed;
    $('statsGrid').innerHTML = `
      <div class="stat-box"><div class="stat-val">${tt.currentViewers}</div><div class="stat-lbl">Viewers (TikTok)</div></div>
      <div class="stat-box"><div class="stat-val">${tt.peakViewers}</div><div class="stat-lbl">Peak Viewers (TikTok)</div></div>
      <div class="stat-box"><div class="stat-val">${lc.totalCoinsReceived}</div><div class="stat-lbl">Coins (Computed)</div></div>
      <div class="stat-box"><div class="stat-val">${lc.totalLikesReceived}</div><div class="stat-lbl">Likes (Computed)</div></div>
      <div class="stat-box"><div class="stat-val">${lc.totalGiftsCount}</div><div class="stat-lbl">Gifts (Computed)</div></div>
      <div class="stat-box"><div class="stat-val">${lc.totalChats}</div><div class="stat-lbl">Chats (Computed)</div></div>
      <div class="stat-box"><div class="stat-val">${lc.totalFollows}</div><div class="stat-lbl">Follows (Computed)</div></div>
      <div class="stat-box"><div class="stat-val">${lc.totalShares}</div><div class="stat-lbl">Shares (Computed)</div></div>
    `;
    $('historyList').innerHTML = (hist.events || []).map((e) => `
      <div class="feed-item"><span>[${esc(e.type)}] ${esc(e.user || 'system')} (${esc(e.source)})</span><span class="muted">${new Date(e.createdAt).toLocaleTimeString()}</span></div>
    `).join('');
  }

  async function refreshProfilesBackupsPlugins() {
    const [pRes, bRes, plRes] = await Promise.all([fetch('/api/profiles'), fetch('/api/backups'), fetch('/api/plugins')]);
    const { profiles } = await pRes.json();
    const { backups } = await bRes.json();
    const { plugins } = await plRes.json();

    $('profilesList').innerHTML = (profiles || []).map((p) => `
      <div class="feed-item">
        <span><strong>${esc(p.id)}</strong> ${p.active ? '(active)' : ''}</span>
        <div class="row">
          ${p.active ? '' : `<button data-switch-prof="${esc(p.id)}">Switch</button>`}
          ${p.id === 'default' ? '' : `<button data-del-prof="${esc(p.id)}" class="danger">Delete</button>`}
        </div>
      </div>
    `).join('');
    document.querySelectorAll('[data-switch-prof]').forEach((b) => {
      b.onclick = async () => { await fetch(`/api/profiles/${b.dataset.switchProf}/switch`, { method: 'POST' }); toast('Profile switched'); refreshProfilesBackupsPlugins(); };
    });
    document.querySelectorAll('[data-del-prof]').forEach((b) => {
      b.onclick = async () => { await fetch(`/api/profiles/${b.dataset.delProf}`, { method: 'DELETE' }); toast('Profile deleted'); refreshProfilesBackupsPlugins(); };
    });

    $('backupsList').innerHTML = (backups || []).length
      ? backups.map((b) => `
          <div class="feed-item">
            <span>${esc(b.filename)} (${Math.round(b.sizeBytes / 1024)} KB)</span>
            <button data-restore-bkp="${esc(b.filename)}">Restore</button>
          </div>
        `).join('')
      : '<div class="muted">No backups yet</div>';
    document.querySelectorAll('[data-restore-bkp]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(`Restore backup ${b.dataset.restoreBkp}?`)) return;
        const r = await fetch('/api/backups/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: b.dataset.restoreBkp }) });
        const d = await r.json();
        toast(d.ok ? 'Backup restored!' : `Error: ${d.error}`);
      };
    });

    $('pluginsList').innerHTML = (plugins || []).length
      ? plugins.map((pl) => `
          <div class="feed-item">
            <span><strong>${esc(pl.name)}</strong> v${esc(pl.version)} [${esc(pl.status)}]</span>
            <button data-toggle-pl="${esc(pl.id)}" data-enabled="${pl.enabled ? '1' : '0'}">${pl.enabled ? 'Disable' : 'Enable'}</button>
          </div>
        `).join('')
      : '<div class="muted">No local plugins installed in /plugins</div>';
    document.querySelectorAll('[data-toggle-pl]').forEach((b) => {
      b.onclick = async () => {
        const ep = b.dataset.enabled === '1' ? 'disable' : 'enable';
        const r = await fetch(`/api/plugins/${b.dataset.togglePl}/${ep}`, { method: 'POST' });
        const d = await r.json();
        toast(d.ok ? `Plugin ${ep}d` : `Error: ${d.error}`);
        refreshProfilesBackupsPlugins();
      };
    });
  }

  // Socket events
  socket.on('init:state', (s) => {
    renderConfig(s.config);
    renderTikTokStatus(s.tiktok);
    renderScoreboard(s.scoreboard);
    renderGoals(s.goals);
    renderVip(s.vip);
    renderGameChaos(s.gameChaos);
    renderHealth(s.health);
    if (Array.isArray(s.logs)) {
      $('logBox').textContent = s.logs.map((l) => `[${l.ts}] [${l.level}] [${l.scope}] ${l.message}`).join('\n');
    }
  });

  socket.on('config:updated', renderConfig);
  socket.on('tiktok:status', renderTikTokStatus);
  socket.on('scoreboard:update', renderScoreboard);
  socket.on('goals:update', (d) => renderGoals(d.goals));
  socket.on('game:status', renderGameChaos);
  socket.on('system:health', renderHealth);

  socket.on('tiktok:chat', (e) => pushFeed(`💬 ${e.user}: ${e.message}`));
  socket.on('tiktok:gift', (e) => { if (e.repeatEnd !== false) pushFeed(`🎁 ${e.user} sent ${e.repeatCount}x ${e.giftName} (${e.coins * e.repeatCount}c)`, 'gift'); });
  socket.on('tiktok:follow', (e) => pushFeed(`➕ ${e.user} followed`));
  socket.on('tiktok:share', (e) => pushFeed(`↗ ${e.user} shared LIVE`));
  socket.on('vip:armed', (e) => { pushFeed(`👑 VIP ARMED: ${e.user}`, 'vip'); });
  socket.on('vip:message', (e) => { pushFeed(`👑 VIP MSG ${e.user}: ${e.message}`, 'vip'); });
  socket.on('game:kill_switch', () => { pushFeed('🛑 GAME CHAOS KILL SWITCH ENGAGED', 'error'); toast('KILL SWITCH ENGAGED!'); });
  socket.on('system:log', (l) => {
    const box = $('logBox');
    box.textContent += `\n[${l.ts}] [${l.level}] [${l.scope}] ${l.message}`;
    box.scrollTop = box.scrollHeight;
  });
})();
