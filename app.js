'use strict';

const BRIDGE_NAME = 'PATRIOT_MOCK_BRIDGE_V1';
const STORAGE_KEY = 'patriot_class10_mock_test_session_v2';
const ABCD = ['A', 'B', 'C', 'D'];
const appRoot = document.getElementById('app');
const apiFrame = document.getElementById('api-frame');
const pendingRequests = new Map();

let publicConfig = null;
let activeSession = null;
let timerInterval = null;
let dashboardData = null;
let dashboardTab = 'questions';
let dashboardKind = 'teacher';
let staffToken = '';
let selectedResultIndex = -1;
let busy = false;

window.addEventListener('message', function (event) {
  // Apps Script HtmlService may wrap the response in its own sandbox iframe.
  // In that case the message source is a nested frame, not api-frame itself.
  // Match the one-time requestId below instead of requiring a direct frame source.
  if (!apiFrame) return;
  const message = event.data || {};
  if (message.bridge !== BRIDGE_NAME || !message.requestId) return;
  const pending = pendingRequests.get(message.requestId);
  if (!pending) return;
  clearTimeout(pending.timeout);
  pendingRequests.delete(message.requestId);
  if (message.ok) pending.resolve(message.data);
  else pending.reject(new Error(message.error || 'The server could not complete the request.'));
});

function apiCall(action, payload) {
  const url = String((window.MOCK_TEST_CONFIG || {}).apiUrl || '').trim();
  if (!url || url.indexOf('PASTE_YOUR_') === 0) {
    return Promise.reject(new Error('Apps Script URL is not configured. Open github-pages/config.js and paste the deployed /exec URL.'));
  }
  const requestId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2);
  return new Promise(function (resolve, reject) {
    const timeout = setTimeout(function () {
      pendingRequests.delete(requestId);
      reject(new Error('The server did not respond. Check the Apps Script deployment URL and access setting, then try again.'));
    }, 30000);
    pendingRequests.set(requestId, { resolve: resolve, reject: reject, timeout: timeout });

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = url;
    form.target = 'api-frame';
    form.style.display = 'none';
    addHiddenField(form, 'action', action);
    addHiddenField(form, 'requestId', requestId);
    addHiddenField(form, 'payload', JSON.stringify(payload || {}));
    document.body.appendChild(form);
    form.submit();
    window.setTimeout(function () { form.remove(); }, 1000);
  });
}

function addHiddenField(form, name, value) {
  const input = document.createElement('input');
  input.type = 'hidden'; input.name = name; input.value = value;
  form.appendChild(input);
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return (h ? String(h).padStart(2, '0') + ':' : '') + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}
function setConnection(online, text) {
  const el = document.getElementById('connection-state');
  if (!el) return;
  el.innerHTML = '<span class="status-dot ' + (online ? 'online' : 'offline') + '"></span>' + escapeHtml(text);
}
function setBusy(value) { busy = Boolean(value); }
function saveSession() {
  if (activeSession) localStorage.setItem(STORAGE_KEY, JSON.stringify(activeSession));
}
function clearSavedSession() {
  activeSession = null;
  localStorage.removeItem(STORAGE_KEY);
  stopTimer();
  document.body.classList.remove('exam-mode');
}
function loadSavedSession() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); }
  catch (error) { return null; }
}
function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}
function showError(message, backTarget) {
  stopTimer();
  appRoot.innerHTML = '<section class="panel form-card"><div class="form-error">' + escapeHtml(message) + '</div>' +
    '<div class="actions-row"><button class="btn btn-secondary" id="error-back">Back</button></div></section>';
  document.getElementById('error-back').addEventListener('click', function () {
    if (backTarget === 'home') renderHome(); else if (backTarget === 'login') renderLogin(dashboardKind); else renderHome();
  });
}

async function init() {
  try {
    publicConfig = await apiCall('getPublicConfig', {});
    setConnection(true, 'Connected');
    renderHome();
  } catch (error) {
    setConnection(false, 'Not connected');
    appRoot.innerHTML = '<section class="panel form-card"><h2>Unable to connect</h2>' +
      '<p>The portal files are loaded, but the Google Apps Script backend did not respond.</p>' +
      '<div class="form-error">' + escapeHtml(error.message) + '</div>' +
      '<p class="form-hint">Check the deployed Apps Script URL in config.js. The URL must end in <b>/exec</b>, not <b>/dev</b>.</p>' +
      '<button class="btn btn-primary" id="retry-connect">Try again</button></section>';
    document.getElementById('retry-connect').addEventListener('click', init);
  }
}

