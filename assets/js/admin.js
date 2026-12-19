(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const state = { csrf: '', site: null, importId: null, toastTimer: 0, tab: '', query: '', profileDirty: false };
  const sectionLabels = { education:'Formation', experience:'Expérience', skill:'Compétence', project:'Dossier', contribution:'Contribution', certification:'Certification', language:'Langue', publication:'Publication', achievement:'Réalisation' };
  const categoryLabels = { cv_original:'CV original (privé)', certificate:'Attestation / certificat', diploma:'Diplôme', report:'Rapport', publication:'Publication', project_image:'Image de dossier', other:'Document professionnel' };

  function showMessage(message, isError = false) {
    const toast = $('#global-message');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.toggle('error', isError);
    toast.classList.add('visible');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 4200);
  }
  async function request(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    if (options.method && !['GET','HEAD'].includes(options.method.toUpperCase())) headers.set('X-CSRF-Token', state.csrf);
    let response;
    try { response = await fetch(url, { credentials:'same-origin', cache:'no-store', ...options, headers }); }
    catch { throw new Error('Serveur injoignable. Vérifiez la connexion puis réessayez.'); }
    let body = null;
    const type = response.headers.get('content-type') || '';
    if (type.includes('application/json')) body = await response.json();
    if (!response.ok) {
      if (response.status === 401 && body?.code === 'unauthorized' && document.body.classList.contains('dashboard-page')) window.location.replace('/login');
      throw new Error(body?.error || `La requête a échoué (${response.status}).`);
    }
    return body;
  }
  function fillForm(form, values) {
    Object.entries(values).forEach(([key, value]) => {
      const field = form.elements.namedItem(key);
      if (!field) return;
      if (field.type === 'checkbox') field.checked = Boolean(value);
      else field.value = value ?? '';
    });
  }
  function recordValue(record, key) {
    const snake = key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
    return record[key] ?? record[snake] ?? '';
  }
  function setText(node, value) { node.textContent = value ?? ''; }
  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function actionButton(label, action, className = '') {
    const button = element('button', `small-action ${className}`, label);
    button.type = 'button';
    button.dataset.action = action;
    return button;
  }

  function updateMetrics(site) {
    const records = site.records || [];
    const documents = site.documents || [];
    const publicCount = records.filter((row) => row.visibility === 'public').length + documents.filter((row) => row.visibility === 'public').length;
    setText($('#metric-records'), records.length);
    setText($('#metric-documents'), documents.length);
    setText($('#metric-public'), publicCount);
    const template = site.profile.cv_template === 'compact' ? 'Compact' : 'Classique';
    setText($('#metric-template'), template);
  }
  function renderRecordChoices(records) {
    const select = $('#document-record');
    if (!select) return;
    const selected = select.value;
    select.replaceChildren(new Option('Aucune rubrique associée', ''));
    records.forEach((row) => select.add(new Option(`${sectionLabels[recordValue(row,'section')] || 'Rubrique'} — ${recordValue(row,'title')}`, row.id)));
    select.value = selected;
  }
  function renderRecords(allRecords) {
    const list = $('#records-list');
    if (!list) return;
    const sections = Object.keys(sectionLabels).filter((section) => allRecords.some((row) => row.section === section));
    if (!sections.includes(state.tab)) state.tab = '';
    $('#record-tabs').replaceChildren(...['',...sections].map((section) => {
      const tab = element('button','record-tab',section ? `${sectionLabels[section]} (${allRecords.filter((row) => row.section === section).length})` : 'Tout');
      tab.type = 'button'; tab.dataset.section = section; tab.setAttribute('aria-pressed',String(section === state.tab));
      return tab;
    }));
    const query = state.query.trim().toLocaleLowerCase('fr');
    const records = allRecords.filter((row) => (!state.tab || row.section === state.tab) && (!query || `${row.title} ${row.category} ${row.organization} ${row.description}`.toLocaleLowerCase('fr').includes(query)));
    const drafts = records.filter((row) => row.visibility !== 'public');
    const bulk = $('#publish-drafts');
    bulk.hidden = !drafts.length;
    bulk.dataset.ids = drafts.map((row) => row.id).join(',');
    bulk.textContent = drafts.length > 1 ? `Publier les ${drafts.length} brouillons affichés` : 'Publier le brouillon affiché';
    list.replaceChildren();
    if (!records.length) { list.append(element('p','muted',allRecords.length ? 'Aucun élément ne correspond.' : 'Aucun élément enregistré.')); return; }
    records.forEach((record) => {
      const item = element('article','managed-item');
      const main = element('div','managed-item-main');
      main.append(element('h3','',recordValue(record,'title')));
      const meta = element('div','managed-meta');
      meta.append(element('span','badge',sectionLabels[recordValue(record,'section')] || 'Élément'));
      const dates = [recordValue(record,'startDate'),recordValue(record,'endDate')].filter(Boolean).join(' — ');
      if (record.category) meta.append(element('span','',record.category));
      const org = recordValue(record,'organization');
      if (org) meta.append(element('span','',org));
      if (dates) meta.append(element('span','',dates));
      const visibility = element('span',`badge ${recordValue(record,'visibility')}` ,recordValue(record,'visibility') === 'public' ? 'Public' : 'Privé');
      meta.append(visibility);
      if (recordValue(record,'description')) meta.append(element('span','',recordValue(record,'description').slice(0,120)));
      main.append(meta);
      const actions = element('div','item-actions');
      if (state.tab && !query) {
        const up = actionButton('↑','up-record'); up.setAttribute('aria-label','Monter'); up.disabled = record === records[0];
        const down = actionButton('↓','down-record'); down.setAttribute('aria-label','Descendre'); down.disabled = record === records.at(-1);
        actions.append(up,down);
      }
      actions.append(actionButton('Modifier','edit-record'),actionButton(recordValue(record,'visibility') === 'public' ? 'Rendre privé' : 'Publier','toggle-record'));
      actions.lastChild.dataset.visibility = recordValue(record,'visibility') === 'public' ? 'private' : 'public';
      actions.append(actionButton('Supprimer','delete-record','danger'));
      item.dataset.id = record.id;
      item.append(main,actions);
      list.append(item);
    });
  }
  function renderDocuments(documents, records) {
    const list = $('#documents-list');
    if (!list) return;
    list.replaceChildren();
    renderRecordChoices(records);
    if (!documents.length) { list.append(element('p','muted','Aucun document enregistré.')); return; }
    documents.forEach((doc) => {
      const item = element('article','managed-item document-item');
      item.dataset.id = doc.id;
      const main = element('div','managed-item-main');
      main.append(element('h3','',doc.title || doc.originalName));
      const meta = element('div','managed-meta');
      meta.append(element('span','badge',categoryLabels[doc.category] || 'Document'));
      meta.append(element('span','',doc.originalName));
      meta.append(element('span',`badge ${doc.visibility}`,doc.visibility === 'public' ? 'Public' : 'Privé'));
      meta.append(element('span','',`${(doc.sizeBytes / 1024 / 1024).toFixed(2)} Mo`));
      if (doc.description) meta.append(element('span','',doc.description));
      main.append(meta);
      const actions = element('div','item-actions');
      if (doc.preview !== 'none') {
        const view = element('a','small-action','Ouvrir');
        view.href = doc.preview === 'text' && !doc.originalName.endsWith('.txt') ? `${doc.publicUrl}?texte` : doc.publicUrl; view.target = '_blank'; view.rel = 'noopener';
        actions.append(view);
      }
      const download = element('a','small-action','Télécharger');
      download.href = `/api/admin/documents/${encodeURIComponent(doc.id)}/download`;
      download.setAttribute('download','');
      actions.append(download,actionButton('Modifier','edit-document'));
      if (doc.category !== 'cv_original') {
        const visibilityButton = actionButton(doc.visibility === 'public' ? 'Rendre privé' : 'Publier','toggle-document');
        visibilityButton.dataset.visibility = doc.visibility === 'public' ? 'private' : 'public';
        actions.append(visibilityButton);
      }
      actions.append(actionButton('Remplacer','replace-document'));
      actions.append(actionButton('Supprimer','delete-document','danger'));
      item.append(main,actions);
      list.append(item);
    });
  }
  function renderImportHistory(imports) {
    const list = $('#imports-list');
    if (!list) return;
    list.replaceChildren();
    imports.forEach((item) => {
      const row = element('div','import-history-item');
      row.append(element('span','',`${item.originalName} · ${item.status === 'applied' ? 'intégré' : 'en attente de validation'} · ${new Date(item.createdAt).toLocaleDateString('fr-FR')}`));
      if (item.status === 'review') {
        const resume = actionButton('Reprendre la vérification','resume-import');
        resume.dataset.importId = item.id;
        row.append(resume);
      }
      list.append(row);
    });
  }
  function showImportReview(result, importId, note = '') {
    state.importId = importId;
    const current = state.site.profile;
    const fields = [['fullName','Nom complet',current.full_name],['email','E-mail de contact',current.email],['phone','Téléphone',current.phone]];
    const check = (checked,label) => { const box = document.createElement('input'); box.type = 'checkbox'; box.checked = checked; box.setAttribute('aria-label',label); return box; };
    const changed = fields.filter(([key,,now]) => result.suggestions.profile[key] && result.suggestions.profile[key] !== now);
    $('#import-profile').replaceChildren(...(changed.length ? changed.map(([key,label,now]) => {
      const row = element('div','import-row'); row.dataset.key = key;
      const input = document.createElement('input'); input.value = result.suggestions.profile[key]; input.setAttribute('aria-label',label);
      row.append(check(!now,`Remplacer : ${label}`),element('span','',label),input);
      return row;
    }) : [element('p','hint','Aucune différence avec votre profil actuel.')]));
    const known = new Set(state.site.records.map((row) => `${row.section}|${row.title.toLowerCase()}`));
    $('#import-records').replaceChildren(...(result.suggestions.records.length ? result.suggestions.records.map((record) => {
      const exists = known.has(`${record.section}|${record.title.toLowerCase()}`);
      const entry = element('div','import-entry'); entry.dataset.url = record.url || '';
      const field = (name,label,tag = 'input') => { const node = document.createElement(tag); node.name = name; node.value = record[name] || ''; node.placeholder = label; node.setAttribute('aria-label',label); return node; };
      const section = document.createElement('select'); section.name = 'section'; section.setAttribute('aria-label','Rubrique');
      Object.entries(sectionLabels).forEach(([value,label]) => section.add(new Option(label,value)));
      section.value = record.section;
      const description = field('description','Description','textarea'); description.rows = record.description ? 3 : 1;
      const more = element('div','import-more');
      more.append(field('category','Thème ou catégorie'),field('organization','Organisation'),field('location','Lieu'),field('startDate','Début'),field('endDate','Fin'),field('status','Statut ou niveau'),description);
      const details = element('details'); details.append(element('summary','',[record.category,record.organization,[record.startDate,record.endDate].filter(Boolean).join(' — '),record.status].filter(Boolean).join(' · ') || 'Compléter les détails'),more);
      entry.append(check(!exists,`Intégrer ${record.title}`),section,field('title','Titre'),details);
      if (exists) entry.append(element('p','hint','Déjà présent dans votre contenu.'));
      return entry;
    }) : [element('p','hint','Aucune rubrique reconnue. Utilisez le formulaire « Contenu & dossiers » pour les saisir.')]));
    $('#import-publish').checked = false;
    $('#extracted-text').textContent = result.extractedText || 'Aucun texte extrait.';
    $('#import-note').textContent = note || 'Vérifiez chaque proposition avant de l’intégrer au portfolio.';
    $('#import-review').hidden = false;
    $('#import-review').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
  }
  function renderSite(site) {
    state.site = site;
    const profile = site.profile;
    if ($('#profile-form') && !state.profileDirty) fillForm($('#profile-form'), {
      fullName:profile.full_name, role:profile.role, specialization:profile.specialization, tagline:profile.tagline,
      about:profile.about, conviction:profile.conviction, email:profile.email, phone:profile.phone,
      contactPublic:profile.contact_public, cvTemplate:profile.cv_template, linkedinUrl:profile.linkedin_url, githubUrl:profile.github_url, researchgateUrl:profile.researchgate_url, websiteUrl:profile.website_url
    });
    $('#admin-email') && setText($('#admin-email'), document.body.dataset.adminEmail || 'Session administrateur');
    updateMetrics(site);
    renderRecords(site.records || []);
    renderDocuments(site.documents || [], site.records || []);
    renderImportHistory(site.imports || []);
  }
  async function refreshSite() { renderSite(await request('/api/admin/site')); }

  const loginForm = $('#login-form');
  if (loginForm) {
    fetch('/api/auth/session',{credentials:'same-origin',cache:'no-store'}).then((response) => {
      return response.json().then((session) => { if (session.authenticated) window.location.replace('/admin'); });
    }).catch(() => {});
    loginForm.addEventListener('submit',async (event) => {
      event.preventDefault();
      const message = $('#login-message');
      setText(message,'');
      const values = Object.fromEntries(new FormData(loginForm));
      const button = $('button[type="submit"]',loginForm);
      button.disabled = true;
      try {
        const result = await request('/api/auth/login',{method:'POST',body:JSON.stringify(values)});
        state.csrf = result.csrfToken;
        window.location.assign('/admin');
      } catch (error) { setText(message,error.message); }
      finally { button.disabled = false; }
    });
  }

  if (document.body.classList.contains('dashboard-page')) {
    (async () => {
      try {
        const session = await request('/api/auth/session');
        if (!session.authenticated) { window.location.replace('/login'); return; }
        state.csrf = session.csrfToken;
        document.body.dataset.adminEmail = session.email;
        await refreshSite();
      } catch (error) {
        if (error.message) showMessage(error.message,true);
      }
    })();

    $('#logout-button')?.addEventListener('click',async () => {
      try { await request('/api/auth/logout',{method:'POST'}); window.location.replace('/login'); }
      catch (error) { showMessage(error.message,true); }
    });
    $('#profile-form')?.addEventListener('input',() => { state.profileDirty = true; });
    $('#profile-form')?.addEventListener('submit',async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      try {
        const values = Object.fromEntries(new FormData(form));
        values.contactPublic = form.elements.contactPublic.checked;
        await request('/api/admin/profile',{method:'PUT',body:JSON.stringify(values)});
        state.profileDirty = false;
        await refreshSite();
        showMessage('Profil et CV enregistrés.');
      } catch (error) { showMessage(error.message,true); }
    });
    $('#password-form')?.addEventListener('submit',async (event)=>{
      event.preventDefault();
      const form=event.currentTarget;
      const values=Object.fromEntries(new FormData(form));
      try{
        const result=await request('/api/admin/password',{method:'PUT',body:JSON.stringify(values)});
        form.reset();
        showMessage(result.message||'Mot de passe modifié.');
      }catch(error){showMessage(error.message,true);}
    });
    const checkSize = (file) => { if (file && file.size > 22 * 1024 * 1024) throw new Error('Ce fichier dépasse 22 Mo.'); };
    const recordForm = $('#record-form');
    const updateCategories = () => {
      const section = recordForm.elements.section.value;
      const names = new Set((state.site?.records || []).filter((row) => row.section === section && row.category).map((row) => row.category));
      $('#category-list').replaceChildren(...[...names].map((name) => new Option(name, name)));
    };
    recordForm?.elements.section.addEventListener('change',updateCategories);
    $('#record-search')?.addEventListener('input',(event) => { state.query = event.target.value; renderRecords(state.site.records); });
    $('#record-tabs')?.addEventListener('click',(event) => {
      const tab = event.target.closest('button');
      if (!tab) return;
      state.tab = tab.dataset.section;
      if (state.tab && !recordForm.elements.id.value) { recordForm.elements.section.value = state.tab; updateCategories(); }
      renderRecords(state.site.records);
      $(`#record-tabs [data-section="${state.tab}"]`)?.focus();
    });
    const links = $$('.admin-nav a');
    const watcher = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) links.forEach((link) => link.classList.toggle('active',link.getAttribute('href') === `#${entry.target.id}`));
    }),{ rootMargin:'-30% 0px -65% 0px' });
    links.forEach((link) => watcher.observe($(link.getAttribute('href'))));
    window.addEventListener('beforeunload',(event) => { if (state.profileDirty) event.preventDefault(); });
    const resetRecordForm = () => {
      recordForm.reset();
      recordForm.elements.id.value = '';
      if (state.tab) recordForm.elements.section.value = state.tab;
      updateCategories();
      $('#record-submit').textContent = 'Ajouter l’élément';
      $('#record-cancel').hidden = true;
    };
    $('#record-cancel')?.addEventListener('click',resetRecordForm);
    recordForm?.addEventListener('submit',async (event) => {
      event.preventDefault();
      try {
        const values = Object.fromEntries(new FormData(recordForm));
        const id = values.id;
        delete values.id;
        if (!id) values.sortOrder = 1 + Math.max(0, ...state.site.records.filter((row) => row.section === values.section).map((row) => row.sort_order));
        await request(id ? `/api/admin/records/${encodeURIComponent(id)}` : '/api/admin/records',{method:id?'PUT':'POST',body:JSON.stringify(values)});
        resetRecordForm();
        await refreshSite();
        showMessage(id ? 'Élément modifié.' : 'Élément ajouté.');
      } catch (error) { showMessage(error.message,true); }
    });
    $('#publish-drafts')?.addEventListener('click',async (event) => {
      const button = event.currentTarget;
      const drafts = button.dataset.ids.split(',').map((id) => state.site.records.find((row) => row.id === id)).filter(Boolean);
      const unfinished = drafts.filter((row) => /\[[^\]]+\]/.test(`${row.title} ${row.description}`));
      if (unfinished.length) { showMessage(`À compléter avant de publier, un texte entre crochets est resté dans : ${unfinished.map((row) => `« ${row.title} »`).join(', ')}.`,true); return; }
      if (!drafts.length || !window.confirm(`Rendre ${drafts.length > 1 ? `ces ${drafts.length} éléments publics` : 'cet élément public'} ?`)) return;
      button.disabled = true;
      try {
        for (const row of drafts) await request(`/api/admin/records/${encodeURIComponent(row.id)}`,{method:'PUT',body:JSON.stringify({visibility:'public'})});
        showMessage(drafts.length > 1 ? `${drafts.length} éléments publiés.` : 'Élément publié.');
      } catch (error) { showMessage(error.message,true); }
      await refreshSite().catch(() => {});
      button.disabled = false;
    });
    $('#records-list')?.addEventListener('click',async (event) => {
      const button = event.target.closest('[data-action]');
      const item = button?.closest('[data-id]');
      if (!button || !item) return;
      const record = state.site.records.find((entry) => entry.id === item.dataset.id);
      if (!record) return;
      try {
        if (button.dataset.action === 'edit-record') {
          fillForm(recordForm,{id:record.id,section:recordValue(record,'section'),title:recordValue(record,'title'),category:recordValue(record,'category'),organization:recordValue(record,'organization'),location:recordValue(record,'location'),startDate:recordValue(record,'startDate'),endDate:recordValue(record,'endDate'),description:recordValue(record,'description'),url:recordValue(record,'url'),status:recordValue(record,'status'),visibility:recordValue(record,'visibility')});
          updateCategories();
          $('#record-submit').textContent='Enregistrer les modifications';
          $('#record-cancel').hidden=false;
          recordForm.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});
          recordForm.elements.title.focus();
        } else if (button.dataset.action === 'up-record' || button.dataset.action === 'down-record') {
          const ids = state.site.records.filter((row) => row.section === record.section).map((row) => row.id);
          const from = ids.indexOf(record.id); const to = from + (button.dataset.action === 'up-record' ? -1 : 1);
          if (to < 0 || to >= ids.length) return;
          [ids[from], ids[to]] = [ids[to], ids[from]];
          await request('/api/admin/records/order',{method:'PUT',body:JSON.stringify({ids})});
          await refreshSite(); $(`[data-id="${record.id}"] [data-action="${button.dataset.action}"]`)?.focus();
        } else if (button.dataset.action === 'toggle-record') {
          await request(`/api/admin/records/${encodeURIComponent(record.id)}`,{method:'PUT',body:JSON.stringify({visibility:button.dataset.visibility})});
          await refreshSite(); showMessage('Visibilité mise à jour.');
        } else if (button.dataset.action === 'delete-record') {
          if (!window.confirm(`Supprimer « ${recordValue(record,'title')} » ?`)) return;
          await request(`/api/admin/records/${encodeURIComponent(record.id)}`,{method:'DELETE'});
          await refreshSite(); showMessage('Élément supprimé.');
        }
      } catch (error) { showMessage(error.message,true); }
    });

    $('#document-form')?.addEventListener('submit',async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = $('button[type="submit"]',form);
      try {
        checkSize(form.elements.file.files[0]);
        button.disabled = true; button.textContent = 'Envoi en cours…';
        const response = await request('/api/admin/documents',{method:'POST',body:new FormData(form)});
        form.reset();
        await refreshSite();
        showMessage(`Document « ${response.document.title} » enregistré.`);
      } catch (error) { showMessage(error.message,true); }
      finally { button.disabled = false; button.textContent = 'Ajouter le document'; }
    });
    $('#documents-list')?.addEventListener('click',async (event) => {
      const button = event.target.closest('[data-action]');
      const item = button?.closest('[data-id]');
      if (!button || !item) return;
      const doc = state.site.documents.find((entry) => entry.id === item.dataset.id);
      if (!doc) return;
      try {
        if (button.dataset.action === 'toggle-document') {
          await request(`/api/admin/documents/${encodeURIComponent(doc.id)}`,{method:'PUT',body:JSON.stringify({visibility:button.dataset.visibility})});
          await refreshSite(); showMessage('Visibilité du document mise à jour.');
        } else if (button.dataset.action === 'edit-document') {
          const existing = $('.document-edit-form',item);
          if (existing) { existing.remove(); return; }
          const form = element('form','document-edit-form form-grid');
          const title = element('label'); title.append(document.createTextNode('Nom affiché'));
          const titleInput = document.createElement('input'); titleInput.name='title'; titleInput.value=doc.title; titleInput.maxLength=180; title.append(titleInput);
          const categoryLabel = element('label'); categoryLabel.append(document.createTextNode('Catégorie'));
          const categorySelect = document.createElement('select'); categorySelect.name='category';
          if(doc.category==='cv_original')categorySelect.add(new Option(categoryLabels.cv_original,'cv_original'));
          Object.entries(categoryLabels).filter(([key])=>key!=='cv_original').forEach(([key,value])=>categorySelect.add(new Option(value,key)));
          categorySelect.value=doc.category; categoryLabel.append(categorySelect);
          const visibilityLabel=element('label'); visibilityLabel.append(document.createTextNode('Visibilité'));
          const visibilitySelect=document.createElement('select'); visibilitySelect.name='visibility'; visibilitySelect.add(new Option('Privé','private')); visibilitySelect.add(new Option('Public','public')); visibilitySelect.value=doc.visibility; visibilityLabel.append(visibilitySelect);
          const relationLabel=element('label'); relationLabel.append(document.createTextNode('Dossier associé'));
          const relation=document.createElement('select'); relation.name='recordId'; relation.add(new Option('Aucune rubrique associée',''));
          (state.site.records||[]).forEach((row)=>relation.add(new Option(`${sectionLabels[recordValue(row,'section')] || 'Rubrique'} — ${recordValue(row,'title')}`,row.id)));
          relation.value=doc.recordId||''; relationLabel.append(relation);
          const descriptionLabel=element('label','span-two'); descriptionLabel.append(document.createTextNode('Description'));
          const description=document.createElement('textarea'); description.name='description'; description.rows=2; description.maxLength=2000; description.value=doc.description||''; descriptionLabel.append(description);
          const save=element('button','button primary-button span-two','Enregistrer les détails'); save.type='submit';
          form.append(title,categoryLabel,visibilityLabel,relationLabel,descriptionLabel,save);
          item.append(form);
          form.addEventListener('submit',async (submitEvent)=>{
            submitEvent.preventDefault();
            try { const values=Object.fromEntries(new FormData(form)); await request(`/api/admin/documents/${encodeURIComponent(doc.id)}`,{method:'PUT',body:JSON.stringify(values)}); await refreshSite(); showMessage('Détails du document mis à jour.'); }
            catch (error) { showMessage(error.message,true); }
          });
        } else if (button.dataset.action === 'replace-document') {
          const input=document.createElement('input'); input.type='file'; input.accept='.pdf,.doc,.docx,.odt,.pptx,.xlsx,.txt,.jpg,.jpeg,.png,.webp,.gif'; input.hidden=true; item.append(input);
          input.addEventListener('change',async()=>{ if(!input.files[0])return; const data=new FormData(); data.append('file',input.files[0]); try { checkSize(input.files[0]); await request(`/api/admin/documents/${encodeURIComponent(doc.id)}/file`,{method:'PUT',body:data}); await refreshSite(); showMessage('Fichier remplacé.'); } catch(error){showMessage(error.message,true);} });
          input.click();
        } else if (button.dataset.action === 'delete-document') {
          if (!window.confirm(`Supprimer le document « ${doc.title} » ?`)) return;
          await request(`/api/admin/documents/${encodeURIComponent(doc.id)}`,{method:'DELETE'});
          await refreshSite(); showMessage('Document supprimé.');
        }
      } catch (error) { showMessage(error.message,true); }
    });

    $('#import-form')?.addEventListener('submit',async (event) => {
      event.preventDefault();
      const form=event.currentTarget;
      const button=$('button[type="submit"]',form); button.disabled=true; button.textContent='Analyse en cours…';
      try {
        checkSize(form.elements.file.files[0]);
        const formData=new FormData(form);
        const result=await request('/api/admin/cv-import',{method:'POST',body:formData});
        showImportReview(result,result.importId,result.parserMessage||'Vérifiez chaque proposition avant de l’intégrer au portfolio.');
        form.reset();
        await refreshSite();
        showMessage('CV importé en privé. Vérifiez les suggestions.');
      } catch(error){showMessage(error.message,true);}
      finally{button.disabled=false;button.textContent='Analyser le CV';}
    });
    $('#imports-list')?.addEventListener('click',async(event)=>{
      const button=event.target.closest('[data-action="resume-import"]');
      if(!button)return;
      try{
        const result=await request(`/api/admin/cv-import/${encodeURIComponent(button.dataset.importId)}`);
        showImportReview(result,result.id,'Import conservé en attente. Vérifiez les propositions puis validez-les.');
      }catch(error){showMessage(error.message,true);}
    });
    $('#apply-import')?.addEventListener('click',async()=>{
      try{
        if(!state.importId)throw new Error('Aucun import en attente.');
        const profile=Object.fromEntries($$('#import-profile .import-row').filter((row)=>$('[type=checkbox]',row).checked).map((row)=>[row.dataset.key,$('input:not([type=checkbox])',row).value]));
        const visibility=$('#import-publish').checked?'public':'private';
        const first=Math.max(0,...state.site.records.map((row)=>row.sort_order))+1;
        const records=$$('#import-records .import-entry').filter((row)=>$('[type=checkbox]',row).checked).map((row,index)=>({...Object.fromEntries($$('[name]',row).map((field)=>[field.name,field.value])),url:row.dataset.url||'',sortOrder:first+index,visibility}));
        if(!records.length&&!Object.keys(profile).length)throw new Error('Cochez au moins une information à intégrer.');
        const result=await request('/api/admin/cv-import/apply',{method:'POST',body:JSON.stringify({importId:state.importId,profile,records})});
        $('#import-review').hidden=true; state.importId=null;
        await refreshSite();
        showMessage(`${result.inserted} élément(s) ajouté(s), ${result.duplicates} doublon(s) ignoré(s).`);
      }catch(error){showMessage(error.message,true);}
    });
  }
})();
