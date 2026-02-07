const express = require('express');
const { registerTablet, loginResident, verifyPinEndpoint, logoutResident, getSessions, listTablets, deleteTablet, getTabletConfig } = require('../controllers/tablet.controller');
const { requireAuth, requireRole, requireTabletAccess } = require('../middleware/auth.middleware');

const router = express.Router();

// Public route for development (tablet selection)
router.get('/', listTablets);

// Admin and staff routes
router.post('/register', requireAuth, requireRole(['admin', 'staff']), registerTablet);
router.post('/:tabletId/login', requireAuth, requireRole(['admin', 'staff']), loginResident);
router.post('/:tabletId/logout', requireAuth, requireRole(['admin', 'staff']), logoutResident);
router.delete('/:tabletId', requireAuth, requireRole(['admin', 'staff']), deleteTablet);
router.get('/:tabletId/config', requireAuth, requireRole(['admin', 'staff']), getTabletConfig);

// Tablet access routes (public for simulation - in production, these would be on physically separate devices)
router.post('/:tabletId/verify-pin', verifyPinEndpoint);
router.get('/:tabletId/sessions', getSessions);

module.exports = router;
