const deepClone = (value) => JSON.parse(JSON.stringify(value));

const deviceProfiles = {
  'TCode-0.2': {
    outputPrecision: 3,
    axes: [
      { name: 'L0', friendlyName: 'Up/Down', funscriptNames: ['*', 'stroke', 'L0', 'up'], enabled: true, defaultValue: 0.5 },
      { name: 'L1', friendlyName: 'Forward/Backward', funscriptNames: ['surge', 'L1', 'forward'], enabled: true, defaultValue: 0.5 },
      { name: 'L2', friendlyName: 'Left/Right', funscriptNames: ['sway', 'L2', 'left'], enabled: true, defaultValue: 0.5 },
      { name: 'R0', friendlyName: 'Twist', funscriptNames: ['twist', 'R0', 'yaw'], enabled: true, defaultValue: 0.5 },
      { name: 'R1', friendlyName: 'Roll', funscriptNames: ['roll', 'R1'], enabled: true, defaultValue: 0.5 },
      { name: 'R2', friendlyName: 'Pitch', funscriptNames: ['pitch', 'R2'], enabled: true, defaultValue: 0.5 },
      { name: 'V0', friendlyName: 'Vibrate', funscriptNames: ['vib', 'V0'], enabled: false, defaultValue: 0 },
      { name: 'V1', friendlyName: 'Pump', funscriptNames: ['pump', 'lube', 'V1'], enabled: false, defaultValue: 0 },
      { name: 'L3', friendlyName: 'Suction', funscriptNames: ['suck', 'valve', 'L3'], enabled: false, defaultValue: 0 }
    ]
  },
  'TCode-0.3': {
    outputPrecision: 4,
    axes: [
      { name: 'L0', friendlyName: 'Up/Down', funscriptNames: ['*', 'stroke', 'L0', 'up'], enabled: true, defaultValue: 0.5 },
      { name: 'L1', friendlyName: 'Forward/Backward', funscriptNames: ['surge', 'L1', 'forward'], enabled: true, defaultValue: 0.5 },
      { name: 'L2', friendlyName: 'Left/Right', funscriptNames: ['sway', 'L2', 'left'], enabled: true, defaultValue: 0.5 },
      { name: 'R0', friendlyName: 'Twist', funscriptNames: ['twist', 'R0', 'yaw'], enabled: true, defaultValue: 0.5 },
      { name: 'R1', friendlyName: 'Roll', funscriptNames: ['roll', 'R1'], enabled: true, defaultValue: 0.5 },
      { name: 'R2', friendlyName: 'Pitch', funscriptNames: ['pitch', 'R2'], enabled: true, defaultValue: 0.5 },
      { name: 'V0', friendlyName: 'Vibrate', funscriptNames: ['vib', 'V0'], enabled: false, defaultValue: 0 },
      { name: 'V1', friendlyName: 'Pump', funscriptNames: ['pump', 'V1'], enabled: false, defaultValue: 0 },
      { name: 'A0', friendlyName: 'Valve', funscriptNames: ['valve', 'A0'], enabled: false, defaultValue: 0 },
      { name: 'A1', friendlyName: 'Suction', funscriptNames: ['suck', 'A1'], enabled: false, defaultValue: 0 },
      { name: 'A2', friendlyName: 'Lube', funscriptNames: ['lube', 'A2'], enabled: false, defaultValue: 0 }
    ]
  }
};

const createAxisSettings = (axis) => ({
  name: axis.name,
  friendlyName: axis.friendlyName,
  funscriptNames: axis.funscriptNames.slice(),
  defaultValue: axis.defaultValue,
  outputEnabled: axis.enabled,
  minimum: 0,
  maximum: 1,
  offset: 0,
  scriptScale: 1,
  smoothingEnabled: true,
  smoothingTimeMs: 80,
  invertScript: false,
  autoHomeEnabled: true,
  autoHomeDelay: /^V\d$/.test(axis.name) ? 0 : 5,
  autoHomeDuration: /^V\d$/.test(axis.name) ? 1 : 3,
  autoHomeTargetValue: axis.defaultValue,
  autoHomeInsideScript: false,
  speedLimitEnabled: false,
  speedLimitUnitsPerSecond: 10,
  smartLimit: {
    enabled: false,
    mode: 'value',
    targetValue: axis.defaultValue,
    inputAxis: null,
    points: [{ x: 25, y: 100 }, { x: 90, y: 0 }]
  },
  motionProvider: {
    enabled: false,
    type: null,
    blend: 0,
    fillGaps: false,
    minimumGapDuration: 5,
    updateWhenPaused: false,
    updateWithoutScript: false,
    updateWithAxis: /^R\d$/.test(axis.name) ? 'L0' : null,
    settings: {}
  }
});

