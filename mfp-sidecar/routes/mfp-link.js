const express = require('express');
const router = express.Router();
const { config } = require('../config');
const mfpLink = require('../mfpLink/service');

const isAdmin = (req) => !config.auth || (req.user && req.user.name === 'admin');
const requireAdmin = (req, res) => {
  if (isAdmin(req)) return true;
  res.status(403).send({ error: 'Only admin can use MultiFunPlayer Link.' });
  return false;
};

router.get('/state', (req, res) => {
  if (!requireAdmin(req, res)) return;
  res.send(mfpLink.getState());
});

router.put('/config', (req, res, next) => {
  if (!requireAdmin(req, res)) return;
  try {
    res.send({ config: mfpLink.saveConfig(req.body.config || {}) });
  } catch (err) {
    next(err);
  }
});

router.get('/ports', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  try {
    res.send({ ports: await mfpLink.listPorts() });
  } catch (err) {
    res.status(503).send({ error: err.message || String(err) });
  }
});

router.post('/connect', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  try {
    res.send(await mfpLink.connect());
  } catch (err) {
    res.status(500).send({ error: err.message || String(err) });
  }
});

router.post('/disconnect', async (req, res, next) => {
  if (!requireAdmin(req, res)) return;
  try {
    res.send(await mfpLink.disconnect(true));
  } catch (err) {
    next(err);
  }
});

router.post('/test-axis', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  try {
    const axis = req.body.axis || 'L0';
    const value = Number(req.body.value);
    res.send(mfpLink.sendTestAxis(axis, Number.isFinite(value) ? value : 0.5));
  } catch (err) {
    res.status(500).send({ error: err.message || String(err) });
  }
});


router.post('/player-event', async (req, res) => {
  if (!requireAdmin(req, res)) return;
  try {
    await mfpLink.handlePlayerEvent(req.user, 'http:' + (req.ip || 'local'), req.body || {});
    res.send(mfpLink.getState());
  } catch (err) {
    res.status(500).send({ error: err.message || String(err) });
  }
});
module.exports = router;




