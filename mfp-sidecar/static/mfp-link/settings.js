(function () {
  var state = null;
  var ports = [];
  var axesBody = document.getElementById('axes');
  var holdConfigRenderUntil = 0;
  var holdAxesRenderUntil = 0;
  var axisSaveTimer = null;
  var configSaveTimer = null;
  var saveChain = Promise.resolve();

  function holdConfigRender() {
    holdConfigRenderUntil = Date.now() + 2000;
  }

  function holdAxesRender() {
    holdAxesRenderUntil = Date.now() + 2000;
  }

  function isMediaPlaying() {
    return !!(state && state.activeSession && state.activeSession.playing);
  }
  function isEditingAxes() {
    var active = document.activeElement;
    return !!(active && active.closest && (active.closest('[data-axis-panel]') || active.closest('#axes')));
  }

  function shouldRenderAxes() {
    if (isMediaPlaying()) return true;
    if (Date.now() < holdAxesRenderUntil) return false;
    return !isEditingAxes();
  }

  function shouldRenderConfigControls() {
    var active = document.activeElement;
    if (Date.now() < holdConfigRenderUntil) return false;
    if (!active || !active.closest) return true;
    return !active.closest('[data-config-panel]');
  }

  function token() {
    try { return localStorage.getItem('jwt-token') || ''; } catch (err) { return ''; }
  }

  function field(id) { return document.getElementById(id); }

  function html(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function api(path, options) {
    options = options || {};
    options.headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    var sep = path.indexOf('?') === -1 ? '?' : '&';
    return fetch('/api/mfp-link' + path + sep + 'token=' + encodeURIComponent(token()), options).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.error || res.statusText);
        return data;
      });
    });
  }

  function safeState() {
    if (!state) state = { config: { axes: {} } };
    if (!state.config) state.config = { axes: {} };
    if (!state.config.axes) state.config.axes = {};
    return state;
  }

  function cloneConfig(config) {
    return JSON.parse(JSON.stringify(config || {}));
  }

  function readConfig() {
    var current = safeState();
    var config = cloneConfig(current.config || {});
    config.serial = config.serial || {};
    config.serial.selectedPort = field('selectedPort').value;
    config.serial.baudRate = Number(field('baudRate').value) || 115200;
    config.tcode = config.tcode || {};
    config.tcode.version = field('tcodeVersion').value || 'TCode-0.3';
    config.tcode.additionalElapsedMs = Number(field('additionalElapsedMs').value) || 0;
    config.axes = config.axes || {};
    Array.prototype.forEach.call(document.querySelectorAll('[data-axis]'), function (row) {
      var axisName = row.getAttribute('data-axis');
      var axis = config.axes[axisName] || {};
      axis.outputEnabled = !!row.querySelector('[data-field="outputEnabled"]').checked;
      axis.minimum = Number(row.querySelector('[data-field="minimum"]').value);
      axis.maximum = Number(row.querySelector('[data-field="maximum"]').value);
      axis.scriptScale = Number(row.querySelector('[data-field="scriptScale"]').value);
      axis.smoothingEnabled = !!row.querySelector('[data-field="smoothingEnabled"]').checked;
      axis.smoothingTimeMs = Number(row.querySelector('[data-field="smoothingTimeMs"]').value);
      axis.offset = Number(row.querySelector('[data-field="offset"]').value);
      axis.invertScript = !!row.querySelector('[data-field="invertScript"]').checked;
      axis.autoHomeEnabled = !!row.querySelector('[data-field="autoHomeEnabled"]').checked;
      config.axes[axisName] = axis;
    });
    return config;
  }

  function markDirtyFromDom() {
    if (!state || !state.config) return;
    try {
      state.config = cloneConfig(readConfig());
    } catch (err) {
      console.warn(err);
    }
  }

  function hasPendingConfigChanges() {
    return !!(axisSaveTimer || configSaveTimer);
  }

  function autoSaveSelectedPort() {
    if (!state || !state.config || !state.config.serial || state.config.serial.selectedPort) return Promise.resolve();
    var selected = field('selectedPort').value;
    if (!selected) return Promise.resolve();
    state.config.serial.selectedPort = selected;
    return save().then(loadState).catch(function (err) { console.warn(err); });
  }

  function renderPorts() {
    var selected = state && state.config && state.config.serial ? state.config.serial.selectedPort : '';
    var hasSelected = false;
    var options = ports.map(function (port) {
      var value = port.path || port.comName || '';
      var friendly = port.friendlyName || port.manufacturer || '';
      var label = friendly && friendly !== value ? value + ' - ' + friendly : value;
      if (value === selected) hasSelected = true;
      return '<option value="' + html(value) + '"' + (value === selected ? ' selected' : '') + '>' + html(label) + '</option>';
    });
    if (selected && !hasSelected) {
options.unshift('<option value="' + html(selected) + '" selected>' + html(selected + ' - 当前已保存/已连接') + '</option>');
    } else if (!selected) {
options.unshift('<option value="">请选择外设串口...</option>');
    }
    field('selectedPort').innerHTML = options.join('');
  }
  function renderAxes() {
    var status = field('axisLockStatus');
    var locked = isMediaPlaying();
    if (status) {
      status.textContent = locked
        ? 'Media is playing. Axis settings are locked until playback is paused or stopped.'
        : 'Axis settings are editable when playback is paused or no media is playing.';
      status.className = locked ? 'bad' : 'muted';
    }
    if (!shouldRenderAxes()) return;

    var axes = state && state.config && state.config.axes ? state.config.axes : {};
    var names = Object.keys(axes);
    if (!names.length) {
      axesBody.innerHTML = '<tr><td colspan="10" class="muted">No axis config loaded. Refresh state or save once.</td></tr>';
      return;
    }
    var disabled = locked ? ' disabled' : '';
    axesBody.innerHTML = names.map(function (axisName) {
      var axis = axes[axisName] || {};
      return '<tr data-axis="' + html(axisName) + '">' +
        '<td>' + html(axisName) + '</td>' +
        '<td><input data-field="outputEnabled" type="checkbox" ' + (axis.outputEnabled ? 'checked' : '') + disabled + '></td>' +
        '<td><input data-field="minimum" type="number" step="0.01" value="' + html(axis.minimum) + '"' + disabled + '></td>' +
        '<td><input data-field="maximum" type="number" step="0.01" value="' + html(axis.maximum) + '"' + disabled + '></td>' +
        '<td><input data-field="scriptScale" type="number" step="0.01" value="' + html(axis.scriptScale) + '"' + disabled + '></td>' +
        '<td><input data-field="smoothingEnabled" type="checkbox" ' + (axis.smoothingEnabled !== false ? 'checked' : '') + disabled + '></td>' +
        '<td><input data-field="smoothingTimeMs" type="number" step="10" value="' + html(axis.smoothingTimeMs == null ? 80 : axis.smoothingTimeMs) + '"' + disabled + '></td>' +
        '<td><input data-field="offset" type="number" step="0.01" value="' + html(axis.offset) + '"' + disabled + '></td>' +
        '<td><input data-field="invertScript" type="checkbox" ' + (axis.invertScript ? 'checked' : '') + disabled + '></td>' +
        '<td><input data-field="autoHomeEnabled" type="checkbox" ' + (axis.autoHomeEnabled ? 'checked' : '') + disabled + '></td>' +
        '</tr>';
    }).join('');
  }

  function renderVisualAxisOptions(matched) {
    var select = field('visualAxis');
    if (!select) return [];
    var old = select.value;
    var axes = Object.keys(matched || {}).filter(function (axis) {
      return matched[axis] && matched[axis].keyframes && matched[axis].keyframes.length;
    });
    select.innerHTML = axes.map(function (axis) { return '<option value="' + html(axis) + '">' + html(axis) + '</option>'; }).join('');
    if (axes.indexOf(old) !== -1) select.value = old;
    else if (axes.length) select.value = axes[0];
    return axes;
  }

  function drawEmpty(ctx, width, height, message) {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#f9fafb';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#667085';
    ctx.font = '18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(message, width / 2, height / 2);
  }

  function formatTime(seconds) {
    seconds = Math.max(0, Number(seconds || 0));
    var min = Math.floor(seconds / 60);
    var sec = Math.floor(seconds % 60).toString().padStart(2, '0');
    return min + ':' + sec;
  }

  function drawScriptVisualization() {
    var canvas = field('scriptCanvas');
    if (!canvas || !state) return;
    var ctx = canvas.getContext('2d');
    var width = canvas.width;
    var height = canvas.height;
    var session = state.activeSession;
    var match = state.scriptMatch;
    var matched = match && match.matched ? match.matched : {};
    var axes = renderVisualAxisOptions(matched);

    if (!session) {
      field('timelineStatus').textContent = 'No player state received. Play media and refresh the player page.';
      field('scriptDetails').innerHTML = '';
      drawEmpty(ctx, width, height, 'Current media: none');
      return;
    }

    if (!axes.length) {
      field('timelineStatus').textContent = 'Media received, but no script matched. Media path: ' + (match && match.mediaPath ? match.mediaPath : 'unknown');
      var details = state.lastPlayerError ? '<div>Resolve error: ' + html(state.lastPlayerError) + '</div>' : '';
      details += match && match.found && match.found.length
        ? match.found.map(function (item) { return '<div>Found: ' + html(item.name) + ', but it was not matched to an active axis.</div>'; }).join('')
        : '<div>No usable funscript was found in the media folder, or the file name did not match.</div>';
      field('scriptDetails').innerHTML = details;
      drawEmpty(ctx, width, height, 'Script: none');
      return;
    }

    var axisName = field('visualAxis').value || axes[0];
    var script = matched[axisName];
    var keyframes = script.keyframes || [];
    var startAt = Number(script.startAt || 0);
    var endAt = Number(script.endAt || 0);
    var duration = Math.max(Number(session.duration || 0), endAt, Number(session.position || 0), 1);
    var left = 52;
    var right = 24;
    var top = 18;
    var bottom = 34;
    var plotW = width - left - right;
    var plotH = height - top - bottom;
    var xOf = function (time) { return left + Math.max(0, Math.min(1, time / duration)) * plotW; };
    var yOf = function (value) { return top + (1 - Math.max(0, Math.min(1, value))) * plotH; };

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#667085';
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'right';
    [0, 0.25, 0.5, 0.75, 1].forEach(function (v) {
      var y = yOf(v);
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(width - right, y);
      ctx.stroke();
      ctx.fillText(Math.round(v * 100), left - 8, y + 4);
    });

    ctx.textAlign = 'center';
    for (var i = 0; i <= 6; i += 1) {
      var time = duration * i / 6;
      var x = xOf(time);
      ctx.strokeStyle = '#eef2f6';
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + plotH);
      ctx.stroke();
      ctx.fillStyle = '#667085';
      ctx.fillText(formatTime(time), x, height - 12);
    }

    if (keyframes.length > 1) {
      ctx.strokeStyle = '#0f6e8c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      keyframes.forEach(function (point, index) {
        var x = xOf(Number(point.at));
        var y = yOf(Number(point.value));
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    ctx.fillStyle = '#5fb3c8';
    var step = Math.max(1, Math.floor(keyframes.length / 600));
    for (var p = 0; p < keyframes.length; p += step) {
      ctx.beginPath();
      ctx.arc(xOf(Number(keyframes[p].at)), yOf(Number(keyframes[p].value)), 2, 0, Math.PI * 2);
      ctx.fill();
    }

    var pos = Number(session.position || 0);
    var posX = xOf(pos);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(posX, top);
    ctx.lineTo(posX, top + plotH);
    ctx.stroke();

    var currentValue = state.values && Number.isFinite(Number(state.values[axisName])) ? Number(state.values[axisName]) : null;
    if (currentValue !== null) {
      var valueY = yOf(currentValue);
      ctx.strokeStyle = '#f5c542';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(left, valueY);
      ctx.lineTo(width - right, valueY);
      ctx.stroke();
    }

    ctx.fillStyle = '#111827';
    ctx.textAlign = 'left';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(axisName + ' / ' + script.name, left, top + 14);
    ctx.fillStyle = session.playing ? '#16833a' : '#c5001a';
    ctx.fillText(session.playing ? 'playing' : 'paused', left, top + 32);

    field('timelineStatus').textContent = 'Position ' + formatTime(pos) + ' / script ' + formatTime(startAt) + ' - ' + formatTime(endAt) + ' / points ' + keyframes.length;
    field('scriptDetails').innerHTML = axes.map(function (axis) {
      var item = matched[axis];
      return '<div>' + html(axis) + ': ' + html(item.name) + ', points ' + html(item.points || item.keyframes.length) + ', range ' + formatTime(item.startAt || 0) + ' - ' + formatTime(item.endAt || 0) + '</div>';
    }).join('') + (match.mediaPath ? '<div>Media path: ' + html(match.mediaPath) + '</div>' : '');
  }

  function renderState() {
    if (!state) return;
    safeState();
    var cfg = state.config || {};
    if (shouldRenderConfigControls()) {
      field('tcodeVersion').value = (cfg.tcode && cfg.tcode.version) || 'TCode-0.3';
      field('baudRate').value = (cfg.serial && cfg.serial.baudRate) || 115200;
      field('additionalElapsedMs').value = (cfg.tcode && cfg.tcode.additionalElapsedMs) || 0;
      renderPorts();
    }
    renderAxes();
    var serialLabel = state.serialStatus || 'unknown';
    if (state.connectedPort) serialLabel += ' / ' + state.connectedPort;
    field('serialStatus').textContent = serialLabel;
    field('serialStatus').className = state.serialStatus === 'connected' ? 'ok' : 'bad';
    field('activeMedia').textContent = state.activeSession ? (state.activeSession.mediaTitle || state.activeSession.mediaHash) : 'none';
    if (field('heartbeatStatus')) {
      var hb = state.activeSession ? ((state.activeSession.heartbeatAgeMs || 0) + 'ms' + (state.activeSession.stale ? ' stale' : ' ok')) : 'none';
      field('heartbeatStatus').textContent = hb;
      field('heartbeatStatus').className = state.activeSession && !state.activeSession.stale ? 'ok' : 'bad';
    }
    var matched = state.scriptMatch && state.scriptMatch.matched ? Object.keys(state.scriptMatch.matched) : [];
    field('scriptSummary').textContent = matched.length ? matched.join(', ') : 'none';
    var values = state.values || {};
    field('valueSummary').textContent = Object.keys(values).map(function (key) { return key + '=' + Number(values[key]).toFixed(4); }).join(', ') || 'none';
    field('txCount').textContent = state.serialTx ? state.serialTx.count || 0 : 0;
    field('lastCommand').textContent = state.serialTx && state.serialTx.lastCommand ? state.serialTx.lastCommand : 'none';
    field('serialError').textContent = state.serialError || (state.serialTx && state.serialTx.lastError) || '';
    drawScriptVisualization();
  }

  function applyLoadedState(data) {
    state = data || { config: { axes: {} } };
    safeState();
    renderState();
    return state;
  }

  function loadState() {
    if (hasPendingConfigChanges() && state && state.config) {
      return save({ render: false }).then(function () {
        return api('/state');
      }).then(applyLoadedState);
    }
    return api('/state').then(applyLoadedState);
  }
  function loadPorts() {
    return api('/ports').then(function (data) {
      ports = data.ports || [];
      renderPorts();
    });
  }

  function save(options) {
    options = options || {};
    if (axisSaveTimer) {
      clearTimeout(axisSaveTimer);
      axisSaveTimer = null;
    }
    if (configSaveTimer) {
      clearTimeout(configSaveTimer);
      configSaveTimer = null;
    }
    var ready = state && state.config ? Promise.resolve() : loadState();
    saveChain = saveChain.catch(function () {}).then(function () {
      return ready.then(function () {
        var nextConfig = readConfig();
        safeState().config = cloneConfig(nextConfig);
        return api('/config', { method: 'PUT', body: JSON.stringify({ config: nextConfig }) });
      }).then(function (data) {
        safeState().config = data.config || {};
        if (options.render !== false) renderState();
        return state;
      });
    });
    return saveChain;
  }
  function saveAfterToggle() {
    holdConfigRender();
    save().then(loadState).catch(alert);
  }

  function saveConfigAfterChange() {
    holdConfigRender();
    markDirtyFromDom();
    if (configSaveTimer) clearTimeout(configSaveTimer);
    configSaveTimer = setTimeout(function () {
      save({ render: false }).then(loadState).catch(alert);
    }, 200);
  }

  function saveAxesAfterChange() {
    if (isMediaPlaying()) {
      renderAxes();
      return;
    }
    markDirtyFromDom();
    holdAxesRender();
    if (axisSaveTimer) clearTimeout(axisSaveTimer);
    axisSaveTimer = setTimeout(function () {
      save({ render: false }).then(loadState).catch(alert);
    }, 200);
  }

  axesBody.addEventListener('change', saveAxesAfterChange);
    axesBody.addEventListener('input', function (event) {
    if (event.target && event.target.type === 'number') saveAxesAfterChange();
  });
  field('refreshPorts').onclick = function () { save({ render: false }).then(loadPorts).catch(alert); };
  field('save').onclick = function () { save().then(loadState).catch(alert); };
  field('connect').onclick = function () {
    if (!field('selectedPort').value) {
      alert('请选择外设串口。不要选择普通通信端口，通常应选择 USB-SERIAL / CH340 / CP210x / FTDI 对应的 COM 口。');
      return;
    }
    save().then(function () { return api('/connect', { method: 'POST' }); }).then(function (data) {
      state = data || state;
      safeState();
      renderState();
    }).catch(alert);
  };
  field('disconnect').onclick = function () {
    api('/disconnect', { method: 'POST' }).then(function (data) {
      state = data || state;
      safeState();
      renderState();
    }).catch(alert);
  };
  field('visualAxis').onchange = drawScriptVisualization;
    ['selectedPort', 'tcodeVersion', 'baudRate', 'additionalElapsedMs'].forEach(function (id) {
    var item = field(id);
    if (!item) return;
    item.addEventListener('change', saveConfigAfterChange);
    item.addEventListener('input', saveConfigAfterChange);
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-test]'), function (button) {
    button.onclick = function () {
      if (!field('selectedPort').value) {
        alert('请选择外设串口。不要选择普通通信端口，通常应选择 USB-SERIAL / CH340 / CP210x / FTDI 对应的 COM 口。');
        return;
      }
      var value = Number(button.getAttribute('data-test'));
      save().then(function () {
        return api('/test-axis', { method: 'POST', body: JSON.stringify({ axis: 'L0', value: value }) });
      }).then(function (data) {
        state = data || state;
        safeState();
        renderState();
      }).catch(alert);
    };
  });

  loadState().then(loadPorts).catch(alert);
  setInterval(function () { loadState().catch(function (err) { console.warn(err); }); }, 1000);
})();




