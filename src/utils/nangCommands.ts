import type { VisualizerTheme } from '../types/nang.ts';

export type NangCommand =
  | { type: 'create_program'; suggestedName?: string; raw: string }
  | { type: 'use_program'; targetName: string; raw: string }
  | { type: 'list_programs'; raw: string }
  | { type: 'delete_program'; targetName: string; raw: string }
  | { type: 'pin_last'; raw: string }
  | { type: 'remember'; memoryText: string; raw: string }
  | { type: 'chat'; raw: string };

export function slugifyProgramName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s_-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 110);
  return cleaned || `program-${Date.now()}`;
}

export function inferVisualizerFromText(text: string): {
  theme: VisualizerTheme;
  label: string;
} {
  const lower = text.toLowerCase();

  if (
    /\b(space|star|stars|planet|planets|moon|galaxy|cosmos|cosmic|universe|orbit|solar|astronomy|sky|nebula)\b/.test(
      lower,
    )
  ) {
    return { theme: 'cosmic', label: 'Celestial Orrery' };
  }

  if (
    /\b(tree|forest|plant|nature|garden|leaf|leaves|botanical|ocean|water|rain|mountain|earth|river|flower)\b/.test(
      lower,
    )
  ) {
    return { theme: 'botanical', label: 'Botanical Canopy' };
  }

  if (
    /\b(music|song|beat|audio|sound|rhythm|melody|piano|guitar|dj|concert|podcast|sing|track|vibe)\b/.test(
      lower,
    )
  ) {
    return { theme: 'harmonic', label: 'Harmonic Spectrum' };
  }

  if (
    /\b(code|program|software|api|algorithm|ai|brain|neural|data|tech|system|database|debug|build|server)\b/.test(
      lower,
    )
  ) {
    return { theme: 'lattice', label: 'Neural Lattice' };
  }

  if (
    /\b(home|house|coffee|cafe|city|travel|trip|room|architect|building|studio|morning|evening|desk)\b/.test(
      lower,
    )
  ) {
    return { theme: 'sanctuary', label: 'Studio Sanctuary' };
  }

  if (
    /\b(heart|friend|love|feel|feeling|calm|peace|breathe|stress|happy|grateful|meditate|lotus|support|care)\b/.test(
      lower,
    )
  ) {
    return { theme: 'lotus', label: 'Harmonic Lotus' };
  }

  return { theme: 'beacon', label: 'Companion Core' };
}

export function parseNangCommand(input: string): NangCommand {
  const raw = input.trim();
  const normalized = raw
    .toLowerCase()
    .replace(/[.,!?;:'"()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Rule 6: "show me a full list of programs that are installed" (or close variants)
  if (
    /\b(show me (a )?(full )?list of (the )?programs|list (all )?(installed )?programs|what programs (are )?installed|check programs installed)\b/.test(
      normalized,
    )
  ) {
    return { type: 'list_programs', raw };
  }

  // Rule 4: "Hey Nang, create a new program for you too/to save"
  const createWithNameMatch = raw.match(
    /(?:hey\s+nang[\s,]*|nang[\s,]*)?(?:create|save|make)\s+(?:a\s+)?new\s+program(?:\s+for\s+you\s+too?\s+save)?(?:\s+(?:called|named)\s+(.+))?$/i,
  );
  if (createWithNameMatch) {
    return {
      type: 'create_program',
      suggestedName: createWithNameMatch[1]?.trim() || undefined,
      raw,
    };
  }
  if (
    /\b(create a new program|new program for you to save|new program for you too save|save a new program)\b/.test(
      normalized,
    )
  ) {
    return { type: 'create_program', raw };
  }

  // Rule 7: "Hey Nang, delete the <program name>" or "Hey Nang, delete <program name>"
  const deleteMatch = raw.match(
    /(?:hey\s+nang[\s,]*|nang[\s,]*)?delete\s+(?:the\s+)?(?:program\s+)?(.+)$/i,
  );
  if (deleteMatch && deleteMatch[1]) {
    const targetName = deleteMatch[1]
      .trim()
      .replace(/[.!?]+$/, '')
      .replace(/^(?:the\s+)?program\s+/i, '')
      .replace(/\s+program$/i, '')
      .trim();
    if (targetName) {
      return { type: 'delete_program', targetName, raw };
    }
  }

  // Rule 5: "Hey Nang, use <program name>"
  const useMatch = raw.match(
    /(?:hey\s+nang[\s,]*|nang[\s,]*)?(?:use|activate|run|load|open)\s+(?:the\s+)?(?:program\s+)?(.+)$/i,
  );
  if (useMatch && useMatch[1]) {
    const targetName = useMatch[1]
      .trim()
      .replace(/[.!?]+$/, '')
      .replace(/^(?:the\s+)?program\s+/i, '')
      .replace(/\s+program$/i, '')
      .trim();
    if (targetName && !['this', 'that', 'it'].includes(targetName.toLowerCase())) {
      return { type: 'use_program', targetName, raw };
    }
  }

  // Rule 3: Pin message voice command
  if (
    /^(?:hey\s+nang[\s,]*|nang[\s,]*)?pin\s+(?:this|that|last\s+message|message|it|this\s+program|that\s+message)\b/i.test(
      raw,
    ) ||
    normalized === 'pin' ||
    normalized === 'hey nang pin'
  ) {
    return { type: 'pin_last', raw };
  }

  // Rule 2: Explicit remember command
  const rememberMatch = raw.match(
    /^(?:hey\s+nang[\s,]*|nang[\s,]*)?remember\s+(?:that\s+)?(.+)$/i,
  );
  if (rememberMatch && rememberMatch[1] && rememberMatch[1].trim().length > 2) {
    return { type: 'remember', memoryText: rememberMatch[1].trim(), raw };
  }

  return { type: 'chat', raw };
}
