import {
  businessDataOf,
  missingDetails,
  normalizePhone,
  openQuestions,
  type BusinessData,
  type ReviewFlag,
} from '@kenyx/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { audit, type Actor, type AppContext } from '../context.ts';
import * as t from '../db/schema.ts';
import { badRequest, conflict } from '../errors.ts';
import { saveCorrections } from '../pipeline/corrections.ts';
import { websiteReadiness } from '../pipeline/extraction.ts';
import { corrected, WAITS_FOR_ANSWER } from '../pipeline/unclear.ts';
import { changeOwner, loadBusiness, nameWhenNone, recordEdit } from './businesses.ts';
import { requestGeneration } from './websites.ts';

// The answers to what was not heard clearly in the recording (pipeline/unclear.ts), given on the meeting
// screen by whoever ran the meeting.

export interface UnclearAnswers {
  /** The text of each part by its id, corrected or confirmed as it is */
  texts?: Record<string, string>;
}

/**
 * Closes the questions of one business. A text is saved as confirmed by this person: in the transcript,
 * in the details, and without its warning. Left as heard (no text, or an incomplete number nobody
 * changed), the warning stays and blocks approval as before. Either way the website is no longer held.
 * One that exists already is only made again when an answer changed something.
 */
export async function answerUnclear(
  ctx: AppContext,
  actor: Actor,
  id: string,
  { texts = {} }: UnclearAnswers,
): Promise<{ jobId: string | null }> {
  const make = await ctx.db.tenant(actor.tenantId, async (tx) => {
    await loadBusiness(tx, actor, id);
    // Locked, so that two answers at the same time cannot both be taken.
    await tx.select({ id: t.businesses.id }).from(t.businesses).where(eq(t.businesses.id, id)).for('update');
    const { b, o, w } = await loadBusiness(tx, actor, id);
    if (b.status !== 'ACTIVE')
      throw conflict('ARCHIVED', 'A newer transcript version replaced this business.');
    const asked = openQuestions(b.flags);
    if (!asked.length) throw conflict('ALREADY_ANSWERED', 'This has already been answered.');
    const j = t.processingJobs;
    const [busy] = await tx
      .select({ id: j.id })
      .from(j)
      .where(
        and(
          eq(j.meetingSessionId, b.meetingSessionId),
          eq(j.kind, 'MEETING'),
          inArray(j.status, ['QUEUED', 'RUNNING']),
        ),
      );
    if (busy) {
      throw conflict(
        'MEETING_BUSY',
        'The other websites of this meeting are still being made. Try again soon.',
      );
    }

    const before = businessDataOf(b.structuredData);
    const data: BusinessData = { ...before };
    let { name } = b;
    const answered = new Set<string>();
    let readAgain = false;
    let renamed = false;
    for (const q of asked) {
      const text = (texts[q.id] ?? '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const same = text === q.heard.replace(/\s+/g, ' ').trim();
      let words = text;
      if (q.about === 'contact_number') {
        const number = normalizePhone(text, ctx.config.DEFAULT_PHONE_REGION);
        if (!number) {
          if (same) continue; // incomplete as it was heard, and nobody could complete it
          throw badRequest('Enter the full mobile number: 10 digits.', 'INVALID_PHONE');
        }
        words = number.replace(/^\+91(?=\d{10}$)/, '');
        // Its warnings go with it; a number already on the website is replaced there.
        await changeOwner(ctx, tx, actor, o.id, { contactNumber: text });
      } else if (q.about === 'owner_name') {
        await changeOwner(ctx, tx, actor, o.id, { fullName: text });
        if (text === o.fullName) await recordEdit(tx, actor, id, 'owner_name', [text]);
      } else if (q.about === 'business_name') {
        await recordEdit(tx, actor, id, 'business_name', [text]);
        renamed = text !== name;
        name = text;
      } else if (q.about === 'business' && missingDetails(data).length) {
        // Nothing else says what the business does: the answer itself is the description.
        data.description = text;
        await recordEdit(tx, actor, id, 'description', [text]);
      }
      answered.add(q.id);
      if (q.quote && (!same || !q.heard)) {
        const to = corrected(q.quote, words, !q.heard);
        const correction = { from: q.quote, to, by: actor.userId };
        const changed = await saveCorrections(tx, o.ownerSectionId, [correction]);
        if (q.about === 'business' || q.about === 'passage') readAgain ||= changed;
      }
    }
    // The details are read from the corrected words when the website is made (refreshDetails).
    if (readAgain) {
      await tx
        .update(t.ownerSections)
        .set({ extraction: null })
        .where(eq(t.ownerSections.id, o.ownerSectionId));
    }

    const [now] = await tx
      .select({ flags: t.businesses.flags, owner: t.businessOwners.fullName })
      .from(t.businesses)
      .innerJoin(t.businessOwners, eq(t.businessOwners.id, t.businesses.businessOwnerId))
      .where(eq(t.businesses.id, id));
    const flags = now!.flags.flatMap((f): ReviewFlag[] => {
      const { ask, ...warning } = f;
      if (ask && answered.has(ask.id)) return [];
      // The ids of names and numbers are their fields: every doubt about them is settled.
      if (f.field && answered.has(f.field)) return [];
      if (f.code === 'MISSING' && f.field === 'description' && !missingDetails(data).length) return [];
      return [warning];
    });
    const named = nameWhenNone({ name, stage: b.stage, owner: now!.owner }, data, flags);
    const described = data.description !== before.description;
    await tx
      .update(t.businesses)
      .set({
        name: named.name,
        structuredData: data,
        description: data.description,
        flags: named.flags,
        reviewRequired: named.flags.length > 0,
        dataVersion: b.dataVersion + (renamed || described || named.name !== b.name ? 1 : 0),
      })
      .where(eq(t.businesses.id, id));
    const i = t.processingJobItems;
    for (const item of await tx.select().from(i).where(eq(i.businessId, id))) {
      const warnings = item.warnings.filter((x) => x !== WAITS_FOR_ANSWER);
      await tx.update(i).set({ warnings }).where(eq(i.id, item.id));
    }
    await audit(tx, actor.tenantId, actor.userId, 'business.unclear_answered', 'business', id, {
      asked: asked.map((q) => q.id).join(','),
      corrected: [...answered].join(','),
    });
    const ready = !websiteReadiness(named.name ?? (b.stage !== 'existing' ? 'New business' : null), data);
    const made = !!w && w.contentVersion > 0;
    return ready && (!made || renamed || described || readAgain);
  });
  if (!make || !ctx.providers.text) return { jobId: null };
  try {
    return { jobId: await requestGeneration(ctx, actor, id, null) };
  } catch (err) {
    // The answers are saved; the meeting screen offers to make the website.
    ctx.log.warn({ err, businessId: id }, 'the website was not started after the answers');
    return { jobId: null };
  }
}