function renderHome() {
  stopTimer();
  document.body.classList.remove('exam-mode');
  const cfg = publicConfig || { totalQuestions: 0, maximumMarks: 0, sectionCount: 0, sections: [], testSeconds: 0, breakSeconds: 0 };
  const saved = loadSavedSession();
  const sectionCards = (cfg.sections || []).map(function (section) {
    return '<article class="section-card"><h3>' + escapeHtml(section.name) + '</h3>' +
      '<div class="muted">' + escapeHtml(section.subject) + '</div>' +
      '<div class="muted">' + escapeHtml((section.topics || []).join(' • ')) + '</div>' +
      '<div class="section-meta"><span>' + section.questionCount + ' questions</span><span>' + formatTime(section.durationSeconds) + '</span></div></article>';
  }).join('');

  appRoot.innerHTML = '<section class="hero"><div class="hero-kicker">CBSE • NCERT • CLASS X</div>' +
    '<h1>' + escapeHtml(cfg.title || 'Class 10 Board Exam Mock Test') + '</h1>' +
    '<p>Section-wise MCQ examination with individual question timers, shuffled questions and options, automatic marking, and detailed performance reports.</p></section>' +
    '<div class="stats-grid">' +
      statCard('Sections', cfg.sectionCount, 'Test sections') +
      statCard('Total questions', cfg.totalQuestions, 'One mark per question in the current bank') +
      statCard('Maximum marks', cfg.maximumMarks, 'Current question bank') +
      statCard('Test time', formatTime(cfg.testSeconds), 'Breaks: ' + formatTime(cfg.breakSeconds)) +
    '</div>' +
    '<div class="section-heading"><div><h2>Test sections</h2><p>Questions and topics loaded from the Google Sheet.</p></div></div>' +
    '<div class="section-list">' + (sectionCards || '<div class="empty-state">No active sections are available.</div>') + '</div>' +
    '<div class="action-grid">' +
      '<button class="btn btn-primary" id="start-student">Start Test (Student)</button>' +
      '<button class="btn btn-secondary" id="open-teacher">Subject Teachers</button>' +
      '<button class="btn btn-secondary" id="open-incharge">Incharge</button>' +
    '</div>' +
    (saved && saved.attemptId ? '<div class="notice">A test attempt is saved in this browser. You can resume it from the same device and browser.</div><button class="btn btn-quiet" id="resume-test">Resume saved test</button>' : '') +
    '<p class="form-hint" style="margin-top:18px">Students: use the same browser until the test is complete. Do not close or refresh the test window.</p>';

  document.getElementById('start-student').addEventListener('click', renderStudentForm);
  document.getElementById('open-teacher').addEventListener('click', function () { renderLogin('teacher'); });
  document.getElementById('open-incharge').addEventListener('click', function () { renderLogin('incharge'); });
  const resumeBtn = document.getElementById('resume-test');
  if (resumeBtn) resumeBtn.addEventListener('click', resumeSavedTest);
}
function statCard(label, value, note) {
  return '<div class="stat-card"><div class="stat-label">' + escapeHtml(label) + '</div><div class="stat-value">' + escapeHtml(value) + '</div><div class="stat-note">' + escapeHtml(note) + '</div></div>';
}

function renderStudentForm() {
  appRoot.innerHTML = '<section class="panel form-card"><h2>Student details</h2><p>Enter your name to start the examination. Your result will be saved in the school result sheet.</p>' +
    '<form id="student-form"><div class="field"><label for="student-name">Student name</label><input id="student-name" name="studentName" maxlength="80" required autocomplete="name" placeholder="Enter full name"></div>' +
    '<div class="notice">Each question has its own timer. After each section, a two-minute rest is provided before the next section. You may start the next section earlier.</div>' +
    '<div class="actions-row"><button class="btn btn-primary" type="submit">Continue to instructions</button><button class="btn btn-secondary" type="button" id="student-back">Back</button></div></form></section>';
  document.getElementById('student-back').addEventListener('click', renderHome);
  document.getElementById('student-form').addEventListener('submit', function (event) {
    event.preventDefault();
    const name = document.getElementById('student-name').value.trim();
    if (name.length < 2) return;
    renderInstructions(name);
  });
}

function renderInstructions(studentName) {
  const cfg = publicConfig;
  appRoot.innerHTML = '<section class="panel"><div class="hero-kicker" style="color:#23679c">EXAM INSTRUCTIONS</div><h2 style="margin:8px 0">Welcome, ' + escapeHtml(studentName) + '</h2>' +
    '<div class="stats-grid">' + statCard('Questions', cfg.totalQuestions, 'All sections') + statCard('Marks', cfg.maximumMarks, 'Maximum marks') + statCard('Question timer', '40 sec', 'Mathematics: 90 sec per question') + statCard('Section break', '2 min', 'Skip option available') + '</div>' +
    '<div class="notice"><b>Important:</b> Do not close, refresh or leave the test window. If you leave the test page, your browser may display a warning. Your current section answers are sent to the server when that section is submitted.</div>' +
    '<ul style="font-size:13px;line-height:1.9;color:#435665;padding-left:20px"><li>Questions and answer options are shuffled for every attempt.</li><li>Select one option and press Next. When the question timer reaches zero, the application moves to the next question.</li><li>You may skip a question without selecting an answer.</li><li>Correct answers and explanations are shown only after the complete test is submitted.</li><li>Keep the same device and browser until the result appears.</li></ul>' +
    '<div class="actions-row"><button class="btn btn-primary" id="confirm-start">Start examination</button><button class="btn btn-secondary" id="instructions-back">Go back</button></div></section>';
  document.getElementById('confirm-start').addEventListener('click', function () { beginAttempt(studentName); });
  document.getElementById('instructions-back').addEventListener('click', renderStudentForm);
}

