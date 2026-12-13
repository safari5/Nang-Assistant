import {
  computeRmsLevel,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
  resampleFloat32,
} from './liveAudioMath.ts';
import { triggerVisualPulse } from './audioCues.ts';
import type { MemoryCategory, VisualizerTheme } from '../types/nang.ts';

export type LiveCallStatus =
  | 'connecting'
  | 'listening'
  | 'speaking'
  | 'error'
  | 'closed';

export interface LiveCallContextPayload {
  activeProgram: {
    name: string;
    description: string;
    instructions: string;
  } | null;
  memories: Array<{ content: string; category: string; pinned?: boolean }>;
  installedPrograms: Array<{ name: string; description: string }>;
  trainingConfig?: {
    companionName?: string;
    tone?: string;
    coreDirectives?: string;
    traits?: string[];
  };
  trainingExamples: Array<{ userPrompt: string; idealResponse: string }>;
}

export interface LiveCallCallbacks {
  onStatusChange: (status: LiveCallStatus, errorMessage?: string) => void;
  onUserTranscript: (text: string) => void;
  onNangTranscript: (text: string) => void;
  onSaveMemoryTool: (args: {
    content: string;
    category: MemoryCategory;
    importance: number;
  }) => void;
  onSetVisualizerTool: (args: { theme: VisualizerTheme; label: string }) => void;
}

export interface LiveVoiceCallHandle {
  setMuted: (muted: boolean) => void;
  updateContext: (ctx: LiveCallContextPayload) => void;
  stop: () => void;
}

export async function startLiveVoiceCall(
  context: LiveCallContextPayload,
  callbacks: LiveCallCallbacks,
): Promise<LiveVoiceCallHandle> {
  if (
    typeof window === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error('Microphone streaming is unavailable in this browser.');
  }

  callbacks.onStatusChange('connecting');

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API is unavailable in this browser.');
  }

  let inputCtx: AudioContext | null = null;
  let outputCtx: AudioContext | null = null;
  let mediaStream: MediaStream | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let processorNode: ScriptProcessorNode | null = null;
  let silentGain: GainNode | null = null;
  let ws: WebSocket | null = null;
  let stopped = false;
  let muted = false;
  let isReady = false;

  // Gapless 24kHz playback scheduling state
  let nextStartTime = 0;
  const activeSources = new Set<AudioBufferSourceNode>();

  const clearAudioQueue = () => {
    for (const src of activeSources) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    }
    activeSources.clear();
    nextStartTime = 0;
  };

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    clearAudioQueue();
    if (processorNode) {
      processorNode.onaudioprocess = null;
      try {
        processorNode.disconnect();
      } catch {
        // ignore
      }
      processorNode = null;
    }
    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }
    if (silentGain) {
      try {
        silentGain.disconnect();
      } catch {
        // ignore
      }
      silentGain = null;
    }
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      mediaStream = null;
    }
    if (inputCtx) {
      void inputCtx.close().catch(() => {});
      inputCtx = null;
    }
    if (outputCtx) {
      void outputCtx.close().catch(() => {});
      outputCtx = null;
    }
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    ws = null;
  };

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    inputCtx = new AudioCtx({ sampleRate: 16000 });
    outputCtx = new AudioCtx({ sampleRate: 24000 });
    if (inputCtx.state === 'suspended') {
      await inputCtx.resume();
    }
    if (outputCtx.state === 'suspended') {
      await outputCtx.resume();
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/nang/live`;
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      if (stopped || !ws) return;
      ws.send(JSON.stringify({ type: 'start', context }));
    };

    ws.onmessage = (event) => {
      if (stopped) return;
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        message?: string;
        name?: string;
        args?: Record<string, unknown>;
      };
      try {
        msg = JSON.parse(String(event.data)) as typeof msg;
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        isReady = true;
        callbacks.onStatusChange('listening');
        return;
      }

      if (msg.type === 'audio' && msg.data && outputCtx) {
        callbacks.onStatusChange('speaking');
        const floatSamples = pcm16Base64ToFloat32(msg.data);
        if (floatSamples.length === 0) return;

        const level = computeRmsLevel(floatSamples);
        if (level > 0.08) {
          triggerVisualPulse(0.65 + level * 0.55);
        }

        const buffer = outputCtx.createBuffer(1, floatSamples.length, 24000);
        buffer.getChannelData(0).set(floatSamples);

        const src = outputCtx.createBufferSource();
        src.buffer = buffer;
        src.connect(outputCtx.destination);

        const now = outputCtx.currentTime;
        const startAt = Math.max(now + 0.02, nextStartTime);
        nextStartTime = startAt + buffer.duration;

        activeSources.add(src);
        src.onended = () => {
          activeSources.delete(src);
          if (!stopped && activeSources.size === 0) {
            callbacks.onStatusChange('listening');
          }
        };
        src.start(startAt);
        return;
      }

      if (msg.type === 'interrupted') {
        clearAudioQueue();
        callbacks.onStatusChange('listening');
        return;
      }

      if (msg.type === 'input_transcript' && msg.text) {
        callbacks.onUserTranscript(msg.text);
        return;
      }

      if (msg.type === 'output_transcript' && msg.text) {
        callbacks.onNangTranscript(msg.text);
        return;
      }

      if (msg.type === 'tool_call' && msg.name && msg.args) {
        if (msg.name === 'save_memory') {
          callbacks.onSaveMemoryTool({
            content: String(msg.args.content || ''),
            category: (msg.args.category as MemoryCategory) || 'fact',
            importance: Number(msg.args.importance) || 4,
          });
        } else if (msg.name === 'set_visualizer') {
          callbacks.onSetVisualizerTool({
            theme: (msg.args.theme as VisualizerTheme) || 'beacon',
            label: String(msg.args.label || 'Companion Core'),
          });
        }
        return;
      }

      if (msg.type === 'error') {
        callbacks.onStatusChange(
          'error',
          msg.message || 'Live voice connection encountered an error.',
        );
        cleanup();
        return;
      }

      if (msg.type === 'closed') {
        callbacks.onStatusChange('closed');
        cleanup();
      }
    };

    ws.onerror = () => {
      if (!stopped) {
        callbacks.onStatusChange('error', 'Live voice WebSocket connection failed.');
        cleanup();
      }
    };

    ws.onclose = () => {
      if (!stopped) {
        callbacks.onStatusChange('closed');
        cleanup();
      }
    };

    sourceNode = inputCtx.createMediaStreamSource(mediaStream);
    processorNode = inputCtx.createScriptProcessor(4096, 1, 1);
    silentGain = inputCtx.createGain();
    silentGain.gain.value = 0;

    const nativeRate = inputCtx.sampleRate;
    processorNode.onaudioprocess = (ev) => {
      if (stopped || muted || !isReady || !ws || ws.readyState !== WebSocket.OPEN) {
        return;
      }
      const raw = ev.inputBuffer.getChannelData(0);
      const pcmSamples =
        nativeRate === 16000 ? raw : resampleFloat32(raw, nativeRate, 16000);
      const base64 = float32ToPcm16Base64(pcmSamples);
      ws.send(JSON.stringify({ type: 'audio', data: base64 }));
    };

    sourceNode.connect(processorNode);
    processorNode.connect(silentGain);
    silentGain.connect(inputCtx.destination);
  } catch (err) {
    cleanup();
    throw err;
  }

  return {
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
    },
    updateContext: (nextContext: LiveCallContextPayload) => {
      if (!stopped && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'context_update', context: nextContext }));
      }
    },
    stop: () => {
      cleanup();
      callbacks.onStatusChange('closed');
    },
  };
}
