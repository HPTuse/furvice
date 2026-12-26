import { hashPassword } from './auth.js';
import { addDaysIso, splitAmountEvenly, todayIso } from './validators.js';

export function seedDatabase(db) {
  const existingCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (existingCount > 0) return;

  const now = new Date().toISOString();
  const today = todayIso();
  const daysAgo = (n) => addDaysIso(today, -n);

  function insert(table, row) {
    const cols = Object.keys(row);
    const res = db.prepare(`
      INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
    `).run(...Object.values(row));
    return Number(res.lastInsertRowid);
  }

  let nextCode = 2001;
  function addCat(ownerId, cat) {
    return insert('cats', {
      cat_code: `CAT-${nextCode++}`,
      owner_id: ownerId,
      placeholder_label: `Photo Placeholder — ${cat.name} · ${cat.color} ${cat.breed_name}`,
      ...cat,
      created_at: now,
      updated_at: now
    });
  }

  function addGroup(ownerId, name, notes, catIds) {
    const groupId = insert('cat_groups', { owner_id: ownerId, group_name: name, notes, created_at: now });
    for (const catId of catIds) insert('cat_group_members', { group_id: groupId, cat_id: catId });
    return groupId;
  }

  function addEntry(ownerId, entry, catIds = []) {
    const txId = insert('transactions', { owner_id: ownerId, ...entry, created_at: now, updated_at: now });
    if (catIds.length > 0) {
      const shares = splitAmountEvenly(entry.amount_php, catIds.length);
      catIds.forEach((catId, i) => {
        insert('transaction_allocations', { transaction_id: txId, cat_id: catId, allocated_amount_php: shares[i] });
      });
    }
    return txId;
  }

  // 1. Accounts: two co-owners, one platform admin, one visitor
  const hannahId = insert('users', {
    username: 'hannah',
    display_name: 'Hannah Reyes',
    cattery_name: 'Hannya Cattery',
    password_hash: hashPassword('hannya2026'),
    role: 'owner',
    litter_refill_days: 21,
    pickup_area_note: 'Quezon City — Vertis North / Katipunan',
    contact_messenger: 'm.me/hannyacattery.hannah',
    contact_phone: '+63 917 820 4110',
    created_at: now
  });
  const claireId = insert('users', {
    username: 'claire',
    display_name: 'Claire Reyes',
    cattery_name: 'Hannya Cattery',
    password_hash: hashPassword('hannya2026'),
    role: 'owner',
    litter_refill_days: 21,
    pickup_area_note: 'Taguig — BGC High Street / Makati Ayala',
    contact_messenger: 'm.me/hannyacattery.claire',
    contact_phone: '+63 917 820 4195',
    created_at: now
  });
  const adminId = insert('users', {
    username: 'admin',
    display_name: 'Platform Administrator',
    password_hash: hashPassword('admin2026'),
    role: 'superuser',
    created_at: now
  });
  insert('users', {
    username: 'visitor',
    display_name: 'Demo Visitor',
    password_hash: hashPassword('visitor2026'),
    role: 'visitor',
    created_at: now
  });

  // 2. Shared meetup and delivery terms
  insert('cattery_terms', {
    meetup_hours: '10:00 AM to 5:00 PM daily by confirmed appointment.',
    meetup_days: 'Monday through Sunday (morning handovers recommended for cooler travel).',
    service_areas: 'Metro Manila meetup hubs (Vertis North, Katipunan, Ortigas, Makati, BGC) and climate-controlled pet courier across NCR, Cavite, and Rizal.',
    delivery_fee_notes: 'Handovers at designated meetup hubs carry no extra fee. Doorstep pet transport is quoted by distance and settled prior to dispatch.',
    rescheduling_policy: 'Schedule changes require at least 24 hours notice before the agreed handover window. Authorized representatives must present buyer confirmation and a valid government ID.',
    handover_checklist: 'Signed clinic vaccination booklet, deworming schedule card, 3-day starter kibble portion, litter transition guide, and pedigree or registry slip where applicable.',
    off_platform_contact: 'Each kitten profile is shared via a private collectible card link directly by the assigned co-owner. Reach out on Facebook Messenger or SMS to inquire. No buyer account is needed.',
    updated_by: adminId,
    updated_at: now
  });

  // 3. Hannah's adults
  const kikiId = addCat(hannahId, {
    name: 'Kiki', breed_name: 'Scottish Fold', color: 'Lilac Tabby', sex: 'Female', birth_date: daysAgo(640), status: 'Adult',
    mother_label: 'Miso (Scottish Fold)', father_label: 'Haru (British Shorthair)', pedigree_info: 'WCF Registered Dam',
    personality: 'Gentle, attentive mother with calm indoor temperament.',
    vaccination_summary: 'Complete 4-in-1 + Anti-Rabies (Annual booster up to date)',
    deworming_summary: 'Quarterly broad-spectrum deworming completed',
    diet: 'Royal Canin Mother & Babycat + steamed chicken breast',
    registration_papers: 'WCF Pedigree Papers on file',
    medical_notes: 'Private note: Healthy weight and regular dental checks.'
  });
  const otisId = addCat(hannahId, {
    name: 'Otis', breed_name: 'Munchkin', color: 'Blue & White Bicolor', sex: 'Male', birth_date: daysAgo(715), status: 'Adult',
    unknown_fields: JSON.stringify(['mother', 'father']), pedigree_info: 'Short-legged standard Munchkin Sire',
    personality: 'Playful, curious, affectionate with visitors.',
    vaccination_summary: 'Complete 4-in-1 + Anti-Rabies',
    deworming_summary: 'Quarterly deworming completed',
    diet: 'Royal Canin Indoor Adult + freeze-dried salmon treats',
    registration_papers: 'Clinic Vaccination Booklet',
    medical_notes: 'Private note: Annual CBC normal.'
  });

  // 4. Hannah's kittens
  const parents = {
    mother_id: kikiId, father_id: otisId, mother_label: 'Kiki (Scottish Fold)', father_label: 'Otis (Munchkin)'
  };
  const springBorn = daysAgo(102);
  const velvetBorn = daysAgo(68);

  const puddingId = addCat(hannahId, {
    ...parents, name: 'Pudding', breed_name: 'Munchkin', color: 'Cream Bicolor', sex: 'Female', birth_date: springBorn, status: 'Available',
    pedigree_info: 'Dam WCF line / Standard short legs',
    personality: 'Loves feather wands, settles quickly on laps, litter-box consistent.',
    vaccination_summary: '2x 4-in-1 Core Vaccine completed', deworming_summary: '3x Dewormed (Pyrantel)',
    diet: 'Royal Canin Kitten Kibble + Wet Kitten Pouches',
    registration_papers: 'Official Clinic Vaccination Card (No registry papers)',
    medical_notes: 'Private note: Clear ear check; ready for release.', price_php: 19500
  });
  const matchaId = addCat(hannahId, {
    ...parents, name: 'Matcha', breed_name: 'Scottish Fold', color: 'Silver Shaded', sex: 'Male', birth_date: springBorn, status: 'Reserved',
    pedigree_info: 'Triple-folded ears, Dam WCF line',
    personality: 'Calm observer, enjoys afternoon window naps and gentle brushing.',
    vaccination_summary: '1st 4-in-1 completed; 2nd booster scheduled', deworming_summary: '3x Dewormed',
    diet: 'Royal Canin Kitten Kibble + steamed squash mix',
    registration_papers: 'Clinic Vaccination Card + Pedigree Copy',
    medical_notes: 'Private note: Mild tear staining monitored; normal appetite.', price_php: 23000
  });
  const sesameId = addCat(hannahId, {
    ...parents, name: 'Sesame', breed_name: 'British Shorthair', color: 'Blue Solid', sex: 'Male', birth_date: springBorn, status: 'Rehomed',
    pedigree_info: 'Straight-eared British Shorthair coat',
    personality: 'Bold and friendly; greets every guest at the door.',
    vaccination_summary: '2x 4-in-1 completed', deworming_summary: '3x Dewormed', diet: 'Royal Canin Kitten',
    registration_papers: 'Clinic Vaccination Card', medical_notes: 'Private note: Handed over healthy.', price_php: 17500
  });
  const biscuitId = addCat(hannahId, {
    ...parents, name: 'Biscuit', breed_name: 'Munchkin', color: 'Cinnamon Calico', sex: 'Female', birth_date: velvetBorn, status: 'Available',
    pedigree_info: 'Dam WCF line',
    personality: 'Curious and vocal at mealtime; still completing 3-month rearing window.',
    vaccination_summary: '1st 4-in-1 Core Vaccine completed', deworming_summary: '2x Dewormed',
    diet: 'Royal Canin Mother & Babycat Mousse', registration_papers: 'Pending final booster before release',
    medical_notes: 'Private note: Under 90 days — hold until 3 months old.', price_php: 20000,
    share_token: 'de300000000000000000000000000001', share_enabled: 1, shared_at: now
  });
  const wafflesId = addCat(hannahId, {
    ...parents, name: 'Waffles', breed_name: 'Scottish Straight', color: 'Golden Tabby', sex: 'Male', birth_date: velvetBorn, status: 'Available',
    pedigree_info: 'Dam WCF line',
    personality: 'Affectionate sleeper; purrs immediately when picked up.',
    vaccination_summary: '1st 4-in-1 Core Vaccine completed', deworming_summary: '2x Dewormed',
    diet: 'Royal Canin Mother & Babycat', registration_papers: 'Pending final booster before release',
    medical_notes: 'Private note: Under 90 days — hold until 3 months old.', price_php: 18000
  });

  const springCats = [puddingId, matchaId, sesameId];
  const velvetCats = [biscuitId, wafflesId];
  const springGroupId = addGroup(hannahId, 'Spring Folds', 'Three sturdy kittens, litter-trained at 5 weeks.', springCats);
  const velvetGroupId = addGroup(hannahId, 'Velvet Coats', 'Still completing 3-month rearing period.', velvetCats);
  const nurseryGroupId = addGroup(hannahId, 'Kitten Room', '', [...springCats, ...velvetCats]);

  // 5. Claire's isolated workspace
  const claireKitten = {
    breed_name: 'Ragdoll', birth_date: daysAgo(98), status: 'Available', mother_label: 'Snow (Ragdoll)', father_label: 'Atlas (Ragdoll)',
    pedigree_info: 'CFA Line', vaccination_summary: '2x 4-in-1 Core Vaccine completed', deworming_summary: '3x Dewormed',
    registration_papers: 'CFA Slip Available', medical_notes: 'Claire private note: Clear vet check.'
  };
  const mistyId = addCat(claireId, {
    ...claireKitten, name: 'Misty', color: 'Blue Bicolor', sex: 'Female',
    personality: 'Floppy and gentle; loves quiet rooms.', diet: 'Orijen Kitten + Churu treats', price_php: 27000
  });
  const casperId = addCat(claireId, {
    ...claireKitten, name: 'Casper', color: 'Seal Mitted', sex: 'Male',
    personality: 'Sweet-tempered and follows owners around.', diet: 'Orijen Kitten', price_php: 25500
  });
  const ragdollGroupId = addGroup(claireId, 'Alabaster Ragdolls', 'BGC home kittens.', [mistyId, casperId]);

  // 6. Health logs: one due in 3 days and one overdue, so Reminders has something to show
  const addHealth = (catId, log) => insert('health_logs', { cat_id: catId, owner_id: hannahId, ...log, created_at: now });
  addHealth(matchaId, {
    log_type: 'Vaccination', title: '4-in-1 Core Booster #2', administered_date: daysAgo(18),
    next_due_date: addDaysIso(today, 3), notes: 'Scheduled with Dr. Santos'
  });
  addHealth(biscuitId, {
    log_type: 'Deworming', title: 'Pyrantel Deworming Dose #3', administered_date: daysAgo(16),
    next_due_date: daysAgo(2), notes: 'Due for final pre-release dose'
  });
  addHealth(puddingId, {
    log_type: 'Vaccination', title: '4-in-1 Core Booster #2', administered_date: daysAgo(11), notes: 'Completed on schedule'
  });

  // 7. Reservations with verified payments
  function addVerifiedPayment(reservationId, catId, { kind, category, amount, method, date, description, notes }) {
    const txId = addEntry(hannahId, {
      tx_type: 'Income', amount_php: amount, category, payment_method: method, tx_date: date, description, grouping_mode: 'One Cat'
    }, [catId]);
    insert('reservation_payments', {
      reservation_id: reservationId, owner_id: hannahId, payment_kind: kind, amount_php: amount, payment_method: method,
      paid_date: date, verified: 1, verified_at: now, linked_transaction_id: txId, notes, created_at: now
    });
  }

  const sesameResId = insert('reservations', {
    owner_id: hannahId, cat_id: sesameId, buyer_name: 'Daniela Morales', buyer_contact: '@danielam_qc',
    agreed_price_php: 17500, reservation_fee_php: 3500, payment_plan: 'Full', status: 'Completed',
    reserved_at: daysAgo(24), release_date: daysAgo(8), release_time: '11:00 AM',
    meetup_location: 'Vertis North Pet Lounge', meetup_notes: 'Smooth handover completed.', created_at: now, updated_at: now
  });
  addVerifiedPayment(sesameResId, sesameId, {
    kind: 'Reservation Fee', category: 'Reservation Fee', amount: 3500, method: 'GCash', date: daysAgo(24),
    description: 'Reservation Fee for Sesame (Daniela Morales)', notes: 'Initial GCash deposit'
  });
  addVerifiedPayment(sesameResId, sesameId, {
    kind: 'Full Balance', category: 'Full Payment', amount: 14000, method: 'Bank Transfer', date: daysAgo(8),
    description: 'Full Balance for Sesame (Daniela Morales)', notes: 'Settled on meetup handover'
  });

  const matchaResId = insert('reservations', {
    owner_id: hannahId, cat_id: matchaId, buyer_name: 'Rafael Mendoza', buyer_contact: 'm.me/rafmendoza',
    agreed_price_php: 23000, reservation_fee_php: 5000, payment_plan: 'Installment', status: 'Confirmed',
    reserved_at: daysAgo(10), release_date: addDaysIso(today, 2), release_time: '2:30 PM',
    meetup_location: 'UP Town Center Katipunan', meetup_notes: 'Balance payable via Bank Transfer or Cash at meetup.',
    created_at: now, updated_at: now
  });
  addVerifiedPayment(matchaResId, matchaId, {
    kind: 'Reservation Fee', category: 'Reservation Fee', amount: 5000, method: 'GCash', date: daysAgo(10),
    description: 'Reservation Fee for Matcha (Rafael Mendoza)', notes: 'Non-refundable reservation deposit'
  });

  // 8. Expenses covering every grouping mode
  addEntry(hannahId, {
    tx_type: 'Expense', amount_php: 2600, category: 'Vet Care', payment_method: 'Cash', tx_date: daysAgo(118), tx_time: '10:20',
    place: 'Katipunan Vet Clinic', description: 'Kiki prenatal ultrasound & maternal vitamins', grouping_mode: 'One Cat'
  }, [kikiId]);
  // More than 14 days ago, which triggers the cat food refill reminder
  addEntry(hannahId, {
    tx_type: 'Expense', amount_php: 1950, category: 'Food - Wet', payment_method: 'GCash', tx_date: daysAgo(17), tx_time: '16:45',
    description: 'Royal Canin Kitten Wet Pouches (24-pack)', grouping_mode: 'Group of Cats', group_id: springGroupId
  }, springCats);
  addEntry(hannahId, {
    tx_type: 'Expense', amount_php: 1400, category: 'Potty Litter', payment_method: 'GCash', tx_date: daysAgo(6), tx_time: '09:15',
    description: 'Unscented Tofu Cat Litter 6-bag refill', grouping_mode: 'Group of Cats', group_id: nurseryGroupId
  }, [...springCats, ...velvetCats]);
  addEntry(hannahId, {
    tx_type: 'Expense', amount_php: 850, category: 'Buyer Freebies', payment_method: 'GCash', tx_date: daysAgo(8), tx_time: '11:30',
    place: 'Vertis North', description: 'Starter carrier pouch & transition kibble for Sesame', grouping_mode: 'One Cat'
  }, [sesameId]);
  addEntry(hannahId, {
    tx_type: 'Expense', amount_php: 1700, category: 'Vet Care', payment_method: 'Bank Transfer', tx_date: daysAgo(3), tx_time: '14:00',
    description: 'First 4-in-1 shots & deworming', grouping_mode: 'Group of Cats', group_id: velvetGroupId
  }, velvetCats);

  addEntry(claireId, {
    tx_type: 'Expense', amount_php: 3200, category: 'Food - Dry', payment_method: 'Bank Transfer', tx_date: daysAgo(4),
    description: 'Claire private Orijen Kitten 5.4kg bag', grouping_mode: 'Group of Cats', group_id: ragdollGroupId
  }, [mistyId, casperId]);
}
