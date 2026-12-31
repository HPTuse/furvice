import { apiFetch, esc } from '../api.js';
import { showErrorNotice } from '../notice.js';
import { openPopup, savePopup } from '../popup.js';
import { setSounds, soundsAreOn } from '../sounds.js';
import { loadImageElement } from './photoEditor.js';

// The account menu at the bottom of the sidebar: the owner's main account and
// the accounts they added. Money is separate in each one; cats are shared.

const API = '/api/owner/accounts';
const PICTURE_SIZE = 320;
const EDIT_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16Z"/></svg>';

// The main account has its own drawing; others show their picture or first letter
export function accountPicture({ name, photo_path: photo, is_main: isMain }) {
  if (photo) return `<img src="${esc(photo)}" alt="" />`;
  if (isMain) return '<img src="/assets/illustrations/owner-avatar.svg" alt="" />';
  return `<span class="acct-letter">${esc(name[0].toUpperCase())}</span>`;
}

// Cuts the middle square out of any picture and makes it small
async function squarePicture(file) {
  const src = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(src);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = PICTURE_SIZE;
    canvas.height = PICTURE_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PICTURE_SIZE, PICTURE_SIZE);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, PICTURE_SIZE, PICTURE_SIZE);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(src);
  }
}

function openAccountForm({ slotEl, account = null, onChanged }) {
  let newPicture = null; // a picture chosen in this pop-up
  let removePicture = false;
  const $ = openPopup(slotEl, account ? 'Edit Account' : 'Add Account', `
    <form id="account-form">
      <div class="acct-form-row">
        <span class="acct-form-picture"></span>
        <div>
          <label class="btn btn-outline btn-sm acct-pick">
            <span></span>
            <input type="file" id="ac-photo" accept="image/jpeg,image/png,image/webp" />
          </label>
          <button type="button" class="btn btn-quiet btn-sm" id="ac-photo-remove">Remove Picture</button>
          <p class="muted">Optional</p>
        </div>
      </div>
      <div class="field">
        <label for="ac-name">Account Name *</label>
        <input type="text" id="ac-name" required maxlength="40" placeholder="e.g., Cat Food Fund" value="${esc(account?.name || '')}" autocomplete="off" />
      </div>
      ${account ? '' : '<p class="bal-hint" style="margin-top:14px;">It starts at ₱0.00 with its own money and wallets. Your cats, reservations and reminders are shared by all your accounts.</p>'}
      <div class="bal-error"></div>
      <div class="bud-form-foot">
        <button type="submit" class="btn btn-primary">${account ? 'Save Changes' : 'Add Account'}</button>
        ${account ? '<button type="button" id="ac-remove" class="btn btn-danger">Remove Account</button>' : ''}
      </div>
      ${account ? `
        <div class="bud-form-foot bud-confirm" id="ac-confirm" hidden>
          <span><strong>Remove this account?</strong> Only an account without money records can be removed.</span>
          <span class="bud-confirm-btns">
            <button type="button" id="ac-keep" class="btn btn-quiet btn-sm">Keep It</button>
            <button type="button" id="ac-yes" class="btn btn-danger btn-sm">Yes, Remove</button>
          </span>
        </div>
      ` : ''}
    </form>
  `);

  const drawPicture = () => {
    const photo = newPicture || (removePicture ? null : account?.photo_path);
    $('.acct-form-picture').innerHTML = accountPicture({ name: $('#ac-name').value.trim() || '?', photo_path: photo });
    $('.acct-pick span').textContent = photo ? 'Change Picture' : 'Choose Picture';
    $('#ac-photo-remove').hidden = !photo;
  };
  drawPicture();
  $('#ac-name').focus();
  $('#ac-name').addEventListener('input', drawPicture);
  $('#ac-photo').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      newPicture = await squarePicture(file);
      drawPicture();
    } catch (err) {
      showErrorNotice($('.bal-error'), err.message);
    }
  });
  $('#ac-photo-remove').addEventListener('click', () => {
    newPicture = null;
    removePicture = true;
    drawPicture();
  });

  $('#account-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const body = {
      name: $('#ac-name').value.trim(),
      photo: newPicture ? { filename: 'account.jpg', data_base64: newPicture } : undefined,
      remove_photo: removePicture
    };
    savePopup({
      slotEl,
      button: $('[type="submit"]'),
      request: () => apiFetch(account ? `${API}/${account.id}` : API, { method: account ? 'PATCH' : 'POST', body }),
      onChanged
    });
  });
  if (!account) return;
  const confirming = (on) => {
    $('#ac-confirm').hidden = !on;
    $('#ac-remove').hidden = on;
    $(on ? '#ac-keep' : '#ac-remove').focus();
  };
  $('#ac-remove').addEventListener('click', () => confirming(true));
  $('#ac-keep').addEventListener('click', () => confirming(false));
  $('#ac-yes').addEventListener('click', (e) => savePopup({
    slotEl,
    button: e.currentTarget,
    request: () => apiFetch(`${API}/${account.id}`, { method: 'DELETE' }),
    onChanged
  }));
}

