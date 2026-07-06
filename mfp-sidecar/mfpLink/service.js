const fs = require('fs');
const path = require('path');
const db = require('../database/db');
const { config, setConfig } = require('../config');
const { getTrackList } = require('../filesystem/utils');
const { normalizeMfpLinkConfig, getDeviceProfile } = require('./defaults');
const { searchScripts, interpolate } = require('./funscript');
const { clamp01, lerp } = require('./math');
const { buildCommandLine, isDirty } = require('./tcode');

const MEDIA_EXTENSIONS = new Set(['.mp3', '.ogg', '.opus', '.wav', '.aac', '.flac', '.webm', '.mp4', '.m4a', '.mka']);

const nowSeconds = () => Date.now() / 1000;
const fract = (value) => value - Math.floor(value);


const normalizeSerialPortModule = serialport => ({
  SerialPort: serialport.SerialPort || serialport,
  list: serialport.SerialPort && serialport.SerialPort.list ? serialport.SerialPort.list : serialport.list
});

const loadSerialPortModule = () => {
  try {
    // serialport is optional and loaded only when Link serial features are used.
    // eslint-disable-next-line node/no-missing-require
    return normalizeSerialPortModule(require('serialport'));
  } catch (err) {
    if (process.pkg) {
      try {
        // Native modules cannot be reliably embedded by pkg, so the release package
        // carries serialport next to the exe under node_modules.
        // eslint-disable-next-line node/no-missing-require
        return normalizeSerialPortModule(require(path.join(process.execPath, '..', 'node_modules', 'serialport')));
      } catch (externalErr) {
        const e = new Error('serialport module is not available. Please make sure node_modules/serialport exists next to the program before using osr link.');
        e.cause = externalErr;
        e.originalCause = err;
        throw e;
      }
    }
    const e = new Error('serialport module is not available. Please make sure node_modules/serialport exists next to the program before using osr link.');
    e.cause = err;
    throw e;
  }
};

class MfpLinkService {
  constructor() {
    this.io = null;
    this.serialPort = null;
    this.connectedPort = null;
    this.serialStatus = 'disconnected';
    this.serialError = null;
    this.activeSession = null;
    this.scriptMatch = null;
    this.lastValues = {};
    this.currentValues = {};
    this.axisRuntime = {};
    this.lastPlayerError = null;
    this.serialTx = {
      count: 0,
      lastCommand: '',
      lastCommandAt: null,
      lastError: null
    };
    this.interval = null;
    this.lastTick = nowSeconds();
  }

  attachIo(io) {
    this.io = io;
    this.startLoop();
  }

  cfg() {
    config.mfpLink = normalizeMfpLinkConfig(config.mfpLink);
    return config.mfpLink;
  }

  getState() {
    const active = this.activeSession ? Object.assign({}, this.activeSession) : null;
    if (active) {
      active.heartbeatAgeMs = Math.round((nowSeconds() - active.lastHeartbeatAt) * 1000);
      active.stale = active.heartbeatAgeMs > (this.cfg().staleSessionTimeoutMs || 0);
    }
    return {
      config: this.cfg(),
      serialStatus: this.serialStatus,
      connectedPort: this.connectedPort,
      serialError: this.serialError,
      activeSession: active,
      scriptMatch: this.summarizeScriptMatch(),
      lastPlayerError: this.lastPlayerError,
      values: this.currentValues,
      serialTx: Object.assign({}, this.serialTx)
    };
  }

  summarizeScriptMatch() {
    if (!this.scriptMatch) return null;
    const matched = {};
    Object.keys(this.scriptMatch.matched || {}).forEach((axis) => {
      const script = this.scriptMatch.matched[axis];
      if (!script) {
        matched[axis] = null;
        return;
      }
      const keyframes = Array.isArray(script.keyframes) ? script.keyframes : [];
      matched[axis] = {
        name: script.name,
        source: script.source,
        points: keyframes.length,
        startAt: keyframes.length ? keyframes[0].at : null,
        endAt: keyframes.length ? keyframes[keyframes.length - 1].at : null,
        keyframes
      };
    });
    return {
      mediaPath: this.scriptMatch.mediaPath,
      matched,
      ignored: this.scriptMatch.ignored || [],
      found: this.scriptMatch.found || []
    };
  }

