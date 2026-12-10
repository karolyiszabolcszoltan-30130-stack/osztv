const root = document.getElementById('view-root');
const pageTitle = document.getElementById('page-title');
const names = { home: 'Áttekintés', tests: 'Feladatsorok', admin: 'Kérdéskezelő' };
let summary = null;
let activeSession = null;
let selectedAnswers = new Set();
let currentTestFilter = 'all';
let currentAdminTab = 'questions';
let adminQuestions = [];
let toastTimer;

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } });
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(data?.error || 'A kérés nem sikerült.');
  return data;
}
function notify(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2500);
}
function esc(value = '') {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
function yearLabel(year) { return year ? `${year}. év` : 'Vegyes'; }
function testCards(list, limit = Infinity) {
  const display = list.slice(0, limit);
  if (!display.length) return '<div class="empty-state">Még nincs elérhető feladatsor.</div>';
  return `<div class="test-grid">${display.map(test => `<article class="test-card ${test.year ? '' : 'mix-card'}">
    <div class="test-top"><span class="year-tag">${test.year ? yearLabel(test.year) : 'Véletlenszerű összeállítás'}</span><span class="card-arrow">↗</span></div>
    <h3>${esc(test.title)}</h3><p>${test.count} kérdés a feladatsorban</p>
    <div class="card-foot"><span class="question-count">Sorrend és válaszlehetőségek keverve</span><button class="start-link" data-start="${test.id}">Gyakorlás indítása</button></div>
  </article>`).join('')}</div>`;
}
function header(label, title, subtitle, right = '') {
  return `<div class="welcome-row"><div class="welcome-copy"><div class="eyebrow">${label}</div><h1 class="page-heading">${title}</h1><p class="page-subtitle">${subtitle}</p></div>${right}</div>`;
}
function homeView() {
  pageTitle.textContent = names.home;
  const tests = summary?.tests || [];
  const yearly = tests.filter(t => t.year);
  const mixed = tests.filter(t => !t.year);
  return `${header('Felkészülés a versenyre', 'Gyakorolj év szerint vagy vegyesen', 'Válassz egy korábbi feladatsort, és oldd meg újra. Minden alkalommal más sorrendben kapod a kérdéseket és a válaszokat.', `<span class="today-label">${new Date().toLocaleDateString('hu-HU',{year:'numeric',month:'long',day:'numeric'})}</span>`)}
    <div class="stats-row">
      <div class="stat-card"><div class="stat-icon">Q</div><div><div class="stat-number">${summary?.questionCount || 0}</div><div class="stat-label">feldolgozott kérdés</div></div></div>
      <div class="stat-card"><div class="stat-icon">É</div><div><div class="stat-number">${summary?.yearCount || 0}</div><div class="stat-label">elérhető versenyév</div></div></div>
      <div class="stat-card"><div class="stat-icon">↗</div><div><div class="stat-number">${mixed[0]?.count || 0}</div><div class="stat-label">kérdés a vegyes tesztben</div></div></div>
    </div>
    ${mixed.length ? `<section class="content-section"><div class="section-head"><div><h2 class="section-heading">Vegyes gyakorlóteszt</h2><p class="section-caption">Válogatás több év feladataiból, változó sorrendben.</p></div></div>${testCards(mixed,1)}</section>` : ''}
    <section class="content-section" style="margin-top:32px"><div class="section-head"><div><h2 class="section-heading">Korábbi feladatsorok</h2><p class="section-caption">Válassz egy évet, hogy az akkori kérdésekkel gyakorolj.</p></div><button class="text-action" data-view-link="tests">Összes év megnyitása →</button></div>${testCards(yearly.slice(0,6))}</section>`;
}
function testsView() {
  pageTitle.textContent = names.tests;
  const tests = summary?.tests || [];
  const years = [...new Set(tests.map(t => t.year).filter(Boolean))];
  const filtered = currentTestFilter === 'all' ? tests : currentTestFilter === 'mixed' ? tests.filter(t => !t.year) : tests.filter(t => String(t.year) === currentTestFilter);
  return `${header('Gyakorlás', 'Feladatsorok', 'Minden teszt új kérdéssorrenddel és újraválogatott válaszlehetőségekkel indul.')}
    <div class="filter-row"><button class="filter-chip ${currentTestFilter==='all'?'active':''}" data-filter="all">Minden év</button>${years.map(year=>`<button class="filter-chip ${currentTestFilter===String(year)?'active':''}" data-filter="${year}">${year}</button>`).join('')}<button class="filter-chip ${currentTestFilter==='mixed'?'active':''}" data-filter="mixed">Vegyes</button></div>
    ${testCards(filtered)}`;
}
function quizView() {
  if (!activeSession) return homeView();
  if (activeSession.complete) {
    const percent = activeSession.total ? Math.round(activeSession.score / activeSession.total * 100) : 0;
    return `<div class="quiz-wrap"><div class="quiz-top"><button class="back-btn" data-exit>← Kilépés a gyakorlásból</button><span class="quiz-meta">${esc(activeSession.title)}</span></div>
      <div class="result-card"><div class="eyebrow">Gyakorlás befejezve</div><h1 class="page-heading">Szép munka</h1><div class="result-score">${activeSession.score} / ${activeSession.total}</div><p class="result-caption">${percent}% helyes válasz</p><div class="result-meter"><i style="width:${percent}%"></i></div><div class="result-actions"><button class="primary-btn" data-restart="${activeSession.testId}">Újabb gyakorlás</button><button class="secondary-btn" data-exit>Vissza a feladatsorokhoz</button></div></div></div>`;
  }
  const q = activeSession.question;
  const idx = activeSession.index;
  const checked = activeSession.feedback;
  const selected = selectedAnswers;
  return `<div class="quiz-wrap"><div class="quiz-top"><button class="back-btn" data-exit>← Kilépés a gyakorlásból</button><span class="quiz-meta">${esc(activeSession.title)}</span></div>
    <div class="progress-track"><i style="width:${Math.round(idx/activeSession.total*100)}%"></i></div>
    <article class="quiz-card"><div class="question-kicker">${esc(q.category)}${q.year?` · ${q.year}`:''} <span style="float:right;color:var(--muted);letter-spacing:0;font-weight:500">${idx+1} / ${activeSession.total}</span></div>
      <h1 class="question-text">${esc(q.question)}</h1><p class="answer-hint">${q.answerCount>1?'Több helyes válasz lehetséges.':'Válassz egy helyes választ.'}</p>
      ${(q.images||[]).map(src=>`<img class="question-image" src="${esc(src)}" alt="A feladat ábrája">`).join('')}
      <div class="option-list">${q.options.map(option=>{
        let state='';
        if(checked){if(checked.correctAnswer.includes(option.key))state='correct';else if(selected.has(option.key))state='incorrect';}
        return `<button class="option ${selected.has(option.key)?'selected':''} ${state}" data-option="${option.key}" ${checked?'disabled':''}><span class="option-letter">${option.key}</span><span>${esc(option.text)}</span></button>`;
      }).join('')}</div>
      ${checked?`<div class="answer-hint" style="margin:15px 0 0;color:${checked.correct?'var(--accent)':'#b15d55'};font-weight:700">${checked.correct?'Helyes válasz.':'Nem egészen. A helyes válasz zölddel jelölve.'}</div>`:''}
      <div class="quiz-actions"><span class="quiz-footer-note">${checked?`Eddigi pontszám: ${activeSession.score}`:'A válasz ellenőrzése után rögtön folytathatod.'}</span>
        ${checked?`<button class="primary-btn" data-next>${idx+1>=activeSession.total?'Eredmény megtekintése':'Következő kérdés'} →</button>`:`<button class="primary-btn" data-check ${selected.size?'':'disabled'}>Válasz ellenőrzése</button>`}</div>
    </article></div>`;
}

function adminView() {
  pageTitle.textContent = names.admin;
  return `${header('Szerkesztés', 'Kérdéskezelő', 'Szerkeszd a feladatbankot, készíts saját kérdéseket, vagy tölts fel egy új tesztet.')}
    <div class="admin-tabs"><button class="admin-tab ${currentAdminTab==='questions'?'active':''}" data-admin-tab="questions">Kérdések</button><button class="admin-tab ${currentAdminTab==='tests'?'active':''}" data-admin-tab="tests">Tesztjeim</button><button class="admin-tab ${currentAdminTab==='import'?'active':''}" data-admin-tab="import">Teszt feltöltése</button><button class="admin-tab ${currentAdminTab==='sources'?'active':''}" data-admin-tab="sources">Források</button></div>
    <div id="admin-panel"></div>`;
}
async function loadAdminPanel() {
  const panel = document.getElementById('admin-panel');
  if (!panel) return;
  panel.innerHTML = '<div class="loading">Betöltés…</div>';
  try {
    if(currentAdminTab==='questions'){
      const years=[...new Set((summary?.tests||[]).map(t=>t.year).filter(Boolean))];
      const rows=await api('/api/admin/questions');adminQuestions=rows;
      panel.innerHTML=`<div class="admin-panel active"><div class="toolbar"><div class="toolbar-group"><input class="field" id="admin-search" placeholder="Keresés a kérdések között"><select id="admin-year" class="field"><option value="">Minden év</option>${years.map(y=>`<option value="${y}">${y}</option>`).join('')}</select></div><button class="primary-btn" data-new-question>+ Új kérdés</button></div>
        <div class="admin-table-wrap"><table class="admin-table"><thead><tr><th>Év</th><th>Kérdés</th><th>Témakör</th><th>Válaszok</th><th></th></tr></thead><tbody id="question-rows">${rows.map(questionRow).join('')}</tbody></table></div><p class="section-caption">${rows.length} kérdés megjelenítve. Változtatásaid a helyi adatbázisba mentődnek.</p></div>`;
    } else if(currentAdminTab==='tests'){
      const tests=await api('/api/admin/tests');
      panel.innerHTML=`<div class="admin-panel active"><div class="toolbar"><div><h2 class="section-heading">Saját tesztek</h2><p class="section-caption">Év szerint vagy a teljes kérdésbankból állíthatsz össze tesztet.</p></div><button class="primary-btn" data-create-test>+ Teszt összeállítása</button></div><div>${tests.map(t=>`<div class="test-admin-row"><div><strong>${esc(t.title)}</strong><span>${t.count} kérdés · ${t.year||'vegyes'}</span></div><div class="table-actions"><button data-start="${t.id}">Gyakorlás</button>${!t.year||t.title.includes('Saját')?`<button class="delete-btn" data-delete-test="${t.id}">Törlés</button>`:''}</div></div>`).join('')}</div></div>`;
    } else if(currentAdminTab==='import'){
      panel.innerHTML=`<div class="admin-panel active"><div class="import-box"><h3>Új teszt importálása</h3><p>Tölts fel JSON vagy CSV fájlt. A kérdések elmentődnek az adatbázisba, és külön tesztként jelennek meg. A meglévő kérdéseket és feladatsorokat nem írja felül.</p><input type="file" id="import-file" class="file-input" accept=".json,.csv,application/json,text/csv"><div style="margin:12px 0"><label class="form-field"><span style="font-size:10px;font-weight:700;color:var(--muted)">A feltöltött teszt neve</span><input id="import-title" class="field" placeholder="Például: Saját gyakorlóteszt"></label></div><button class="primary-btn" data-import>Fájl feltöltése és mentése</button>
      <div class="format-note" style="margin-top:19px"><strong>JSON formátum:</strong> kérdéseket tartalmazó objektum: <code>{"title":"Saját teszt","year":2026,"questions":[{"question":"…?","category":"Frontend","options":[{"key":"a","text":"Válasz"},{"key":"b","text":"Másik válasz"}],"answer":["a"]}]}</code><br><strong>CSV formátum:</strong> <code>question,options,answer,year,category</code>; a válaszokat <code>|</code>, a helyes betűjeleket vessző válassza el.</div></div></div>`;
    } else {
      const sources=await api('/api/admin/sources');
      panel.innerHTML=`<div class="admin-panel active"><div class="section-head"><div><h2 class="section-heading">Felhasznált dokumentumok</h2><p class="section-caption">A kérdések megosztott OSZTV megoldás-PDF-ekből származnak.</p></div></div><div class="source-list">${sources.map(s=>`<a class="source-row" href="/api/sources/${s.year}" target="_blank" rel="noreferrer"><strong>${s.year}. évi verseny</strong><span>${s.pages} oldal · dokumentum megnyitása ↗</span></a>`).join('')}</div><p class="section-caption" style="margin-top:12px">2021-es versenydokumentum nem volt a projektmappában.</p></div>`;
    }
  } catch(err) { panel.innerHTML=`<div class="empty-state">${esc(err.message)}</div>`; }
}
function questionRow(q){return `<tr><td>${q.year||'—'}</td><td class="question-cell">${esc(q.question)}</td><td>${esc(q.category)}</td><td>${q.options.length} / ${q.answer.length}</td><td class="table-actions"><button data-edit-question="${q.id}">Szerkesztés</button><button class="delete-btn" data-delete-question="${q.id}">Törlés</button></td></tr>`;}
function render(view = location.hash.slice(1) || 'home') {
  if (activeSession && view === 'quiz') { root.innerHTML=quizView();return; }
  if (!['home','tests','admin'].includes(view)) view='home';
  document.querySelectorAll('.nav-link').forEach(link=>link.classList.toggle('active',link.dataset.view===view));
  root.innerHTML=view==='home'?homeView():view==='tests'?testsView():adminView();
  if(view==='admin') loadAdminPanel();
  document.getElementById('sidebar').classList.remove('open');
}
async function refreshSummary(){summary=await api('/api/summary');}
async function startTest(testId) {
  try {
    const count = 12;
    const session=await api('/api/sessions',{method:'POST',body:JSON.stringify({testId,count})});
    activeSession={...session,testId,feedback:null,complete:false};selectedAnswers=new Set();
    location.hash='quiz';render('quiz');
  } catch(err){notify(err.message);}
}
function openQuestionEditor(question=null){
  const isEdit=!!question;
  const options=question?.options||['a','b','c','d'].map((key,i)=>({key,text:''}));
  document.getElementById('modal-root').innerHTML=`<div class="modal-backdrop" data-close-modal><div class="modal-card" role="dialog" aria-modal="true" aria-label="Kérdés szerkesztése"><div class="modal-head"><h3>${isEdit?'Kérdés szerkesztése':'Új kérdés hozzáadása'}</h3><button class="close-btn" data-close-modal>×</button></div>
    <form id="question-form"><div class="form-grid"><div class="form-field"><label for="q-year">Év</label><input id="q-year" class="field" type="number" min="2000" max="2100" value="${question?.year||new Date().getFullYear()}"></div><div class="form-field"><label for="q-category">Témakör</label><input id="q-category" class="field" value="${esc(question?.category||'Vegyes témakörök')}"></div><div class="form-field full"><label for="q-text">Kérdés</label><textarea id="q-text" class="field" rows="3" required>${esc(question?.question||'')}</textarea></div><div class="form-field full"><label>Válaszlehetőségek</label><div class="options-editor">${options.map(o=>`<div class="option-edit-row"><span>${o.key}</span><input class="field option-value" data-key="${o.key}" value="${esc(o.text)}" placeholder="Válaszlehetőség" required></div>`).join('')}</div></div><div class="form-field full"><label for="q-answer">Helyes válasz(ok), például: a vagy a,c</label><input id="q-answer" class="field" value="${(question?.answer||['a']).join(',')}" placeholder="a vagy a,c" required></div></div><div class="form-actions"><button type="button" class="secondary-btn" data-close-modal>Mégse</button><button class="primary-btn" type="submit">${isEdit?'Módosítások mentése':'Kérdés hozzáadása'}</button></div></form></div></div>`;
  document.getElementById('question-form').onsubmit=async ev=>{
    ev.preventDefault();
    const data={year:Number(document.getElementById('q-year').value),category:document.getElementById('q-category').value,question:document.getElementById('q-text').value,options:[...document.querySelectorAll('.option-value')].map(el=>({key:el.dataset.key,text:el.value})),answer:document.getElementById('q-answer').value.split(/[;,\s]+/).filter(Boolean),source:question?.source,page:question?.page,questionNumber:question?.questionNumber,images:question?.images||[]};
    try{await api(isEdit?`/api/admin/questions/${question.id}`:'/api/admin/questions',{method:isEdit?'PUT':'POST',body:JSON.stringify(data)});document.getElementById('modal-root').innerHTML='';await refreshSummary();await loadAdminPanel();notify(isEdit?'A kérdés frissítve.':'A kérdés elmentve.');}catch(err){notify(err.message);}
  };
}
function openTestEditor(){
  const years=[...new Set((summary?.tests||[]).map(t=>t.year).filter(Boolean))];
  document.getElementById('modal-root').innerHTML=`<div class="modal-backdrop" data-close-modal><div class="modal-card"><div class="modal-head"><h3>Új teszt összeállítása</h3><button class="close-btn" data-close-modal>×</button></div><form id="test-form"><div class="form-grid"><div class="form-field full"><label>Teszt neve</label><input class="field" id="test-title" required placeholder="Például: Hálózati alapismeretek"></div><div class="form-field"><label>Kérdések ebből az évből</label><select class="field" id="test-year"><option value="">Minden év (vegyes)</option>${years.map(y=>`<option value="${y}">${y}</option>`).join('')}</select></div><div class="form-field"><label>Kérdések száma</label><input class="field" id="test-count" type="number" min="1" max="100" value="20"></div></div><div class="form-actions"><button type="button" class="secondary-btn" data-close-modal>Mégse</button><button class="primary-btn">Teszt létrehozása</button></div></form></div></div>`;
  document.getElementById('test-form').onsubmit=async ev=>{ev.preventDefault();try{await api('/api/admin/tests',{method:'POST',body:JSON.stringify({title:document.getElementById('test-title').value,year:document.getElementById('test-year').value,count:Number(document.getElementById('test-count').value)})});document.getElementById('modal-root').innerHTML='';await refreshSummary();await loadAdminPanel();notify('Az új teszt elmentve.');}catch(err){notify(err.message);}};
}
function parseCsv(text){
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'&&text[i+1]==='"'&&quoted){cell+='"';i++;}else if(ch==='"'){quoted=!quoted;}else if(ch===','&&!quoted){row.push(cell);cell='';}else if((ch==='\n'||ch==='\r')&&!quoted){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}else cell+=ch;}
  row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
  const keys=rows.shift().map(x=>x.replace(/^\uFEFF/,'').trim().toLowerCase());
  return rows.map(values=>Object.fromEntries(keys.map((k,i)=>[k,(values[i]||'').trim()]))).map(r=>({question:r.question,options:(r.options||'').split('|').map((text,i)=>({key:String.fromCharCode(97+i),text:text.trim()})),answer:(r.answer||'').split(/[;,\s]+/).filter(Boolean),year:Number(r.year)||null,category:r.category||'Vegyes témakörök'}));
}

document.addEventListener('click',async event=>{
  const viewLink=event.target.closest('[data-view-link]');if(viewLink){location.hash=viewLink.dataset.viewLink;render();return;}
  const tabLink=event.target.closest('.nav-link');if(tabLink){event.preventDefault();location.hash=tabLink.dataset.view;render(tabLink.dataset.view);return;}
  if(event.target.closest('#theme-toggle')){document.body.classList.toggle('dark');const dark=document.body.classList.contains('dark');localStorage.setItem('osztv-theme',dark?'dark':'light');document.getElementById('theme-label').textContent=dark?'Világos mód':'Sötét mód';document.getElementById('theme-icon').textContent=dark?'◑':'◐';return;}
  if(event.target.closest('#menu-toggle')){document.getElementById('sidebar').classList.toggle('open');return;}
  const filter=event.target.closest('[data-filter]');if(filter){currentTestFilter=filter.dataset.filter;render('tests');return;}
  const start=event.target.closest('[data-start]');if(start){await startTest(Number(start.dataset.start));return;}
  const option=event.target.closest('[data-option]');if(option&&!activeSession?.feedback){const key=option.dataset.option;if(activeSession.question.answerCount>1){selectedAnswers.has(key)?selectedAnswers.delete(key):selectedAnswers.add(key);}else{selectedAnswers=new Set([key]);}render('quiz');return;}
  const checkButton=event.target.closest('[data-check]');if(checkButton&&selectedAnswers.size){checkButton.disabled=true;checkButton.textContent='Ellenőrzés…';try{const result=await api(`/api/sessions/${activeSession.sessionId}/answer`,{method:'POST',body:JSON.stringify({answer:[...selectedAnswers]})});activeSession.feedback=result;activeSession.score=result.score;activeSession.complete=result.complete;activeSession.next=result.next;render('quiz');}catch(err){notify(err.message);checkButton.disabled=false;checkButton.textContent='Válasz ellenőrzése';}return;}
  if(event.target.closest('[data-next]')){if(activeSession.complete){activeSession=null;location.hash='tests';render('tests');}else{activeSession.index++;activeSession.question=activeSession.next;activeSession.feedback=null;selectedAnswers=new Set();render('quiz');}return;}
  if(event.target.closest('[data-exit]')){activeSession=null;selectedAnswers=new Set();location.hash='tests';render('tests');return;}
  const restart=event.target.closest('[data-restart]');if(restart){await startTest(Number(restart.dataset.restart));return;}
  const adminTab=event.target.closest('[data-admin-tab]');if(adminTab){currentAdminTab=adminTab.dataset.adminTab;render('admin');return;}
  if(event.target.closest('[data-new-question]')){openQuestionEditor();return;}
  if(event.target.closest('[data-create-test]')){openTestEditor();return;}
  const edit=event.target.closest('[data-edit-question]');if(edit){openQuestionEditor(adminQuestions.find(q=>q.id===Number(edit.dataset.editQuestion)));return;}
  const del=event.target.closest('[data-delete-question]');if(del){if(confirm('Törlöd ezt a kérdést?')){try{await api(`/api/admin/questions/${del.dataset.deleteQuestion}`,{method:'DELETE'});await refreshSummary();await loadAdminPanel();notify('A kérdés törölve.');}catch(err){notify(err.message);}}return;}
  const delTest=event.target.closest('[data-delete-test]');if(delTest){if(confirm('Törlöd ezt a tesztet?')){await api(`/api/admin/tests/${delTest.dataset.deleteTest}`,{method:'DELETE'});await refreshSummary();await loadAdminPanel();notify('A teszt törölve.');}return;}
  if(event.target.closest('[data-import]')){const file=document.getElementById('import-file').files[0];if(!file){notify('Válassz ki egy JSON- vagy CSV-fájlt.');return;}try{const text=await file.text();let data;if(file.name.toLowerCase().endsWith('.csv')){data=parseCsv(text);data={title:document.getElementById('import-title').value||file.name.replace(/\.csv$/i,''),questions:data};}else{data=JSON.parse(text);data.title=document.getElementById('import-title').value||data.title||file.name.replace(/\.json$/i,'');}const result=await api('/api/admin/import',{method:'POST',body:JSON.stringify(data)});await refreshSummary();await loadAdminPanel();notify(`${result.count} kérdés és a teszt elmentve.`);}catch(err){notify(err.message||'Nem sikerült beolvasni a fájlt.');}return;}
  if(event.target.matches('[data-close-modal]')){document.getElementById('modal-root').innerHTML='';return;}
});
document.addEventListener('input',async event=>{
  if(event.target.id==='admin-search'||event.target.id==='admin-year'){
    clearTimeout(window.adminFilterTimer);window.adminFilterTimer=setTimeout(async()=>{
      const params=new URLSearchParams();const search=document.getElementById('admin-search')?.value;const year=document.getElementById('admin-year')?.value;if(search)params.set('q',search);if(year)params.set('year',year);
      const rows=await api(`/api/admin/questions?${params}`);adminQuestions=rows;const tbody=document.getElementById('question-rows');if(tbody)tbody.innerHTML=rows.map(questionRow).join('');
    },180);
  }
});
window.addEventListener('hashchange',()=>render());
if(localStorage.getItem('osztv-theme')==='dark'){document.body.classList.add('dark');document.getElementById('theme-label').textContent='Világos mód';document.getElementById('theme-icon').textContent='◑';}
refreshSummary().then(()=>render()).catch(err=>{root.innerHTML=`<div class="empty-state">${esc(err.message)}</div>`;});
