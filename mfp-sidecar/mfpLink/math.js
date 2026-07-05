const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clamp01 = (value) => clamp(Number.isFinite(value) ? value : 0, 0, 1);
const lerp = (from, to, t) => from + (to - from) * clamp01(t);

module.exports = {
  clamp,
  clamp01,
  lerp
};
