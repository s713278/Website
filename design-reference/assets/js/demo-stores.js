/**
 * Demo Stores sample: filters, search, copy link, phone previews, deep links.
 */
(function () {
  'use strict';

  var typeChips = Array.prototype.slice.call(document.querySelectorAll('[data-demo-chip]'));
  var sellChips = Array.prototype.slice.call(document.querySelectorAll('[data-sell-chip]'));
  var cards = Array.prototype.slice.call(document.querySelectorAll('[data-demo-card]'));
  var search = document.getElementById('demo-search');
  var count = document.getElementById('demo-count');
  var empty = document.getElementById('demo-empty');
  var emptyTitle = document.getElementById('demo-empty-title');
  var emptyCopy = document.getElementById('demo-empty-copy');
  var toast = document.getElementById('landing-toast');
  var modal = document.getElementById('demo-preview-modal');
  var modalTitle = document.getElementById('demo-preview-title');
  var modalFrame = document.getElementById('demo-preview-frame');
  var modalLoading = document.getElementById('demo-preview-loading');
  var modalOpen = document.getElementById('demo-preview-open');
  var modalCopy = document.getElementById('demo-preview-copy');
  var activeType = 'all';
  var activeSell = 'all';
  var previewUrl = '';
  var lastFocus = null;

  var emptyMessages = {
    pickup: {
      title: 'No live demo currently offers store pickup.',
      copy: 'You can enable store pickup on your own MithraDirect store. WhatsApp us if you want a walkthrough.'
    },
    subscription: {
      title: 'No live demo currently shows a repeating plan.',
      copy: 'Dairy and organic shops are the closest daily-needs fit. WhatsApp us to see how customer subscriptions work.'
    },
    preorder: {
      title: 'No live demo matches this pre-order search.',
      copy: 'Home bakery and cloud kitchen are the closest fits. WhatsApp us and we will show a store close to your business.'
    },
    search: {
      title: 'No demo for this search yet.',
      copy: 'WhatsApp us and we will show a store close to your business.'
    }
  };

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(function () {
      toast.classList.remove('show');
    }, 2800);
  }

  function copyLink(href) {
    if (!href) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(href).then(function () {
        showToast('Store link copied');
      }).catch(function () {
        showToast('Copy this link: ' + href);
      });
    } else {
      showToast('Copy this link: ' + href);
    }
  }

  function fitFrame(screen) {
    if (!screen) return;
    var iframe = screen.querySelector('iframe');
    if (!iframe) return;
    var scale = screen.clientWidth / 390;
    iframe.style.transform = 'scale(' + scale + ')';
    iframe.style.height = Math.ceil(screen.clientHeight / scale) + 'px';
  }

  function fitAllFrames() {
    document.querySelectorAll('.demo-phone-screen').forEach(fitFrame);
  }

  function hideLoading(iframe) {
    var loading = iframe && iframe.parentNode && iframe.parentNode.querySelector('.demo-phone-loading');
    if (loading) loading.hidden = true;
  }

  function loadPreview(iframe) {
    if (!iframe) return;
    var src = iframe.getAttribute('data-preview-src');
    if (!src || iframe.getAttribute('src')) return;
    iframe.addEventListener('load', function () {
      hideLoading(iframe);
      fitFrame(iframe.parentNode);
    });
    iframe.src = src;
    fitFrame(iframe.parentNode);
  }

  function loadVisiblePreviews() {
    cards.forEach(function (card) {
      if (card.hidden) return;
      loadPreview(card.querySelector('[data-preview-src]'));
    });
  }

  function cardSells(card) {
    return (card.getAttribute('data-sell') || '').split(/\s+/).filter(Boolean);
  }

  function matches(card) {
    var typeOk = activeType === 'all' || card.getAttribute('data-type') === activeType;
    var sellOk = activeSell === 'all' || cardSells(card).indexOf(activeSell) !== -1;
    var q = ((search && search.value) || '').trim().toLowerCase();
    if (!q) return typeOk && sellOk;
    var hay = (card.getAttribute('data-search') || '').toLowerCase();
    return typeOk && sellOk && hay.indexOf(q) !== -1;
  }

  function setEmptyCopy(visible) {
    if (!emptyTitle || !emptyCopy) return;
    var q = ((search && search.value) || '').trim();
    var key = 'search';
    if (!q && (activeSell === 'pickup' || activeSell === 'subscription' || activeSell === 'preorder')) {
      key = activeSell;
    }
    emptyTitle.textContent = emptyMessages[key].title;
    emptyCopy.textContent = emptyMessages[key].copy;
    if (empty) empty.hidden = visible !== 0;
  }

  function applyFilter() {
    var visible = 0;
    cards.forEach(function (card) {
      var show = matches(card);
      card.hidden = !show;
      if (show) visible += 1;
    });
    if (count) {
      count.textContent = visible + (visible === 1 ? ' live demo store' : ' live demo stores');
    }
    setEmptyCopy(visible);
    loadVisiblePreviews();
    fitAllFrames();
  }

  function writeUrl() {
    if (!window.history || !window.history.replaceState) return;
    var url = new URL(window.location.href);
    if (activeType === 'all') url.searchParams.delete('type');
    else url.searchParams.set('type', activeType);
    if (activeSell === 'all') url.searchParams.delete('sell');
    else url.searchParams.set('sell', activeSell);
    window.history.replaceState({}, '', url);
  }

  function setType(type, updateUrl) {
    activeType = type || 'all';
    typeChips.forEach(function (chip) {
      chip.setAttribute('aria-pressed', chip.getAttribute('data-demo-chip') === activeType ? 'true' : 'false');
    });
    applyFilter();
    if (updateUrl) writeUrl();
  }

  function setSell(sell, updateUrl) {
    activeSell = sell || 'all';
    sellChips.forEach(function (chip) {
      chip.setAttribute('aria-pressed', chip.getAttribute('data-sell-chip') === activeSell ? 'true' : 'false');
    });
    applyFilter();
    if (updateUrl) writeUrl();
  }

  function openPreview(url, name, trigger) {
    if (!modal || !modalFrame || !url) return;
    lastFocus = trigger || document.activeElement;
    previewUrl = url;
    if (modalTitle) modalTitle.textContent = name || 'Store preview';
    if (modalOpen) modalOpen.href = url;
    if (modalLoading) modalLoading.hidden = false;
    modalFrame.title = (name || 'Store') + ' mobile preview';
    modalFrame.src = url;
    modal.hidden = false;
    document.body.classList.add('demo-preview-open');
    fitFrame(modalFrame.parentNode);
    var closeBtn = modal.querySelector('[data-close-preview].btn');
    if (closeBtn) closeBtn.focus();
  }

  function closePreview() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    document.body.classList.remove('demo-preview-open');
    if (modalFrame) modalFrame.src = 'about:blank';
    previewUrl = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  typeChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      setType(chip.getAttribute('data-demo-chip'), true);
    });
  });

  sellChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      setSell(chip.getAttribute('data-sell-chip'), true);
    });
  });

  if (search) {
    search.addEventListener('input', applyFilter);
  }

  document.querySelectorAll('[data-copy-link]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      copyLink(btn.getAttribute('data-copy-link'));
    });
  });

  document.querySelectorAll('[data-open-preview]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openPreview(btn.getAttribute('data-open-preview'), btn.getAttribute('data-preview-name'), btn);
    });
  });

  document.querySelectorAll('.demo-card .demo-phone').forEach(function (phone) {
    phone.addEventListener('click', function () {
      var btn = phone.parentNode.querySelector('[data-open-preview]');
      if (btn) btn.click();
    });
  });

  if (modal) {
    modal.querySelectorAll('[data-close-preview]').forEach(function (el) {
      el.addEventListener('click', closePreview);
    });
  }

  if (modalFrame) {
    modalFrame.addEventListener('load', function () {
      if (modalLoading && modalFrame.src && modalFrame.src !== 'about:blank') {
        modalLoading.hidden = true;
      }
      fitFrame(modalFrame.parentNode);
    });
  }

  if (modalCopy) {
    modalCopy.addEventListener('click', function () {
      copyLink(previewUrl);
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closePreview();
  });

  window.addEventListener('resize', fitAllFrames);

  if ('IntersectionObserver' in window) {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting || entry.target.hidden) return;
        loadPreview(entry.target.querySelector('[data-preview-src]'));
      });
    }, { rootMargin: '240px' });
    cards.forEach(function (card) {
      observer.observe(card);
    });
  }

  var params = new URLSearchParams(window.location.search);
  var initialType = params.get('type') || 'all';
  var knownType = typeChips.some(function (chip) {
    return chip.getAttribute('data-demo-chip') === initialType;
  });
  var initialSell = params.get('sell') || 'all';
  var knownSell = sellChips.some(function (chip) {
    return chip.getAttribute('data-sell-chip') === initialSell;
  });
  setType(knownType ? initialType : 'all', false);
  setSell(knownSell ? initialSell : 'all', false);
  fitAllFrames();
})();