  emitState() {
    if (this.io) this.io.emit('MFP_LINK_STATE', this.getState());
  }

  saveConfig(nextConfig) {
    const merged = Object.assign({}, config.mfpLink || {}, nextConfig || {});
    const normalized = normalizeMfpLinkConfig(merged);
    setConfig(Object.assign({}, config, { mfpLink: normalized }));
    this.emitState();
    return normalized;
  }

  async listPorts() {
    const serial = loadSerialPortModule();
    if (!serial.list) return [];
    return await serial.list();
  }


  async ensureSelectedSerialPort() {
    const cfg = this.cfg();
    if (cfg.serial && cfg.serial.selectedPort) return cfg.serial.selectedPort;
    const ports = await this.listPorts();
    const first = ports.find((port) => port && (port.path || port.comName));
    if (!first) return '';
    const selectedPort = first.path || first.comName;
    this.saveConfig(Object.assign({}, cfg, {
      serial: Object.assign({}, cfg.serial || {}, { selectedPort })
    }));
    return selectedPort;
  }
  async connect() {
    const cfg = this.cfg();
    if (!cfg.serial.selectedPort) throw new Error('Serial port is not selected');
    if (this.serialStatus === 'connecting') return this.getState();
    if (this.serialStatus === 'connected') {
      if (this.connectedPort === cfg.serial.selectedPort) return this.getState();
      await this.disconnect(true);
    }

    const serial = loadSerialPortModule();
    const SerialPort = serial.SerialPort;
    this.serialStatus = 'connecting';
    this.serialError = null;
    this.emitState();

    await new Promise((resolve, reject) => {
      const options = {
        path: cfg.serial.selectedPort,
        port: cfg.serial.selectedPort,
        baudRate: cfg.serial.baudRate,
        dataBits: cfg.serial.dataBits,
        stopBits: cfg.serial.stopBits,
        parity: cfg.serial.parity,
        rtscts: cfg.serial.handshake === 'requestToSend'
      };
      options.autoOpen = false;
      const port = new SerialPort(options);

      this.serialPort = port;
      const handleOpen = (err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      };
      if (typeof port.open === 'function') port.open(handleOpen);
      else handleOpen();
      port.on('error', (err) => {
        this.serialError = err.message || String(err);
        this.serialStatus = 'error';
        this.emitState();
      });
      port.on('close', () => {
        this.serialPort = null;
        this.connectedPort = null;
        this.serialStatus = 'disconnected';
        this.emitState();
      });
      port.on('data', (data) => {
        if (cfg.debugTCode) console.log('[MFP_LINK] serial rx:', data.toString());
      });
      if (typeof port.set === 'function') {
        port.set({ dtr: !!cfg.serial.dtrEnable, rts: !!cfg.serial.rtsEnable }, () => {});
      }
    });

    this.serialStatus = 'connected';
    this.connectedPort = cfg.serial.selectedPort;
    this.serialError = null;
    this.serialTx.lastError = null;
    await this.sendHomeCommand(300);
    this.emitState();
    return this.getState();
  }

  async disconnect(manual) {
    const port = this.serialPort;
    if (port && this.serialStatus === 'connected') {
      this.serialStatus = 'disconnecting';
      this.emitState();
      await this.sendHomeCommand(300, { allowDisconnecting: true });
    }
    this.serialPort = null;
    this.serialStatus = 'disconnecting';
    this.emitState();
    if (port && typeof port.close === 'function') {
      await new Promise((resolve) => port.close(() => resolve()));
    }
    this.serialStatus = 'disconnected';
    this.connectedPort = null;
    this.emitState();
    return this.getState();
  }

