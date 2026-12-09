import { db, uid } from './db.js';
import { lineChart } from './chart.js';

// ---------- Utilitaires ----------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const fmt = v => v == null ? '–' : (Math.round(v * 100) / 100).toLocaleString('fr-FR');
const fmtDate = t => new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDur = ms => { const m = Math.round(ms / 60000); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
const isCardio = ex => ex.category === 'cardio';

const MUSCLES = ['Pectoraux', 'Dos', 'Épaules', 'Biceps', 'Triceps', 'Abdominaux', 'Quadriceps', 'Ischio-jambiers', 'Fessiers', 'Mollets', 'Corps entier'];
const DEFAULT_SETTINGS = { rest: 60, sound: true, vibrate: true, weightStep: 2.5 };

const view = () => $('#view');
let settings = { ...DEFAULT_SETTINGS };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 2200);
}

function setTitle(title, back) {
  $('#title').textContent = title;
  const b = $('#back');
  b.hidden = !back;
  b.onclick = () => { location.hash = back; };
}

// Réduit une photo pour ne pas saturer le stockage
function resizeImage(file, max = 1024) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
    img.src = url;
  });
}

function showPhoto(src) {
  const o = document.createElement('div');
  o.className = 'lightbox';
  o.innerHTML = `<img src="${src}" alt="">`;
  o.onclick = () => o.remove();
  document.body.append(o);
}

// ---------- Historique / calculs ----------
async function sortedSessions() {
  const s = await db.all('sessions');
  return s.sort((a, b) => b.start - a.start);
}

// Dernière performance réalisée sur une machine (séance la plus récente)
function lastPerformance(machineId, sessions) {
  for (const s of sessions) {
    const ex = s.exercises.find(e => e.machineId === machineId);
    if (!ex) continue;
    if (isCardio(ex) ? ex.cardio?.done : ex.sets.some(st => st.done)) return { ex, date: s.start };
  }
  return null;
}

function bestWeight(machineId, sessions, excludeId) {
  let best = null;
  for (const s of sessions) {
    if (s.id === excludeId) continue;
    for (const ex of s.exercises) {
      if (ex.machineId !== machineId || isCardio(ex)) continue;
      for (const st of ex.sets) if (st.done && st.weight != null && (best == null || st.weight > best)) best = st.weight;
    }
  }
  return best;
}

const volumeOf = ex => ex.sets.filter(s => s.done).reduce((a, s) => a + (s.reps || 0) * (s.weight || 0), 0);

// ---------- Minuteur de repos ----------
const timer = {
  endAt: 0, total: 0, int: null, audio: null,
  unlockAudio() {
    if (!this.audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.audio = new AC();
    }
    if (this.audio?.state === 'suspended') this.audio.resume();
  },
  start(sec) {
    this.total = sec;
    this.endAt = Date.now() + sec * 1000;
    db.setMeta('timerEnd', this.endAt);
    $('#timer').hidden = false;
    this.tick();
    clearInterval(this.int);
    this.int = setInterval(() => this.tick(), 250);
  },
  add(sec) { this.endAt += sec * 1000; this.total += sec; db.setMeta('timerEnd', this.endAt); this.tick(); },
  stop() {
    clearInterval(this.int);
    this.endAt = 0;
    db.delMeta('timerEnd');
    $('#timer').hidden = true;
    $('#timer').classList.remove('done');
  },
  tick() {
    const left = Math.max(0, Math.ceil((this.endAt - Date.now()) / 1000));
    $('#timer-time').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    $('#timer-bar').style.width = (this.total ? (left / this.total) * 100 : 0) + '%';
    if (left <= 0) {
      clearInterval(this.int);
      this.ring();
      $('#timer').classList.add('done');
      $('#timer-time').textContent = 'C’est reparti !';
      setTimeout(() => this.stop(), 4000);
    }
  },
  ring() {
    if (settings.vibrate && navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]);
    if (settings.sound && this.audio) {
      const ctx = this.audio;
      [0, 0.25, 0.5].forEach((d, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = i === 2 ? 1320 : 880;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + d);
        g.gain.exponentialRampToValueAtTime(0.4, ctx.currentTime + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + d + 0.2);
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + 0.22);
      });
    }
  },
};
$('#timer-add').onclick = () => timer.add(15);
$('#timer-skip').onclick = () => timer.stop();

// ---------- Séance en cours ----------
let active = null; // séance en cours (persistée dans meta.active)
let saveT = null;
const saveActive = () => { clearTimeout(saveT); saveT = setTimeout(() => db.setMeta('active', active), 300); };

function buildExercise(machine, plan, sessions) {
  const prev = lastPerformance(machine.id, sessions);
  const base = { id: uid(), machineId: machine.id, name: machine.name, category: machine.category, muscle: machine.muscle || '' };
  if (machine.category === 'cardio') {
    const pc = prev?.ex.cardio;
    const src = pc || plan?.cardio || {};
    return { ...base, prevCardio: pc ? { duration: pc.duration, distance: pc.distance, level: pc.level } : null,
      cardio: { duration: src.duration ?? null, distance: src.distance ?? null, level: src.level ?? null, rpe: null, done: false } };
  }
  const prevSets = prev ? prev.ex.sets.filter(s => s.done).map(s => ({ reps: s.reps, weight: s.weight })) : [];
  const planSets = plan?.sets?.length ? plan.sets : [{ reps: 10, weight: null }, { reps: 10, weight: null }, { reps: 10, weight: null }];
  const count = Math.max(planSets.length, prevSets.length);
  const sets = [];
  for (let i = 0; i < count; i++) {
    const src = prevSets[i] || planSets[i] || prevSets[prevSets.length - 1] || planSets[planSets.length - 1];
    const before = sets[i - 1];
    sets.push({ reps: src.reps ?? before?.reps ?? null, weight: src.weight ?? before?.weight ?? null, rpe: null, done: false });
  }
  return { ...base, prevSets, sets };
}

