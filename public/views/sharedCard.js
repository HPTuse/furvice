import { apiFetch, esc } from '../api.js';
import {
  addDays, ageName, cardAge, cardDate, cityFact, contactName, dewormFact, initials, known, litterFact,
  messengerUrl, paperFact, parentFact, personalityFacts, phoneUrl, softCase, vaccineFact, vaccineRecord
} from '../cardFacts.js';
import { catIconSrc } from '../catIcons.js';
import { renderCatWall, renderMotionButton, startCatWall } from '../catWall.js';

const line = (size, paths, width = 2) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const PAW = '<g fill="currentColor" stroke="none"><ellipse cx="5.4" cy="11" rx="2" ry="2.7" transform="rotate(-24 5.4 11)"/><ellipse cx="9.6" cy="6.8" rx="2.1" ry="2.9" transform="rotate(-7 9.6 6.8)"/><ellipse cx="14.4" cy="6.8" rx="2.1" ry="2.9" transform="rotate(7 14.4 6.8)"/><ellipse cx="18.6" cy="11" rx="2" ry="2.7" transform="rotate(24 18.6 11)"/><path d="M12 11.4c-2.7 0-5.3 3.1-5.3 5.5 0 1.7 1.3 2.5 2.7 2.3 1-.1 1.7-.5 2.6-.5s1.6.4 2.6.5c1.4.2 2.7-.6 2.7-2.3 0-2.4-2.6-5.5-5.3-5.500z"/></g>';
const HOUSE = '<path d="M3 11 12 3.5 21 11"/><path d="M5 9.500V20.500h14V9.5"/><path d="M9.5 20.500v-6h5v6"/>';
const CHAT = '<path d="M21 11.500a8.4 8.4 0 0 1-12.3 7.500L3 21l2-5.500A8.4 8.4 0 1 1 21 11.500z"/>';
const PHONE = '<path d="M21.5 16.700v2.800a2 2 0 0 1-2.2 2 19 19 0 0 1-8.3-3 18.7 18.7 0 0 1-5.7-5.7 19 19 0 0 1-3-8.400A2 2 0 0 1 4.3 2.300h2.900a2 2 0 0 1 2 1.700c.1.9.4 1.8.7 2.700a2 2 0 0 1-.5 2.100L8.2 10a15.3 15.3 0 0 0 5.7 5.700l1.2-1.200a2 2 0 0 1 2.1-.4c.9.3 1.8.5 2.7.7a2 2 0 0 1 1.6 1.900z"/>';
const BOOKMARK = '<path d="M6 3.500h12a1 1 0 0 1 1 1V21l-7-4.500L5 21V4.500a1 1 0 0 1 1-1z"/>';
const CARDS = '<rect x="3" y="7" width="12" height="14" rx="2"/><path d="M8 3.500h11a2 2 0 0 1 2 2V17"/>';
const TERMS = '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>';
const CAT_FACE = '<path d="M5.2 10.2 5.8 4.6 9.5 7a9.5 9.5 0 0 1 5 0l3.7-2.4.6 5.600a6.6 6.6 0 0 1 .9 3.400c0 3.9-3.4 6.6-7.7 6.600s-7.7-2.7-7.7-6.600c0-1.3.3-2.4.9-3.400z"/><path d="M9.2 12.800v.1M14.8 12.800v.1" stroke-width="2.4"/><path d="m11.3 15.3.7.6.7-.6"/>';

const ICONS = {
  sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2.200M12 18.800V21M3 12h2.200M18.8 12H21M5.6 5.600l1.6 1.600M16.8 16.800l1.6 1.600M18.4 5.600l-1.6 1.600M7.2 16.800l-1.6 1.6"/>',
  comb: '<path d="M3.5 6h17v5h-17z"/><path d="M5.5 11v7M9.8 11v7M14.2 11v7M18.5 11v7"/>',
  heart: '<path d="M12 20S3.8 15.2 3.8 9.400A4.4 4.4 0 0 1 12 7.200a4.4 4.4 0 0 1 8.2 2.200C20.2 15.2 12 20 12 20z"/>',
  bowl: '<path d="M3 12h18l-2.5 7.500h-13z"/><path d="M8 8.500c0-1.5 1.5-1.5 1.5-3M13.5 8.500c0-1.5 1.5-1.5 1.5-3"/>',
  moon: '<path d="M19.5 14.200A8 8 0 1 1 10 4.300a6.5 6.5 0 0 0 9.5 9.900z"/>',
  ball: '<circle cx="12" cy="12" r="8"/><path d="M5.5 8c4 0 8.5 4 9 11.500M9 4.700c5 .8 9.5 4.3 11 8.8"/>',
  door: '<path d="M6 20.500V4h12v16.500M3.5 20.500h17"/><path d="M14.5 12v.6" stroke-width="2.6"/>',
  star: '<path d="m12 3.8 2.5 5.3 5.7.8-4.2 4 1 5.8-5-2.8-5 2.8 1-5.8-4.2-4 5.7-.8z"/>',
  chat: CHAT,
  paw: PAW,
  info: '<path d="M12 11v6.5"/><path d="M12 6.800v.1" stroke-width="3"/>'
};

