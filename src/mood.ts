// How each mood looks: a face, and a colour the whole app takes on once she picks it.
// Sad turns the screen blue, tense turns it orange, and so on: one colour per feeling.
// The faces are system emoji, so they are drawn by the phone, not by us.
// Labels live in copy.ts (they are checked for glanceable wording). The sea gradients live in index.css, keyed by `data-mood`.

import type { CSSProperties } from 'react';
import type { StateId } from './engine/types';

/** A colour the app can take on. */
export interface Look {
  /** The library's colour class: every control inside takes this accent. */
  theme: string;
  /** The same accent as a value, for marks drawn outside the library: calendar dots, chart rows. */
  hex: string;
  /** A lighter step of the hue, for fills behind dark text. */
  soft: string;
  /**
   * A filled card or bubble is the accent under a white label. A yellow dark enough to carry white is brown,
   * so the yellows fill with this bright step instead, under a dark label. The accent stays for small marks and words.
   */
  bright?: { fill: string; ink: string };
}

export interface MoodLook extends Look {
  /** A system emoji. */
  emoji: string;
}

export const MOOD: Record<StateId, MoodLook> = {
  fine: { emoji: '😊', theme: 'k-color-brand-sun', hex: '#9a6c00', soft: '#ffe58a', bright: { fill: '#ffd033', ink: '#3d2c00' } },
  lowEnergy: { emoji: '🥱', theme: 'k-color-brand-slate', hex: '#5f6f86', soft: '#cdd6e0' },
  foggy: { emoji: '😶‍🌫️', theme: 'k-color-brand-violet', hex: '#7c5fd0', soft: '#cfc2f7' },
  tense: { emoji: '😬', theme: 'k-color-brand-orange', hex: '#cc4e12', soft: '#ffc995' },
  achy: { emoji: '😣', theme: 'k-color-brand-red', hex: '#d63b36', soft: '#ffb7ae' },
  down: { emoji: '😢', theme: 'k-color-brand-blue', hex: '#2f6fe0', soft: '#a3c0ff' },
  restless: { emoji: '😵‍💫', theme: 'k-color-brand-indigo', hex: '#4f55c8', soft: '#b9bcf7' },
  warm: { emoji: '🥵', theme: 'k-color-brand-amber', hex: '#ab5f1c', soft: '#ffd98a', bright: { fill: '#ffa63a', ink: '#40230a' } },
};

/** No mood said today: the open sea. */
export const SEA: Look = { theme: 'k-color-brand-tend', hex: '#087f9f', soft: '#a5e9f6' };

export const lookOf = (mood: StateId | null): Look => (mood ? MOOD[mood] : SEA);

/** The two variables a bright fill is read from, set beside the look's colour class. Nothing for a look that fills with its accent. */
export const brightVars = (look: Look): CSSProperties | undefined =>
  look.bright && ({ '--mood-fill': look.bright.fill, '--mood-ink': look.bright.ink } as CSSProperties);

/** How the library's filled button and its sent bubble take a bright fill: through its own colour keys, reading those variables. */
export const BRIGHT_BUTTON = { fillBgIos: 'bg-(--mood-fill) active:brightness-95', fillTextIos: 'text-(--mood-ink)' };
export const BRIGHT_BUBBLE = { bubbleSentIos: 'bg-(--mood-fill)', messageSent: 'text-(--mood-ink)' };