async function startSession(programId) {
  const sessions = await sortedSessions();
  const machines = Object.fromEntries((await db.all('machines')).map(m => [m.id, m]));
  let name = 'Séance libre', exercises = [];
  if (programId) {
    const p = await db.get('programs', programId);
    name = p.name;
    exercises = p.exercises.filter(e => machines[e.machineId]).map(e => buildExercise(machines[e.machineId], e, sessions));
  }
  active = { id: uid(), programId: programId || null, programName: name, start: Date.now(), exercises };
  await db.setMeta('active', active);
  location.hash = '#/seance';
  render();
}

async function finishSession() {
  const done = active.exercises.some(e => isCardio(e) ? e.cardio.done : e.sets.some(s => s.done));
  if (!done) { if (!confirm('Aucune série validée. Abandonner la séance ?')) return; return discardSession(); }
  if (!confirm('Terminer et enregistrer la séance ?')) return;
  const session = {
    id: active.id, programId: active.programId, programName: active.programName,
    start: active.start, end: Date.now(),
    exercises: active.exercises
      .map(e => isCardio(e)
        ? { machineId: e.machineId, name: e.name, category: e.category, muscle: e.muscle, cardio: e.cardio }
        : { machineId: e.machineId, name: e.name, category: e.category, muscle: e.muscle, sets: e.sets.filter(s => s.done) })
      .filter(e => isCardio(e) ? e.cardio.done : e.sets.length),
  };
  await db.put('sessions', session);
  await db.delMeta('active');
  active = null;
  timer.stop();
  toast('Séance enregistrée 💪');
  location.hash = '#/historique/' + session.id;
}

async function discardSession() {
  await db.delMeta('active');
  active = null;
  timer.stop();
  render();
}

function rpeButtons(current, attr) {
  let h = `<div class="rpe"><span class="rpe-label">Difficulté</span>`;
  for (let i = 1; i <= 10; i++) h += `<button class="rpe-b r${i}${current === i ? ' sel' : ''}" ${attr} data-v="${i}">${i}</button>`;
  return h + '</div>';
}

