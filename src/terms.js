export const TERM_FIELDS = [
  'meetup_hours',
  'meetup_days',
  'service_areas',
  'delivery_fee_notes',
  'rescheduling_policy',
  'handover_checklist',
  'off_platform_contact'
];

// Catteries added since accounts opened to everyone have their own terms. The original co-owners share the default row.
export function getTermsRow(db, ownerId = null) {
  if (ownerId !== null) {
    const own = db.prepare('SELECT * FROM cattery_terms WHERE owner_id = ?').get(ownerId);
    if (own) return own;
  }
  return db.prepare('SELECT * FROM cattery_terms WHERE owner_id IS NULL ORDER BY id LIMIT 1').get();
}

/** Gives a new cattery its own copy of the default terms, so editing them affects nobody else. */
export function copyDefaultTerms(db, ownerId) {
  const cols = TERM_FIELDS.join(', ');
  db.prepare(`
    INSERT INTO cattery_terms (owner_id, ${cols}, updated_by, updated_at)
    SELECT ?, ${cols}, ?, ? FROM cattery_terms WHERE owner_id IS NULL ORDER BY id LIMIT 1
  `).run(ownerId, ownerId, new Date().toISOString());
}
