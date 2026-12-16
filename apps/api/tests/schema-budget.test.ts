import {
  demoAppDraftSchema,
  nameSuggestionsSchema,
  ownerExtractionSchema,
  websiteDraftSchema,
  websitePlanSchema,
} from '@kenyx/shared';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { resultSchema } from '../src/providers/research.ts';
import { outputFormat } from '../src/providers/text.ts';

/*
 * Claude compiles every structured-output schema into a grammar and refuses one that is too large
 * ("The compiled grammar is too large"). Fakes in tests never compile grammars, so these budgets
 * guard the size instead. Each schema below was sent to the real API and accepted. Refused were: a
 * version with a 41-value icon enum, optional item fields and an eighth section branch; and one with
 * seven branches where the item list appeared in two of them. Bytes alone do not track the grammar:
 * properties (with shared definitions counted at every use) and union branches do.
 * Raising a budget needs a check against the real API first.
 */
const BUDGETS: Record<
  string,
  {
    schema: z.ZodType;
    bytes: number;
    enumValues: number;
    anyOf: number;
    properties: number;
    branches: number;
  }
> = {
  // With software need detection (extract-v6, 2,083 bytes, 75 properties): accepted by the real API.
  owner_extraction: {
    schema: ownerExtractionSchema,
    bytes: 2_200,
    enumValues: 4,
    anyOf: 1,
    properties: 75,
    branches: 2,
  },
  // Demo software: twelve block kinds share one block shape (demo-v1, 2,065 bytes, 28 properties):
  // accepted by the real API.
  demo_app: {
    schema: demoAppDraftSchema,
    bytes: 2_100,
    enumValues: 12,
    anyOf: 0,
    properties: 28,
    branches: 0,
  },
  // With art direction (plan-v6) and a section plan (plan-v9, 2,673 bytes, 24 properties): accepted
  // by the real API.
  website_plan: {
    schema: websitePlanSchema,
    bytes: 2_700,
    enumValues: 16,
    anyOf: 0,
    properties: 24,
    branches: 0,
  },
  // Names for a business being started (names-v1): accepted by the real API.
  name_suggestions: {
    schema: nameSuggestionsSchema,
    bytes: 400,
    enumValues: 0,
    anyOf: 0,
    properties: 3,
    branches: 0,
  },
  // Business research with industry notes, a found business name and name checks: accepted by the real API.
  research: { schema: resultSchema, bytes: 2_000, enumValues: 9, anyOf: 0, properties: 16, branches: 0 },
  // Ten section types share the labels shape (three label lists and seven sample screens): accepted
  // by the real API. With a catalog item's category and details (content-v11, 3,874 bytes, 46
  // properties): accepted by the real API.
  website_content: {
    schema: websiteDraftSchema,
    bytes: 3_900,
    enumValues: 10,
    anyOf: 2,
    properties: 46,
    branches: 6,
  },
};

/** Properties as the grammar sees them: a shared definition counts at every place it is used. */
function inlinedProperties(node: unknown, defs: Record<string, unknown>, depth = 0): number {
  if (depth > 20) return 0;
  if (Array.isArray(node)) return node.reduce<number>((n, x) => n + inlinedProperties(x, defs, depth), 0);
  if (!node || typeof node !== 'object') return 0;
  const o = node as Record<string, unknown>;
  if (typeof o.$ref === 'string') return inlinedProperties(defs[o.$ref.split('/').pop()!], defs, depth + 1);
  let n = o.properties && typeof o.properties === 'object' ? Object.keys(o.properties).length : 0;
  for (const [k, v] of Object.entries(o)) if (k !== '$defs') n += inlinedProperties(v, defs, depth);
  return n;
}

interface Measure {
  largestEnum: number;
  anyOf: number;
  unionBranches: number;
  optional: string[];
}
function measure(
  node: unknown,
  path = '$',
  m: Measure = { largestEnum: 0, anyOf: 0, unionBranches: 0, optional: [] },
) {
  if (Array.isArray(node)) node.forEach((n, i) => measure(n, `${path}[${i}]`, m));
  else if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    if (Array.isArray(o.enum)) m.largestEnum = Math.max(m.largestEnum, o.enum.length);
    if (Array.isArray(o.anyOf)) {
      m.anyOf++;
      m.unionBranches = Math.max(m.unionBranches, o.anyOf.length);
    }
    if (o.type === 'object' && o.properties && typeof o.properties === 'object') {
      const required = new Set((o.required as string[] | undefined) ?? []);
      for (const k of Object.keys(o.properties)) if (!required.has(k)) m.optional.push(`${path}.${k}`);
    }
    for (const [k, v] of Object.entries(o)) measure(v, `${path}.${k}`, m);
  }
  return m;
}

describe('structured output schemas stay within the grammar size Claude accepts', () => {
  for (const [task, budget] of Object.entries(BUDGETS)) {
    it(task, () => {
      const json = outputFormat(budget.schema).schema;
      const m = measure(json);
      expect(JSON.stringify(json).length, 'schema bytes').toBeLessThanOrEqual(budget.bytes);
      expect(m.largestEnum, 'values in the largest enum').toBeLessThanOrEqual(budget.enumValues);
      expect(m.anyOf, 'unions').toBeLessThanOrEqual(budget.anyOf);
      expect(m.unionBranches, 'branches in one union').toBeLessThanOrEqual(budget.branches);
      const defs = ((json as { $defs?: Record<string, unknown> }).$defs ?? {}) as Record<string, unknown>;
      expect(inlinedProperties(json, defs), 'properties, definitions inlined').toBeLessThanOrEqual(
        budget.properties,
      );
      // Optional properties multiply the grammar; every field is required, defaults fill old data.
      expect(m.optional, 'optional properties').toEqual([]);
    });
  }
});
