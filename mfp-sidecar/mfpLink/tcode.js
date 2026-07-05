const { clamp01 } = require('./math');
const { getDeviceProfile } = require('./defaults');

const formatValue = (value, precision) => {
  const max = Math.pow(10, precision) - 1;
  const rounded = Math.round(clamp01(value) * max);
  return String(rounded).padStart(precision, '0');
};

const isDirty = (value, lastValue, precision) => {
  const valueFinite = Number.isFinite(value);
  const lastFinite = Number.isFinite(lastValue);
  const max = Math.pow(10, precision) - 1;
  if (valueFinite !== lastFinite) return true;
  if (!valueFinite || !lastFinite) return false;
  return Math.abs(lastValue - value) * (max + 1) >= 1;
};

const buildCommandLine = (values, options) => {
  const version = options.version || 'TCode-0.3';
  const profile = getDeviceProfile(version);
  const precision = profile.outputPrecision;
  const includeInterval = options.includeInterval !== false;
  const intervalMs = options.intervalMs || 0;
  const commands = [];

  Object.keys(values).forEach((axisName) => {
    const value = values[axisName];
    if (!Number.isFinite(value)) return;
    let command = `${axisName}${formatValue(value, precision)}`;
    if (includeInterval) command += `I${Math.floor(intervalMs + 0.75)}`;
    commands.push(command);
  });

  return commands.length ? `${commands.join(' ')}\n` : '';
};

module.exports = {
  buildCommandLine,
  isDirty
};
