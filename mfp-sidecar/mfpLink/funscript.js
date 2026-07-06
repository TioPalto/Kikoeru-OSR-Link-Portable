const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { orderBy } = require('natural-orderby');
const { clamp01 } = require('./math');
const { getDeviceProfile } = require('./defaults');

const readZipEntries = (zipPath) => {
  const buffer = fs.readFileSync(zipPath);
  const entries = [];
  let offset = 0;

  while (offset < buffer.length - 30) {
    const signature = buffer.readUInt32LE(offset);
    if (signature !== 0x04034b50) {
      offset += 1;
      continue;
    }

    const compression = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const fileNameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const fileName = buffer.slice(offset + 30, offset + 30 + fileNameLength).toString('utf8');
    const dataStart = offset + 30 + fileNameLength + extraLength;
    const dataEnd = dataStart + compressedSize;
    const compressed = buffer.slice(dataStart, dataEnd);

    if (path.extname(fileName).toLowerCase() === '.funscript') {
      let text = '';
      if (compression === 0) text = compressed.toString('utf8');
      else if (compression === 8) text = zlib.inflateRawSync(compressed).toString('utf8');
      if (text) entries.push({ name: path.basename(fileName), source: zipPath, text });
    }

    offset = dataEnd;
  }

  return orderBy(entries, [(entry) => entry.name]);
};

const createKeyframes = (actions) => {
  if (!Array.isArray(actions)) return [];
  const keyframes = actions
    .map((action) => ({
      at: Number(action.at) / 1000,
      value: clamp01(Number(action.pos) / 100)
    }))
    .filter((keyframe) => Number.isFinite(keyframe.at) && keyframe.at >= 0 && Number.isFinite(keyframe.value));
  return orderBy(keyframes, [(keyframe) => keyframe.at]);
};

const parseFunscriptText = (name, source, text) => {
  const json = JSON.parse(text);
  const resources = {};
  const main = createKeyframes(json.actions);
  if (main.length) resources.L0 = { name, source, keyframes: main };

  if (Array.isArray(json.axes)) {
    json.axes.forEach((axis) => {
      if (!axis || !axis.id) return;
      const keyframes = createKeyframes(axis.actions);
      if (keyframes.length) resources[axis.id] = { name, source, keyframes };
    });
  }

  const axisNames = Object.keys(resources);
  if (!axisNames.length) return null;
  return {
    name,
    source,
    isMultiAxis: axisNames.length > 1 || (Array.isArray(json.axes) && json.axes.length > 0),
    resources
  };
};