async function viewSession() {
  setTitle('Séance');
  if (!active) {
    const programs = (await db.all('programs')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const sessions = await sortedSessions();
    const last = sessions[0];
    view().innerHTML = `
      <section class="card hero">
        <h2>Prêt pour l’entraînement ?</h2>
        ${last ? `<p class="muted">Dernière séance : <strong>${esc(last.programName)}</strong>, ${fmtShort(last.start)}</p>` : '<p class="muted">Choisis un programme pour démarrer.</p>'}
      </section>
      ${programs.length ? programs.map(p => `
        <button class="card program-start" data-id="${p.id}">
          <div><strong>${esc(p.name)}</strong><div class="muted small">${p.exercises.length} exercice${p.exercises.length > 1 ? 's' : ''}</div></div>
          <span class="go">Démarrer ▶</span>
        </button>`).join('') : `<p class="empty">Aucun programme. <a href="#/machines">Ajoute tes machines</a> puis <a href="#/programmes">crée un programme</a>.</p>`}
      <button class="btn ghost wide" id="free">+ Séance libre</button>`;
    $$('.program-start').forEach(b => b.onclick = () => startSession(b.dataset.id));
    $('#free').onclick = () => startSession(null);
    return;
  }

  const sessions = await sortedSessions();
  const machines = Object.fromEntries((await db.all('machines')).map(m => [m.id, m]));
  const bests = {};
  for (const e of active.exercises) if (!isCardio(e)) bests[e.machineId] = bestWeight(e.machineId, sessions);

  const elapsed = fmtDur(Date.now() - active.start);
  let html = `<section class="card session-head"><div><strong>${esc(active.programName)}</strong><div class="muted small">Commencée à ${new Date(active.start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${elapsed}</div></div></section>`;

  active.exercises.forEach((ex, ei) => {
    const m = machines[ex.machineId];
    const photo = m?.photos?.[0];
    html += `<section class="card exercise" data-ei="${ei}">
      <header class="ex-head">
        ${photo ? `<img class="thumb" src="${photo}" alt="" data-photo="${ei}">` : `<div class="thumb ph">${isCardio(ex) ? '🏃' : '🏋️'}</div>`}
        <div class="grow"><h3>${esc(ex.name)}</h3><div class="muted small">${isCardio(ex) ? 'Cardio' : esc(ex.muscle || 'Musculation')}</div></div>
        <button class="icon-btn" data-act="remove-ex" title="Retirer">✕</button>
      </header>`;
    if (isCardio(ex)) {
      const c = ex.cardio, p = ex.prevCardio;
      html += `${p ? `<p class="prev">Précédent : ${fmt(p.duration)} min · ${fmt(p.distance)} km · niveau ${fmt(p.level)}</p>` : ''}
        <div class="cardio-grid${c.done ? ' done' : ''}">
          <label>Durée (min)<input inputmode="decimal" data-f="duration" value="${c.duration ?? ''}"></label>
          <label>Distance (km)<input inputmode="decimal" data-f="distance" value="${c.distance ?? ''}"></label>
          <label>Niveau<input inputmode="decimal" data-f="level" value="${c.level ?? ''}"></label>
        </div>
        <button class="btn ${c.done ? 'ok' : 'primary'} wide" data-act="cardio-done">${c.done ? '✓ Cardio terminé' : 'Valider le cardio'}</button>
        ${c.done ? rpeButtons(c.rpe, 'data-act="cardio-rpe"') : ''}`;
    } else {
      html += `<div class="sets"><div class="set-row head"><span>#</span><span>Précédent</span><span>kg</span><span>Reps</span><span></span></div>`;
      ex.sets.forEach((s, si) => {
        const p = ex.prevSets?.[si];
        const pr = s.done && s.weight != null && bests[ex.machineId] != null && s.weight > bests[ex.machineId];
        html += `<div class="set${s.done ? ' done' : ''}" data-si="${si}">
          <div class="set-row">
            <span class="n">${si + 1}</span>
            <span class="prev-cell">${p ? `${fmt(p.weight)} kg × ${fmt(p.reps)}` : '–'}</span>
            <input inputmode="decimal" data-f="weight" value="${s.weight ?? ''}" placeholder="kg">
            <input inputmode="numeric" data-f="reps" value="${s.reps ?? ''}" placeholder="reps">
            <button class="check${s.done ? ' on' : ''}" data-act="set-done" aria-label="Valider la série">✓</button>
          </div>
          ${pr ? '<div class="pr">🏆 Nouveau record de poids !</div>' : ''}
          ${s.done ? rpeButtons(s.rpe, 'data-act="set-rpe"') : ''}
        </div>`;
      });
      html += `</div><div class="row gap"><button class="btn ghost" data-act="add-set">+ Série</button><button class="btn ghost" data-act="del-set">− Série</button></div>`;
    }
    html += `</section>`;
  });

  const avail = Object.values(machines).sort((a, b) => a.name.localeCompare(b.name));
  html += `<section class="card"><label>Ajouter un exercice<select id="add-ex"><option value="">Choisir une machine…</option>${avail.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</select></label></section>
    <button class="btn primary wide big" id="finish">Terminer la séance</button>
    <button class="btn danger-ghost wide" id="discard">Abandonner</button>`;
  view().innerHTML = html;

  // saisie sans re-rendu (garde le focus)
  $$('.exercise input').forEach(inp => inp.oninput = () => {
    const ei = +inp.closest('.exercise').dataset.ei;
    const ex = active.exercises[ei];
    const target = isCardio(ex) ? ex.cardio : ex.sets[+inp.closest('.set').dataset.si];
    target[inp.dataset.f] = num(inp.value);
    saveActive();
  });
  $$('[data-photo]').forEach(img => img.onclick = () => showPhoto(img.src));

  view().onclick = async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const ei = +b.closest('.exercise').dataset.ei;
    const ex = active.exercises[ei];
    const si = b.closest('.set') ? +b.closest('.set').dataset.si : null;
    switch (b.dataset.act) {
      case 'set-done': {
        timer.unlockAudio();
        const s = ex.sets[si];
        s.done = !s.done;
        if (s.done) timer.start(settings.rest); // pas de minuteur pour le cardio
        else s.rpe = null;
        break;
      }
      case 'set-rpe': ex.sets[si].rpe = +b.dataset.v; break;
      case 'cardio-done': ex.cardio.done = !ex.cardio.done; if (!ex.cardio.done) ex.cardio.rpe = null; break;
      case 'cardio-rpe': ex.cardio.rpe = +b.dataset.v; break;
      case 'add-set': { const l = ex.sets[ex.sets.length - 1]; ex.sets.push({ reps: l?.reps ?? 10, weight: l?.weight ?? null, rpe: null, done: false }); break; }
      case 'del-set': if (ex.sets.length > 1) ex.sets.pop(); break;
      case 'remove-ex': if (!confirm(`Retirer « ${ex.name} » de la séance ?`)) return; active.exercises.splice(ei, 1); break;
      default: return;
    }
    saveActive();
    const y = window.scrollY;
    await viewSession();
    window.scrollTo(0, y);
  };
  $('#add-ex').onchange = async e => {
    const m = machines[e.target.value];
    if (!m) return;
    active.exercises.push(buildExercise(m, null, sessions));
    saveActive();
    await viewSession();
    window.scrollTo(0, document.body.scrollHeight);
  };
  $('#finish').onclick = finishSession;
  $('#discard').onclick = () => { if (confirm('Abandonner la séance sans l’enregistrer ?')) discardSession(); };
}