const TONES = { Available: 'available', Reserved: 'reserved', Rehomed: 'rehomed', Adult: 'adult' };

// The ticket and its timeline: is the cat free, and when can it go home?
function ticketFor(c, today, ways) {
  const { name } = c;
  const kind = c.age_days < 365 ? 'kittens' : 'cats';
  const ask = `${ways.ask} about other ${kind}.`;
  if (c.status === 'Rehomed') {
    return { icon: line(27, `${HOUSE}`), side: 'Home', title: 'Settled in a new home', text: `${name} lives with a new family. ${ask}` };
  }
  if (c.status === 'Adult') {
    return { icon: line(27, PAW), side: 'Family', title: 'Part of the cattery', text: `${name} is one of our grown cats. ${ways.ask} about our kittens.` };
  }

  const reserved = c.status === 'Reserved';
  const homeDate = addDays(c.birth_date, c.rehoming_min_days);
  const ready = c.release_ready;
  const home = cardDate(homeDate, today);
  const age = ageName(c.rehoming_min_days);
  const record = vaccineRecord(c.public_health_timeline);
  const steps = [
    { label: 'Born', iso: c.birth_date },
    ...(record && record.date >= c.birth_date ? [{ label: record.isBooster ? 'Booster' : 'Vaccine', iso: record.date }] : []),
    ready ? { label: age, iso: homeDate } : { label: 'Today', iso: today }
  ].sort((a, b) => a.iso.localeCompare(b.iso));
  steps.push(ready ? { label: 'Ready', text: 'Now', iso: today } : { label: 'Go home', iso: homeDate });

  return {
    steps: steps.map((s) => ({ label: s.label, text: s.text || cardDate(s.iso, today), next: s.iso > today })),
    icon: line(27, reserved ? ICONS.heart : HOUSE),
    side: reserved ? 'Taken' : ready ? 'Now' : home,
    title: reserved ? 'Already reserved' : ready ? 'Ready to go home now' : `Ready to go home on ${home}`,
    text: reserved
      ? `${name} has found a family. ${ask}`
      : ready
        ? `Turned ${age} on ${home}. ${ways.reserve} to hold ${name}.`
        : `Turns ${age} on that day. ${ways.reserve} now to hold ${name}.`
  };
}

const longestWord = (text) => Math.max(1, ...String(text || '').split(/\s+/).map((word) => word.length));

// Short names are big like a title. Long ones get smaller, then use a second line.
const nameSize = (name, big, small, fits) => {
  const size = Math.round(Math.max(small, Math.min(big, (big * fits) / Math.max(name.length, 1))));
  return `--fc-name-size:${size}px;--fc-name-word:${longestWord(name)}`;
};

