'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const project = path.resolve(__dirname, '..');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dao-portfolio-e2e-'));
const dataDir = path.join(tempRoot, 'data');
const serverPath = path.join(project, 'server.js');
const email = 'integration@portfolio.test';
const password = 'Integration!Pass-2026';
const changedPassword = 'Changed!Pass-2026';
const resetPassword = 'Reset!Pass-2026';
const checks = [];
let server;
let stderr = '';

function check(condition, description) {
  assert.ok(condition, description);
  checks.push(description);
}
async function choosePort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => probe.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}
async function main() {
const port = await choosePort();
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, HOST:'127.0.0.1', PORT:String(port), DATA_DIR:dataDir, COOKIE_SECURE:'0' };

function runInteractive(command, answers, prompts) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath,[serverPath,command],{cwd:project,env,stdio:['pipe','pipe','pipe']});
    let output = '';
    let errors = '';
    let answerIndex = 0;
    const timeout = setTimeout(() => { proc.kill(); reject(new Error('Délai dépassé pendant la commande console.')); },15000);
    const answerPrompts = () => {
      while (answerIndex < prompts.length) {
        const position = output.indexOf(prompts[answerIndex]);
        if (position < 0) break;
        output = output.slice(position + prompts[answerIndex].length);
        proc.stdin.write(`${answers[answerIndex]}\n`);
        answerIndex++;
      }
    };
    proc.stdout.on('data',(chunk)=>{output+=chunk.toString();answerPrompts();});
    proc.stderr.on('data',(chunk)=>{errors+=chunk.toString();});
    proc.once('error',(error)=>{clearTimeout(timeout);reject(error);});
    proc.once('exit',(code)=>{
      clearTimeout(timeout);
      if(code!==0||answerIndex!==answers.length)reject(new Error(`Commande ${command} échouée : ${errors}`));
      else resolve(output);
    });
  });
}
async function startServer() {
  stderr = '';
  server = spawn(process.execPath,[serverPath],{cwd:project,env,stdio:['ignore','ignore','pipe']});
  server.stderr.on('data',(chunk)=>{stderr+=chunk.toString();});
  for(let attempt=0;attempt<100;attempt++){
    if(server.exitCode!==null)throw new Error(`Le serveur s’est arrêté : ${stderr}`);
    try{const response=await fetch(`${base}/`);if(response.status===200)return;}catch{}
    await new Promise((resolve)=>setTimeout(resolve,100));
  }
  throw new Error(`Le serveur ne répond pas : ${stderr}`);
}
async function stopServer() {
  if(!server||server.exitCode!==null){server=null;return;}
  const stopped=new Promise((resolve)=>server.once('exit',resolve));
  server.kill('SIGTERM');
  await Promise.race([stopped,new Promise((resolve)=>setTimeout(resolve,5000))]);
  if(server.exitCode===null)server.kill('SIGKILL');
  server=null;
}
function cookieOf(response){return (response.headers.get('set-cookie')||'').split(';')[0];}
async function request(route,init={},cookie='',csrf=''){
  const headers=new Headers(init.headers||{});
  if(cookie)headers.set('Cookie',cookie);
  if(csrf)headers.set('X-CSRF-Token',csrf);
  if(init.method&&!['GET','HEAD'].includes(init.method.toUpperCase()))headers.set('Origin',base);
  return fetch(`${base}${route}`,{redirect:'manual',...init,headers});
}
async function signIn(secret){
  const response=await request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:secret})});
  return {response,data:await response.json(),cookie:cookieOf(response)};
}
async function uploadText(route,name,text,fields,cookie,csrf){
  const form=new FormData();
  for(const [key,value] of Object.entries(fields||{}))form.append(key,String(value));
  form.append('file',new Blob([text],{type:'text/plain'}),name);
  return request(route,{method:'POST',body:form},cookie,csrf);
}