const getDeviceProfile = (version) => deviceProfiles[version] || deviceProfiles['TCode-0.3'];

const createDefaultAxesSettings = (version) => {
  const profile = getDeviceProfile(version);
  const result = {};
  profile.axes.forEach((axis) => {
    result[axis.name] = createAxisSettings(axis);
  });
  return result;
};

const normalizeMfpLinkConfig = (config) => {
  const cfg = config || {};
  const { enabled: _removedEnabled, autoConnectEnabled: _removedAutoConnectEnabled, autoConnectRetryIntervalMs: _removedAutoConnectRetryIntervalMs, ...cfgForMerge } = cfg;
  const serialInput = cfg.serial || {};
  const syncInput = cfg.sync || {};
  const heartbeatIntervalMs = cfg.heartbeatIntervalMs || syncInput.heartbeatIntervalMs || 100;
  const staleSessionTimeoutMs = cfg.staleSessionTimeoutMs || syncInput.staleAfterMs || 2000;
  const tcode = Object.assign({
    version: 'TCode-0.3',
    updateIntervalMs: 10,
    usePreciseSleep: false,
    offloadElapsedTime: false,
    sendDirtyAxesOnly: true,
    additionalElapsedMs: 2
  }, cfg.tcode || {});
  const defaults = createDefaultAxesSettings(tcode.version);
  const axes = Object.assign({}, defaults, cfg.axes || {});
  Object.keys(defaults).forEach((axisName) => {
    axes[axisName] = Object.assign({}, defaults[axisName], axes[axisName] || {});
    axes[axisName].smoothingEnabled = typeof axes[axisName].smoothingEnabled === 'boolean' ? axes[axisName].smoothingEnabled : defaults[axisName].smoothingEnabled;
    axes[axisName].smoothingTimeMs = Number.isFinite(Number(axes[axisName].smoothingTimeMs)) ? Number(axes[axisName].smoothingTimeMs) : defaults[axisName].smoothingTimeMs;
    axes[axisName].smartLimit = Object.assign({}, defaults[axisName].smartLimit, (axes[axisName] || {}).smartLimit || {});
    axes[axisName].motionProvider = Object.assign({}, defaults[axisName].motionProvider, (axes[axisName] || {}).motionProvider || {});
  });

  return Object.assign({
    debugTCode: false,
    heartbeatIntervalMs,
    staleSessionTimeoutMs,
    requireAdmin: true,
    serial: {},
    sync: {},
    noScriptOutput: false
  }, cfgForMerge, {
    tcode,
    serial: Object.assign({
      selectedPort: serialInput.selectedPort || serialInput.port || '',
      baudRate: 115200,
      parity: 'none',
      stopBits: 1,
      dataBits: 8,
      handshake: 'none',
      dtrEnable: true,
      rtsEnable: true,
      readTimeout: 250,
      writeTimeout: 250,
      writeBufferSize: 2048,
      readBufferSize: 4096
    }, serialInput),
    sync: Object.assign({
      duration: 4,
      syncOnMediaResourceChanged: true,
      syncOnScriptResourceChanged: true,
      syncOnMediaPlayPause: true,
      syncOnSeek: true,
      syncOnAutoHomeStartEnd: true
    }, syncInput),
    axes
  });
};

module.exports = {
  deepClone,
  deviceProfiles,
  getDeviceProfile,
  createDefaultAxesSettings,
  normalizeMfpLinkConfig
};


