import {
  Brain,
  List,
  Phone,
  Pin,
  Play,
  Plus,
  Sparkles,
  Trash2,
  AudioWaveform,
} from 'lucide-react';
import type { EffectBubble } from '../types/nang.ts';

interface EffectBubblesProps {
  bubbles: EffectBubble[];
}

function BubbleIcon({ name }: { name: EffectBubble['iconName'] }) {
  const cls = 'w-3.5 h-3.5 shrink-0';
  switch (name) {
    case 'pin':
      return <Pin className={cls} />;
    case 'play':
      return <Play className={cls} />;
    case 'trash':
      return <Trash2 className={cls} />;
    case 'list':
      return <List className={cls} />;
    case 'brain':
      return <Brain className={cls} />;
    case 'phone':
      return <Phone className={cls} />;
    case 'waveform':
      return <AudioWaveform className={cls} />;
    case 'plus':
      return <Plus className={cls} />;
    default:
      return <Sparkles className={cls} />;
  }
}

export function EffectBubbles({ bubbles }: EffectBubblesProps) {
  if (bubbles.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute -top-14 left-0 flex flex-col-reverse gap-1.5 z-30 min-w-[210px]"
    >
      {bubbles.map((b) => (
        <div
          key={b.id}
          className="nang-effect-bubble inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#161D2B] border border-amber-400/35 text-xs font-medium text-amber-100 shadow-lg w-fit max-w-[290px]"
        >
          <span className="text-amber-400">
            <BubbleIcon name={b.iconName} />
          </span>
          <span className="truncate">{b.label}</span>
          <span className="text-[11px] font-mono text-slate-400 shrink-0">
            · {b.cue}
          </span>
        </div>
      ))}
    </div>
  );
}
