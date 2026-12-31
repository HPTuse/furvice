import { esc, formatPhp } from './api.js';
import { formatEditorialDate } from './calendarPicker.js';
import { playSound } from './sounds.js';
import { UNASSIGNED } from './walletLooks.js';

let activeReceiptTimer = null;

// Prints a paper receipt in the top right corner. It goes away by itself, and a new one replaces it.
export function showReceiptAnimation({
  txType, category, amountPhp, description, txDate, paymentMethod, splitText, newBalance, balanceLabel = 'New Balance'
}) {
  const existing = document.getElementById('furvice-receipt-slot');
  if (existing) existing.remove();
  if (activeReceiptTimer) {
    window.clearTimeout(activeReceiptTimer);
    activeReceiptTimer = null;
  }

  const slot = document.createElement('div');
  slot.id = 'furvice-receipt-slot';
  slot.className = 'receipt-printer-slot';
  const isIncome = txType === 'Income';
  playSound(isIncome ? 'income' : 'expense');
  slot.innerHTML = `
    <div class="receipt-printer-lip" aria-hidden="true"></div>
    <div class="receipt-paper-mask">
      <div class="receipt-paper" id="furvice-receipt-paper" role="status" aria-live="polite">
        <div class="receipt-top-row">
          <span class="receipt-brand">FURVICE &middot; RECEIPT</span>
          <button type="button" class="receipt-close-btn" id="receipt-dismiss" aria-label="Dismiss receipt">&times;</button>
        </div>
        <div class="receipt-divider"></div>
        <div class="receipt-main-row">
          <div>
            <div class="receipt-cat">${esc(category)}</div>
            <div class="receipt-desc">${esc(description || (isIncome ? 'Income recorded' : 'Expense recorded'))}</div>
          </div>
          <div class="receipt-amt tabular ${isIncome ? 'positive' : 'negative'}">
            ${isIncome ? '+' : '-'}${esc(formatPhp(amountPhp))}
          </div>
        </div>
        ${splitText ? `<div class="receipt-split">${esc(splitText)}</div>` : ''}
        <div class="receipt-divider"></div>
        <div class="receipt-meta-row tabular">
          <span>${esc(formatEditorialDate(txDate))} &middot; ${esc(paymentMethod || UNASSIGNED)}</span>
          <span class="receipt-stamp">&#10003; SAVED</span>
        </div>
        ${Number.isFinite(newBalance) ? `
          <div class="receipt-bal-row tabular">
            <span>${esc(balanceLabel)}</span>
            <strong>${esc(formatPhp(newBalance))}</strong>
          </div>
        ` : ''}
      </div>
    </div>
  `;
  document.body.appendChild(slot);

  const paper = document.getElementById('furvice-receipt-paper');
  const dismiss = () => {
    if (activeReceiptTimer) {
      window.clearTimeout(activeReceiptTimer);
      activeReceiptTimer = null;
    }
    if (paper && typeof paper.animate === 'function') {
      const anim = paper.animate(
        [
          { transform: 'translateY(0%)', opacity: 1 },
          { transform: 'translateY(-105%)', opacity: 0.2 }
        ],
        { duration: 280, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
      );
      anim.onfinish = () => slot.remove();
    } else {
      slot.remove();
    }
  };

  if (paper && typeof paper.animate === 'function') {
    paper.animate(
      [
        { transform: 'translateY(-102%)', opacity: 0.6 },
        { transform: 'translateY(3%)', opacity: 1, offset: 0.82 },
        { transform: 'translateY(0%)', opacity: 1 }
      ],
      { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' }
    );
  }

  document.getElementById('receipt-dismiss').addEventListener('click', dismiss);
  activeReceiptTimer = window.setTimeout(dismiss, 4200);
}