// ---------- Machines ----------
async function viewMachines() {
  setTitle('Machines');
  const machines = (await db.all('machines')).sort((a, b) => a.name.localeCompare(b.name));
  const group = cat => machines.filter(m => m.category === cat);
  const list = arr => arr.map(m => `
    <a class="card item" href="#/machines/${m.id}">
      ${m.photos?.[0] ? `<img class="thumb" src="${m.photos[0]}" alt="">` : `<div class="thumb ph">${m.category === 'cardio' ? '🏃' : '🏋️'}</div>`}
      <div class="grow"><strong>${esc(m.name)}</strong><div class="muted small">${esc(m.muscle || (m.category === 'cardio' ? 'Cardio' : ''))}</div></div>
      <span class="chev">›</span>
    </a>`).join('');
  view().innerHTML = `
    <a class="btn primary wide" href="#/machines/new">+ Ajouter une machine</a>
    ${machines.length ? '' : '<p class="empty">Ajoute les machines disponibles dans ta salle, avec une photo pour les reconnaître facilement.</p>'}
    ${group('muscu').length ? `<h2 class="section">Musculation</h2>${list(group('muscu'))}` : ''}
    ${group('cardio').length ? `<h2 class="section">Cardio</h2>${list(group('cardio'))}` : ''}`;
}

async function viewMachine(id) {
  const isNew = id === 'new';
  const m = isNew ? { id: uid(), name: '', category: 'muscu', muscle: '', notes: '', photos: [] } : await db.get('machines', id);
  if (!m) { location.hash = '#/machines'; return; }
  setTitle(isNew ? 'Nouvelle machine' : 'Machine', '#/machines');
  const draw = () => {
    view().innerHTML = `
      <form class="card form" id="f">
        <label>Nom<input name="name" required value="${esc(m.name)}" placeholder="Ex. Presse à cuisses"></label>
        <div class="seg">
          <label><input type="radio" name="category" value="muscu" ${m.category !== 'cardio' ? 'checked' : ''}><span>Musculation</span></label>
          <label><input type="radio" name="category" value="cardio" ${m.category === 'cardio' ? 'checked' : ''}><span>Cardio</span></label>
        </div>
        <label>Zone musculaire<input name="muscle" list="muscles" value="${esc(m.muscle)}" placeholder="Ex. Quadriceps"></label>
        <datalist id="muscles">${MUSCLES.map(x => `<option value="${x}">`).join('')}</datalist>
        <label>Notes<textarea name="notes" rows="3" placeholder="Réglages du siège, conseils…">${esc(m.notes)}</textarea></label>
        <div class="photos">
          ${m.photos.map((p, i) => `<div class="photo"><img src="${p}" alt="" data-i="${i}"><button type="button" class="del" data-del="${i}" aria-label="Supprimer la photo">✕</button></div>`).join('')}
          <label class="photo add">📷<span>Photo</span><input type="file" accept="image/*" multiple hidden id="file"></label>
        </div>
        <button class="btn primary wide" type="submit">Enregistrer</button>
        ${isNew ? '' : '<button class="btn danger-ghost wide" type="button" id="del">Supprimer la machine</button>'}
      </form>`;
    const f = $('#f');
    const sync = () => { const d = new FormData(f); m.name = d.get('name').trim(); m.category = d.get('category'); m.muscle = d.get('muscle').trim(); m.notes = d.get('notes'); };
    $('#file').onchange = async e => {
      sync();
      for (const file of e.target.files) {
        try { m.photos.push(await resizeImage(file)); } catch { toast('Impossible de lire cette image'); }
      }
      draw();
    };
    $$('[data-del]').forEach(b => b.onclick = () => { sync(); m.photos.splice(+b.dataset.del, 1); draw(); });
    $$('.photo img').forEach(img => img.onclick = () => showPhoto(img.src));
    f.onsubmit = async e => {
      e.preventDefault(); sync();
      if (!m.name) return;
      await db.put('machines', m);
      toast('Machine enregistrée');
      location.hash = '#/machines';
    };
    if (!isNew) $('#del').onclick = async () => {
      if (!confirm(`Supprimer « ${m.name} » ? Elle sera retirée des programmes (l’historique est conservé).`)) return;
      await db.del('machines', m.id);
      for (const p of await db.all('programs')) {
        const before = p.exercises.length;
        p.exercises = p.exercises.filter(x => x.machineId !== m.id);
        if (p.exercises.length !== before) await db.put('programs', p);
      }
      location.hash = '#/machines';
    };
  };
  draw();
}

// ---------- Programmes ----------
async function viewPrograms() {
  setTitle('Programmes');
  const programs = (await db.all('programs')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const machines = Object.fromEntries((await db.all('machines')).map(m => [m.id, m]));
  view().innerHTML = `
    <a class="btn primary wide" href="#/programmes/new">+ Nouveau programme</a>
    ${programs.length ? '' : '<p class="empty">Crée un programme (ex. « Haut du corps », « Jambes ») à partir de tes machines.</p>'}
    ${programs.map((p, i) => `
      <div class="card program" data-i="${i}">
        <a href="#/programmes/${p.id}" class="grow"><strong>${esc(p.name)}</strong>
          <div class="muted small">${p.exercises.map(e => esc(machines[e.machineId]?.name)).filter(Boolean).join(' · ') || 'Aucun exercice'}</div></a>
        <div class="tools">
          <button class="icon-btn" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Monter">▲</button>
          <button class="icon-btn" data-act="down" ${i === programs.length - 1 ? 'disabled' : ''} aria-label="Descendre">▼</button>
          <button class="icon-btn" data-act="dup" aria-label="Dupliquer" title="Dupliquer">⧉</button>
        </div>
      </div>`).join('')}`;
  view().onclick = async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const i = +b.closest('.program').dataset.i;
    const p = programs[i];
    if (b.dataset.act === 'dup') {
      await db.put('programs', { ...structuredClone(p), id: uid(), name: p.name + ' (copie)', order: programs.length });
      toast('Programme dupliqué');
    } else {
      const j = b.dataset.act === 'up' ? i - 1 : i + 1;
      [programs[i], programs[j]] = [programs[j], programs[i]];
      for (let k = 0; k < programs.length; k++) { programs[k].order = k; await db.put('programs', programs[k]); }
    }
    viewPrograms();
  };
}

