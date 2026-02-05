const express = require('express');
const cookieParser = require('cookie-parser');
const { login, logout, refresh, register } = require('../controllers/auth.controller');
const { requireAuth } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(cookieParser());

router.post('/register', register); // TEMPORARY: For initial admin creation
router.post('/login', login);
router.post('/logout', requireAuth, logout);
router.post('/refresh', refresh);

// simple "who am I"
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
