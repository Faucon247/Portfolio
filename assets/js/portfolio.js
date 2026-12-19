/* Contenu du portfolio : données communes avec le Dashboard, rubriques, fiches et visionneuse. */
(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const previewMode = new URLSearchParams(location.search).has('apercu');
  const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

  const SECTIONS = { education: 'Formation', experience: 'Expérience', certification: 'Certification', language: 'Langue', publication: 'Publication', achievement: 'Réalisation' };
  const KINDS = { ...SECTIONS, project: 'Dossier', contribution: 'Contribution', skill: 'Compétence' };
  const CATEGORIES = { certificate: 'Attestations', diploma: 'Diplômes', report: 'Rapports', publication: 'Publications', project_image: 'Illustrations', other: 'Documents professionnels' };
  const ICONS = ['icon-field', 'icon-herd', 'icon-impact'];
  const ARTS = ['pasture', 'herd', 'forage'];

  let data = null;
  let online = false;
  let snapshot = '';
  const ui = { contribution: '', skill: '', path: '', project: '', search: '', sort: 'order', layout: 'grid', docs: '', docSearch: '', all: false };

  /** Crée un élément. Le texte passe toujours par textContent : aucun contenu saisi n'est interprété comme du HTML. */
  function h(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== ''));
    return node;
  }
  const hidden = (text) => h('span', { 'aria-hidden': 'true' }, text);
  const fold = (value) => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const plural = (count, word) => `${count} ${word}${count > 1 ? 's' : ''}`;
  const safeUrl = (value) => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) ? url.href : null; } catch { return null; } };
  const size = (bytes) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  const day = (value) => value ? new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const dates = (record) => [record.startDate, record.endDate].filter(Boolean).join(' — ');
  const metaOf = (record) => [record.organization, record.location, dates(record)].filter(Boolean).join(' · ');
  const ofKind = (kind) => data.records.filter((record) => record.section === kind);
  const filesOf = (record) => data.documents.filter((file) => file.recordId === record.id);
  const draft = (item) => item.visibility === 'private' && h('span', { class: 'draft-badge' }, 'Brouillon');
  const downloadUrl = (file) => online ? `${file.publicUrl}?download` : file.publicUrl;
  const cvUrl = (download) => online ? `/api/public/cv.pdf${download ? '?download' : ''}` : data?.cv || 'cv-dao-koboyanda-esaie.html';

  function text(selector, value) { const node = $(selector); if (node && value !== undefined && value !== null) node.textContent = value; }
  function fill(node, ...children) { node.replaceChildren(...children.flat().filter(Boolean)); }

  /** Boutons de filtre. N'apparaissent que s'il y a réellement un choix à faire. */
  function chips(host, values, current, onPick, label) {
    const focused = host.contains(document.activeElement) ? document.activeElement.dataset.value : null;
    host.hidden = values.length < 2;
    fill(host, [['', 'Tout'], ...values].map(([value, name, count]) => h('button', {
      class: 'chip', type: 'button', 'data-value': value, 'aria-pressed': String(value === current), onclick: () => onPick(value)
    }, name, count !== undefined && h('span', { class: 'chip-count' }, String(count)))));
    host.setAttribute('role', 'group');
    host.setAttribute('aria-label', label);
    if (focused !== null) $$('.chip', host).find((chip) => chip.dataset.value === focused)?.focus();
  }
  function categoriesOf(items, key = 'category', names = null) {
    const counts = new Map();
    items.forEach((item) => item[key] && counts.set(item[key], (counts.get(item[key]) || 0) + 1));
    return [...counts].map(([value, count]) => [value, names?.[value] || value, count]);
  }
  /** Rejoue une apparition légère lorsque le contenu d'une liste change. */
  function refresh(host, children) {
    fill(host, children);
    host.classList.remove('is-changing');
    void host.offsetWidth;
    host.classList.add('is-changing');
  }
  const empty = (message) => h('p', { class: 'empty-state' }, message);

  /* ---------- Contributions ---------- */
  function renderContributions() {
    const items = ofKind('contribution');
    const categories = categoriesOf(items);
    if (!categories.some(([value]) => value === ui.contribution)) ui.contribution = '';
    chips($('#contribution-filters'), categories, ui.contribution, (value) => { ui.contribution = value; ui.all = false; renderContributions(); }, 'Filtrer les contributions par thème');
    const shown = items.filter((item) => !ui.contribution || item.category === ui.contribution);
    const visible = ui.all ? shown : shown.slice(0, 6);
    refresh($('#contribution-grid'), visible.length ? visible.map((record) => {
      const index = items.indexOf(record);
      const files = filesOf(record).length;
      return h('article', { class: 'contribution-card' },
        h('div', { class: 'contribution-top' },
          h('span', { class: 'card-number mono' }, `${String(index + 1).padStart(2, '0')} / ${record.category || 'Engagement'}`), draft(record)),
        h('div', { class: `contribution-icon ${ICONS[index % 3]}`, 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
        h('h3', {}, h('a', { class: 'card-link', href: `#fiche/${record.id}` }, record.title)),
        metaOf(record) && h('p', { class: 'card-meta' }, metaOf(record)),
        h('p', { class: 'card-text' }, record.description),
        h('span', { class: 'text-link', 'aria-hidden': 'true' }, files ? `Lire · ${plural(files, 'document')} ` : 'Lire la contribution ', h('span', {}, '↗')));
    }) : [empty('Aucune contribution publiée pour le moment.')]);
    const more = $('#contribution-more');
    more.hidden = shown.length <= 6 || ui.all;
    more.textContent = `Afficher les ${shown.length - 6} autres contributions`;
    updateRail();
  }
  function updateRail() {
    const rail = $('#contribution-grid');
    const scrollable = rail.scrollWidth > rail.clientWidth + 8;
    $('#contribution-steps').hidden = !scrollable;
    if (!scrollable) return;
    const cards = $$('.contribution-card', rail);
    const step = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : rail.clientWidth;
    const atEnd = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 8;
    const current = atEnd ? cards.length : Math.round(rail.scrollLeft / step) + 1;
    text('#contribution-position', `${current} / ${cards.length}`);
    $('#contribution-prev').disabled = rail.scrollLeft < 8;
    $('#contribution-next').disabled = atEnd;
  }

  /* ---------- Compétences ---------- */
  function renderSkills() {
    const items = ofKind('skill');
    const categories = categoriesOf(items);
    if (!categories.some(([value]) => value === ui.skill)) ui.skill = '';
    chips($('#skills-filters'), categories, ui.skill, (value) => { ui.skill = value; renderSkills(); }, 'Choisir un domaine de compétences');
    const groups = [...categories.map(([value]) => value), ''].filter((value) => (!ui.skill || value === ui.skill) && items.some((item) => (item.category || '') === value));
    const list = $('#skills-list');
    if (!items.length) { refresh(list, [empty('Aucune compétence publiée pour le moment.')]); return; }
    refresh(list, groups.map((group) => {
      const members = items.filter((item) => (item.category || '') === group);
      const detailed = members.filter((item) => item.description || filesOf(item).length || safeUrl(item.url));
      const simple = members.filter((item) => !detailed.includes(item));
      return h('section', { class: 'skill-group' },
        (group || groups.length > 1) && h('h3', { class: 'skill-group-title' }, group || 'Autres compétences', h('span', { class: 'mono' }, plural(members.length, 'compétence'))),
        detailed.map((skill) => {
          const linked = filesOf(skill).length || safeUrl(skill.url);
          return h('div', { class: `skill-row${linked ? ' has-link' : ''}` },
            h('span', { class: 'skill-index mono', 'aria-hidden': 'true' }, String(items.indexOf(skill) + 1).padStart(2, '0')),
            h('div', {}, h('h4', {}, linked ? h('a', { class: 'card-link', href: `#fiche/${skill.id}` }, skill.title) : skill.title, ' ', draft(skill)), skill.description && h('p', {}, skill.description)),
            linked && h('span', { class: 'skill-arrow', 'aria-hidden': 'true' }, '↗'));
        }),
        simple.length > 0 && h('ul', { class: 'skill-tags' }, simple.map((skill) => h('li', {}, skill.title, ' ', draft(skill)))));
    }));
  }

  /* ---------- Parcours ---------- */
  function renderPathway() {
    const items = data.records.filter((record) => SECTIONS[record.section]);
    $('#parcours').hidden = !items.length;
    if (!items.length) return;
    const kinds = Object.keys(SECTIONS).filter((kind) => items.some((item) => item.section === kind));
    if (!kinds.includes(ui.path)) ui.path = '';
    chips($('#pathway-filters'), kinds.map((kind) => [kind, `${SECTIONS[kind]}s`, ofKind(kind).length]), ui.path, (value) => { ui.path = value; renderPathway(); }, 'Filtrer le parcours');
    const shown = kinds.filter((kind) => !ui.path || kind === ui.path).flatMap(ofKind);
    refresh($('#pathway-grid'), shown.map((record) => h('article', { class: 'pathway-card' },
      h('p', { class: 'pathway-card-kicker' }, SECTIONS[record.section], ' ', draft(record)),
      h('h3', {}, h('a', { class: 'card-link', href: `#fiche/${record.id}` }, record.title)),
      (metaOf(record) || record.status) && h('p', { class: 'pathway-card-meta' }, metaOf(record) || record.status),
      record.description && h('p', { class: 'card-text' }, record.description))));
  }

  /* ---------- Dossiers ---------- */
  function artFor(record, index) {
    const cover = filesOf(record).find((file) => file.preview === 'image' && file.category === 'project_image');
    const art = h('div', { class: 'project-art', 'aria-hidden': 'true' });
    if (cover) art.append(h('img', { src: cover.publicUrl, alt: '', loading: 'lazy', decoding: 'async' }));
    else { const name = ARTS[index % 3]; art.classList.add(`art-${name}`); art.append($(`#art-${name}`).content.cloneNode(true)); }
    const caption = record.category || record.organization;
    if (caption) art.append(h('span', { class: 'art-caption mono' }, caption));
    return art;
  }
  function renderProjects() {
    const items = ofKind('project');
    const categories = categoriesOf(items);
    if (!categories.some(([value]) => value === ui.project)) ui.project = '';
    chips($('#project-filters'), categories, ui.project, (value) => { ui.project = value; renderProjects(); }, 'Filtrer les dossiers par thème');
    const query = fold(ui.search).trim();
    const shown = items.filter((item) => (!ui.project || item.category === ui.project)
      && (!query || fold([item.title, item.description, item.category, item.organization, item.location, item.status, ...filesOf(item).map((file) => file.title)].join(' ')).includes(query)));
    if (ui.sort === 'title') shown.sort((a, b) => collator.compare(a.title, b.title));
    if (ui.sort === 'files') shown.sort((a, b) => filesOf(b).length - filesOf(a).length);
    $('#project-toolbar').hidden = items.length < 2;
    text('#project-count', shown.length === items.length ? plural(items.length, 'dossier') : `${shown.length} sur ${plural(items.length, 'dossier')}`);
    const grid = $('#projects-grid');
    grid.dataset.layout = ui.layout;
    if (!shown.length) {
      refresh(grid, [h('div', { class: 'empty-state' }, h('p', {}, items.length ? 'Aucun dossier ne correspond à cette recherche.' : 'Aucun dossier publié pour le moment.'),
        items.length > 0 && h('button', { class: 'chip', type: 'button', onclick: () => { ui.search = ui.project = ''; $('#project-search').value = ''; renderProjects(); } }, 'Réafficher tous les dossiers'))]);
      return;
    }
    refresh(grid, shown.map((record) => {
      const index = items.indexOf(record);
      const files = filesOf(record).length;
      return h('article', { class: 'project-card' }, artFor(record, index),
        h('div', { class: 'project-content' },
          h('div', { class: 'project-meta' }, h('span', { class: 'project-status' }, h('i'), record.status || 'Dossier'), draft(record) || h('span', { class: 'mono project-code' }, `DK—${String(index + 1).padStart(2, '0')}`)),
          h('h3', {}, h('a', { class: 'card-link', href: `#fiche/${record.id}` }, record.title)),
          h('p', { class: 'card-text' }, record.description),
          h('div', { class: 'project-foot' }, h('span', { class: 'project-link', 'aria-hidden': 'true' }, 'Ouvrir le dossier ', h('span', {}, '↗')), files > 0 && h('span', { class: 'mono file-count' }, plural(files, 'document')))));
    }));
  }

  /* ---------- Documents ---------- */
  function documentRow(file, showRecord = true) {
    const record = showRecord && data.records.find((item) => item.id === file.recordId);
    return h('article', { class: 'document-row', 'data-type': file.preview },
      h('div', { class: 'document-icon', 'aria-hidden': 'true' }, h('span', {}, file.extension.toUpperCase()), h('i')),
      h('div', { class: 'document-info' },
        h('h3', {}, file.title, ' ', draft(file)),
        h('p', {}, [CATEGORIES[file.category] || 'Document', size(file.sizeBytes), day(file.createdAt)].filter(Boolean).join(' · ')),
        record && h('a', { class: 'document-record', href: `#fiche/${record.id}` }, `${KINDS[record.section]} : ${record.title}`)),
      h('div', { class: 'document-actions' },
        file.preview !== 'none' && h('a', { class: 'document-view', href: `#document/${file.id}`, 'aria-label': `Consulter ${file.title}` }, 'Consulter'),
        h('a', { class: 'document-download', href: downloadUrl(file), download: online ? true : `${file.title}.${file.extension}`, 'aria-label': `Télécharger ${file.title}` }, '↓')));
  }
  function renderDocuments() {
    const files = data.documents;
    const categories = categoriesOf(files, 'category', CATEGORIES);
    if (!categories.some(([value]) => value === ui.docs)) ui.docs = '';
    chips($('#document-filters'), categories, ui.docs, (value) => { ui.docs = value; renderDocuments(); }, 'Filtrer les documents par type');
    $('#document-search-box').hidden = files.length < 5;
    const query = fold(ui.docSearch).trim();
    const shown = files.filter((file) => (!ui.docs || file.category === ui.docs) && (!query || fold(`${file.title} ${file.description} ${file.extension}`).includes(query)));
    $('#document-library').hidden = !files.length;
    refresh($('#public-documents'), shown.length ? shown.map((file) => documentRow(file)) : [empty('Aucun document ne correspond à ce choix.')]);
  }

  /* ---------- Fiche et visionneuse ---------- */
  const dialog = $('#fiche');
  const body = $('#fiche-body');
  const depth = () => history.state?.depth || 0;

  function neighbours(list, item) {
    const index = list.findIndex((entry) => entry.id === item.id);
    return [list[index - 1], list[index + 1]];
  }
  function openDialog({ kicker, title, content, route, list, item, actions = [], wide = false }) {
    text('#fiche-kicker', kicker);
    text('#fiche-title', title);
    fill($('#fiche-actions'), actions);
    fill(body, content);
    body.scrollTop = 0;
    dialog.classList.toggle('is-wide', wide);
    const [previous, next] = neighbours(list, item);
    for (const [id, target] of [['#fiche-prev', previous], ['#fiche-next', next]]) {
      const button = $(id);
      button.disabled = !target;
      button.onclick = target ? () => { history.replaceState(history.state, '', `#${route}/${target.id}`); showRoute(); } : null;
    }
    const position = list.findIndex((entry) => entry.id === item.id) + 1;
    $('#fiche-nav').hidden = list.length < 2;
    text('#fiche-position', `${position} / ${list.length}`);
    $('#fiche-back').hidden = depth() < 2;
    if (!dialog.open) { dialog.showModal(); document.documentElement.classList.add('is-locked'); }
  }
  function closeDialog() {
    if (depth() > 0) history.go(-depth());
    else { history.replaceState(null, '', location.pathname + location.search); showRoute(); }
  }
  function showRecord(record) {
    const files = filesOf(record);
    const list = record.section === 'skill' ? [record] : SECTIONS[record.section] ? data.records.filter((item) => SECTIONS[item.section]) : ofKind(record.section);
    const link = safeUrl(record.url);
    const facts = [['Thème', record.category], ['Organisation', record.organization], ['Lieu', record.location], ['Période', dates(record)], ['Statut', record.status]].filter(([, value]) => value);
    const gallery = files.filter((file) => file.preview === 'image');
    const others = files.filter((file) => file.preview !== 'image');
    openDialog({
      kicker: KINDS[record.section], title: record.title, route: 'fiche', list, item: record,
      content: [
        record.section === 'project' && artFor(record, ofKind('project').indexOf(record)),
        record.visibility === 'private' && h('p', { class: 'draft-note' }, 'Brouillon : visible uniquement par vous, dans cet aperçu.'),
        h('div', { class: 'fiche-columns' },
          h('div', { class: 'fiche-text' }, (record.description || 'Description à venir.').split(/\n+/).map((line) => h('p', { class: line.startsWith('•') ? 'fiche-bullet' : null }, line.replace(/^•\s*/, ''))),
            link && h('a', { class: 'button button-primary', href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Ouvrir le lien associé ', hidden('↗'))),
          facts.length > 0 && h('dl', { class: 'fiche-facts' }, facts.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))))),
        gallery.length > 0 && h('section', { class: 'fiche-files' }, h('h3', {}, 'Images'), h('div', { class: 'fiche-gallery' }, gallery.map((file) =>
          h('a', { href: `#document/${file.id}`, 'aria-label': `Agrandir ${file.title}` }, h('img', { src: file.publicUrl, alt: file.title, loading: 'lazy', decoding: 'async' }))))),
        others.length > 0 && h('section', { class: 'fiche-files' }, h('h3', {}, 'Documents du dossier'), others.map((file) => documentRow(file, false))),
        record.section === 'project' && !files.length && h('p', { class: 'fiche-empty' }, 'Aucun document n’est encore joint à ce dossier.')
      ].filter(Boolean)
    });
  }
  function viewerContent(file) {
    const button = () => h('a', { class: 'button button-primary', href: file.publicUrl, target: '_blank', rel: 'noopener' }, 'Ouvrir le document ', hidden('↗'));
    const loading = h('p', { class: 'viewer-state', role: 'status' }, 'Chargement du document…');
    const box = h('div', { class: 'viewer', 'data-kind': file.preview }, loading);
    const fail = (message) => fill(box, h('div', { class: 'viewer-state' }, h('p', {}, message), button()));
    if (file.preview === 'image') {
      const image = h('img', { alt: file.title, onload: () => loading.remove(), onerror: () => fail('Cette image n’a pas pu être chargée.') });
      const zoom = h('button', { type: 'button', class: 'viewer-zoom', 'aria-pressed': 'false', 'aria-label': 'Agrandir ou réduire l’image', onclick: () => zoom.setAttribute('aria-pressed', String(box.classList.toggle('is-zoomed'))) }, image);
      image.src = file.publicUrl;
      box.append(zoom);
    } else if (file.preview === 'pdf') {
      // Les navigateurs mobiles n'affichent pas (ou qu'en partie) un PDF intégré à une page.
      if (navigator.pdfViewerEnabled === false || matchMedia('(max-width: 740px)').matches) fail('Sur ce type d’écran, le PDF s’ouvre dans le lecteur de votre appareil.');
      else box.append(h('iframe', { src: file.publicUrl, title: file.title, onload: () => loading.remove() }));
    } else if (file.preview === 'text') {
      fetch(online ? `${file.publicUrl}?texte` : file.publicUrl, { cache: 'no-store' })
        .then((response) => { if (!response.ok || (!online && file.extension !== 'txt')) throw new Error(); return response.text(); })
        .then((content) => fill(box, file.extension !== 'txt' && h('p', { class: 'viewer-note' }, 'Aperçu du texte seul. Téléchargez le fichier pour la mise en page d’origine.'), h('div', { class: 'viewer-text' }, content.trim() || 'Ce document ne contient pas de texte lisible.')))
        .catch(() => fail('L’aperçu de ce document n’est pas disponible.'));
    } else fail('Ce format se consulte après téléchargement.');
    return box;
  }
  function showDocument(file) {
    const list = file.id === 'cv' ? [file] : data.documents.filter((item) => item.preview !== 'none');
    openDialog({
      kicker: file.id === 'cv' ? 'Curriculum vitæ' : CATEGORIES[file.category] || 'Document', title: file.title, route: 'document', list, item: file, wide: true,
      actions: [h('a', { class: 'document-view', href: file.publicUrl, target: '_blank', rel: 'noopener' }, 'Nouvel onglet'),
        h('a', { class: 'document-download', href: file.id === 'cv' ? cvUrl(true) : downloadUrl(file), download: true, 'aria-label': `Télécharger ${file.title}` }, '↓')],
      content: [viewerContent(file), file.description && h('p', { class: 'viewer-description' }, file.description)].filter(Boolean)
    });
  }
  function showRoute() {
    const match = location.hash.match(/^#(fiche|document)\/([\w-]+)$/);
    if (match && data) {
      if (match[1] === 'fiche') { const record = data.records.find((item) => item.id === match[2]); if (record) return showRecord(record); }
      else if (match[2] === 'cv') return showDocument({ id: 'cv', title: `CV — ${data.profile.full_name}`, preview: cvUrl().endsWith('.html') ? 'none' : 'pdf', publicUrl: cvUrl() });
      else { const file = data.documents.find((item) => item.id === match[2]); if (file) return showDocument(file); }
    }
    if (dialog.open) { dialog.close(); fill(body); document.documentElement.classList.remove('is-locked'); }
  }
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#fiche/"], a[href^="#document/"]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    history.pushState({ depth: depth() + 1 }, '', link.getAttribute('href'));
    showRoute();
  });
  addEventListener('popstate', showRoute);
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); closeDialog(); });
  dialog.addEventListener('click', (event) => { if (event.target === dialog) closeDialog(); });
  dialog.addEventListener('keydown', (event) => {
    if (event.target.closest('input, textarea, select')) return;
    if (event.key === 'ArrowLeft') $('#fiche-prev').click();
    if (event.key === 'ArrowRight') $('#fiche-next').click();
  });
  $('#fiche-close').addEventListener('click', closeDialog);
  $('#fiche-back').addEventListener('click', () => history.back());

  /* ---------- Identité ---------- */
  function renderProfile() {
    const { profile } = data;
    const name = profile.full_name;
    text('#profile-name', `${name}.`);
    text('#profile-tagline', profile.tagline);
    text('#profile-role', profile.role.charAt(0).toLocaleLowerCase('fr') + profile.role.slice(1));
    text('#profile-specialization', `${profile.specialization.charAt(0).toLocaleLowerCase('fr')}${profile.specialization.slice(1)}.`);
    text('#profile-about', profile.about);
    text('#profile-conviction', profile.conviction);
    text('#wordmark-name', name.toLocaleUpperCase('fr'));
    ['#signature-name', '#footer-name', '#cv-card-name'].forEach((selector) => text(selector, name));
    ['#signature-role', '#cv-card-role'].forEach((selector) => text(selector, profile.role));
    document.title = `${name} — Portfolio`;
    $$('[data-cv-download]').forEach((link) => { link.href = cvUrl(true); link.toggleAttribute('download', !link.href.endsWith('.html')); });
    $('#cv-online').href = online ? '/cv' : 'cv-dao-koboyanda-esaie.html';
    $('#cv-view').hidden = cvUrl().endsWith('.html');

    const links = [['LinkedIn', safeUrl(profile.linkedin_url)], ['GitHub', safeUrl(profile.github_url)], ['ResearchGate', safeUrl(profile.researchgate_url)], ['Site web', safeUrl(profile.website_url)]].filter(([label, url]) => url && (label === 'Site web' || new URL(url).pathname !== '/'));
    $$('[data-network]').forEach((icon) => { const url = safeUrl(profile[icon.dataset.network]); icon.hidden = !url; if (url) icon.href = url; });
    const contacts = [profile.email && h('a', { href: `mailto:${profile.email}` }, profile.email), profile.phone && h('a', { href: `tel:${profile.phone.replace(/[^\d+]/g, '')}` }, profile.phone),
      ...links.map(([label, url]) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, `${label} ↗`))].filter(Boolean);
    $('#profile-contacts').hidden = !contacts.length;
    fill($('#profile-contacts'), contacts);

    const skills = ofKind('skill');
    const areas = [...new Set(skills.map((skill) => skill.category || skill.title))];
    $('#about-stats').hidden = !areas.length;
    fill($('#about-stats'), areas.slice(0, 3).map((area, index) => h('div', {}, h('span', { class: 'stat-number' }, String(index + 1).padStart(2, '0')), h('span', { class: 'stat-label' }, area))));
    const focus = profile.specialization.split(/\s*(?:,|\bet\b|&)\s*/i).filter(Boolean).slice(0, 2);
    fill($('.hero-meta'), focus.flatMap((label, index) => [index > 0 && h('span', { class: 'meta-divider', 'aria-hidden': 'true' }), h('span', {}, label)]));
  }

  /** Les rubriques vides sont masquées : la numérotation suit celles qui restent. */
  function renumber() {
    $$('main .section:not([hidden]) .section-kicker').forEach((kicker, index) => { kicker.textContent = kicker.textContent.replace(/^\d+/, String(index + 1).padStart(2, '0')); });
  }
  function render() {
    renderProfile(); renderContributions(); renderSkills(); renderPathway(); renderProjects(); renderDocuments();
    renumber();
    document.body.classList.remove('is-loading');
    showRoute();
  }

  /* ---------- Session : accès au Dashboard ---------- */
  let csrfToken = '';
  async function showSession() {
    const access = $$('[data-admin-access]');
    const section = $('#connexion');
    const session = online && await fetch('/api/auth/session', { credentials: 'same-origin', cache: 'no-store' }).then((response) => response.json()).catch(() => null);
    // Hébergement statique : pas de serveur ici, la connexion se fait sur le site complet s'il est renseigné.
    const remote = session ? null : safeUrl($('meta[name="portfolio-dashboard"]')?.content);
    const available = Boolean(session || remote);
    const appears = section.hidden && available;
    section.hidden = !available;
    access.forEach((link) => { link.hidden = !available; });
    if (!available) return;
    const reveal = () => { renumber(); if (location.hash === '#connexion') section.scrollIntoView(); };
    $('#access-remote').hidden = !remote;
    if (remote) {
      $('#access-form').hidden = true;
      $('#access-remote-link').href = new URL('/#connexion', remote).href;
      $('.header-cta').href = '#connexion';
      fill($('.header-cta'), 'Connexion ', hidden('↗'));
      if (appears) reveal();
      return;
    }
    const signedIn = Boolean(session.authenticated);
    csrfToken = session.csrfToken || '';
    document.body.classList.toggle('is-admin', signedIn);
    $('#access-form').hidden = signedIn;
    $('#access-session').hidden = !signedIn;
    text('#access-email', session.email || '');
    const label = signedIn ? 'Dashboard' : 'Connexion';
    access.forEach((link) => {
      link.href = signedIn ? '/admin' : '#connexion';
      if (link.dataset.tooltip) { link.dataset.tooltip = label; link.setAttribute('aria-label', label); } else link.textContent = label;
    });
    const cta = $('.header-cta');
    cta.href = signedIn ? '/admin' : '#connexion';
    fill(cta, signedIn ? 'Retour au Dashboard ' : 'Connexion ', hidden('↗'));
    if (appears) reveal();
  }
  async function post(url, body) {
    let response;
    try { response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken }, body: JSON.stringify(body || {}) }); }
    catch { throw new Error('Serveur injoignable. Vérifiez votre connexion, puis réessayez.'); }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'La connexion a échoué. Réessayez dans un instant.');
    return result;
  }
  $('#access-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = $('#access-submit');
    text('#access-message', '');
    button.disabled = true; button.textContent = 'Connexion…';
    try { await post('/api/auth/login', Object.fromEntries(new FormData(form))); location.assign('/admin'); }
    catch (error) {
      text('#access-message', error.message);
      button.disabled = false; button.textContent = 'Se connecter';
      form.elements.password.select();
    }
  });
  $('#access-reveal').addEventListener('click', (event) => {
    const field = $('#access-form').elements.password;
    const visible = field.type === 'password';
    field.type = visible ? 'text' : 'password';
    event.currentTarget.setAttribute('aria-pressed', String(visible));
    event.currentTarget.textContent = visible ? 'Masquer' : 'Afficher';
  });
  $('#access-logout').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await post('/api/auth/logout'); await showSession(); } catch { location.reload(); }
    button.disabled = false;
  });

  /* ---------- Chargement : API, sinon contenu exporté (hébergement statique) ---------- */
  async function fromServer() {
    if (location.protocol === 'file:') return null;
    const response = await fetch(previewMode ? '/api/admin/preview' : '/api/public/site', { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
    if (previewMode && response.status === 401) { location.replace('/login'); return new Promise(() => {}); }
    if (!response.ok || !(response.headers.get('content-type') || '').includes('json')) return null;
    return response.json();
  }
  function fromExport() {
    return new Promise((resolve) => {
      const script = h('script', { src: 'content/site.js', onload: () => resolve(globalThis.PORTFOLIO_CONTENU || null), onerror: () => resolve(null) });
      document.head.append(script);
    });
  }
  async function load() {
    const live = await fromServer().catch(() => null);
    if (live) online = true;
    else if (online) return; // Coupure passagère : on garde le contenu déjà affiché.
    const result = live || await fromExport();
    if (!result?.profile) {
      document.body.classList.remove('is-loading');
      $$('[data-loading]').forEach((node) => fill(node, empty('Le contenu n’a pas pu être chargé. Vérifiez votre connexion, puis réessayez.'), h('button', { class: 'chip', type: 'button', onclick: () => location.reload() }, 'Réessayer')));
      return;
    }
    const next = JSON.stringify(result);
    if (next !== snapshot) { snapshot = next; data = result; render(); }
    showSession();
  }
  if (previewMode) $('#preview-bar').hidden = false;

  $('#contribution-more').addEventListener('click', () => { ui.all = true; renderContributions(); $$('.contribution-card .card-link')[6]?.focus(); });
  const rail = $('#contribution-grid');
  const slide = (direction) => { const card = $('.contribution-card', rail); rail.scrollBy({ left: direction * (card.offsetWidth + 14), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  $('#contribution-prev').addEventListener('click', () => slide(-1));
  $('#contribution-next').addEventListener('click', () => slide(1));
  rail.addEventListener('scroll', () => requestAnimationFrame(updateRail), { passive: true });
  addEventListener('resize', () => data && updateRail());
  $('#project-search').addEventListener('input', (event) => { ui.search = event.target.value; renderProjects(); });
  $('#document-search').addEventListener('input', (event) => { ui.docSearch = event.target.value; renderDocuments(); });
  $('#project-sort').addEventListener('change', (event) => { ui.sort = event.target.value; renderProjects(); });
  $$('[data-layout-choice]').forEach((button) => button.addEventListener('click', () => {
    ui.layout = button.dataset.layoutChoice;
    $$('[data-layout-choice]').forEach((other) => other.setAttribute('aria-pressed', String(other === button)));
    renderProjects();
  }));
  // Une modification faite dans le Dashboard apparaît en revenant sur cet onglet, sans recharger.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && data) load(); });
  addEventListener('pageshow', (event) => { if (event.persisted) load(); });
  load();
})();
