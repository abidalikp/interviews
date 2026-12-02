(() => {
  const STORAGE_KEY = 'cuecard_data_v1';
  const THEME_KEY = 'cuecard_theme';

  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const todayISO = () => new Date().toISOString().slice(0, 10);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function defaultData() {
    const discoveryId = uid();
    const screenId = uid();
    return {
      scripts: [
        {
          id: discoveryId,
          name: 'User Discovery Interview',
          updatedAt: Date.now(),
          questions: [
            'Can you walk me through the last time you ran into this problem?',
            'What part of that process felt most frustrating or time-consuming?',
            'What tools or workarounds are you currently using to handle it?',
            'If you could wave a magic wand and fix one step, what would it be?',
            'Is there anything else you expected me to ask about your workflow?'
          ]
        },
        {
          id: screenId,
          name: 'First-Round Candidate Screen',
          updatedAt: Date.now(),
          questions: [
            'What drew you to this role right now?',
            'Tell me about a project you led recently that you are proud of.',
            'What kind of team environment helps you do your best work?',
            'What questions do you have for me about the team or role?'
          ]
        }
      ],
      interviews: [
        {
          id: uid(),
          person: 'Sample: Jordan Lee',
          role: 'User Discovery',
          date: todayISO(),
          scriptId: discoveryId,
          scriptName: 'User Discovery Interview',
          status: 'upcoming',
          currentIndex: 0,
          generalNotes: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          items: [
            { question: 'Can you walk me through the last time you ran into this problem?', answer: '' },
            { question: 'What part of that process felt most frustrating or time-consuming?', answer: '' },
            { question: 'What tools or workarounds are you currently using to handle it?', answer: '' },
            { question: 'If you could wave a magic wand and fix one step, what would it be?', answer: '' },
            { question: 'Is there anything else you expected me to ask about your workflow?', answer: '' }
          ]
        }
      ]
    };
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = defaultData();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.scripts) || !Array.isArray(parsed.interviews)) {
        throw new Error('Invalid storage shape');
      }
      return parsed;
    } catch {
      const seed = defaultData();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
  }

  let state = loadData();
  let activeFilter = 'all';
  let activeLiveInterviewId = null;
  let activeReviewInterviewId = null;
  let editorQuestions = [];
  let wakeLock = null;
  let toastTimer = null;

  function saveData() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, 2400);
  }

  /* ================= THEME ================= */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#111113' : '#f7f6f2');
    localStorage.setItem(THEME_KEY, theme);
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      applyTheme('dark');
    } else {
      applyTheme('light');
    }
  }

  /* ================= WAKE LOCK (LIVE MODE) ================= */
  async function requestWakeLock() {
    const pill = document.getElementById('live-wake-pill');
    if (!('wakeLock' in navigator)) {
      pill.classList.add('hidden');
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      pill.classList.remove('hidden');
      wakeLock.addEventListener('release', () => {
        pill.classList.add('hidden');
      });
    } catch {
      pill.classList.add('hidden');
    }
  }

  async function releaseWakeLock() {
    const pill = document.getElementById('live-wake-pill');
    pill.classList.add('hidden');
    if (wakeLock) {
      try {
        await wakeLock.release();
      } catch {
        // ignore
      }
      wakeLock = null;
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && activeLiveInterviewId) {
      requestWakeLock();
    }
  });

  /* ================= VIEW NAVIGATION ================= */
  function showView(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(viewId).classList.add('active');
    window.scrollTo(0, 0);
  }

  function openModal(id) {
    document.getElementById(id).classList.remove('hidden');
  }

  function closeModal(id) {
    document.getElementById(id).classList.add('hidden');
  }

  /* ================= HELPERS ================= */
  function getInterview(id) {
    return state.interviews.find(i => i.id === id);
  }

  function getScript(id) {
    return state.scripts.find(s => s.id === id);
  }

  function statusLabel(status) {
    if (status === 'completed') return 'Completed';
    if (status === 'needs-notes') return 'Needs Answers';
    return 'Ready / Live';
  }

  function answeredStats(interview) {
    const total = interview.items.length;
    const answered = interview.items.filter(it => it.answer && it.answer.trim().length > 0).length;
    return { answered, total };
  }

  function formatDate(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-').map(Number);
    if (!y || !m || !d) return iso;
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  }

  /* ================= RENDER HOME ================= */
  function renderInterviews() {
    const container = document.getElementById('interviews-list');
    const filtered = state.interviews
      .slice()
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .filter(iv => activeFilter === 'all' || iv.status === activeFilter);

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>${activeFilter === 'all' ? 'No interviews yet' : 'Nothing in this filter'}</h3>
          <p>${activeFilter === 'all'
            ? 'Create an interview from a script to view one question at a time while talking.'
            : 'Try switching filters or create a new interview.'}</p>
          ${activeFilter === 'all' ? '<button class="btn btn-primary" type="button" id="empty-new-interview">+ New Interview</button>' : ''}
        </div>
      `;
      const emptyBtn = document.getElementById('empty-new-interview');
      if (emptyBtn) emptyBtn.addEventListener('click', () => openInterviewModal());
      return;
    }

    container.innerHTML = filtered.map(iv => {
      const { answered, total } = answeredStats(iv);
      const subtitleParts = [
        iv.role ? escapeHtml(iv.role) : null,
        iv.date ? escapeHtml(formatDate(iv.date)) : null,
        iv.scriptName ? escapeHtml(iv.scriptName) : null
      ].filter(Boolean);

      return `
        <article class="card item-card" data-interview-id="${escapeHtml(iv.id)}">
          <div class="item-card-top">
            <div>
              <h3 class="item-title">${escapeHtml(iv.person)}</h3>
              <div class="item-meta">
                ${subtitleParts.map(p => `<span>${p}</span>`).join('')}
                <span>${answered}/${total} answered</span>
              </div>
            </div>
            <span class="status-badge status-${escapeHtml(iv.status)}">${statusLabel(iv.status)}</span>
          </div>
          <div class="item-actions">
            <div class="item-actions-left">
              <button class="btn btn-primary btn-sm" data-action="live" type="button">
                ${iv.status === 'upcoming' && iv.currentIndex > 0 ? `Resume Q${iv.currentIndex + 1}` : 'Interview Live'}
              </button>
              <button class="btn btn-secondary btn-sm" data-action="review" type="button">
                ${iv.status === 'completed' ? 'View Answers' : 'Fill Answers'}
              </button>
            </div>
            <div class="item-actions-right">
              <button class="btn-danger-ghost" data-action="edit" type="button">Edit</button>
              <button class="btn-danger-ghost" data-action="delete" type="button">Delete</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderScripts() {
    const container = document.getElementById('scripts-list');
    if (state.scripts.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No scripts yet</h3>
          <p>Create a reusable list of interview questions.</p>
          <button class="btn btn-primary" type="button" id="empty-new-script">+ New Script</button>
        </div>
      `;
      document.getElementById('empty-new-script').addEventListener('click', () => openScriptModal());
      return;
    }

    container.innerHTML = state.scripts.map(sc => {
      const preview = sc.questions[0] ? escapeHtml(sc.questions[0]) : 'No questions yet';
      return `
        <article class="card item-card" data-script-id="${escapeHtml(sc.id)}">
          <div class="item-card-top">
            <div>
              <h3 class="item-title">${escapeHtml(sc.name)}</h3>
              <div class="item-meta">
                <span>${sc.questions.length} ${sc.questions.length === 1 ? 'question' : 'questions'}</span>
                <span>First: “${preview}”</span>
              </div>
            </div>
          </div>
          <div class="item-actions">
            <div class="item-actions-left">
              <button class="btn btn-primary btn-sm" data-action="use-script" type="button">Start Interview</button>
              <button class="btn btn-secondary btn-sm" data-action="edit-script" type="button">Edit Questions</button>
            </div>
            <div class="item-actions-right">
              <button class="btn-danger-ghost" data-action="duplicate-script" type="button">Duplicate</button>
              <button class="btn-danger-ghost" data-action="delete-script" type="button">Delete</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  /* ================= LIVE INTERVIEW MODE ================= */
  function startLiveInterview(interviewId, startIndex) {
    const iv = getInterview(interviewId);
    if (!iv) return;
    if (!iv.items.length) {
      showToast('This interview has no questions.');
      return;
    }
    activeLiveInterviewId = interviewId;
    if (typeof startIndex === 'number') {
      iv.currentIndex = Math.max(0, Math.min(startIndex, iv.items.length - 1));
      saveData();
    }
    renderLiveQuestion();
    showView('view-live');
    requestWakeLock();
  }

  function exitLiveInterview() {
    activeLiveInterviewId = null;
    releaseWakeLock();
    renderInterviews();
    showView('view-home');
  }

  function renderLiveQuestion() {
    const iv = getInterview(activeLiveInterviewId);
    if (!iv) return;
    const total = iv.items.length;
    const idx = Math.max(0, Math.min(iv.currentIndex || 0, total - 1));
    iv.currentIndex = idx;

    document.getElementById('live-title').textContent = iv.person;
    document.getElementById('live-counter').textContent = `${idx + 1} / ${total}`;
    document.getElementById('live-q-label').textContent = `Question ${idx + 1} of ${total}`;
    document.getElementById('live-question-text').textContent = iv.items[idx].question;

    const hint = document.getElementById('live-question-hint');
    if (idx === total - 1) {
      hint.textContent = 'Last question — tap Finish to log your answers afterwards.';
      hint.classList.remove('hidden');
    } else {
      hint.classList.add('hidden');
    }

    const pct = total > 0 ? ((idx + 1) / total) * 100 : 0;
    document.getElementById('live-progress-bar').style.width = `${pct}%`;

    const prevBtn = document.getElementById('btn-live-prev');
    const nextBtn = document.getElementById('btn-live-next');
    const nextLabel = document.getElementById('live-next-label');

    prevBtn.disabled = idx === 0;
    if (idx === total - 1) {
      nextLabel.textContent = 'Finish';
      nextBtn.classList.add('is-finish');
    } else {
      nextLabel.textContent = 'Next';
      nextBtn.classList.remove('is-finish');
    }
  }

  function moveLive(delta) {
    const iv = getInterview(activeLiveInterviewId);
    if (!iv) return;
    const nextIdx = (iv.currentIndex || 0) + delta;

    if (nextIdx < 0) return;
    if (nextIdx >= iv.items.length) {
      // Finish live interview -> prompt post-interview answers
      if (iv.status === 'upcoming') {
        iv.status = 'needs-notes';
      }
      iv.currentIndex = 0;
      iv.updatedAt = Date.now();
      saveData();
      releaseWakeLock();
      const finishedId = iv.id;
      activeLiveInterviewId = null;
      openReviewView(finishedId);
      showToast('Interview finished — ready for your notes');
      return;
    }

    iv.currentIndex = nextIdx;
    iv.updatedAt = Date.now();
    saveData();
    renderLiveQuestion();
  }

  function openJumpModal() {
    const iv = getInterview(activeLiveInterviewId);
    if (!iv) return;
    const list = document.getElementById('jump-list');
    list.innerHTML = iv.items.map((item, idx) => `
      <button type="button" class="jump-item ${idx === iv.currentIndex ? 'current' : ''}" data-jump-idx="${idx}">
        <span class="jump-item-num">Q${idx + 1}</span>
        <span>${escapeHtml(item.question)}</span>
      </button>
    `).join('');
    openModal('modal-jump');
  }

  /* ================= POST-INTERVIEW REVIEW VIEW ================= */
  function autoSizeTextarea(ta) {
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(84, ta.scrollHeight)}px`;
  }

  function updateReviewCounters(iv) {
    const { answered, total } = answeredStats(iv);
    document.getElementById('review-answered-count').textContent = `${answered}/${total}`;
    const badge = document.getElementById('review-status-badge');
    badge.className = `status-badge status-${iv.status}`;
    badge.textContent = statusLabel(iv.status);

    const completeBtn = document.getElementById('btn-mark-complete');
    completeBtn.textContent = iv.status === 'completed' ? 'Reopen as Needs Answers' : 'Mark Completed';
  }

  function openReviewView(interviewId) {
    const iv = getInterview(interviewId);
    if (!iv) return;
    activeReviewInterviewId = interviewId;

    document.getElementById('review-title').textContent = iv.person;
    const meta = [iv.role, formatDate(iv.date), iv.scriptName].filter(Boolean).join(' • ');
    document.getElementById('review-meta').textContent = meta || 'Interview notes';

    const generalNotes = document.getElementById('review-general-notes');
    generalNotes.value = iv.generalNotes || '';

    const list = document.getElementById('review-questions-list');
    list.innerHTML = iv.items.map((item, idx) => {
      const hasAnswer = item.answer && item.answer.trim().length > 0;
      return `
        <div class="card qa-card">
          <div class="qa-card-header">
            <span class="qa-number">Question ${idx + 1}</span>
            <span class="qa-filled-dot ${hasAnswer ? 'filled' : ''}" data-dot-idx="${idx}" title="${hasAnswer ? 'Answered' : 'Not answered yet'}"></span>
          </div>
          <p class="qa-question">${escapeHtml(item.question)}</p>
          <textarea
            class="textarea qa-answer-input"
            data-q-idx="${idx}"
            rows="3"
            placeholder="Write the answer in your own words..."
          >${escapeHtml(item.answer || '')}</textarea>
        </div>
      `;
    }).join('');

    updateReviewCounters(iv);
    showView('view-review');

    requestAnimationFrame(() => {
      list.querySelectorAll('.qa-answer-input').forEach(autoSizeTextarea);
      autoSizeTextarea(generalNotes);
    });
  }

  /* ================= MODALS: INTERVIEW & SCRIPT ================= */
  function openInterviewModal(interviewId = null, preselectedScriptId = null) {
    const isEdit = Boolean(interviewId);
    const iv = isEdit ? getInterview(interviewId) : null;

    document.getElementById('modal-interview-title').textContent = isEdit ? 'Edit Interview' : 'New Interview';
    document.getElementById('interview-id').value = iv ? iv.id : '';
    document.getElementById('interview-person').value = iv ? iv.person : '';
    document.getElementById('interview-role').value = iv ? (iv.role || '') : '';
    document.getElementById('interview-date').value = iv ? (iv.date || todayISO()) : todayISO();

    const scriptWrap = document.getElementById('interview-script-select-wrap');
    const select = document.getElementById('interview-script-select');
    if (isEdit) {
      scriptWrap.classList.add('hidden');
    } else {
      scriptWrap.classList.remove('hidden');
      if (state.scripts.length === 0) {
        select.innerHTML = '<option value="">No scripts available — create one first</option>';
      } else {
        select.innerHTML = state.scripts.map(s =>
          `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} (${s.questions.length} Qs)</option>`
        ).join('');
        if (preselectedScriptId) select.value = preselectedScriptId;
      }
    }

    openModal('modal-interview');
    setTimeout(() => document.getElementById('interview-person').focus(), 40);
  }

  function renderScriptEditorQuestions() {
    const container = document.getElementById('script-questions-editor');
    container.innerHTML = editorQuestions.map((q, idx) => `
      <div class="q-edit-row" data-q-idx="${idx}">
        <span class="q-edit-num">${idx + 1}</span>
        <input type="text" class="q-edit-input" value="${escapeHtml(q)}" placeholder="Type question..." />
        <div class="q-edit-controls">
          <button type="button" class="icon-btn" data-q-act="up" title="Move up" ${idx === 0 ? 'disabled' : ''}>&#8593;</button>
          <button type="button" class="icon-btn" data-q-act="down" title="Move down" ${idx === editorQuestions.length - 1 ? 'disabled' : ''}>&#8595;</button>
          <button type="button" class="icon-btn" data-q-act="remove" title="Remove">&times;</button>
        </div>
      </div>
    `).join('');
  }

  function syncEditorInputs() {
    const inputs = document.querySelectorAll('#script-questions-editor .q-edit-input');
    editorQuestions = Array.from(inputs).map(inp => inp.value);
  }

  function openScriptModal(scriptId = null) {
    const sc = scriptId ? getScript(scriptId) : null;
    document.getElementById('modal-script-title').textContent = sc ? 'Edit Script' : 'New Script';
    document.getElementById('script-id').value = sc ? sc.id : '';
    document.getElementById('script-name').value = sc ? sc.name : '';
    document.getElementById('bulk-paste-box').classList.add('hidden');
    document.getElementById('bulk-questions-text').value = '';

    editorQuestions = sc ? sc.questions.slice() : [''];
    if (editorQuestions.length === 0) editorQuestions = [''];
    renderScriptEditorQuestions();
    openModal('modal-script');
    setTimeout(() => document.getElementById('script-name').focus(), 40);
  }

  /* ================= COPY & BACKUP ================= */
  async function copyInterviewAsMarkdown(iv) {
    const lines = [
      `# ${iv.person}`,
      [iv.role, formatDate(iv.date), iv.scriptName].filter(Boolean).join(' | '),
      ''
    ];
    if (iv.generalNotes && iv.generalNotes.trim()) {
      lines.push(`**Overall notes:** ${iv.generalNotes.trim()}`, '');
    }
    iv.items.forEach((item, idx) => {
      lines.push(`### ${idx + 1}. ${item.question}`);
      lines.push(item.answer && item.answer.trim() ? item.answer.trim() : '_No answer recorded yet._');
      lines.push('');
    });
    const text = lines.join('\n');

    try {
      await navigator.clipboard.writeText(text);
      showToast('Copied Q&A to clipboard');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('Copied Q&A to clipboard');
    }
  }

  /* ================= EVENT WIRING ================= */
  function bindEvents() {
    // Theme toggle
    document.getElementById('btn-theme').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    // Backup modal
    document.getElementById('btn-backup').addEventListener('click', () => openModal('modal-backup'));
    document.getElementById('btn-export-json').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cuecard-backup-${todayISO()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Backup downloaded');
    });

    document.getElementById('input-import-json').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed.scripts) || !Array.isArray(parsed.interviews)) {
          throw new Error('Invalid backup format');
        }
        state = parsed;
        saveData();
        renderInterviews();
        renderScripts();
        closeModal('modal-backup');
        showToast('Backup imported');
      } catch {
        showToast('Could not read backup file');
      } finally {
        e.target.value = '';
      }
    });

    // Tabs
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
        tab.classList.add('active');
        document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
      });
    });

    // Filters
    document.getElementById('interview-filters').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      activeFilter = chip.dataset.filter;
      document.querySelectorAll('#interview-filters .chip').forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      renderInterviews();
    });

    // New buttons
    document.getElementById('btn-new-interview').addEventListener('click', () => openInterviewModal());
    document.getElementById('btn-new-script').addEventListener('click', () => openScriptModal());

    // Interview card actions
    document.getElementById('interviews-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      const card = e.target.closest('[data-interview-id]');
      if (!btn || !card) return;
      const id = card.dataset.interviewId;
      const action = btn.dataset.action;

      if (action === 'live') startLiveInterview(id);
      if (action === 'review') openReviewView(id);
      if (action === 'edit') openInterviewModal(id);
      if (action === 'delete') {
        const iv = getInterview(id);
        if (iv && confirm(`Delete interview with "${iv.person}"?`)) {
          state.interviews = state.interviews.filter(item => item.id !== id);
          saveData();
          renderInterviews();
          showToast('Interview deleted');
        }
      }
    });

    // Script card actions
    document.getElementById('scripts-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      const card = e.target.closest('[data-script-id]');
      if (!btn || !card) return;
      const id = card.dataset.scriptId;
      const action = btn.dataset.action;
      const sc = getScript(id);
      if (!sc) return;

      if (action === 'use-script') openInterviewModal(null, id);
      if (action === 'edit-script') openScriptModal(id);
      if (action === 'duplicate-script') {
        state.scripts.unshift({
          id: uid(),
          name: `${sc.name} (Copy)`,
          questions: sc.questions.slice(),
          updatedAt: Date.now()
        });
        saveData();
        renderScripts();
        showToast('Script duplicated');
      }
      if (action === 'delete-script') {
        if (confirm(`Delete script "${sc.name}"? Existing interviews using it will keep their questions.`)) {
          state.scripts = state.scripts.filter(item => item.id !== id);
          saveData();
          renderScripts();
          showToast('Script deleted');
        }
      }
    });

    // Interview modal form
    document.getElementById('form-interview').addEventListener('submit', (e) => {
      e.preventDefault();
      const submitAction = e.submitter ? e.submitter.value : 'save';
      const id = document.getElementById('interview-id').value;
      const person = document.getElementById('interview-person').value.trim();
      const role = document.getElementById('interview-role').value.trim();
      const date = document.getElementById('interview-date').value || todayISO();

      if (!person) return;

      let targetId = id;
      if (id) {
        const iv = getInterview(id);
        if (iv) {
          iv.person = person;
          iv.role = role;
          iv.date = date;
          iv.updatedAt = Date.now();
        }
      } else {
        const scriptId = document.getElementById('interview-script-select').value;
        const sc = getScript(scriptId);
        if (!sc || sc.questions.length === 0) {
          showToast('Please select a script with at least 1 question');
          return;
        }
        targetId = uid();
        state.interviews.unshift({
          id: targetId,
          person,
          role,
          date,
          scriptId: sc.id,
          scriptName: sc.name,
          status: 'upcoming',
          currentIndex: 0,
          generalNotes: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          items: sc.questions.map(q => ({ question: q, answer: '' }))
        });
      }

      saveData();
      closeModal('modal-interview');
      renderInterviews();

      if (submitAction === 'start' && targetId) {
        startLiveInterview(targetId, id ? undefined : 0);
      } else {
        showToast('Interview saved');
      }
    });

    // Script editor events
    document.getElementById('btn-toggle-bulk').addEventListener('click', () => {
      document.getElementById('bulk-paste-box').classList.toggle('hidden');
    });

    document.getElementById('btn-apply-bulk').addEventListener('click', () => {
      syncEditorInputs();
      const raw = document.getElementById('bulk-questions-text').value;
      const lines = raw
        .split(/\r?\n/)
        .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
        .filter(Boolean);

      if (!lines.length) {
        showToast('Paste at least one line');
        return;
      }
      const existing = editorQuestions.filter(q => q.trim().length > 0);
      editorQuestions = existing.concat(lines);
      renderScriptEditorQuestions();
      document.getElementById('bulk-questions-text').value = '';
      document.getElementById('bulk-paste-box').classList.add('hidden');
      showToast(`Added ${lines.length} questions`);
    });

    document.getElementById('btn-add-script-q').addEventListener('click', () => {
      syncEditorInputs();
      editorQuestions.push('');
      renderScriptEditorQuestions();
      const inputs = document.querySelectorAll('#script-questions-editor .q-edit-input');
      if (inputs.length) inputs[inputs.length - 1].focus();
    });

    document.getElementById('script-questions-editor').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-q-act]');
      const row = e.target.closest('.q-edit-row');
      if (!btn || !row) return;
      syncEditorInputs();
      const idx = Number(row.dataset.qIdx);
      const act = btn.dataset.qAct;

      if (act === 'up' && idx > 0) {
        [editorQuestions[idx - 1], editorQuestions[idx]] = [editorQuestions[idx], editorQuestions[idx - 1]];
      } else if (act === 'down' && idx < editorQuestions.length - 1) {
        [editorQuestions[idx + 1], editorQuestions[idx]] = [editorQuestions[idx], editorQuestions[idx + 1]];
      } else if (act === 'remove') {
        if (editorQuestions.length === 1) {
          editorQuestions[0] = '';
        } else {
          editorQuestions.splice(idx, 1);
        }
      }
      renderScriptEditorQuestions();
    });

    document.getElementById('form-script').addEventListener('submit', (e) => {
      e.preventDefault();
      syncEditorInputs();
      const id = document.getElementById('script-id').value;
      const name = document.getElementById('script-name').value.trim();
      const questions = editorQuestions.map(q => q.trim()).filter(Boolean);

      if (!name) return;
      if (questions.length === 0) {
        showToast('Add at least 1 question');
        return;
      }

      if (id) {
        const sc = getScript(id);
        if (sc) {
          sc.name = name;
          sc.questions = questions;
          sc.updatedAt = Date.now();
        }
      } else {
        state.scripts.unshift({
          id: uid(),
          name,
          questions,
          updatedAt: Date.now()
        });
      }

      saveData();
      closeModal('modal-script');
      renderScripts();
      showToast('Script saved');
    });

    // Live mode buttons & swipe & keyboard
    document.getElementById('btn-live-exit').addEventListener('click', exitLiveInterview);
    document.getElementById('btn-live-prev').addEventListener('click', () => moveLive(-1));
    document.getElementById('btn-live-next').addEventListener('click', () => moveLive(1));
    document.getElementById('btn-live-jump').addEventListener('click', openJumpModal);

    document.getElementById('jump-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-jump-idx]');
      if (!btn) return;
      const iv = getInterview(activeLiveInterviewId);
      if (!iv) return;
      iv.currentIndex = Number(btn.dataset.jumpIdx);
      saveData();
      renderLiveQuestion();
      closeModal('modal-jump');
    });

    // Touch swipe on live stage
    let touchStartX = 0;
    let touchStartY = 0;
    const liveStage = document.getElementById('live-stage');
    liveStage.addEventListener('touchstart', (e) => {
      if (e.changedTouches.length !== 1) return;
      touchStartX = e.changedTouches[0].clientX;
      touchStartY = e.changedTouches[0].clientY;
    }, { passive: true });

    liveStage.addEventListener('touchend', (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0) moveLive(1);
        else moveLive(-1);
      }
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
      if (!activeLiveInterviewId) return;
      if (!document.getElementById('modal-jump').classList.contains('hidden')) {
        if (e.key === 'Escape') closeModal('modal-jump');
        return;
      }
      if (e.key === 'ArrowRight' || (e.key === ' ' && !e.target.closest('button'))) {
        e.preventDefault();
        moveLive(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        moveLive(-1);
      } else if (e.key === 'Escape') {
        exitLiveInterview();
      }
    });

    // Review mode events
    document.getElementById('btn-review-back').addEventListener('click', () => {
      activeReviewInterviewId = null;
      renderInterviews();
      showView('view-home');
    });

    document.getElementById('btn-review-live').addEventListener('click', () => {
      if (activeReviewInterviewId) startLiveInterview(activeReviewInterviewId, 0);
    });

    document.getElementById('btn-review-copy').addEventListener('click', () => {
      const iv = getInterview(activeReviewInterviewId);
      if (iv) copyInterviewAsMarkdown(iv);
    });

    document.getElementById('review-general-notes').addEventListener('input', (e) => {
      const iv = getInterview(activeReviewInterviewId);
      if (!iv) return;
      iv.generalNotes = e.target.value;
      iv.updatedAt = Date.now();
      autoSizeTextarea(e.target);
      saveData();
      document.getElementById('save-indicator').textContent = 'Saved just now';
    });

    document.getElementById('review-questions-list').addEventListener('input', (e) => {
      const ta = e.target.closest('.qa-answer-input');
      if (!ta) return;
      const iv = getInterview(activeReviewInterviewId);
      if (!iv) return;
      const idx = Number(ta.dataset.qIdx);
      iv.items[idx].answer = ta.value;
      if (iv.status === 'upcoming') iv.status = 'needs-notes';
      iv.updatedAt = Date.now();
      autoSizeTextarea(ta);
      saveData();

      const dot = document.querySelector(`[data-dot-idx="${idx}"]`);
      if (dot) dot.classList.toggle('filled', ta.value.trim().length > 0);
      updateReviewCounters(iv);
      document.getElementById('save-indicator').textContent = 'Saved just now';
    });

    document.getElementById('btn-mark-complete').addEventListener('click', () => {
      const iv = getInterview(activeReviewInterviewId);
      if (!iv) return;
      iv.status = iv.status === 'completed' ? 'needs-notes' : 'completed';
      iv.updatedAt = Date.now();
      saveData();
      updateReviewCounters(iv);
      showToast(iv.status === 'completed' ? 'Marked as completed' : 'Reopened for editing');
    });

    // Modal closing
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.add('hidden');
      });
    });
  }

  /* ================= INIT ================= */
  initTheme();
  bindEvents();
  renderInterviews();
  renderScripts();
})();
