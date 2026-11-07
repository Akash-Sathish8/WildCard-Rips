import { z } from 'zod';

export const GRADERS = ['PCGS', 'NGC', 'none'] as const;
export const METALS = ['gold', 'silver', 'platinum', 'palladium', 'copper', 'nickel', 'clad'] as const;
export const PRECIOUS_METALS = new Set<Metal>(['gold', 'silver', 'platinum', 'palladium']);

/** PCGS: 7-8 digits. NGC: 7 digits, dash, 3 digits. */
export const CERT_FORMATS: Record<Exclude<Grader, 'none'>, RegExp> = {
  PCGS: /^\d{7,8}$/,
  NGC: /^\d{7}-\d{3}$/,
};

/** Sheldon-scale grade with prefix: MS70, PF69, PR68, AU58, VF30, G4, ... optional "+" */
export const GRADE_RE = /^(MS|PF|PR|SP|AU|XF|EF|VF|F|VG|G|AG|FR|P)-?(\d{1,2})\+?$/;

export const coinAttributesSchema = z
  .object({
    grader: z.enum(GRADERS),
    certNumber: z.string().nullable(),
    grade: z.string().regex(GRADE_RE, 'Grade must look like MS70, PF69 or AU58').nullable(),
    /** e.g. "First Strike", "DCAM", "RD", "FB" */
    designation: z.string().max(40).nullable().default(null),
    year: z.number().int().min(1700).max(2100),
    /** "W", "S", "CC", "D", "O"; null for no mint mark. */
    mintMark: z.string().regex(/^[A-Z]{1,2}$/).nullable(),
    denomination: z.string().min(1).max(20),
    country: z.string().regex(/^[A-Z]{2}$/).default('US'),
    series: z.string().min(1).max(80),
    metal: z.enum(METALS),
    /** Pure precious-metal content in millionths of a troy ounce (1 ozt = 1_000_000). */
    metalContentMicroOzt: z.number().int().min(0).max(1_000_000_000),
    /** Price-guide value captured at intake (integer cents string), if the guide has one. */
    guideValueCents: z.string().regex(/^\d+$/).nullable().default(null),
  })
  .superRefine((a, ctx) => {
    if (a.grader === 'none') {
      if (a.certNumber !== null) ctx.addIssue({ code: 'custom', path: ['certNumber'], message: 'Raw coins have no cert number' });
      return;
    }
    if (!a.certNumber || !CERT_FORMATS[a.grader].test(a.certNumber)) {
      ctx.addIssue({ code: 'custom', path: ['certNumber'], message: `Invalid ${a.grader} cert number` });
    }
    if (!a.grade) ctx.addIssue({ code: 'custom', path: ['grade'], message: 'Graded coins need a grade' });
    if (a.grade) {
      const n = Number(GRADE_RE.exec(a.grade)?.[2]);
      if (!(n >= 1 && n <= 70)) ctx.addIssue({ code: 'custom', path: ['grade'], message: 'Sheldon grades run 1 to 70' });
    }
  });

export type CoinAttributes = z.infer<typeof coinAttributesSchema>;
export type Grader = (typeof GRADERS)[number];
export type Metal = (typeof METALS)[number];