const readScriptFile = (filePath) => {
  try {
    return parseFunscriptText(path.basename(filePath), path.dirname(filePath), fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    return null;
  }
};

const getFunscriptExtensions = (profile) => {
  const names = {};
  profile.axes.forEach((axis) => {
    axis.funscriptNames.forEach((name) => {
      if (name !== '*') names[`.${name.toLowerCase()}`] = true;
    });
  });
  return Object.keys(names).sort();
};

const baseNameWithExtension = (fileName, profile) => {
  const ext = path.extname(fileName);
  let withoutExt = path.basename(fileName, ext);
  const lower = withoutExt.toLowerCase();
  const axisExt = getFunscriptExtensions(profile).find((suffix) => lower.endsWith(suffix));
  if (axisExt) withoutExt = withoutExt.slice(0, -axisExt.length);
  return `${withoutExt}${ext}`;
};

const isUnnamedScript = (scriptName, mediaName) => (
  path.basename(scriptName, path.extname(scriptName)).toLowerCase()
    === path.basename(mediaName, path.extname(mediaName)).toLowerCase()
);

const unique = (items) => Array.from(new Set(items));

const findNamesMatchingAxis = (axis, scriptNames, mediaName, profile) => {
  const result = [];
  axis.funscriptNames.forEach((funscriptName) => {
    scriptNames.forEach((scriptName) => {
      const scriptBaseName = baseNameWithExtension(scriptName, profile);
      if (!isUnnamedScript(scriptBaseName, mediaName)) return;

      const scriptWithoutExtension = path.basename(scriptName, path.extname(scriptName));
      if (funscriptName === '*' && isUnnamedScript(scriptName, mediaName)) {
        result.push(scriptName);
      } else if (scriptWithoutExtension.toLowerCase().endsWith(`.${funscriptName.toLowerCase()}`)) {
        result.push(scriptName);
      }
    });
  });
  return unique(result);
};


const searchScripts = (mediaPath, config) => {
  const mediaName = path.basename(mediaPath);
  const mediaDir = path.dirname(mediaPath);
  const mediaWithoutExtension = path.basename(mediaName, path.extname(mediaName));
  const profile = getDeviceProfile(config.tcode.version);
  const found = [];
  const zipPath = path.join(mediaDir, `${mediaWithoutExtension}.zip`);

  if (fs.existsSync(zipPath)) {
    readZipEntries(zipPath).forEach((entry) => {
      try {
        const parsed = parseFunscriptText(entry.name, entry.source, entry.text);
        if (parsed) found.push(parsed);
      } catch (err) {
        if (config.debugTCode) console.warn('[MFP_LINK] failed to parse zipped funscript:', err.message || err);
      }
    });
  }

  const mediaLower = mediaWithoutExtension.toLowerCase();
  const files = orderBy(fs.readdirSync(mediaDir)
    .filter((name) => {
      const lower = name.toLowerCase();
      return lower.endsWith('funscript') && lower.startsWith(`${mediaLower}.`);
    })
    .map((name) => path.join(mediaDir, name)), [(name) => name]);

  files.forEach((file) => {
    const parsed = readScriptFile(file);
    if (parsed) found.push(parsed);
  });

  const matched = {};
  const ignored = [];
  const multiAxisScripts = found.filter((script) => script.isMultiAxis);
  if (multiAxisScripts.length) {
    const script = multiAxisScripts[0];
    profile.axes.forEach((axis) => {
      matched[axis.name] = script.resources[axis.name] || null;
    });
    multiAxisScripts.slice(1).forEach((script) => ignored.push({ name: script.name, source: script.source, reason: 'multi-axis already matched' }));
  }

  const singleAxisScripts = found.filter((script) => !script.isMultiAxis);
  const singleAxisNames = singleAxisScripts.map((script) => script.name);
  profile.axes.forEach((axis) => {
    const matchedNames = findNamesMatchingAxis(axis, singleAxisNames, mediaName, profile);
    matchedNames.forEach((name) => {
      const script = singleAxisScripts.find((item) => item.name === name);
      if (!script) return;
      if (!matched[axis.name]) matched[axis.name] = script.resources.L0;
      else ignored.push({ name: script.name, source: script.source, axis: axis.name, reason: 'axis already matched' });
    });
  });


  Object.keys(matched).forEach((axis) => {
    if (!matched[axis]) delete matched[axis];
  });

  return {
    mediaPath,
    matched,
    ignored,
    found: found.map((script) => ({ name: script.name, source: script.source, isMultiAxis: script.isMultiAxis }))
  };
};

const interpolate = (keyframes, position) => {
  if (!keyframes || !keyframes.length) return NaN;
  if (position < keyframes[0].at) return NaN;
  if (position > keyframes[keyframes.length - 1].at) return NaN;

  let low = 0;
  let high = keyframes.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (keyframes[mid].at <= position) low = mid + 1;
    else high = mid - 1;
  }

  const index = Math.max(0, high);
  const current = keyframes[index];
  const next = keyframes[index + 1];
  if (!next) return current.value;
  if (next.at <= current.at) return current.value;
  const t = (position - current.at) / (next.at - current.at);
  return current.value + (next.value - current.value) * Math.max(0, Math.min(1, t));
};

module.exports = {
  searchScripts,
  interpolate
};


