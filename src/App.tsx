import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ChevronDown,
  ChevronUp,
  LogOut,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Pin,
  Plus,
  Send,
  Volume2,
  VolumeX,
  AudioWaveform,
} from 'lucide-react';
import {
  auth,
  db,
  ensureUserProfile,
  logOut,
  OperationType,
  handleFirestoreError,
  signInWithGoogle,
} from './lib/firebase.ts';
import {
  mountNangVisualizer,
  type VisualizerController,
} from './three/NangVisualizerScene.ts';
import { playAudioCue } from './utils/audioCues.ts';
import {
  inferVisualizerFromText,
  parseNangCommand,
  slugifyProgramName,
} from './utils/nangCommands.ts';
import {
  startLiveVoiceCall,
  type LiveCallContextPayload,
  type LiveCallStatus,
  type LiveVoiceCallHandle,
} from './utils/liveVoiceCall.ts';
import { EffectBubbles } from './components/EffectBubbles.tsx';
import { ProgramModal } from './components/ProgramModal.tsx';
import { WorkspacePanels } from './components/WorkspacePanels.tsx';
import type {
  AudioCueType,
  CompanionTone,
  EffectBubble,
  MemoryCategory,
  MemoryDoc,
  MessageDoc,
  NangChatApiResponse,
  ProgramDoc,
  TrainingConfigDoc,
  TrainingExampleDoc,
  VisualizerTheme,
} from './types/nang.ts';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const VISUALIZER_THEMES: Array<{ id: VisualizerTheme; label: string }> = [
  { id: 'beacon', label: 'Core' },
  { id: 'cosmic', label: 'Cosmic' },
  { id: 'botanical', label: 'Nature' },
  { id: 'harmonic', label: 'Music' },
  { id: 'lattice', label: 'Code' },
  { id: 'sanctuary', label: 'Home' },
  { id: 'lotus', label: 'Calm' },
];

const NANG_PORTRAIT_URL =
  '/assets/aistudio/e989424d-23c1-4678-9523-17f7e85b7b11_bbe51317.webp';

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatFriendlyError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed.error) {
      return `${parsed.error}${parsed.path ? ` (${parsed.operationType} on ${parsed.path})` : ''}`;
    }
  } catch {
    // Plain error string
  }
  return raw || fallback;
}

