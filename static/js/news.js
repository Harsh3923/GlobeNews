/**
 * news.js — Fetch news from the backend and render zigzag article cards.
 * Exposes window.NewsAPI = { fetchAndRender }
 */

(function () {
  const resultsEl = () => document.getElementById('news-results');
  const headerEl = () => document.getElementById('news-header');
  const titleLocationEl = () => document.getElementById('news-location-name');
  const countEl = () => document.getElementById('news-count');
  const emptyEl = () => document.getElementById('news-empty');

  // ── Helpers ────────────────────────────────────────────────────────────────

  function formatDate(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      const now = new Date();
      const diffMs = now - d;
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMs / 3600000);
      const diffDays = Math.floor(diffMs / 86400000);

      if (diffMins < 1) return 'Just now';
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      if (diffDays < 7) return `${diffDays}d ago`;
      return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    } catch {
      return '';
    }
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripHtml(str) {
    if (!str) return '';
    return str.replace(/<[^>]*>/g, '').trim();
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  function renderLoading() {
    const el = resultsEl();
    el.innerHTML = `
      <div id="news-loading">
        <div class="spinner"></div>
        <span>Fetching news…</span>
      </div>
    `;
    if (headerEl()) headerEl().style.display = 'none';
    if (emptyEl()) emptyEl().style.display = 'none';
  }

  function renderWelcome() {
    const el = resultsEl();
    el.innerHTML = `
      <div id="welcome-prompt">
        <span class="welcome-icon">🌍</span>
        <h2>Discover news anywhere on Earth</h2>
        <p>Type any place in the search bar, or spin the globe and click to explore local news.</p>
        <div class="welcome-tips">
          <div class="welcome-tip"><span class="tip-icon">🔍</span> Search a city, country or region</div>
          <div class="welcome-tip"><span class="tip-icon">🖱️</span> Click anywhere on the globe</div>
          <div class="welcome-tip"><span class="tip-icon">🔭</span> Use the scope bar to zoom in or out</div>
        </div>
      </div>
    `;
    if (headerEl()) headerEl().style.display = 'none';
    if (emptyEl()) emptyEl().style.display = 'none';
  }

  function renderCards(articles, locationName) {
    const el = resultsEl();
    el.innerHTML = '';

    if (!articles || articles.length === 0) {
      el.innerHTML = '';
      if (emptyEl()) emptyEl().style.display = 'block';
      if (headerEl()) headerEl().style.display = 'none';
      return;
    }

    if (emptyEl()) emptyEl().style.display = 'none';

    // Show header
    const header = headerEl();
    if (header) {
      header.style.display = 'block';
      if (titleLocationEl()) titleLocationEl().textContent = locationName || '';
      if (countEl()) countEl().textContent = `${articles.length} article${articles.length !== 1 ? 's' : ''}`;
    }

    articles.forEach((article, i) => {
      const src = (article.source || '').toLowerCase();
      const col = i % 2 === 0 ? 'col-left' : 'col-right';
      const card = document.createElement('article');
      card.className = `news-card ${col} src-${src}`;

      const title = escapeHtml(article.title || 'Untitled');
      const description = escapeHtml(stripHtml(article.description || ''));
      const url = article.url || '#';
      const imageUrl = article.imageUrl;
      const source = escapeHtml(article.source || '');
      const sourceName = escapeHtml(article.sourceName || source);
      const timeStr = formatDate(article.publishedAt);

      const imgHtml = imageUrl
        ? `<div class="card-img-wrap"><img class="card-img" src="${escapeHtml(imageUrl)}" alt="" loading="lazy" onerror="this.parentElement.style.display='none'"></div>`
        : `<div class="card-img-placeholder"></div>`;

      card.innerHTML = `
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
          ${imgHtml}
          <div class="card-body">
            <div class="card-meta">
              <span class="source-badge badge-${src}">${source}</span>
              <span class="card-time-meta">${timeStr}</span>
            </div>
            <h3>${title}</h3>
            ${description ? `<p>${description}</p>` : ''}
            <div class="card-footer">
              <span class="card-source-name">${sourceName}</span>
              <span class="card-read-more">Read more →</span>
            </div>
          </div>
        </a>
      `;

      el.appendChild(card);
    });
  }

  // ── Main fetch ─────────────────────────────────────────────────────────────

  async function fetchAndRender() {
    const { hierarchy, zoomLevel } = window.GlobeState;
    if (!hierarchy) {
      renderWelcome();
      return;
    }

    renderLoading();

    // Resolve location name for the header
    const locationName = hierarchy[zoomLevel] || hierarchy.city || hierarchy.country || 'this location';

    try {
      const res = await fetch('/api/news', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hierarchy,
          zoom_level: zoomLevel,
        }),
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const articles = await res.json();
      renderCards(articles, locationName);

      // Update neighborhood button availability
      if (window.ZoomBarAPI) window.ZoomBarAPI.updateNeighborhoodAvailability();

    } catch (e) {
      const el = resultsEl();
      el.innerHTML = `
        <div id="news-empty" style="display:block;">
          <p>Failed to load news. Check your API keys and try again.</p>
        </div>
      `;
      if (headerEl()) headerEl().style.display = 'none';
    }
  }

  // Expose API and show welcome on load
  window.NewsAPI = { fetchAndRender };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderWelcome);
  } else {
    renderWelcome();
  }
})();
