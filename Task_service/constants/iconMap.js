// Task_service/constants/iconMap.js
// Single source of truth for category → emoji mapping.
// Keep this in sync with Frontend_service/src/constants/iconMap.ts

const ICON_MAP = {
  medication: '💊',
  meals:      '🍽️',
  hygiene:    '🪥',
  chores:     '🧹',
  other:      '📋',
};

const DEFAULT_ICON = ICON_MAP.other;

/**
 * Returns the emoji for a given category, falling back to DEFAULT_ICON.
 * @param {string} category
 * @returns {string}
 */
function iconForCategory(category) {
  return ICON_MAP[category] || DEFAULT_ICON;
}

module.exports = { ICON_MAP, DEFAULT_ICON, iconForCategory };
