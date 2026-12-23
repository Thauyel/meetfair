import { z } from "zod";
import { haversine } from "./geo";
import { CATEGORIES, FILTERS, LIMITS_MIN, MAX_PEOPLE, MIN_PEOPLE, MODES } from "./types";

export const latLonSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

/** "YYYY-MM-DDTHH:mm" that is also a real date: 2026-02-31 is not. */
export const wallClockSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  });

export const searchRequestSchema = z.object({
  people: z
    .array(z.object({ mode: z.enum(MODES), point: latLonSchema, maxMin: z.literal(LIMITS_MIN).optional() }))
    .min(MIN_PEOPLE)
    .max(MAX_PEOPLE),
  when: z.union([z.literal(""), wallClockSchema]),
  categories: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length),
  text: z.string().max(60),
  filters: z.array(z.enum(FILTERS)).max(FILTERS.length),
});

export function maxSpreadKm(points: { lat: number; lon: number }[]): number {
  let max = 0;
  for (let i = 0; i < points.length; i++)
    for (let j = i + 1; j < points.length; j++) max = Math.max(max, haversine(points[i], points[j]) / 1000);
  return max;
}
