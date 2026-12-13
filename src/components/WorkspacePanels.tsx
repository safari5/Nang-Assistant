import { useEffect, useState, type FormEvent } from 'react';
import {
  Brain,
  Code2,
  Pin,
  Play,
  Plus,
  Search,
  Send,
  Sliders,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CompanionTone,
  MemoryCategory,
  MemoryDoc,
  ProgramDoc,
  TrainingConfigDoc,
  TrainingExampleDoc,
} from '../types/nang.ts';

interface WorkspacePanelsProps {
  activeTab: 'programs' | 'memories' | 'training';
  onClose: () => void;
  programs: ProgramDoc[];
  activeProgramId: string | null;
  onUseProgram: (program: ProgramDoc) => void;
  onDeactivateProgram: () => void;
  onDeleteProgram: (program: ProgramDoc) => void;
  onOpenNewProgram: () => void;
  memories: MemoryDoc[];
  onAddMemory: (content: string, category: MemoryCategory) => Promise<void>;
  onTogglePinMemory: (memory: MemoryDoc) => Promise<void>;
  onDeleteMemory: (memory: MemoryDoc) => Promise<void>;
  trainingConfig: TrainingConfigDoc | null;
  trainingExamples: TrainingExampleDoc[];
  onSaveTrainingConfig: (next: {
    companionName: string;
    tone: CompanionTone;
    coreDirectives: string;
    traits: string[];
  }) => Promise<void>;
  onAddTrainingExample: (userPrompt: string, idealResponse: string) => Promise<void>;
  onDeleteTrainingExample: (exampleId: string) => Promise<void>;
}

const TONE_OPTIONS: Array<{ value: CompanionTone; label: string }> = [
  { value: 'warm_best_friend', label: 'Warm Best Friend' },
  { value: 'playful_energetic', label: 'Playful & Energetic' },
  { value: 'calm_grounding', label: 'Calm & Grounding' },
  { value: 'sharp_strategist', label: 'Sharp Co-Founder' },
];