async function beginAttempt(studentName) {
  try {
    setBusy(true);
    appRoot.innerHTML = '<div class="loading-panel"><div class="spinner"></div><p>Preparing your shuffled test…</p></div>';
    const data = await apiCall('startAttempt', { studentName: studentName });
    activeSession = {
      attemptId: data.attemptId,
      studentName: data.studentName,
      sectionIds: data.sectionIds,
      sectionIndex: data.activeSectionIndex || 0,
      currentSection: data.section,
      currentIndex: 0,
      answers: {},
      activeQid: '',
      questionStartedAt: 0,
      deadlineMs: 0,
      sectionTimeSpent: 0
    };
    startExamMode();
    startQuestionClock();
    saveSession();
    renderQuestion();
  } catch (error) {
    showError(error.message, 'home');
  } finally { setBusy(false); }
}

async function resumeSavedTest() {
  const saved = loadSavedSession();
  if (!saved || !saved.attemptId) return renderStudentForm();
  try {
    appRoot.innerHTML = '<div class="loading-panel"><div class="spinner"></div><p>Restoring your saved test…</p></div>';
    const remote = await apiCall('resumeAttempt', { attemptId: saved.attemptId });
    if (remote.status === 'COMPLETED') {
      clearSavedSession();
      renderResult(remote.result);
      return;
    }
    activeSession = Object.assign({}, saved, {
      sectionIds: remote.sectionIds,
      sectionIndex: remote.activeSectionIndex,
      currentSection: remote.section,
      answers: saved.answers || {},
      currentIndex: Math.min(Number(saved.currentIndex) || 0, remote.section.questions.length - 1)
    });
    startExamMode();
    if (remote.mustWait) {
      renderBreak(remote.nextSectionAvailableAt);
    } else {
      const q = activeQuestion();
      if (!q) return showError('The saved question position is invalid.', 'home');
      if (activeSession.activeQid !== q.id) startQuestionClock();
      else if (activeSession.deadlineMs && Date.now() >= activeSession.deadlineMs) moveToNextQuestion(true);
      else startTimerLoop();
      renderQuestion();
    }
  } catch (error) { showError(error.message, 'home'); }
}

function startExamMode() {
  document.body.classList.add('exam-mode');
  window.onbeforeunload = function (event) {
    if (activeSession) { event.preventDefault(); event.returnValue = ''; return ''; }
  };
  document.addEventListener('copy', preventExamAction, true);
  document.addEventListener('cut', preventExamAction, true);
  document.addEventListener('paste', preventExamAction, true);
  document.addEventListener('contextmenu', preventExamAction, true);
  document.addEventListener('dragstart', preventExamAction, true);
  document.addEventListener('keydown', preventExamKeys, true);
}
function preventExamAction(event) { if (activeSession) event.preventDefault(); }
function preventExamKeys(event) {
  if (!activeSession) return;
  const key = String(event.key || '').toLowerCase();
  if ((event.ctrlKey || event.metaKey) && ['c', 'x', 'v', 'p', 's', 'u'].includes(key)) event.preventDefault();
  if (key === 'printscreen' || key === 'f12' || ((event.ctrlKey || event.metaKey) && event.shiftKey && ['i', 'j', 'c'].includes(key))) event.preventDefault();
}
function activeQuestion() {
  if (!activeSession || !activeSession.currentSection) return null;
  return activeSession.currentSection.questions[activeSession.currentIndex] || null;
}
function startQuestionClock() {
  const q = activeQuestion();
  if (!q) return;
  activeSession.activeQid = q.id;
  activeSession.questionStartedAt = Date.now();
  activeSession.deadlineMs = Date.now() + (Number(q.secondsPerQuestion) || 40) * 1000;
  saveSession();
  startTimerLoop();
}
function startTimerLoop() {
  stopTimer();
  timerInterval = window.setInterval(function () {
    if (!activeSession) return stopTimer();
    const remaining = Math.ceil((activeSession.deadlineMs - Date.now()) / 1000);
    const timer = document.getElementById('question-remaining');
    if (timer) {
      timer.textContent = formatTime(remaining);
      timer.classList.toggle('urgent', remaining <= 10);
    }
    const progress = document.getElementById('question-progress');
    if (progress) {
      const q = activeQuestion();
      const total = Number(q && q.secondsPerQuestion) || 40;
      const spent = Math.max(0, total - Math.max(0, remaining));
      progress.style.width = Math.min(100, spent / total * 100) + '%';
    }
    if (remaining <= 0) moveToNextQuestion(true);
    else if (Math.floor(Date.now() / 1000) % 2 === 0) saveSession();
  }, 250);
}