async function viewProgram(id) {
  const isNew = id === 'new';
  const programs = await db.all('programs');
  const p = isNew ? { id: uid(), name: '', order: programs.length, exercises: [] } : await db.get('programs', id);
  if (!p) { location.hash = '#/programmes'; return; }
  const machines = (await db.all('machines')).sort((a, b) => a.name.localeCompare(b.name));
  const byId = Object.fromEntries(machines.map(m => [m.id, m]));
  setTitle(isNew ? 'Nouveau programme' : 'Programme', '#/programmes');

  const draw = () => {
    p.exercises = p.exercises.filter(e => byId[e.machineId]);
    view().innerHTML = `
      <section class="card form">
        <label>Nom du programme<input id="pname" value="${esc(p.name)}" placeholder="Ex. Haut du corps"></label>
      </section>
      ${machines.length ? '' : '<p class="empty">Ajoute d’abord des <a href="#/machines">machines</a>.</p>'}
      ${p.exercises.map((e, ei) => {
        const m = byId[e.machineId];
        const cardio = m.category === 'cardio';
        return `<section class="card exercise" data-ei="${ei}">
          <header class="ex-head">
            ${m.photos?.[0] ? `<img class="thumb" src="${m.photos[0]}" alt="">` : `<div class="thumb ph">${cardio ? '🏃' : '🏋️'}</div>`}
            <div class="grow"><h3>${esc(m.name)}</h3><div class="muted small">${cardio ? 'Cardio' : esc(m.muscle || 'Musculation')}</div></div>
            <button class="icon-btn" data-act="up" ${ei === 0 ? 'disabled' : ''} aria-label="Monter">▲</button>
            <button class="icon-btn" data-act="down" ${ei === p.exercises.length - 1 ? 'disabled' : ''} aria-label="Descendre">▼</button>
            <button class="icon-btn" data-act="remove" aria-label="Retirer">✕</button>
          </header>
          ${cardio ? `<div class="cardio-grid">
              <label>Durée (min)<input inputmode="decimal" data-f="duration" value="${e.cardio?.duration ?? ''}"></label>
              <label>Distance (km)<input inputmode="decimal" data-f="distance" value="${e.cardio?.distance ?? ''}"></label>
              <label>Niveau<input inputmode="decimal" data-f="level" value="${e.cardio?.level ?? ''}"></label>
            </div>` : `<div class="sets">
              <div class="set-row plan head"><span>Série</span><span>kg</span><span>Reps</span></div>
              ${e.sets.map((s, si) => `<div class="set" data-si="${si}"><div class="set-row plan">
                <span class="n">${si + 1}</span>
                <input inputmode="decimal" data-f="weight" value="${s.weight ?? ''}" placeholder="kg">
                <input inputmode="numeric" data-f="reps" value="${s.reps ?? ''}" placeholder="reps">
              </div></div>`).join('')}
            </div>
            <div class="row gap"><button class="btn ghost" data-act="add-set">+ Série</button><button class="btn ghost" data-act="del-set">− Série</button></div>`}
        </section>`;
      }).join('')}
      ${machines.length ? `<section class="card"><label>Ajouter un exercice<select id="add-ex"><option value="">Choisir une machine…</option>
        ${machines.map(m => `<option value="${m.id}">${esc(m.name)}${m.category === 'cardio' ? ' (cardio)' : ''}</option>`).join('')}</select></label></section>` : ''}
      <button class="btn primary wide" id="save">Enregistrer le programme</button>
      ${isNew ? '' : '<button class="btn danger-ghost wide" id="del">Supprimer le programme</button>'}`;

    $('#pname').oninput = e => { p.name = e.target.value; };
    $$('.exercise input').forEach(inp => inp.oninput = () => {
      const e = p.exercises[+inp.closest('.exercise').dataset.ei];
      if (byId[e.machineId].category === 'cardio') { e.cardio = e.cardio || {}; e.cardio[inp.dataset.f] = num(inp.value); }
      else e.sets[+inp.closest('.set').dataset.si][inp.dataset.f] = num(inp.value);
    });
    view().onclick = e => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const ei = +b.closest('.exercise').dataset.ei;
      const ex = p.exercises[ei];
      switch (b.dataset.act) {
        case 'up': case 'down': { const j = b.dataset.act === 'up' ? ei - 1 : ei + 1; [p.exercises[ei], p.exercises[j]] = [p.exercises[j], p.exercises[ei]]; break; }
        case 'remove': p.exercises.splice(ei, 1); break;
        case 'add-set': { const l = ex.sets[ex.sets.length - 1]; ex.sets.push({ reps: l?.reps ?? 10, weight: l?.weight ?? null }); break; }
        case 'del-set': if (ex.sets.length > 1) ex.sets.pop(); break;
        default: return;
      }
      draw();
    };
    const add = $('#add-ex');
    if (add) add.onchange = ev => {
      const m = byId[ev.target.value];
      if (!m) return;
      p.exercises.push(m.category === 'cardio'
        ? { machineId: m.id, cardio: { duration: 20, distance: null, level: null } }
        : { machineId: m.id, sets: [{ reps: 10, weight: null }, { reps: 10, weight: null }, { reps: 10, weight: null }] });
      draw();
    };
    $('#save').onclick = async () => {
      p.name = p.name.trim();
      if (!p.name) { toast('Donne un nom au programme'); $('#pname').focus(); return; }
      await db.put('programs', p);
      toast('Programme enregistré');
      location.hash = '#/programmes';
    };
    if (!isNew) $('#del').onclick = async () => {
      if (!confirm(`Supprimer le programme « ${p.name} » ?`)) return;
      await db.del('programs', p.id);
      location.hash = '#/programmes';
    };
  };
  draw();
}

