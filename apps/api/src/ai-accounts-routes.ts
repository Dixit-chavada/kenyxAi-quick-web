import { AI_PROVIDERS, type Role } from '@kenyx/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Actor, AppContext } from './context.ts';
import * as aiAccounts from './services/ai-accounts.ts';

// Settings > AI accounts, for administrators: the state, limits and spend of the OpenAI and Anthropic
// accounts, and Check now (also limited to one check in 30 seconds per account in the service).

const providerParams = z.object({ provider: z.enum(AI_PROVIDERS) });

export function aiAccountRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  actorOf: (req: FastifyRequest, ...roles: Role[]) => Promise<Actor>,
) {
  app.get('/api/admin/ai-accounts', async (req) => {
    await actorOf(req, 'ADMIN');
    return aiAccounts.accounts(ctx);
  });
  app.post(
    '/api/admin/ai-accounts/:provider/check',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const actor = await actorOf(req, 'ADMIN');
      return aiAccounts.check(ctx, actor, providerParams.parse(req.params).provider);
    },
  );
}
