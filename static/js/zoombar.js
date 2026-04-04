/**
 * zoombar.js — Zoom bar: switch geographic scope and trigger news re-query.
 * Also handles the light/dark theme toggle.
 */

(function () {
  function init() {
    const buttons = document.querySelectorAll('.zoom-level');
    const themeToggle = document.getElementById('theme-toggle');
    const themeIcon = document.getElementById('theme-icon');

    // ── Zoom bar ────────────────────────────────────────────────────────────
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const level = btn.dataset.level;

        // Update active state
        buttons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');

        // Update shared state
        window.GlobeState.zoomLevel = level;

        // Update location label if hierarchy exists
        const hierarchy = window.GlobeState.hierarchy;
        if (hierarchy) {
          const label = document.getElementById('location-label');
          const name = hierarchy[level] || hierarchy.country || '';
          label.textContent = name;
          label.style.display = name ? 'block' : 'none';

          // Fly globe camera to new altitude
          if (window.GlobeAPI && window.GlobeState.lat !== null) {
            window.GlobeAPI.flyTo(
              window.GlobeState.lat,
              window.GlobeState.lng,
              level
            );
          }

          // Re-fetch news at new scope
          if (window.NewsAPI) {
            window.NewsAPI.fetchAndRender();
          }
        }

        // Disable "neighborhood" if hierarchy has none
        updateNeighborhoodAvailability();
      });
    });

    // ── Theme toggle ─────────────────────────────────────────────────────────
    // Restore persisted theme
    const savedTheme = localStorage.getItem('globenews-theme') || 'dark';
    applyTheme(savedTheme);

    themeToggle.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = current === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      localStorage.setItem('globenews-theme', next);
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const icon = document.getElementById('theme-icon');
    if (icon) icon.textContent = theme === 'dark' ? '☀️' : '🌙';
    if (window.GlobeAPI) window.GlobeAPI.setTexture(theme);

    // Update globe wrapper background
    const wrapper = document.getElementById('globe-wrapper');
    if (wrapper) {
      wrapper.style.background = theme === 'dark' ? '#0c0a06' : '#e0d8c0';
    }
  }

  function updateNeighborhoodAvailability() {
    const neighborhoodBtn = document.querySelector('.zoom-level[data-level="neighborhood"]');
    if (!neighborhoodBtn) return;
    const hierarchy = window.GlobeState.hierarchy;
    const hasNeighborhood = hierarchy && hierarchy.neighborhood;
    neighborhoodBtn.disabled = !hasNeighborhood;
    neighborhoodBtn.title = hasNeighborhood ? '' : 'No neighborhood data for this location';
  }

  // Called externally when hierarchy updates
  window.ZoomBarAPI = { updateNeighborhoodAvailability };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