  writeSerial(command) {
    if (!command || !this.serialPort || this.serialStatus !== 'connected') return false;
    this.serialTx.lastCommand = command.trim();
    this.serialTx.lastCommandAt = new Date().toISOString();
    this.serialTx.count += 1;
    this.serialTx.lastError = null;
    this.serialPort.write(command, (err) => {
      if (err) {
        this.serialTx.lastError = err.message || String(err);
        this.serialError = this.serialTx.lastError;
        this.emitState();
      }
    });
    return true;
  }

  writeSerialAsync(command, options = {}) {
    const allowDisconnecting = !!options.allowDisconnecting;
    const canWrite = this.serialPort && (this.serialStatus === 'connected' || (allowDisconnecting && this.serialStatus === 'disconnecting'));
    if (!command || !canWrite) return Promise.resolve(false);

    this.serialTx.lastCommand = command.trim();
    this.serialTx.lastCommandAt = new Date().toISOString();
    this.serialTx.count += 1;
    this.serialTx.lastError = null;

    return new Promise((resolve) => {
      this.serialPort.write(command, (err) => {
        if (err) {
          this.serialTx.lastError = err.message || String(err);
          this.serialError = this.serialTx.lastError;
          this.emitState();
          resolve(false);
          return;
        }
        if (typeof this.serialPort.drain === 'function') {
          this.serialPort.drain((drainErr) => {
            if (drainErr) {
              this.serialTx.lastError = drainErr.message || String(drainErr);
              this.serialError = this.serialTx.lastError;
              this.emitState();
              resolve(false);
              return;
            }
            resolve(true);
          });
          return;
        }
        resolve(true);
      });
    });
  }

