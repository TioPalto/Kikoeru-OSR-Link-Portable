const fs = require('fs');
const path = require('path');

const appRoot = path.resolve(__dirname, '..');
const configPath = path.join(appRoot, 'config', 'config.json');

const stripBom = (text) => String(text || '').replace(/^\uFEFF/, '').replace(/^\u00EF\u00BB\u00BF/, '');
const readConfig = () => JSON.parse(stripBom(fs.readFileSync(configPath, 'utf8')));
const writeConfig = (nextConfig) => {
  fs.writeFileSync(configPath, JSON.stringify(nextConfig, null, 2), 'utf8');
};

let config = readConfig();

const setConfig = (nextConfig) => {
  const normalized = nextConfig || {};
  Object.keys(config).forEach((key) => delete config[key]);
  Object.assign(config, normalized);
  writeConfig(config);
};

module.exports = { config, setConfig, configPath, appRoot };
