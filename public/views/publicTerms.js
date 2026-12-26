import { apiFetch, esc } from '../api.js';

export async function renderPublicTerms({ root }) {
  const data = await apiFetch(`/api/public/terms${window.location.search}`);
  const terms = data.terms || {};

  root.innerHTML = `
    <section class="section-block">
      <div class="container">
        <h1 class="section-heading" style="font-size:44px; margin-bottom:16px;">Meetup &amp; Delivery Terms</h1>
        <p class="section-sub">
          How and when kittens are handed over. Buyers do not need an account to read this or get in touch.
        </p>

        <div class="table-wrap">
          <table style="max-width:780px;">
            <tr><th>Meetup Hours</th><td>${esc(terms.meetup_hours || 'Not set yet')}</td></tr>
            <tr><th>Meetup Days</th><td>${esc(terms.meetup_days || 'Not set yet')}</td></tr>
            <tr><th>Service Areas</th><td>${esc(terms.service_areas || 'Not set yet')}</td></tr>
            <tr><th>Delivery Fees</th><td>${esc(terms.delivery_fee_notes || 'Not set yet')}</td></tr>
            <tr><th>Rescheduling &amp; Pickup</th><td>${esc(terms.rescheduling_policy || 'Not set yet')}</td></tr>
            <tr><th>Handover Checklist</th><td>${esc(terms.handover_checklist || 'Not set yet')}</td></tr>
            <tr><th>Off-Platform Contact</th><td>${esc(terms.off_platform_contact || 'Not set yet')}</td></tr>
          </table>
        </div>

        <p class="muted tabular" style="margin-top:24px; font-size:13px;">
          Last updated: ${esc((terms.updated_at || '').slice(0, 10))}
        </p>
      </div>
    </section>
  `;
}
