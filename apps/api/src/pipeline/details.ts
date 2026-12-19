import {
  businessDataOf,
  LIST_FIELDS,
  ownerExtractionSchema,
  placeOf,
  SINGLE_FIELDS,
  type BusinessData,
  type OwnerExtraction,
  type ReviewFlag,
} from '@kenyx/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { metered } from '../context.ts';
import * as t from '../db/schema.ts';
import { ProviderError } from '../errors.ts';
import { withRetry } from '../retry.ts';
import { sectionText } from './corrections.ts';
import { validateExtraction } from './extraction.ts';
import { inTenant, type JobRun } from './job.ts';
import { EXTRACTION_SYSTEM, extractionUser } from './prompts.ts';
import { softwareNow } from './software.ts';

/** Reads what one owner said about themselves and their business. */
export async function readOwner(run: JobRun, text: string): Promise<OwnerExtraction> {
  const { ctx, job } = run;
  const ai = ctx.providers.text;
  if (!ai) {
    throw new ProviderError(
      'config',
      'The AI text provider is not set up on the server.',
      'no text provider',
    );
  }
  const result = await metered(
    ctx,
    ai,
    { tenantId: job.tenantId, operation: 'extract_owner', jobId: job.id },
    () =>
      withRetry(() =>
        ai.generate({
          task: 'owner_extraction',
          system: EXTRACTION_SYSTEM,
          user: extractionUser(text),
          schema: ownerExtractionSchema,
        }),
      ),
    (r) => ({ usage: r.usage }),
  );
  return result.output;
}

/** What the details were read from again: single corrected words, or a text written anew. Null: nothing. */
export type Refreshed = 'words' | 'text' | null;

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
const says = (text: string, value: string) => !!plain(value) && plain(text).includes(plain(value));

/**
 * After a person corrected what was said (services/unclear.ts empties the stored reading), the details
 * are read from the corrected text once more. Only details nobody typed or confirmed are replaced. After
 * single corrected words the names and the number are never touched.
 *
 * A text a person wrote anew (services/rewrite.ts) can change them as well: a name that is another one
 * there now, and a typed detail whose words are gone. What was typed beside the text always stays.
 */
