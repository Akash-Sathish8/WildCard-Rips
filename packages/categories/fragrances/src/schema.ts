import { z } from 'zod';

export const CONCENTRATIONS = ['cologne', 'edt', 'edp', 'parfum', 'extrait'] as const;
export const CONDITIONS = ['sealed', 'unboxed', 'tester', 'partial'] as const;
export const FAMILIES = ['fresh', 'citrus', 'aquatic', 'aromatic', 'woody', 'amber', 'leather', 'gourmand', 'floral'] as const;
export const GENDERS = ['men', 'women', 'unisex'] as const;

export const fragranceAttributesSchema = z
  .object({
    brand: z.string().min(1).max(80),
    /** The fragrance line, e.g. "Aventus". */
    name: z.string().min(1).max(120),
    concentration: z.enum(CONCENTRATIONS),
    sizeMl: z.number().int().min(1).max(1000).nullable(),
    // A sample can be sold by the vial, with no metric quantity printed by the supplier.
    vialSize: z.enum(['vial', 'vial on card', '0.02 oz vial', '0.04 oz vial', '0.05 oz vial', '0.06 oz vial', '0.17 oz vial']).optional(),
    condition: z.enum(CONDITIONS),
    /** Whole percent of the bottle that is left. 100 unless the item is a partial. */
    fillPercent: z.number().int().min(1).max(100),
    family: z.enum(FAMILIES),
    discontinued: z.boolean().default(false),
    /** Who the fragrance is marketed to, if known. */
    gender: z.enum(GENDERS).nullable().default(null),
    /** Year the fragrance line launched. */
    launchYear: z.number().int().min(1900).max(2100).nullable().default(null),
    /** Market comps captured at intake for a full bottle (integer cents string), if any. */
    guideValueCents: z.string().regex(/^\d+$/).nullable().default(null),
  })
  .superRefine((a, ctx) => {
    if ((a.sizeMl === null) !== (a.vialSize !== undefined)) {
      ctx.addIssue({ code: 'custom', path: ['sizeMl'], message: 'Specify either the bottle volume or the sample size' });
    }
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