// ---------- Historique ----------
async function viewHistory() {
  setTitle('Historique');
  const sessions = await sortedSessions();
  if (!sessions.length) { view().innerHTML = '<p class="empty">Aucune séance enregistrée pour le moment.</p>'; return; }
  let month = '';
  view().innerHTML = sessions.map(s => {
    const m = new Date(s.start).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    const head = m !== month ? `<h2 class="section">${m}</h2>` : '';
    month = m;
    const sets = s.exercises.reduce((a, e) => a + (isCardio(e) ? 0 : e.sets.length), 0);
    const vol = s.exercises.reduce((a, e) => a + (isCardio(e) ? 0 : volumeOf(e)), 0);
    return `${head}<a class="card item" href="#/historique/${s.id}">
      <div class="date-badge"><b>${new Date(s.start).getDate()}</b><span>${new Date(s.start).toLocaleDateString('fr-FR', { weekday: 'short' })}</span></div>
      <div class="grow"><strong>${esc(s.programName)}</strong>
        <div class="muted small">${fmtDur(s.end - s.start)} · ${s.exercises.length} exercice${s.exercises.length > 1 ? 's' : ''} · ${sets} séries${vol ? ` · ${fmt(vol)} kg` : ''}</div></div>
      <span class="chev">›</span></a>`;
  }).join('');
}

async function viewHistoryDetail(id) {
  const s = await db.get('sessions', id);
  if (!s) { location.hash = '#/historique'; return; }
  setTitle('Séance', '#/historique');
  const sessions = await sortedSessions();
  view().innerHTML = `
    <section class="card"><h2>${esc(s.programName)}</h2>
      <p class="muted">${fmtDate(s.start)} · ${new Date(s.start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${fmtDur(s.end - s.start)}</p>
      <label class="small">Durée (min)<input id="dur" inputmode="numeric" value="${Math.round((s.end - s.start) / 60000)}"></label>
    </section>
    ${s.exercises.map((e, ei) => {
      if (isCardio(e)) return `<section class="card exercise" data-ei="${ei}"><h3>${esc(e.name)}</h3>
        <div class="cardio-grid">
          <label>Durée (min)<input inputmode="decimal" data-f="duration" value="${e.cardio.duration ?? ''}"></label>
          <label>Distance (km)<input inputmode="decimal" data-f="distance" value="${e.cardio.distance ?? ''}"></label>
          <label>Niveau<input inputmode="decimal" data-f="level" value="${e.cardio.level ?? ''}"></label>
          <label>Difficulté<input inputmode="numeric" data-f="rpe" value="${e.cardio.rpe ?? ''}"></label>
        </div></section>`;
      const best = bestWeight(e.machineId, sessions.filter(x => x.start < s.start));
      return `<section class="card exercise" data-ei="${ei}"><h3>${esc(e.name)}</h3>
        <div class="sets"><div class="set-row hist head"><span>#</span><span>kg</span><span>Reps</span><span>Diff.</span></div>
        ${e.sets.map((st, si) => `<div class="set" data-si="${si}"><div class="set-row hist">
          <span class="n">${si + 1}${best != null && st.weight > best ? ' 🏆' : ''}</span>
          <input inputmode="decimal" data-f="weight" value="${st.weight ?? ''}">
          <input inputmode="numeric" data-f="reps" value="${st.reps ?? ''}">
          <input inputmode="numeric" data-f="rpe" value="${st.rpe ?? ''}" placeholder="1-10">
        </div></div>`).join('')}</div>
        <p class="muted small">Volume : ${fmt(volumeOf({ sets: e.sets.map(x => ({ ...x, done: true })) }))} kg</p></section>`;
    }).join('')}
    <button class="btn primary wide" id="save">Enregistrer les modifications</button>
    <button class="btn danger-ghost wide" id="del">Supprimer la séance</button>`;

  $$('.exercise input').forEach(inp => inp.oninput = () => {
    const e = s.exercises[+inp.closest('.exercise').dataset.ei];
    const t = isCardio(e) ? e.cardio : e.sets[+inp.closest('.set').dataset.si];
    let v = num(inp.value);
    if (inp.dataset.f === 'rpe' && v != null) v = Math.max(1, Math.min(10, Math.round(v)));
    t[inp.dataset.f] = v;
  });
  $('#save').onclick = async () => {
    const d = num($('#dur').value);
    if (d != null && d > 0) s.end = s.start + d * 60000;
    for (const e of s.exercises) if (!isCardio(e)) e.sets.forEach(x => { x.done = true; });
    await db.put('sessions', s);
    toast('Séance mise à jour');
    viewHistoryDetail(id);
  };
  $('#del').onclick = async () => {
    if (!confirm('Supprimer définitivement cette séance ?')) return;
    await db.del('sessions', id);
    location.hash = '#/historique';
  };
}

