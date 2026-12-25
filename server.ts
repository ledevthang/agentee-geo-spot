import 'dotenv/config';
import express from 'express';
import { translateReport, validBatch } from './server/reportTranslation.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  callFallbackJsonProvider,
  generateReportBlueprintWithLLM,
  synthesizeActionPlanWithLLM,
  translateQuestionsToVietnamese,
} from './server/aiClients.ts';
import { buildDeterministicFallbackBlueprint } from './server/aiHelpers.ts';
import {
  auditStore,
  executeCollectAnalyzeAndReportPipeline,
  executeCrawlAndQuestionsPipeline,
  reviewBusiness,
  executeReanalyzeOnly,
  executeRegenerateQuestions,
  forkAuditPlatformSubset,
  getServerCapabilities,
  recrawlTechnicalAndResynthesize,
  resumeStaleAudits,
  runSiteMateAudit,
  saveHumanQALabel,
  translateAuditContent,
} from './server/store.ts';
import { validatePublicUrl } from './server/urlSecurity.ts';
import { buildCompetitorEvidence } from './server/competitorContext.ts';
import {
  createAuthRouter,
  getSessionUser,
  mePayload,
  requireApiAuth,
  requireOrgAdmin,
  requirePageAuth,
  requireSuperAdmin,
  sessionMiddleware,
  setSessionOrg,
} from './server/auth.ts';
import { orgStore, type OrgMember, type OrgRole } from './server/orgStore.ts';
import {
  createKeycloakUser,
  resetKeycloakPassword,
  setKeycloakUserEnabled,
} from './server/keycloakAdmin.ts';
import { canAccessAudit } from './server/tenancy.ts';
import {
  buildCostReport,
  buildOrgCostOverview,
  costStore,
} from './server/costStore.ts';
import {
  AUDIT_LEVEL_ORDER,
  AUDIT_LEVEL_TIME,
  AUDIT_PLATFORMS,
  DEFAULT_AUDIT_LEVEL,
  estimateResponseCount,
  preferredPlatformsForLevel,
  getAuditLevelConfig,
  inferAuditLevel,
  normalizeAuditLevel,
  normalizePlatformsForLevel,
} from './src/lib/auditLevels.ts';
import { siteMatePreview } from './src/lib/siteMatePreview.ts';
import { deriveBrandFromUrl } from './src/lib/siteIdentity.ts';
import { validateQuestionBrandScope } from './src/lib/brandLeak.ts';
import { computeAuditScores } from './src/lib/scoring.ts';
import type {
  AIPlatform,
  AuditQuestion,
  AuditRun,
  AuditRunConfig,
  HumanReviewLabel,
  ReportBlueprint,
  VisibilityLevel,
} from './src/types/audit';

const PORT = Number(process.env.PORT) || 3000;
const APP_PATH = '/app';

function findAccessibleAudit(req: express.Request, id: string): AuditRun | undefined {
  const user = getSessionUser(req);
  if (!user) return undefined;
  const run = auditStore.get(id);
  if (!run || !canAccessAudit(run, user.org_id)) return undefined;
  return run;
}

function summarizeSpend(r: AuditRun) {
  let tokens_in = 0;
  let tokens_out = 0;
  let success = 0;
  let failed = 0;
  const by_platform: Record<string, { success: number; failed: number; tokens: number }> = {};
  for (const resp of r.responses) {
    const slot = (by_platform[resp.platform] ??= { success: 0, failed: 0, tokens: 0 });
    if (resp.status === 'success') {
      success += 1;
      slot.success += 1;
      tokens_in += resp.tokens_in;
      tokens_out += resp.tokens_out;
      slot.tokens += resp.tokens_in + resp.tokens_out;
    } else {
      failed += 1;
      slot.failed += 1;
    }
  }
  return { tokens_in, tokens_out, success, failed, by_platform };
}

function buildCostEstimate(auditLevel: string, platformCount: number) {
  const levelConfig = getAuditLevelConfig(auditLevel);
  return {
    responses: estimateResponseCount(auditLevel, platformCount),
    questions: levelConfig.question_count,
    platforms: platformCount,
    repeat_count: levelConfig.repeat_count,
    retry_question_count: levelConfig.retry_question_count,
    retry_runs: levelConfig.retry_runs,
  };
}
function requireAudit(req: express.Request, res: express.Response): AuditRun | null {
  const run = findAccessibleAudit(req, req.params.id);
  if (!run) {
    res.status(404).json({ error: 'Không tìm thấy phiên đánh giá.' });
    return null;
  }
  return run;
}

import { updatePersonV2 } from './server/store.ts';
import {requireRunnable,reviewSet} from './src/lib/personV2.ts';
import { parseProfile } from './server/person.ts';
import { groupFor, personScope,usesPersonalReport } from './src/lib/person.ts';

type AuditInput = Partial<AuditRunConfig> & { blueprint?: ReportBlueprint };
type AuditAttribution = Pick<AuditRun, 'source' | 'created_by_member_id'> & { id?: string };

