import crypto from 'node:crypto';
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
    ) VALUES (?, ?, ?, ?, 'owner', 1, 90, 0, 14, 21, ?, ?, ?, ?)
  `).run(
    'hannah',
    'Hannah Reyes',
    'Hannya Cattery',
    hashPassword('hannya2026'),
    'Quezon City — Vertis North / Katipunan',
    'm.me/hannyacattery.hannah',
    '+63 917 820 4110',
    now
  ).lastInsertRowid);

  const claireId = Number(db.prepare(`
    INSERT INTO users (
      username, display_name, cattery_name, password_hash, role, is_active,
      rehoming_min_days, strict_rehoming_age, food_refill_days, litter_refill_days,
      pickup_area_note, contact_messenger, contact_phone, created_at
    ) VALUES (?, ?, ?, ?, 'owner', 1, 90, 0, 14, 21, ?, ?, ?, ?)
  `).run(
    'claire',
    'Claire Reyes',
    'Hannya Cattery',
    hashPassword('hannya2026'),
    'Taguig — BGC High Street / Makati Ayala',
    'm.me/hannyacattery.claire',
    '+63 917 820 4195',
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
    '10:00 AM to 5:00 PM daily by confirmed appointment.',
    'Monday through Sunday (morning handovers recommended for cooler travel).',
    'Metro Manila meetup hubs (Vertis North, Katipunan, Ortigas, Makati, BGC) and climate-controlled pet courier across NCR, Cavite, and Rizal.',
    'Handovers at designated meetup hubs carry no extra fee. Doorstep pet transport is quoted by distance and settled prior to dispatch.',
    'Schedule changes require at least 24 hours notice before the agreed handover window. Authorized representatives must present buyer confirmation and a valid government ID.',
    'Signed clinic vaccination booklet, deworming schedule card, 3-day starter kibble portion, litter transition guide, and pedigree or registry slip where applicable.',
    'Each kitten profile is shared via a private collectible card link directly by the assigned co-owner. Reach out on Facebook Messenger or SMS to inquire — no buyer account is needed.',
    adminId,
    now
  );

  // 3. Starter Breeds (Hannah & Claire)
  const bMunchkin = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'Munchkin', now).lastInsertRowid);
  const bFold = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'Scottish Fold', now).lastInsertRowid);
  const bBsh = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'British Shorthair', now).lastInsertRowid);
  db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'Ragdoll', now);
  db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'Persian', now);
  const bStraight = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(hannahId, 'Scottish Straight', now).lastInsertRowid);

  const bClaireRagdoll = Number(db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(claireId, 'Ragdoll', now).lastInsertRowid);
  db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(claireId, 'British Shorthair', now);
  db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(claireId, 'Siamese', now);
  db.prepare('INSERT INTO breeds (owner_id, name, created_at) VALUES (?, ?, ?)').run(claireId, 'Bengal', now);

  // 4. Adult Parent Cats (Hannah)
  const kikiId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'Adult', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
  `).run(
    'CAT-2001', hannahId, 'Kiki', bFold, 'Lilac Tabby', 'Female', addDaysIso(today, -640),
    'Miso (Scottish Fold)', 'Haru (British Shorthair)', 'WCF Registered Dam',
    'Gentle, attentive mother with calm indoor temperament.',
    'Complete 4-in-1 + Anti-Rabies (Annual booster up to date)',
    'Quarterly broad-spectrum deworming completed',
    'Royal Canin Mother & Babycat + steamed chicken breast',
    'WCF Pedigree Papers on file',
    'Private note: Healthy weight and regular dental checks.',
    'Photo Placeholder — Kiki · Lilac Tabby Scottish Fold (Dam)',
    now, now
  ).lastInsertRowid);

  const otisId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'Adult', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
  `).run(
    'CAT-2002', hannahId, 'Otis', bMunchkin, 'Blue & White Bicolor', 'Male', addDaysIso(today, -715),
    'Unknown', 'Unknown', 'Short-legged standard Munchkin Sire',
    'Playful, curious, affectionate with visitors.',
    'Complete 4-in-1 + Anti-Rabies',
    'Quarterly deworming completed',
    'Royal Canin Indoor Adult + freeze-dried salmon treats',
    'Clinic Vaccination Booklet',
    'Private note: Annual CBC normal.',
    'Photo Placeholder — Otis · Blue & White Munchkin (Sire)',
    now, now
  ).lastInsertRowid);

  // 5. Litters (Hannah)
  const litterSpringDate = addDaysIso(today, -102);
  const litterSpringId = Number(db.prepare(`
    INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, mother_id, father_id, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    hannahId, 'Spring Fold Litter', litterSpringDate, 'Scottish Fold x Munchkin',
    kikiId, otisId, 'Three sturdy kittens, litter-trained at 5 weeks.', now
  ).lastInsertRowid);

  const litterVelvetDate = addDaysIso(today, -68);
  const litterVelvetId = Number(db.prepare(`
    INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, mother_id, father_id, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    hannahId, 'Velvet Coat Litter', litterVelvetDate, 'Scottish Fold x Munchkin',
    kikiId, otisId, 'Still completing 3-month rearing period.', now
  ).lastInsertRowid);

  // 6. Kittens (Hannah)
  const puddingId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-2003', hannahId, litterSpringId, 'Pudding', bMunchkin, 'Cream Bicolor', 'Female', litterSpringDate,
    kikiId, otisId, 'Kiki (Scottish Fold)', 'Otis (Munchkin)', 'Dam WCF line / Standard short legs',
    'Loves feather wands, settles quickly on laps, litter-box consistent.',
    '2x 4-in-1 Core Vaccine completed',
    '3x Dewormed (Pyrantel)',
    'Royal Canin Kitten Kibble + Wet Kitten Pouches',
    'Official Clinic Vaccination Card (No registry papers)',
    'Private note: Clear ear check; ready for release.',
    19500, 'Photo Placeholder — Pudding · Cream Bicolor Munchkin', now, now
  ).lastInsertRowid);

  const matchaId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Reserved', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-2004', hannahId, litterSpringId, 'Matcha', bFold, 'Silver Shaded', 'Male', litterSpringDate,
    kikiId, otisId, 'Kiki (Scottish Fold)', 'Otis (Munchkin)', 'Triple-folded ears, Dam WCF line',
    'Calm observer, enjoys afternoon window naps and gentle brushing.',
    '1st 4-in-1 completed; 2nd booster scheduled',
    '3x Dewormed',
    'Royal Canin Kitten Kibble + steamed squash mix',
    'Clinic Vaccination Card + Pedigree Copy',
    'Private note: Mild tear staining monitored; normal appetite.',
    23000, 'Photo Placeholder — Matcha · Silver Shaded Scottish Fold', now, now
  ).lastInsertRowid);

  const sesameId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Rehomed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-2005', hannahId, litterSpringId, 'Sesame', bBsh, 'Blue Solid', 'Male', litterSpringDate,
    kikiId, otisId, 'Kiki (Scottish Fold)', 'Otis (Munchkin)', 'Straight-eared British Shorthair coat',
    'Bold and friendly; greets every guest at the door.',
    '2x 4-in-1 completed',
    '3x Dewormed',
    'Royal Canin Kitten',
    'Clinic Vaccination Card',
    'Private note: Handed over healthy.',
    17500, 'Photo Placeholder — Sesame · Blue British Shorthair', now, now
  ).lastInsertRowid);

  const biscuitId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, share_token, share_enabled, shared_at,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 1, ?, ?, ?)
  `).run(
    'CAT-2006', hannahId, litterVelvetId, 'Biscuit', bMunchkin, 'Cinnamon Calico', 'Female', litterVelvetDate,
    kikiId, otisId, 'Kiki (Scottish Fold)', 'Otis (Munchkin)', 'Velvet Coat Litter',
    'Curious and vocal at mealtime; still completing 3-month rearing window.',
    '1st 4-in-1 Core Vaccine completed',
    '2x Dewormed',
    'Royal Canin Mother & Babycat Mousse',
    'Pending final booster before release',
    'Private note: Under 90 days — hold until 3 months old.',
    20000, 'Photo Placeholder — Biscuit · Cinnamon Calico Munchkin',
    crypto.randomBytes(16).toString('hex'), now, now, now
  ).lastInsertRowid);

  const wafflesId = Number(db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_id, father_id, mother_label, father_label, pedigree_info, personality,
      vaccination_summary, deworming_summary, diet, registration_papers, medical_notes,
      price_php, photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-2007', hannahId, litterVelvetId, 'Waffles', bStraight, 'Golden Tabby', 'Male', litterVelvetDate,
    kikiId, otisId, 'Kiki (Scottish Fold)', 'Otis (Munchkin)', 'Velvet Coat Litter',
    'Affectionate sleeper; purrs immediately when picked up.',
    '1st 4-in-1 Core Vaccine completed',
    '2x Dewormed',
    'Royal Canin Mother & Babycat',
    'Pending final booster before release',
    'Private note: Under 90 days — hold until 3 months old.',
    18000, 'Photo Placeholder — Waffles · Golden Tabby Scottish Straight', now, now
  ).lastInsertRowid);

  // 7. Claire's Litter & Kittens (Isolated Private Workspace)
  const claireLitterDate = addDaysIso(today, -98);
  const claireLitterId = Number(db.prepare(`
    INSERT INTO litters (owner_id, litter_name, litter_date, parent_breeds, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(claireId, 'Alabaster Ragdoll Litter', claireLitterDate, 'Seal Mitted Ragdoll x Blue Bicolor Ragdoll', 'BGC home litter.', now).lastInsertRowid);

  db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-2008', claireId, claireLitterId, 'Misty', bClaireRagdoll, 'Blue Bicolor', 'Female', claireLitterDate,
    'Snow (Ragdoll)', 'Atlas (Ragdoll)', 'CFA Line', 'Floppy and gentle; loves quiet rooms.',
    '2x 4-in-1 Core Vaccine completed', '3x Dewormed', 'Orijen Kitten + Churu treats',
    'CFA Slip Available', 'Claire private note: Clear vet check.', 27000,
    'Photo Placeholder — Misty · Blue Bicolor Ragdoll', now, now
  );

  db.prepare(`
    INSERT INTO cats (
      cat_code, owner_id, litter_id, name, breed_id, color, sex, birth_date, status,
      mother_label, father_label, pedigree_info, personality, vaccination_summary,
      deworming_summary, diet, registration_papers, medical_notes, price_php,
      photo_path, placeholder_label, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Available', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
  `).run(
    'CAT-2009', claireId, claireLitterId, 'Casper', bClaireRagdoll, 'Seal Mitted', 'Male', claireLitterDate,
    'Snow (Ragdoll)', 'Atlas (Ragdoll)', 'CFA Line', 'Sweet-tempered and follows owners around.',
    '2x 4-in-1 Core Vaccine completed', '3x Dewormed', 'Orijen Kitten',
    'CFA Slip Available', 'Claire private note: Clear vet check.', 25500,
    'Photo Placeholder — Casper · Seal Mitted Ragdoll', now, now
  );

  // 8. Health Logs (Hannah) -> one due in 3 days, one overdue so Reminders showcase immediately
  db.prepare(`
    INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
    VALUES (?, ?, 'Vaccination', '4-in-1 Core Booster #2', ?, ?, 'Scheduled with Dr. Santos', ?)
  `).run(matchaId, hannahId, addDaysIso(today, -18), addDaysIso(today, 3), now);

  db.prepare(`
    INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
    VALUES (?, ?, 'Deworming', 'Pyrantel Deworming Dose #3', ?, ?, 'Due for final pre-release dose', ?)
  `).run(biscuitId, hannahId, addDaysIso(today, -16), addDaysIso(today, -2), now);

  db.prepare(`
    INSERT INTO health_logs (cat_id, owner_id, log_type, title, administered_date, next_due_date, notes, created_at)
    VALUES (?, ?, 'Vaccination', '4-in-1 Core Booster #2', ?, NULL, 'Completed on schedule', ?)
  `).run(puddingId, hannahId, addDaysIso(today, -11), now);

  // 9. Hannah's Reservations & Transactions (including >7-day unpaid reservation + completed rehome)
  // Completed reservation for Sesame (paid in full)
  const sesameResId = Number(db.prepare(`
    INSERT INTO reservations (
      owner_id, cat_id, buyer_name, buyer_contact, agreed_price_php, reservation_fee_php,
      payment_plan, status, reserved_at, release_date, release_time, meetup_location, meetup_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 17500, 3500, 'Full', 'Completed', ?, ?, '11:00 AM', 'Vertis North Pet Lounge', 'Smooth handover completed.', ?, ?)
  `).run(hannahId, sesameId, 'Daniela Morales', '@danielam_qc', addDaysIso(today, -24), addDaysIso(today, -8), now, now).lastInsertRowid);

  const sesameTx1 = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Income', 3500, 'Reservation Fee', 'GCash', ?, ?, 'None', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -24), 'Reservation Fee for Sesame (Daniela Morales)', litterSpringId, sesameId, now, now).lastInsertRowid);

  db.prepare(`
    INSERT INTO reservation_payments (
      reservation_id, owner_id, payment_kind, amount_php, payment_method, paid_date,
      verified, verified_at, linked_transaction_id, notes, created_at
    ) VALUES (?, ?, 'Reservation Fee', 3500, 'GCash', ?, 1, ?, ?, 'Initial GCash deposit', ?)
  `).run(sesameResId, hannahId, addDaysIso(today, -24), now, sesameTx1, now);

  const sesameTx2 = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Income', 14000, 'Full Payment', 'Bank Transfer', ?, ?, 'None', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -8), 'Full Balance for Sesame (Daniela Morales)', litterSpringId, sesameId, now, now).lastInsertRowid);

  db.prepare(`
    INSERT INTO reservation_payments (
      reservation_id, owner_id, payment_kind, amount_php, payment_method, paid_date,
      verified, verified_at, linked_transaction_id, notes, created_at
    ) VALUES (?, ?, 'Full Balance', 14000, 'Bank Transfer', ?, 1, ?, ?, 'Settled on meetup handover', ?)
  `).run(sesameResId, hannahId, addDaysIso(today, -8), now, sesameTx2, now);

  // Active Confirmed reservation for Matcha (>7 days old with unpaid balance + upcoming release in 2 days)
  const matchaResId = Number(db.prepare(`
    INSERT INTO reservations (
      owner_id, cat_id, buyer_name, buyer_contact, agreed_price_php, reservation_fee_php,
      payment_plan, status, reserved_at, release_date, release_time, meetup_location, meetup_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 23000, 5000, 'Installment', 'Confirmed', ?, ?, '2:30 PM', 'UP Town Center Katipunan', 'Balance payable via Bank Transfer or Cash at meetup.', ?, ?)
  `).run(hannahId, matchaId, 'Rafael Mendoza', 'm.me/rafmendoza', addDaysIso(today, -10), addDaysIso(today, 2), now, now).lastInsertRowid);

  const matchaTx1 = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Income', 5000, 'Reservation Fee', 'GCash', ?, ?, 'None', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -10), 'Reservation Fee for Matcha (Rafael Mendoza)', litterSpringId, matchaId, now, now).lastInsertRowid);

  db.prepare(`
    INSERT INTO reservation_payments (
      reservation_id, owner_id, payment_kind, amount_php, payment_method, paid_date,
      verified, verified_at, linked_transaction_id, notes, created_at
    ) VALUES (?, ?, 'Reservation Fee', 5000, 'GCash', ?, 1, ?, ?, 'Non-refundable reservation deposit', ?)
  `).run(matchaResId, hannahId, addDaysIso(today, -10), now, matchaTx1, now);

  // 10. Hannah's Operating Expenses (Direct, Litter Group, Activity Group, multi-month)
  // Pregnancy vet care directly on Spring Fold Litter (before birth)
  db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 2600, 'Vet Care', 'Cash', ?, ?, 'None', ?, '', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -118), 'Kiki prenatal ultrasound & maternal vitamins', litterSpringId, now, now);

  // Litter-grouped food expense split across Spring Fold Litter kittens (>14d ago triggers Cat Food refill alert)
  const springCats = [puddingId, matchaId, sesameId];
  const litterFoodTxId = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 1950, 'Food - Wet', 'GCash', ?, ?, 'Litter', ?, '', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -17), 'Royal Canin Kitten Wet Pouches (24-pack)', litterSpringId, now, now).lastInsertRowid);

  const foodShares = splitAmountEvenly(1950, springCats.length);
  for (let i = 0; i < springCats.length; i++) {
    db.prepare(`
      INSERT INTO transaction_allocations (transaction_id, cat_id, litter_id, allocated_amount_php)
      VALUES (?, ?, ?, ?)
    `).run(litterFoodTxId, springCats[i], litterSpringId, foodShares[i]);
  }

  // Activity-grouped Potty Litter expense across 5 kittens (Spring + Velvet litters)
  const activityCats = [
    { id: puddingId, litter_id: litterSpringId },
    { id: matchaId, litter_id: litterSpringId },
    { id: sesameId, litter_id: litterSpringId },
    { id: biscuitId, litter_id: litterVelvetId },
    { id: wafflesId, litter_id: litterVelvetId }
  ];
  const litterBoxTxId = Number(db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 1400, 'Potty Litter', 'GCash', ?, ?, 'Activity', NULL, 'Potty Litter', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -6), 'Unscented Tofu Cat Litter 6-bag refill', now, now).lastInsertRowid);

  const litterShares = splitAmountEvenly(1400, activityCats.length);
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
    ) VALUES (?, 'Expense', 850, 'Buyer Freebies', 'GCash', ?, ?, 'Litter', ?, '', ?, ?, ?)
  `).run(hannahId, addDaysIso(today, -8), 'Starter carrier pouch & transition kibble for Sesame', litterSpringId, sesameId, now, now);

  db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 1700, 'Vet Care', 'Bank Transfer', ?, ?, 'Litter', ?, '', NULL, ?, ?)
  `).run(hannahId, addDaysIso(today, -3), 'Velvet Coat Litter 1st 4-in-1 shots & deworming', litterVelvetId, now, now);

  // Claire's Private Expense (isolated from Hannah and Admin)
  db.prepare(`
    INSERT INTO transactions (
      owner_id, tx_type, amount_php, category, payment_method, tx_date, description,
      grouping_mode, litter_id, activity_label, cat_id, created_at, updated_at
    ) VALUES (?, 'Expense', 3200, 'Food - Dry', 'Bank Transfer', ?, 'Claire private Orijen Kitten 5.4kg bag', 'Litter', ?, '', NULL, ?, ?)
  `).run(claireId, addDaysIso(today, -4), claireLitterId, now, now);
}
