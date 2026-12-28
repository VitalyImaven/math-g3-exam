/* Grade 3 exam practice: the page itself. All texts are Hebrew; maths inside them is left to right. */
(() => {
  'use strict';
  const E = Engine, app = document.getElementById('app');
  const EXAM_DAY = new Date(2027, 0, 13); // the class exam; the counter disappears after this day
  const KEY = 'g3-exam-practice.v1';
  const TOPIC = Object.fromEntries(E.TOPICS.map(t => [t.id, t]));
  const PRAISE = ['כל הכבוד!', 'מצוין!', 'יפה מאוד!', 'נכון!', 'בול!', 'עבודה יפה!', 'מעולה!'];
  const plain = html => String(html).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const pick = a => a[Math.floor(Math.random() * a.length)];

  /* ---------- what is kept on this device only */
  const store = { sound: true, topics: {}, all: 0, rounds: 0 };
  try { Object.assign(store, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* private mode: nothing is kept */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* nothing is kept */ } };

  /* ---------- small sounds, made in the browser */
  let actx = null;
  function tone(freqs, dur) {
    if (!store.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      let t = actx.currentTime;
      for (const fq of freqs) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine'; o.frequency.value = fq;
        g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.16, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + .03); t += dur * .8;
      }
    } catch (e) { /* no sound on this device */ }
  }
  const SFX = { ok: () => tone([660, 880], .13), bad: () => tone([230, 190], .16), tap: () => tone([540], .05), win: () => tone([523, 659, 784, 1047], .15) };

  /* ---------- state */
  const state = { view: 'home', topic: null, run: null, modal: null, fresh: true, sheet: { tab: 0, spec: null }, lab: { deg: 60, paper: false } };
  const OPEN_DEMOS = new URLSearchParams(location.search).get('open') === '1'; // the gallery can show every demonstration opened
  function go(view, topic) {
    state.view = view; state.fresh = true; demos.clear();
    if (topic !== undefined) { state.topic = topic; state.sheet = { tab: 0, spec: null }; }
    if (view !== 'home') { try { history.pushState({ view }, ''); } catch (e) { /* file:// in some browsers */ } }
    render(); window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', () => {
    if (state.modal) { state.modal = null; }
    if (state.view === 'quiz') { try { history.pushState({ view: 'quiz' }, ''); } catch (e) { /* ignore */ } askExit(); return; }
    if (state.view !== 'home') { state.view = 'home'; render(); window.scrollTo(0, 0); }
  });

  function start(topics, count, mode) {
    const qs = E.makeSet(topics, count);
    state.run = { topics, count, mode, qs, i: 0, t0: Date.now(), st: qs.map(() => ({ given: '', tries: 0, done: false, ok: false, first: false, hint: false, retry: false, wrong: [] })) };
    go('quiz');
  }

  /* ---------- pieces */
  const STAR = on => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z" fill="${on ? '#ffc93c' : '#e6e2f7'}" stroke="${on ? '#dc9c00' : '#d5d0ec'}" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
  const starCount = pct => pct >= 90 ? 3 : pct >= 70 ? 2 : pct >= 50 ? 1 : 0;
  const stars = n => `<span class="stars" role="img" aria-label="${n} כוכבים מתוך 3">${STAR(n > 0)}${STAR(n > 1)}${STAR(n > 2)}</span>`;
  const LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="14" fill="#6c4fe0"/><path d="M14 25l7 7 13-15" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SOUND_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
  const SOUND_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
  const soundBtn = () => `<button class="icon-btn" data-act="sound" aria-label="${store.sound ? 'כיבוי הצלילים' : 'הפעלת הצלילים'}" title="צלילים">${store.sound ? SOUND_ON : SOUND_OFF}</button>`;

  function daysLeft() {
    const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()), d = Math.round((EXAM_DAY - today) / 86400000);
    return d < 0 || d > 120 ? null : d;
  }

  /* ---------- step-by-step demonstrations: a small player. Its place in the page is a "slot"; a press repaints only the slot,
     so the question around it stays as it is. */
  const demos = new Map();
  function demoState(key, spec) {
    let d = demos.get(key);
    if (!d || d.spec !== spec) { d = { spec, frames: E.demo(spec) || [], i: 0, open: OPEN_DEMOS }; demos.set(key, d); }
    return d;
  }
  function playerHtml(key) {
    const d = demos.get(key), n = d.frames.length, fr = d.frames[d.i], last = d.i === n - 1;
    if (!n) return '';
    return `<div class="demo">
      <div class="demo-stage">${fr.html}</div>
      <p class="demo-say" role="status">${fr.say}</p>
      <div class="demo-meta"><div class="demo-bar" aria-hidden="true"><i style="width:${(d.i + 1) / n * 100}%"></i></div><span class="demo-count">צעד ${d.i + 1} מתוך ${n}</span></div>
      <div class="demo-ctl">
        <button class="btn sm" data-act="demo-prev" data-key="${key}" ${d.i === 0 ? 'disabled' : ''}>הקודם</button>
        <button class="btn sm primary" data-act="${last ? 'demo-first' : 'demo-next'}" data-key="${key}">${last ? 'שוב מההתחלה' : 'הבא'}</button>
      </div></div>`;
  }
  /** A demonstration that opens at a tap, inside the explanation of a question. */
  function demoSlot(key, spec) {
    if (!spec) return '';
    const d = demoState(key, spec); if (!d.frames.length) return '';
    return `<div class="demo-slot" data-slot="${key}">${d.open ? playerHtml(key) : `<button class="btn sm soft show-demo" data-act="demo-open" data-key="${key}">הראו לי צעד אחר צעד</button>`}</div>`;
  }
  function paintSlot(key) { const el = document.querySelector(`[data-slot="${key}"]`); if (el && demos.get(key)) el.innerHTML = playerHtml(key); }
  function demoMove(key, to) {
    const d = demos.get(key); if (!d) return;
    d.open = true; d.i = Math.max(0, Math.min(d.frames.length - 1, to(d))); SFX.tap(); paintSlot(key);
  }
  function labHtml() {
    const lab = E.angleLab(state.lab.deg, state.lab.paper);
    return `<div class="lab"><h3>נסו בעצמכם: פתחו וסגרו את הזווית</h3>
      <div class="lab-pic" id="lab-pic">${lab.html}</div>
      <p class="lab-name">זו <b id="lab-name">זווית ${lab.name}</b></p>
      <input class="lab-range" id="lab-range" type="range" dir="ltr" min="10" max="180" step="5" value="${state.lab.deg}" aria-label="גודל הזווית">
      <div class="lab-ends" dir="ltr" aria-hidden="true"><span>סגורה</span><span>פתוחה</span></div>
      <label class="lab-check"><input type="checkbox" id="lab-paper" ${state.lab.paper ? 'checked' : ''}> להניח פינה של דף על הזווית</label></div>`;
  }

  /* ---------- home */
  function topicCard(t) {
    const s = store.topics[t.id], best = s && s.rounds ? s.best : null;
    return `<button class="tcard" data-act="topic" data-id="${t.id}" style="--c:${t.color}">
      <span class="tico">${t.icon}</span>
      <span class="ttext"><b>${t.title}</b><small>${t.sub}</small>${best != null ? `<em>השיא שלכם: ${best}%</em>` : ''}</span>
      ${best != null ? stars(starCount(best)) : ''}
    </button>`;
  }
  function homeView() {
    const d = daysLeft();
    return `
    <header class="hero">
      <div class="hero-top"><span class="brand">${LOGO}מתכוננים למבחן</span>${soundBtn()}</div>
      <h1>חשבון וגאומטריה</h1>
      <p>כיתה ג׳ · מתרגלים את כל נושאי המבחן</p>
      ${d != null ? `<span class="count">${d === 0 ? 'המבחן היום — בהצלחה!' : d === 1 ? 'המבחן מחר — בהצלחה!' : `עוד ${d} ימים למבחן`}</span>` : ''}
    </header>
    <section class="card big">
      <h2>מבחן לדוגמה</h2>
      <p>20 שאלות מכל הנושאים. בכל פעם מקבלים שאלות חדשות.</p>
      <div class="row">
        <button class="btn primary" data-act="all" data-mode="train">אימון עם הסברים</button>
        <button class="btn ghost" data-act="all" data-mode="exam">כמו במבחן אמיתי</button>
      </div>
      ${store.all ? `<p class="best">השיא שלכם במבחן לדוגמה: ${store.all}%</p>` : ''}
    </section>
    <h2 class="sec">חשבון</h2>
    <div class="grid">${E.TOPICS.filter(t => t.group === 'math').map(topicCard).join('')}</div>
    <h2 class="sec">גאומטריה</h2>
    <div class="grid">${E.TOPICS.filter(t => t.group === 'geo').map(topicCard).join('')}</div>
    <footer class="foot"><b>להורים:</b> הדף מתרגל את נושאי המבחן בחשבון ובגאומטריה לכיתה ג׳. השאלות נוצרות מחדש בכל פעם, ולכל שאלה יש רמז והסבר מלא. אין הרשמה ולא נאסף שום מידע: התוצאות נשמרות רק במכשיר הזה.</footer>`;
  }

  /* ---------- a topic: what to remember, then start */
  function topicView() {
    const t = TOPIC[state.topic], s = E.SHEETS[t.id](), list = E.sheetDemos(t.id), sh = state.sheet;
    if (list.length && !sh.spec) sh.spec = list[sh.tab].make();
    if (list.length) demoState('sheet', sh.spec).open = true;
    const showPart = !list.length ? '' : `
      <h2 class="show-title">רואים איך עושים את זה — צעד אחר צעד</h2>
      ${list.length > 1 ? `<div class="tabs" role="tablist">${list.map((x, i) => `<button class="tab${i === sh.tab ? ' on' : ''}" role="tab" aria-selected="${i === sh.tab}" data-act="sheet-tab" data-i="${i}">${x.title}</button>`).join('')}</div>` : ''}
      <div class="demo-slot" data-slot="sheet">${playerHtml('sheet')}</div>
      <button class="btn sm soft another" data-act="sheet-new">דוגמה אחרת</button>
      ${t.id === 'angles' ? labHtml() : ''}`;
    return `
    <div class="bar"><button class="back" data-act="home">חזרה</button></div>
    <section class="card sheet" style="--c:${t.color}">
      <div class="sheet-head"><span class="tico">${t.icon}</span><div><h1>${t.title}</h1><p>${t.sub}</p></div></div>
      <h2>נזכרים לפני שמתחילים</h2>
      <ul class="points">${s.points.map(p => `<li>${p}</li>`).join('')}</ul>
      ${s.pics ? `<div class="sheet-pics">${s.pics}</div>` : ''}
      ${showPart}
      <div class="row">
        <button class="btn primary" data-act="go" data-n="10">מתחילים! 10 שאלות</button>
        <button class="btn ghost" data-act="go" data-n="20">20 שאלות</button>
      </div>
    </section>`;
  }

  /* ---------- a question */
  const answerHtml = (q, v) => { if (q.kind === 'num') return `<bdi class="m">${E.format(v)}</bdi>`; const o = q.options.find(x => x.v === v); return o ? (o.pic ? `ציור ${o.v}` : o.html) : ''; };
  function questionBody(q, small) {
    const e = q.expr ? plain(q.expr.replace(/<i class="(box|circ)"><\/i>/g, 'OO')) : '';
    return `<p class="prompt">${q.prompt}</p>${q.visual ? `<div class="visual">${q.visual}</div>` : ''}${q.expr ? `<div class="expr${e.length > (small ? 22 : 15) ? ' long' : ''}" style="--n:${Math.max(7, e.length)}">${q.expr}</div>` : ''}`;
  }
  function optionsHtml(q, s, locked) {
    const pics = q.options.some(o => o.pic), longest = Math.max(...q.options.map(o => plain(o.html).length));
    const cls = ['opts', `n${q.options.length}`, pics ? 'pics' : '', !pics && longest <= 2 ? 'tiny' : '', !pics && (q.long || longest > 11) ? 'long' : '', !pics && !q.long && longest > 6 && longest <= 11 ? 'mid' : ''].join(' ');
    return `<div class="${cls}">${q.options.map((o, i) => {
      const c = ['opt'];
      if (locked && o.v === q.answer) c.push('right');
      else if (s.wrong.includes(o.v) || (locked && s.given === o.v)) c.push('wrong');
      else if (s.given === o.v) c.push('sel');
      return `<button class="${c.join(' ')}" data-act="opt" data-i="${i}" ${locked || s.wrong.includes(o.v) ? 'disabled' : ''}>${o.pic ? `<span class="tag">${o.v}</span>` : ''}${o.html}</button>`;
    }).join('')}</div>`;
  }
  function numHtml(q, s, locked) {
    const cls = locked ? (s.ok ? ' right' : ' wrong') : '';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'clear'];
    return `<div class="numline"><span class="numbox${cls}" id="numbox" aria-live="polite">${s.given}</span></div>` + (locked ? '' :
      `<div class="pad">${keys.map(k => `<button class="key${k.length > 1 ? ' fn' : ''}" data-act="key" data-k="${k}" aria-label="${k === 'back' ? 'מחיקת ספרה' : k === 'clear' ? 'ניקוי' : k}">${k === 'back' ? '⌫' : k === 'clear' ? 'נקה' : k}</button>`).join('')}</div>`);
  }
  function solutionHtml(q, key) { return `<div class="sol"><h3>כך פותרים</h3>${q.solution}${key ? demoSlot(key, q.demo) : ''}</div>`; }

  function quizView() {
    const r = state.run, q = r.qs[r.i], s = r.st[r.i], exam = r.mode === 'exam', t = TOPIC[q.topic], last = r.i === r.qs.length - 1;
    const locked = s.done && !exam, doneCount = r.i + (locked ? 1 : 0);
    let fb = '';
    if (!exam) {
      if (locked && s.ok) fb = `<div class="fb" role="status"><b>${s.first ? pick(PRAISE) : 'יפה! הצלחתם בניסיון השני.'}</b><details class="more"><summary>רוצים לראות את ההסבר?</summary>${solutionHtml(q, `q${r.i}`)}</details></div>`;
      else if (locked) fb = `<div class="fb bad" role="status"><b>לא נורא, לומדים מזה!</b>התשובה הנכונה: <b style="display:inline">${answerHtml(q, q.answer)}</b>${solutionHtml(q, `q${r.i}`)}</div>`;
      else if (s.retry) fb = `<div class="note" role="status"><b>עוד לא... נסו שוב!</b>רמז: ${q.hint}</div>`;
      else if (s.hint) fb = `<div class="note" role="status"><b>רמז</b>${q.hint}</div>`;
    }
    let actions;
    if (exam) actions = `${r.i > 0 ? '<button class="btn" data-act="prev">הקודמת</button>' : ''}<button class="btn primary" data-act="${last ? 'submit' : 'next'}">${last ? 'סיום והגשה' : 'הבאה'}</button>`;
    else if (locked) actions = `<button class="btn primary" data-act="next">${last ? 'לסיכום' : 'לשאלה הבאה'}</button>`;
    else actions = `${s.hint || s.retry ? '' : '<button class="btn soft hint" data-act="hint">רמז</button>'}<button class="btn primary" data-act="check">בדיקה</button>`;
    return `
    <div class="qbar">
      <button class="icon-btn" data-act="exit" aria-label="יציאה מהתרגול">✕</button>
      <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${r.qs.length}" aria-valuenow="${doneCount}"><i style="width:${(exam ? r.i + 1 : doneCount) / r.qs.length * 100}%"></i></div>
      <span class="qcount">שאלה ${r.i + 1} מתוך ${r.qs.length}</span>
    </div>
    <article class="card q${state.fresh ? ' enter' : ''}">
      ${exam ? '<span class="mode-note">מצב מבחן: בודקים בסוף</span>' : ''}
      <span class="chip" style="--c:${t.color}">${t.title}</span>
      ${questionBody(q)}
      ${q.kind === 'choice' ? optionsHtml(q, s, locked) : numHtml(q, s, locked)}
      ${fb}
      <div class="actions">${actions}</div>
    </article>`;
  }

  const cur = () => { const r = state.run; return [r, r.qs[r.i], r.st[r.i]]; };
  function choose(i) { const [r, q, s] = cur(); if ((s.done && r.mode !== 'exam') || !q.options[i] || s.wrong.includes(q.options[i].v)) return; s.given = q.options[i].v; SFX.tap(); repaint(); }
  function press(k) {
    const [r, q, s] = cur(); if (q.kind !== 'num' || (s.done && r.mode !== 'exam')) return;
    if (k === 'back') s.given = s.given.slice(0, -1); else if (k === 'clear') s.given = ''; else if (s.given.length < 4) s.given += k;
    const box = document.getElementById('numbox'); if (box) box.textContent = s.given;
    SFX.tap();
  }
  function check() {
    const [, q, s] = cur();
    if (s.done) return;
    if (s.given === '') { const el = document.querySelector(q.kind === 'num' ? '.numbox' : '.opts'); if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); } return; }
    s.tries++;
    if (E.isCorrect(q, s.given)) { s.done = true; s.ok = true; s.first = s.tries === 1; SFX.ok(); }
    else {
      SFX.bad();
      // one more try, unless there is nothing left to choose from
      if (s.tries < 2 && !(q.kind === 'choice' && q.options.length <= 2)) { s.retry = true; if (q.kind === 'choice') s.wrong.push(s.given); s.last = s.given; s.given = ''; }
      else { s.done = true; s.ok = false; }
    }
    repaint();
    if (s.done) { const b = document.querySelector('[data-act="next"]'); if (b) b.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  function next() { const r = state.run; if (r.i < r.qs.length - 1) { r.i++; state.fresh = true; render(); window.scrollTo(0, 0); } else finish(); }
  function prev() { const r = state.run; if (r.i > 0) { r.i--; state.fresh = true; render(); window.scrollTo(0, 0); } }
  function submit() {
    const r = state.run, empty = r.st.filter(s => s.given === '').length;
    if (empty) ask(empty === 1 ? 'נשארה שאלה אחת בלי תשובה. להגיש בכל זאת?' : `נשארו ${empty} שאלות בלי תשובה. להגיש בכל זאת?`, 'כן, להגיש', 'לחזור לשאלות', finish); else finish();
  }
  function finish() {
    const r = state.run;
    if (r.mode === 'exam') r.st.forEach((s, i) => { s.done = true; s.ok = s.first = E.isCorrect(r.qs[i], s.given); });
    r.seconds = Math.round((Date.now() - r.t0) / 1000);
    r.score = r.st.filter(s => s.first).length; r.pct = Math.round(r.score / r.qs.length * 100);
    r.qs.forEach((q, i) => { const t = store.topics[q.topic] = store.topics[q.topic] || { total: 0, right: 0, best: 0, rounds: 0 }; t.total++; if (r.st[i].first) t.right++; });
    if (r.topics === 'all') store.all = Math.max(store.all || 0, r.pct);
    else if (r.topics.length === 1) { const t = store.topics[r.topics[0]]; t.best = Math.max(t.best || 0, r.pct); t.rounds = (t.rounds || 0) + 1; }
    store.rounds = (store.rounds || 0) + 1; save();
    demos.clear(); state.view = 'done'; state.fresh = true; render(); window.scrollTo(0, 0);
    if (r.pct >= 70) SFX.win();
  }

  /* ---------- the end of a round */
  function doneView() {
    const r = state.run, n = r.qs.length, second = r.st.filter(s => s.ok && !s.first).length, weak = [...new Set(r.qs.filter((q, i) => !r.st[i].first).map(q => q.topic))];
    const msg = r.pct === 100 ? 'מושלם! כל התשובות נכונות!' : r.pct >= 90 ? 'מצוין! אתם מוכנים למבחן.' : r.pct >= 70 ? 'יפה מאוד! עוד קצת תרגול ואתם שם.' : r.pct >= 50 ? 'התקדמתם! כדאי לתרגל עוד את הנושאים הקשים.' : 'לא נורא — כל תרגול מקדם. נסו שוב!';
    const mins = Math.floor(r.seconds / 60), secs = r.seconds % 60;
    const time = [mins === 1 ? 'דקה' : mins ? `${mins} דקות` : '', secs === 1 ? 'שנייה' : `${secs} שניות`].filter(Boolean).join(' ו־');
    const ids = [...new Set(r.qs.map(q => q.topic))];
    const byTopic = ids.length > 1 ? `<div class="by-topic">${ids.map(id => { const idx = r.qs.map((q, i) => q.topic === id ? i : -1).filter(i => i >= 0), ok = idx.filter(i => r.st[i].first).length; return `<div class="bt" style="--c:${TOPIC[id].color}"><span>${TOPIC[id].title}</span><span><bdi>${ok} / ${idx.length}</bdi></span><i><u style="width:${ok / idx.length * 100}%"></u></i></div>`; }).join('')}</div>` : '';
    const review = r.qs.map((q, i) => {
      const s = r.st[i], cls = s.first ? '' : s.ok ? ' half' : ' bad', given = r.mode === 'exam' ? s.given : (s.ok ? q.answer : s.given || s.last || '');
      return `<details class="rev${cls}"><summary><span class="mk">${s.first ? '✓' : s.ok ? '½' : '✗'}</span><span class="rt">${i + 1}. ${plain(q.prompt)}${q.expr ? ` <bdi class="m">${q.expr}</bdi>` : ''}</span><span class="arrow">‹</span></summary>
        <div class="rev-body">${questionBody(q, true)}
          <div class="ans"><span class="${s.ok ? '' : 'no'}">התשובה שלכם: <b>${given !== '' ? answerHtml(q, given) : 'לא עניתם'}</b></span>${s.ok ? '' : `<span>התשובה הנכונה: <b>${answerHtml(q, q.answer)}</b></span>`}</div>
          ${s.ok && !s.first ? '<p><small>הצלחתם בניסיון השני.</small></p>' : ''}
          ${solutionHtml(q, `r${i}`)}</div></details>`;
    }).join('');
    const confetti = r.pct >= 80 ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 40 }, (_, i) => `<i style="left:${Math.round(Math.random() * 100)}%;background:${['#6c4fe0', '#19b8a2', '#ffc93c', '#ff7a59', '#ff6fa5', '#3fa9f5'][i % 6]};animation-delay:${(Math.random() * .9).toFixed(2)}s"></i>`).join('')}</div>` : '';
    return `${confetti}
    <section class="card done">
      <div class="ring" style="--p:${r.pct}"><div><b>${r.score} / ${n}</b><small>${r.pct}%</small></div></div>
      ${stars(starCount(r.pct))}
      <h1>${msg}</h1>
      <p>עניתם נכון על ${r.score} מתוך ${n} שאלות${second ? `, ועוד ${second} בניסיון השני` : ''}. זמן: ${time}.</p>
      ${byTopic}
      <div class="row" style="margin-top:18px">
        <button class="btn primary" data-act="again">סיבוב חדש, שאלות חדשות</button>
        ${weak.length && !(weak.length === 1 && r.topics !== 'all' && r.topics.length === 1) ? '<button class="btn soft" data-act="weak">לתרגל את מה שהיה קשה</button>' : ''}
        <button class="btn" data-act="home">לדף הראשי</button>
      </div>
    </section>
    <h2 class="sec">כל השאלות וההסברים</h2>
    <div class="review">${review}</div>`;
  }

  /* ---------- a small question to the child (leave? hand in?) */
  function ask(text, yes, no, onYes) { state.modal = { text, yes, no, onYes }; paintModal(); }
  function askExit() { ask('לצאת מהתרגול? התשובות של הסיבוב הזה לא יישמרו.', 'כן, לצאת', 'להמשיך לתרגל', () => { state.view = 'home'; state.run = null; state.fresh = true; render(); window.scrollTo(0, 0); }); }
  function paintModal() {
    const old = document.querySelector('.modal'); if (old) old.remove();
    if (!state.modal) return;
    const m = document.createElement('div'); m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    m.innerHTML = `<div class="card"><p>${state.modal.text}</p><div class="row"><button class="btn" data-act="modal-yes">${state.modal.yes}</button><button class="btn primary" data-act="modal-no">${state.modal.no}</button></div></div>`;
    document.body.appendChild(m); m.querySelector('[data-act="modal-no"]').focus();
  }

  /* ---------- every kind of question on one page, with its hint and solution: open the page with ?gallery=mul (or ?gallery=all).
     ?gallery=demos lays out every step of every demonstration of the summary sheets. &open=1 opens the demonstrations of the questions. */
  function demosGallery() {
    return E.TOPICS.map(t => `<h2 class="sec">${t.title}</h2>` + E.sheetDemos(t.id).map(d => { const fr = E.demo(d.make()) || []; return `<h3 class="demo-name">${d.title}</h3><div class="demo-frames">${fr.map((x, i) => `<div class="demo"><div class="demo-stage">${x.html}</div><p class="demo-say">${x.say}</p><span class="demo-count">צעד ${i + 1} מתוך ${fr.length}</span></div>`).join('')}</div>`; }).join('') + (t.id === 'angles' ? labHtml() : '')).join('');
  }
  function galleryView() {
    if (state.gallery === 'demos') return demosGallery();
    let seq = 0;
    const want = state.gallery, blank = { given: '', wrong: [] }, reps = Number(new URLSearchParams(location.search).get('n')) || 1;
    return E.TOPICS.filter(t => want === 'all' || want === t.id).map(t => `<h2 class="sec">${t.title}</h2><div class="gallery">${E.generators[t.id].map(g =>
      Array.from({ length: reps }, () => { const q = E.makeBy(t.id, g[1]); return `<article class="card q"><span class="chip" style="--c:${t.color}">${t.id} · ${g[1]}</span>${questionBody(q)}${q.kind === 'choice' ? optionsHtml(q, blank, false) : `<div class="numline"><span class="numbox">${E.format(q.answer)}</span></div>`}<div class="note"><b>רמז</b>${q.hint}</div><div class="fb"><b>${answerHtml(q, q.answer)}</b>${solutionHtml(q, `g${seq++}`)}</div></article>`; }).join('')).join('')}</div>`).join('');
  }

  /* ---------- painting and events */
  const VIEWS = { home: homeView, topic: topicView, quiz: quizView, done: doneView, gallery: galleryView };
  function render() { app.innerHTML = VIEWS[state.view](); state.fresh = false; paintModal(); }
  function repaint() { const y = window.scrollY; state.fresh = false; render(); window.scrollTo(0, y); }

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'modal-yes') { const m = state.modal; state.modal = null; paintModal(); if (m && m.onYes) m.onYes(); return; }
    if (act === 'modal-no') { state.modal = null; paintModal(); return; }
    if (state.modal) return;
    switch (act) {
      case 'sound': store.sound = !store.sound; save(); if (store.sound) SFX.ok(); repaint(); break;
      case 'home': demos.clear(); state.view = 'home'; state.fresh = true; render(); window.scrollTo(0, 0); break;
      case 'demo-open': demoMove(b.dataset.key, () => 0); break;
      case 'demo-next': demoMove(b.dataset.key, d => d.i + 1); break;
      case 'demo-prev': demoMove(b.dataset.key, d => d.i - 1); break;
      case 'demo-first': demoMove(b.dataset.key, () => 0); break;
      case 'sheet-tab': SFX.tap(); state.sheet = { tab: Number(b.dataset.i), spec: null }; repaint(); break;
      case 'sheet-new': SFX.tap(); state.sheet.spec = null; repaint(); break;
      case 'topic': SFX.tap(); go('topic', b.dataset.id); break;
      case 'go': SFX.tap(); start([state.topic], Number(b.dataset.n), 'train'); break;
      case 'all': SFX.tap(); start('all', 20, b.dataset.mode); break;
      case 'opt': choose(Number(b.dataset.i)); break;
      case 'key': press(b.dataset.k); break;
      case 'hint': { const [, , s] = cur(); s.hint = true; repaint(); break; }
      case 'check': check(); break;
      case 'next': next(); break;
      case 'prev': prev(); break;
      case 'submit': submit(); break;
      case 'exit': askExit(); break;
      case 'again': { const r = state.run; start(r.topics, r.count, r.mode); break; }
      case 'weak': { const r = state.run; start([...new Set(r.qs.filter((q, i) => !r.st[i].first).map(q => q.topic))], 10, 'train'); break; }
    }
  });
  // the live angle of the angles sheet
  document.addEventListener('input', ev => {
    const id = ev.target && ev.target.id; if (id !== 'lab-range' && id !== 'lab-paper') return;
    if (id === 'lab-range') state.lab.deg = Number(ev.target.value); else state.lab.paper = ev.target.checked;
    const lab = E.angleLab(state.lab.deg, state.lab.paper), pic = document.getElementById('lab-pic'), name = document.getElementById('lab-name');
    if (pic) pic.innerHTML = lab.html;
    if (name) name.textContent = `זווית ${lab.name}`;
  });
  document.addEventListener('keydown', ev => {
    if (state.modal) { if (ev.key === 'Escape') { state.modal = null; paintModal(); } return; }
    if (state.view !== 'quiz' || ev.ctrlKey || ev.metaKey || ev.altKey || (ev.target && ev.target.tagName === 'INPUT')) return;
    const [r, q, s] = cur(), exam = r.mode === 'exam', onButton = ev.target && ev.target.tagName === 'BUTTON';
    if (ev.key === 'Enter') { if (onButton) return; ev.preventDefault(); if (exam) (r.i === r.qs.length - 1 ? submit : next)(); else if (s.done) next(); else check(); return; }
    if (ev.key === 'Escape') { askExit(); return; }
    if (s.done && !exam) return;
    if (q.kind === 'num') { if (/^\d$/.test(ev.key)) press(ev.key); else if (ev.key === 'Backspace') { ev.preventDefault(); press('back'); } }
    else if (/^[1-5]$/.test(ev.key)) choose(Number(ev.key) - 1);
  });

  state.gallery = new URLSearchParams(location.search).get('gallery');
  if (state.gallery) { state.view = 'gallery'; app.style.maxWidth = 'none'; }
  // Where the page is shown inside a viewer that reloads it on a new version (window.claude.hot), the round in progress is handed over.
  const hot = window.claude && window.claude.hot;
  function boot(saved) { if (saved && saved.run && VIEWS[saved.view]) { state.view = saved.view; state.topic = saved.topic; state.run = saved.run; } render(); }
  if (hot && hot.snapshot) hot.snapshot(() => ({ view: state.view === 'gallery' ? 'home' : state.view, topic: state.topic, run: state.run }));
  if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
})();
