const { DatabaseSync } = require('node:sqlite');
const { mkdirSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

function openDatabase(filename = './data/tasks.sqlite') {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
      completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  const list = db.prepare('SELECT * FROM tasks ORDER BY id DESC LIMIT 200');
  const find = db.prepare('SELECT * FROM tasks WHERE id = ?');
  const insert = db.prepare('INSERT INTO tasks (title) VALUES (?) RETURNING *');
  const update = db.prepare('UPDATE tasks SET title = ?, completed = ? WHERE id = ? RETURNING *');
  const remove = db.prepare('DELETE FROM tasks WHERE id = ?');
  const toTask = row => row ? { ...row, completed: Boolean(row.completed) } : undefined;
  return {
    list: () => list.all().map(toTask),
    find: id => toTask(find.get(id)),
    create: title => toTask(insert.get(title)),
    update: (id, task) => toTask(update.get(task.title, Number(task.completed), id)),
    remove: id => remove.run(id).changes > 0,
    close: () => db.close()
  };
}

module.exports = { openDatabase };
