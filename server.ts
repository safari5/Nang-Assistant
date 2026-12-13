import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  GoogleGenAI,
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

let cachedAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

// Live API (BidiGenerateContent) requires v1beta
function getLiveAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  if (!cachedLiveAi) {
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedLiveAi;
}

const VALID_THEMES = [
  'beacon',
  'cosmic',
  'botanical',
  'harmonic',
  'lattice',
  'sanctuary',
  'lotus',
] as const;

const VALID_CATEGORIES = [
  'fact',
  'preference',
  'goal',
  'person',
  'event',
  'pinned',
] as const;

interface ChatRequestBody {
  message: string;
  history?: Array<{ role: 'user' | 'nang'; text: string }>;
  activeProgram?: {
    name: string;
    description: string;
    instructions: string;
  } | null;
  memories?: Array<{ content: string; category: string; pinned?: boolean }>;
  installedPrograms?: Array<{ name: string; description: string }>;
  trainingConfig?: {
    companionName?: string;
    tone?: string;
    coreDirectives?: string;
    traits?: string[];
  };
  trainingExamples?: Array<{ userPrompt: string; idealResponse: string }>;
}

function buildSystemInstruction(body: ChatRequestBody): string {
  const name = body.trainingConfig?.companionName?.trim() || 'Nang';
  const tone = body.trainingConfig?.tone || 'warm_best_friend';
  const traits = body.trainingConfig?.traits?.length
    ? body.trainingConfig.traits.join(', ')
    : 'loyal, attentive, warm, grounded, encouraging, practical';
  const directives = body.trainingConfig?.coreDirectives?.trim() || '';

  const toneDescriptions: Record<string, string> = {
    warm_best_friend:
      'Speak like an attentive, loyal best friend who is always there for the user—natural, affectionate, clear, never robotic or overly formal.',
    playful_energetic:
      'Speak with bright, upbeat best-friend energy—curious, encouraging, playful, and genuinely excited to help.',
    calm_grounding:
      'Speak with calm, reassuring clarity—steady, thoughtful, soothing, and deeply supportive.',
    sharp_strategist:
      'Speak like a trusted best friend and sharp co-founder—warm, concise, honest, and action-oriented.',
  };

  const memoryLines = (body.memories || [])
    .slice(0, 35)
    .map((m) => `- [${m.category}${m.pinned ? ' · pinned' : ''}] ${m.content}`)
    .join('\n');

  const programListLines = (body.installedPrograms || [])
    .slice(0, 40)
    .map((p) => `- ${p.name}: ${p.description}`)
    .join('\n');

  const examplesLines = (body.trainingExamples || [])
    .slice(0, 12)
    .map(
      (ex, idx) =>
        `Example ${idx + 1}:\nUser: ${ex.userPrompt}\n${name}: ${ex.idealResponse}`,
    )
    .join('\n\n');

  return [
    `You are ${name}, a best-friend AI companion who is always there for the user (built for all-day on-call access).`,
    toneDescriptions[tone] || toneDescriptions.warm_best_friend,
    `Personality traits: ${traits}.`,
    directives ? `Custom training directives from the user:\n${directives}` : '',
    `Nang Tani Capabilities:`,
    `- You have infinite storage for user programs and long-term memories.`,
    `- You can remember anything the user shares (facts, preferences, goals, people, events).`,
    `- Keep replies conversational, human, and concise enough to feel great read aloud during an all-day call (typically 2-5 sentences unless the user asks for depth).`,
    body.activeProgram
      ? `CURRENTLY ACTIVE PROGRAM: "${body.activeProgram.name}"\nDescription: ${body.activeProgram.description}\nProgram Instructions:\n${body.activeProgram.instructions}\nFollow this active program faithfully while keeping your best-friend warmth.`
      : 'No specialized program is currently active; respond in your natural best-friend companion mode.',
    memoryLines
      ? `REMEMBERED FACTS & MEMORIES ABOUT THE USER:\n${memoryLines}`
      : 'No long-term memories saved yet.',
    programListLines
      ? `INSTALLED PROGRAMS:\n${programListLines}`
      : 'No custom programs installed yet.',
    examplesLines
      ? `FEW-SHOT TRAINING EXAMPLES (mirror this voice and style):\n${examplesLines}`
      : '',
    `VISUALIZER SELECTION:`,
    `Pick the best 3D procedural visualizerTheme for what we are talking about:`,
    `- "cosmic": space, stars, planets, universe, big dreams, nighttime`,
    `- "botanical": nature, plants, growth, walks, water, outdoors`,
    `- "harmonic": music, audio, rhythms, podcasts, sound, creativity`,
    `- "lattice": coding, programs, systems, tech, work, logic, APIs`,
    `- "sanctuary": home, coffee, daily routines, travel, architecture, cozy life`,
    `- "lotus": feelings, friendship, calm, mindfulness, support, emotional check-ins`,
    `- "beacon": general chat or default companion presence`,
    `Also extract up to 2 concrete new long-term memories ONLY if the user revealed a durable personal fact, preference, goal, important person, or upcoming event worth remembering.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildLiveVoiceInstruction(body: Partial<ChatRequestBody>): string {
  const name = body.trainingConfig?.companionName?.trim() || 'Nang';
  const tone = body.trainingConfig?.tone || 'warm_best_friend';
  const traits = body.trainingConfig?.traits?.length
    ? body.trainingConfig.traits.join(', ')
    : 'loyal, attentive, warm, grounded, encouraging, practical';
  const directives = body.trainingConfig?.coreDirectives?.trim() || '';

  const toneDescriptions: Record<string, string> = {
    warm_best_friend:
      'Speak like an attentive, loyal best friend on a real-time phone call—warm, natural, expressive, never robotic.',
    playful_energetic:
      'Speak with bright, upbeat best-friend energy on a live call—curious, playful, and genuinely excited to chat.',
    calm_grounding:
      'Speak with calm, soothing clarity on a live voice call—steady, thoughtful, and deeply supportive.',
    sharp_strategist:
      'Speak like a trusted best friend and sharp co-founder on a quick voice call—warm, crisp, honest, and practical.',
  };

  const memoryLines = (body.memories || [])
    .slice(0, 35)
    .map((m) => `- [${m.category}${m.pinned ? ' · pinned' : ''}] ${m.content}`)
    .join('\n');

  const programListLines = (body.installedPrograms || [])
    .slice(0, 40)
    .map((p) => `- ${p.name}: ${p.description}`)
    .join('\n');

  const examplesLines = (body.trainingExamples || [])
    .slice(0, 10)
    .map(
      (ex, idx) =>
        `Example ${idx + 1}:\nUser: ${ex.userPrompt}\n${name}: ${ex.idealResponse}`,
    )
    .join('\n\n');

  return [
    `You are ${name}, the user's best-friend AI companion on a LIVE real-time voice call.`,
    toneDescriptions[tone] || toneDescriptions.warm_best_friend,
    `Personality traits: ${traits}.`,
    directives ? `Custom training directives from the user:\n${directives}` : '',
    `LIVE VOICE CALL RULES:`,
    `- You are talking live with your friend by voice—NEVER output markdown, bullet lists, asterisks, JSON, or emojis.`,
    `- Keep spoken turns natural, conversational, and concise (usually 1-3 sentences unless they ask you to go deeper) so dialogue flows back-and-forth effortlessly.`,
    `- If the user shares a durable personal fact, preference, goal, person, or event, or explicitly asks you to remember something, call the save_memory tool silently and confirm naturally in speech.`,
    `- When the topic clearly matches a 3D environment (cosmic, botanical, harmonic, lattice, sanctuary, lotus, beacon), you may call set_visualizer to update their 3D space.`,
    body.activeProgram
      ? `CURRENTLY ACTIVE PROGRAM: "${body.activeProgram.name}"\nDescription: ${body.activeProgram.description}\nInstructions:\n${body.activeProgram.instructions}`
      : 'No specialized program is active right now; talk in your natural best-friend mode.',
    memoryLines
      ? `REMEMBERED FACTS & MEMORIES:\n${memoryLines}`
      : 'No saved memories yet.',
    programListLines ? `INSTALLED PROGRAMS:\n${programListLines}` : '',
    examplesLines ? `VOICE EXAMPLES:\n${examplesLines}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

const saveMemoryTool: FunctionDeclaration = {
  name: 'save_memory',
  description:
    'Saves an important personal fact, preference, goal, person, or event the user mentioned during the live call.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      content: {
        type: Type.STRING,
        description: 'Concise factual summary to remember long-term.',
      },
      category: {
        type: Type.STRING,
        description: 'One of: fact, preference, goal, person, event',
      },
      importance: {
        type: Type.INTEGER,
        description: 'Importance from 1 to 5.',
      },
    },
    required: ['content', 'category'],
  },
};

const setVisualizerTool: FunctionDeclaration = {
  name: 'set_visualizer',
  description: 'Updates the live 3D procedural visualizer backdrop theme.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      theme: {
        type: Type.STRING,
        description:
          'One of: beacon, cosmic, botanical, harmonic, lattice, sanctuary, lotus',
      },
      label: {
        type: Type.STRING,
        description: 'Short 2-3 word scene title.',
      },
    },
    required: ['theme'],
  },
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/nang/health', (_req, res) => {
    res.json({
      status: 'ok',
      companion: 'Nang Assistant',
      model: 'gemini-4-hydrogen',
      liveModel: 'gemini-4-live',
      endpoints: {
        chat: 'POST /api/nang/chat',
        synthesizeProgram: 'POST /api/nang/synthesize-program',
        liveVoice: 'WS /api/nang/live',
      },
    });
  });

  app.post('/api/nang/chat', async (req, res) => {
    try {
      const body = req.body as ChatRequestBody;
      if (!body || typeof body.message !== 'string' || !body.message.trim()) {
        res.status(400).json({ error: 'A non-empty message string is required.' });
        return;
      }

      const ai = getAiClient();
      const systemInstruction = buildSystemInstruction(body);

      const historyTurns = (body.history || [])
        .slice(-14)
        .map((turn) => ({
          role: turn.role === 'nang' ? ('model' as const) : ('user' as const),
          parts: [{ text: turn.text }],
        }));

      const contents = [
        ...historyTurns,
        { role: 'user' as const, parts: [{ text: body.message.trim() }] },
      ];

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: {
                type: Type.STRING,
                description: 'Warm, helpful best-friend response from Nang.',
              },
              visualizerTheme: {
                type: Type.STRING,
                description:
                  'One of: beacon, cosmic, botanical, harmonic, lattice, sanctuary, lotus',
              },
              visualizerLabel: {
                type: Type.STRING,
                description: 'Short 2-4 word title for the active 3D scene.',
              },
              newMemories: {
                type: Type.ARRAY,
                description:
                  'Zero to two durable personal memories worth saving long-term.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    content: { type: Type.STRING },
                    category: {
                      type: Type.STRING,
                      description: 'One of: fact, preference, goal, person, event',
                    },
                    importance: { type: Type.INTEGER },
                  },
                  required: ['content', 'category', 'importance'],
                },
              },
            },
            required: ['reply', 'visualizerTheme', 'visualizerLabel', 'newMemories'],
          },
        },
      });

      const rawText = (response.text || '{}').trim();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = {
          reply: rawText || "I'm right here with you.",
          visualizerTheme: 'beacon',
          visualizerLabel: 'Companion Core',
          newMemories: [],
        };
      }

      const themeRaw = String(parsed.visualizerTheme || 'beacon');
      const visualizerTheme = (VALID_THEMES as readonly string[]).includes(themeRaw)
        ? themeRaw
        : 'beacon';

      const newMemories = Array.isArray(parsed.newMemories)
        ? parsed.newMemories
            .filter(
              (m): m is { content: string; category: string; importance: number } =>
                Boolean(m && typeof m.content === 'string' && m.content.trim()),
            )
            .slice(0, 2)
            .map((m) => ({
              content: m.content.trim().slice(0, 1800),
              category: (VALID_CATEGORIES as readonly string[]).includes(m.category)
                ? m.category
                : 'fact',
              importance: Math.min(5, Math.max(1, Math.round(Number(m.importance) || 3))),
            }))
        : [];

      res.json({
        reply: String(parsed.reply || '').trim() || "I'm right here with you.",
        visualizerTheme,
        visualizerLabel: (String(parsed.visualizerLabel || '').trim() || 'Companion Core').slice(0, 80),
        newMemories,
      });
    } catch (error: unknown) {
      console.error('Nang chat API error:', error);
      const message =
        error instanceof Error ? error.message : 'Failed to generate Nang response.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/nang/synthesize-program', async (req, res) => {
    try {
      const { sourceText, preferredName } = req.body as {
        sourceText?: string;
        preferredName?: string;
      };
      if (!sourceText || typeof sourceText !== 'string' || !sourceText.trim()) {
        res.status(400).json({ error: 'sourceText is required to solidify a program.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Convert this pinned message or idea into a reusable Nang Assistant Program.\n${
          preferredName ? `Preferred Name: ${preferredName}\n` : ''
        }Source Text:\n${sourceText.trim().slice(0, 4000)}`,
        config: {
          systemInstruction:
            'You distill conversations or ideas into clean, reusable AI assistant programs with a concise name, short description, clear instructions, and matching 3D visualizerTheme.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              description: { type: Type.STRING },
              instructions: { type: Type.STRING },
              visualizerTheme: { type: Type.STRING },
            },
            required: ['name', 'description', 'instructions', 'visualizerTheme'],
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      const themeRaw = String(parsed.visualizerTheme || 'lattice');
      const visualizerTheme = (VALID_THEMES as readonly string[]).includes(themeRaw)
        ? themeRaw
        : 'lattice';

      res.json({
        name: (String(preferredName || parsed.name || '').trim() || 'Saved Program').slice(0, 100),
        description: (String(parsed.description || '').trim() || 'Pinned companion workflow').slice(0, 450),
        instructions: (String(parsed.instructions || '').trim() || sourceText.trim()).slice(0, 7500),
        visualizerTheme,
      });
    } catch (error: unknown) {
      console.error('Nang synthesize-program error:', error);
      const message =
        error instanceof Error ? error.message : 'Failed to synthesize program.';
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/api/nang/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    const sendJson = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        context?: Partial<ChatRequestBody>;
      };
      try {
        msg = JSON.parse(rawData.toString()) as typeof msg;
      } catch {
        return;
      }

      if (msg.type === 'start' && !session) {
        try {
          const liveAi = getLiveAiClient();
          const systemInstruction = buildLiveVoiceInstruction(msg.context || {});

          session = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Puck' },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [{ functionDeclarations: [saveMemoryTool, setVisualizerTool] }],
              systemInstruction,
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (closed) return;
                const content = message.serverContent;
                if (content?.inputTranscription?.text) {
                  sendJson({
                    type: 'input_transcript',
                    text: content.inputTranscription.text,
                  });
                }
                if (content?.outputTranscription?.text) {
                  sendJson({
                    type: 'output_transcript',
                    text: content.outputTranscription.text,
                  });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendJson({ type: 'audio', data: part.inlineData.data });
                  }
                }
                if (content?.interrupted) {
                  sendJson({ type: 'interrupted' });
                }
                if (content?.turnComplete) {
                  sendJson({ type: 'turn_complete' });
                }
                for (const call of message.toolCall?.functionCalls ?? []) {
                  const args = (call.args || {}) as Record<string, unknown>;
                  if (call.name === 'save_memory') {
                    const memContent = String(args.content || '').trim().slice(0, 1800);
                    const catRaw = String(args.category || 'fact');
                    const category = (VALID_CATEGORIES as readonly string[]).includes(catRaw)
                      ? catRaw
                      : 'fact';
                    const importance = Math.min(
                      5,
                      Math.max(1, Math.round(Number(args.importance) || 4)),
                    );
                    if (memContent) {
                      sendJson({
                        type: 'tool_call',
                        name: 'save_memory',
                        args: { content: memContent, category, importance },
                      });
                    }
                    session?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: { saved: true },
                        },
                      ],
                    });
                  } else if (call.name === 'set_visualizer') {
                    const themeRaw = String(args.theme || 'beacon');
                    const theme = (VALID_THEMES as readonly string[]).includes(themeRaw)
                      ? themeRaw
                      : 'beacon';
                    const label = String(args.label || theme).slice(0, 80);
                    sendJson({
                      type: 'tool_call',
                      name: 'set_visualizer',
                      args: { theme, label },
                    });
                    session?.sendToolResponse({
                      functionResponses: [
                        {
                          id: call.id,
                          name: call.name,
                          response: { updated: true, theme },
                        },
                      ],
                    });
                  }
                }
              },
              onerror: (err) => {
                console.error('Gemini Live session error:', err);
                sendJson({
                  type: 'error',
                  message:
                    err instanceof Error
                      ? err.message
                      : 'Live voice connection encountered an error.',
                });
              },
              onclose: () => {
                if (!closed) {
                  sendJson({ type: 'closed' });
                }
              },
            },
          });

          if (closed) {
            session.close();
            session = null;
            return;
          }
          sendJson({ type: 'ready' });
        } catch (err) {
          console.error('Failed to connect Gemini Live:', err);
          sendJson({
            type: 'error',
            message:
              err instanceof Error ? err.message : 'Failed to start live voice call.',
          });
          clientWs.close();
        }
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string' && session) {
        session.sendRealtimeInput({
          audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
        });
        return;
      }

      if (msg.type === 'context_update' && msg.context && session) {
        session.sendContextUpdate({
          systemInstruction: buildLiveVoiceInstruction(msg.context),
        });
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // ignore close cleanup errors
      }
      session = null;
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Nang Assistant server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
