/**
 * search.js — Search bar: forward geocode a place, update globe and news.
 */

(function () {
  let debounceTimer = null;

  async function handleSearch() {
    const input = document.getElementById('search-input');
    const q = (input.value || '').trim();
    if (!q) return;

    const label = document.getElementById('location-label');
    label.textContent = 'Searching...';
    label.style.display = 'block';

    try {
      const res = await fetch('/api/geocode/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q }),
      });

      if (!res.ok) {
        label.textContent = `Could not find "${q}"`;
        return;
      }

      const data = await res.json();
      const { lat, lng, display_name, hierarchy } = data;

      // Update shared state
      window.GlobeState.lat = lat;
      window.GlobeState.lng = lng;
      window.GlobeState.hierarchy = hierarchy;

      // Resolve display name for label
      const zoom = window.GlobeState.zoomLevel;
      const name = hierarchy[zoom] || hierarchy.city || hierarchy.country || display_name;
      label.textContent = name;

      // Update globe
      if (window.GlobeAPI) {
        window.GlobeAPI.flyTo(lat, lng, zoom);
        window.GlobeAPI.dropPin(lat, lng);
      }

      // Fetch news
      if (window.NewsAPI) {
        window.NewsAPI.fetchAndRender();
      }
    } catch (e) {
      const label = document.getElementById('location-label');
      label.textContent = 'Search failed. Try again.';
    }
  }

  function init() {
    const btn = document.getElementById('search-btn');
    const input = document.getElementById('search-input');
    if (!btn || !input) return;

    btn.addEventListener('click', handleSearch);

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') handleSearch();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
