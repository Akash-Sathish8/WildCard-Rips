import { z } from 'zod';

export const CONCENTRATIONS = ['cologne', 'edt', 'edp', 'parfum', 'extrait'] as const;
export const CONDITIONS = ['sealed', 'unboxed', 'tester', 'partial'] as const;
export const FAMILIES = ['fresh', 'citrus', 'aquatic', 'aromatic', 'woody', 'amber', 'leather', 'gourmand', 'floral'] as const;
export const GENDERS = ['men', 'women', 'unisex'] as const;

/** Batch codes as printed on the bottle or box, normalized to upper case with no spaces. */
export const BATCH_CODE_RE = /^[A-Z0-9]{3,12}$/;

export const fragranceAttributesSchema = z
  .object({
    brand: z.string().min(1).max(80),
    /** The fragrance line, e.g. "Aventus". */
    name: z.string().min(1).max(120),
    concentration: z.enum(CONCENTRATIONS),
    sizeMl: z.number().int().min(1).max(1000),
    condition: z.enum(CONDITIONS),
    /** Whole percent of the bottle that is left. 100 unless the item is a partial. */
    fillPercent: z.number().int().min(1).max(100),
    family: z.enum(FAMILIES),
    batchCode: z.string().regex(BATCH_CODE_RE, 'Batch code must be 3 to 12 upper-case letters or digits'),
    /** Production year decoded from the batch code, if known. */
    productionYear: z.number().int().min(1900).max(2100).nullable().default(null),
    discontinued: z.boolean().default(false),
    /** Who the fragrance is marketed to, if known. */
    gender: z.enum(GENDERS).nullable().default(null),
    /** Year the fragrance line launched (not this unit's production year). */
    launchYear: z.number().int().min(1900).max(2100).nullable().default(null),
    /** Market comps captured at intake for a full bottle (integer cents string), if any. */
    guideValueCents: z.string().regex(/^\d+$/).nullable().default(null),
  })
  .superRefine((a, ctx) => {
    if (a.condition === 'partial' && a.fillPercent === 100) {
      ctx.addIssue({ code: 'custom', path: ['fillPercent'], message: 'A partial must be under 100% full' });
    }
    if (a.condition !== 'partial' && a.fillPercent !== 100) {
      ctx.addIssue({ code: 'custom', path: ['fillPercent'], message: 'Only partials can be under 100% full' });
    }
  });

export type FragranceAttributes = z.infer<typeof fragranceAttributesSchema>;
export type Concentration = (typeof CONCENTRATIONS)[number];
export type Condition = (typeof CONDITIONS)[number];
export type Family = (typeof FAMILIES)[number];