async function createAudit(body: AuditInput, orgId: string, attribution?: AuditAttribution) {
  const rawUrl = String(body.website_url ?? '').trim();

  const person = body.entity_type === 'person' && attribution?.source !== 'sitemate';
  if (!rawUrl) throw new Error('Vui lòng nhập URL website cần audit.');
  const validatedUrl = await validatePublicUrl(rawUrl);
  const profile = person ? await parseProfile(body) : undefined;
  if (attribution?.source === 'sitemate') {
    if (!validatedUrl || siteMatePreview(validatedUrl.href)?.root !== validatedUrl.href) {
      throw new Error('URL bản xem thử SiteMate không hợp lệ.');
    }
    const existing = auditStore.get(attribution.id!);
    if (existing) return existing;
  }
  const brandName =
    String(body.brand_name ?? '').trim() || (person ? validatedUrl.hostname : deriveBrandFromUrl(validatedUrl.toString()));
  const market = String(body.market ?? '').trim() || (person ? '' : 'Auto-detect');
  const auditLevel = normalizeAuditLevel(body.audit_level);
  const levelConfig = getAuditLevelConfig(auditLevel);

  const allowedPlatforms = new Set<AIPlatform>(['gemini', 'chatgpt', 'claude', 'deepseek', 'google_ai_mode']);
  const requestedPlatforms = Array.isArray(body.platforms)
    ? body.platforms.filter((p): p is AIPlatform => allowedPlatforms.has(p))
    : [];
  const capabilities = getServerCapabilities();
  if (requestedPlatforms.includes('google_ai_mode') && !capabilities.google_ai_mode) {
    throw new Error('Google AI Mode cần cấu hình DataForSEO.');
  }
  const normalizedPlatforms = normalizePlatformsForLevel(
    requestedPlatforms,
    auditLevel,
    capabilities
  );
  if (attribution?.source === 'sitemate' && normalizedPlatforms.length === 0) {
    throw new Error('GEOSpot chưa có nền tảng AI khả dụng.');
  }
  const platforms =
    normalizedPlatforms.length > 0 ? normalizedPlatforms : (['claude'] as AIPlatform[]);

  const config: AuditRunConfig = {
    entity_type: person ? 'person' : 'business',
    person_version: person ? 3 : undefined,
    person_questions:person?'brand':undefined,
    person_profile: profile,
    website_url: validatedUrl.origin + (validatedUrl.pathname === '/' ? '' : validatedUrl.pathname) + (person ? validatedUrl.search : ''),
    brand_name: brandName,
    brand_aliases: Array.isArray(body.brand_aliases)
      ? body.brand_aliases.map((s) => String(s).trim()).filter(Boolean)
      : [],
    brand_domains: Array.isArray(body.brand_domains)
      ? body.brand_domains.map((s) => String(s).trim()).filter(Boolean)
      : [],
    owned_products: Array.isArray(body.owned_products)
      ? body.owned_products.map((s) => String(s).trim()).filter(Boolean)
      : [],
    competitors: Array.isArray(body.competitors)
      ? body.competitors.map((s) => String(s).trim()).filter(Boolean)
      : [],
    market,
    industry: String(body.industry ?? '').trim(),
    question_count: levelConfig.question_count,
    repeat_count: levelConfig.repeat_count,
    platforms,
    max_crawl_pages: levelConfig.max_crawl_pages,
    selected_sections: Array.isArray(body.selected_sections)
      ? body.selected_sections.map((s) => String(s))
      : undefined,
    audit_level: auditLevel,
    retry_question_count: levelConfig.retry_question_count,
    retry_runs: levelConfig.retry_runs,
  };

  if(person && !String(body.brand_name??'').trim()) config.person_profile!.missing=['name'];
  const autoBlueprint = person ? undefined :
    body.blueprint ??
    buildDeterministicFallbackBlueprint({
      brandName: config.brand_name,
      websiteUrl: config.website_url,
      industry: config.industry,
      market: config.market,
      competitors: config.competitors,
      platforms: config.platforms,
    });

  const created = auditStore.create(config, autoBlueprint, orgId, attribution);
  if (created.source === 'sitemate') {
    void runSiteMateAudit(created.id);
  } else {
    void executeCrawlAndQuestionsPipeline(created.id);
  }
  return created;
}

function siteMateAuditPayload(run: AuditRun) {
  return {
    id: run.id,
    status: run.status,
    progress_message: run.progress_message,
    error_message: run.error_message,
    created_at: run.created_at,
    plan: run.synthesis && {
      summary: run.synthesis.executive_summary,
      items: run.synthesis.action_plan,
    },
  };
}

