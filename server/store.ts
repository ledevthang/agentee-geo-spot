import { businessFields, canReviewBusiness, confirmBusiness } from '../src/lib/businessProfile.ts';
import {requireProfile,requireRunnable} from '../src/lib/personV2.ts';
import {generateBrandSet,generatePersonQuestions} from './personQuestions.ts';
import { usesPersonalReport, personQuestions, personScope, personalPlan } from '../src/lib/person.ts';
import { inspectPersonSite, preparePerson, updateFields } from './person.ts';
import { hasDataForSeoCredentials } from './dataForSeo.ts';
import fs from 'node:fs';
import path from 'node:path';
import { computeAuditScores } from '../src/lib/scoring.ts';
import { friendlyCopy } from '../src/lib/copy.ts';
import type {
  AIPlatform,
  AIResponseRecord,
  AuditQuestion,
  AuditRun,
  AuditRunConfig,
  HumanReviewLabel,
  ServerCapabilities,
  TechnicalAuditResult,
} from '../src/types/audit';
import {
  classifyAIResponseWithLLM,
  collectSingleAIResponse,
  detectSiteIdentityWithLLM,
  generateQuestionsWithLLM,
  synthesizeActionPlanWithLLM,
  translateTextsToVietnamese,
} from './aiClients.ts';
import { getAuditLevelConfig, getSearchBudget, inferAuditLevel } from '../src/lib/auditLevels.ts';
import { buildFallbackSiteIdentity, deriveAliasesFromBrand } from '../src/lib/siteIdentity.ts';
import { selectRetryQuestionIds } from '../src/lib/retrySelection.ts';
import {
  isBrandedQuestionCategory,
  validateQuestionBrandScope,
} from '../src/lib/brandLeak.ts';
import { aiCache } from './aiCache.ts';
import { crawlAndAuditWebsite } from './crawler.ts';
import { buildDeterministicFallbackBlueprint, enforceTechnicalConsistency, sanitizeReportSynthesis } from './aiHelpers.ts';
import { buildCompetitorEvidence } from './competitorContext.ts';
import { costStore, createCostEvent, recordCollectionCost } from './costStore.ts';
import { getSeedAudits } from './seedData.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'audits.json');
const activePipelines = new Set<string>();

class AuditStore {
  private audits = new Map<string, AuditRun>();