// "nameTag" is the heading level of the cat's name on the front
function cardHtml(c, nameTag = 'h1') {
  const today = addDays(c.birth_date, c.age_days);
  const logs = c.public_health_timeline || [];
  const kind = c.age_days < 365 ? 'Kitten' : 'Cat';
  const tone = TONES[c.status] || 'adult';
  const age = cardAge(c.age_days);
  const name = c.name;
  const breed = known(c.breed_name);
  const icon = catIconSrc(c.icon);
  const cattery = known(c.cattery_name) || known(c.owner_display_name);
  const owner = known(c.owner_display_name);
  const city = cityFact(c.pickup_area_note);
  const litter = litterFact(c.litter_name);

  const messenger = messengerUrl(c.contact_messenger);
  const page = contactName(c.contact_messenger);
  const phone = phoneUrl(c.contact_phone);
  const ways = messenger
    ? { ask: 'Ask on Messenger', reserve: 'Reserve on Messenger' }
    : phone ? { ask: 'Call to ask', reserve: 'Call' } : { ask: 'Ask us', reserve: 'Ask us' };

  const { nickname, traits } = personalityFacts(c.personality, kind);
  const ribbon = [nickname, known(c.sex), softCase(known(c.color))].filter(Boolean);
  const vaccine = vaccineFact(c.vaccination_summary, logs, today);
  const deworm = dewormFact(c.deworming_summary, logs, today);
  const papers = paperFact(c.registration_papers);
  // Each fact keeps its own place, also when another one is missing
  const facts = [['Vaccines', vaccine], ['Dewormed', deworm], ['Papers', papers]]
    .map(([label, fact], i) => fact && `
      <div class="is-place-${i + 1}"><dt class="fc-label">${label}</dt><dd style="--fc-letters:${fact.short.length}">${esc(fact.short)}</dd></div>`)
    .filter(Boolean);

  const ticket = ticketFor(c, today, ways);
  const health = [
    vaccine && [vaccine.label, vaccine.detail],
    deworm && ['Deworming', deworm.detail],
    known(c.diet) && ['Diet', known(c.diet)]
  ].filter(Boolean);
  const parents = [['Sire', parentFact(c.father_label)], ['Dam', parentFact(c.mother_label)]].filter(([, p]) => p);
  const free = c.status === 'Available' || c.status === 'Reserved';

  const front = `
    <div class="fc-paper">
      <div class="fc-kicker">
        <span class="fc-label fc-tag">${kind}</span>
        ${breed ? `<span class="fc-breed">${esc(breed)}</span>` : ''}
      </div>
      <div class="fc-title">
        <${nameTag} class="fc-serif fc-name" style="${nameSize(name, 38, 24, 9.5)}">${esc(name)}</${nameTag}>
        <div class="fc-age">
          <span class="fc-age-text"><span class="fc-label">Age</span> <b>${age.value}</b> <span>${age.unit}</span></span>
          <span class="fc-badge">${line(20, CAT_FACE, 1.8)}</span>
        </div>
      </div>
      <div class="fc-photo">
        <div class="fc-photo-window">
          ${c.photo_path
            ? `<img class="fc-photo-soft" src="${esc(c.photo_path)}" alt="" /><img class="fc-photo-main" src="${esc(c.photo_path)}" alt="${esc(name)}" />`
            : `<div class="fc-no-photo">${icon ? `<img src="${icon}" alt="" />` : line(74, CAT_FACE, 1.1)}<span>Photo coming soon</span></div>`}
        </div>
        <div class="fc-stamp fc-tone-${tone}"><b>${esc(c.status)}</b></div>
      </div>
      ${ribbon.length ? `<p class="fc-serif fc-ribbon">${ribbon.map(esc).join(' &middot; ')}</p>` : ''}
      ${traits.length ? `
        <ul class="fc-traits ${traits.length > 2 ? 'is-three' : ''}">
          ${traits.map((t) => `
            <li>
              <span class="fc-trait-icon">${line(15, ICONS[t.icon], 2.2)}</span>
              <div><h2 class="fc-serif">${esc(t.title)}</h2><p>${esc(t.line)}</p></div>
            </li>`).join('')}
        </ul>` : ''}
      ${facts.length ? `<dl class="fc-facts">${facts.join('')}</dl>` : '<div class="fc-facts is-empty"></div>'}
      <div class="fc-foot">
        <span>${c.photo_path ? 'Photo &middot; ' : ''}${esc(cattery)}</span>
        <span class="fc-code">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21" rx="5"/><g transform="translate(5 4.6) scale(.58)">${PAW}</g></svg>
          ${esc(c.cat_code)}<i></i>
        </span>
      </div>
    </div>`;

  const sub = [litter, city && `${litter ? 'raised' : 'Raised'} underfoot in ${city}`].filter(Boolean);
  const familyHtml = parents.length ? `
    <section>
      <h2 class="fc-serif fc-head">Parents</h2>
      <div class="fc-tree">
        <span class="fc-serif">${esc(name)}</span>
        <ul class="${parents.length === 1 ? 'is-single' : parents[1][1].breed ? '' : 'is-flat'}">
          ${parents.map(([role, p]) => `<li><span class="fc-label">${role}</span><b>${esc(p.name)}</b>${p.breed ? `<small>${esc(p.breed)}</small>` : ''}</li>`).join('')}
        </ul>
      </div>
    </section>` : '';
  const papersHtml = papers ? `
    <section>
      <h2 class="fc-serif fc-head">${free ? 'Comes with' : 'Papers'}</h2>
      <ul class="fc-papers">
        ${papers.items.map((item) => `<li>${line(12, '<path d="m3 12.5 6 6L21 6"/>', 3)}<span>${esc(item)}</span></li>`).join('')}
      </ul>
    </section>` : '';

  // Only a very long word may be split over two lines
  const long = Math.max(...[name, c.mother_label, c.father_label, papers?.items.join(' ')].map(longestWord)) > 15;
  const back = `
    <div class="fc-paper ${long ? 'fc-long-word' : ''}">
      <h2 class="fc-serif fc-name" style="${nameSize(name, 30, 21, 19)}">${esc(name)}</h2>
      ${sub.length ? `<p class="fc-serif fc-sub">${sub.map(esc).join(' &middot; ')}</p>` : ''}
      <div class="fc-gap"></div>
      <div class="fc-ticket fc-tone-${tone}">
        <div class="fc-ticket-main">
          <div class="fc-ticket-side">${ticket.icon}<span class="fc-label">${esc(ticket.side)}</span></div>
          <div class="fc-ticket-text">
            <span class="fc-label">${esc(c.status)}</span>
            <h2>${esc(ticket.title)}</h2>
            <p>${esc(ticket.text)}</p>
          </div>
        </div>
        ${ticket.steps ? `
          <ol class="fc-steps">
            ${ticket.steps.map((s) => `<li class="${s.next ? 'is-next' : ''}"><span class="fc-dot"></span><span class="fc-label">${esc(s.label)}</span><b>${esc(s.text)}</b></li>`).join('')}
          </ol>` : ''}
      </div>
      ${health.length ? `
        <div class="fc-gap"></div>
        <section>
          <h2 class="fc-serif fc-head">Health &amp; care</h2>
          <dl class="fc-health">
            ${health.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}
          </dl>
        </section>` : ''}
      ${familyHtml || papersHtml ? `<div class="fc-gap"></div><div class="fc-two">${familyHtml}${papersHtml}</div>` : ''}
      <div class="fc-rest"><svg viewBox="0 0 24 24" aria-hidden="true">${PAW}</svg></div>
      <div class="fc-owner">
        <span class="fc-serif fc-initials" aria-hidden="true">${esc(initials(cattery))}</span>
        <div class="fc-owner-text">
          <b>${esc(cattery)}</b>
          <span>${[owner !== cattery && owner, city].filter(Boolean).map((part) => `<span>${esc(part)}</span>`).join(' &middot; ')}</span>
          ${page ? `<span>Messenger: ${esc(page)}</span>` : ''}
        </div>
        ${messenger ? `<a class="fc-icon-btn" href="${esc(messenger)}" target="_blank" rel="noopener noreferrer" aria-label="Open Messenger" title="Open Messenger">${line(20, CHAT)}</a>` : ''}
        ${phone ? `<a class="fc-icon-btn" href="${esc(phone)}" aria-label="Call ${esc(c.contact_phone)}" title="${esc(c.contact_phone)}">${line(20, PHONE)}</a>` : ''}
      </div>
      <div class="fc-foot">
        <span>&copy; ${today.slice(0, 4)} ${esc(cattery)}</span>
        <span class="fc-code">${esc(c.cat_code)}</span>
      </div>
    </div>`;

  const available = c.status === 'Available';
  const action = messenger
    ? `<a class="fc-main-btn" href="${esc(messenger)}" target="_blank" rel="noopener noreferrer">${line(18, CHAT)}<span>${available ? 'Reserve on Messenger' : 'Ask on Messenger'}</span></a>`
    : phone
      ? `<a class="fc-main-btn" href="${esc(phone)}">${line(18, PHONE)}<span>${available ? 'Call to Reserve' : 'Call to Ask'}</span></a>`
      : `<p class="fc-ask">${esc(c.fallback_contact || 'Contact the cattery to ask about this cat.')} <a href="/terms" data-link="/terms">See Meetup &amp; Delivery Terms</a></p>`;

  return { front, back, action };
}

