import { useState } from 'react';
import { Copy, Plus, Star, Trash2 } from 'lucide-react';
import { Template } from '../../types';
import { createUid } from '../../utils/knowledgeHelpers';

interface TemplatesViewProps {
  templates: Template[];
  hasActiveProject: boolean;
  onSaveTemplate: (tpl: Template) => void;
  onDeleteTemplate: (id: string) => void;
  onApplyTemplate: (tpl: Template) => void;
}

export function TemplatesView({
  templates,
  hasActiveProject,
  onSaveTemplate,
  onDeleteTemplate,
  onApplyTemplate,
}: TemplatesViewProps) {
  const [filter, setFilter] = useState<'all' | Template['kind']>('all');
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<Template['kind']>('carousel');

  const filtered = templates.filter((t) => filter === 'all' || t.kind === filter);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const tpl: Template = {
      id: createUid('tpl'),
      name: name.trim(),
      description: description.trim() || 'Plantilla personalizada de estudio.',
      kind,
      isFavorite: false,
      config:
        kind === 'carousel'
          ? { format: '1080x1350', paletteId: 'papel-tinta', fontStyle: 'editorial' }
          : kind === 'sketchnote'
          ? { style: 'manuscrito', paletteId: 'cuaderno-tinta' }
          : kind === 'infographic'
          ? { structure: 'comparativa', paletteId: 'estudio-tecnico' }
          : { theme: 'estudio_claro' },
      createdAt: new Date().toISOString(),
    };
    onSaveTemplate(tpl);
    setName('');
    setDescription('');
    setShowNew(false);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            Biblioteca de Plantillas
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Reutiliza configuraciones visuales en tus carruseles, sketchnotes, infografías y presentaciones.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Nueva plantilla
        </button>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre de plantilla *"
            aria-label="Nombre de plantilla"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as Template['kind'])}
            aria-label="Tipo de plantilla"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          >
            <option value="carousel">Carrusel</option>
            <option value="sketchnote">Sketchnote</option>
            <option value="infographic">Infografía</option>
            <option value="presentation">Presentación</option>
          </select>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descripción breve"
            aria-label="Descripción de plantilla"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
          >
            Guardar plantilla
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit dark:bg-slate-900">
        {(
          [
            ['all', 'Todas'],
            ['carousel', 'Carruseles'],
            ['sketchnote', 'Sketchnotes'],
            ['infographic', 'Infografías'],
            ['presentation', 'Presentaciones'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              filter === key
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((tpl) => (
          <div
            key={tpl.id}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {tpl.kind === 'carousel'
                      ? 'Carrusel'
                      : tpl.kind === 'sketchnote'
                      ? 'Sketchnote'
                      : tpl.kind === 'infographic'
                      ? 'Infografía'
                      : 'Presentación'}
                  </div>
                  <h3 className="mt-0.5 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                    {tpl.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onSaveTemplate({ ...tpl, isFavorite: !tpl.isFavorite })}
                  aria-label={tpl.isFavorite ? 'Quitar de favoritos' : 'Marcar como favorita'}
                  className={`rounded-md p-1.5 cursor-pointer ${
                    tpl.isFavorite
                      ? 'text-amber-500'
                      : 'text-slate-400 hover:text-amber-500'
                  }`}
                >
                  <Star className="h-4 w-4" fill={tpl.isFavorite ? 'currentColor' : 'none'} />
                </button>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {tpl.description}
              </p>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onSaveTemplate({
                      ...tpl,
                      id: createUid('tpl'),
                      name: `${tpl.name} (copia)`,
                      isFavorite: false,
                      createdAt: new Date().toISOString(),
                    })
                  }
                  aria-label={`Duplicar ${tpl.name}`}
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteTemplate(tpl.id)}
                  aria-label={`Eliminar ${tpl.name}`}
                  className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={!hasActiveProject}
                onClick={() => onApplyTemplate(tpl)}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
              >
                Aplicar al proyecto
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
