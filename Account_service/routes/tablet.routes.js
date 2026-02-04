const express = require('express');
const { registerTablet, loginResident, verifyPinEndpoint, logoutResident, getSessions, listTablets, deleteTablet, getTabletConfig } = require('../controllers/tablet.controller');
const { requireAuth, requireRole, requireTabletAccess } = require('../middleware/auth.middleware');

const router = express.Router();

// Public route for development (tablet selection)
router.get('/', listTablets);

// Admin-only routes
router.post('/register', requireAuth, requireRole(['admin']), registerTablet);
router.post('/:tabletId/login', requireAuth, requireRole(['admin']), loginResident);
router.post('/:tabletId/logout', requireAuth, requireRole(['admin']), logoutResident);
router.delete('/:tabletId', requireAuth, requireRole(['admin']), deleteTablet);
router.get('/:tabletId/config', requireAuth, requireRole(['admin']), getTabletConfig);

// Tablet access routes (public for development)
router.post('/:tabletId/verify-pin', verifyPinEndpoint);
router.get('/:tabletId/sessions', getSessions);

module.exports = router;