// Only the front, for the visitor's saved cards
export const cardFront = (c) => cardHtml(c, 'h2').front;

// The frame is 4 by 3 on every card, and photos fill it. When that would hide too much, the whole photo is shown.
export function fitPhoto(root) {
  const img = root.querySelector('.fc-photo-main');
  if (!img) return;
  img.addEventListener('load', () => {
    const fit = (img.naturalWidth / img.naturalHeight) / (4 / 3);
    img.parentElement.classList.toggle('is-whole', Math.min(fit, 1 / fit) < 0.55);
  });
}

export async function renderSharedCatCard({ root, state }, token) {
  let data;
  try {
    data = await apiFetch(`/api/shared/card/${encodeURIComponent(token)}`);
  } catch (err) {
    root.innerHTML = `
      <section class="section-block">
        <div class="container" style="max-width:600px;">
          <h1 class="section-heading" style="margin-bottom:14px;">Cat Card Unavailable</h1>
          <p class="muted" style="margin-bottom:24px;">
            ${esc(err.message || 'This shared cat card link is unavailable or has been revoked by the owner.')}
          </p>
          <a href="/terms" data-link="/terms" class="btn btn-outline">View Meetup &amp; Delivery Terms</a>
        </div>
      </section>
    `;
    return;
  }

  const c = data.card;
  let isSaved = false;
  if (state?.visitor) {
    try {
      const savedRes = await apiFetch('/api/visitor/cards');
      isSaved = (savedRes.cards || []).some((sc) => sc.share_token === token);
    } catch {
      isSaved = false;
    }
  }

  const { front, back, action } = cardHtml(c);
  const signIn = `/login?mode=visitor&next=${encodeURIComponent(`/card/${token}`)}`;

  root.innerHTML = `
    <section class="fc-stage">
      <article class="fc-scene" aria-label="Cat card for ${esc(c.name)}">
        <div class="fc-card" id="fc-card">
          <div class="fc-side fc-side-front" id="fc-front">${front}</div>
          <div class="fc-side fc-side-back" id="fc-back" inert>${back}</div>
        </div>
      </article>

      <div class="fc-actions">
        <div class="fc-switch" role="group" aria-label="Side of the card">
          <button type="button" data-side="front" aria-pressed="true">Front</button>
          <button type="button" data-side="back" aria-pressed="false">Back</button>
        </div>
        ${action}
      </div>

      <div class="fc-more">
        ${state?.visitor
          ? `<button type="button" id="btn-save-collectible" class="fc-btn"></button>
             <a href="/visitor" data-link="/visitor" class="fc-btn">${line(18, CARDS)}<span>My Saved Cards</span></a>`
          : `<a href="${signIn}" data-link="${signIn}" class="fc-btn is-wide">${line(18, BOOKMARK)}<span>Visitor Sign-In to Save Card</span></a>`}
        <a href="/terms" data-link="/terms" class="fc-btn is-wide">${line(18, TERMS)}<span>Meetup &amp; Delivery Terms</span></a>
      </div>
    </section>
    ${renderMotionButton()}
  `;

  fitPhoto(root);

  // Behind the card, and after it, so the card shows first
  const wall = document.createElement('div');
  wall.className = 'cat-wall-stage fc-wall';
  wall.innerHTML = renderCatWall({ small: true });
  root.append(wall);
  startCatWall(wall, { calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches });

  const card = root.querySelector('#fc-card');
  const show = (side) => {
    const isBack = side === 'back';
    card.classList.toggle('is-back', isBack);
    root.querySelector('#fc-front').inert = isBack;
    root.querySelector('#fc-back').inert = !isBack;
    root.querySelectorAll('.fc-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === side)));
  };
  root.querySelectorAll('.fc-switch button').forEach((b) => b.addEventListener('click', () => show(b.dataset.side)));
  // A tap on the card turns it too, but not a tap on its buttons or while selecting text
  card.addEventListener('click', (e) => {
    if (e.target.closest('a, button') || String(window.getSelection())) return;
    show(card.classList.contains('is-back') ? 'front' : 'back');
  });

  const saveBtn = root.querySelector('#btn-save-collectible');
  if (saveBtn) {
    const showSaved = () => {
      saveBtn.classList.toggle('is-saved', isSaved);
      saveBtn.innerHTML = isSaved
        ? `${line(18, '<path d="m4 12.5 5.5 5.500L20 6.500"/>', 2.6)}<span>Saved in My Collection</span>`
        : `${line(18, BOOKMARK)}<span>Save to My Collection</span>`;
    };
    showSaved();
    saveBtn.addEventListener('click', async () => {
      try {
        if (isSaved) {
          await apiFetch(`/api/visitor/cards/${c.id}`, { method: 'DELETE' });
          isSaved = false;
        } else {
          await apiFetch('/api/visitor/cards', { method: 'POST', body: { share_token: token } });
          isSaved = true;
        }
        showSaved();
      } catch (err) {
        window.alert(err.message);
      }
    });
  }
}