function renderQuestion() {
  const section = activeSession.currentSection;
  const q = activeQuestion();
  if (!section || !q) return submitCurrentSection();
  const existing = activeSession.answers[q.id] || {};
  const currentTime = Math.max(0, Math.ceil((activeSession.deadlineMs - Date.now()) / 1000));
  const optionsHtml = q.options.map(function (option) {
    const selected = existing.choice === option.key;
    return '<label class="option ' + (selected ? 'selected' : '') + '"><input type="radio" name="answer" value="' + option.key + '" ' + (selected ? 'checked' : '') + '>' +
      '<span class="option-key">' + option.key + '</span><span>' + escapeHtml(option.text) + '</span></label>';
  }).join('');
  const progressPercent = (activeSession.currentIndex / section.questions.length) * 100;
  appRoot.innerHTML = '<div class="test-topbar"><div class="test-topline"><div><div class="question-label">' + escapeHtml(section.name) + '</div><h2>' + escapeHtml(section.subject) + '</h2></div>' +
    '<div class="timer-pill" id="question-remaining">' + formatTime(currentTime) + '</div></div>' +
    '<div class="test-meta"><span>Student: <b>' + escapeHtml(activeSession.studentName) + '</b></span><span>Section ' + (activeSession.sectionIndex + 1) + ' of ' + activeSession.sectionIds.length + '</span><span>Section allotted: ' + formatTime(section.durationSeconds) + '</span><span>Question ' + (activeSession.currentIndex + 1) + ' of ' + section.questions.length + '</span></div>' +
    '<div class="progress-track"><div class="progress-fill" style="width:' + progressPercent + '%"></div></div></div>' +
    '<section class="question-card"><div class="question-label">Question ' + (activeSession.currentIndex + 1) + ' / ' + section.questions.length + '</div>' +
    '<div class="topic-line">' + escapeHtml(q.topic || section.name) + '</div>' +
    '<div class="question-text">' + escapeHtml(q.question) + '</div>' +
    '<div class="options">' + optionsHtml + '</div>' +
    '<div class="question-actions"><span class="muted">One option only • Unanswered questions will be marked as skipped.</span>' +
    '<button class="btn btn-primary" id="next-question">' + (activeSession.currentIndex === section.questions.length - 1 ? 'Submit Section' : 'Save & Next') + '</button></div></section>' +
    '<div class="exam-watermark">' + escapeHtml(activeSession.studentName) + ' • CLASS X MOCK TEST</div>';

  appRoot.querySelectorAll('input[name="answer"]').forEach(function (input) {
    input.addEventListener('change', function () {
      const previous = activeSession.answers[q.id] || {};
      activeSession.answers[q.id] = { choice: input.value, timeSpentSeconds: previous.timeSpentSeconds || 0 };
      appRoot.querySelectorAll('.option').forEach(function (label) { label.classList.remove('selected'); });
      input.closest('.option').classList.add('selected');
      saveSession();
    });
  });
  document.getElementById('next-question').addEventListener('click', function () { moveToNextQuestion(false); });
  startTimerLoop();
}

function moveToNextQuestion(byTimeout) {
  if (!activeSession) return;
  stopTimer();
  const q = activeQuestion();
  if (q) {
    const existing = activeSession.answers[q.id] || { choice: '' };
    const spent = Math.max(0, Math.min(Number(q.secondsPerQuestion) || 40,
      Math.ceil((Date.now() - (activeSession.questionStartedAt || Date.now())) / 1000)));
    activeSession.answers[q.id] = { choice: existing.choice || '', timeSpentSeconds: spent };
    activeSession.sectionTimeSpent += spent;
  }
  activeSession.currentIndex++;
  if (activeSession.currentIndex >= activeSession.currentSection.questions.length) {
    saveSession();
    submitCurrentSection();
    return;
  }
  activeSession.activeQid = '';
  activeSession.questionStartedAt = 0;
  activeSession.deadlineMs = 0;
  startQuestionClock();
  saveSession();
  renderQuestion();
}

async function submitCurrentSection() {
  if (!activeSession || activeSession.submitting) return;
  activeSession.submitting = true;
  stopTimer();
  const sectionId = activeSession.currentSection.id;
  const button = document.getElementById('next-question');
  if (button) { button.disabled = true; button.textContent = 'Submitting section…'; }
  try {
    const response = await apiCall('submitSection', {
      attemptId: activeSession.attemptId,
      sectionId: sectionId,
      answers: activeSession.answers
    });
    activeSession.submitting = false;
    activeSession.sectionIndex = response.activeSectionIndex;
    activeSession.currentSection = null;
    activeSession.currentIndex = 0;
    activeSession.answers = {};
    activeSession.activeQid = '';
    activeSession.questionStartedAt = 0;
    activeSession.deadlineMs = 0;
    activeSession.sectionTimeSpent = 0;
    if (response.isLast) {
      await finishCompleteTest();
    } else {
      activeSession.nextSectionAvailableAt = response.nextSectionAvailableAt;
      saveSession();
      renderBreak(response.nextSectionAvailableAt);
    }
  } catch (error) {
    activeSession.submitting = false;
    showError('Section submission failed: ' + error.message, 'home');
  }
}

async function finishCompleteTest() {
  try {
    appRoot.innerHTML = '<div class="loading-panel"><div class="spinner"></div><p>Calculating your result and saving it…</p></div>';
    const result = await apiCall('finishAttempt', { attemptId: activeSession.attemptId });
    clearSavedSession();
    window.onbeforeunload = null;
    renderResult(result);
  } catch (error) {
    showError('Your last section was submitted, but the final result could not be loaded: ' + error.message, 'home');
  }
}