function mountSiteMateApi(app: express.Express) {
  const router = express.Router();
  const secret = process.env.SITEMATE_GEOSPOT_SECRET?.trim();
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expected = secret && digest(`Bearer ${secret}`);
  type IntegrationLocals = { member: OrgMember };

  router.use((req, res: express.Response<unknown, IntegrationLocals>, next) => {
    if (!expected || !timingSafeEqual(digest(req.get('Authorization') ?? ''), expected)) {
      res.status(401).json({ error: 'Không xác thực được kết nối SiteMate.' });
      return;
    }
    res.set('Cache-Control', 'no-store');
    const email = req.get('X-Geospot-Account');
    const member = email && orgStore.findMemberByEmail(email);
    if (!member || member.status !== 'active') {
      res.status(404).json({ error: 'Tài khoản GEOSpot chưa tồn tại hoặc đã bị vô hiệu hóa.' });
      return;
    }
    res.locals.member = member;
    next();
  });

  router.get('/config', (_req, res) => {
    const capabilities = getServerCapabilities();
    res.json({
      platforms: AUDIT_PLATFORMS.filter(({ id }) => capabilities[id]),
      default_level: DEFAULT_AUDIT_LEVEL,
      levels: AUDIT_LEVEL_ORDER.map((level) => ({
        ...getAuditLevelConfig(level),
        estimated_time: AUDIT_LEVEL_TIME[level],
        preferred_platforms: preferredPlatformsForLevel(level, capabilities),
        responses_per_platform: estimateResponseCount(level, 1),
      })),
    });
  });

  const ownsAudit = (run: AuditRun | undefined, member: OrgMember): run is AuditRun =>
    run?.source === 'sitemate' && run.created_by_member_id === member.id && run.org_id === member.org_id;

  router.post('/audits', async (req, res: express.Response<unknown, IntegrationLocals>) => {
    const key = req.body?.request_id;
    if (typeof key !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key)) {
      res.status(400).json({ error: 'Mã yêu cầu đánh giá không hợp lệ.' });
      return;
    }
    const member = res.locals.member;
    const id = `audit-sitemate-${key}`;
    try {
      const run = auditStore.get(id) ?? await createAudit(req.body, member.org_id, {
        id,
        source: 'sitemate',
        created_by_member_id: member.id,
      });
      if (!ownsAudit(run, member)) {
        res.status(404).json({ error: 'Không tìm thấy phiên đánh giá.' });
        return;
      }
      res.status(202).json(siteMateAuditPayload(run));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể khởi tạo phiên đánh giá.' });
    }
  });

  router.get('/audits/:id', (req, res: express.Response<unknown, IntegrationLocals>) => {
    const run = auditStore.get(req.params.id);
    if (!ownsAudit(run, res.locals.member)) {
      res.status(404).json({ error: 'Không tìm thấy phiên đánh giá.' });
      return;
    }
    res.json(siteMateAuditPayload(run));
  });

  router.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy API SiteMate.' }));
  app.use('/api/integrations/sitemate', router);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  mountSiteMateApi(app);
  app.use(sessionMiddleware());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, capabilities: getServerCapabilities() });
  });

  app.use('/auth', createAuthRouter());

  app.get('/api/me', requireApiAuth, (req, res) => {
    res.json(mePayload(req));
  });

  app.post('/api/me/org', requireApiAuth, (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: 'Chưa đăng nhập.' });
      return;
    }
    if (!user.is_super_admin) {
      res.status(403).json({ error: 'Chỉ super admin mới có thể đổi tổ chức.' });
      return;
    }
    const org = orgStore.getOrganization(String(req.body?.org_id ?? ''));
    if (!org) {
      res.status(404).json({ error: 'Không tìm thấy tổ chức.' });
      return;
    }
    setSessionOrg(req, org.id);
    res.json(mePayload(req));
  });

  app.use('/api', requireApiAuth);

  const orgCostFilters = (req: express.Request) => {
    const value = (key: string) =>
      typeof req.query[key] === 'string' ? String(req.query[key]) : undefined;
    const user = getSessionUser(req)!;
    return {
      from: value('from'),
      to: value('to'),
      // Organization admins can never read another org by changing the query.
      org_id: user.is_super_admin ? value('org_id') : user.org_id,
    };
  };

  app.get('/api/costs/overview', requireOrgAdmin, (req, res) => {
    res.json(buildOrgCostOverview(orgCostFilters(req)));
  });

  app.get('/api/costs/overview/export.csv', requireOrgAdmin, (req, res) => {
    const overview = buildOrgCostOverview(orgCostFilters(req));
    const csvEscape = (input: unknown) => {
      const text = String(input ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const header = [
      'last_at',
      'audit_id',
      'brand',
      'audit_level',
      'calls',
      'cost_usd',
    ];
    const rows = overview.runs.map((run) =>
      [
        run.last_at,
        run.audit_id,
        run.brand_name ?? '',
        run.audit_level ?? '',
        run.calls,
        run.cost_usd,
      ]
        .map(csvEscape)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="geospot-costs-overview.csv"');
    res.send([header.join(','), ...rows].join('\n'));
  });

  app.get('/api/admin/orgs', requireSuperAdmin, (_req, res) => {
    res.json({ organizations: orgStore.listOrganizations() });
  });

  app.get('/api/admin/costs', requireSuperAdmin, (req, res) => {
    const value = (key: string) =>
      typeof req.query[key] === 'string' ? String(req.query[key]) : undefined;
    const limitRaw = Number(req.query.limit);
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(5000, limitRaw)) : 500;
    res.json(
      buildCostReport(
        {
          from: value('from'),
          to: value('to'),
          org_id: value('org_id'),
          audit_id: value('audit_id'),
          brand: value('brand'),
          model: value('model'),
          provider: value('provider'),
          purpose: value('purpose'),
          status: value('status'),
        },
        limit
      )
    );
  });

  app.get('/api/admin/costs/pricing', requireSuperAdmin, (_req, res) => {
    res.json(costStore.getPricing());
  });

  app.get('/api/admin/costs/export.csv', requireSuperAdmin, (req, res) => {
    const value = (key: string) =>
      typeof req.query[key] === 'string' ? String(req.query[key]) : undefined;
    const report = buildCostReport(
      {
        from: value('from'),
        to: value('to'),
        org_id: value('org_id'),
        audit_id: value('audit_id'),
        brand: value('brand'),
        model: value('model'),
        provider: value('provider'),
        purpose: value('purpose'),
        status: value('status'),
      },
      5000
    );
    const csvEscape = (input: unknown) => {
      const text = String(input ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const header = [
      'timestamp',
      'org_id',
      'audit_id',
      'brand',
      'provider',
      'platform',
      'model',
      'purpose',
      'status',
      'input_tokens',
      'output_tokens',
      'cache_read_tokens',
      'cache_write_tokens',
      'web_search_count',
      'cost_usd',
      'cost_source',
      'pricing_version',
    ];
    const rows = report.events.map((event) =>
      [
        event.timestamp,
        event.org_id,
        event.audit_id,
        event.brand_name,
        event.provider,
        event.platform,
        event.model,
        event.purpose,
        event.status,
        event.usage.input_tokens,
        event.usage.output_tokens,
        event.usage.cache_read_tokens ?? 0,
        event.usage.cache_write_tokens ?? 0,
        event.usage.web_search_count ?? 0,
        event.total_cost_usd,
        event.cost_source,
        event.pricing_version,
      ]
        .map(csvEscape)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="geospot-costs.csv"');
    res.send([header.join(','), ...rows].join('\n'));
  });

  app.post('/api/admin/orgs', requireSuperAdmin, async (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      const slug = String(req.body?.slug ?? '').trim();
      const adminEmail = String(req.body?.admin_email ?? '').trim().toLowerCase();
      const adminName = String(req.body?.admin_name ?? '').trim() || adminEmail.split('@')[0];
      const password = String(req.body?.temp_password ?? '');
      if (!name || !adminEmail) {
        res.status(400).json({ error: 'Vui lòng nhập tên tổ chức và email admin.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Mật khẩu tạm phải có ít nhất 8 ký tự.' });
        return;
      }
      const existingMember = orgStore.findMemberByEmail(adminEmail);
      if (existingMember) {
        res.status(400).json({
          error: `Email ${adminEmail} đã thuộc tổ chức ${existingMember.org_id}.`,
        });
        return;
      }
      const org = orgStore.createOrganization({ name, slug });
      const keycloakUser = await createKeycloakUser({
        email: adminEmail,
        name: adminName,
        password,
        temporary: true,
        orgId: org.id,
        orgRole: 'org_admin',
      });
      const member = orgStore.addMember({
        org_id: org.id,
        email: adminEmail,
        name: adminName,
        role: 'org_admin',
        keycloak_sub: keycloakUser.id,
      });
      res.status(201).json({ organization: org, member });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không tạo được tổ chức.',
      });
    }
  });

  app.get('/api/admin/users', requireOrgAdmin, (req, res) => {
    const actor = getSessionUser(req);
    if (!actor) {
      res.status(401).json({ error: 'Chưa đăng nhập.' });
      return;
    }
    const targetOrgId = actor.is_super_admin
      ? String(req.query.org_id ?? actor.org_id)
      : actor.org_id;
    const org = orgStore.getOrganization(targetOrgId);
    if (!org) {
      res.status(404).json({ error: 'Không tìm thấy tổ chức.' });
      return;
    }
    res.json({ organization: org, members: orgStore.listMembers(org.id) });
  });

  app.post('/api/admin/users', requireOrgAdmin, async (req, res) => {
    try {
      const actor = getSessionUser(req);
      if (!actor) {
        res.status(401).json({ error: 'Chưa đăng nhập.' });
        return;
      }
      const targetOrgId = actor.is_super_admin
        ? String(req.body?.org_id ?? actor.org_id)
        : actor.org_id;
      const org = orgStore.getOrganization(targetOrgId);
      if (!org) {
        res.status(404).json({ error: 'Không tìm thấy tổ chức.' });
        return;
      }
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const name = String(req.body?.name ?? '').trim() || email.split('@')[0];
      const password = String(req.body?.temp_password ?? '');
      if (!email) {
        res.status(400).json({ error: 'Vui lòng nhập email.' });
        return;
      }
      if (password.length < 8) {
        res.status(400).json({ error: 'Mật khẩu tạm phải có ít nhất 8 ký tự.' });
        return;
      }
      const existingMember = orgStore.findMemberByEmail(email);
      if (existingMember) {
        res.status(400).json({
          error:
            existingMember.org_id === org.id
              ? `Email ${email} đã là thành viên của tổ chức này.`
              : `Email ${email} đã thuộc tổ chức ${existingMember.org_id}.`,
        });
        return;
      }
      const role: OrgRole =
        actor.is_super_admin && req.body?.role === 'org_admin' ? 'org_admin' : 'org_member';
      const keycloakUser = await createKeycloakUser({
        email,
        name,
        password,
        temporary: true,
        orgId: org.id,
        orgRole: role,
      });
      const member = orgStore.addMember({
        org_id: org.id,
        email,
        name,
        role,
        keycloak_sub: keycloakUser.id,
      });
      res.status(201).json({ member });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không tạo được người dùng.',
      });
    }
  });

  app.patch('/api/admin/users/:id', requireOrgAdmin, async (req, res) => {
    try {
      const actor = getSessionUser(req);
      if (!actor) {
        res.status(401).json({ error: 'Chưa đăng nhập.' });
        return;
      }
      const target = orgStore.getMember(req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Không tìm thấy người dùng.' });
        return;
      }
      const protectedEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
      if (!actor.is_super_admin && target.org_id !== actor.org_id) {
        res.status(403).json({ error: 'Bạn không có quyền quản lý người dùng này.' });
        return;
      }
      if (!actor.is_super_admin && protectedEmail && target.email === protectedEmail) {
        res.status(403).json({ error: 'Không thể thay đổi tài khoản super admin.' });
        return;
      }
      const patch: {
        status?: 'active' | 'disabled';
        role?: OrgRole;
      } = {};
      if (req.body?.status === 'active' || req.body?.status === 'disabled') {
        patch.status = req.body.status;
      }
      if (
        actor.is_super_admin &&
        (req.body?.role === 'org_admin' || req.body?.role === 'org_member')
      ) {
        patch.role = req.body.role;
      }
      if (target.email === actor.email && patch.status === 'disabled') {
        res.status(400).json({ error: 'Bạn không thể tự vô hiệu hóa tài khoản của mình.' });
        return;
      }
      const updated = orgStore.updateMember(target.id, patch);
      if (patch.status && target.keycloak_sub) {
        await setKeycloakUserEnabled(target.keycloak_sub, patch.status === 'active');
      }
      res.json({ member: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không cập nhật được người dùng.',
      });
    }
  });

  app.post('/api/admin/users/:id/reset-password', requireOrgAdmin, async (req, res) => {
    try {
      const actor = getSessionUser(req);
      if (!actor) {
        res.status(401).json({ error: 'Chưa đăng nhập.' });
        return;
      }
      const target = orgStore.getMember(req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Không tìm thấy người dùng.' });
        return;
      }
      const protectedEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
      if (!actor.is_super_admin && target.org_id !== actor.org_id) {
        res.status(403).json({ error: 'Bạn không có quyền quản lý người dùng này.' });
        return;
      }
      if (!actor.is_super_admin && protectedEmail && target.email === protectedEmail) {
        res.status(403).json({ error: 'Không thể thay đổi tài khoản super admin.' });
        return;
      }
      const password = String(req.body?.password ?? '');
      if (password.length < 8) {
        res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 8 ký tự.' });
        return;
      }
      if (!target.keycloak_sub) {
        res.status(400).json({ error: 'Người dùng chưa liên kết Keycloak.' });
        return;
      }
      await resetKeycloakPassword(target.keycloak_sub, password, true);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không đặt lại được mật khẩu.',
      });
    }
  });

  app.get('/api/audits', (req, res) => {
    const user = getSessionUser(req);
    if (!user) {
      res.status(401).json({ error: 'Chưa đăng nhập.' });
      return;
    }
    const runs = auditStore.listForOrg(user.org_id).map((r) => ({
      id: r.id,
      org_id: r.org_id,
      is_sample: r.is_sample,
      config: r.config,
      status: r.status,
      progress_message: r.progress_message,
      error_message: r.error_message,
      created_at: r.created_at,
      updated_at: r.updated_at,
      technical_score: r.technical?.total_score ?? null,
      geo_total: usesPersonalReport(r.config) ? r.scores?.personal?.total ?? null : r.scores?.geo_total ?? null,
      personal: r.scores?.personal,
      person_key: r.config.entity_type==='person' ? (r.config.person_version===3?'person-geo-':'person-')+createHash('sha256').update(JSON.stringify([
        r.config.brand_name,r.config.person_profile?.organization,r.config.market,r.config.person_profile?.profiles?.[0] || r.config.website_url || r.config.person_profile?.role
      ]).toLowerCase()).digest('hex').slice(0,24) : undefined,
      comparison_key: r.config.entity_type==='person' ? createHash('sha256').update(JSON.stringify([
        ...(r.config.person_questions ? ['brand',r.config.person_profile?.project,r.config.website_url]:[]),
        ...(r.config.person_version ? [r.config.person_version,r.config.person_profile?.specialties,r.config.person_profile?.positioning]:[]),
        r.config.repeat_count,r.config.industry,r.config.person_profile?.role,r.config.brand_aliases,[...r.config.platforms].sort(),
        r.questions.filter(q=>q.approved && !q.validation_flags?.length).map(q=>r.config.person_questions?[q.text,q.category]:r.config.person_version?[q.text,q.person_group,q.topic,q.positioning_probe]:[q.text,q.person_group]),
      ])).digest('hex') : undefined,
      visibility_score: r.scores?.visibility_score ?? null,
      branded_score: r.scores?.branded_score ?? null,
      unbranded_score: r.scores?.unbranded_score ?? null,
      discovery_score: usesPersonalReport(r.config) ? null : r.scores?.discovery_score ?? null,
      brand_defense_score: r.scores?.brand_defense_score ?? null,
      last_measured_at: (() => {
        const successful = r.responses.filter((response) => response.status === 'success');
        if (successful.length === 0) return r.technical?.crawled_at ?? r.updated_at;
        return successful.reduce(
          (latest, response) =>
            new Date(response.timestamp).getTime() > new Date(latest).getTime() ? response.timestamp : latest,
          successful[0].timestamp
        );
      })(),
      questions_count: r.questions.length,
      responses_count: r.responses.length,
      spend: summarizeSpend(r),
    }));
    res.json({ audits: runs });
  });

  app.get('/api/audits/:id', (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    res.json({ audit: run });
  });

  app.post('/api/report-blueprint', async (req, res) => {
    try {
      const user = getSessionUser(req)!;
      const body = req.body as Partial<AuditRunConfig>;
      const rawUrl = String(body.website_url ?? '').trim();
      const market = String(body.market ?? 'Việt Nam – Tiếng Việt').trim();
      if (!rawUrl) {
        res.status(400).json({ error: 'Vui lòng nhập Website URL trước.' });
        return;
      }
      const normalizedUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const brandName =
        String(body.brand_name ?? '').trim() || deriveBrandFromUrl(normalizedUrl);
      const allowedPlatforms = new Set<AIPlatform>(['gemini', 'chatgpt', 'claude', 'deepseek', 'google_ai_mode']);
      const platforms = Array.isArray(body.platforms)
        ? body.platforms.filter((p): p is AIPlatform => allowedPlatforms.has(p))
        : (['gemini', 'chatgpt', 'claude', 'deepseek'] as AIPlatform[]);
      const blueprint = await generateReportBlueprintWithLLM({
        brandName,
        websiteUrl: normalizedUrl,
        industry: String(body.industry ?? '').trim(),
        market,
        competitors: Array.isArray(body.competitors)
          ? body.competitors.map((s) => String(s).trim()).filter(Boolean)
          : [],
        platforms: platforms.length > 0 ? platforms : ['gemini'],
        orgId: user.org_id,
      });
      res.json({ blueprint });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể gợi ý khung báo cáo.',
      });
    }
  });

  app.post('/api/audits', async (req, res) => {
    try {
      const user = getSessionUser(req)!;
      const member = orgStore.findMemberBySub(user.sub) ?? orgStore.findMemberByEmail(user.email);
      const created = await createAudit(req.body, user.org_id, { created_by_member_id: member?.id });
      res.status(201).json({
        audit: created,
        cost_estimate: buildCostEstimate(created.config.audit_level ?? 'medium', created.config.platforms.length),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Dữ liệu đầu vào không hợp lệ.',
      });
    }
  });

  app.post('/api/audits/:id/crawl', (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    if (run.config.entity_type !== 'person' && (run.responses.length || !['created','failed'].includes(run.status) || run.questions.length)) {
      res.status(400).json({error:'Không thể thay thế hồ sơ của phiên này.'}); return;
    }
    if(run.config.person_version && (run.responses.length || run.status!=='failed')){
      res.status(400).json({error:'Không thể thay thế hồ sơ của phiên này.'});return;
    }
    void executeCrawlAndQuestionsPipeline(run.id);
    res.status(202).json({ ok: true, audit: auditStore.get(run.id) });
  });

  app.post('/api/audits/:id/technical/recrawl', async (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    try {
      const audit = await recrawlTechnicalAndResynthesize(run.id);
      res.json({ audit });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Không thể cập nhật kỹ thuật.',
      });
    }
  });

  app.post('/api/audits/:id/report-translation', async (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    const { language, lines } = req.body ?? {};
    if (!validBatch(language, lines)) {
      res.status(400).json({ error: 'Ngôn ngữ hoặc nội dung báo cáo không hợp lệ.' });
      return;
    }
    try {
      const scope = JSON.stringify([run.org_id, run.id]);
      const items = await translateReport(scope, language, lines, callFallbackJsonProvider);
      res.json({ items });
    } catch {
      res.status(502).json({ error: 'Không thể dịch đầy đủ báo cáo. Vui lòng thử lại hoặc chọn Tiếng Việt.' });
    }
  });

  app.post('/api/audits/:id/translate-content', async (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    try {
      const audit = await translateAuditContent(run.id);
      res.json({ audit });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Không thể Việt hóa nội dung.',
      });
    }
  });

  app.post('/api/audits/:id/person-profile/:action',async(req,res)=>{
    const run=requireAudit(req,res);
    if(!run)return;
    try{
      const action=req.params.action;
      if(action!=='draft' && action!=='confirm')throw new Error('Thao tác không hợp lệ.');
      res.json({audit:await updatePersonV2(run,action,req.body?.person_fields)});
    }catch(err){res.status(400).json({error:(err as Error).message});}
  });

  app.post('/api/audits/:id/questions/:qid/regenerate',async(req,res)=>{
    const run=requireAudit(req,res);
    if(!run)return;
    try{
      res.json({audit:await updatePersonV2(run,'generate',undefined,req.params.qid)});
    }catch(err){res.status(400).json({error:(err as Error).message});}
  });

  app.post('/api/audits/:id/questions/generate', async (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    try {
      if (req.body?.business_fields !== undefined) {
        const audit = await reviewBusiness(run, req.body.business_fields, req.body.revision);
        res.json({audit, questions: audit?.questions});
        return;
      }
      const questions = await executeRegenerateQuestions(run.id, req.body?.person_fields);
      res.json({ questions, audit: auditStore.get(run.id) });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể sinh lại bộ câu hỏi.',
      });
    }
  });

  app.put('/api/audits/:id/questions', (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    if (run.config.entity_type !== 'person' && (!run.questions.length || run.status === 'awaiting_profile')) {
      res.status(400).json({error:'Chưa có câu hỏi. Vui lòng kiểm tra tab Câu hỏi.'}); return;
    }
    const incoming = (req.body as { questions?: AuditQuestion[] }).questions;
    if (!Array.isArray(incoming)) {
      res.status(400).json({ error: 'Danh sách câu hỏi không hợp lệ.' });
      return;
    }

    if(run.config.person_version){
      try{
        if(run.status!=='awaiting_approval'||run.responses.length)throw new Error('Chỉ sửa câu hỏi trước khi đo.');
        const questions=reviewSet(run.config,run.questions,incoming);
        const audit=auditStore.update(run.id,r=>{
          r.questions=questions;
          r.progress_message='Đã lưu bộ câu hỏi.';
        });
        res.json({audit});
      }catch(err){res.status(400).json({error:(err as Error).message});}
      return;
    }
    const sanitized: AuditQuestion[] = incoming
      .filter((q) => q && typeof q.text === 'string' && q.text.trim().length > 0)
      .map((q, idx) => {
        const text = q.text.trim();
        const category = (q.category || 'category') as AuditQuestion['category'];
        const brandScope = run.config.entity_type === "person" ? personScope(run.config,text,category) : validateQuestionBrandScope({
          text,
          category,
          brandName: run.config.brand_name,
          brandAliases: run.config.brand_aliases,
          websiteUrl: run.config.website_url,
        });
        return {
          person_group: run.config.entity_type === "person" ? groupFor(category,q.person_group) : undefined,
          id: q.id || `q-${Date.now()}-${idx + 1}`,
          text,
          text_vi:
            typeof q.text_vi === 'string' && q.text_vi.trim() ? q.text_vi.trim() : undefined,
          category,
          has_brand_name: brandScope.hasBrandName,
          validation_flags: brandScope.flags.length > 0 ? brandScope.flags : undefined,
          max_level: q.max_level || 'recommended',
          approved: Boolean(q.approved) && !brandScope.flags.includes('brand_leak'),
        };
      });

    const resolvedLevel = inferAuditLevel(run.config);
    const maxQuestions = getAuditLevelConfig(resolvedLevel).question_count;
    if (sanitized.length > maxQuestions) {
      res.status(400).json({
        error: `Mode ${getAuditLevelConfig(resolvedLevel).label} chỉ cho phép tối đa ${maxQuestions} câu hỏi.`,
      });
      return;
    }

    const updated = auditStore.update(run.id, (r) => {
      r.questions = sanitized;
    });
    res.json({ audit: updated });
  });

  app.post('/api/audits/:id/questions/translate', async (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    if (run.questions.length === 0) {
      res.status(400).json({ error: 'Chưa có câu hỏi để dịch.' });
      return;
    }

    try {
      const translations = await translateQuestionsToVietnamese(
        run.questions.map((question) => ({ id: question.id, text: question.text }))
      );
      const updated = auditStore.update(run.id, (r) => {
        r.questions = r.questions.map((question) => ({
          ...question,
          text_vi: translations[question.id] ?? question.text_vi,
        }));
      });
      res.json({ audit: updated });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Không thể dịch câu hỏi.',
      });
    }
  });

  app.post('/api/audits/:id/person-actions', (req,res)=>{
    const run = requireAudit(req,res);
    if (!run) return;
    const {code,completed} = req.body ?? {};
    if(run.config.entity_type!=='person' || typeof completed!=='boolean' || !run.synthesis?.action_plan.some(item=>item.code===code)) {
      res.status(400).json({error:'Hành động không hợp lệ.'});
      return;
    }
    const audit = auditStore.update(run.id,r=>{
      const codes = new Set(r.completed_actions);
      if(completed) codes.add(code); else codes.delete(code);
      r.completed_actions = [...codes];
    });
    res.json({audit});
  });

  app.post('/api/audits/:id/person-repeat', async (req,res)=>{
    const run = requireAudit(req,res);
    if(!run) return;
    if(run.config.person_version){
      try{requireRunnable(run.config,run.questions);}catch(err){res.status(400).json({error:(err as Error).message});return;}
    }
    if(run.config.entity_type!=='person' || !run.questions.length) {
      res.status(400).json({error:'Không có bộ câu hỏi nhân hiệu.'});
      return;
    }
    const user = getSessionUser(req)!;
    const member = orgStore.findMemberBySub(user.sub) ?? orgStore.findMemberByEmail(user.email);
    const copy = auditStore.create(structuredClone(run.config),run.blueprint,user.org_id,{created_by_member_id:member?.id});
    await executeCrawlAndQuestionsPipeline(copy.id, structuredClone(run.questions));
    res.status(201).json({audit:auditStore.get(copy.id)});
  });

  app.post('/api/audits/:id/run', (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    if (run.config.entity_type !== 'person' && (!run.questions.length || run.status === 'awaiting_profile')) {
      res.status(400).json({error:'Chưa có câu hỏi. Vui lòng kiểm tra tab Câu hỏi.'}); return;
    }
    try{requireRunnable(run.config,run.questions);}catch(err){res.status(400).json({error:(err as Error).message});return;}
    const approvedCount = run.questions.filter((q) => q.approved).length;
    if (approvedCount === 0) {
      res.status(400).json({ error: 'Vui lòng duyệt ít nhất 1 câu hỏi trước khi chạy.' });
      return;
    }
    void executeCollectAnalyzeAndReportPipeline(run.id, {
      fresh: Boolean(req.body?.fresh) || (usesPersonalReport(run.config) && !req.body?.resume),
      resume: Boolean(req.body?.resume),
    });
    res.status(202).json({
      ok: true,
      audit: auditStore.get(run.id),
      cost_estimate: buildCostEstimate(
        run.config.audit_level ?? 'medium',
        run.config.platforms.length
      ),
    });
  });

  app.post('/api/audits/:id/reanalyze', async (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    try {
      const updated = await executeReanalyzeOnly(run.id);
      if (!updated) {
        res.status(404).json({ error: 'Không tìm thấy phiên đánh giá.' });
        return;
      }
      res.json({ audit: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Lỗi phân tích lại dữ liệu.',
      });
    }
  });

  app.post('/api/audits/:id/qa', (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    const { responseId, brand_mentioned, visibility_level, is_top3, notes } = req.body as {
      responseId?: string;
      brand_mentioned?: boolean;
      visibility_level?: VisibilityLevel;
      is_top3?: boolean;
      notes?: string;
    };

    if (!responseId || !visibility_level) {
      res.status(400).json({ error: 'Thiếu responseId hoặc visibility_level.' });
      return;
    }

    const humanLabel: HumanReviewLabel = {
      brand_mentioned: Boolean(brand_mentioned),
      visibility_level,
      is_top3: Boolean(is_top3),
      reviewed_at: new Date().toISOString(),
      notes: notes ? String(notes).trim() : undefined,
    };

    const updated = saveHumanQALabel({
      auditId: run.id,
      responseId,
      humanLabel,
    });
    if (!updated) {
      res.status(404).json({ error: 'Không tìm thấy câu trả lời cần rà soát.' });
      return;
    }
    res.json({ audit: updated });
  });

  app.post('/api/audits/:id/fork-platforms', (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    const allowed = new Set(run.config.platforms);
    const requested: AIPlatform[] = Array.isArray(req.body?.platforms)
      ? req.body.platforms.filter(
          (platform: unknown): platform is AIPlatform =>
            typeof platform === 'string' && allowed.has(platform as AIPlatform)
        )
      : [];
    if (requested.length === 0 || requested.length >= run.config.platforms.length) {
      res.status(400).json({
        error: 'Cần chọn ít nhất một nền tảng và bỏ ít nhất một nền tảng.',
      });
      return;
    }
    try {
      const fork = forkAuditPlatformSubset(run.id, requested);
      res.status(201).json({ audit: fork });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Không tạo được bản sao báo cáo.',
      });
    }
  });

  app.post('/api/audits/:id/synthesize', async (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    // Re-synthesis must score the base sample, not treat retry samples as
    // independent headline responses.
    const baseRepeat = Math.max(1, run.config.repeat_count || 1);
    const baseResponses =
      (run.config.retry_question_count ?? 0) > 0
        ? run.responses.filter((response) => response.run_index <= baseRepeat)
        : run.responses;
    const approvedQuestionCount = run.questions.filter(
      (question) => question.approved && !(question.validation_flags?.length)
    ).length;
    const scores = computeAuditScores({
      config: run.config,
      technicalScore: run.technical?.total_score ?? 0,
      questions: run.questions,
      responses: baseResponses,
      allResponses: run.responses,
      brandName: run.config.brand_name,
      brandAliases: run.config.brand_aliases,
      ownedProducts: run.config.owned_products,
      competitors: run.config.competitors,
      expectedResponses:
        approvedQuestionCount *
        Math.max(1, Math.min(3, run.config.repeat_count || 1)) *
        Math.max(1, run.config.platforms.length),
      platforms: run.config.platforms,
      repeatCount: run.config.repeat_count,
    });
    if (scores.valid_responses_count === 0 && !run.scores) {
      res.status(400).json({ error: 'Chưa có số liệu điểm để tổng hợp Action Plan.' });
      return;
    }
    try {
      const failedChecks = (run.technical?.checks ?? []).filter(
        (c) => c.result === 'fail' || c.result === 'partial'
      );
      const synthesis = await synthesizeActionPlanWithLLM({
        config: run.config,
        scores,
        failedTechChecks: failedChecks,
        techChecks: run.technical?.checks ?? [],
        businessType: run.config.business_type || run.technical?.business_type,
        localBusiness: run.technical?.local_business,
        competitorEvidence: buildCompetitorEvidence(run),
      });
      const updated = auditStore.update(run.id, (r) => {
        r.scores = scores;
        r.synthesis = synthesis;
      });
      res.json({ audit: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Lỗi tổng hợp Action Plan.',
      });
    }
  });

  app.delete('/api/audits/:id', (req, res) => {
    const run = requireAudit(req, res);
    if (!run) return;
    const ok = auditStore.delete(run.id);
    if (!ok) {
      res.status(404).json({ error: 'Không tìm thấy phiên đánh giá.' });
      return;
    }
    res.json({ ok: true });
  });

  // Ensure unknown /api/* routes and /api/* errors always return JSON, never HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint không tồn tại.' });
  });
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api')) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Lỗi máy chủ nội bộ.',
        });
        return;
      }
      next(err);
    }
  );

  // Marketing routes are public. The app lives at /app and requires a session;
  // hashed assets stay public so the login redirect never blocks JS/CSS.
  app.use((req, res, next) => {
    if (req.method !== 'GET') {
      next();
      return;
    }
    if (req.path.startsWith('/api') || req.path.startsWith('/auth')) {
      next();
      return;
    }
    const isAsset =
      req.path.startsWith('/assets/') ||
      req.path.startsWith('/@') ||
      req.path.startsWith('/src/') ||
      req.path.startsWith('/node_modules/') ||
      req.path === '/favicon.ico' ||
      req.path === '/robots.txt' ||
      req.path === '/sitemap.xml' ||
      req.path === '/manifest.webmanifest' ||
      /\.(?:js|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|map)$/i.test(req.path);
    if (isAsset) {
      next();
      return;
    }

    // Keep old bookmarks working after moving the workspace to /app.
    if (/^\/(?:audit-|brand-)/.test(req.path)) {
      res.redirect(302, `${APP_PATH}${req.originalUrl}`);
      return;
    }

    if (req.path === APP_PATH || req.path.startsWith(`${APP_PATH}/`)) {
      requirePageAuth(req, res, next);
      return;
    }

    next();
  });

  // Vite middleware in dev, static dist in prod
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve('dist'));
  if (!isProd) {
    // Serve the marketing page through Vite so its HTML transform and HMR work.
    app.get('/', (req, _res, next) => {
      req.url = '/landing.html';
      next();
    });

    // Loaded only in development, so the production image does not need Vite.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');

    // Keep one canonical URL for each entry point.
    app.get(['/index.html', '/landing.html'], (_req, res) => {
      res.redirect('/');
    });

    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    const sendLanding = (_req: express.Request, res: express.Response) => {
      res.sendFile(path.join(distDir, 'landing.html'));
    };
    const sendApp = (_req: express.Request, res: express.Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    };

    app.get('/', sendLanding);
    app.get(APP_PATH, sendApp);
    app.get(`${APP_PATH}/*`, sendApp);
    app.get('*', (_req, res) => {
      res.status(404).sendFile(path.join(distDir, '404.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Agentee GEOSpot server listening on http://0.0.0.0:${PORT}`);
    resumeStaleAudits();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