// onUse runs after another account is chosen, onEdited after one is added or changed
export async function fillAccountMenu({ menu, onUse, onEdited }) {
  const { accounts } = await apiFetch(API);
  menu.innerHTML = `
    <div class="acct-menu-head">
      <span>My Accounts</span>
      <small>Each has its own money. Cats are shared.</small>
    </div>
    <div class="acct-menu-list">
      ${accounts.map((a) => `
        <div class="acct-menu-row">
          <button type="button" class="acct-menu-item ${a.is_current ? 'active' : ''}" data-use-account="${a.id ?? ''}">
            <span class="acct-menu-picture">${accountPicture(a)}</span>
            <span class="acct-menu-name"><strong>${esc(a.name)}</strong>${a.is_main ? '<small>Main account</small>' : ''}</span>
            <span class="acct-menu-tag">${a.is_current ? '✓ Current' : 'Switch'}</span>
          </button>
          ${a.is_main ? '' : `<button type="button" class="acct-menu-edit" data-edit-account="${a.id}" title="Edit account" aria-label="Edit ${esc(a.name)}">${EDIT_ICON}</button>`}
        </div>
      `).join('')}
    </div>
    <div class="acct-menu-foot">
      <button type="button" id="btn-add-account" class="btn btn-outline btn-sm" style="width:100%;">+ Add Account</button>
      <button type="button" id="btn-sounds" class="btn btn-outline btn-sm" style="width:100%; margin-top:8px;"></button>
    </div>
  `;

  const openForm = (account) => {
    menu.hidden = true;
    // Outside the sidebar, so it is centered on the whole screen
    let slotEl = document.getElementById('account-popup-slot');
    if (!slotEl) {
      slotEl = document.createElement('div');
      slotEl.id = 'account-popup-slot';
      document.body.append(slotEl);
    }
    openAccountForm({ slotEl, account, onChanged: onEdited });
  };
  menu.querySelectorAll('[data-use-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.useAccount ? Number(btn.dataset.useAccount) : null;
      menu.hidden = true;
      if (accounts.find((a) => a.id === id).is_current) return;
      await apiFetch(`${API}/use`, { method: 'POST', body: { account_id: id } });
      await onUse();
    });
  });
  menu.querySelectorAll('[data-edit-account]').forEach((btn) => {
    btn.addEventListener('click', () => openForm(accounts.find((a) => a.id === Number(btn.dataset.editAccount))));
  });
  menu.querySelector('#btn-add-account').addEventListener('click', () => openForm(null));

  const soundsBtn = menu.querySelector('#btn-sounds');
  const showSounds = () => { soundsBtn.textContent = `Sounds: ${soundsAreOn() ? 'On' : 'Off'}`; };
  showSounds();
  soundsBtn.addEventListener('click', () => {
    setSounds(!soundsAreOn());
    showSounds();
  });
}