export default function App() {
  // Auth state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileReady, setProfileReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Navigation & UI state
  const [activeNav, setActiveNav] = useState<
    'companion' | 'programs' | 'memories' | 'training'
  >('companion');
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);

  // Firestore collections
  const [programs, setPrograms] = useState<ProgramDoc[]>([]);
  const [memories, setMemories] = useState<MemoryDoc[]>([]);
  const [messages, setMessages] = useState<MessageDoc[]>([]);
  const [trainingConfig, setTrainingConfig] = useState<TrainingConfigDoc | null>(null);
  const [trainingExamples, setTrainingExamples] = useState<TrainingExampleDoc[]>([]);

  // Active companion state
  const [inputText, setInputText] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [visualizerTheme, setVisualizerTheme] = useState<VisualizerTheme>('beacon');
  const [visualizerLabel, setVisualizerLabel] = useState('Companion Core');
  const [bubbles, setBubbles] = useState<EffectBubble[]>([]);

  // Audio & On-Call state
  const [cuesMuted, setCuesMuted] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [isOnCall, setIsOnCall] = useState(false);
  const [liveCallStatus, setLiveCallStatus] = useState<'idle' | LiveCallStatus>('idle');
  const [liveMicMuted, setLiveMicMuted] = useState(false);
  const [liveUserCaption, setLiveUserCaption] = useState('');
  const [liveNangCaption, setLiveNangCaption] = useState('');
  const [isListeningOnce, setIsListeningOnce] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);

  // Program creation modal state
  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [programDraft, setProgramDraft] = useState<{
    name: string;
    description: string;
    instructions: string;
    theme: VisualizerTheme;
  }>({
    name: '',
    description: '',
    instructions: '',
    theme: 'lattice',
  });
  const [savingProgram, setSavingProgram] = useState(false);

  // Refs
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const visualizerRef = useRef<VisualizerController | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const liveCallRef = useRef<LiveVoiceCallHandle | null>(null);
  const isOnCallRef = useRef(false);
  const handleSendCommandRef = useRef<(text: string) => Promise<void>>(async () => {});

  const activeProgram = useMemo(
    () => programs.find((p) => p.isActive) || null,
    [programs],
  );

  // Mount Three.js procedural visualizer once outside React UI re-renders
  useEffect(() => {
    const el = canvasMountRef.current;
    if (!el) return;
    const ctrl = mountNangVisualizer(el, 'beacon');
    visualizerRef.current = ctrl;
    return () => {
      ctrl.dispose();
      visualizerRef.current = null;
    };
  }, []);

  useEffect(() => {
    visualizerRef.current?.setTheme(visualizerTheme);
  }, [visualizerTheme]);

  useEffect(() => {
    visualizerRef.current?.setCallActive(isOnCall);
    isOnCallRef.current = isOnCall;
  }, [isOnCall]);

  // Keyboard shortcut 'H' to toggle Cinema / Zen mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (!isInput && (e.key === 'h' || e.key === 'H')) {
        setHudCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Call duration timer
  useEffect(() => {
    if (!isOnCall) {
      setCallSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isOnCall]);

  // Scroll chat to newest message
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  // Spawn floating effect bubble near the Nang Assistant icon + play audio cue
  const emitEffect = useCallback(
    (
      label: string,
      cue: AudioCueType,
      iconName: EffectBubble['iconName'],
      themeOverride?: VisualizerTheme,
    ) => {
      playAudioCue(cue, cuesMuted);
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const bubble: EffectBubble = {
        id,
        label,
        cue,
        theme: themeOverride || visualizerTheme,
        iconName,
        createdAt: Date.now(),
      };
      setBubbles((prev) => [...prev.slice(-3), bubble]);
      window.setTimeout(() => {
        setBubbles((prev) => prev.filter((item) => item.id !== id));
      }, 3300);
    },
    [cuesMuted, visualizerTheme],
  );

  // Speak response with Web Speech Synthesis (zero API cost)
  const speakReply = useCallback(
    (text: string) => {
      if (!voiceReplyEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.02;
        utterance.pitch = 1.02;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore TTS failure gracefully
      }
    },
    [voiceReplyEnabled],
  );

  // Auth listener & User profile upsert
  const syncUserProfile = useCallback(async (targetUser: User) => {
    setAuthError(null);
    setProfileReady(false);
    try {
      await ensureUserProfile(targetUser);
      setProfileReady(true);
    } catch (err) {
      setProfileReady(false);
      setAuthError(formatFriendlyError(err, 'Profile setup failed.'));
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        await syncUserProfile(nextUser);
      } else {
        setProfileReady(false);
        setAuthError(null);
        setPrograms([]);
        setMemories([]);
        setMessages([]);
        setTrainingConfig(null);
        setTrainingExamples([]);
      }
    });
    return unsub;
  }, [syncUserProfile]);

  // Firestore real-time subscriptions gated on authReady && user && profileReady
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;
    const uid = user.uid;

    const toMillis = (ts: unknown): number => {
      if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
        return (ts as { toMillis: () => number }).toMillis();
      }
      return 0;
    };

    const programsQ = query(
      collection(db, `users/${uid}/programs`),
      where('ownerId', '==', uid),
      limit(100),
    );
    const unsubPrograms = onSnapshot(
      programsQ,
      (snap) => {
        const list: ProgramDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ProgramDoc, 'id'>),
          }))
          .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setPrograms(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/programs`),
    );

    const memoriesQ = query(
      collection(db, `users/${uid}/memories`),
      where('ownerId', '==', uid),
      limit(150),
    );
    const unsubMemories = onSnapshot(
      memoriesQ,
      (snap) => {
        const list: MemoryDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MemoryDoc, 'id'>),
          }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setMemories(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/memories`),
    );

    const messagesQ = query(
      collection(db, `users/${uid}/messages`),
      where('ownerId', '==', uid),
      limit(150),
    );
    const unsubMessages = onSnapshot(
      messagesQ,
      (snap) => {
        const list: MessageDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MessageDoc, 'id'>),
          }))
          .sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setMessages(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/messages`),
    );

    const trainingDocRef = doc(db, `users/${uid}/training/config`);
    const unsubTraining = onSnapshot(
      trainingDocRef,
      (snap) => {
        if (snap.exists()) {
          setTrainingConfig(snap.data() as TrainingConfigDoc);
        } else {
          setTrainingConfig(null);
        }
      },
      (error) =>
        handleFirestoreError(error, OperationType.GET, `users/${uid}/training/config`),
    );

    const examplesQ = query(
      collection(db, `users/${uid}/trainingExamples`),
      where('ownerId', '==', uid),
      limit(50),
    );
    const unsubExamples = onSnapshot(
      examplesQ,
      (snap) => {
        const list: TrainingExampleDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TrainingExampleDoc, 'id'>),
          }))
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setTrainingExamples(list);
      },
      (error) =>
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/trainingExamples`),
    );

    return () => {
      unsubPrograms();
      unsubMemories();
      unsubMessages();
      unsubTraining();
      unsubExamples();
    };
  }, [authReady, user, profileReady]);

  // Firestore Write Helpers
  const appendMessage = useCallback(
    async (msg: {
      role: 'user' | 'nang';
      text: string;
      visualizerTheme: VisualizerTheme;
      visualizerLabel: string;
      programName?: string;
      audioCue?: string;
      isPinned?: boolean;
      pinnedProgramId?: string;
    }) => {
      if (!user || !profileReady) return '';
      const trimmedText = msg.text.trim();
      if (!trimmedText) return '';
      const path = `users/${user.uid}/messages`;
      try {
        const ref = await addDoc(collection(db, path), {
          ownerId: user.uid,
          role: msg.role,
          text: trimmedText.slice(0, 11800),
          visualizerTheme: msg.visualizerTheme,
          visualizerLabel: (msg.visualizerLabel || 'Companion Core').slice(0, 120),
          programName: (msg.programName || '').slice(0, 120),
          audioCue: (msg.audioCue || '').slice(0, 40),
          isPinned: Boolean(msg.isPinned),
          pinnedProgramId: (msg.pinnedProgramId || '').slice(0, 128),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, profileReady],
  );

  const saveMemory = useCallback(
    async (content: string, category: MemoryCategory, importance = 3, pinned = false) => {
      if (!user || !profileReady) return;
      const trimmedContent = content.trim();
      if (!trimmedContent) return;
      const path = `users/${user.uid}/memories`;
      try {
        await addDoc(collection(db, path), {
          ownerId: user.uid,
          content: trimmedContent.slice(0, 1900),
          category,
          importance: Math.min(5, Math.max(1, Math.round(importance))),
          pinned,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, profileReady],
  );

  const saveProgramRecord = useCallback(
    async (data: {
      name: string;
      description: string;
      instructions: string;
      visualizerTheme: VisualizerTheme;
      pinnedFromText?: string;
    }) => {
      if (!user || !profileReady) return '';
      const safeName = (data.name.trim() || 'Saved Program').slice(0, 120);
      const safeDescription = data.description.trim().slice(0, 490);
      const safeInstructions = (
        data.instructions.trim() ||
        safeDescription ||
        'Custom Nang companion program'
      ).slice(0, 7900);
      const path = `users/${user.uid}/programs`;
      try {
        const ref = await addDoc(collection(db, path), {
          ownerId: user.uid,
          name: safeName,
          slug: slugifyProgramName(safeName),
          description: safeDescription,
          instructions: safeInstructions,
          pinnedFromText: (data.pinnedFromText || '').slice(0, 3900),
          visualizerTheme: data.visualizerTheme,
          usageCount: 0,
          isActive: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return ref.id;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user, profileReady],
  );

  const activateProgram = useCallback(
    async (program: ProgramDoc) => {
      if (!user) return;
      try {
        const currentlyActive = programs.filter((p) => p.isActive && p.id !== program.id);
        await Promise.all(
          currentlyActive.map((p) =>
            updateDoc(doc(db, `users/${user.uid}/programs/${p.id}`), {
              isActive: false,
              updatedAt: serverTimestamp(),
            }),
          ),
        );
        await updateDoc(doc(db, `users/${user.uid}/programs/${program.id}`), {
          isActive: true,
          usageCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        setVisualizerTheme(program.visualizerTheme);
        setVisualizerLabel(program.name);
        emitEffect(`Active: ${program.name}`, 'use', 'play', program.visualizerTheme);
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `users/${user.uid}/programs/${program.id}`,
        );
      }
    },
    [user, programs, emitEffect],
  );

  const deactivateActiveProgram = useCallback(async () => {
    if (!user || !activeProgram) return;
    const path = `users/${user.uid}/programs/${activeProgram.id}`;
    try {
      await updateDoc(doc(db, path), {
        isActive: false,
        updatedAt: serverTimestamp(),
      });
      emitEffect(`Stopped: ${activeProgram.name}`, 'command', 'waveform');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }, [user, activeProgram, emitEffect]);

  const removeProgram = useCallback(
    async (program: ProgramDoc) => {
      if (!user) return;
      const path = `users/${user.uid}/programs/${program.id}`;
      try {
        await deleteDoc(doc(db, path));
        emitEffect(`Deleted: ${program.name}`, 'delete', 'trash');
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    },
    [user, emitEffect],
  );

  // Rule 3: Pin a message to solidify a saved program
  const handlePinMessage = useCallback(
    async (msg: MessageDoc) => {
      if (!user || msg.isPinned) return;
      setSending(true);
      setChatError(null);
      try {
        const res = await fetch('/api/nang/synthesize-program', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceText: msg.text }),
        });

        let progData: {
          name: string;
          description: string;
          instructions: string;
          visualizerTheme: VisualizerTheme;
        };

        if (res.ok) {
          progData = (await res.json()) as typeof progData;
        } else {
          const inferred = inferVisualizerFromText(msg.text);
          progData = {
            name: msg.text.split(/\s+/).slice(0, 4).join(' ').slice(0, 48) || 'Pinned Program',
            description: 'Solidified from a pinned Nang message',
            instructions: msg.text,
            visualizerTheme: inferred.theme,
          };
        }

        const programId = await saveProgramRecord({
          ...progData,
          pinnedFromText: msg.text,
        });

        const msgPath = `users/${user.uid}/messages/${msg.id}`;
        try {
          await updateDoc(doc(db, msgPath), {
            isPinned: true,
            pinnedProgramId: programId,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, msgPath);
        }

        setVisualizerTheme(progData.visualizerTheme);
        setVisualizerLabel(progData.name);
        emitEffect(`Pinned Program: ${progData.name}`, 'pin', 'pin', progData.visualizerTheme);

        const confirmText = `Pinned and solidified "${progData.name}" into your infinite program vault. Say "Hey Nang, use ${progData.name}" whenever you want to run it.`;
        await appendMessage({
          role: 'nang',
          text: confirmText,
          visualizerTheme: progData.visualizerTheme,
          visualizerLabel: progData.name,
          programName: progData.name,
          audioCue: 'pin',
        });
        speakReply(confirmText);
      } catch (err) {
        setChatError(formatFriendlyError(err, 'Could not pin message.'));
      } finally {
        setSending(false);
      }
    },
    [user, saveProgramRecord, emitEffect, appendMessage, speakReply],
  );

  // Master Nang Tani Rules + Best-Friend Gemini Chat Handler
  const handleSendCommand = useCallback(
    async (rawInput: string) => {
      const text = rawInput.trim();
      if (!text || !user || !profileReady) return;
      setSending(true);
      setChatError(null);

      try {
        const parsed = parseNangCommand(text);
        const quickTheme = inferVisualizerFromText(text);

        await appendMessage({
          role: 'user',
          text,
          visualizerTheme: quickTheme.theme,
          visualizerLabel: quickTheme.label,
          programName: activeProgram?.name || '',
        });

        // Rule 6: Show full list of installed programs
        if (parsed.type === 'list_programs') {
          emitEffect(`Installed Programs (${programs.length})`, 'list', 'list');
          const summary =
            programs.length === 0
              ? 'You have infinite storage ready, and 0 programs installed yet. Say "Hey Nang, create a new program for you to save" or pin any message to build your first one!'
              : `You have ${programs.length} program${programs.length === 1 ? '' : 's'} installed:\n${programs
                  .map(
                    (p, i) =>
                      `${i + 1}. ${p.name}${p.isActive ? ' (Active)' : ''} — ${p.description}`,
                  )
                  .join('\n')}`;
          await appendMessage({
            role: 'nang',
            text: summary,
            visualizerTheme: 'lattice',
            visualizerLabel: 'Installed Programs',
            audioCue: 'list',
          });
          setVisualizerTheme('lattice');
          setVisualizerLabel('Installed Programs');
          setActiveNav('programs');
          speakReply(
            programs.length === 0
              ? 'You have no programs installed yet.'
              : `You have ${programs.length} programs installed. Opening your full catalog now.`,
          );
          return;
        }

        // Rule 4: Create a new program
        if (parsed.type === 'create_program') {
          emitEffect('Create New Program', 'create', 'plus');
          const lastContext = messages[messages.length - 1]?.text || '';
          setProgramDraft({
            name: parsed.suggestedName || '',
            description: 'Custom Nang companion program',
            instructions: lastContext,
            theme: quickTheme.theme,
          });
          setProgramModalOpen(true);
          const replyText =
            "Ready to save your new program! Fill in the name and instructions in the form and I'll lock it into infinite storage.";
          await appendMessage({
            role: 'nang',
            text: replyText,
            visualizerTheme: 'lattice',
            visualizerLabel: 'Program Builder',
            audioCue: 'create',
          });
          speakReply(replyText);
          return;
        }

        // Rule 5: Use program by name
        if (parsed.type === 'use_program') {
          const needle = parsed.targetName.toLowerCase();
          const match =
            programs.find((p) => p.name.toLowerCase() === needle) ||
            programs.find((p) => p.name.toLowerCase().includes(needle)) ||
            programs.find((p) => needle.includes(p.name.toLowerCase()));

          if (!match) {
            emitEffect(`Not Found: ${parsed.targetName}`, 'command', 'sparkles');
            const notFoundMsg = `I couldn't find a program named "${parsed.targetName}". Say "show me a full list of programs that are installed" to see everything saved.`;
            await appendMessage({
              role: 'nang',
              text: notFoundMsg,
              visualizerTheme: 'beacon',
              visualizerLabel: 'Companion Core',
              audioCue: 'command',
            });
            speakReply(notFoundMsg);
            return;
          }

          await activateProgram(match);
          const replyText = `Program "${match.name}" is now active! ${match.description}`;
          await appendMessage({
            role: 'nang',
            text: replyText,
            visualizerTheme: match.visualizerTheme,
            visualizerLabel: match.name,
            programName: match.name,
            audioCue: 'use',
          });
          speakReply(replyText);
          return;
        }

        // Rule 7: Delete program by name
        if (parsed.type === 'delete_program') {
          const needle = parsed.targetName.toLowerCase();
          const match =
            programs.find((p) => p.name.toLowerCase() === needle) ||
            programs.find((p) => p.name.toLowerCase().includes(needle)) ||
            programs.find((p) => needle.includes(p.name.toLowerCase()));

          if (!match) {
            emitEffect(`Not Found: ${parsed.targetName}`, 'command', 'sparkles');
            const notFoundMsg = `I couldn't find an installed program matching "${parsed.targetName}".`;
            await appendMessage({
              role: 'nang',
              text: notFoundMsg,
              visualizerTheme: 'beacon',
              visualizerLabel: 'Companion Core',
              audioCue: 'command',
            });
            speakReply(notFoundMsg);
            return;
          }

          await removeProgram(match);
          const replyText = `Deleted "${match.name}" from your installed programs.`;
          await appendMessage({
            role: 'nang',
            text: replyText,
            visualizerTheme: 'beacon',
            visualizerLabel: 'Companion Core',
            audioCue: 'delete',
          });
          speakReply(replyText);
          return;
        }

        // Rule 3: Pin last message via voice command
        if (parsed.type === 'pin_last') {
          const target = [...messages].reverse().find((m) => !m.isPinned);
          if (!target) {
            emitEffect('Nothing to Pin', 'command', 'pin');
            const emptyMsg = 'Send or receive a message first, then say "Pin this" to turn it into a saved program.';
            await appendMessage({
              role: 'nang',
              text: emptyMsg,
              visualizerTheme: 'beacon',
              visualizerLabel: 'Companion Core',
              audioCue: 'command',
            });
            speakReply(emptyMsg);
            return;
          }
          await handlePinMessage(target);
          return;
        }

        // Rule 2: Explicit remember command
        if (parsed.type === 'remember') {
          await saveMemory(parsed.memoryText, 'fact', 4, true);
          emitEffect('Saved to Memory Vault', 'remember', 'brain');
          const ack = `Got it, I'll always remember that: "${parsed.memoryText}".`;
          await appendMessage({
            role: 'nang',
            text: ack,
            visualizerTheme: 'lotus',
            visualizerLabel: 'Memory Stored',
            audioCue: 'remember',
          });
          setVisualizerTheme('lotus');
          setVisualizerLabel('Memory Stored');
          speakReply(ack);
          return;
        }

        // Standard Best-Friend AI Conversation via /api/nang/chat
        const apiRes = await fetch('/api/nang/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: messages.slice(-14).map((m) => ({
              role: m.role,
              text: m.text,
            })),
            activeProgram: activeProgram
              ? {
                  name: activeProgram.name,
                  description: activeProgram.description,
                  instructions: activeProgram.instructions,
                }
              : null,
            memories: memories.slice(0, 35).map((m) => ({
              content: m.content,
              category: m.category,
              pinned: m.pinned,
            })),
            installedPrograms: programs.map((p) => ({
              name: p.name,
              description: p.description,
            })),
            trainingConfig: trainingConfig || undefined,
            trainingExamples: trainingExamples.map((ex) => ({
              userPrompt: ex.userPrompt,
              idealResponse: ex.idealResponse,
            })),
          }),
        });

        const data = (await apiRes.json()) as NangChatApiResponse & { error?: string };
        if (!apiRes.ok) {
          throw new Error(data.error || 'Failed to reach Nang AI endpoint.');
        }

        setVisualizerTheme(data.visualizerTheme);
        setVisualizerLabel(data.visualizerLabel);
        emitEffect(
          `Visualizer: ${data.visualizerLabel}`,
          'visualizer',
          'waveform',
          data.visualizerTheme,
        );

        if (Array.isArray(data.newMemories) && data.newMemories.length > 0) {
          for (const mem of data.newMemories) {
            await saveMemory(mem.content, mem.category, mem.importance, false);
          }
          emitEffect(`Remembered ${data.newMemories.length} new detail`, 'remember', 'brain');
        }

        await appendMessage({
          role: 'nang',
          text: data.reply,
          visualizerTheme: data.visualizerTheme,
          visualizerLabel: data.visualizerLabel,
          programName: activeProgram?.name || '',
          audioCue: 'visualizer',
        });
        speakReply(data.reply);
      } catch (err) {
        setChatError(formatFriendlyError(err, 'Something went wrong.'));
      } finally {
        setSending(false);
      }
    },
    [
      user,
      profileReady,
      activeProgram,
      programs,
      messages,
      memories,
      trainingConfig,
      trainingExamples,
      appendMessage,
      emitEffect,
      activateProgram,
      removeProgram,
      handlePinMessage,
      saveMemory,
      speakReply,
    ],
  );

  useEffect(() => {
    handleSendCommandRef.current = handleSendCommand;
  }, [handleSendCommand]);

  // Web Speech API for All-Day On-Call & Push-to-Talk
  const startSpeechRecognition = useCallback((continuousCall: boolean) => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setSpeechNotice(
        'Voice input is unavailable in this browser; type commands directly anytime.',
      );
      return false;
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }

    const rec = new SpeechRec();
    rec.continuous = continuousCall;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onresult = (ev) => {
      let interim = '';
      let finalChunk = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const transcript = res[0]?.transcript || '';
        if (res.isFinal) {
          finalChunk += transcript + ' ';
        } else {
          interim += transcript;
        }
      }
      setInterimTranscript(interim.trim());
      if (finalChunk.trim()) {
        setInterimTranscript('');
        void handleSendCommandRef.current(finalChunk.trim());
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setSpeechNotice('Microphone permission blocked. Use text input or allow mic access.');
        setIsOnCall(false);
        setIsListeningOnce(false);
      }
    };

    rec.onend = () => {
      setIsListeningOnce(false);
      if (isOnCallRef.current) {
        window.setTimeout(() => {
          if (isOnCallRef.current) {
            try {
              rec.start();
            } catch {
              // ignore restart race
            }
          }
        }, 260);
      }
    };

    try {
      rec.start();
      recognitionRef.current = rec;
      setSpeechNotice(null);
      return true;
    } catch {
      setSpeechNotice('Could not start microphone stream.');
      return false;
    }
  }, []);

  const buildLiveContext = useCallback((): LiveCallContextPayload => {
    return {
      activeProgram: activeProgram
        ? {
            name: activeProgram.name,
            description: activeProgram.description,
            instructions: activeProgram.instructions,
          }
        : null,
      memories: memories.slice(0, 35).map((m) => ({
        content: m.content,
        category: m.category,
        pinned: m.pinned,
      })),
      installedPrograms: programs.map((p) => ({
        name: p.name,
        description: p.description,
      })),
      trainingConfig: trainingConfig || undefined,
      trainingExamples: trainingExamples.map((ex) => ({
        userPrompt: ex.userPrompt,
        idealResponse: ex.idealResponse,
      })),
    };
  }, [activeProgram, memories, programs, trainingConfig, trainingExamples]);

  useEffect(() => {
    if (isOnCall && liveCallRef.current) {
      liveCallRef.current.updateContext(buildLiveContext());
    }
  }, [isOnCall, buildLiveContext]);

  useEffect(() => {
    return () => {
      liveCallRef.current?.stop();
      liveCallRef.current = null;
    };
  }, []);

  const endLiveCall = useCallback(
    (emitCue = true) => {
      liveCallRef.current?.stop();
      liveCallRef.current = null;
      setIsOnCall(false);
      isOnCallRef.current = false;
      setLiveCallStatus('idle');
      setLiveMicMuted(false);
      setLiveUserCaption('');
      setLiveNangCaption('');
      if (emitCue) {
        emitEffect('On-Call Ended', 'call_end', 'phone');
      }
    },
    [emitEffect],
  );

  const toggleOnCall = async () => {
    if (!user || !profileReady) return;
    if (isOnCall) {
      endLiveCall(true);
      return;
    }

    // Stop single-shot dictation or browser TTS before opening live voice
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsListeningOnce(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    setSpeechNotice(null);
    setChatError(null);
    setLiveUserCaption('');
    setLiveNangCaption('');
    setLiveMicMuted(false);
    setIsOnCall(true);
    isOnCallRef.current = true;
    setLiveCallStatus('connecting');
    emitEffect('Connecting Live Call...', 'call_start', 'phone');

    try {
      const handle = await startLiveVoiceCall(buildLiveContext(), {
        onStatusChange: (status, errMsg) => {
          setLiveCallStatus(status);
          if (status === 'error') {
            setSpeechNotice(errMsg || 'Live voice call failed.');
            setIsOnCall(false);
            isOnCallRef.current = false;
            liveCallRef.current = null;
          } else if (status === 'closed') {
            setIsOnCall(false);
            isOnCallRef.current = false;
            liveCallRef.current = null;
            setLiveCallStatus('idle');
          }
        },
        onUserTranscript: (chunk) => {
          setLiveUserCaption((prev) => `${prev} ${chunk}`.trim().slice(-220));
        },
        onNangTranscript: (chunk) => {
          setLiveNangCaption((prev) => `${prev} ${chunk}`.trim().slice(-260));
        },
        onSaveMemoryTool: ({ content, category, importance }) => {
          void saveMemory(content, category, importance, true);
          emitEffect('Saved to Memory Vault', 'remember', 'brain');
        },
        onSetVisualizerTool: ({ theme, label }) => {
          setVisualizerTheme(theme);
          setVisualizerLabel(label);
          emitEffect(`Visualizer: ${label}`, 'visualizer', 'waveform', theme);
        },
      });
      if (!isOnCallRef.current) {
        handle.stop();
        return;
      }
      liveCallRef.current = handle;
    } catch (err) {
      setIsOnCall(false);
      isOnCallRef.current = false;
      setLiveCallStatus('idle');
      setSpeechNotice(
        err instanceof Error
          ? err.message
          : 'Could not access microphone for live call.',
      );
    }
  };

  const toggleLiveMute = () => {
    setLiveMicMuted((prev) => {
      const next = !prev;
      liveCallRef.current?.setMuted(next);
      return next;
    });
  };

  const toggleSingleMic = () => {
    if (!user || !profileReady || isOnCall) return;
    if (isListeningOnce) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListeningOnce(false);
    } else {
      const ok = startSpeechRecognition(false);
      if (ok) {
        setIsListeningOnce(true);
        emitEffect('Listening...', 'command', 'waveform');
      }
    }
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || sending) return;
    const text = inputText;
    setInputText('');
    void handleSendCommand(text);
  };

  const handleSaveModalProgram = async (data: {
    name: string;
    description: string;
    instructions: string;
    visualizerTheme: VisualizerTheme;
  }) => {
    setSavingProgram(true);
    try {
      await saveProgramRecord(data);
      setProgramModalOpen(false);
      setVisualizerTheme(data.visualizerTheme);
      setVisualizerLabel(data.name);
      emitEffect(`Saved: ${data.name}`, 'create', 'plus', data.visualizerTheme);
      const confirm = `Saved "${data.name}" into infinite program storage. Say "Hey Nang, use ${data.name}" anytime to run it.`;
      await appendMessage({
        role: 'nang',
        text: confirm,
        visualizerTheme: data.visualizerTheme,
        visualizerLabel: data.name,
        programName: data.name,
        audioCue: 'create',
      });
      speakReply(confirm);
    } finally {
      setSavingProgram(false);
    }
  };

  const handleSaveTrainingConfig = async (next: {
    companionName: string;
    tone: CompanionTone;
    coreDirectives: string;
    traits: string[];
  }) => {
    if (!user || !profileReady) return;
    const path = `users/${user.uid}/training/config`;
    try {
      if (trainingConfig) {
        await updateDoc(doc(db, path), {
          ...next,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, path), {
          ownerId: user.uid,
          ...next,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      emitEffect('Training Profile Updated', 'create', 'sparkles');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  const handleAddTrainingExample = async (userPrompt: string, idealResponse: string) => {
    if (!user || !profileReady) return;
    const safePrompt = userPrompt.trim().slice(0, 1000);
    const safeResponse = idealResponse.trim().slice(0, 2000);
    if (!safePrompt || !safeResponse) return;
    const path = `users/${user.uid}/trainingExamples`;
    try {
      await addDoc(collection(db, path), {
        ownerId: user.uid,
        userPrompt: safePrompt,
        idealResponse: safeResponse,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      emitEffect('Added Training Example', 'remember', 'brain');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  };

  const handleDeleteTrainingExample = async (exampleId: string) => {
    if (!user) return;
    const path = `users/${user.uid}/trainingExamples/${exampleId}`;
    try {
      await deleteDoc(doc(db, path));
      emitEffect('Removed Example', 'delete', 'trash');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const companionDisplayName = trainingConfig?.companionName || 'Nang';

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0B0E14] text-slate-100 select-none">
      {/* Full-Viewport Three.js Procedural 3D Visualizer Canvas (Zero API Cost) */}
      <div
        ref={canvasMountRef}
        data-testid="nang-visualizer-canvas"
        data-theme={visualizerTheme}
        className="fixed inset-0 z-0"
        aria-label="Interactive 3D procedural visualizer"
      />

      {/* 3-Zone Top Navigation Bar */}
      <header className="fixed top-0 inset-x-0 z-30 h-16 px-6 flex items-center justify-between gap-8 bg-[#0B0E14]/90 border-b border-white/10">
        {/* Zone 1: Single-line Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveNav('companion');
          }}
          className="text-lg font-bold font-display tracking-tight text-white whitespace-nowrap shrink-0"
        >
          Nang Assistant
        </a>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {(
            [
              { id: 'companion', label: 'Companion' },
              { id: 'programs', label: 'Programs' },
              { id: 'memories', label: 'Memories' },
              { id: 'training', label: 'Training & API' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveNav(item.id);
                setHudCollapsed(false);
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeNav === item.id
                  ? 'text-amber-400 border-amber-400'
                  : 'text-slate-300 border-transparent hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void toggleOnCall()}
              disabled={!profileReady}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums disabled:opacity-50 ${
                isOnCall
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              }`}
            >
              {isOnCall ? (
                <>
                  <PhoneOff className="w-3.5 h-3.5" />
                  End Call · {formatCallDuration(callSeconds)}
                </>
              ) : (
                <>
                  <Phone className="w-3.5 h-3.5" />
                  Go On Call
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSignIn}
              className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in with Google
            </button>
          )}
        </div>
      </header>

      {/* Quiet Top-Left Scene Metadata (Unboxed Text, No Pills) */}
      <div className="fixed top-20 left-6 z-20 flex flex-wrap items-center gap-2 text-xs text-slate-300 pointer-events-auto">
        <span className="font-medium text-white">{visualizerLabel}</span>
        {activeProgram && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-amber-400">Program: {activeProgram.name}</span>
          </>
        )}
        {user && (
          <>
            <span aria-hidden="true">·</span>
            <span className="text-slate-400 tabular-nums">
              {programs.length} programs · {memories.length} memories
            </span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => void logOut()}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              Sign out
            </button>
          </>
        )}
      </div>

      {/* Signed-Out Sign-In Overlay */}
      {authReady && !user && (
        <div className="fixed inset-x-4 top-24 z-30 mx-auto max-w-md bg-[#111622]/95 border border-white/12 rounded-2xl p-6 shadow-2xl space-y-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#1D2433] border border-amber-400/30 shrink-0 flex items-center justify-center">
              {!avatarBroken ? (
                <img
                  src={NANG_PORTRAIT_URL}
                  alt="Nang Assistant companion portrait"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarBroken(true)}
                  className="w-full h-full object-cover object-top"
                />
              ) : (
                <AudioWaveform className="w-7 h-7 text-amber-400" />
              )}
            </div>
            <div>
              <h1 className="text-lg font-bold font-display text-white">
                Meet Nang, Your Best-Friend AI
              </h1>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                Infinite program storage, lifelong memory, custom training API, and zero-cost 3D visualizers.
              </p>
            </div>
          </div>

          {authError && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
              {authError}
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-400">
              Try orbiting or switching 3D visualizers below
            </span>
            <button
              type="button"
              onClick={handleSignIn}
              className="px-4 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              Sign in with Google
            </button>
          </div>
        </div>
      )}

      {/* Signed-In Profile Sync Error Banner */}
      {user && !profileReady && authError && (
        <div className="fixed inset-x-4 top-28 z-40 mx-auto max-w-lg bg-[#1A141A] border border-rose-500/35 rounded-xl p-4 shadow-2xl flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-rose-300">Could not sync your Nang cloud profile</p>
            <p className="text-xs text-rose-200/80 mt-0.5 break-words">{authError}</p>
          </div>
          <button
            type="button"
            onClick={() => void syncUserProfile(user)}
            className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Workspace Panels (Programs, Memories, Training & API) */}
      {user && profileReady && activeNav !== 'companion' && (
        <WorkspacePanels
          activeTab={activeNav}
          onClose={() => setActiveNav('companion')}
          programs={programs}
          activeProgramId={activeProgram?.id || null}
          onUseProgram={(prog) => void activateProgram(prog)}
          onDeactivateProgram={() => void deactivateActiveProgram()}
          onDeleteProgram={(prog) => void removeProgram(prog)}
          onOpenNewProgram={() => {
            setProgramDraft({
              name: '',
              description: '',
              instructions: '',
              theme: visualizerTheme,
            });
            setProgramModalOpen(true);
          }}
          memories={memories}
          onAddMemory={async (content, category) => {
            await saveMemory(content, category, 4, true);
            emitEffect('Memory Saved', 'remember', 'brain');
          }}
          onTogglePinMemory={async (mem) => {
            if (!user || !profileReady) return;
            const memPath = `users/${user.uid}/memories/${mem.id}`;
            try {
              await updateDoc(doc(db, memPath), {
                pinned: !mem.pinned,
                updatedAt: serverTimestamp(),
              });
              emitEffect(mem.pinned ? 'Unpinned Memory' : 'Pinned Memory', 'pin', 'pin');
            } catch (error) {
              handleFirestoreError(error, OperationType.UPDATE, memPath);
            }
          }}
          onDeleteMemory={async (mem) => {
            if (!user || !profileReady) return;
            const memPath = `users/${user.uid}/memories/${mem.id}`;
            try {
              await deleteDoc(doc(db, memPath));
              emitEffect('Deleted Memory', 'delete', 'trash');
            } catch (error) {
              handleFirestoreError(error, OperationType.DELETE, memPath);
            }
          }}
          trainingConfig={trainingConfig}
          trainingExamples={trainingExamples}
          onSaveTrainingConfig={handleSaveTrainingConfig}
          onAddTrainingExample={handleAddTrainingExample}
          onDeleteTrainingExample={handleDeleteTrainingExample}
        />
      )}

      {/* Collapsible Bottom Companion Dock */}
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[min(940px,94vw)] flex flex-col items-center pointer-events-none">
        {/* Collapse / Expand HUD Handle */}
        <button
          type="button"
          onClick={() => setHudCollapsed((c) => !c)}
          className="pointer-events-auto mb-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#111622]/95 border border-white/12 text-xs text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          {hudCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show Companion Controls (H)
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Controls (H)
            </>
          )}
        </button>

        {!hudCollapsed && (
          <div className="pointer-events-auto relative w-full bg-[#111622]/95 border border-white/12 rounded-2xl shadow-2xl p-3.5 space-y-3">
            {/* Floating Effect Bubbles near Nang Assistant Icon */}
            <EffectBubbles bubbles={bubbles} />

            {/* Mobile Tab Switcher */}
            {user && (
              <div className="flex md:hidden items-center gap-1 overflow-x-auto pb-1">
                {(
                  [
                    { id: 'companion', label: 'Companion' },
                    { id: 'programs', label: 'Programs' },
                    { id: 'memories', label: 'Memories' },
                    { id: 'training', label: 'Training & API' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveNav(item.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                      activeNav === item.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 bg-[#0B0E14]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}

            {/* Compact Live Conversation Feed (when in Companion view, signed in, and NOT on live voice call) */}
            {user && activeNav === 'companion' && !isOnCall && (
              <div
                ref={chatScrollRef}
                className="max-h-44 overflow-y-auto nang-scroll space-y-2 pr-1 select-text"
              >
                {messages.length === 0 ? (
                  <div className="px-3 py-2.5 rounded-xl bg-[#0B0E14]/80 border border-white/8 text-xs text-slate-300 leading-relaxed">
                    Hey, I&apos;m {companionDisplayName}. Talk to me live with{' '}
                    <span className="text-amber-300">Go On Call</span>, type anytime, or try{' '}
                    <span className="text-amber-300">
                      &ldquo;Hey Nang, create a new program for you to save&rdquo;
                    </span>
                    .
                  </div>
                ) : (
                  messages.slice(-18).map((msg) => (
                    <div
                      key={msg.id}
                      className={`group flex items-start justify-between gap-3 px-3 py-2 rounded-xl text-xs leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-[#1A2233] text-slate-100 ml-8'
                          : 'bg-[#0B0E14]/90 border border-white/8 text-slate-200 mr-8'
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span className="font-semibold text-amber-300">
                            {msg.role === 'user' ? 'You' : companionDisplayName}
                          </span>
                          {msg.programName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{msg.programName}</span>
                            </>
                          )}
                          {msg.isPinned && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-400">Pinned to Program</span>
                            </>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handlePinMessage(msg)}
                        disabled={msg.isPinned || sending}
                        title={
                          msg.isPinned
                            ? 'Already solidified as a program'
                            : 'Pin message to solidify a saved program'
                        }
                        aria-label="Pin message to program"
                        className={`p-1.5 rounded-md shrink-0 transition-colors cursor-pointer ${
                          msg.isPinned
                            ? 'text-emerald-400 bg-emerald-500/10 cursor-default'
                            : 'text-slate-400 hover:text-amber-400 hover:bg-white/5'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Inline Notices */}
            {(chatError || speechNotice || interimTranscript) && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-xs">
                {interimTranscript && (
                  <span className="text-amber-300">Hearing: &ldquo;{interimTranscript}&rdquo;</span>
                )}
                {speechNotice && <span className="text-rose-400">{speechNotice}</span>}
                {chatError && <span className="text-rose-400">{chatError}</span>}
              </div>
            )}

            {/* Live Voice Call HUD (replaces text messaging while On Call) */}
            {user && profileReady && isOnCall ? (
              <div
                data-testid="live-call-hud"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[#0B0E14] border border-emerald-500/35"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`relative w-11 h-11 rounded-xl overflow-hidden bg-[#1D2433] border-2 shrink-0 flex items-center justify-center transition-colors ${
                      liveCallStatus === 'speaking'
                        ? 'border-amber-400'
                        : 'border-emerald-400/70'
                    }`}
                    title={`${companionDisplayName} Live Call`}
                  >
                    {!avatarBroken ? (
                      <img
                        src={NANG_PORTRAIT_URL}
                        alt="Nang Assistant live call portrait"
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarBroken(true)}
                        className="w-full h-full object-cover object-top"
                      />
                    ) : (
                      <AudioWaveform className="w-5 h-5 text-emerald-400" />
                    )}
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span
                        className={
                          liveCallStatus === 'speaking'
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                        }
                      >
                        {liveCallStatus === 'connecting'
                          ? `Connecting live voice to ${companionDisplayName}...`
                          : liveCallStatus === 'speaking'
                            ? `${companionDisplayName} is speaking`
                            : liveMicMuted
                              ? 'Live Call · Mic Muted'
                              : `Live Voice · Listening`}
                      </span>
                      <span className="text-slate-400 tabular-nums font-mono">
                        {formatCallDuration(callSeconds)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 truncate">
                      {liveNangCaption
                        ? `${companionDisplayName}: ${liveNangCaption}`
                        : liveUserCaption
                          ? `You: ${liveUserCaption}`
                          : 'Speak naturally anytime — interrupt or ask to remember anything.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={toggleLiveMute}
                    aria-label={liveMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      liveMicMuted
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                        : 'bg-[#111622] text-slate-200 border-white/12 hover:text-white'
                    }`}
                  >
                    {liveMicMuted ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        Muted
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-emerald-400" />
                        Mic Live
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => endLiveCall(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-500 text-white text-xs font-semibold hover:bg-rose-400 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    End Call
                  </button>
                </div>
              </div>
            ) : (
              /* Main Companion Text Input & Avatar Row */
              <form onSubmit={handleSubmitForm} className="flex items-center gap-2.5">
                {/* Nang Assistant Icon */}
                <div
                  className="relative w-11 h-11 rounded-xl overflow-hidden bg-[#1D2433] border border-amber-400/40 shrink-0 flex items-center justify-center"
                  title={`${companionDisplayName} Companion`}
                >
                  {!avatarBroken ? (
                    <img
                      src={NANG_PORTRAIT_URL}
                      alt="Nang Assistant icon"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarBroken(true)}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <AudioWaveform className="w-5 h-5 text-amber-400" />
                  )}
                </div>

                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  disabled={!user || !profileReady || sending}
                  placeholder={
                    !user
                      ? 'Sign in with Google to chat with Nang...'
                      : !profileReady
                        ? 'Syncing your Nang profile...'
                        : `Talk to ${companionDisplayName} or say "Hey Nang, create a new program..."`
                  }
                  className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[#0B0E14] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 disabled:opacity-50"
                />

                {user && profileReady && (
                  <>
                    <button
                      type="button"
                      onClick={toggleSingleMic}
                      title="Voice command"
                      aria-label="Toggle voice input"
                      className={`p-2.5 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                        isListeningOnce
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-[#0B0E14] text-slate-300 border-white/12 hover:text-white'
                      }`}
                    >
                      {isListeningOnce ? (
                        <MicOff className="w-4 h-4" />
                      ) : (
                        <Mic className="w-4 h-4" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setProgramDraft({
                          name: '',
                          description: '',
                          instructions: messages[messages.length - 1]?.text || '',
                          theme: visualizerTheme,
                        });
                        setProgramModalOpen(true);
                        emitEffect('New Program', 'create', 'plus');
                      }}
                      title="Create new program"
                      aria-label="Create new program"
                      className="p-2.5 rounded-xl bg-[#0B0E14] border border-white/12 text-slate-300 hover:text-amber-400 transition-colors cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                    </button>

                    <button
                      type="submit"
                      disabled={sending || !inputText.trim()}
                      aria-label="Send message"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {sending ? 'Thinking' : 'Send'}
                    </button>
                  </>
                )}
              </form>
            )}

            {/* Bottom Dock Controls: Zero-Cost 3D Visualizer Switcher, Camera Presets, Audio Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/8 text-xs">
              <div className="flex items-center gap-1 overflow-x-auto">
                {VISUALIZER_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setVisualizerTheme(t.id);
                      setVisualizerLabel(t.label);
                      emitEffect(`Visualizer: ${t.label}`, 'visualizer', 'waveform', t.id);
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      visualizerTheme === t.id
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="hidden sm:flex items-center gap-1 pr-2 border-r border-white/10">
                  {(['hero', 'top', 'detail'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => visualizerRef.current?.setCameraPreset(preset)}
                      className="px-2 py-1 rounded-md text-slate-400 hover:text-white hover:bg-white/5 capitalize transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setCuesMuted((m) => !m)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-slate-300 hover:text-white hover:bg-white/5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {cuesMuted ? (
                    <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>{cuesMuted ? 'Cues Muted' : 'Audio Cues'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setVoiceReplyEnabled((v) => !v)}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    voiceReplyEnabled
                      ? 'text-emerald-400 bg-emerald-500/10'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Voice {voiceReplyEnabled ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Save Program Modal */}
      <ProgramModal
        open={programModalOpen}
        initialName={programDraft.name}
        initialDescription={programDraft.description}
        initialInstructions={programDraft.instructions}
        initialTheme={programDraft.theme}
        saving={savingProgram}
        onClose={() => setProgramModalOpen(false)}
        onSave={handleSaveModalProgram}
      />
    </div>
  );
}
