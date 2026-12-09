// A TypeScript enum (it needs more than stripping the types) read as a zod native enum.
import { z } from 'astro/zod';

export enum Tone {
  Light = 'light',
  Dark = 'dark',
}

export const tone = z.nativeEnum(Tone).optional();
