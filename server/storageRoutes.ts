import type { Express, Request, Response } from 'express';
import {
  countEntities,
  deleteEntity,
  getEntity,
  getSqlitePath,
  isSqliteEnabled,
  listEntities,
  openSqliteStore,
  putEntity,
  sqliteUsageBytes,
} from './sqliteStore.ts';

export function registerStorageRoutes(app: Express): void {
  if (isSqliteEnabled()) {
    try {
      openSqliteStore();
      console.log(`[storage] SQLite activo en ${getSqlitePath()}`);
    } catch (err) {
      console.error('[storage] No se pudo abrir SQLite:', err);
    }
  }

  app.get('/api/storage/status', (_req: Request, res: Response) => {
    const enabled = isSqliteEnabled();
    res.json({
      data: {
        backend: enabled ? 'sqlite' : 'indexeddb',
        sqliteEnabled: enabled,
        path: enabled ? getSqlitePath() : null,
        projectCount: enabled ? countEntities('project') : 0,
        templateCount: enabled ? countEntities('template') : 0,
        usedBytes: enabled ? sqliteUsageBytes() : 0,
      },
    });
  });

  if (!isSqliteEnabled()) return;

  app.get('/api/storage/projects', (_req: Request, res: Response) => {
    res.json({ data: listEntities('project') });
  });

  app.get('/api/storage/projects/:id', (req: Request, res: Response) => {
    const item = getEntity('project', req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Proyecto no encontrado.' });
      return;
    }
    res.json({ data: item });
  });

  app.put('/api/storage/projects/:id', (req: Request, res: Response) => {
    const body = req.body as { id?: string; updatedAt?: string };
    if (!body || body.id !== req.params.id) {
      res.status(400).json({ error: 'El cuerpo del proyecto es inválido.' });
      return;
    }
    putEntity('project', body.id, body, body.updatedAt || new Date().toISOString());
    res.json({ data: { ok: true } });
  });

  app.delete('/api/storage/projects/:id', (req: Request, res: Response) => {
    deleteEntity('project', req.params.id);
    res.json({ data: { ok: true } });
  });

  app.get('/api/storage/templates', (_req: Request, res: Response) => {
    res.json({ data: listEntities('template') });
  });

  app.put('/api/storage/templates/:id', (req: Request, res: Response) => {
    const body = req.body as { id?: string; updatedAt?: string };
    if (!body || body.id !== req.params.id) {
      res.status(400).json({ error: 'La plantilla es inválida.' });
      return;
    }
    putEntity('template', body.id, body, body.updatedAt || new Date().toISOString());
    res.json({ data: { ok: true } });
  });

  app.delete('/api/storage/templates/:id', (req: Request, res: Response) => {
    deleteEntity('template', req.params.id);
    res.json({ data: { ok: true } });
  });

  app.post('/api/storage/import-backup', (req: Request, res: Response) => {
    const backup = req.body as {
      format?: string;
      projects?: Array<{ id: string; updatedAt?: string }>;
      templates?: Array<{ id: string; updatedAt?: string }>;
    };
    if (backup.format !== 'visual-learning-studio-v1' || !Array.isArray(backup.projects)) {
      res.status(400).json({ error: 'Copia de seguridad inválida.' });
      return;
    }
    let projectsImported = 0;
    for (const p of backup.projects) {
      putEntity('project', p.id, p, p.updatedAt || new Date().toISOString());
      projectsImported += 1;
    }
    let templatesImported = 0;
    if (Array.isArray(backup.templates)) {
      for (const t of backup.templates) {
        putEntity('template', t.id, t, t.updatedAt || new Date().toISOString());
        templatesImported += 1;
      }
    }
    res.json({ data: { projectsImported, templatesImported } });
  });
}