// ---------- Progrès ----------
function exerciseStats(machineId, sessions) {
  const asc = [...sessions].sort((a, b) => a.start - b.start);
  const rows = [];
  for (const s of asc) for (const e of s.exercises) if (e.machineId === machineId) rows.push({ t: s.start, e });
  return rows;
}

async function viewProgress() {
  setTitle('Progrès');
  const sessions = await sortedSessions();
  const machines = await db.all('machines');
  const counts = {};
  for (const s of sessions) for (const e of s.exercises) counts[e.machineId] = (counts[e.machineId] || 0) + 1;
  const used = machines.filter(m => counts[m.id]).sort((a, b) => counts[b.id] - counts[a.id]);
  const weekAgo = Date.now() - 7 * 864e5, monthAgo = Date.now() - 30 * 864e5;
  const records = [];
  for (const m of used) {
    if (m.category === 'cardio') continue;
    const rows = exerciseStats(m.id, sessions);
    let best = null, date = null;
    for (const r of rows) for (const st of r.e.sets) if (st.weight != null && (best == null || st.weight > best)) { best = st.weight; date = r.t; }
    if (best != null) records.push({ m, best, date });
  }
  view().innerHTML = `
    <section class="stats">
      <div class="stat"><b>${sessions.filter(s => s.start > weekAgo).length}</b><span>séances (7 j)</span></div>
      <div class="stat"><b>${sessions.filter(s => s.start > monthAgo).length}</b><span>séances (30 j)</span></div>
      <div class="stat"><b>${sessions.length}</b><span>au total</span></div>
    </section>
    ${used.length ? `<h2 class="section">Exercices</h2>${used.map(m => `
      <a class="card item" href="#/progres/${m.id}">
        ${m.photos?.[0] ? `<img class="thumb" src="${m.photos[0]}" alt="">` : `<div class="thumb ph">${m.category === 'cardio' ? '🏃' : '🏋️'}</div>`}
        <div class="grow"><strong>${esc(m.name)}</strong><div class="muted small">${counts[m.id]} séance${counts[m.id] > 1 ? 's' : ''}</div></div><span class="chev">›</span></a>`).join('')}` : '<p class="empty">Enregistre des séances pour voir tes progrès.</p>'}
    ${records.length ? `<h2 class="section">🏆 Records personnels</h2><section class="card"><table class="table">
      <thead><tr><th>Exercice</th><th>Poids max</th><th>Date</th></tr></thead>
      <tbody>${records.map(r => `<tr><td>${esc(r.m.name)}</td><td>${fmt(r.best)} kg</td><td>${fmtShort(r.date)}</td></tr>`).join('')}</tbody></table></section>` : ''}`;
}

