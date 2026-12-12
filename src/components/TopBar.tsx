import { useEffect, useState } from 'react';
import { Cloud, Cpu, Moon, Sun } from 'lucide-react';
import {
  AiProviderMode,
  fetchAiProviderStatus,
  getAiProviderMode,
  setAiProviderMode,
} from '../services/ai/aiModePreference';

export type AppRoute = 'dashboard' | 'projects' | 'templates' | 'workspace';

interface TopBarProps {
  activeRoute: AppRoute;
  hasActiveProject: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onNavigate: (route: AppRoute) => void;
  onCreateProject: () => void;
}

export function TopBar({
  activeRoute,
  hasActiveProject,
  darkMode,
  onToggleDarkMode,
  onNavigate,
  onCreateProject,
}: TopBarProps) {
  const [aiMode, setAiMode] = useState<AiProviderMode>(() => getAiProviderMode());
  const [aiHint, setAiHint] = useState('Gemini en la nube');

  useEffect(() => {
    let alive = true;
    void fetchAiProviderStatus()
      .then((st) => {
        if (!alive) return;
        setAiMode(st.mode);
        setAiHint(st.message);
      })
      .catch(() => {
        if (alive) setAiHint('Servidor no disponible');
      });
    const onMode = (e: Event) => {
      const mode = (e as CustomEvent<AiProviderMode>).detail;
      if (mode === 'cloud' || mode === 'local') setAiMode(mode);
    };
    window.addEventListener('vls-ai-mode', onMode);
    return () => {
      alive = false;
      window.removeEventListener('vls-ai-mode', onMode);
    };
  }, [aiMode]);

  const handleAiModeChange = (mode: AiProviderMode) => {
    setAiProviderMode(mode);
    setAiMode(mode);
    setAiHint(mode === 'local' ? 'Modo local seleccionado' : 'Modo nube (Gemini) seleccionado');
  };
  const navItems: Array<{ id: AppRoute; label: string; disabled?: boolean }> = [
    { id: 'dashboard', label: 'Panel' },
    { id: 'projects', label: 'Proyectos' },
    { id: 'templates', label: 'Plantillas' },
    { id: 'workspace', label: 'Estudio', disabled: !hasActiveProject },
  ];

  return (
    <div className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
      <header className="flex h-14 items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-400 transition-colors cursor-pointer"
        >
          Visual Learning Studio
        </button>

        {/* Zone 2: Concise single-line nav links */}
        <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-6">
          {navItems.map((item) => {
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={item.disabled}
                onClick={() => onNavigate(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isActive
                    ? 'border-blue-600 text-slate-900 dark:border-blue-400 dark:text-slate-100'
                    : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: AI mode + theme + CTA */}
        <div className="flex items-center gap-2.5 shrink-0">
          <label
            className="hidden sm:flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300"
            title={aiHint}
          >
            {aiMode === 'local' ? <Cpu className="h-3.5 w-3.5" /> : <Cloud className="h-3.5 w-3.5" />}
            <select
              aria-label="Modo de IA"
              value={aiMode}
              onChange={(e) => handleAiModeChange(e.target.value as AiProviderMode)}
              className="max-w-[148px] bg-transparent text-[11px] font-medium outline-none cursor-pointer"
            >
              <option value="cloud">Nube (Gemini)</option>
              <option value="local">Local (Ollama)</option>
            </select>
          </label>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            title={darkMode ? 'Modo claro' : 'Modo oscuro'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onCreateProject}
            className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            Nuevo proyecto
          </button>
        </div>
      </header>

      <nav
        aria-label="Navegación móvil"
        className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-slate-100 px-4 py-1.5 dark:border-slate-800/80"
      >
        {navItems.map((item) => {
          const isActive = activeRoute === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={item.disabled}
              onClick={() => onNavigate(item.id)}
              className={`text-xs font-medium whitespace-nowrap shrink-0 py-0.5 border-b-2 cursor-pointer disabled:opacity-40 ${
                isActive
                  ? 'border-blue-600 text-slate-900 dark:border-blue-400 dark:text-slate-100'
                  : 'border-transparent text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