  constructor() {
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, 'utf-8');
        const list = JSON.parse(raw) as AuditRun[];
        if (Array.isArray(list) && list.length > 0) {
          let upgraded = false;
          for (const run of list) {
            if (!run.org_id) {
              run.org_id = process.env.DEFAULT_ORG_ID?.trim() || 'twendee';
              upgraded = true;
            }
            if (!run.config.audit_level) {
              run.config.audit_level = inferAuditLevel(run.config);
              upgraded = true;
            }
            if (
              run.scores &&
              run.responses?.some((resp) => resp.status === 'success' && resp.analysis) &&
              (run.scores.top10_rate === undefined ||
                !run.scores.sample_ledger ||
                !run.scores.competitors?.some((c) => c.is_self) ||
                run.scores.by_platform?.some((p) => p.mentioned_rate === undefined))
            ) {
              const baseResponses = scoringResponsesForAudit(
                run.config,
                run.responses ?? []
              );
              run.scores = computeAuditScores({
                config: run.config,
                technicalScore: run.technical?.total_score ?? 0,
                questions: run.questions ?? [],
                responses: baseResponses,
                allResponses: run.responses ?? [],
                brandName: run.config.brand_name,
                brandAliases: run.config.brand_aliases,
                ownedProducts: run.config.owned_products,
                competitors: run.config.competitors,
                expectedResponses: expectedBaseResponses(
                  run.config,
                  run.questions ?? []
                ),
                platforms: run.config.platforms,
                repeatCount: run.config.repeat_count,
              });
              upgraded = true;
            }
            if (run.synthesis) {
              const before = JSON.stringify(run.synthesis);
              const sanitized = sanitizeReportSynthesis(run.synthesis);
              const consistent = run.technical?.checks?.length
                ? enforceTechnicalConsistency(sanitized, run.technical.checks)
                : sanitized;
              if (JSON.stringify(consistent) !== before) {
                run.synthesis = consistent;
                upgraded = true;
              }
            }
            this.audits.set(run.id, run);
          }
          if (upgraded) this.persist();
          return;
        }
      }
    } catch {
      // fall back to seeds
    }
    for (const seed of getSeedAudits()) {
      if (seed.synthesis) {
        seed.synthesis = sanitizeReportSynthesis(seed.synthesis);
      }
      if (!seed.org_id) seed.org_id = process.env.DEFAULT_ORG_ID?.trim() || 'twendee';
      this.audits.set(seed.id, seed);
    }
    this.persist();
  }

  private persist() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const list = Array.from(this.audits.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2), 'utf-8');
    } catch {
      // ignore disk write errors in read-only environments
    }
  }

  list(): AuditRun[] {
    return Array.from(this.audits.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }

  listForOrg(orgId: string): AuditRun[] {
    const fallbackOrg = process.env.DEFAULT_ORG_ID?.trim() || 'twendee';
    return this.list().filter((run) => (run.org_id ?? fallbackOrg) === orgId);
  }

  get(id: string): AuditRun | undefined {
    return this.audits.get(id);
  }

  create(
    config: AuditRunConfig,
    blueprint?: AuditRun['blueprint'],
    orgId?: string,
    attribution?: Pick<AuditRun, 'created_by_member_id' | 'source'> & { id?: string }
  ): AuditRun {
    const id = attribution?.id ?? `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const now = new Date().toISOString();
    const run: AuditRun = {
      id,
      created_by_member_id: attribution?.created_by_member_id,
      source: attribution?.source,
      org_id: orgId || process.env.DEFAULT_ORG_ID?.trim() || 'twendee',
      config,
      status: 'created',
      progress_message: 'Đã khởi tạo phiên đánh giá mới.',
      created_at: now,
      updated_at: now,
      blueprint,
      questions: [],
      responses: [],
    };
    this.audits.set(id, run);
    this.persist();
    return run;
  }

  update(id: string, mutator: (run: AuditRun) => void): AuditRun | undefined {
    const run = this.audits.get(id);
    if (!run) return undefined;
    mutator(run);
    run.updated_at = new Date().toISOString();
    this.persist();
    return run;
  }

  delete(id: string): boolean {
    const deleted = this.audits.delete(id);
    if (deleted) this.persist();
    return deleted;
  }
}

export const auditStore = new AuditStore();

function recordReviewProfileCost(params: {
  auditId: string;
  orgId: string;
  config: AuditRunConfig;
  technical: TechnicalAuditResult;
}): void {
  const cost = params.technical.review_profiles_cost_usd;
  if (!cost || cost <= 0) return;
  const event = createCostEvent({
    orgId: params.orgId,
    auditId: params.auditId,
    brandName: params.config.brand_name,
    auditLevel: params.config.audit_level,
    platform: 'dataforseo',
    model: 'serp_google_organic',
    purpose: 'review_profiles',
    status: 'success',
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      provider_cost_usd: cost,
    },
    timestamp: new Date().toISOString(),
  });
  costStore.append(event);
}

function recordLocalBusinessCost(params: {
  auditId: string;
  orgId: string;
  config: AuditRunConfig;
  technical: TechnicalAuditResult;
}): void {
  const local = params.technical.local_business;
  if (!local?.cost_usd || local.cost_usd <= 0) return;
  const event = createCostEvent({
    orgId: params.orgId,
    auditId: params.auditId,
    brandName: params.config.brand_name,
    auditLevel: params.config.audit_level,
    platform: 'dataforseo',
    model: 'serp_google_maps',
    purpose: 'local_profile',
    status: 'success',
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      provider_cost_usd: local.cost_usd,
    },
    timestamp: local.fetched_at,
  });
  costStore.append(event);
}

export function getServerCapabilities(): ServerCapabilities {
  const geminiSearchReady = process.env.GEMINI_SEARCH_READY !== 'false';
  const capabilities = {
    gemini:
      Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') &&
      geminiSearchReady,
    chatgpt: Boolean(process.env.OPENAI_API_KEY),
    claude: Boolean(process.env.ANTHROPIC_API_KEY) && process.env.CLAUDE_READY !== 'false',
    google_ai_mode: hasDataForSeoCredentials(),
    deepseek: Boolean(process.env.DEEPSEEK_API_KEY || process.env.OPENROUTER_API_KEY),
  };
  const requestedPreferred = process.env.PREFERRED_COLLECTION_PLATFORM;
  const preferred =
    requestedPreferred === 'gemini' ||
    requestedPreferred === 'chatgpt' ||
    requestedPreferred === 'claude' ||
    requestedPreferred === 'deepseek'
      ? requestedPreferred
      : undefined;
  return {
    ...capabilities,
    preferred: preferred && capabilities[preferred] ? preferred : undefined,
  };
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;

  async function next() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

export async function executeCrawlAndQuestionsPipeline(auditId: string, copiedQuestions?: AuditQuestion[]): Promise<void> {
  const run = auditStore.get(auditId);
  if (!run) return;

  try {
    const confirmedBrand = run.config.person_version===3 && run.config.person_profile?.confirmed;
    if (run.config.entity_type === 'person' && !confirmedBrand) {
      const urls = [...new Set([run.config.website_url,...(run.config.person_profile?.profiles ?? [])].filter(Boolean))];
      auditStore.update(auditId,r=>{
        r.status='crawling';
        r.progress_message='Đang đối chiếu hồ sơ công khai…';
        r.error_message=undefined;
      });
      const {config,sites}=copiedQuestions || !run.config.website_url ?
        {config:run.config, sites:await Promise.all(urls.map(url=>inspectPersonSite(run.config,url)))} :
        await preparePerson(run.config);
      auditStore.update(auditId,r=>{
        r.config=config;
        r.person_sites=sites;
        if(config.person_version && !copiedQuestions){
          r.questions=[];
          r.status='awaiting_profile';
          r.progress_message='Hoàn thiện và xác nhận đúng người trước khi tạo câu hỏi.';
          return;
        }
        r.questions=copiedQuestions ?? personQuestions(r.config);
        r.status='awaiting_approval';
        r.progress_message='Đã tạo bộ câu hỏi nhân hiệu. Vui lòng rà soát trước khi chạy.';
      });
      return;
    }
    auditStore.update(auditId, (r) => {
      r.status = 'crawling';
      r.error_message = undefined;
      r.progress_message = `Đang thu thập dữ liệu kỹ thuật từ ${r.config.website_url}...`;
    });

    let technical = await crawlAndAuditWebsite({
      websiteUrl: run.config.website_url,
      scopeToPreview: run.source === 'sitemate',
      brandName: run.config.brand_name,
      brandAliases: Array.from(
        new Set([
          ...run.config.brand_aliases,
          ...deriveAliasesFromBrand(run.config.brand_name, run.config.website_url),
        ])
      ),
      brandDomains: run.config.brand_domains,
      market: run.config.market,
      maxPages: run.config.max_crawl_pages || 15,
      onProgress: (msg) => {
        auditStore.update(auditId, (r) => {
          r.progress_message = msg;
        });
      },
    });
    recordLocalBusinessCost({
      auditId,
      orgId: run.org_id || 'unknown',
      config: run.config,
      technical,
    });
    recordReviewProfileCost({
      auditId,
      orgId: run.org_id || 'unknown',
      config: run.config,
      technical,
    });

    auditStore.update(auditId, (r) => {
      r.technical = technical;
      r.config.business_type = technical.business_type || 'other';
      r.status = 'questions_ready';
      r.progress_message = `Hoàn tất crawl ${technical.pages_crawled} trang (${technical.total_score}/100). Đang nhận diện thương hiệu & thị trường...`;
    });

    if(confirmedBrand){
      // The confirmed person takes the place of automatic company detection.
      requireProfile(run.config);
      auditStore.update(auditId,r=>{r.progress_message='Đã chấm điểm kỹ thuật. Đang chuẩn bị câu hỏi theo hồ sơ đã xác nhận…';});
      const questions=copiedQuestions??await generateBrandSet(run.config,[],undefined,undefined,technical);
      auditStore.update(auditId,r=>{
        r.questions=questions;
        r.status='awaiting_approval';
        r.progress_message='Đã chuẩn bị '+questions.length+' câu hỏi. Vui lòng rà soát trước khi chạy.';
      });
      return;
    }

    const fallbackIdentity = buildFallbackSiteIdentity({
      websiteUrl: run.config.website_url,
      siteContext: technical.site_context_summary,
      titles: technical.pages.map((page) => page.title),
      hintBrand: run.source === 'sitemate' ? run.config.brand_name : undefined,
    });

    let identity = fallbackIdentity;
    try {
      const detected = await detectSiteIdentityWithLLM({
        websiteUrl: run.config.website_url,
        siteContext: technical.site_context_summary,
        hintBrand: run.config.brand_name,
      });
      if (detected?.brand_name) {
        identity = {
          ...fallbackIdentity,
          ...detected,
          brand_aliases:
            detected.brand_aliases.length > 0
              ? detected.brand_aliases
              : fallbackIdentity.brand_aliases,
          market: detected.market || fallbackIdentity.market,
          industry: detected.industry || fallbackIdentity.industry,
          source: 'llm',
        };
      }
    } catch {
      // Fall back to heuristics; question generation still works.
    }

    const previousBrandName = run.config.brand_name;
    const requestedMarket = run.config.market;
    const requestedIndustry = run.config.industry;
    auditStore.update(auditId, (r) => {
      r.config.brand_name = identity.brand_name;
      r.config.brand_aliases = Array.from(
        new Set([...r.config.brand_aliases, ...identity.brand_aliases])
      );
      r.config.brand_domains = Array.from(
        new Set([...(r.config.brand_domains ?? []), ...(identity.brand_domains ?? [])])
      );
      r.config.owned_products = Array.from(
        new Set([...(r.config.owned_products ?? []), ...(identity.owned_products ?? [])])
      );
      // Explicit user input wins over auto-detection; otherwise a site with
      // mixed English copy can silently turn a Vietnamese audit into English.
      r.config.market =
        requestedMarket && requestedMarket !== 'Auto-detect'
          ? requestedMarket
          : identity.market;
      r.config.industry = requestedIndustry || identity.industry;
      if ((!r.config.business_type || r.config.business_type === 'other') && identity.business_type) {
        r.config.business_type = identity.business_type;
      }
      r.progress_message = `Đã nhận diện ${identity.brand_name} · ${r.config.market}.`;
    });

    if (run.source !== 'sitemate') {
      auditStore.update(auditId, r => {
        r.config.business_profile = { services: identity.services ?? '', audience: identity.audience ?? '' };
        if (!r.config.competitors.length) r.config.competitors = identity.competitors ?? [];
        r.status = 'awaiting_profile';
        r.questions = [];
        r.progress_message = 'Kiểm tra và xác nhận hồ sơ doanh nghiệp trước khi tạo câu hỏi.';
      });
      return;
    }

    // D3-5/D5-2 are brand-dependent: the first crawl may have used a domain
    // label ("Twendeesoft") before the canonical brand ("Twendee") was known.
    // Re-score technical readiness once with the detected brand + aliases.
    if (identity.brand_name !== previousBrandName) {
      auditStore.update(auditId, (r) => {
        r.progress_message = `Đã nhận diện ${identity.brand_name}. Đang chấm lại tín hiệu thương hiệu...`;
      });
      technical = await crawlAndAuditWebsite({
        websiteUrl: run.config.website_url,
        scopeToPreview: run.source === 'sitemate',
        brandName: identity.brand_name,
        brandAliases: run.config.brand_aliases,
        brandDomains: run.config.brand_domains,
        market: run.config.market,
        maxPages: run.config.max_crawl_pages || 15,
      });
      recordLocalBusinessCost({
        auditId,
        orgId: run.org_id || 'unknown',
        config: run.config,
        technical,
      });
      recordReviewProfileCost({
        auditId,
        orgId: run.org_id || 'unknown',
        config: run.config,
        technical,
      });
      auditStore.update(auditId, (r) => {
        r.technical = technical;
        r.config.business_type = technical.business_type || r.config.business_type || 'other';
        r.progress_message = `Đã chấm lại ${technical.pages_crawled} trang với thương hiệu ${identity.brand_name}. Đang sinh bộ câu hỏi...`;
      });
    }

    const latestRun = auditStore.get(auditId)!;
    const questions = await generateQuestionsWithLLM({
      config: latestRun.config,
      siteContext: technical.site_context_summary,
      localBusiness: technical.local_business,
    });

    auditStore.update(auditId, (r) => {
      r.questions = questions;
      r.status = 'awaiting_approval';
      r.progress_message = `Đã sinh ${questions.length} câu hỏi. Vui lòng rà soát và duyệt trước khi thu thập AI.`;
    });
  } catch (err) {
    auditStore.update(auditId, (r) => {
      r.status = 'failed';
      r.error_message = err instanceof Error ? err.message : 'Lỗi crawl/sinh câu hỏi.';
      r.progress_message = r.error_message;
    });
  }
}

export async function translateAuditContent(auditId: string): Promise<AuditRun> {
  const run = auditStore.get(auditId);
  if (!run) throw new Error('Không tìm thấy phiên đánh giá.');

  const texts: string[] = [];
  const add = (text?: string) => {
    if (text && text.trim()) texts.push(text.trim());
  };

  if (run.config.industry && !run.config.industry_vi) add(run.config.industry);
  if (run.technical?.local_business?.category && !run.technical.local_business.category_vi) {
    add(run.technical.local_business.category);
  }
  for (const attribute of run.scores?.positive_attributes ?? []) {
    if (!attribute.text_vi) add(attribute.text);
  }
  for (const attribute of run.scores?.negative_attributes ?? []) {
    if (!attribute.text_vi) add(attribute.text);
  }
  const quoteSet = new Set<string>();
  for (const response of run.responses) {
    const quote = response.analysis?.evidence_quote?.trim();
    if (quote && !response.analysis?.evidence_quote_vi) quoteSet.add(quote);
  }
  texts.push(...quoteSet);

  if (texts.length === 0) return run;

  const translations = await translateTextsToVietnamese(
    texts,
    `${run.config.business_type ?? 'business'} · ${run.config.industry ?? ''} · ${run.config.market ?? ''}`
  );

  const updated = auditStore.update(auditId, (r) => {
    if (r.config.industry && translations[r.config.industry.trim()]) {
      r.config.industry_vi = friendlyCopy(translations[r.config.industry.trim()]);
    }
    if (r.technical?.local_business?.category) {
      const translated = translations[r.technical.local_business.category.trim()];
      if (translated) {
        r.technical.local_business.category_vi = friendlyCopy(translated);
      }
    }
    if (r.scores) {
      r.scores.positive_attributes = r.scores.positive_attributes.map((attribute) => {
        const translated = translations[attribute.text.trim()];
        return {
          ...attribute,
          text_vi: translated ? friendlyCopy(translated) : attribute.text_vi,
        };
      });
      r.scores.negative_attributes = r.scores.negative_attributes.map((attribute) => {
        const translated = translations[attribute.text.trim()];
        return {
          ...attribute,
          text_vi: translated ? friendlyCopy(translated) : attribute.text_vi,
        };
      });
    }
    r.responses = r.responses.map((response) => {
      const quote = response.analysis?.evidence_quote?.trim();
      const translated = quote ? translations[quote] : undefined;
      if (!translated || !response.analysis) return response;
      return {
        ...response,
        analysis: {
          ...response.analysis,
          evidence_quote_vi: friendlyCopy(translated),
        },
      };
    });
  });

  if (!updated) throw new Error('Không thể cập nhật bản dịch.');
  return updated;
}

export async function recrawlTechnicalAndResynthesize(auditId: string): Promise<AuditRun> {
  const run = auditStore.get(auditId);
  if (!run) throw new Error('Không tìm thấy phiên đánh giá.');

  if(run.config.person_version===3)requireProfile(run.config);
  if (usesPersonalReport(run.config)) throw new Error('Nhân hiệu không dùng điểm kỹ thuật website.');
  const technical = await crawlAndAuditWebsite({
    websiteUrl: run.config.website_url,
    scopeToPreview: run.source === 'sitemate',
    brandName: run.config.brand_name,
    brandAliases: run.config.brand_aliases,
    brandDomains: run.config.brand_domains,
    market: run.config.market,
    maxPages: run.config.max_crawl_pages || 15,
    onProgress: (msg) => {
      auditStore.update(auditId, (r) => {
        r.progress_message = msg;
      });
    },
  });
  recordLocalBusinessCost({
    auditId,
    orgId: run.org_id || 'unknown',
    config: run.config,
    technical,
  });
  recordReviewProfileCost({
    auditId,
    orgId: run.org_id || 'unknown',
    config: run.config,
    technical,
  });

  const businessType = technical.business_type || run.config.business_type || 'other';
  const nextConfig: AuditRunConfig = { ...run.config, business_type: businessType };

  let scores = run.scores;
  if (run.questions.length > 0 && run.responses.length > 0) {
    scores = computeAuditScores({
      config: run.config,
      technicalScore: technical.total_score,
      questions: run.questions,
      responses: scoringResponsesForAudit(nextConfig, run.responses),
      allResponses: run.responses,
      brandName: nextConfig.brand_name,
      brandAliases: nextConfig.brand_aliases,
      ownedProducts: nextConfig.owned_products,
      competitors: nextConfig.competitors,
      expectedResponses: expectedBaseResponses(nextConfig, run.questions),
      platforms: nextConfig.platforms,
      repeatCount: nextConfig.repeat_count,
    });
  }

  const prepared = auditStore.update(auditId, (r) => {
    r.technical = technical;
    r.config.business_type = businessType;
    if (scores) r.scores = scores;
    r.progress_message = 'Đang Việt hóa nội dung & tổng hợp lại báo cáo...';
  });
  if (!prepared) throw new Error('Không thể cập nhật phiên đánh giá.');

  await translateAuditContent(auditId);
  const refreshed = auditStore.get(auditId)!;
  let synthesis = refreshed.synthesis;
  if (refreshed.scores && refreshed.responses.length > 0) {
    const failedChecks = (refreshed.technical?.checks ?? []).filter(
      (check) => check.result === 'fail' || check.result === 'partial'
    );
    synthesis = await synthesizeActionPlanWithLLM({
      config: refreshed.config,
      scores: refreshed.scores,
      failedTechChecks: failedChecks,
      techChecks: refreshed.technical?.checks ?? [],
      businessType:
        refreshed.config.business_type || refreshed.technical?.business_type,
      localBusiness: refreshed.technical?.local_business,
      competitorEvidence: buildCompetitorEvidence(refreshed),
    });
  }

  const updated = auditStore.update(auditId, (r) => {
    if (synthesis) r.synthesis = synthesis;
    r.progress_message = 'Đã cập nhật kỹ thuật, Việt hóa nội dung và tổng hợp lại báo cáo.';
  });
  if (!updated) throw new Error('Không thể cập nhật phiên đánh giá.');
  return updated;
}

export async function updatePersonV2(run:AuditRun,action:'draft'|'confirm'|'generate',fields?:unknown,id?:string){
  if(!run.config.person_version || run.responses.length || (run.status!=='awaiting_profile' && run.status!=='awaiting_approval'))
    throw new Error('Chỉ sửa hồ sơ và câu hỏi trước khi đo.');
  const revision=run.updated_at;
  const config=action==='generate'?structuredClone(run.config):await updateFields(run.config,fields);
  if(!id)config.person_questions='brand';
  if(action==='confirm'){
    config.person_profile!.confirmed=true;
  }
  if(action!=='draft')requireProfile(config);
  if(action==='confirm'||(action==='generate'&&!id&&config.person_version===2)){
    config.person_version=3;
    const updated=auditStore.update(run.id,r=>{
      if(r.updated_at!==revision)throw new Error('Phiên đã thay đổi. Vui lòng tải lại.');
      r.config=config;
      r.questions=[];
      r.technical=undefined;
      r.person_sites=undefined;
    });
    if(!updated)throw new Error('Phiên không còn tồn tại.');
    void executeCrawlAndQuestionsPipeline(updated.id);
    return updated;
  }
  const questions=action==='draft'?[]:config.person_questions
    ?await generateBrandSet(config,run.questions,id,undefined,run.technical)
    :await generatePersonQuestions(config,run.questions,id);
  const updated=auditStore.update(run.id,r=>{
    if(r.updated_at!==revision)throw new Error('Phiên đã thay đổi. Vui lòng tải lại.');
    r.config=config;
    if(action==='draft'&&config.person_version===3)r.technical=undefined;
    r.questions=questions;
    r.status=action==='draft'?'awaiting_profile':'awaiting_approval';
    const errors=questions.filter(q=>q.validation_flags?.length).length;
    r.progress_message=action==='draft'?'Đã lưu nháp hồ sơ.':errors?'Cần xử lý '+errors+' câu hỏi.':'Rà soát các câu hỏi trước khi đo.';
  });
  if(!updated)throw new Error('Phiên không còn tồn tại.');
  return updated;
}

// Keep the last usable profile and question set intact until both operations succeed.
const reviewing = new Set<string>();
export async function reviewBusiness(run: AuditRun, fields: unknown, revision: unknown) {
  if (!canReviewBusiness(run) || reviewing.has(run.id) || run.updated_at !== revision)
    throw new Error('Phiên đã thay đổi hoặc đang xử lý. Hãy tải lại trước khi chỉnh sửa.');
  const config = confirmBusiness(run.config, fields);
  reviewing.add(run.id);
  try {
    let technical = run.technical;
    if (!technical || run.status === 'awaiting_profile' ||
        config.brand_name !== run.config.brand_name || config.market !== run.config.market ||
        JSON.stringify(config.brand_aliases) !== JSON.stringify(run.config.brand_aliases)) {
      technical = await crawlAndAuditWebsite({
        websiteUrl: config.website_url, brandName: config.brand_name,
        brandAliases: config.brand_aliases, brandDomains: config.brand_domains,
        market: config.market, maxPages: config.max_crawl_pages || 15,
      });
      const cost = { auditId: run.id, orgId: run.org_id || 'unknown', config, technical };
      recordLocalBusinessCost(cost);
      recordReviewProfileCost(cost);
      config.business_type = technical.business_type || config.business_type;
    }
    const questions = await generateQuestionsWithLLM({
      config, siteContext: technical.site_context_summary, localBusiness: technical.local_business,
    }, {useCache: false});
    if (!questions.length) throw new Error('Chưa tạo được câu hỏi. Vui lòng thử lại.');
    const blueprint = buildDeterministicFallbackBlueprint({
      brandName: config.brand_name, websiteUrl: config.website_url, industry: config.industry,
      market: config.market, competitors: config.competitors, platforms: config.platforms,
    });
    return auditStore.update(run.id, r => {
      if (!canReviewBusiness(r) || r.updated_at !== revision)
        throw new Error('Phiên đã thay đổi. Vui lòng tải lại.');
      if (r.status === 'awaiting_profile') r.detected_business ??= businessFields(r.config);
      r.config = config;
      r.technical = technical;
      r.blueprint = blueprint;
      r.questions = questions;
      r.status = 'awaiting_approval';
      r.error_message = undefined;
      r.progress_message = 'Đã xác nhận hồ sơ. Hãy rà soát bộ câu hỏi trước khi chạy.';
    });
  } finally {
    reviewing.delete(run.id);
  }
}

export async function executeRegenerateQuestions(auditId: string, fields?:unknown): Promise<AuditQuestion[]> {
  const run = auditStore.get(auditId);
  if (!run) throw new Error('Không tìm thấy phiên đánh giá.');

  if (run.config.entity_type !== 'person' && (!run.questions.length || run.status === 'awaiting_profile' || reviewing.has(run.id)))
    throw new Error('Vui lòng xác nhận hồ sơ doanh nghiệp trước.');
  if(run.config.person_version){
    if(fields!==undefined)throw new Error('Hãy xác nhận hồ sơ trước.');
    return (await updatePersonV2(run,'generate')).questions;
  }
  if(fields!==undefined){
    const editable=(r:AuditRun)=>r.config.entity_type==='person'&&r.status==='awaiting_approval'&&!r.responses.length;
    if(!editable(run))throw new Error('Chỉ chỉnh hồ sơ trước khi đo AI.');
    const config=await updateFields(run.config,fields);
    const urls=new Set([config.website_url,...(config.person_profile?.profiles??[])].filter(Boolean));
    const sites=await Promise.all([...urls].map(url=>inspectPersonSite(config,url)));
    config.person_profile!.unreadable=sites.some(s=>s.url===config.website_url&&!s.readable);
    const questions=personQuestions(config);
    auditStore.update(auditId,r=>{
      if(!editable(r))throw new Error('Phiên đã bắt đầu đo.');
      r.config=config;
      r.person_sites=sites;
      r.questions=questions;
    });
    return questions;
  }
  const revision = run.updated_at;
  // Explicit user intent for fresh questions: never serve the 7-day cache here.
  const questions = run.config.entity_type === "person" ? personQuestions(run.config) : await generateQuestionsWithLLM(
    {
      config: run.config,
      siteContext: run.technical?.site_context_summary || run.config.industry,
      localBusiness: run.technical?.local_business,
    },
    { useCache: false }
  );

  auditStore.update(auditId, (r) => {
    if (r.updated_at !== revision) throw new Error('Phiên đã thay đổi. Vui lòng tải lại.');
    r.questions = questions;
    if (r.status === 'questions_ready' || r.status === 'created') {
      r.status = 'awaiting_approval';
    }
    r.progress_message = `Đã tạo mới ${questions.length} câu hỏi. Vui lòng duyệt trước khi chạy.`;
  });

  return questions;
}

function scoringResponsesForAudit(
  config: AuditRunConfig,
  responses: AIResponseRecord[]
): AIResponseRecord[] {
  const baseRepeat = Math.max(1, config.repeat_count || 1);
  return (config.retry_question_count ?? 0) > 0
    ? responses.filter((response) => response.run_index <= baseRepeat)
    : responses;
}

function isRunnableQuestion(
  question: AuditQuestion,
  config?: AuditRunConfig
): boolean {
  if (!question.approved || question.validation_flags?.length) return false;
  if (config) {
    const scope = config.entity_type === "person" ? personScope(config,question.text,question.category) : validateQuestionBrandScope({
      text: question.text,
      category: question.category,
      brandName: config.brand_name,
      brandAliases: config.brand_aliases,
      websiteUrl: config.website_url,
      brandDomains: config.brand_domains,
      ownedProducts: config.owned_products,
    });
    if (scope.flags.length > 0) return false;
    return isBrandedQuestionCategory(question.category) === scope.hasBrandName;
  }
  const brandedCategory = isBrandedQuestionCategory(question.category);
  const hasBrand =
    typeof question.has_brand_name === 'boolean'
      ? question.has_brand_name
      : brandedCategory;
  return brandedCategory === hasBrand;
}

function expectedBaseResponses(
  config: AuditRunConfig,
  questions: AuditQuestion[]
): number {
  const levelConfig = getAuditLevelConfig(inferAuditLevel(config));
  const approved = questions
    .filter((question) => isRunnableQuestion(question, config))
    .slice(0, levelConfig.question_count).length;
  const repeats = Math.max(1, Math.min(3, config.repeat_count || 1));
  const platforms = Math.max(1, config.platforms.length);
  return approved * repeats * platforms;
}

function responseTaskKey(response: AIResponseRecord): string {
  return `${response.platform}|${response.question_id}|${response.run_index}`;
}

function recoverResponsesForRun(
  run: AuditRun,
  questionIds: Set<string>,
  platforms: AIPlatform[],
  maxRunIndex: number
): AIResponseRecord[] {
  const recovered = new Map<string, AIResponseRecord>();
  const createdMs = new Date(run.created_at).getTime();
  const candidates = [...run.responses, ...aiCache.listResponses(run.org_id)];
  for (const response of candidates) {
    const responseMs = new Date(response.timestamp).getTime();
    if (
      response.status !== 'success' ||
      !response.raw_response ||
      !questionIds.has(response.question_id) ||
      !platforms.includes(response.platform) ||
      response.run_index > maxRunIndex ||
      (Number.isFinite(createdMs) &&
        Number.isFinite(responseMs) &&
        responseMs < createdMs - 5 * 60 * 1000)
    ) {
      continue;
    }
    const key = responseTaskKey(response);
    if (!recovered.has(key)) recovered.set(key, response);
  }
  return Array.from(recovered.values());
}

export async function executeCollectAnalyzeAndReportPipeline(
  auditId: string,
  options: { fresh?: boolean; resume?: boolean } = {}
): Promise<void> {
  const run = auditStore.get(auditId);
  if (!run) return;

  if(run.config.person_version){
    try { requireRunnable(run.config,run.questions); } catch { return; }
  }
  const resolvedLevel = inferAuditLevel(run.config);
  if (run.config.audit_level !== resolvedLevel) {
    auditStore.update(auditId, (r) => {
      r.config.audit_level = resolvedLevel;
    });
  }
  const levelConfig = getAuditLevelConfig(resolvedLevel);
  const approvedQuestions = run.questions
    .filter((question) => isRunnableQuestion(question, run.config))
    .slice(0, levelConfig.question_count);
  if (approvedQuestions.length === 0) {
    auditStore.update(auditId, (r) => {
      r.status = 'awaiting_approval';
      r.error_message = 'Cần ít nhất 1 câu hỏi được duyệt để thu thập.';
    });
    return;
  }

  const platforms: AIPlatform[] =
    run.config.platforms.length > 0 ? run.config.platforms : ['gemini'];
  const repeatCount = Math.max(1, Math.min(3, run.config.repeat_count || 1));
  const retryQuestionCount = Math.max(
    0,
    run.config.retry_question_count ?? levelConfig.retry_question_count
  );
  const retryRuns = Math.max(0, run.config.retry_runs ?? levelConfig.retry_runs);
  const collectionEntity = {
    person: usesPersonalReport(run.config),
    brandName: run.config.brand_name,
    brandAliases: run.config.brand_aliases,
    websiteUrl: run.config.website_url,
    brandDomains: run.config.brand_domains,
    ownedProducts: run.config.owned_products,
    address: run.technical?.local_business?.address,
    industry: run.config.industry,
    market: run.config.market,
    language: run.config.market,
  };

  if (activePipelines.has(auditId)) {
    console.warn(`[pipeline] Bỏ qua lần chạy trùng cho ${auditId}.`);
    return;
  }
  activePipelines.add(auditId);

  try {
    const allTasks: Array<{ platform: AIPlatform; question: AuditQuestion; runIndex: number }> = [];
    for (let rIdx = 1; rIdx <= repeatCount; rIdx++) {
      for (const q of approvedQuestions) {
        for (const p of platforms) {
          allTasks.push({ platform: p, question: q, runIndex: rIdx });
        }
      }
    }

    const questionIds = new Set(approvedQuestions.map((q) => q.id));
    const existingResponses = options.resume
      ? recoverResponsesForRun(run, questionIds, platforms, repeatCount + retryRuns)
      : [];
    const existingKeys = new Set(existingResponses.map(responseTaskKey));
    const tasks = allTasks.filter(
      (task) => !existingKeys.has(`${task.platform}|${task.question.id}|${task.runIndex}`)
    );
    const collectedResponses: AIResponseRecord[] = [...existingResponses];

    auditStore.update(auditId, (r) => {
      r.status = 'collecting';
      r.error_message = undefined;
      r.responses = [...collectedResponses];
      r.progress_message =
        existingResponses.length > 0
          ? `Tiếp tục thu thập: đã có ${existingResponses.length}/${allTasks.length} lượt, còn ${tasks.length} lượt...`
          : `Đang gửi ${tasks.length} truy vấn (${approvedQuestions.length} câu × ${platforms.length} AI × ${repeatCount} lần)...`;
    });

    // Resumes are often provider-budget constrained; keep fewer requests in flight.
    const collectionConcurrency = options.resume ? 2 : 4;
    await runWithConcurrency(tasks, collectionConcurrency, async (task) => {
      const resp = await collectSingleAIResponse({
        platform: task.platform,
        question: task.question,
        runIndex: task.runIndex,
        websiteUrl: run.config.website_url,
        market: run.config.market,
        entity: collectionEntity,
        searchBudget: getSearchBudget(resolvedLevel),
        bypassCache: Boolean(options.fresh),
        auditLevel: resolvedLevel,
        orgId: run.org_id,
      });
      recordCollectionCost({
        orgId: run.org_id || 'unknown',
        auditId,
        config: run.config,
        response: resp,
        questionId: task.question.id,
      });
      collectedResponses.push(resp);
      if (collectedResponses.length % 2 === 0 || collectedResponses.length === allTasks.length) {
        auditStore.update(auditId, (r) => {
          r.responses = [...collectedResponses];
          r.progress_message = `Thu thập phản hồi AI: ${collectedResponses.length}/${allTasks.length} lượt hoàn tất...`;
        });
      }
      return resp;
    });

    collectedResponses.sort((a, b) => {
      if (a.run_index !== b.run_index) return a.run_index - b.run_index;
      const ai = approvedQuestions.findIndex((q) => q.id === a.question_id);
      const bi = approvedQuestions.findIndex((q) => q.id === b.question_id);
      if (ai !== bi) return ai - bi;
      return platforms.indexOf(a.platform) - platforms.indexOf(b.platform);
    });

    auditStore.update(auditId, (r) => {
      r.responses = collectedResponses;
      r.status = 'analyzing';
      r.progress_message = `Đang phân loại ${
        collectedResponses.filter((x) => x.status === 'success').length
      } câu trả lời hợp lệ...`;
    });

    const qMap = new Map(approvedQuestions.map((q) => [q.id, q]));
    const successIndices = collectedResponses
      .map((r, idx) => (r.status === 'success' ? idx : -1))
      .filter((idx) => idx !== -1);

    const analyzeIndices = successIndices.filter(
      (idx) => !(options.resume && collectedResponses[idx].analysis)
    );
    let completedAnalyze = 0;
    await runWithConcurrency(analyzeIndices, 4, async (respIdx) => {
      const resp = collectedResponses[respIdx];
      const q = qMap.get(resp.question_id);
      if (!q) return;
      try {
        const analysis = await classifyAIResponseWithLLM({
          questionText: q.text,
          responseRecord: resp,
          config: run.config,
          orgId: run.org_id,
        });
        collectedResponses[respIdx] = { ...resp, analysis };
      } catch {
        const { buildDeterministicFallbackAnalysis } = await import('./aiHelpers.ts');
        collectedResponses[respIdx] = {
          ...resp,
          analysis: buildDeterministicFallbackAnalysis({questionText:q.text,
            responseRecord: resp,
            config: run.config,
          }),
        };
      }
      completedAnalyze += 1;
      if (completedAnalyze % 2 === 0 || completedAnalyze === analyzeIndices.length) {
        auditStore.update(auditId, (r) => {
          r.responses = [...collectedResponses];
          r.progress_message = `Phân tích & trích xuất thực thể: ${completedAnalyze}/${analyzeIndices.length} lượt...`;
        });
      }
    });

    if (retryQuestionCount > 0 && retryRuns > 0) {
      const retryQuestionIds = selectRetryQuestionIds({
        questions: approvedQuestions,
        responses: collectedResponses,
        limit: retryQuestionCount,
        expectedPlatforms: platforms.length,
      });
      const retryQuestionSet = new Set(retryQuestionIds);
      const retryTasks: Array<{
        platform: AIPlatform;
        question: AuditQuestion;
        runIndex: number;
      }> = [];
      for (let rIdx = repeatCount + 1; rIdx <= repeatCount + retryRuns; rIdx++) {
        for (const question of approvedQuestions) {
          if (!retryQuestionSet.has(question.id)) continue;
          for (const platform of platforms) {
            retryTasks.push({ platform, question, runIndex: rIdx });
          }
        }
      }

      const existingRetryKeys = new Set(collectedResponses.map(responseTaskKey));
      const missingRetryTasks = retryTasks.filter(
        (task) => !existingRetryKeys.has(`${task.platform}|${task.question.id}|${task.runIndex}`)
      );

      auditStore.update(auditId, (r) => {
        r.status = 'collecting';
        r.progress_message = `High selective retry: xác minh ${retryQuestionIds.length} câu trọng yếu (${missingRetryTasks.length} lượt còn lại)...`;
      });

      await runWithConcurrency(missingRetryTasks, 4, async (task) => {
        const resp = await collectSingleAIResponse({
          platform: task.platform,
          question: task.question,
          runIndex: task.runIndex,
          websiteUrl: run.config.website_url,
          market: run.config.market,
          entity: collectionEntity,
          searchBudget: getSearchBudget(resolvedLevel),
          bypassCache: Boolean(options.fresh),
          auditLevel: resolvedLevel,
          orgId: run.org_id,
        });
        recordCollectionCost({
          orgId: run.org_id || 'unknown',
          auditId,
          config: run.config,
          response: resp,
          questionId: task.question.id,
        });
        collectedResponses.push(resp);
        if (collectedResponses.length % 2 === 0) {
          auditStore.update(auditId, (r) => {
            r.responses = [...collectedResponses];
            r.progress_message = `High selective retry: đã có ${collectedResponses.length}/${allTasks.length + retryTasks.length} lượt...`;
          });
        }
        return resp;
      });

      const retryAnalyzeIndices = collectedResponses
        .map((response, index) =>
          response.run_index > repeatCount &&
          response.status === 'success' &&
          !response.analysis
            ? index
            : -1
        )
        .filter((index) => index !== -1);

      let completedRetryAnalyze = 0;
      await runWithConcurrency(retryAnalyzeIndices, 4, async (respIdx) => {
        const resp = collectedResponses[respIdx];
        const q = qMap.get(resp.question_id);
        if (!q) return;
        try {
          const analysis = await classifyAIResponseWithLLM({
            questionText: q.text,
            responseRecord: resp,
            config: run.config,
            orgId: run.org_id,
          });
          collectedResponses[respIdx] = { ...resp, analysis };
        } catch {
          const { buildDeterministicFallbackAnalysis } = await import('./aiHelpers.ts');
          collectedResponses[respIdx] = {
            ...resp,
            analysis: buildDeterministicFallbackAnalysis({questionText:q.text,
              responseRecord: resp,
              config: run.config,
            }),
          };
        }
        completedRetryAnalyze += 1;
        if (
          completedRetryAnalyze % 2 === 0 ||
          completedRetryAnalyze === retryAnalyzeIndices.length
        ) {
          auditStore.update(auditId, (r) => {
            r.responses = [...collectedResponses];
            r.progress_message = `High selective retry: phân tích ${completedRetryAnalyze}/${retryAnalyzeIndices.length} lượt...`;
          });
        }
      });

      auditStore.update(auditId, (r) => {
        r.responses = [...collectedResponses];
        r.progress_message = `High selective retry hoàn tất: ${retryQuestionIds.length} câu trọng yếu đã được xác minh.`;
      });
    }

    auditStore.update(auditId, (r) => {
      r.status = 'scoring';
      r.responses = collectedResponses;
      r.progress_message = usesPersonalReport(r.config) ? 'Đang tính điểm nhân hiệu…' : 'Đang tính điểm GEO Technical, Visibility và Bảng đối thủ...';
    });

    const latestRun = auditStore.get(auditId)!;
    const technicalScore = latestRun.technical?.total_score ?? 0;
    // Retry samples are validation evidence, not additional weight. Headline
    // metrics stay on the base run so 10 retried questions cannot outvote 40
    // single-run questions.
    const scoringResponses = scoringResponsesForAudit(latestRun.config, collectedResponses);
    const scores = computeAuditScores({
      config: latestRun.config,
      technicalScore,
      questions: latestRun.questions,
      responses: scoringResponses,
      allResponses: collectedResponses,
      brandName: latestRun.config.brand_name,
      brandAliases: latestRun.config.brand_aliases,
      ownedProducts: latestRun.config.owned_products,
      competitors: latestRun.config.competitors,
      expectedResponses: approvedQuestions.length * repeatCount * platforms.length,
      platforms,
      repeatCount,
    });

    auditStore.update(auditId, (r) => {
      r.scores = scores;
      r.status = 'reporting';
      r.progress_message = 'Đang Việt hóa thuộc tính & tổng hợp nhận định...';
    });

    await translateAuditContent(auditId);
    const latestTranslated = auditStore.get(auditId)!;
    const finalScores = latestTranslated.scores ?? scores;
    const failedChecks = (latestTranslated.technical?.checks ?? []).filter(
      (c) => c.result === 'fail' || c.result === 'partial'
    );

    const synthesis = await synthesizeActionPlanWithLLM({
      config: latestTranslated.config,
      scores: finalScores,
      failedTechChecks: failedChecks,
      techChecks: latestTranslated.technical?.checks ?? [],
      businessType:
        latestTranslated.config.business_type || latestTranslated.technical?.business_type,
      localBusiness: latestTranslated.technical?.local_business,
      competitorEvidence: buildCompetitorEvidence(latestTranslated),
    });

    const hasMissingOrFailed = collectedResponses.some((r) => r.status !== 'success');
    const allFailed =
      collectedResponses.length > 0 &&
      collectedResponses.every((r) => r.status !== 'success');
    // Cost observability: name platforms that burned paid calls yet returned
    // zero usable responses, so operators check quota/keys and use resume
    // (cache) instead of creating a fresh audit.
    const deadPlatforms = platforms.filter((p) => {
      const mine = collectedResponses.filter((x) => x.platform === p);
      return mine.length > 0 && mine.every((x) => x.status !== 'success');
    });
    const deadSuffix =
      deadPlatforms.length > 0 && !allFailed
        ? ` Nền tảng không trả lượt hợp lệ nào: ${deadPlatforms.join(
            ', '
          )} — kiểm tra quota/API key rồi dùng Đo lại AI (tận dụng cache) thay vì tạo audit mới.`
        : '';

    auditStore.update(auditId, (r) => {
      r.synthesis = synthesis;
      r.status = allFailed ? 'partial' : hasMissingOrFailed ? 'partial' : 'done';
      r.progress_message = allFailed
        ? 'Không thu thập được phản hồi AI hợp lệ (kiểm tra cấu hình API key).'
        : hasMissingOrFailed
        ? `Hoàn tất với ${finalScores.missing_responses_count} lượt thiếu đã loại khỏi mẫu số.${deadSuffix}`
        : 'Hoàn tất báo cáo GEO Audit.';
    });
  } catch (err) {
    auditStore.update(auditId, (r) => {
      r.status = 'failed';
      r.error_message = err instanceof Error ? err.message : 'Lỗi trong quá trình thu thập AI.';
      r.progress_message = r.error_message;
    });
  } finally {
    activePipelines.delete(auditId);
  }
}

const activeSiteMateAudits = new Set<string>();
const siteMateSetupStatuses = new Set(['created', 'crawling', 'questions_ready', 'awaiting_approval']);

export async function runSiteMateAudit(auditId: string): Promise<void> {
  const run = auditStore.get(auditId);
  if (run?.source !== 'sitemate' || !siteMateSetupStatuses.has(run.status) || activeSiteMateAudits.has(auditId)) return;

  activeSiteMateAudits.add(auditId);
  try {
    if (run.status !== 'awaiting_approval') await executeCrawlAndQuestionsPipeline(auditId);
    if (run.status !== 'awaiting_approval') return;
    if (!run.questions.some((question) => isRunnableQuestion(question, run.config))) {
      throw new Error('GEOSpot không sinh được câu hỏi hợp lệ để chạy đánh giá.');
    }
    await executeCollectAnalyzeAndReportPipeline(auditId);
  } catch (err) {
    auditStore.update(auditId, (audit) => {
      audit.status = 'failed';
      audit.error_message = err instanceof Error ? err.message : 'Không thể chạy phiên SiteMate.';
      audit.progress_message = audit.error_message;
    });
  } finally {
    activeSiteMateAudits.delete(auditId);
  }
}

export function resumeStaleAudits(): void {
  const resumable = new Set(['collecting', 'analyzing', 'scoring', 'reporting']);
  for (const run of auditStore.list()) {
    if (run.source === 'sitemate' && siteMateSetupStatuses.has(run.status)) {
      void runSiteMateAudit(run.id);
      continue;
    }
    if (!resumable.has(run.status)) continue;
    console.warn(
      `[recover] Tiếp tục audit ${run.id} (${run.status}, ${run.responses.length} response đã có).`
    );
    void executeCollectAnalyzeAndReportPipeline(run.id, { resume: true });
  }
}

export function forkAuditPlatformSubset(
  auditId: string,
  platforms: AIPlatform[]
): AuditRun {
  const source = auditStore.get(auditId);
  if (!source) throw new Error('Không tìm thấy phiên đánh giá gốc.');
  const selected = source.config.platforms.filter((platform) => platforms.includes(platform));
  if (selected.length === 0 || selected.length >= source.config.platforms.length) {
    throw new Error('Cần chọn ít nhất một nền tảng và bỏ ít nhất một nền tảng.');
  }
  const baseRepeat = Math.max(1, source.config.repeat_count || 1);
  const baseResponses = source.responses.filter(
    (response) =>
      selected.includes(response.platform) && response.run_index <= baseRepeat
  );
  const questions = source.questions;
  const approvedCount = questions.filter((question) => question.approved).length;
  const expected = approvedCount * baseRepeat * selected.length;
  const validCount = baseResponses.filter(
    (response) => response.status === 'success' && response.analysis
  ).length;
  const forkConfig: AuditRunConfig = {
    ...source.config,
    platforms: selected,
    retry_question_count: 0,
    retry_runs: 0,
  };
  const fork = auditStore.create(forkConfig, source.blueprint, source.org_id);
  const scores = computeAuditScores({
    config: source.config,
    technicalScore: source.technical?.total_score ?? 0,
    questions,
    responses: baseResponses,
    allResponses: baseResponses,
    brandName: source.config.brand_name,
    brandAliases: source.config.brand_aliases,
    ownedProducts: source.config.owned_products,
    competitors: source.config.competitors,
    expectedResponses: expected,
    platforms: selected,
    repeatCount: baseRepeat,
  });
  const updated = auditStore.update(fork.id, (run) => {
    run.questions = questions;
    run.responses = baseResponses;
    run.technical = source.technical;
    run.person_sites = source.person_sites;
    run.scores = scores;
    run.synthesis = scores.personal ? personalPlan(run.config,scores.personal) : undefined;
    run.status = validCount >= expected ? 'done' : 'partial';
    run.progress_message = `Bản ${selected.length} nền tảng từ ${source.config.brand_name} (${selected.join(', ')}).`;
  });
  if (!updated) throw new Error('Không tạo được bản sao báo cáo.');
  return updated;
}

export async function executeReanalyzeOnly(auditId: string): Promise<AuditRun | undefined> {
  const run = auditStore.get(auditId);
  if (!run) return undefined;

  if(run.config.person_version && !run.responses.length)throw new Error('Chưa có phản hồi để phân loại.');
  const qMap = new Map(run.questions.map((q) => [q.id, q]));
  const updatedResponses: AIResponseRecord[] = [...run.responses];
  const successIndices = updatedResponses
    .map((r, idx) => (r.status === 'success' ? idx : -1))
    .filter((idx) => idx !== -1);

  await runWithConcurrency(successIndices, 4, async (idx) => {
    const resp = updatedResponses[idx];
    const q = qMap.get(resp.question_id);
    if (!q) return;
    const analysis = await classifyAIResponseWithLLM({
      questionText: q.text,
      responseRecord: resp,
      config: run.config,
      orgId: run.org_id,
    });
    // Preserve any existing human QA review
    if (resp.analysis?.reviewed && resp.analysis.human_label) {
      analysis.reviewed = true;
      analysis.human_label = resp.analysis.human_label;
    }
    updatedResponses[idx] = { ...resp, analysis };
  });

  const scores = computeAuditScores({
    config: run.config,
    technicalScore: run.technical?.total_score ?? 0,
    questions: run.questions,
    responses: scoringResponsesForAudit(run.config, updatedResponses),
    allResponses: updatedResponses,
    brandName: run.config.brand_name,
    brandAliases: run.config.brand_aliases,
    ownedProducts: run.config.owned_products,
    competitors: run.config.competitors,
    expectedResponses: expectedBaseResponses(run.config, run.questions),
    platforms: run.config.platforms,
    repeatCount: run.config.repeat_count,
  });

  return auditStore.update(auditId, (r) => {
    r.responses = updatedResponses;
    if (scores.personal) r.synthesis=personalPlan(r.config,scores.personal);
    r.scores = scores;
    r.progress_message = 'Đã phân loại và tính điểm lại từ dữ liệu thô đã lưu.';
  });
}

export function saveHumanQALabel(params: {
  auditId: string;
  responseId: string;
  humanLabel: HumanReviewLabel;
}): AuditRun | undefined {
  const { auditId, responseId, humanLabel } = params;
  return auditStore.update(auditId, (r) => {
    const target = r.responses.find((resp) => resp.id === responseId);
    if (target && target.analysis) {
      target.analysis.reviewed = true;
      target.analysis.human_label = humanLabel;
      r.scores = computeAuditScores({
        config: r.config,
        technicalScore: r.technical?.total_score ?? 0,
        questions: r.questions,
        responses: scoringResponsesForAudit(r.config, r.responses),
        allResponses: r.responses,
        brandName: r.config.brand_name,
        brandAliases: r.config.brand_aliases,
        ownedProducts: r.config.owned_products,
        competitors: r.config.competitors,
        expectedResponses: expectedBaseResponses(r.config, r.questions),
        platforms: r.config.platforms,
        repeatCount: r.config.repeat_count,
      });
      if (r.scores.personal) r.synthesis=personalPlan(r.config,r.scores.personal);
    }
  });
}