function renderBreak(nextAvailableAt) {
  stopTimer();
  const waitUntil = Number(nextAvailableAt) || Date.now();
  function update() {
    const remaining = Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000));
    const clock = document.getElementById('break-clock');
    if (clock) clock.textContent = formatTime(remaining);
    const hint = document.getElementById('break-hint');
    if (hint) hint.textContent = remaining ? 'You can start the next section now or wait until the rest period ends.' : 'Rest period completed. The next section is ready.';
    if (!remaining) {
      stopTimer();
      startNextSection();
    }
  }
  const nextNumber = activeSession.sectionIndex + 1;
  const nextName = publicConfig.sections.find(function (s) { return s.id === activeSession.sectionIds[activeSession.sectionIndex]; });
  appRoot.innerHTML = '<section class="panel break-panel"><div class="question-label">SECTION ' + nextNumber + ' OF ' + activeSession.sectionIds.length + '</div>' +
    '<h2>Two-minute rest</h2><p class="muted">' + escapeHtml(nextName ? nextName.name : 'Next section') + ' is next.</p>' +
    '<div class="break-clock" id="break-clock">02:00</div><p id="break-hint" class="muted">You can start the next section now or wait until the rest period ends.</p>' +
    '<div class="warning">Do not close or refresh this window. Your completed section has been saved.</div>' +
    '<div class="actions-row" style="justify-content:center"><button class="btn btn-primary" id="start-next">Start Next Section Now</button><button class="btn btn-secondary" id="home-abort">Exit test</button></div></section>';
  document.getElementById('start-next').addEventListener('click', function () { startNextSection(true); });
  document.getElementById('home-abort').addEventListener('click', function () {
    if (confirm('Leaving now may prevent you from completing the test. Return to the test?')) return;
    clearSavedSession(); renderHome();
  });
  update();
  timerInterval = window.setInterval(update, 500);
}

async function startNextSection(startNow) {
  if (!activeSession || activeSession.loadingNext) return;
  activeSession.loadingNext = true;
  stopTimer();
  try {
    const response = await apiCall('getNextSection', { attemptId: activeSession.attemptId, startNow: Boolean(startNow) });
    if (response.waiting) {
      activeSession.loadingNext = false;
      renderBreak(response.nextSectionAvailableAt);
      return;
    }
    activeSession.sectionIndex = response.activeSectionIndex;
    activeSession.currentSection = response.section;
    activeSession.currentIndex = 0;
    activeSession.answers = {};
    activeSession.activeQid = '';
    activeSession.sectionTimeSpent = 0;
    activeSession.loadingNext = false;
    startQuestionClock();
    saveSession();
    renderQuestion();
  } catch (error) {
    activeSession.loadingNext = false;
    showError(error.message, 'home');
  }
}

function renderResult(result) {
  stopTimer();
  document.body.classList.remove('exam-mode');
  window.onbeforeunload = null;
  const overall = result.overall || {};
  const sectionRows = (result.sections || []).map(function (section) {
    return '<tr><td>' + escapeHtml(section.sectionName) + '<div class="muted">' + escapeHtml(section.subject) + '</div></td>' +
      '<td>' + section.totalQuestions + '</td><td>' + section.attempted + '</td><td>' + section.correct + '</td><td>' + section.wrong + '</td><td>' + section.unanswered + '</td><td>' + escapeHtml(formatTime(section.timeTakenSeconds)) + '</td><td><b>' + section.score + '/' + section.maxMarks + '</b></td><td>' + section.percentage + '%</td></tr>';
  }).join('');
  const reviewSections = Object.keys(result.detailsBySection || {}).map(function (sectionId) {
    const data = result.detailsBySection[sectionId];
    const summary = data.summary || {};
    const questions = data.details || [];
    return '<details class="review-section" ' + (sectionId === Object.keys(result.detailsBySection)[0] ? 'open' : '') + '><summary>' +
      escapeHtml(summary.sectionName || sectionId) + ' — ' + summary.score + '/' + summary.maxMarks + ' (' + summary.percentage + '%)</summary>' +
      questions.map(reviewQuestionHtml).join('') + '</details>';
  }).join('');
  appRoot.innerHTML = '<section class="result-hero"><div class="question-label">TEST COMPLETED</div><h1>Result: ' + escapeHtml(result.studentName) + '</h1>' +
    '<div class="muted">Completed at ' + escapeHtml(formatDate(result.completedAt)) + '</div>' +
    '<div class="result-score">' + overall.score + ' / ' + overall.maxMarks + ' <span style="font-size:18px">(' + overall.percentage + '%)</span></div>' +
    '<div class="muted">Overall performance</div></section>' +
    '<div class="result-grid">' +
      resultMetric('Total questions', overall.totalQuestions) +
      resultMetric('Attempted', overall.attempted) +
      resultMetric('Correct', overall.correct) +
      resultMetric('Wrong', overall.wrong) +
      resultMetric('Unanswered', overall.unanswered) +
      resultMetric('Time taken', formatTime(overall.timeTakenSeconds)) +
      resultMetric('Percentage', overall.percentage + '%') +
      resultMetric('Maximum marks', overall.maxMarks) +
    '</div>' +
    '<div class="section-heading"><div><h2>Section-wise performance</h2><p>Your score and time for each section.</p></div></div>' +
    '<div class="data-table-wrap"><table><thead><tr><th>Section</th><th>Questions</th><th>Attempted</th><th>Correct</th><th>Wrong</th><th>Unanswered</th><th>Time</th><th>Marks</th><th>%</th></tr></thead><tbody>' + sectionRows + '</tbody></table></div>' +
    '<div class="section-heading"><div><h2>Answer review</h2><p>Questions, selected options, correct answers and explanations.</p></div></div>' +
    (reviewSections || '<div class="empty-state">No answer review is available.</div>') +
    '<div class="actions-row"><button class="btn btn-primary" id="back-home">Back to home</button></div>';
  document.getElementById('back-home').addEventListener('click', renderHome);
}
function resultMetric(label, value) {
  return '<div class="result-card"><h3>' + escapeHtml(label) + '</h3><div class="big">' + escapeHtml(value) + '</div></div>';
}
function reviewQuestionHtml(d) {
  const selected = d.selectedOption ? d.selectedOption + ') ' + d.selectedText : 'Not attempted';
  const correct = d.correctOption + ') ' + d.correctText;
  const options = (d.options || []).map(function (o) {
    let klass = '';
    if (o.key === d.correctOption) klass = 'correct-text';
    else if (o.key === d.selectedOption && !d.isCorrect) klass = 'wrong-text';
    return '<div class="review-answer ' + klass + '"><b>' + o.key + '.</b> ' + escapeHtml(o.text) + '</div>';
  }).join('');
  return '<article class="review-item"><h4>Q' + escapeHtml(d.number) + '. ' + escapeHtml(d.question) + '</h4>' + options +
    '<div class="review-answer ' + (d.isCorrect ? 'correct-text' : 'wrong-text') + '">Your answer: ' + escapeHtml(selected) + '</div>' +
    '<div class="review-answer correct-text">Correct answer: ' + escapeHtml(correct) + '</div>' +
    '<div class="explanation"><b>Explanation:</b> ' + escapeHtml(d.explanation || 'No explanation provided.') + '</div></article>';
}

