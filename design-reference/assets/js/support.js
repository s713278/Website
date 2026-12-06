/**
 * Homepage vendor support. Four topics only: onboarding, demo, Others, customization.
 */
(function () {
  'use strict';

  var PHONE = '917207200863';
  var DISPLAY = '+91 72072 00863';
  var DEMO_URL = 'https://dev.mithradirect.com/stores/srk_store';
  var ICONS = {
    setup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path stroke-linecap="round" d="M5 7h14M5 12h14M5 17h10"/></svg>',
    store: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 10l8-6 8 6"/><path d="M6 10v8h12v-8"/><path d="M10 18v-5h4v5"/></svg>',
    others: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path stroke-linecap="round" d="M12 8v8M8 12h8"/></svg>',
    custom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path stroke-linecap="round" d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="10" cy="17" r="2" fill="currentColor" stroke="none"/></svg>'
  };
  var TOPICS = [
    {
      id: 'onboarding',
      icon: 'setup',
      label: 'Vendor onboarding',
      answer: 'Setup is a guided flow: your phone, the store, what you sell, and how you deliver. Start it here. If a step will not continue, message us with the step you are on.',
      link: { href: 'onboarding.html', label: 'Start setup' },
      reason: 'Vendor onboarding'
    },
    {
      id: 'demo',
      icon: 'store',
      label: 'Demo',
      answer: 'Open the live sample store and browse it as a customer. It is SRK Traditional Foods and Pickles.',
      link: { href: DEMO_URL, label: 'Open the demo', external: true },
      reason: 'Demo'
    },
    {
      id: 'others',
      icon: 'others',
      label: 'Others',
      answer: 'Others is for a business that is not one of the listed types. Tell us what you sell and we will place the store.',
      reason: 'Others'
    },
    {
      id: 'custom',
      icon: 'custom',
      label: 'Customization',
      answer: 'Use this when you want your own photos, colours, or a product the catalog does not list yet. Tell us what should change.',
      reason: 'Customization'
    }
  ];

  var fab = document.getElementById('support-fab');
  var panel = document.getElementById('support-panel');
  var body = document.getElementById('support-body');
  var actions = document.getElementById('support-actions');
  var backdrop = document.getElementById('support-backdrop');
  var closeBtn = document.getElementById('support-close');
  var footerBtn = document.getElementById('open-support');
  var numberLink = document.getElementById('support-number');
  var dock = document.querySelector('.support-dock');
  var opener = fab;
  if (!fab || !panel || !body || !actions || !backdrop || !closeBtn) return;

  function messageTemplate(reason) {
    return 'Business Name:\nPhone number:\nAddress:\nReason for contacting: ' + (reason || '');
  }

  function waHref(text) {
    return 'https://wa.me/' + PHONE + '?text=' + encodeURIComponent(text);
  }

  if (numberLink) {
    numberLink.textContent = DISPLAY;
    numberLink.href = waHref(messageTemplate(''));
    numberLink.setAttribute('aria-label', 'WhatsApp ' + DISPLAY);
  }
  var fabNumber = document.querySelector('.support-fab-number');
  if (fabNumber) fabNumber.textContent = DISPLAY;

  function chevron() {
    return '<svg class="support-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6"/></svg>';
  }

  function clearActions() {
    actions.replaceChildren();
    actions.hidden = true;
  }

  function renderList(focusId) {
    clearActions();
    body.replaceChildren();
    var label = document.createElement('p');
    label.className = 'support-list-label';
    label.textContent = 'Vendor support';
    body.appendChild(label);

    TOPICS.forEach(function (item) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'support-query';
      button.dataset.topic = item.id;
      button.innerHTML = '<span class="support-query-icon" aria-hidden="true">' + (ICONS[item.icon] || '') + '</span>'
        + '<span class="support-query-label"></span>'
        + chevron();
      button.querySelector('.support-query-label').textContent = item.label;
      button.addEventListener('click', function () { renderTopic(item); });
      body.appendChild(button);
    });

    if (focusId) {
      var again = body.querySelector('[data-topic="' + focusId + '"]');
      if (again) again.focus();
    }
  }

  function renderTopic(item) {
    body.replaceChildren();

    var back = document.createElement('button');
    back.type = 'button';
    back.className = 'support-back';
    back.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M15 6l-6 6 6 6"/></svg> All topics';
    back.addEventListener('click', function () { renderList(item.id); });
    body.appendChild(back);

    var title = document.createElement('h3');
    title.className = 'support-answer-title';
    title.textContent = item.label;
    body.appendChild(title);

    var template = messageTemplate(item.reason);
    var draftLabel = document.createElement('p');
    draftLabel.className = 'support-draft-label';
    draftLabel.textContent = 'WhatsApp message';
    body.appendChild(draftLabel);

    var draft = document.createElement('p');
    draft.className = 'support-draft';
    draft.textContent = template;
    body.appendChild(draft);

    var copy = document.createElement('p');
    copy.className = 'support-answer-copy';
    copy.textContent = item.answer;
    body.appendChild(copy);

    if (item.link && item.link.external) {
      var url = document.createElement('p');
      url.className = 'support-url';
      url.textContent = item.link.href;
      body.appendChild(url);
    }

    actions.replaceChildren();
    actions.hidden = false;

    if (item.link) {
      var go = document.createElement('a');
      go.className = 'btn btn-primary btn-block support-go';
      go.href = item.link.href;
      go.textContent = item.link.label;
      if (item.link.external) {
        go.target = '_blank';
        go.rel = 'noopener';
      }
      actions.appendChild(go);
    }

    var chat = document.createElement('a');
    chat.className = 'btn btn-block support-continue ' + (item.link ? 'btn-secondary' : 'btn-primary');
    chat.href = waHref(template);
    chat.target = '_blank';
    chat.rel = 'noopener';
    chat.textContent = 'Continue on WhatsApp';
    actions.appendChild(chat);

    var note = document.createElement('p');
    note.className = 'support-continue-note';
    note.textContent = 'Opens a chat with ' + DISPLAY + '.';
    actions.appendChild(note);

    back.focus();
  }

  function openPanel(from) {
    opener = from || fab;
    renderList();
    panel.hidden = false;
    backdrop.hidden = false;
    fab.setAttribute('aria-expanded', 'true');
    closeBtn.focus();
  }

  function closePanel() {
    panel.hidden = true;
    backdrop.hidden = true;
    fab.setAttribute('aria-expanded', 'false');
    if (opener && typeof opener.focus === 'function') opener.focus();
  }

  fab.addEventListener('click', function () {
    if (panel.hidden) openPanel(fab);
    else closePanel();
  });
  closeBtn.addEventListener('click', closePanel);
  backdrop.addEventListener('click', closePanel);
  if (footerBtn) {
    footerBtn.addEventListener('click', function () {
      if (panel.hidden) openPanel(footerBtn);
      else closeBtn.focus();
    });
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) closePanel();
  });
  document.addEventListener('focusin', function (event) {
    if (panel.hidden || !dock) return;
    if (dock.contains(event.target)) return;
    closeBtn.focus();
  });
})();