export async function refreshDetails(run: JobRun, businessId: string): Promise<Refreshed> {
  const { ctx } = run;
  const row = await inTenant(run, async (tx) => {
    const [found] = await tx
      .select({ b: t.businesses, s: t.ownerSections, tr: t.transcripts })
      .from(t.businesses)
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .innerJoin(t.ownerSections, eq(t.ownerSections.id, t.businessOwners.ownerSectionId))
      .innerJoin(t.transcripts, eq(t.transcripts.id, t.ownerSections.transcriptId))
      .where(eq(t.businesses.id, businessId));
    return found;
  });
  // A transcript removed by retention has no reading either.
  if (!row || row.s.extraction || row.tr.status !== 'SUBMITTED') return null;
  const { s, tr } = row;
  const text = sectionText(tr.reviewedText, s);
  if (!text) return null;
  // Everything a person wrote since the details were last read
  const first = s.corrections.findIndex((c) => c.text !== undefined && !c.read);
  const edited = first >= 0;
  const before = edited
    ? sectionText(tr.reviewedText, { ...s, corrections: s.corrections.slice(0, first) })
    : '';
  const direct = new Set(s.corrections.slice(Math.max(0, first)).flatMap((c) => (edited && c.fields) || []));
  /** Said before the text was written anew, and not any more */
  const gone = (...values: string[]) => edited && values.some((v) => says(before, v) && !says(text, v));
  const added = (value: string) => edited && says(text, value) && !says(before, value);
  const extraction = await readOwner(run, text);
  const record = validateExtraction(extraction, text, ctx.config.DEFAULT_PHONE_REGION, true);
  await inTenant(run, async (tx) => {
    const [b] = await tx.select().from(t.businesses).where(eq(t.businesses.id, businessId)).for('update');
    if (!b) return;
    const f = t.businessFacts;
    const typed = new Set(
      (
        await tx
          .select({ field: f.fieldKey })
          .from(f)
          .where(and(eq(f.businessId, businessId), eq(f.sourceType, 'operator_edit'), isNull(f.supersededAt)))
      ).map((x) => x.field),
    );
    const known = businessDataOf(b.structuredData);
    const data: BusinessData = { ...known };
    const changed: string[] = [];
    const listOf = (value: BusinessData[keyof BusinessData]) =>
      Array.isArray(value) ? value : [value ?? ''];
    const take = <K extends keyof BusinessData>(field: K, read: BusinessData[K]) => {
      if (direct.has(field)) return;
      const left = gone(...listOf(known[field]));
      let value = read;
      if (typed.has(field) && !left) {
        // Typed by a person: only what the new text says in addition goes into a list.
        if (!Array.isArray(read)) return;
        const have = listOf(known[field]);
        const more = read.filter((v) => added(v) && !have.some((h) => plain(h) === plain(v)));
        value = [...have, ...more] as BusinessData[K];
      }
      const empty = value === null || (Array.isArray(value) && !value.length);
      if ((empty && !left) || JSON.stringify(value) === JSON.stringify(known[field])) return;
      data[field] = value;
      changed.push(field);
    };
    for (const x of SINGLE_FIELDS) take(x, record.data[x]);
    for (const x of LIST_FIELDS) take(x, record.data[x]);
    const [owner] = await tx
      .select()
      .from(t.businessOwners)
      .where(eq(t.businessOwners.id, b.businessOwnerId));
    let { name } = b;
    if (edited && owner) {
      const other = (field: string, now: string | null, read: string | null): read is string =>
        !!read &&
        read !== now &&
        !direct.has(field) &&
        (!now || gone(now) || (!typed.has(field) && added(read)));
      if (!record.nameProvisional && other('business_name', name, record.businessName)) {
        name = record.businessName;
        changed.push('business_name');
      }
      const fullName = other('owner_name', owner.fullName, record.ownerName) ? record.ownerName : null;
      if (fullName) changed.push('owner_name');
      // A number in place of the one that was known is taken when the text is saved, not here.
      const number =
        !owner.contactNumberNormalized && !direct.has('contact_number') ? record.contactNormalized : null;
      if (number) changed.push('contact_number');
      if (fullName || number) {
        await tx
          .update(t.businessOwners)
          .set({
            ...(fullName && { fullName }),
            ...(number && {
              contactNumberOriginal: record.contactOriginal,
              contactNumberNormalized: number,
            }),
          })
          .where(eq(t.businessOwners.id, owner.id));
      }
    }
    await tx
      .update(t.ownerSections)
      .set({
        extraction,
        uncertainStatements: extraction.uncertain_statements,
        corrections: s.corrections.map((c) => ({ ...c, read: true })),
      })
      .where(eq(t.ownerSections.id, s.id));
    const software = direct.has('software')
      ? null
      : softwareNow(b.software, extraction, text, edited ? before : undefined);
    if (software) await tx.update(t.businesses).set({ software }).where(eq(t.businesses.id, businessId));
    if (!changed.length) return;
    await tx
      .update(f)
      .set({ supersededAt: new Date() })
      .where(and(eq(f.businessId, businessId), inArray(f.fieldKey, changed), isNull(f.supersededAt)));
    const facts = record.facts.filter((x) => changed.includes(x.field));
    if (facts.length) {
      await tx.insert(f).values(
        facts.map((x) => ({
          tenantId: run.job.tenantId,
          businessId,
          fieldKey: x.field,
          fieldValue: x.value,
          sourceType: 'owner_transcript' as const,
          sourceReference: `owner_section:${s.id}`,
          sourceQuote: x.quote,
          confidence: x.confidence,
        })),
      );
    }
    // The warnings of the new reading for these details; every other warning stays.
    const flags: ReviewFlag[] = [
      ...b.flags.filter((x) => x.ask || !x.field || !changed.includes(x.field)),
      ...record.flags.filter((x) => x.field && changed.includes(x.field)),
    ];
    await tx
      .update(t.businesses)
      .set({
        name,
        structuredData: data,
        description: data.description,
        industry: data.industry,
        area: placeOf(data.locations),
        flags,
        reviewRequired: flags.length > 0,
        dataVersion: b.dataVersion + 1,
      })
      .where(eq(t.businesses.id, businessId));
  });
  return edited ? 'text' : 'words';
}