function renderLogin(kind) {
  stopTimer();
  document.body.classList.remove('exam-mode');
  dashboardKind = kind;
  const isTeacher = kind === 'teacher';
  const names = isTeacher ? ['Sumit', 'Sanjeev', 'Subhash', 'Rajesh', 'Sandeep', 'Vimlesh'] : ['Incharge', 'Principal'];
  appRoot.innerHTML = '<section class="panel form-card"><h2>' + (isTeacher ? 'Subject Teacher Login' : 'Incharge Login') + '</h2>' +
    '<p>' + (isTeacher ? 'Sign in to view only the subject sections allocated to your account.' : 'Sign in to view the complete examination, all sections and overall results.') + '</p>' +
    '<form id="staff-login"><div class="field"><label for="staff-name">Username</label><select id="staff-name">' + names.map(function (n) { return '<option value="' + n + '">' + n + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label for="staff-pin">PIN</label><input id="staff-pin" type="password" required autocomplete="current-password" placeholder="Enter your PIN"></div>' +
    '<div id="login-error"></div><div class="actions-row"><button class="btn btn-primary" type="submit">Sign in</button><button class="btn btn-secondary" type="button" id="login-back">Back</button></div></form></section>';
  document.getElementById('login-back').addEventListener('click', renderHome);
  document.getElementById('staff-login').addEventListener('submit', async function (event) {
    event.preventDefault();
    const submit = event.currentTarget.querySelector('button[type="submit"]');
    submit.disabled = true; submit.textContent = 'Checking…';
    try {
      const auth = await apiCall('teacherLogin', {
        username: document.getElementById('staff-name').value,
        pin: document.getElementById('staff-pin').value,
        expectedRole: isTeacher ? 'teacher' : 'incharge'
      });
      staffToken = auth.token;
      dashboardData = await apiCall('teacherData', { token: staffToken });
      dashboardTab = 'questions';
      renderDashboard();
    } catch (error) {
      document.getElementById('login-error').innerHTML = '<div class="form-error">' + escapeHtml(error.message) + '</div>';
      submit.disabled = false; submit.textContent = 'Sign in';
    }
  });
}

function renderDashboard() {
  stopTimer();
  document.body.classList.remove('exam-mode');
  const isIncharge = dashboardData.role === 'incharge';
  const label = isIncharge ? 'Incharge Dashboard' : 'Subject Teacher Dashboard';
  const allowed = isIncharge ? 'Full test access' : dashboardData.allowedSubjects.join(', ');
  const tabs = isIncharge ? [
    ['questions', 'All Questions'], ['results', 'Student Results'], ['summary', 'Overall Summary']
  ] : [
    ['questions', 'Question Bank'], ['results', 'Student Results'], ['summary', 'Summary'], ['weak', 'Weak Questions'], ['strong', 'Strong Questions']
  ];
  appRoot.innerHTML = '<div class="dashboard-header"><div><div class="question-label">STAFF AREA</div><h1>' + label + '</h1><p>Signed in as <b>' + escapeHtml(dashboardData.username) + '</b> • ' + escapeHtml(allowed) + '</p></div>' +
    '<button class="btn btn-secondary btn-small" id="staff-logout">Sign out</button></div>' +
    '<div class="tab-row">' + tabs.map(function (t) { return '<button class="tab-btn ' + (dashboardTab === t[0] ? 'active' : '') + '" data-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
    '<div id="dashboard-content">' + renderDashboardContent() + '</div>';
  appRoot.querySelectorAll('[data-tab]').forEach(function (button) {
    button.addEventListener('click', function () { dashboardTab = button.dataset.tab; renderDashboard(); });
  });
  document.getElementById('staff-logout').addEventListener('click', staffLogout);
  appRoot.querySelectorAll('[data-result-index]').forEach(function (button) {
    button.addEventListener('click', function () { selectedResultIndex = Number(button.dataset.resultIndex); renderResultModal(); });
  });
  const modalClose = document.getElementById('modal-close');
  if (modalClose) modalClose.addEventListener('click', function () { selectedResultIndex = -1; renderDashboard(); });
}

function renderDashboardContent() {
  const d = dashboardData;
  if (dashboardTab === 'questions') return renderQuestionBank(d.questions || [], d.role === 'incharge');
  if (dashboardTab === 'results') return renderStaffResults(d.results || [], d.role === 'incharge');
  if (dashboardTab === 'summary') return renderStaffSummary(d);
  if (dashboardTab === 'weak') return renderQuestionAnalytics(d.weakQuestions || [], 'Questions needing improvement', 'No weak questions meet the minimum analysis threshold yet.');
  if (dashboardTab === 'strong') return renderQuestionAnalytics(d.strongQuestions || [], 'Strong questions', 'No strong questions meet the minimum analysis threshold yet.');
  return '';
}

function renderQuestionBank(questions, isIncharge) {
  if (!questions.length) {
    return '<div class="empty-state"><b>No questions found for your allocated subject.</b><br>The current test does not yet contain questions for this teacher\'s subject. Your access will become active when matching questions are added to the Google Sheet.</div>';
  }
  const groups = {};
  questions.forEach(function (q) { const key = q.sectionName || q.sectionId; if (!groups[key]) groups[key] = []; groups[key].push(q); });
  let html = '<div class="notice">' + (isIncharge ? 'You can view the full question bank and correct answers for every section.' : 'This view is limited to your allocated subject section(s).') + '</div>';
  Object.keys(groups).forEach(function (sectionName) {
    html += '<div class="section-heading"><div><h2>' + escapeHtml(sectionName) + '</h2><p>' + groups[sectionName].length + ' questions</p></div></div><div class="question-bank-list">';
    groups[sectionName].forEach(function (q, index) {
      const opts = ['A', 'B', 'C', 'D'].map(function (key) {
        return '<div class="review-answer ' + (key === q.correctOption ? 'correct-text' : '') + '"><b>' + key + '.</b> ' + escapeHtml(q.options[key]) + '</div>';
      }).join('');
      html += '<article class="bank-question"><div class="bank-meta">' + escapeHtml(q.subject) + ' • ' + escapeHtml(q.topic) + ' • ' + escapeHtml(q.id) + '</div>' +
        '<h4>' + (index + 1) + '. ' + escapeHtml(q.question) + '</h4>' + opts +
        '<div class="bank-answer">Correct answer: ' + q.correctOption + ') ' + escapeHtml(q.correctText) + '</div>' +
        '<div class="bank-explanation">' + escapeHtml(q.explanation || 'No explanation provided.') + '</div></article>';
    });
    html += '</div>';
  });
  return html;
}

function renderStaffResults(results, isIncharge) {
  if (!results.length) return '<div class="empty-state">No completed student results are available yet.</div>';
  const rows = results.map(function (r, index) {
    return '<tr><td>' + escapeHtml(r.studentName) + '</td><td>' + escapeHtml(r.sectionName) + '</td><td>' + escapeHtml(r.resultType) + '</td>' +
      '<td>' + r.attempted + '/' + r.totalQuestions + '</td><td>' + r.correct + '</td><td>' + r.wrong + '</td><td>' + r.unanswered + '</td>' +
      '<td><b>' + r.score + '/' + r.maxMarks + '</b></td><td>' + r.percentage + '%</td><td><button class="table-action" data-result-index="' + index + '">Review</button></td></tr>';
  }).join('');
  return '<div class="notice">' + (isIncharge ? 'The incharge account can review section-wise and overall results for every student.' : 'Only results from the subject sections allocated to this account are displayed.') + '</div>' +
    '<div class="data-table-wrap"><table><thead><tr><th>Student</th><th>Section</th><th>Type</th><th>Attempts</th><th>Correct</th><th>Wrong</th><th>Skipped</th><th>Score</th><th>%</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}

function renderStaffSummary(data) {
  const summary = data.summary || {};
  const isIncharge = data.role === 'incharge';
  let html = '';
  if (isIncharge) {
    const s = summary.overall || {};
    html += '<div class="dashboard-grid">' +
      dashCard('Completed attempts', s.attempts || 0, 'Overall students') +
      dashCard('Maximum score', (s.maximumScore || 0) + '/' + (s.maximumMarks || 0), 'Best overall result') +
      dashCard('Minimum score', s.minimumScore || 0, 'Lowest overall result') +
      dashCard('Average score', s.averageScore || 0, 'Average marks') +
      dashCard('Average percentage', (s.averagePercentage || 0) + '%', 'Overall average') +
      dashCard('Question bank', data.questions.length, 'Active questions') + '</div>';
    html += renderRankTable(data.topStudents || [], 'Top 20 students');
    html += renderRankTable(data.lowestStudents || [], 'Lowest 20 students');
  } else {
    const sections = summary.sections || [];
    const totalAttempts = sections.reduce(function (sum, x) { return sum + x.attempts; }, 0);
    const avg = sections.length ? (sections.reduce(function (sum, x) { return sum + x.averagePercentage * x.attempts; }, 0) / Math.max(1, totalAttempts)) : 0;
    html += '<div class="dashboard-grid">' +
      dashCard('Section result rows', totalAttempts, 'Your allocated subject(s)') +
      dashCard('Active questions', data.questions.length, 'Your question bank') +
      dashCard('Weighted average', avg.toFixed(2) + '%', 'Across available section results') + '</div>';
  }
  const rows = (summary.sections || []).map(function (s) {
    return '<tr><td>' + escapeHtml(s.sectionName) + '</td><td>' + escapeHtml(s.subject) + '</td><td>' + s.attempts + '</td><td>' + s.maximumScore + '/' + s.maxMarks + '</td><td>' + s.minimumScore + '</td><td>' + s.averageScore + '</td><td>' + s.averagePercentage + '%</td><td>' + s.totalCorrect + '/' + s.totalQuestions + '</td></tr>';
  }).join('');
  html += '<div class="section-heading"><div><h2>Section-wise summary</h2><p>Performance across completed attempts.</p></div></div>' +
    (rows ? '<div class="data-table-wrap"><table><thead><tr><th>Section</th><th>Subject</th><th>Students</th><th>Maximum</th><th>Minimum</th><th>Average</th><th>Avg %</th><th>Correct</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty-state">Section summaries will appear after students complete the test.</div>');
  if (isIncharge) html += '<div class="notice">“Lowest 20” means the 20 lowest overall scores among completed attempts. Weak questions are those answered correctly by 50% or fewer of at least three student attempts; strong questions are correct in at least 80% of at least three attempts.</div>';
  return html;
}
function dashCard(label, value, caption) {
  return '<div class="dashboard-card"><h3>' + escapeHtml(label) + '</h3><div class="value">' + escapeHtml(value) + '</div><div class="caption">' + escapeHtml(caption) + '</div></div>';
}
function renderRankTable(students, title) {
  const rows = students.map(function (s, i) {
    return '<tr><td>' + (i + 1) + '</td><td>' + escapeHtml(s.studentName) + '</td><td>' + s.score + '/' + s.maxMarks + '</td><td>' + s.percentage + '%</td><td>' + s.correct + '</td><td>' + s.wrong + '</td></tr>';
  }).join('');
  return '<div class="section-heading"><div><h2>' + title + '</h2><p>Based on completed overall results.</p></div></div>' +
    (rows ? '<div class="data-table-wrap"><table><thead><tr><th>Rank</th><th>Student</th><th>Score</th><th>%</th><th>Correct</th><th>Wrong</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="empty-state">No completed results available.</div>');
}
function renderQuestionAnalytics(questions, title, emptyMessage) {
  if (!questions.length) return '<div class="empty-state">' + escapeHtml(emptyMessage) + '</div>';
  const rows = questions.map(function (q) {
    return '<tr><td>' + escapeHtml(q.qid) + '</td><td>' + escapeHtml(q.sectionName) + '<div class="muted">' + escapeHtml(q.subject) + '</div></td><td>' + escapeHtml(q.question) + '</td><td>' + q.attempts + '</td><td>' + q.correct + '</td><td><b>' + q.percentage + '%</b></td></tr>';
  }).join('');
  return '<div class="section-heading"><div><h2>' + escapeHtml(title) + '</h2><p>Only questions with at least three student responses are included.</p></div></div>' +
    '<div class="data-table-wrap"><table><thead><tr><th>QID</th><th>Section</th><th>Question</th><th>Attempts</th><th>Correct</th><th>Correct %</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}

function renderResultModal() {
  const r = dashboardData.results[selectedResultIndex];
  if (!r) return renderDashboard();
  const details = (r.details || []).map(reviewQuestionHtml).join('');
  const modal = document.createElement('div');
  modal.className = 'modal-backdrop';
  modal.id = 'result-modal';
  modal.innerHTML = '<div class="modal-panel"><div class="modal-head"><div><h2>' + escapeHtml(r.studentName) + ' — ' + escapeHtml(r.sectionName) + '</h2><p class="muted">' + r.score + '/' + r.maxMarks + ' • ' + r.percentage + '% • ' + escapeHtml(formatDate(r.completedAt)) + '</p></div><button class="btn btn-secondary btn-small" id="modal-close">Close</button></div>' +
    (details || '<div class="empty-state">No detail is available for this result.</div>') + '</div>';
  document.body.appendChild(modal);
  modal.addEventListener('click', function (event) { if (event.target === modal) { modal.remove(); selectedResultIndex = -1; } });
  document.getElementById('modal-close').addEventListener('click', function () { modal.remove(); selectedResultIndex = -1; });
}

async function staffLogout() {
  try { await apiCall('logout', { token: staffToken }); } catch (error) { /* Local logout still completes. */ }
  staffToken = ''; dashboardData = null; selectedResultIndex = -1; renderHome();
}

init();
