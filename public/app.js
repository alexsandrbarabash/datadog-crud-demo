const $ = selector => document.querySelector(selector);
let editingId = null;
let tasks = [];
let demoMode = false;

function message(text, error = false) {
  $('#message').textContent = text;
  $('#message').classList.toggle('error', error);
}

function logRequest(method, url, status, ms) {
  const li = document.createElement('li');
  const values = [[String(status), `http-code${status >= 400 || !status ? ' failed' : ''}`], [`${method} ${url}`, 'request-name'], [`${Math.round(ms)} ms`, 'request-ms']];
  for (const [text, className] of values) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    li.append(span);
  }
  $('#requests').prepend(li);
  while ($('#requests').children.length > 6) $('#requests').lastElementChild.remove();
}

async function request(url, { method = 'GET', body, headers = {} } = {}) {
  const start = performance.now();
  let status = 0;
  try {
    const response = await fetch(url, { method, headers: { ...headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    status = response.status;
    const data = status === 204 ? undefined : await response.json();
    if (!response.ok) throw new Error(data.error || `HTTP ${status}`);
    return data;
  } finally { logRequest(method, url, status, performance.now() - start); }
}

function cancelEdit() {
  editingId = null;
  $('#title').value = '';
  $('#save').textContent = '+ Додати';
  $('#cancel').hidden = true;
}

async function guarded(action, button) {
  if (button) button.disabled = true;
  try { await action(); }
  catch (error) { message(error.message, true); }
  finally { if (button) button.disabled = false; }
}

function render() {
  $('#total').textContent = tasks.length;
  $('#completed').textContent = tasks.filter(task => task.completed).length;
  $('#empty').hidden = tasks.length > 0;
  $('#tasks').replaceChildren();
  for (const task of tasks) {
    const tr = document.createElement('tr');
    if (task.completed) tr.className = 'done';
    const checkCell = tr.insertCell();
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = task.completed;
    checkbox.setAttribute('aria-label', `Виконано: ${task.title}`);
    checkbox.addEventListener('change', () => guarded(async () => {
      try { await request(`/api/tasks/${task.id}`, { method: 'PATCH', body: { completed: checkbox.checked } }); await refresh(); }
      catch (error) { checkbox.checked = task.completed; throw error; }
    }, checkbox));
    checkCell.append(checkbox);
    const title = tr.insertCell();
    title.className = 'task-title';
    title.textContent = task.title;
    const status = document.createElement('span');
    status.className = 'status';
    status.textContent = task.completed ? 'Виконано' : 'У роботі';
    tr.insertCell().append(status);
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const edit = document.createElement('button');
    edit.type = 'button'; edit.textContent = 'Змінити';
    edit.setAttribute('aria-label', `Змінити: ${task.title}`);
    edit.addEventListener('click', () => {
      editingId = task.id;
      $('#title').value = task.title;
      $('#save').textContent = 'Зберегти';
      $('#cancel').hidden = false;
      $('#title').focus();
    });
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'delete'; remove.textContent = 'Видалити';
    remove.setAttribute('aria-label', `Видалити: ${task.title}`);
    remove.addEventListener('click', () => guarded(async () => {
      await request(`/api/tasks/${task.id}`, { method: 'DELETE' });
      if (editingId === task.id) cancelEdit();
      await refresh(); message('Задачу видалено.');
    }, remove));
    actions.append(edit, remove);
    tr.insertCell().append(actions);
    $('#tasks').append(tr);
  }
}

async function refresh() { tasks = await request('/api/tasks'); render(); }
$('#task-form').addEventListener('submit', event => {
  event.preventDefault();
  guarded(async () => {
    await request(editingId ? `/api/tasks/${editingId}` : '/api/tasks', { method: editingId ? 'PATCH' : 'POST', body: { title: $('#title').value } });
    cancelEdit(); await refresh(); message('Збережено.');
  }, $('#save'));
});
$('#cancel').addEventListener('click', cancelEdit);
$('#refresh').addEventListener('click', () => guarded(refresh, $('#refresh')));

for (const button of document.querySelectorAll('[data-mode]')) {
  button.addEventListener('click', async () => {
    const mode = button.dataset.mode;
    const buttons = [...document.querySelectorAll('[data-mode]')];
    buttons.forEach(element => { element.disabled = true; });
    const count = mode === 'errors' ? 10 : 20;
    const headers = mode === 'slow' ? { 'x-demo-delay-ms': '1200' } : mode === 'errors' ? { 'x-demo-fail': 'true' } : {};
    $('#traffic-status').textContent = 'Надсилаю запити…';
    const results = await Promise.allSettled(Array.from({ length: count }, () => request('/api/tasks', { headers })));
    const failed = results.filter(result => result.status === 'rejected').length;
    $('#traffic-status').textContent = `Завершено: ${count - failed} успішних, ${failed} помилок. Дані Datadog оновлюються із затримкою.`;
    buttons.forEach(element => { element.disabled = !demoMode && element.dataset.mode !== 'normal'; });
  });
}

guarded(async () => {
  const config = await request('/api/config');
  demoMode = config.demoMode;
  if (!config.demoMode) {
    for (const mode of ['slow', 'errors']) {
      const button = $(`[data-mode="${mode}"]`);
      button.disabled = true;
      button.title = 'Потрібен DEMO_MODE=true';
    }
  }
  await refresh();
});
