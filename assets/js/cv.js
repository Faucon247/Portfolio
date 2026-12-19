(() => {
  const $ = (selector) => document.querySelector(selector);
  const labels={education:'Formation',experience:'Expériences',skill:'Compétences',project:'Dossiers & projets',contribution:'Contributions',certification:'Certifications',language:'Langues',publication:'Publications',achievement:'Réalisations'};
  const order=Object.keys(labels);
  function node(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
  function render(data){
    const p=data.profile||{};
    $('#cv-name').textContent=p.full_name||'DAO Koboyanda Esaïe';
    $('#cv-footer-name').textContent=p.full_name||'';
    document.title=`CV — ${p.full_name||'DAO Koboyanda Esaïe'}`;
    $('#cv-role').textContent=[p.role,p.specialization].filter(Boolean).join(' · ');
    $('#cv-contact').textContent=[p.email,p.phone].filter(Boolean).join(' · ');
    $('#cv-about').textContent=p.about||'';
    $('#cv-tagline').textContent=p.tagline||'';
    const container=$('#cv-sections');container.replaceChildren();
    for(const section of order){
      const entries=(data.records||[]).filter(item=>item.section===section);
      if(!entries.length)continue;
      const group=node('section','cv-section');group.append(node('h2','',labels[section]));
      if(section==='skill'&&entries.some(item=>item.category)){
        for(const category of new Set(entries.map(item=>item.category))){
          const card=node('article','cv-entry');
          if(category)card.append(node('h3','',category));
          card.append(node('p','',entries.filter(item=>item.category===category).map(item=>item.title).join(' · ')));
          group.append(card);
        }
        container.append(group);
        continue;
      }
      entries.forEach(item=>{
        const card=node('article','cv-entry');card.append(node('h3','',item.title));
        const dates=[item.startDate,item.endDate].filter(Boolean).join(' — ');
        const meta=[item.organization,item.location,dates,section==='language'?item.status:''].filter(Boolean).join(' · ');
        if(meta)card.append(node('p','cv-meta',meta));
        if(item.description)card.append(node('p','',item.description));
        group.append(card);
      });
      container.append(group);
    }
    if(!container.children.length)container.append(node('p','empty-cv','Les rubriques du CV seront affichées dès leur publication depuis le tableau de bord.'));
    const select=$('#template-select');
    select.value=p.cv_template==='compact'?'compact':'classic';
    document.documentElement.dataset.template=select.value;
  }
  fetch('/api/auth/session',{cache:'no-store'}).then(response=>response.json()).then(session=>{if(session.authenticated)$('#cv-dashboard').hidden=false;}).catch(()=>{});
  $('#template-select').addEventListener('change',(event)=>{document.documentElement.dataset.template=event.target.value;$('#download-link').href=`/api/public/cv.pdf?download&template=${encodeURIComponent(event.target.value)}`;});
  $('#print-button').addEventListener('click',()=>window.print());
  fetch('/api/public/site',{cache:'no-store'}).then(response=>{if(!response.ok)throw new Error('Impossible de charger les informations publiques.');return response.json();}).then(render).catch(()=>{$('#cv-sections').append(node('p','empty-cv','Le CV n’a pas pu être chargé. Rechargez la page dans un instant.'));});
})();
