(function () {
  // Menú móvil
  const navToggle = document.querySelector('[data-nav-toggle]');
  const nav = document.getElementById('main-nav');
  if (navToggle && nav) {
    navToggle.addEventListener('click', function () {
      const open = nav.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', String(open));
    });
  }

  // Botón "Todos los productos": despliega el catálogo completo sin recargar la página
  const allToggle = document.querySelector('[data-all-toggle]');
  const allPanel = document.getElementById('all-products');
  const brandSections = document.querySelector('[data-brand-sections]');
  const allLabel = document.querySelector('[data-all-label]');
  const allCount = document.querySelector('[data-all-count]');
  const allEmpty = document.querySelector('[data-all-empty]');
  const cards = allPanel ? Array.from(allPanel.querySelectorAll('.product-card')) : [];
  const totalLabel = allLabel ? allLabel.textContent : '';

  function setAllOpen(open) {
    if (!allToggle || !allPanel) return;
    allPanel.hidden = !open;
    if (brandSections) brandSections.hidden = open;
    allToggle.setAttribute('aria-expanded', String(open));
    allToggle.setAttribute('href', '?all=' + (open ? 'false' : 'true') + '#products');
    if (allLabel) allLabel.textContent = open ? 'Ver por marcas' : totalLabel;
  }

  if (allToggle && allPanel) {
    allToggle.addEventListener('click', function (event) {
      event.preventDefault();
      const open = allPanel.hidden;
      setAllOpen(open);
      if (!open) {
        filterCards('');
        if (searchInput) searchInput.value = '';
      }
      const url = new URL(window.location.href);
      if (open) url.searchParams.set('all', 'true'); else url.searchParams.delete('all');
      history.replaceState(null, '', url);
    });
  }

  // Búsqueda en vivo sobre el catálogo completo
  const searchForm = document.querySelector('[data-catalog-search]');
  const searchInput = searchForm ? searchForm.querySelector('input[name="q"]') : null;

  function normalize(text) {
    return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  }

  function filterCards(term) {
    const q = normalize(term);
    let visible = 0;
    cards.forEach(function (card) {
      const match = !q || normalize(card.dataset.search || '').includes(q);
      card.hidden = !match;
      if (match) visible++;
    });
    if (allEmpty) allEmpty.hidden = visible > 0;
    if (allCount) allCount.textContent = q ? visible + (visible === 1 ? ' resultado' : ' resultados') : '';
  }

  if (searchForm && searchInput && allPanel) {
    searchInput.addEventListener('input', function () {
      if (searchInput.value.trim()) setAllOpen(true);
      filterCards(searchInput.value);
    });
    searchForm.addEventListener('submit', function (event) {
      event.preventDefault();
      setAllOpen(true);
      filterCards(searchInput.value);
      allPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // Talla: limpiar el aviso al elegir una
  const sizeForm = document.getElementById('size-form');
  if (sizeForm) {
    sizeForm.addEventListener('change', function () {
      const note = sizeForm.querySelector('.inline-form-note');
      if (note) note.remove();
    });
  }

  // Checkout: el texto del botón refleja el método elegido
  const payLabel = document.querySelector('[data-pay-label]');
  const payButton = document.querySelector('[data-pay-button]');
  function updatePayLabel() {
    const selected = document.querySelector('input[name="PaymentMethod"]:checked');
    if (!payLabel || !selected) return;
    payLabel.textContent = selected.value === 'Wompi' ? 'Ir a pagar de forma segura' : 'Enviar pedido por WhatsApp';
  }
  document.querySelectorAll('input[name="PaymentMethod"]').forEach(function (input) {
    input.addEventListener('change', updatePayLabel);
  });
  updatePayLabel();
  if (payButton) {
    // Al volver con "Atrás" desde Wompi el navegador restaura la página: reactivar el botón.
    window.addEventListener('pageshow', function () {
      payButton.removeAttribute('aria-busy');
      payButton.style.pointerEvents = '';
      updatePayLabel();
    });
    payButton.form.addEventListener('submit', function () {
      if (payButton.form.checkValidity()) {
        payButton.setAttribute('aria-busy', 'true');
        payButton.style.pointerEvents = 'none';
        payLabel.textContent = 'Procesando…';
      }
    });
  }
})();
