export function renderAbout({ root, state }) {
  const isVisitor = state.visitor && !state.user; // a visitor account does not belong to a cattery
  root.innerHTML = `
    <div class="about-page">
      <header class="cat-wall-header">
        <div class="cat-wall-header-inner">
          <a href="/" data-link="/" class="cat-wall-brand" aria-label="Furvice Home">
            <img src="/assets/logo-mark.png" alt="Furvice logo" class="cat-wall-brand-mark" />
            <span class="cat-wall-brand-word">Furvice</span>
          </a>
          <nav class="cat-wall-header-nav">
            <a href="/" data-link="/" class="nav-link">&larr; Back to Home</a>
            <a href="/about" data-link="/about" class="btn btn-primary btn-sm" aria-current="page">About Us</a>
          </nav>
        </div>
      </header>

      <section class="about-body">
        <div>
          <h1>About Furvice</h1>
          <p>Furvice helps boutique cat breeders run their cattery in one calm place: kitten profiles, health schedules, shared expenses, reservations and profit per litter.</p>
          <p><strong>For breeders:</strong> keep your records, your money and your handover dates together, without spreadsheets.</p>
          <p><strong>For visitors:</strong> open the card of a kitten that a breeder shared with you, and save it to see it again anytime.</p>
        </div>
        <img src="/assets/hero-cats/maine-coon-cutout.png" alt="Maine Coon sitting calmly" />
      </section>

      <footer class="landing-footer-strip">
        Furvice Platform${isVisitor ? '' : ' &mdash; Hosting Hannya Cattery'}
      </footer>
    </div>
  `;
}