  async sendHomeCommand(intervalMs = 300, options = {}) {
    const cfg = this.cfg();
    const profile = getDeviceProfile(cfg.tcode.version);
    const values = {};

    profile.axes.forEach((axis) => {
      const settings = cfg.axes[axis.name];
      if (!settings || !settings.outputEnabled) return;
      values[axis.name] = axis.defaultValue;
    });

    const command = buildCommandLine(values, {
      version: cfg.tcode.version,
      includeInterval: !cfg.tcode.offloadElapsedTime,
      intervalMs
    });
    if (!command) return false;

    const sent = await this.writeSerialAsync(command, options);
    if (sent) {
      this.currentValues = Object.assign({}, values);
      this.lastValues = Object.assign({}, values);
      Object.keys(values).forEach((axisName) => {
        const runtime = this.axisRuntime[axisName] || {};
        runtime.lastValue = values[axisName];
        runtime.smoothedValue = values[axisName];
        runtime.autoHomeTime = 0;
        this.axisRuntime[axisName] = runtime;
      });
      this.emitState();
    }
    return sent;
  }
  async sendTestAxis(axisName, value) {
    const cfg = this.cfg();
    const axis = cfg.axes[axisName];
    if (!axis) throw new Error(`Unknown axis: ${axisName}`);
    if (!this.serialPort || this.serialStatus !== 'connected' || this.connectedPort !== cfg.serial.selectedPort) {
      await this.connect();
    }
    if (!this.serialPort || this.serialStatus !== 'connected') throw new Error('Serial port is not connected');
    const command = buildCommandLine({ [axisName]: value }, {
      version: cfg.tcode.version,
      includeInterval: !cfg.tcode.offloadElapsedTime,
      intervalMs: 100
    });
    const sent = await this.writeSerialAsync(command);
    if (!sent) throw new Error(this.serialTx.lastError || 'Serial write was not completed');
    this.currentValues = Object.assign({}, this.currentValues, { [axisName]: value });
    this.emitState();
    return this.getState();
  }
  getWorkIdFromPayload(payload) {
    const candidates = [
      payload && payload.workId,
      payload && payload.mediaHash,
      payload && payload.pagePath,
      payload && payload.pageUrl,
      payload && payload.mediaStreamUrl,
      payload && payload.currentSrc,
      payload && payload.src
    ].filter(Boolean).map((value) => String(value));

    for (const candidate of candidates) {
      const direct = /^\d+$/.exec(candidate.trim());
      if (direct) return parseInt(direct[0], 10);
      const route = /\/(?:work|fullScreenPlayer)\/(\d+)(?:[/?#]|$)/.exec(candidate);
      if (route) return parseInt(route[1], 10);
      const stream = /(?:^|\/)(?:api\/)?media\/(?:stream|download)\/(\d+)(?:\/|$)/.exec(candidate);
      if (stream) return parseInt(stream[1], 10);
      const workHash = /^work\/(\d+)$/.exec(candidate.trim());
      if (workHash) return parseInt(workHash[1], 10);
    }
    return NaN;
  }

  normalizeTextForMatch(value) {
    let text = String(value || '');
    try { text = decodeURIComponent(text); } catch (err) {}
    return text
      .replace(/\\/g, '/')
      .replace(/\.[a-z0-9]{2,6}(?=$|[?#])/ig, '')
      .replace(/[\s\u3000_\-\.\[\]\(\)锛堬級銆愩€戙€屻€嶃€庛€?锛屻€?锛?锛泘锝?锛?锛?]+/g, '')
      .toLowerCase();
  }

  mediaHintsFromPayload(payload) {
    return [
      payload && payload.mediaTitle,
      payload && payload.mediaHash,
      payload && payload.mediaStreamUrl,
      payload && payload.currentSrc,
      payload && payload.src,
      payload && payload.pageUrl,
      payload && payload.pagePath
    ].filter(Boolean).map((value) => this.normalizeTextForMatch(value)).filter(Boolean);
  }

  trackFilePath(rootFolder, work, track) {
    return path.join(rootFolder.path, work.dir, track.subtitle || '', track.title);
  }

  async resolveWorkMediaPath(workId, payload) {
    if (!Number.isInteger(workId)) return null;
    const work = await db.knex('t_work').select('root_folder', 'dir', 'memo').where('id', '=', workId).first();
    if (!work) throw new Error(`Work ${workId} not found`);
    const rootFolder = config.rootFolders.find((item) => item.name === work.root_folder);
    if (!rootFolder) throw new Error(`Root folder ${work.root_folder} not found`);
    const tracks = (await getTrackList(workId, path.join(rootFolder.path, work.dir), JSON.parse(work.memo || '{}')))
      .filter((track) => MEDIA_EXTENSIONS.has(String(track.ext || '').toLowerCase()));

    if (!tracks.length) throw new Error(`No media tracks found for work ${workId}`);
    if (tracks.length === 1) return this.trackFilePath(rootFolder, work, tracks[0]);

    const hints = this.mediaHintsFromPayload(payload);
    let best = null;
    let bestScore = 0;
    tracks.forEach((track, index) => {
      const title = this.normalizeTextForMatch(track.title);
      const shortPath = this.normalizeTextForMatch(path.join(track.subtitle || '', track.title));
      let score = 0;
      hints.forEach((hint) => {
        if (!hint) return;
        if (hint.includes(shortPath) || shortPath.includes(hint)) score = Math.max(score, 100);
        if (hint.includes(title) || title.includes(hint)) score = Math.max(score, 80);
        if (hint.includes(`${workId}/${index}`)) score = Math.max(score, 120);
      });
      if (score > bestScore) {
        bestScore = score;
        best = track;
      }
    });

    if (best && bestScore > 0) return this.trackFilePath(rootFolder, work, best);
    throw new Error(`Multiple media tracks found for work ${workId}, but no track hint matched`);
  }
  normalizeMediaLocator(locator) {
    if (!locator) return '';
    let text = String(locator).trim();
    try {
      if (/^https?:\/\//i.test(text)) {
        const url = new URL(text);
        text = url.pathname;
      }
    } catch (err) {}
    text = text.split('?')[0].split('#')[0];
    try { text = decodeURIComponent(text); } catch (err) {}
    return text.replace(/\\/g, '/').replace(/^\/+/, '');
  }

  resolveVirtualMediaPath(locator) {
    const normalized = this.normalizeMediaLocator(locator);
    if (!normalized) return null;
    const prefixes = [
      this.normalizeMediaLocator(config.offloadStreamPath || '/media/stream/'),
      this.normalizeMediaLocator(config.offloadDownloadPath || '/media/download/'),
      'api/media/stream',
      'api/media/download',
      'media/stream',
      'media/download'
    ].filter(Boolean).map((prefix) => prefix.replace(/\/+$/, ''));

    const candidates = [normalized];
    prefixes.forEach((prefix) => {
      if (normalized.toLowerCase().startsWith(prefix.toLowerCase() + '/')) {
        candidates.push(normalized.slice(prefix.length + 1));
      }
    });

    for (const candidate of candidates) {
      const parts = candidate.split('/').filter(Boolean);
      if (parts.length < 2) continue;
      for (const rootFolder of config.rootFolders || []) {
        const rootName = String(rootFolder.name || '').toLowerCase();
        if (!rootName || parts[0].toLowerCase() !== rootName) continue;
        const filePath = path.join(rootFolder.path, ...parts.slice(1));
        if (fs.existsSync(filePath)) return filePath;
      }
    }
    return null;
  }

  async resolveMediaPath(mediaHash, payload) {
    const locators = [
      mediaHash,
      payload && payload.mediaHash,
      payload && payload.mediaStreamUrl,
      payload && payload.currentSrc,
      payload && payload.src,
      payload && payload.pageUrl,
      payload && payload.pagePath
    ].filter(Boolean);

    const hash = String(mediaHash || '');
    const parts = hash.split('/');
    const id = parseInt(parts[0], 10);
    const index = parseInt(parts[1], 10);
    const canResolveHash = Number.isInteger(id) && Number.isInteger(index) && parts.length >= 2;
    if (canResolveHash) {
      const work = await db.knex('t_work').select('root_folder', 'dir', 'memo').where('id', '=', id).first();
      if (!work) throw new Error(`Work ${id} not found`);
      const rootFolder = config.rootFolders.find((rootFolder) => rootFolder.name === work.root_folder);
      if (!rootFolder) throw new Error(`Root folder ${work.root_folder} not found`);
      const tracks = await getTrackList(id, path.join(rootFolder.path, work.dir), JSON.parse(work.memo || '{}'));
      const track = tracks[index];
      if (!track) throw new Error(`Track ${mediaHash} not found`);
      return path.join(rootFolder.path, work.dir, track.subtitle || '', track.title);
    }

    for (const locator of locators) {
      const filePath = this.resolveVirtualMediaPath(locator);
      if (filePath) return filePath;
    }

    const workId = this.getWorkIdFromPayload(payload);
    const workPath = await this.resolveWorkMediaPath(workId, payload);
    if (workPath) return workPath;

    throw new Error(`Unable to resolve media path from: ${locators.join(' | ') || 'empty mediaHash'}`);
  }

  async handlePlayerEvent(user, socketId, payload) {
    const cfg = this.cfg();
    if (cfg.requireAdmin && user && user.name !== 'admin') return;

    const type = payload.type;
    if (type === 'loaded' || type === 'play' || type === 'heartbeat' || type === 'seeked') {
      await this.activateSession(user, socketId, payload);
    } else if (type === 'pause') {
      if (this.isActive(socketId)) this.activeSession.playing = false;
    } else if (type === 'ended' || type === 'pagehide') {
      this.beginAutoHomeRelease(socketId);
    }
    this.emitState();
  }

  async activateSession(user, socketId, payload) {
    const currentTime = Number(payload.currentTime || 0);
    const playbackRate = Number(payload.playbackRate || 1);
    const mediaHash = payload.mediaHash;
    const oldMediaHash = this.activeSession && this.activeSession.mediaHash;
    const oldMediaPath = this.activeSession && this.activeSession.mediaPath;

    this.activeSession = {
      socketId,
      user: user ? user.name : 'anonymous',
      mediaHash,
      mediaTitle: payload.mediaTitle || '',
      mediaPath: this.activeSession && this.activeSession.mediaHash === mediaHash ? this.activeSession.mediaPath : null,
      position: Number.isFinite(currentTime) ? currentTime : 0,
      playbackRate: Number.isFinite(playbackRate) ? playbackRate : 1,
      playing: payload.type === 'pause' ? false : !payload.paused,
      lastHeartbeatAt: nowSeconds()
    };

    if (!this.activeSession.mediaPath && mediaHash) {
      try {
        this.activeSession.mediaPath = await this.resolveMediaPath(mediaHash, payload);
        this.lastPlayerError = null;
      } catch (err) {
        this.activeSession.mediaPath = null;
        this.scriptMatch = null;
        this.lastPlayerError = err.message || String(err);
        return;
      }
    }
    if (this.activeSession.mediaPath && (oldMediaHash !== mediaHash || oldMediaPath !== this.activeSession.mediaPath || !this.scriptMatch)) {
      this.scriptMatch = searchScripts(this.activeSession.mediaPath, this.cfg());
      this.lastPlayerError = null;
      this.lastValues = {};
      this.axisRuntime = {};
    }
  }

  isActive(socketId) {
    return this.activeSession && this.activeSession.socketId === socketId;
  }

  beginAutoHomeRelease(socketId) {
    if (socketId && !this.isActive(socketId)) return;
    if (!this.activeSession || !this.scriptMatch || Object.keys(this.scriptMatch.matched || {}).length === 0) {
      this.releaseSession(socketId);
      return;
    }
    const cfg = this.cfg();
    const axes = Object.keys(cfg.axes || {}).map((axisName) => cfg.axes[axisName]);
    const longestAutoHomeMs = axes.reduce((max, axis) => {
      if (!axis || !axis.autoHomeEnabled) return max;
      return Math.max(max, ((axis.autoHomeDelay || 0) + (axis.autoHomeDuration || 0)) * 1000);
    }, 0);
    this.activeSession.playing = false;
    this.activeSession.releasing = true;
    this.activeSession.releaseAt = nowSeconds() + (longestAutoHomeMs + 500) / 1000;
  }

  releaseSession(socketId) {
    if (!socketId || this.isActive(socketId)) {
      this.activeSession = null;
      this.scriptMatch = null;
      this.lastValues = {};
      this.currentValues = {};
      this.axisRuntime = {};
    }
  }

  startLoop() {
    if (this.interval) return;
    this.lastTick = nowSeconds();
    this.interval = setInterval(() => this.tick(), 10);
  }

  tick() {
    const cfg = this.cfg();
    const now = nowSeconds();
    const elapsed = Math.max(0, now - this.lastTick);
    this.lastTick = now;

    const values = this.computeValues(now, elapsed);
    this.currentValues = values;
    if (!this.serialPort || this.serialStatus !== 'connected') return;

    const profile = getDeviceProfile(cfg.tcode.version);
    const dirtyValues = {};
    Object.keys(values).forEach((axisName) => {
      if (!Number.isFinite(values[axisName])) return;
      if (!cfg.tcode.sendDirtyAxesOnly || isDirty(values[axisName], this.lastValues[axisName], profile.outputPrecision)) {
        dirtyValues[axisName] = values[axisName];
      }
    });

    const command = buildCommandLine(dirtyValues, {
      version: cfg.tcode.version,
      includeInterval: !cfg.tcode.offloadElapsedTime,
      intervalMs: (elapsed * 1000) + (cfg.tcode.additionalElapsedMs || 0)
    });
    if (!command) return;
    if (cfg.debugTCode) console.log('[MFP_LINK] serial tx:', command.trim());
    this.writeSerial(command);
    Object.assign(this.lastValues, dirtyValues);
  }
  computeValues(now, elapsed) {
    const cfg = this.cfg();
    const profile = getDeviceProfile(cfg.tcode.version);
    const result = {};
    const session = this.activeSession;
    const stale = session && ((now - session.lastHeartbeatAt) * 1000 > cfg.staleSessionTimeoutMs);
    const hasScript = this.scriptMatch && Object.keys(this.scriptMatch.matched || {}).length > 0;
    const matchedScripts = this.scriptMatch && this.scriptMatch.matched ? this.scriptMatch.matched : {};
    const rawValues = {};
    const rawSpeeds = {};

    if (session && session.releasing && now >= session.releaseAt) {
      this.releaseSession(session.socketId);
      return {};
    }

    if (session && !hasScript) return {};

    if (session && session.playing && !stale) {
      session.position += elapsed * session.playbackRate;
    }

    profile.axes.forEach((axis) => {
      const settings = cfg.axes[axis.name];
      if (!settings || !settings.outputEnabled) return;
      const runtime = this.axisRuntime[axis.name] || { lastValue: NaN, smoothedValue: NaN, autoHomeTime: 0 };
      this.axisRuntime[axis.name] = runtime;

      let value = NaN;
      const shouldOutputScript = session && session.playing && !stale && hasScript;
      const script = matchedScripts[axis.name] || null;
      if (shouldOutputScript && !script) return;
      if (shouldOutputScript && script) {
        const axisPosition = session.position - (settings.offset || 0);
        const scriptValue = interpolate(script.keyframes, axisPosition);
        if (Number.isFinite(scriptValue)) {
          value = axis.defaultValue + (scriptValue - axis.defaultValue) * (settings.scriptScale || 1);
          if (settings.invertScript) value = 1 - value;
          value = clamp01(value);
          if (Number.isFinite(runtime.lastValue) && elapsed > 0) rawSpeeds[axis.name] = Math.abs((value - runtime.lastValue) / elapsed);
          runtime.autoHomeTime = 0;
        }
      }

      rawValues[axis.name] = Number.isFinite(value) ? value : rawValues[axis.name];
      if (!Number.isFinite(value) && settings.autoHomeEnabled) {
        runtime.autoHomeTime += elapsed;
        if (runtime.autoHomeTime >= (settings.autoHomeDelay || 0)) {
          const start = Number.isFinite(runtime.lastValue) ? runtime.lastValue : axis.defaultValue;
          const duration = Math.max(settings.autoHomeDuration || 0, 0.001);
          const t = Math.min(1, (runtime.autoHomeTime - (settings.autoHomeDelay || 0)) / duration);
          value = lerp(start, settings.autoHomeTargetValue, t * t * (3 - 2 * t));
        }
      }

      if (Number.isFinite(value) && settings.smoothingEnabled) {
        const smoothingTime = Math.max(0, Number(settings.smoothingTimeMs || 0)) / 1000;
        if (!Number.isFinite(runtime.smoothedValue) || smoothingTime <= 0 || elapsed <= 0) {
          runtime.smoothedValue = value;
        } else {
          const alpha = 1 - Math.exp(-elapsed / smoothingTime);
          runtime.smoothedValue += (value - runtime.smoothedValue) * Math.max(0, Math.min(1, alpha));
        }
        value = runtime.smoothedValue;
      } else if (Number.isFinite(value)) {
        runtime.smoothedValue = value;
      }

      if (Number.isFinite(value) && settings.speedLimitEnabled && Number.isFinite(runtime.lastValue)) {
        const maxStep = Math.max(0, settings.speedLimitUnitsPerSecond || 0) * elapsed;
        const delta = value - runtime.lastValue;
        if (Math.abs(delta) > maxStep) value = runtime.lastValue + Math.sign(delta) * maxStep;
      }

      if (Number.isFinite(value)) {
        runtime.lastValue = value;
        result[axis.name] = lerp(settings.minimum, settings.maximum, value);
      }
    });

    if (stale && session) session.playing = false;
    return result;
  }
}

module.exports = new MfpLinkService();