async function viewProgressDetail(id) {
  const m = await db.get('machines', id);
  const sessions = await sortedSessions();
  const rows = exerciseStats(id, sessions);
  const name = m?.name || rows[0]?.e.name || 'Exercice';
  setTitle(name, '#/progres');
  const charts = [];
  let summary = '';
  const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  if ((m?.category || rows[0]?.e.category) === 'cardio') {
    const c = rows.map(r => ({ t: r.t, ...r.e.cardio }));
    charts.push(['Durée', 'min', c.filter(x => x.duration != null).map(x => ({ t: x.t, v: x.duration })), true]);
    charts.push(['Distance', 'km', c.filter(x => x.distance != null).map(x => ({ t: x.t, v: x.distance })), true]);
    charts.push(['Niveau / intensité', '', c.filter(x => x.level != null).map(x => ({ t: x.t, v: x.level })), false]);
    charts.push(['Difficulté ressentie', '/10', c.filter(x => x.rpe != null).map(x => ({ t: x.t, v: x.rpe })), false, { yMin: 0, yMax: 10 }]);
    const maxDist = Math.max(0, ...c.map(x => x.distance || 0));
    const maxDur = Math.max(0, ...c.map(x => x.duration || 0));
    summary = `<div class="stat"><b>${fmt(maxDur)} min</b><span>durée max</span></div><div class="stat"><b>${fmt(maxDist)} km</b><span>distance max</span></div><div class="stat"><b>${rows.length}</b><span>séances</span></div>`;
  } else {
    const pts = rows.map(r => {
      const ws = r.e.sets.map(s => s.weight).filter(v => v != null);
      const rpes = r.e.sets.map(s => s.rpe).filter(v => v != null);
      return { t: r.t, max: ws.length ? Math.max(...ws) : null, vol: volumeOf({ sets: r.e.sets.map(s => ({ ...s, done: true })) }), rpe: avg(rpes),
        e1rm: Math.max(0, ...r.e.sets.filter(s => s.weight && s.reps).map(s => s.weight * (1 + s.reps / 30))) };
    });
    charts.push(['Poids maximum', 'kg', pts.filter(p => p.max != null).map(p => ({ t: p.t, v: p.max })), false]);
    charts.push(['Volume (séries × reps × poids)', 'kg', pts.map(p => ({ t: p.t, v: p.vol })), true]);
    charts.push(['Difficulté moyenne ressentie', '/10', pts.filter(p => p.rpe != null).map(p => ({ t: p.t, v: p.rpe })), false, { yMin: 0, yMax: 10 }]);
    const best = Math.max(0, ...pts.map(p => p.max || 0));
    const bestVol = Math.max(0, ...pts.map(p => p.vol));
    const best1rm = Math.max(0, ...pts.map(p => p.e1rm));
    summary = `<div class="stat pr-stat"><b>${fmt(best)} kg</b><span>🏆 record poids</span></div><div class="stat"><b>${fmt(Math.round(best1rm))} kg</b><span>1RM estimé</span></div><div class="stat"><b>${fmt(bestVol)} kg</b><span>meilleur volume</span></div>`;
  }

  view().innerHTML = `<section class="stats">${summary}</section>
    ${charts.map((c, i) => `<section class="card"><h3>${c[0]}</h3><div id="ch${i}"></div></section>`).join('')}
    <h2 class="section">Détail</h2>
    <section class="card"><table class="table"><thead><tr><th>Date</th><th>Séries</th></tr></thead><tbody>
      ${[...rows].reverse().map(r => `<tr><td>${fmtShort(r.t)}</td><td>${isCardio(r.e)
        ? `${fmt(r.e.cardio.duration)} min · ${fmt(r.e.cardio.distance)} km · niv. ${fmt(r.e.cardio.level)}${r.e.cardio.rpe ? ` · diff. ${r.e.cardio.rpe}` : ''}`
        : r.e.sets.map(s => `${fmt(s.weight)}×${fmt(s.reps)}${s.rpe ? ` <span class="muted">(${s.rpe})</span>` : ''}`).join(', ')}</td></tr>`).join('')}
    </tbody></table></section>`;
  charts.forEach((c, i) => lineChart($('#ch' + i), c[2], { unit: c[1], zero: c[3], label: c[0], ...(c[4] || {}) }));
}

// ---------- Réglages ----------
async function viewSettings() {
  setTitle('Réglages', '#/seance');
  view().innerHTML = `
    <section class="card form">
      <label>Temps de repos entre les séries (secondes)<input id="rest" inputmode="numeric" value="${settings.rest}"></label>
      <label class="check-line"><input type="checkbox" id="sound" ${settings.sound ? 'checked' : ''}> Son à la fin du repos</label>
      <label class="check-line"><input type="checkbox" id="vib" ${settings.vibrate ? 'checked' : ''}> Vibration à la fin du repos</label>
      <button class="btn primary wide" id="save">Enregistrer</button>
    </section>
    <h2 class="section">Sauvegarde</h2>
    <section class="card form">
      <p class="muted small">Tes données sont stockées uniquement sur cet appareil. Exporte-les régulièrement pour les sauvegarder ou les transférer.</p>
      <button class="btn wide" id="export">Exporter (JSON)</button>
      <label class="btn wide ghost">Importer un fichier JSON<input type="file" accept="application/json,.json" hidden id="import"></label>
    </section>`;
  $('#save').onclick = async () => {
    settings.rest = Math.max(5, Math.round(num($('#rest').value) || 60));
    settings.sound = $('#sound').checked;
    settings.vibrate = $('#vib').checked;
    await db.setMeta('settings', settings);
    toast('Réglages enregistrés');
  };
  $('#export').onclick = async () => {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fitness-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#import').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    if (!confirm('Importer ce fichier remplacera toutes les données actuelles. Continuer ?')) return;
    try {
      await db.importAll(JSON.parse(await file.text()));
      settings = { ...DEFAULT_SETTINGS, ...((await db.getMeta('settings')) || {}) };
      active = null;
      toast('Données importées');
      location.hash = '#/seance';
    } catch (err) { toast('Import impossible : ' + err.message); }
  };
}

// ---------- Routeur ----------
async function render() {
  const [, page = 'seance', id] = (location.hash || '#/seance').split('/');
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === page));
  view().onclick = null;
  const routes = {
    seance: viewSession,
    machines: () => id ? viewMachine(id) : viewMachines(),
    programmes: () => id ? viewProgram(id) : viewPrograms(),
    historique: () => id ? viewHistoryDetail(id) : viewHistory(),
    progres: () => id ? viewProgressDetail(id) : viewProgress(),
    reglages: viewSettings,
  };
  await (routes[page] || viewSession)();
  $('#tabs a[data-tab="seance"]').classList.toggle('live', !!active);
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

(async function init() {
  settings = { ...DEFAULT_SETTINGS, ...((await db.getMeta('settings')) || {}) };
  active = (await db.getMeta('active')) || null;
  const end = await db.getMeta('timerEnd');
  if (end && end > Date.now()) { timer.total = settings.rest; timer.start(Math.ceil((end - Date.now()) / 1000)); timer.total = settings.rest; }
  if (!location.hash) history.replaceState(null, '', '#/seance');
  await render();
  if (navigator.storage?.persist) navigator.storage.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
