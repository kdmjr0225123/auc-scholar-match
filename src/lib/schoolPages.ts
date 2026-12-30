// Per-school landing pages (/morehouse, /spelman, /clark-atlanta,
// /morris-brown). Single source for slug <-> school <-> copy; Landing
// renders one shared body with these four touchpoints swapped in.
//
// Copy discipline: no per-school stats, counts, or dollar figures here.
// The only numbers on a school page are the live catalog stats Landing
// already fetches and the student's own preview estimate — the catalog
// can't support school-level claims yet.

import type { PreviewSchool } from './matchPreview';

export interface SchoolPage {
  slug: string;            // URL segment (hyphens)
  school: PreviewSchool;   // RPC / DB value (underscores) — never pass slug to the RPC
  label: string;           // "Morehouse College"
  short: string;           // "Morehouse"
  kicker: string;
  heroSub: string;
  foundingLine: string;
  title: string;
  description: string;
}

export const SCHOOL_PAGES: SchoolPage[] = [
  {
    slug: 'morehouse', school: 'morehouse',
    label: 'Morehouse College', short: 'Morehouse',
    kicker: 'Built for Morehouse College',
    heroSub: 'Elevaid matches Morehouse students to classified scholarships, checked against your GPA and major, requirement by requirement. It takes about two minutes, and it is free for students.',
    foundingLine: 'Founding Circle invites are going out across the AUC, Morehouse included. Pro is free for the pilot term.',
    title: 'Elevaid — Scholarships for Morehouse College Students',
    description: 'Elevaid matches Morehouse College students to classified scholarships they actually qualify for — requirement by requirement, direct sponsor links, free always.',
  },
  {
    slug: 'spelman', school: 'spelman',
    label: 'Spelman College', short: 'Spelman',
    kicker: 'Built for Spelman College',
    heroSub: 'Elevaid matches Spelman students to classified scholarships, checked against your GPA and major, requirement by requirement. It takes about two minutes, and it is free for students.',
    foundingLine: 'Founding Circle invites are going out across the AUC, Spelman included. Pro is free for the pilot term.',
    title: 'Elevaid — Scholarships for Spelman College Students',
    description: 'Elevaid matches Spelman College students to classified scholarships they actually qualify for — requirement by requirement, direct sponsor links, free always.',
  },
  {
    slug: 'clark-atlanta', school: 'clark_atlanta',
    label: 'Clark Atlanta University', short: 'Clark Atlanta',
    kicker: 'Built for Clark Atlanta University',
    heroSub: 'Elevaid matches Clark Atlanta students to classified scholarships, checked against your GPA and major, requirement by requirement. It takes about two minutes, and it is free for students.',
    foundingLine: 'Founding Circle invites are going out across the AUC, Clark Atlanta included. Pro is free for the pilot term.',
    title: 'Elevaid — Scholarships for Clark Atlanta University Students',
    description: 'Elevaid matches Clark Atlanta University students to classified scholarships they actually qualify for — requirement by requirement, direct sponsor links, free always.',
  },
  {
    slug: 'morris-brown', school: 'morris_brown',
    label: 'Morris Brown College', short: 'Morris Brown',
    kicker: 'Built for Morris Brown College',
    heroSub: 'Elevaid matches Morris Brown students to classified scholarships, checked against your GPA and major, requirement by requirement. It takes about two minutes, and it is free for students.',
    foundingLine: 'Founding Circle invites are going out across the AUC, Morris Brown included. Pro is free for the pilot term.',
    title: 'Elevaid — Scholarships for Morris Brown College Students',
    description: 'Elevaid matches Morris Brown College students to classified scholarships they actually qualify for — requirement by requirement, direct sponsor links, free always.',
  },
];

export const schoolPageBySlug = (slug: string | undefined): SchoolPage | null =>
  SCHOOL_PAGES.find((p) => p.slug === slug) ?? null;
