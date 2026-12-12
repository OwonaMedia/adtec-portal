(() => {
  const languageButtons = document.querySelectorAll('[data-language]');
  const translated = document.querySelectorAll('[data-fr]');
  translated.forEach((element) => { element.dataset.en = element.textContent; });

  function setLanguage(language) {
    const french = language === 'fr';
    document.documentElement.lang = french ? 'fr' : 'en';
    translated.forEach((element) => {
      element.textContent = french ? element.dataset.fr : element.dataset.en;
    });
    document.querySelectorAll('[data-fr-placeholder]').forEach((element) => {
      if (!element.dataset.enPlaceholder) element.dataset.enPlaceholder = element.placeholder;
      element.placeholder = french ? element.dataset.frPlaceholder : element.dataset.enPlaceholder;
    });
    document.querySelectorAll('[data-fr-href]').forEach((element) => {
      if (!element.dataset.enHref) element.dataset.enHref = element.getAttribute('href');
      element.setAttribute('href', french ? element.dataset.frHref : element.dataset.enHref);
    });
    languageButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.language === language));
    });
    try { localStorage.setItem('lp-language', language); } catch (_) { /* Storage is optional. */ }
  }

  let language = 'en';
  try { language = localStorage.getItem('lp-language') === 'fr' ? 'fr' : 'en'; } catch (_) { /* Use English. */ }
  languageButtons.forEach((button) => button.addEventListener('click', () => setLanguage(button.dataset.language)));
  setLanguage(language);

  const toggle = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.nav');
  if (toggle && nav) {
    document.documentElement.classList.add('has-menu');
    toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('is-open', open);
    });
  }

  const form = document.querySelector('.contact-form');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const french = document.documentElement.lang === 'fr';
      const subject = french ? 'Demande de projet — ADTEC Construction' : 'Project enquiry — ADTEC Construction';
      const body = `${french ? 'Nom' : 'Name'}: ${data.get('name')}\n${french ? 'E-mail' : 'Email'}: ${data.get('email')}\n${french ? 'Téléphone' : 'Phone'}: ${data.get('phone') || '—'}\n\n${french ? 'Projet' : 'Project'}:\n${data.get('message')}`;
      window.location.href = `mailto:adtec@adtec.ndasi.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    });
  }
})();
