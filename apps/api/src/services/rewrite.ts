import {
  businessDataOf,
  digitsFromText,
  openQuestions,
  stripMarkers,
  type BusinessData,
  type ReviewFlag,
} from '@kenyx/shared';
import { eq } from 'drizzle-orm';
import { audit, type Actor, type AppContext } from '../context.ts';
import * as t from '../db/schema.ts';
import { AppError, badRequest, conflict } from '../errors.ts';
import { saveCorrections, sectionText } from '../pipeline/corrections.ts';
import { mobilesIn } from '../pipeline/fresh.ts';
import { softwareNow } from '../pipeline/software.ts';
import { WAITS_FOR_ANSWER, writtenIn } from '../pipeline/unclear.ts';
import { changeOwner, loadBusiness, recordEdit } from './businesses.ts';
import { queueGeneration } from './websites.ts';

/** Only what was changed on the screen; everything left out stays as it is. */
export interface Rewrite {
  /** Of the business as it was shown, so that nobody's change is overwritten unseen */
  dataVersion: number;
  /** Everything this owner said */
  text?: string;
  name?: string;
  ownerName?: string;
  contactNumber?: string;
  description?: string;
  products?: string[];
  /** Whether demo software is made as well */
  software?: 'website' | 'both';
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * A person corrects what was recognised of one owner, and the details, on the results screen. The
 * submitted transcript stays as it was; the new text is kept beside it. Saved together with the job that
 * makes the next version of the same website (its details are read from the new text first, see
 * refreshDetails): either both or neither, and a second click finds the job of the first. The website that
 * exists stays as it is, published or not, until the new version is ready.
 */
export async function rewriteBusiness(
  ctx: AppContext,
  actor: Actor,
  id: string,
  edit: Rewrite,
): Promise<{ jobId: string }> {
  if (!ctx.providers.text) {
    throw new AppError(503, 'TEXT_AI_NOT_CONFIGURED', 'The AI text provider is not set up on the server.');
  }
  return ctx.db.tenant(actor.tenantId, async (tx) => {
    await loadBusiness(tx, actor, id);
    await tx.select({ id: t.businesses.id }).from(t.businesses).where(eq(t.businesses.id, id)).for('update');
    const { b, o } = await loadBusiness(tx, actor, id);
    if (b.status !== 'ACTIVE')
      throw conflict('ARCHIVED', 'A newer transcript version replaced this business.');
    if (b.dataVersion !== edit.dataVersion) {
      throw conflict(
        'BUSINESS_CHANGED',
        'This business was changed elsewhere. Reload to see the latest data.',
      );
    }
    const fields: string[] = [];
    const data: BusinessData = { ...businessDataOf(b.structuredData) };
    let { name, software } = b;
    if (edit.name !== undefined) {
      name = clean(edit.name);
      if (!name) throw badRequest('Enter the name of the business.', 'NAME_REQUIRED');
      await recordEdit(tx, actor, id, 'business_name', [name]);
      fields.push('business_name');
    }
    if (edit.description !== undefined) {
      data.description = clean(edit.description) || null;
      await recordEdit(tx, actor, id, 'description', data.description ? [data.description] : []);
      fields.push('description');
    }
    if (edit.products !== undefined) {
      data.products_services = [...new Set(edit.products.map(clean).filter(Boolean))];
      await recordEdit(tx, actor, id, 'products_services', data.products_services);
      fields.push('products_services');
    }

    if (edit.software !== undefined) {
      software = {
        need: edit.software,
        confidence: software?.confidence ?? null,
        evidence: software?.evidence ?? [],
        source: 'admin',
        requirements: software?.requirements ?? null,
      };
      fields.push('software');
    }

    let { contactNumber } = edit;
    if (contactNumber !== undefined) fields.push('contact_number');
    if (edit.ownerName !== undefined) fields.push('owner_name');
    let rewritten = false;
    if (edit.text !== undefined) {
      const text = stripMarkers(edit.text.replace(/\r\n?/g, '\n')).trim();
      if (!text) throw badRequest('The text cannot be empty.', 'TEXT_REQUIRED');
      const [source] = await tx
        .select({ s: t.ownerSections, said: t.transcripts.reviewedText, status: t.transcripts.status })
        .from(t.ownerSections)
        .innerJoin(t.transcripts, eq(t.transcripts.id, t.ownerSections.transcriptId))
        .where(eq(t.ownerSections.id, o.ownerSectionId));
      if (source?.status !== 'SUBMITTED') {
        throw conflict(
          'TEXT_DELETED',
          'The text of this meeting was deleted. You can still edit the details.',
        );
      }
      const said = sectionText(source.said, source.s);
      rewritten = await saveCorrections(tx, o.ownerSectionId, [
        { from: '', to: '', by: actor.userId, text, fields },
      ]);
      if (rewritten) {
        await tx
          .update(t.ownerSections)
          .set({ extraction: null })
          .where(eq(t.ownerSections.id, o.ownerSectionId));
        contactNumber ??= numberNow(said, text, o);
        // A plain request is seen at once, so the screen can say what is being made; the rest is read
        // with the details.
        if (edit.software === undefined) software = softwareNow(software, null, text, said) ?? software;
      }
    }
    if (contactNumber !== undefined || edit.ownerName !== undefined) {
      await changeOwner(ctx, tx, actor, o.id, {
        ...(contactNumber !== undefined && { contactNumber }),
        ...(edit.ownerName !== undefined && { fullName: clean(edit.ownerName) }),
      });
    }
    if (!fields.length && !rewritten) throw badRequest('Nothing was changed.', 'NOTHING_CHANGED');

    // What was asked about the recording is answered now. A warning stays until its own field is corrected.
    const [now] = await tx
      .select({ flags: t.businesses.flags })
      .from(t.businesses)
      .where(eq(t.businesses.id, id));
    const asked = openQuestions(now!.flags).length > 0;
    const flags = now!.flags
      .filter((f) => !f.field || !fields.includes(f.field))
      .map(({ ask: _asked, ...warning }): ReviewFlag => {
        void _asked;
        return warning;
      });
    if (asked) {
      const i = t.processingJobItems;
      for (const item of await tx.select().from(i).where(eq(i.businessId, id))) {
        const warnings = item.warnings.filter((x) => x !== WAITS_FOR_ANSWER);
        await tx.update(i).set({ warnings }).where(eq(i.id, item.id));
      }
    }
    await tx
      .update(t.businesses)
      .set({
        name,
        structuredData: data,
        description: data.description,
        software,
        flags,
        reviewRequired: flags.length > 0,
        dataVersion: b.dataVersion + 1,
      })
      .where(eq(t.businesses.id, id));
    // Names of fields only: what was written stays out of the audit trail.
    await audit(tx, actor.tenantId, actor.userId, 'business.text_edited', 'business', id, {
      fields: [...fields, ...(rewritten ? ['text'] : [])].join(','),
    });
    return { jobId: await queueGeneration(tx, actor, id, null) };
  });
}

/**
 * The owner's number after the text was written anew: the one new mobile number in place of the known one.
 * Compared by code, never guessed: an incomplete one is refused, and when it is not plain which is meant the
 * known number stays.
 */
export function numberNow(
  said: string,
  text: string,
  owner: { contactNumberOriginal: string | null; contactNumberNormalized: string | null },
): string | undefined {
  const local = (s: string | null) => digitsFromText(s ?? '').digits.replace(/^(?:91|0)(?=[6-9]\d{9}$)/, '');
  const known = [local(owner.contactNumberOriginal), local(owner.contactNumberNormalized)].filter(Boolean);
  const written = (s: string) => known.some((n) => writtenIn(s, n) !== null);
  if (!known.length || !written(said) || written(text)) return undefined;
  const had = mobilesIn(said);
  const fresh = [...new Set(mobilesIn(text).filter((n) => !had.includes(n)))];
  if (fresh.length === 1) return fresh[0];
  const numbers = (s: string) => (s.match(/\d(?:[ -]?\d)*/g) ?? []).map((x) => x.replace(/\D/g, ''));
  const before = numbers(said);
  if (!fresh.length && numbers(text).some((n) => n.length >= 6 && !before.includes(n))) {
    throw badRequest('The mobile number in the text must have 10 digits.', 'INVALID_PHONE');
  }
  return undefined;
}