export function WorkspacePanels({
  activeTab,
  onClose,
  programs,
  activeProgramId,
  onUseProgram,
  onDeactivateProgram,
  onDeleteProgram,
  onOpenNewProgram,
  memories,
  onAddMemory,
  onTogglePinMemory,
  onDeleteMemory,
  trainingConfig,
  trainingExamples,
  onSaveTrainingConfig,
  onAddTrainingExample,
  onDeleteTrainingExample,
}: WorkspacePanelsProps) {
  const [programSearch, setProgramSearch] = useState('');
  const [memorySearch, setMemorySearch] = useState('');
  const [newMemoryText, setNewMemoryText] = useState('');
  const [newMemoryCat, setNewMemoryCat] = useState<MemoryCategory>('fact');

  // Training & API sub-view
  const [studioMode, setStudioMode] = useState<'train' | 'api'>('train');
  const [companionName, setCompanionName] = useState(
    trainingConfig?.companionName || 'Nang',
  );
  const [tone, setTone] = useState<CompanionTone>(
    trainingConfig?.tone || 'warm_best_friend',
  );
  const [directives, setDirectives] = useState(
    trainingConfig?.coreDirectives ||
      'Always greet me warmly, remember details across our day, and confirm actions clearly.',
  );
  const [traitsInput, setTraitsInput] = useState(
    (trainingConfig?.traits || ['loyal', 'attentive', 'encouraging', 'grounded']).join(
      ', ',
    ),
  );
  const [savingTraining, setSavingTraining] = useState(false);
  const [trainingSavedNotice, setTrainingSavedNotice] = useState('');
  const [trainingErrorNotice, setTrainingErrorNotice] = useState('');

  useEffect(() => {
    if (!trainingConfig) return;
    setCompanionName(trainingConfig.companionName || 'Nang');
    setTone(trainingConfig.tone || 'warm_best_friend');
    setDirectives(
      trainingConfig.coreDirectives ||
        'Always greet me warmly, remember details across our day, and confirm actions clearly.',
    );
    setTraitsInput(
      (trainingConfig.traits || ['loyal', 'attentive', 'encouraging', 'grounded']).join(', '),
    );
  }, [trainingConfig]);

  const [exUser, setExUser] = useState('');
  const [exNang, setExNang] = useState('');

  // Live API Tester state
  const [apiTestMessage, setApiTestMessage] = useState(
    'Hey Nang, how should we organize my afternoon?',
  );
  const [apiTestResult, setApiTestResult] = useState<string>('');
  const [apiTesting, setApiTesting] = useState(false);

  const filteredPrograms = programs.filter(
    (p) =>
      p.name.toLowerCase().includes(programSearch.toLowerCase()) ||
      p.description.toLowerCase().includes(programSearch.toLowerCase()),
  );

  const filteredMemories = memories.filter((m) =>
    m.content.toLowerCase().includes(memorySearch.toLowerCase()),
  );

  const handleCreateMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!newMemoryText.trim()) return;
    await onAddMemory(newMemoryText.trim(), newMemoryCat);
    setNewMemoryText('');
  };

  const handleSaveTraining = async (e: FormEvent) => {
    e.preventDefault();
    setSavingTraining(true);
    setTrainingSavedNotice('');
    setTrainingErrorNotice('');
    try {
      const parsedTraits = traitsInput
        .split(',')
        .map((t) => t.trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, 10);
      await onSaveTrainingConfig({
        companionName: (companionName.trim() || 'Nang').slice(0, 80),
        tone,
        coreDirectives: directives.trim().slice(0, 4000),
        traits: parsedTraits,
      });
      setTrainingSavedNotice('Training saved to Nang');
    } catch (err) {
      setTrainingErrorNotice(
        err instanceof Error ? err.message : 'Could not save training config.',
      );
    } finally {
      setSavingTraining(false);
    }
  };

  const handleAddExample = async (e: FormEvent) => {
    e.preventDefault();
    if (!exUser.trim() || !exNang.trim()) return;
    await onAddTrainingExample(exUser.trim(), exNang.trim());
    setExUser('');
    setExNang('');
  };

  const handleRunApiTest = async () => {
    if (!apiTestMessage.trim()) return;
    setApiTesting(true);
    setApiTestResult('');
    try {
      const res = await fetch('/api/nang/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: apiTestMessage.trim(),
          trainingConfig: {
            companionName,
            tone,
            coreDirectives: directives,
            traits: traitsInput
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean),
          },
          trainingExamples: trainingExamples.map((ex) => ({
            userPrompt: ex.userPrompt,
            idealResponse: ex.idealResponse,
          })),
          memories: memories.slice(0, 12).map((m) => ({
            content: m.content,
            category: m.category,
            pinned: m.pinned,
          })),
        }),
      });
      const data = await res.json();
      setApiTestResult(JSON.stringify(data, null, 2));
    } catch (err) {
      setApiTestResult(
        JSON.stringify(
          { error: err instanceof Error ? err.message : 'Request failed' },
          null,
          2,
        ),
      );
    } finally {
      setApiTesting(false);
    }
  };

  return (
    <section
      aria-label="Nang Workspace Panel"
      className="fixed inset-x-4 top-20 bottom-24 z-30 mx-auto max-w-4xl bg-[#111622] border border-white/12 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-white/10">
        <div>
          <h2 className="text-base font-semibold font-display text-white">
            {activeTab === 'programs' && 'Installed Programs'}
            {activeTab === 'memories' && 'Infinite Memory Vault'}
            {activeTab === 'training' && 'Companion Training & API'}
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
            {activeTab === 'programs' &&
              `${programs.length} installed · Unlimited cloud storage`}
            {activeTab === 'memories' &&
              `${memories.length} memories remembered · Always active in conversation`}
            {activeTab === 'training' &&
              `${trainingExamples.length} few-shot examples · Live /api/nang/chat endpoint`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'programs' && (
            <button
              type="button"
              onClick={onOpenNewProgram}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Program
            </button>
          )}
          {activeTab === 'training' && (
            <div className="flex items-center gap-1 p-1 bg-[#0B0E14] rounded-lg border border-white/10">
              <button
                type="button"
                onClick={() => setStudioMode('train')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  studioMode === 'train'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                Training
              </button>
              <button
                type="button"
                onClick={() => setStudioMode('api')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  studioMode === 'api'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                REST API
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to 3D Companion"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Panel Body */}
      <div className="flex-1 overflow-y-auto p-6 nang-scroll space-y-5">
        {activeTab === 'programs' && (
          <>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={programSearch}
                onChange={(e) => setProgramSearch(e.target.value)}
                placeholder="Search installed programs..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            {filteredPrograms.length === 0 ? (
              <div className="py-12 text-center space-y-3 border border-dashed border-white/10 rounded-xl">
                <p className="text-sm text-slate-300">No matching programs installed yet.</p>
                <p className="text-xs text-slate-400">
                  Say &ldquo;Hey Nang, create a new program for you to save&rdquo; or pin any message.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/10 border border-white/10 rounded-xl overflow-hidden bg-[#0B0E14]/60">
                {filteredPrograms.map((prog) => {
                  const isActive = prog.id === activeProgramId;
                  return (
                    <div
                      key={prog.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2.5">
                          <h3 className="text-sm font-semibold text-white truncate">
                            {prog.name}
                          </h3>
                          {isActive && (
                            <span className="text-xs font-medium text-emerald-400">
                              Active
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 line-clamp-2">
                          {prog.description}
                        </p>
                        <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                          <span>Visualizer: {prog.visualizerTheme}</span>
                          <span aria-hidden="true">·</span>
                          <span>Used {prog.usageCount} times</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isActive ? (
                          <button
                            type="button"
                            onClick={onDeactivateProgram}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Square className="w-3.5 h-3.5" />
                            Stop
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onUseProgram(prog)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Use
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteProgram(prog)}
                          aria-label={`Delete ${prog.name}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'memories' && (
          <>
            <form onSubmit={handleCreateMemory} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={newMemoryText}
                onChange={(e) => setNewMemoryText(e.target.value)}
                placeholder="Teach Nang something to always remember..."
                maxLength={1800}
                className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
              <select
                value={newMemoryCat}
                onChange={(e) => setNewMemoryCat(e.target.value as MemoryCategory)}
                className="px-3 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400"
              >
                <option value="fact">Fact</option>
                <option value="preference">Preference</option>
                <option value="goal">Goal</option>
                <option value="person">Person</option>
                <option value="event">Event</option>
                <option value="pinned">Pinned Note</option>
              </select>
              <button
                type="submit"
                disabled={!newMemoryText.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Brain className="w-3.5 h-3.5" />
                Remember
              </button>
            </form>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={memorySearch}
                onChange={(e) => setMemorySearch(e.target.value)}
                placeholder="Search memories..."
                className="w-full pl-10 pr-4 py-2 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
            </div>

            {filteredMemories.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-white/10 rounded-xl">
                No memories stored yet. Chat with Nang or say &ldquo;Remember that...&rdquo;.
              </div>
            ) : (
              <div className="divide-y divide-white/10 border border-white/10 rounded-xl overflow-hidden bg-[#0B0E14]/60">
                {filteredMemories.map((mem) => (
                  <div
                    key={mem.id}
                    className="p-4 flex items-start justify-between gap-4 hover:bg-white/[0.02]"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm text-slate-100 leading-relaxed break-words">
                        {mem.content}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                        <span className="capitalize">{mem.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>Importance {mem.importance}/5</span>
                        {mem.pinned && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-400">Pinned</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onTogglePinMemory(mem)}
                        aria-label="Toggle memory pin"
                        className={`p-2 rounded-lg transition-colors cursor-pointer ${
                          mem.pinned
                            ? 'text-amber-400 bg-amber-500/10'
                            : 'text-slate-400 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteMemory(mem)}
                        aria-label="Delete memory"
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'training' && studioMode === 'train' && (
          <div className="space-y-6">
            <form onSubmit={handleSaveTraining} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Companion Name
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={companionName}
                    onChange={(e) => setCompanionName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Friendship Tone
                  </label>
                  <select
                    value={tone}
                    onChange={(e) => setTone(e.target.value as CompanionTone)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400"
                  >
                    {TONE_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Personality Traits (comma-separated, max 10)
                </label>
                <input
                  type="text"
                  value={traitsInput}
                  onChange={(e) => setTraitsInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Core Behavioral Directives
                </label>
                <textarea
                  rows={3}
                  maxLength={4000}
                  value={directives}
                  onChange={(e) => setDirectives(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400 resize-none"
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className={`text-xs ${trainingErrorNotice ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {trainingErrorNotice || trainingSavedNotice}
                </span>
                <button
                  type="submit"
                  disabled={savingTraining}
                  className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {savingTraining ? 'Saving...' : 'Save Training Profile'}
                </button>
              </div>
            </form>

            <div className="border-t border-white/10 pt-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Few-Shot Dialogue Training Examples
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Show Nang exactly how you want your best friend to respond to specific situations.
                </p>
              </div>

              <form onSubmit={handleAddExample} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={exUser}
                  onChange={(e) => setExUser(e.target.value)}
                  placeholder="When I say: e.g. I feel overwhelmed today"
                  maxLength={900}
                  className="px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={exNang}
                    onChange={(e) => setExNang(e.target.value)}
                    placeholder="Nang replies: e.g. Take a breath with me..."
                    maxLength={1800}
                    className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    disabled={!exUser.trim() || !exNang.trim()}
                    className="px-3.5 py-2.5 rounded-lg bg-white/10 text-white text-xs font-medium hover:bg-white/15 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Add
                  </button>
                </div>
              </form>

              {trainingExamples.length > 0 && (
                <div className="divide-y divide-white/10 border border-white/10 rounded-xl bg-[#0B0E14]/60">
                  {trainingExamples.map((ex) => (
                    <div key={ex.id} className="p-3.5 flex items-start justify-between gap-4">
                      <div className="space-y-1 text-xs">
                        <p className="text-slate-300">
                          <span className="text-slate-500">You:</span> {ex.userPrompt}
                        </p>
                        <p className="text-amber-200">
                          <span className="text-amber-400/80">Nang:</span> {ex.idealResponse}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteTrainingExample(ex.id)}
                        aria-label="Remove training example"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'training' && studioMode === 'api' && (
          <div className="space-y-5">
            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-white">Nang Companion REST API</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Call Nang directly from external scripts or voice devices with your custom training profile, active program, and remembered context.
              </p>
              <pre className="p-4 rounded-xl bg-[#0B0E14] border border-white/10 text-xs font-mono text-slate-200 overflow-x-auto">
{`POST /api/nang/chat
Content-Type: application/json

{
  "message": "Hey Nang, check in on my goals today",
  "trainingConfig": {
    "companionName": "${companionName}",
    "tone": "${tone}"
  },
  "memories": [{ "content": "...", "category": "goal" }]
}`}
              </pre>
            </div>

            <div className="border-t border-white/10 pt-4 space-y-3">
              <h4 className="text-xs font-semibold text-slate-300">Live Endpoint Tester</h4>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={apiTestMessage}
                  onChange={(e) => setApiTestMessage(e.target.value)}
                  className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#0B0E14] border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  onClick={handleRunApiTest}
                  disabled={apiTesting}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {apiTesting ? 'Running...' : 'Test API'}
                </button>
              </div>
              {apiTestResult && (
                <pre className="p-4 rounded-xl bg-[#0B0E14] border border-white/10 text-xs font-mono text-emerald-300 overflow-x-auto max-h-60 nang-scroll">
                  {apiTestResult}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