try {
  await runInteractive('setup-admin',[email,password,password],[
    'Adresse e-mail administrateur : ','Mot de passe (12 caractères minimum) : ','Confirmez le mot de passe : '
  ]);
  check(fs.existsSync(path.join(dataDir,'portfolio.sqlite')),'Création du compte et de la base isolée');
  await startServer();

  const home=await request('/');
  const homeHtml=await home.text();
  check(home.status===200&&homeHtml.includes('assets/js/portfolio.js')&&homeHtml.includes('id="access-form"'),'Accueil public et connexion intégrée au site');
  const loginPage=await request('/login');
  check(loginPage.status===200&&(await loginPage.text()).includes('login-form'),'Page de connexion intégrée');
  const resources=['/assets/css/admin.css','/assets/css/portfolio.css','/assets/css/rubriques.css','/assets/css/cv.css','/assets/js/admin.js','/assets/js/portfolio.js','/assets/js/interface.js','/assets/js/cv.js','/assets/img/portrait.webp','/assets/img/togo-carte.svg'];
  const resourceResponses=await Promise.all(resources.map((route)=>request(route)));
  check(resourceResponses.every((item)=>item.status===200),'Feuilles de style et scripts chargés par leurs routes');
  for(const route of ['/server.js','/package.json','/pages/admin.html','/data/portfolio.sqlite','/assets/../server.js','/assets/js/..%2f..%2fserver.js','/originaux/IMG_9082.JPG','/content/site.js'])check((await request(route)).status===404,`Fichier interne non servi : ${route}`);
  check((await request('/%E0%A4%A')).status===400,'Adresse malformée refusée proprement');
  const tagged=await request('/assets/css/portfolio.css');
  check((await request('/assets/css/portfolio.css',{headers:{'If-None-Match':tagged.headers.get('etag')}})).status===304,'Ressource inchangée non retransmise');
  const protectedPage=await request('/admin');
  check(protectedPage.status===302&&protectedPage.headers.get('location')==='/login','Dashboard bloqué sans authentification');
  check((await request('/admin/dashboard')).status===302,'Route Dashboard directe protégée');
  check((await request('/api/admin/site')).status===401,'API privée protégée');
  const resetPage=await request('/admin/reset-password');
  check(resetPage.status===200&&(await resetPage.text()).includes('node server.js reset-password'),'Page de récupération de mot de passe');
  const wrong=await signIn('Wrong!Password-000');
  check(wrong.response.status===401,'Identifiants erronés rejetés');
  const session=await signIn(password);
  check(session.response.status===200&&session.cookie.startsWith('sid=')&&session.data.csrfToken,'Connexion correcte et session ouverte');
  const cookie=session.cookie;
  const csrf=session.data.csrfToken;
  let response=await request('/api/admin/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({section:'skill',title:'Sans jeton CSRF'})},cookie);
  check(response.status===403,'Écriture administrative refusée sans jeton CSRF');
  check((await request('/admin',{ },cookie)).status===200,'Redirection authentifiée vers le Dashboard');
  check((await request('/admin/dashboard',{ },cookie)).status===200,'Navigation directe avec session valide');
  response=await request('/api/admin/site',{},cookie);
  const site=await response.json();
  check(response.status===200&&site.records.length>=10,'Dashboard connecté au contenu persistant');

  response=await request('/api/admin/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({fullName:site.profile.full_name,role:site.profile.role,specialization:site.profile.specialization,tagline:'Intégration vérifiée',about:site.profile.about,conviction:site.profile.conviction,email:'',phone:'',contactPublic:false,cvTemplate:'compact'})},cookie,csrf);
  check(response.status===200,'Profil modifiable depuis l’administration');
  let publicSite=await (await request('/api/public/site')).json();
  check(publicSite.profile.tagline==='Intégration vérifiée'&&publicSite.profile.cv_template==='compact','Profil synchronisé avec l’espace public');
  response=await request('/api/admin/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({section:'education',title:'Formation intégration',organization:'École de test',visibility:'public'})},cookie,csrf);
  const record=(await response.json()).record;
  check(response.status===201,'Ajout de formation depuis le Dashboard');
  publicSite=await (await request('/api/public/site')).json();
  check(publicSite.records.some((item)=>item.id===record.id),'Formation visible sur le portfolio');
  response=await request(`/api/admin/records/${record.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:'Formation modifiee integration',description:'Modification synchronisée.'})},cookie,csrf);
  publicSite=await (await request('/api/public/site')).json();
  check(response.status===200&&publicSite.records.some((item)=>item.title==='Formation modifiee integration'&&item.description==='Modification synchronisée.'),'Modification répercutée sur le portfolio');
  const pdfResponse=await request('/api/public/cv.pdf?template=compact');
  const pdf=Buffer.from(await pdfResponse.arrayBuffer()).toString('latin1');
  check(pdfResponse.status===200&&pdf.startsWith('%PDF-')&&pdf.includes('Formation modifiee integration')&&!pdf.includes('NaN'),'Génération PDF avec les dernières données');
  const cvPage=await request('/cv');
  check(cvPage.status===200&&(await cvPage.text()).includes('download-link'),'Aperçu CV en ligne disponible');
  check((await request('/',{},cookie)).status===200&&(await request('/admin',{},cookie)).status===200,'Aller-retour portfolio/Dashboard sans reconnexion');

  response=await uploadText('/api/admin/documents','rapport-prive.txt','Texte privé initial.',{title:'Rapport privé test',category:'report',visibility:'private',recordId:record.id},cookie,csrf);
  const doc=(await response.json()).document;
  check(response.status===201&&doc.recordId===record.id,'Téléversement de document lié à une rubrique');
  check((await request(`/files/${doc.id}`)).status===404,'Fichier privé inaccessible sans session');
  check((await request(`/files/${doc.id}`,{},cookie)).status===200,'Fichier privé téléchargeable en session');
  const replacement=new FormData();replacement.append('file',new Blob(['Texte de remplacement.'],{type:'text/plain'}),'rapport-remplace.txt');
  check((await request(`/api/admin/documents/${doc.id}/file`,{method:'PUT',body:replacement},cookie,csrf)).status===200,'Remplacement de fichier');
  response=await request(`/api/admin/documents/${doc.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({visibility:'public'})},cookie,csrf);
  publicSite=await (await request('/api/public/site')).json();
  check(response.status===200&&publicSite.documents.some((item)=>item.id===doc.id)&&(await request(`/files/${doc.id}`)).status===200,'Publication du document et accès public');
  response=await request(`/files/${doc.id}?texte`);
  check(response.status===200&&(await response.text()).includes('remplacement'),'Aperçu texte dans la visionneuse');
  check((await request(`/files/${doc.id}?download`)).headers.get('content-disposition').startsWith('attachment')&&(await request(`/files/${doc.id}`)).headers.get('content-disposition').startsWith('inline'),'Consultation et téléchargement distincts');
  response=await request('/api/admin/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({section:'skill',title:'Brouillon test',category:'Outils'})},cookie,csrf);
  const draftSkill=(await response.json()).record;
  publicSite=await (await request('/api/public/site')).json();
  const preview=await (await request('/api/admin/preview',{},cookie)).json();
  check(draftSkill.category==='Outils'&&!publicSite.records.some((item)=>item.id===draftSkill.id)&&preview.records.some((item)=>item.id===draftSkill.id&&item.visibility==='private'),'Brouillon visible dans l’aperçu seulement');
  check((await request('/api/admin/preview')).status===401,'Aperçu des brouillons protégé');
  const skillIds=preview.records.filter((item)=>item.section==='skill').map((item)=>item.id).reverse();
  response=await request('/api/admin/records/order',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:skillIds})},cookie,csrf);
  const reordered=await (await request('/api/admin/preview',{},cookie)).json();
  check(response.status===200&&reordered.records.filter((item)=>item.section==='skill').map((item)=>item.id).join()===skillIds.join(),'Réorganisation des compétences');
  response=await request('/api/admin/records',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({section:'project',title:'Lien piégé',url:'javascript:alert(1)'})},cookie,csrf);
  check(response.status===400,'Lien dangereux refusé');
  check((await request(`/api/admin/documents/${doc.id}`,{method:'DELETE'},cookie,csrf)).status===200,'Suppression de document');

  const cvText='DAO Koboyanda Esaïe\nFormation\nLicence Agronomie Integration\nExpérience\nStage Elevage Integration';
  response=await uploadText('/api/admin/cv-import','cv-e2e.txt',cvText,{},cookie,csrf);
  const imported=await response.json();
  check(response.status===201&&imported.extractedText.includes('Stage Elevage')&&imported.suggestions.records.length===2,'Import CV et extraction des rubriques');
  check((await uploadText('/api/admin/cv-import','cv-e2e.txt',cvText,{},cookie,csrf)).status===409,'Détection des imports en doublon');
  check((await request(`/files/${imported.document.id}`)).status===404,'Fichier original du CV gardé privé');
  const review=await (await request(`/api/admin/cv-import/${imported.importId}`,{},cookie)).json();
  response=await request('/api/admin/cv-import/apply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({importId:imported.importId,profile:review.suggestions.profile,records:review.suggestions.records.map((item)=>({...item,visibility:'public'}))})},cookie,csrf);
  publicSite=await (await request('/api/public/site')).json();
  check(response.status===200&&publicSite.records.some((item)=>item.title==='Stage Elevage Integration'),'Validation de l’import et synchronisation publique');

  response=await request('/api/admin/password',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({currentPassword:password,newPassword:changedPassword,confirmPassword:changedPassword})},cookie,csrf);
  check(response.status===200&&(await request('/api/admin/site',{},cookie)).status===200,'Changement de mot de passe et session courante conservée');
  check((await signIn(password)).response.status===401&&(await signIn(changedPassword)).response.status===200,'Nouveau mot de passe vérifié');
  const loginAfterChange=await signIn(changedPassword);
  response=await request('/api/auth/logout',{method:'POST'},loginAfterChange.cookie,loginAfterChange.data.csrfToken);
  check(response.status===200&&(await request('/api/admin/site',{},loginAfterChange.cookie)).status===401,'Déconnexion et révocation de session');

  await stopServer();
  await runInteractive('reset-password',[email,resetPassword,resetPassword],[
    'Adresse e-mail du compte à réinitialiser : ','Nouveau mot de passe (12 caractères minimum) : ','Confirmez le nouveau mot de passe : '
  ]);
  check(true,'Réinitialisation locale du mot de passe');
  await startServer();
  check((await request('/api/admin/site',{},cookie)).status===401,'Ancienne session révoquée après réinitialisation');
  check((await signIn(resetPassword)).response.status===200,'Mot de passe réinitialisé utilisable');

  console.log(`\n${checks.length} vérifications réussies :`);
  checks.forEach((description)=>console.log(`  ✓ ${description}`));
} catch(error) {
  console.error(`ÉCHEC : ${error.stack||error}`);
  if(stderr)console.error(stderr);
  process.exitCode=1;
} finally {
  await stopServer();
  const target=path.resolve(tempRoot);
  const tmp=path.resolve(os.tmpdir())+path.sep;
  if(target.startsWith(tmp)&&path.basename(target).startsWith('dao-portfolio-e2e-'))fs.rmSync(target,{recursive:true,force:true});
}
}

main().catch((error)=>{console.error(error.stack||error);process.exitCode=1;});
