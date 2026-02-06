// Frontend_service/src/constants/iconMap.ts
// Single source of truth for category → emoji mapping.
// Keep this in sync with Task_service/constants/iconMap.js

export const ICON_MAP: Record<string, string> = {
  medication: '💊',
  meals:      '🍽️',
  hygiene:    '🪥',
  chores:     '🧹',
  other:      '📋',
} as const

export const DEFAULT_ICON = ICON_MAP.other

/** Returns the emoji for a given category, falling back to DEFAULT_ICON. */
export function iconForCategory(category: string): string {
  return ICON_MAP[category] ?? DEFAULT_ICON
}

/** Ordered list for the admin icon picker UI. */
export const ICON_OPTIONS: { category: string; icon: string; label: string }[] = [
  { category: 'medication', icon: ICON_MAP.medication, label: 'Medication' },
  { category: 'meals',      icon: ICON_MAP.meals,      label: 'Meals' },
  { category: 'hygiene',    icon: ICON_MAP.hygiene,    label: 'Hygiene' },
  { category: 'chores',     icon: ICON_MAP.chores,     label: 'Chores' },
  { category: 'other',      icon: ICON_MAP.other,      label: 'Other' },
]
