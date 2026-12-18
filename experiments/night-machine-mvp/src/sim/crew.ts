import type { SkillKind, Trait } from './types';

export interface CrewTemplate {
  name: string; trait: Trait; skill: SkillKind; bio: string;
  shooting: number; crafting: number; medicine: number;
}

export const STARTING_CREW = [0, 1, 2, 3];

export const CREW: CrewTemplate[] = [
  { name: 'Pip', trait: 'brave', skill: 'rally', shooting: 4, crafting: 2, medicine: 1,
    bio: 'Ran signal lamps on the old rail line. Still hums the shift songs.' },
  { name: 'Moss', trait: 'medic', skill: 'triage', shooting: 2, crafting: 1, medicine: 4,
    bio: "Pip's older sibling. Has stitched every one of you back together at least once." },
  { name: 'Juniper', trait: 'tinker', skill: 'patch', shooting: 2, crafting: 4, medicine: 1,
    bio: 'Built the crane out of a drawbridge winch. Talks to bolts.' },
  { name: 'Bramble', trait: 'nighteyed', skill: 'flare', shooting: 3, crafting: 2, medicine: 2,
    bio: 'Grew up in the deep mines. Says the dark has a texture.' },
  // Survivors that can be found in wrecks
  { name: 'Wren', trait: 'cheerful', skill: 'vent', shooting: 2, crafting: 3, medicine: 2,
    bio: 'Found sleeping in a boiler. Laughs at the worst possible moments.' },
  { name: 'Sorrel', trait: 'glutton', skill: 'rally', shooting: 4, crafting: 1, medicine: 1,
    bio: 'Former lighthouse guard. Eats like the night is about to end.' },
  { name: 'Fennel', trait: 'sleepy', skill: 'patch', shooting: 1, crafting: 4, medicine: 2,
    bio: 'Clockmaker. Naps between ticks.' },
  { name: 'Cobble', trait: 'steady', skill: 'triage', shooting: 2, crafting: 2, medicine: 3,
    bio: 'Walked alone for forty nights. Nothing surprises Cobble anymore.' },
  { name: 'Hazel', trait: 'brave', skill: 'flare', shooting: 3, crafting: 2, medicine: 2,
    bio: 'Carries a lantern with no oil in it. Will not explain why.' },
  { name: 'Thistle', trait: 'tinker', skill: 'vent', shooting: 2, crafting: 3, medicine: 1,
    bio: 'Stole a generator once. Brought it back improved.' },
];

export const TRAIT_TEXT: Record<Trait, string> = {
  brave: 'Brave: no fear of the dark, towers fire 10% faster',
  medic: 'Medic: first aid 50% faster',
  tinker: 'Tinker: crafting, building and repair 30% faster',
  nighteyed: 'Night-eyed: +1.5 tower range',
  glutton: 'Glutton: gets hungry 40% faster, loves meals',
  sleepy: 'Sleepy: tires 30% faster',
  cheerful: 'Cheerful: +10 mood',
  steady: 'Steady: mood never drops far',
};

export const SKILL_TEXT: Record<SkillKind, string> = {
  rally: 'Rally: all towers fire 40% faster for 10 s',
  triage: 'Triage: stop bleeding and heal 20 for crew within 4 tiles',
  patch: 'Patch: restore 60% HP to the most damaged wall within 6 tiles',
  flare: 'Flare: light a spot for 12 s (click a target)',
  vent: 'Vent: cool the generator by 40 heat',
};
