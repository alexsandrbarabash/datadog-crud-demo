const express = require('express');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const { randomUUID } = require('node:crypto');
const pinoHttp = require('pino-http');

function createApp({ db, metrics, demoMode = false }) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api', pinoHttp({
    genReqId: () => randomUUID(),
    wrapSerializers: false,
    serializers: {
      req: req => ({
        id: req.id,
        method: req.method,
        path: req.originalUrl.split('?', 1)[0]
      }),
      res: res => ({ statusCode: res.statusCode })
    }
  }));
  app.use('/api', metrics.middleware);
  app.use(express.json({ limit: '16kb', strict: true }));

  async function chaos(req, _res, next) {
    if (demoMode) {
      const ms = Math.min(Math.max(Number(req.get('x-demo-delay-ms')) || 0, 0), 3000);
      if (ms) await delay(ms);
      if (req.get('x-demo-fail') === 'true') throw new HttpError(500, 'Simulated server error');
    }
    next();
  }
  function idOf(req) {
    if (!/^[1-9]\d*$/.test(req.params.id)) throw new HttpError(400, 'Invalid task ID');
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id)) throw new HttpError(400, 'Invalid task ID');
    return id;
  }
  function titleOf(value) {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 200) {
      throw new HttpError(400, 'Title must contain 1–200 characters');
    }
    return value.trim();
  }
  function bodyOf(req, allowed) {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Expected a JSON object');
    if (Object.keys(body).some(key => !allowed.includes(key))) throw new HttpError(400, 'Unknown field');
    return body;
  }
  function findTask(id) {
    const task = db.find(id);
    if (!task) throw new HttpError(404, 'Task not found');
    return task;
  }
  app.get('/api/config', (_req, res) => res.json({ demoMode }));
  app.get('/api/tasks', chaos, (_req, res) => res.json(db.list()));
  app.get('/api/tasks/:id', chaos, (req, res) => res.json(findTask(idOf(req))));
  app.post('/api/tasks', chaos, (req, res) => {
    const body = bodyOf(req, ['title']);
    const task = db.create(titleOf(body.title));
    res.location(`/api/tasks/${task.id}`).status(201).json(task);
  });
  app.patch('/api/tasks/:id', chaos, (req, res) => {
    const id = idOf(req);
    const existing = findTask(id);
    const body = bodyOf(req, ['title', 'completed']);
    if (!Object.keys(body).length) throw new HttpError(400, 'Provide title or completed');
    if ('completed' in body && typeof body.completed !== 'boolean') throw new HttpError(400, 'Completed must be boolean');
    res.json(db.update(id, {
      title: 'title' in body ? titleOf(body.title) : existing.title,
      completed: 'completed' in body ? body.completed : existing.completed
    }));
  });
  app.delete('/api/tasks/:id', chaos, (req, res) => {
    if (!db.remove(idOf(req))) throw new HttpError(404, 'Task not found');
    res.status(204).end();
  });
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API route not found')));
  app.use(express.static(path.join(__dirname, '../public')));
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
    if (status === 500 && !(error instanceof HttpError)) console.error(error);
    const message = error.type === 'entity.parse.failed' ? 'Invalid JSON' :
      error.type === 'entity.too.large' ? 'Request body is too large' :
      status === 500 && !(error instanceof HttpError) ? 'Internal server error' : error.message;
    res.status(status).json({ error: message });
  });
  return app;
}

module.exports = { createApp };
