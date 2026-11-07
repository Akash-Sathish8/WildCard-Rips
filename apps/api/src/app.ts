import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { DomainError, isDomainError, type CoreContext, type PaymentsProvider } from '@rip/core';
import { bearerToken, userForToken, type UserRow } from './auth';
import type { EmailSender, GeoProvider } from './providers';
import { registerRoutes } from './routes';

export interface AppDeps {
  ctx: CoreContext;
  geo: GeoProvider;
  payments: PaymentsProvider;
  email: EmailSender;
  sessionSecret: string;
  /** Return login codes in the response (console email, non-production). */
  exposeDevCodes: boolean;
  stripeWebhookSecret?: string;
  logger?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: UserRow | null;
    rawBody?: string;
  }
}

export function errorBody(code: string, message: string, details?: Record<string, unknown>) {
  return { error: { code, message, details: details ?? {} } };
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger === false ? false : { redact: ['req.headers.authorization'] },
    bodyLimit: 64 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Accept an empty body on JSON POSTs (iOS sends Content-Type on bodiless requests),
  // and keep the raw text for webhook signature checks.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const text = typeof body === 'string' ? body : body.toString('utf8');
    (req as FastifyRequest).rawBody = text;
    if (text.trim() === '') return done(null, {});
    try {
      done(null, JSON.parse(text));
    } catch {
      done(new DomainError('VALIDATION', 'Request body is not valid JSON'), undefined);
    }
  });

  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req) => {
    const token = bearerToken(req);
    req.user = token ? await userForToken(deps.ctx.db, token, deps.ctx.now()) : null;
  });

  app.setErrorHandler((err, req, reply) => {
    if (isDomainError(err)) return reply.status(err.httpStatus).send(errorBody(err.code, err.message, err.details));
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send(
        errorBody('VALIDATION', 'Request is invalid', {
          issues: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
        }),
      );
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      const code = status === 401 ? 'UNAUTHENTICATED' : status === 404 ? 'NOT_FOUND' : status === 429 ? 'RATE_LIMITED' : 'VALIDATION';
      return reply.status(status).send(errorBody(code, (err as Error).message));
    }
    req.log.error(err);
    return reply.status(500).send(errorBody('INTERNAL', 'Something went wrong'));
  });

  app.setNotFoundHandler((req, reply) => reply.status(404).send(errorBody('NOT_FOUND', `No route for ${req.method} ${req.url}`)));

  await registerRoutes(app, deps);
  return app;
}
