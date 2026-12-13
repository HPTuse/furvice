import { hashPassword } from './auth.js';
import { addDaysIso, splitAmountEvenly, todayIso } from './validators.js';

export function seedDatabase(db) {
  const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (existingCount > 0) return;

  const now = new Date().toISOString();
  const today = todayIso();

  // 1. Seed Users (Two Co-Owners + One Superuser)
  const hannahId = Number(db.prepare(`
    INSERT INTO users (
      username, display_name, cattery_name, password_hash, role, is_active,
      rehoming_min_days, strict_rehoming_age, food_refill_days, litter_refill_days,
      pickup_area_note, contact_messenger, contact_phone, created_at
    ) VALUES (?, ?, ?, ?, 'owner', 1, 90, 0, 14, 14, ?, ?, ?, ?)
  `).run(
    'hannah',
    'Hannah Reyes',
    'Hannya Cattery',
    hashPassword('hannya2026'),
    'Quezon City — Katipunan / Cubao',
    'm.me/hannyacattery.hannah',
    '+63 917 555 0142',
    now
  ).lastInsertRowid);

  const claireId = Number(db.prepare(`
    INSERT INTO users (
      username, display_name, cattery_name, password_hash, role, is_active,
      rehoming_min_days, strict_rehoming_age, food_refill_days, litter_refill_days,
      pickup_area_note, contact_messenger, contact_phone, created_at
    ) VALUES (?, ?, ?, ?, 'owner', 1, 90, 0, 14, 14, ?, ?, ?, ?)
  `).run(
    'claire',
    'Claire Reyes',
    'Hannya Cattery',
    hashPassword('hannya2026'),
    'Makati / BGC',
    'm.me/hannyacattery.claire',
    '+63 917 555 0198',
    now
  ).lastInsertRowid);

  const adminId = Number(db.prepare(`
    INSERT INTO users (
      username, display_name, cattery_name, password_hash, role, is_active, created_at
    ) VALUES (?, ?, ?, ?, 'superuser', 1, ?)
  `).run(
    'admin',
    'Platform Administrator',
    'Hannya Cattery',
    hashPassword('admin2026'),
    now
  ).lastInsertRowid);

  // 2. Shared Meetup & Delivery Terms
  db.prepare(`
    INSERT INTO cattery_terms (
      id, meetup_hours, meetup_days, service_areas, delivery_fee_notes,
      rescheduling_policy, handover_checklist, off_platform_contact, updated_by, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    '9:00 AM to 4:00 PM daily by confirmed schedule.',
    'Monday through Sunday (morning handovers preferred for kitten comfort).',
    'Metro Manila meetup points (Quezon City, Makati, BGC, Ortigas) and pet-friendly doorstep courier across NCR.',
    'Meetups at designated pickup hubs are free of charge. Doorstep pet courier fees depend on distance and are settled prior to dispatch.',
    'Rescheduling must be requested at least 24 hours before the agreed handover slot. Third-party pickup requires written buyer confirmation and valid ID.',
    'Signed health & vaccination booklet, 3-day starter kibble pack, litter-box training note, and registration papers where applicable.',
    'Message Hannya Cattery on Facebook Messenger or contact the assigned co-owner listed on each kitten profile. No website account is needed to inquire.',
    adminId,
    now
  );

  // 3. Hannah's Breeds
  const bMunchkin = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'Munchkin', now).lastInsertRowid);
  const bFold = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'Scottish Fold', now).lastInsertRowid);
  const bBsh = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'British Shorthair', now).lastInsertRowid);

  // Claire's Breed
  const bRagdoll = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(claireId, 'Ragdoll', now).lastInsertRowid);

  // 4. Adult Parent Cats (Hannah)
  const soraId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'Adult', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
  `).run(
    'CAT-1001', hannahId, 'Sora', bFold, 'Cream Tabby', 'Female', addDaysIso(today, -620),
    'Miso (Scottish Fold)', 'Haru (British Shorthair)', 'WCF Registered Dam',
    'Gentle, attentive mother with calm indoor temperament.',
    'Complete 4-in-1 + Anti-Rabies (Annual booster up to date)',
    'Quarterly broad-spectrum deworming completed',
    'Royal Canin Mother & Babycat + steamed chicken breast',
    'WCF Pedigree Papers on file',
    'Private note: Healthy weight and regular dental checks.',
    'Photo Placeholder — Sora (Scottish Fold Dam)',
    now, now
  ).lastInsertRowid);

  const kuroId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'Adult', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
  `).run(
    'CAT-1002', hannahId, 'Kuro', bMunchkin, 'Bi-Color Black & White', 'Male', addDaysIso(today, -700),
    'Unknown', 'Unknown', 'Short-legged standard Munchkin Sire',
    'Playful, curious, affectionate with visitors.',
    'Complete 4-in-1 + Anti-Rabies',
    'Quarterly deworming completed',
    'Royal Canin Indoor Adult + freeze-dried salmon treats',
    'Clinic Vaccination Booklet',
    'Private note: Annual CBC normal.',
    'Photo Placeholder — Kuro (Munchkin Sire)',
    now, now
  ).lastInsertRowid);

  // 5. Litters (Hannah)
  const litterAutumnDate = addDaysIso(today, -104);
  const litterAutumnId = Number(db.prepare(`
    INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, mother_id, father_id, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    hannahId, 'Autumn Fold Litter', litterAutumnDate, 'Scottish Fold x Munchkin',
    soraId, kuroId, 'Three sturdy kittens, litter-trained at 5 weeks.', now
  ).lastInsertRowid);

  const litterCreamDate = addDaysIso(today, -72);
  const litterCreamId = Number(db.prepare(`
    INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, mother_id, father_id, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    hannahId, 'Cream Munchkin Litter', litterCreamDate, 'Scottish Fold x Munchkin',
    soraId, kuroId, 'Still completing 3-month rearing period.', now
  ).lastInsertRowid);

  // 6. Kittens (Hannah)
  const mochiId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-1003', hannahId, litterAutumnId, 'Mochi', bMunchkin, 'Cream & White', 'Female', litterAutumnDate,
    soraId, kuroId, 'Sora (Scottish Fold)', 'Kuro (Munchkin)', 'Dam WCF line / Standard short legs',
    'Loves feather wands, settles quickly on laps, litter-box consistent.',
    '2x 4-in-1 Core Vaccine completed',
    '3x Dewormed (Pyrantel)',
    'Royal Canin Kitten Kibble + Monge Wet Kitten',
    'Official Clinic Vaccination Card (No registry papers)',
    'Private note: Clear ear check; ready for release.',
    18500, 'Photo Placeholder — Mochi (Munchkin)', now, now
  ).lastInsertRowid);

  const yuzuId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Reserved', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-1004', hannahId, litterAutumnId, 'Yuzu', bFold, 'Golden Shaded', 'Male', litterAutumnDate,
    soraId, kuroId, 'Sora (Scottish Fold)', 'Kuro (Munchkin)', 'Triple-folded ears, Dam WCF line',
    'Calm observer, enjoys afternoon window naps and gentle brushing.',
    '1st 4-in-1 completed; 2nd booster scheduled',
    '3x Dewormed',
    'Royal Canin Kitten Kibble + boiled squash mix',
    'Clinic Vaccination Card + Pedigree Copy',
    'Private note: Mild tear staining monitored; normal appetite.',
    22000, 'Photo Placeholder — Yuzu (Scottish Fold)', now, now
  ).lastInsertRowid);

  const taroId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Rehomed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-1005', hannahId, litterAutumnId, 'Taro', bBsh, 'Blue', 'Male', litterAutumnDate,
    soraId, kuroId, 'Sora (Scottish Fold)', 'Kuro (Munchkin)', 'Straight-eared British Shorthair coat',
    'Bold and friendly; greets every guest at the door.',
    '2x 4-in-1 completed',
    '3x Dewormed',
    'Royal Canin Kitten',
    'Clinic Vaccination Card',
    'Private note: Handed over healthy.',
    16000, 'Photo Placeholder — Taro (British Shorthair)', now, now
  ).lastInsertRowid);

  const noriId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-1006', hannahId, litterCreamId, 'Nori', bMunchkin, 'Calico', 'Female', litterCreamDate,
    soraId, kuroId, 'Sora (Scottish Fold)', 'Kuro (Munchkin)', 'Cream Munchkin Litter',
    'Curious and vocal at mealtime; still completing 3-month rearing window.',
    '1st 4-in-1 Core Vaccine completed',
    '2x Dewormed',
    'Royal Canin Mother & Babycat Mousse',
    'Pending final booster before release',
    'Private note: Under 90 days — hold until 3 months old.',
    19000, 'Photo Placeholder — Nori (Munchkin)', now, now
  ).lastInsertRowid);

  const bobaId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-1007', hannahId, litterCreamId, 'Boba', bFold, 'Silver Tabby', 'Male', litterCreamDate,
    soraId, kuroId, 'Sora (Scottish Fold)', 'Kuro (Munchkin)', 'Cream Munchkin Litter',
    'Affectionate sleeper; purrs immediately when picked up.',
    '1st 4-in-1 Core Vaccine completed',
    '2x Dewormed',
    'Royal Canin Mother & Babycat',
    'Pending final booster before release',
    'Private note: Under 90 days — hold until 3 months old.',
    21000, 'Photo Placeholder — Boba (Scottish Fold)', now, now
  ).lastInsertRowid);

  // 7. Claire's Litter & Kittens (Isolated Private Workspace)
  const claireLitterDate = addDaysIso(today, -96);
  const claireLitterId = Number(db.prepare(`
    INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(claireId, 'Winter Ragdoll Litter', claireLitterDate, 'Seal Bicolor Ragdoll x Blue Lynx Ragdoll', 'Makati home litter.', now).lastInsertRowid);

  db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-1008', claireId, claireLitterId, 'Cloud', bRagdoll, 'Seal Bicolor', 'Female', claireLitterDate,
    'Snow (Ragdoll)', 'Atlas (Ragdoll)', 'CFA Line', 'Floppy and gentle; loves quiet rooms.',
    '2x 4-in-1 Core Vaccine completed', '3x Dewormed', 'Orijen Kitten + Churu treats',
    'CFA Slip Available', 'Claire private note: Clear vet check.', 26000,
    'Photo Placeholder — Cloud (Ragdoll)', now, now
  );

  db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-1009', claireId, claireLitterId, 'Pebble', bRagdoll, 'Blue Mitted', 'Male', claireLitterDate,
    'Snow (Ragdoll)', 'Atlas (Ragdoll)', 'CFA Line', 'Sweet-tempered and follows owners around.',
    '2x 4-in-1 Core Vaccine completed', '3x Dewormed', 'Orijen Kitten',
    'CFA Slip Available', 'Claire private note: Clear vet check.', 24500,
    'Photo Placeholder — Pebble (Ragdoll)', now, now
  );

  // 8. Health Logs (Hannah) -> one due in 3 days, one overdue so Reminders showcase immediately
  db.prepare(`
    INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
    VALUES (?, ?, 'Vaccination', '4-in-1 Core Booster #2', ?, ?, 'Scheduled with Dr. Santos', ?)
  `).run(yuzuId, hannahId, addDaysIso(today, -18), addDaysIso(today, 3), now);

  db.prepare(`
    INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
    VALUES (?, ?, 'Deworming', 'Pyrantel Dose #3', ?, ?, 'Due for final pre-release dose', ?)
  `).run(noriId, hannahId, addDaysIso(today, -16), addDaysIso(today, -2), now);

  db.prepare(`
    INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
    VALUES (?, ?, 'Vaccination', '4-in-1 Core Booster #2', ?, NULL, 'Completed on schedule', ?)
  `).run(mochiId, hannahId, addDaysIso(today, -12), now);

  // 9. Hannah's Reservations & Transactions (including >7-day unpaid reservation + completed rehome)
  // Completed reservation for Taro (paid in full)
  const taroResId = Number(db.prepare(`
    INSERT INTO reservations (
      owner_id, cat_id, buyer_name, buyer_contact, agreed_price_php, reservation_fee_php,
      payment_plan, status, reserved_at, release_date, release_time, meetup_location, meetup_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 16000, 3000, 'Full', 'Completed', ?, ?, '10:30 AM', 'Gateway Mall Cubao Pet Hub', 'Smooth handover completed.', ?, ?)
  `).run(hannahId, taroId, 'Marco Villanueva', '@marcov_qc', addDaysIso(today, -25), addDaysIso(today, -10), now, now).lastInsertRowid);

  const taroTx1 = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Income', 3000, 'Reservation Fee', 'GCash', ?, ?, 'None', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -25), 'Reservation Fee for Taro (Marco Villanueva)', litterAutumnId, taroId, now, now).lastInsertRowid);

  db.prepare(`
    INSERT INTO reservation_payments (
      reservation_id, owner_id, payment_kind, amount_php, payment_method, paid_date,
      verified, verified_at, linked_transaction_id, notes, created_at
    ) VALUES (?, ?, 'Reservation Fee', 3000, 'GCash', ?, 1, ?, ?, 'Initial GCash deposit', ?)
  `).run(taroResId, hannahId, addDaysIso(today, -25), now, taroTx1, now);

  const taroTx2 = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Income', 13000, 'Full Payment', 'Cash', ?, ?, 'None', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -10), 'Full Balance for Taro (Marco Villanueva)', litterAutumnId, taroId, now, now).lastInsertRowid);

  db.prepare(`
    INSERT INTO reservation_payments (
      reservation_id, owner_id, payment_kind, amount_php, payment_method, paid_date,
      verified, verified_at, linked_transaction_id, notes, created_at
    ) VALUES (?, ?, 'Full Balance', 13000, 'Cash', ?, 1, ?, ?, 'Cash on meetup handover', ?)
  `).run(taroResId, hannahId, addDaysIso(today, -10), now, taroTx2, now);

  // Active Confirmed reservation for Yuzu (>7 days old with unpaid balance + upcoming release in 2 days)
  const yuzuResId = Number(db.prepare(`
    INSERT INTO reservations (
      owner_id, cat_id, buyer_name, buyer_contact, agreed_price_php, reservation_fee_php,
      payment_plan, status, reserved_at, release_date, release_time, meetup_location, meetup_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 22000, 4000, 'Installment', 'Confirmed', ?, ?, '2:00 PM', 'UP Town Center Katipunan', 'Balance payable via Bank Transfer or Cash at meetup.', ?, ?)
  `).run(hannahId, yuzuId, 'Bea Alonzo-Cruz', 'm.me/beacruzz', addDaysIso(today, -9), addDaysIso(today, 2), now, now).lastInsertRowid);

  const yuzuTx1 = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Income', 4000, 'Reservation Fee', 'GCash', ?, ?, 'None', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -9), 'Reservation Fee for Yuzu (Bea Alonzo-Cruz)', litterAutumnId, yuzuId, now, now).lastInsertRowid);

  db.prepare(`
    INSERT INTO reservation_payments (
      reservation_id, owner_id, payment_kind, amount_php, payment_method, paid_date,
      verified, verified_at, linked_transaction_id, notes, created_at
    ) VALUES (?, ?, 'Reservation Fee', 4000, 'GCash', ?, 1, ?, ?, 'Non-refundable reservation deposit', ?)
  `).run(yuzuResId, hannahId, addDaysIso(today, -9), now, yuzuTx1, now);

  // 10. Hannah's Operating Expenses (Direct, Litter Group, Activity Group, multi-month)
  // Pregnancy vet care directly on Autumn Fold Litter (before birth)
  db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 2400, 'Vet Care', 'Cash', ?, ?, 'None', ?, '', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -120), 'Sora prenatal ultrasound & supplements', litterAutumnId, now, now);

  // Litter-grouped food expense split across Autumn Fold Litter kittens
  const autumnCats = [mochiId, yuzuId, taroId];
  const litterFoodTxId = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 1800, 'Food - Wet', 'GCash', ?, ?, 'Litter', ?, '', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -18), 'Monge Kitten Wet Pouches (24-pack, >14d ago triggers refill alert)', litterAutumnId, now, now).lastInsertRowid);

  const foodShares = splitAmountEvenly(1800, autumnCats.length);
  for (let i = 0; i < autumnCats.length; i++) {
    db.prepare(`
      INSERT INTO transaction_allocations (transaction_id, cat_id, litter_id, allocated_amount_php)
      VALUES (?, ?, ?, ?)
    `).run(litterFoodTxId, autumnCats[i], litterAutumnId, foodShares[i]);
  }

  // Activity-grouped Potty Litter expense across 5 kittens (Autumn + Cream litters)
  const activityCats = [
    { id: mochiId, litter_id: litterAutumnId },
    { id: yuzuId, litter_id: litterAutumnId },
    { id: taroId, litter_id: litterAutumnId },
    { id: noriId, litter_id: litterCreamId },
    { id: bobaId, litter_id: litterCreamId }
  ];
  const litterBoxTxId = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 1250, 'Potty Litter', 'GCash', ?, ?, 'Activity', NULL, 'Potty Litter', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -5), 'Tofu & Bentonite Cat Litter 5-bag bundle', now, now).lastInsertRowid);

  const litterShares = splitAmountEvenly(1250, activityCats.length);
  for (let i = 0; i < activityCats.length; i++) {
    db.prepare(`
      INSERT INTO transaction_allocations (transaction_id, cat_id, litter_id, allocated_amount_php)
      VALUES (?, ?, ?, ?)
    `).run(litterBoxTxId, activityCats[i].id, activityCats[i].litter_id, litterShares[i]);
  }

  db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 950, 'Buyer Freebies', 'GCash', ?, ?, 'Litter', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -10), 'Starter kit carrier pouch & kibble pack for Taro', litterAutumnId, taroId, now, now);

  db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 1600, 'Vet Care', 'Bank Transfer', ?, ?, 'Litter', ?, '', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -3), 'Cream Munchkin 1st 4-in-1 shots & deworming', litterCreamId, now, now);

  // Claire's Private Expense (isolated from Hannah and Admin)
  db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 3200, 'Food - Dry', 'Bank Transfer', ?, 'Claire private Orijen Kitten 5.4kg bag', 'Litter', ?, '', NULL, ?, ?)
  `).run(claireId, addDaysIso(today, -4), claireLitterId, now, now);
}
