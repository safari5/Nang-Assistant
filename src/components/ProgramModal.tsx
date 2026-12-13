import { useState, useEffect, type FormEvent } from 'react';
import { X, Save } from 'lucide-react';
import type { VisualizerTheme } from '../types/nang.ts';

interface ProgramModalProps {
  open: boolean;
  initialName?: string;
  initialDescription?: string;
  initialInstructions?: string;
  initialTheme?: VisualizerTheme;
  saving?: boolean;
  onClose: () => void;
  onSave: (data: {
    name: string;
    description: string;
    instructions: string;
    visualizerTheme: VisualizerTheme;
  }) => Promise<void>;
}

const THEMES: Array<{ id: VisualizerTheme; label: string }> = [
  { id: 'beacon', label: 'Companion Core' },
  { id: 'lattice', label: 'Neural Lattice' },
  { id: 'cosmic', label: 'Celestial Orrery' },
  { id: 'botanical', label: 'Botanical Canopy' },
  { id: 'harmonic', label: 'Harmonic Spectrum' },
  { id: 'sanctuary', label: 'Studio Sanctuary' },
  { id: 'lotus', label: 'Harmonic Lotus' },
];

export function ProgramModal({
  open,
  initialName = '',
  initialDescription = '',
  initialInstructions = '',
  initialTheme = 'lattice',
  saving = false,
  onClose,
  onSave,
}: ProgramModalProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [instructions, setInstructions] = useState(initialInstructions);
  const [theme, setTheme] = useState<VisualizerTheme>(initialTheme);

  useEffect(() => {
    if (open) {
      setName(initialName);
      setDescription(initialDescription);
      setInstructions(initialInstructions);
      setTheme(initialTheme);
    }
  }, [open, initialName, initialDescription, initialInstructions, initialTheme]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !instructions.trim()) return;
    await onSave({
      name: name.trim(),
      description: description.trim() || 'Custom Nang companion program',
      instructions: instructions.trim(),
      visualizerTheme: theme,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="program-modal-title"
    >
      <div className="w-full max-w-lg bg-[#131822] border border-white/12 rounded-2xl p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 id="program-modal-title" className="text-lg font-semibold font-display text-white">
              Save Program to Nang
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Infinite cloud program storage · Say &ldquo;Hey Nang, use {name || 'program name'}&rdquo; anytime
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="prog-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Program Name
            </label>
            <input
              id="prog-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Morning Focus Coach"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label htmlFor="prog-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
              Short Description
            </label>
            <input
              id="prog-desc"
              type="text"
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this program helps you do"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label htmlFor="prog-theme" className="block text-xs font-medium text-slate-300 mb-1.5">
              3D Visualizer Theme
            </label>
            <select
              id="prog-theme"
              value={theme}
              onChange={(e) => setTheme(e.target.value as VisualizerTheme)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/12 text-sm text-white focus:outline-none focus:border-amber-400"
            >
              {THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="prog-inst" className="block text-xs font-medium text-slate-300 mb-1.5">
              Program Behavior &amp; Instructions
            </label>
            <textarea
              id="prog-inst"
              required
              rows={4}
              maxLength={7500}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Describe how Nang should act, remember, or guide you when this program is active..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim() || !instructions.trim()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Program'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
