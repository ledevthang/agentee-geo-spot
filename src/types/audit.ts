import type { CompetitorAnalysis } from './competitor';

export type AuditStatus =
  | 'created'
  | 'crawling'
  | 'questions_ready'
  | 'awaiting_profile'
  | 'awaiting_approval'
  | 'collecting'
  | 'analyzing'
  | 'scoring'
  | 'reporting'
  | 'done'
  | 'failed'
  | 'partial';

export type AIPlatform = 'gemini' | 'chatgpt' | 'claude' | 'deepseek' | 'google_ai_mode';

export type AuditLevel = 'low' | 'medium' | 'high';

export type BusinessType =
  | 'local_service'
  | 'healthcare'
  | 'hospitality'
  | 'b2b_software'
  | 'saas'
  | 'ecommerce'
  | 'professional_service'
  | 'other';

export type QuestionCategory =
  | 'brand'
  | 'comparison'
  | 'category'
  | 'buying_advice'
  | 'problem_solving';

export type VisibilityLevel =
  | 'recommended'
  | 'evaluated'
  | 'positioned'
  | 'linked'
  | 'mentioned'
  | 'source_only'
  | 'absent';

export type BrandMentionType =
  | 'none'
  | 'negative_absence'
  | 'negative_mention'
  | 'neutral_listing'
  | 'evaluated'
  | 'recommended';

export type SentimentLabel =
  | 'positive'
  | 'neutral'
  | 'mixed'
  | 'negative'
  | 'insufficient_info';

export type PositionBasis = 'explicit_rank' | 'none';

export type TechDimensionCode = 'D1' | 'D2' | 'D3' | 'D4' | 'D5' | 'D6';

export type TechCheckResult = 'pass' | 'partial' | 'fail' | 'na';

export interface TechCheckItem {
  id: string;
  dimension: TechDimensionCode;
  criterion: string;
  description: string;
  result: TechCheckResult;
  score: number;
  max_score: number;
  evidence_url?: string;
  evidence_excerpt?: string;
}

export interface TechDimensionSummary {
  code: TechDimensionCode;
  name: string;
  score: number;
  max_score: number;
  percentage: number;
}

export interface CrawledPageSummary {
  url: string;
  status_code: number;
  title: string;
  word_count: number;
  headings_count: number;
  has_json_ld: boolean;
  schema_types: string[];
  postal_address?: string;
  pdf_links_count: number;
  has_faq_pattern: boolean;
  has_table: boolean;
  has_date_modified: boolean;
  is_js_shell: boolean;
}

export interface LocalBusinessProfile {
  name: string;
  rating?: number;
  reviews_count?: number;
  address?: string;
  category?: string;
  category_vi?: string;
  phone?: string;
  place_id?: string;
  url?: string;
  source: 'dataforseo_google_maps';
  fetched_at: string;
  cost_usd?: number;
}

export type ReviewPlatform =
  | 'clutch'
  | 'goodfirms'
  | 'g2'
  | 'trustpilot'
  | 'capterra'
  | 'designrush';

export interface ReviewPlatformProfile {
  platform: ReviewPlatform;
  url: string;
  title: string;
  rating?: number;
  reviews_count?: number;
  source: 'dataforseo_google_organic';
  fetched_at: string;
}

export interface TechnicalAuditResult {
  page_language?: string;
  total_score: number;
  readiness_tier: string;
  business_type?: BusinessType;
  local_business?: LocalBusinessProfile;
  /** B2B review/rating profiles found outside the website. */
  review_profiles?: ReviewPlatformProfile[];
  /** DataForSEO SERP cost for review-profile discovery, when any. */
  review_profiles_cost_usd?: number;
  pages_crawled: number;
  robots_txt_found: boolean;
  robots_blocks_ai: string[];
  sitemap_found: boolean;
  sitemap_urls_count: number;
  dimensions: TechDimensionSummary[];
  checks: TechCheckItem[];
  pages: CrawledPageSummary[];
  site_context_summary: string;
  crawled_at: string;
}

export type PersonGroup = 'identity' | 'expertise' | 'discovery' | 'recommendation' | 'comparison' | 'evidence';

export interface PersonProfile {
  project?: string;
  specialties?: string;
  confirmed?: boolean;
  ambiguous?: boolean;
  suggestion?: string;
  role: string;
  organization?: string;
  audience?: string;
  positioning?: string;
  profiles?: string[];
  provenance?: 'self_reported' | 'website' | 'mixed';
  sources?: Record<string, 'website' | 'self_reported' | 'ai'>;
  missing?: string[];
  unreadable?: boolean;
  verified?: false;
}

export interface PersonEvidence {
  positioning_quote?: string;
  expertise_quote?: string;
  identity: 'match' | 'conflict' | 'uncertain' | 'absent';
  topics: string[];
  sources: { url: string; kind: 'owned' | 'organization' | 'external' }[];
}

export interface AuditQuestion {
  person_group?: PersonGroup;
  purpose?: string;
  positioning_probe?: boolean;
  topic?: string;
  supplied_facts?: string[];
  id: string;
  text: string;
  /** Vietnamese translation for display; `text` remains the market-language query sent to AI. */
  text_vi?: string;
  category: QuestionCategory;
  has_brand_name: boolean;
  /** Validation flags from the brand-leak guard: brand_leak | missing_brand. */
  validation_flags?: string[];
  max_level: VisibilityLevel;
  approved: boolean;
}

export interface CitationItem {
  url: string;
  title: string;
  domain: string;
  is_brand_domain: boolean;
  original_url?: string;
  http_status?: number;
  is_alive?: boolean;
}

export interface ProviderMention {
  name: string;
  position: number;
  recommended: boolean;
}

export interface HumanReviewLabel {
  brand_mentioned: boolean;
  visibility_level: VisibilityLevel;
  is_top3: boolean;
  reviewed_at: string;
  notes?: string;
}

export interface ResponseAnalysis {
  person?: PersonEvidence;
  brand_mentioned: boolean;
  brand_mention_type?: BrandMentionType;
  recommendation_strength?: number;
  position_basis?: PositionBasis;
  sentiment?: SentimentLabel;
  brand_position: number | null;
  visibility_level: VisibilityLevel;
  is_top3: boolean;
  is_top5?: boolean;
  is_top10?: boolean;
  brand_url_cited: boolean;
  cited_sources: CitationItem[];
  providers_listed: ProviderMention[];
  answer_type: 'recommendation' | 'comparison' | 'informational' | 'directory' | 'other';
  brand_attributes: {
    positive: string[];
    negative: string[];
    information_gap?: string[];
  };
  evidence_quote: string;
  evidence_quote_vi?: string;
  confidence: number;
  human_label?: HumanReviewLabel;
  reviewed?: boolean;
}

export interface AIResponseRecord {
  id: string;
  org_id?: string;
  question_id: string;
  platform: AIPlatform;
  model: string;
  run_index: number;
  timestamp: string;
  raw_response: string;
  citations: CitationItem[];
  tokens_in: number;
  tokens_out: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  /** Web-search tool was requested for this call. */
  web_search_enabled?: boolean;
  /** The provider actually performed at least one web search, when observable. */
  web_search_used?: boolean;
  /** Web-search requests reported in usage, when available. */
  web_search_count?: number;
  /** Prompt/version contract used to collect this answer. */
  prompt_version?: string;
  /** Market language sent to the provider. */
  language?: string;
  /** True when the answer was reused from the 24h response cache. */
  served_from_cache?: boolean;
  /** Provider-reported total cost (OpenRouter/DataForSEO), when available. */
  provider_cost_usd?: number;
  latency_ms: number;
  status: 'success' | 'error' | 'missing_key';
  error_message?: string;
  analysis?: ResponseAnalysis;
}

export type PlatformCoverageStatus = 'ok' | 'low_coverage' | 'unavailable';

export interface ScopeScore {
  scope_key: string;
  label: string;
  score: number;
  sample_count: number;
  ci_margin: number;
  /** Unique questions represented in this scope. */
  question_count?: number;
  /** Base attempts expected for this scope (before retries). */
  expected_count?: number;
  collected_count?: number;
  failed_count?: number;
  coverage_pct?: number;
  status?: PlatformCoverageStatus;
  failure_reasons?: string[];
  models?: string[];
  web_search_enabled_count?: number;
  web_search_used_count?: number;
  web_search_unknown_count?: number;
  mentioned_rate?: number;
  recommended_rate?: number;
  top3_rate?: number;
  top5_rate?: number;
  top10_rate?: number;
  cited_rate?: number;
  replaced_rate?: number;
}

export interface CompetitorSummary {
  name: string;
  normalized_key: string;
  is_self?: boolean;
  mentions: number;
  recommendations: number;
  avg_position: number | null;
  /** Share of voice: mentions / total brand mentions in the same response set. */
  share_of_mentions: number;
  /** Coverage: responses mentioning this brand / valid responses. */
  mention_coverage?: number;
  /** Recommendations / total brand recommendations in the same response set. */
  recommendation_share?: number;
  /** Tỷ lệ câu trả lời AI chủ động gợi ý đối thủ này. */
  recommendation_rate?: number;
  /** Tỷ lệ câu trả lời AI chọn đối thủ này khi không chọn thương hiệu. */
  win_rate?: number;
  /** Đối thủ dẫn đầu theo số lần được gợi ý. */
  is_leader?: boolean;
}

export interface PlatformTelemetry {
  platform: AIPlatform;
  total_calls: number;
  success_calls: number;
  failed_calls: number;
  citation_rate: number;
  tokens_in: number;
  tokens_out: number;
  avg_latency_ms: number;
  web_search_enabled_calls?: number;
  web_search_used_calls?: number;
  web_search_unknown_calls?: number;
  failure_reasons?: string[];
  models?: string[];
}

export interface QAAgreementMetrics {
  reviewed_count: number;
  brand_mentioned_agreement: number | null;
  is_top3_agreement: number | null;
  visibility_level_agreement: number | null;
}

export interface SampleExclusionReason {
  code: string;
  label: string;
  count: number;
  platforms: Partial<Record<AIPlatform, number>>;
}

export interface PlatformSampleLedger {
  platform: AIPlatform;
  expected_count: number;
  collected_count: number;
  valid_count: number;
  failed_count: number;
  coverage_pct: number;
  status: PlatformCoverageStatus;
  failure_reasons: string[];
  models: string[];
  web_search_enabled_count: number;
  web_search_used_count: number;
  web_search_unknown_count: number;
}

export interface SampleLedger {
  /** Base attempts expected from approved questions × repeats × platforms. */
  expected_responses: number;
  /** Base attempts with a stored response record (success or error). */
  collected_responses: number;
  /** Base responses successfully analyzed and included in the denominator. */
  valid_responses: number;
  /** Expected minus valid (failed + not collected + unmatched). */
  excluded_responses: number;
  failed_responses: number;
  not_collected_responses: number;
  unmatched_responses: number;
  retry_responses: number;
  negative_mention_count: number;
  question_count: number;
  branded_question_count: number;
  unbranded_question_count: number;
  platforms: PlatformSampleLedger[];
  exclusion_reasons: SampleExclusionReason[];
}

export interface AuditScores {
  personal?: import('../lib/person').PersonalScore;
  geo_total: number | null;
  technical_score: number | null;
  visibility_score: number;
  visibility_ci_margin: number;
  branded_score: number | null;
  branded_count: number;
  unbranded_score: number | null;
  unbranded_count: number;
  /** Headline v2: score on unbranded questions only. */
  discovery_score?: number;
  /** Headline v2: score on branded questions only. */
  brand_defense_score?: number | null;
  /** Share of voice: self mentions / all brand mentions. */
  mention_share?: number;
  /** Recommendations / all brand recommendations. */
  recommendation_share?: number;
  /** Scope rates, so the report never attributes the overall rate to one segment. */
  branded_mentioned_rate?: number;
  unbranded_mentioned_rate?: number;
  branded_recommended_rate?: number;
  unbranded_recommended_rate?: number;
  unbranded_top3_rate?: number;
  unbranded_top5_rate?: number;
  unbranded_top10_rate?: number;
  unbranded_cited_rate?: number;
  unbranded_replaced_rate?: number;
  branded_top3_rate?: number;
  branded_top5_rate?: number;
  branded_top10_rate?: number;
  branded_cited_rate?: number;
  branded_replaced_rate?: number;
  mentioned_rate: number;
  recommended_rate: number;
  top3_rate: number;
  top5_rate: number;
  top10_rate: number;
  cited_rate: number;
  replaced_rate: number;
  valid_responses_count: number;
  missing_responses_count: number;
  scored_question_count: number;
  negative_mention_count: number;
  formula_version: string;
  sample_ledger: SampleLedger;
  by_platform: ScopeScore[];
  by_category: ScopeScore[];
  competitors: CompetitorSummary[];
  positive_attributes: Array<{ text: string; text_vi?: string; count: number }>;
  negative_attributes: Array<{ text: string; text_vi?: string; count: number }>;
  telemetry: PlatformTelemetry[];
  qa_agreement: QAAgreementMetrics;
}

export interface ActionPlanItem {
  target?: 'website' | 'external';
  code: string;
  title: string;
  description: string;
  category: 'technical' | 'content' | 'brand';
  priority: 'high' | 'medium' | 'low';
  effort: 'S' | 'M' | 'L';
  rationale: string;
  evidence_ref: string;
}

export interface ReportSynthesis {
  executive_summary: string;
  top_findings: string[];
  strengths: string[];
  weaknesses: string[];
  action_plan: ActionPlanItem[];
  competitor_analysis?: CompetitorAnalysis;
  generated_at: string;
}

export interface ReportBlueprintSection {
  id: string;
  title: string;
  description: string;
  key_metrics: string[];
}

export interface ReportBlueprintKPI {
  name: string;
  target_hint: string;
  why_it_matters: string;
}

export interface ReportBlueprint {
  executive_value_pitch: string;
  proposed_sections: ReportBlueprintSection[];
  target_kpis: ReportBlueprintKPI[];
  sample_queries_preview: string[];
  generated_at: string;
}

export interface AuditRunConfig {
  business_profile?: { services: string; audience: string };
  /** 3 shares the full brand audit after profile confirmation. */
  person_version?: 2 | 3;
  person_questions?: 'brand';
  entity_type?: 'business' | 'person';
  person_profile?: PersonProfile;
  website_url: string;
  brand_name: string;
  brand_aliases: string[];
  /** Secondary owned domains (for citation/domain matching). */
  brand_domains?: string[];
  /** Sub-brands or products that belong to the audited brand, not competitors. */
  owned_products?: string[];
  competitors: string[];
  market: string;
  industry: string;
  industry_vi?: string;
  business_type?: BusinessType;
  question_count: number;
  repeat_count: number;
  platforms: AIPlatform[];
  max_crawl_pages: number;
  selected_sections?: string[];
  audit_level?: AuditLevel;
  retry_question_count?: number;
  retry_runs?: number;
}

export interface NewAuditInput {
  entity_type?: 'business' | 'person';
  person_profile?: PersonProfile;
  market?: string;
  industry?: string;
  competitors?: string[];
  website_url?: string;
  audit_level: AuditLevel;
  platforms: AIPlatform[];
  brand_name?: string;
  brand_aliases?: string[];
  brand_domains?: string[];
  owned_products?: string[];
}

export interface DetectedSiteIdentity {
  services?: string;
  audience?: string;
  competitors?: string[];
  brand_name: string;
  brand_aliases: string[];
  brand_domains?: string[];
  owned_products?: string[];
  market: string;
  industry: string;
  business_type?: BusinessType;
  language?: string;
  confidence: number;
  source?: 'llm' | 'heuristic';
}

export interface AuditRun {
  /** Original website detection, retained independently of edits for this audit. */
  detected_business?: import('../lib/businessProfile').BusinessFields;
  person_sites?: { url: string; readable: boolean; name: boolean; person_schema: boolean; same_as: string[]; role: boolean; organization: boolean }[];
  completed_actions?: string[];
  id: string;
  created_by_member_id?: string;
  source?: 'sitemate';
  org_id?: string;
  is_sample?: boolean;
  config: AuditRunConfig;
  status: AuditStatus;
  progress_message?: string;
  error_message?: string;
  created_at: string;
  updated_at: string;
  blueprint?: ReportBlueprint;
  technical?: TechnicalAuditResult;
  questions: AuditQuestion[];
  responses: AIResponseRecord[];
  scores?: AuditScores;
  synthesis?: ReportSynthesis;
}

export interface ServerCapabilities {
  gemini: boolean;
  chatgpt: boolean;
  claude: boolean;
  deepseek: boolean;
  google_ai_mode: boolean;
  preferred?: AIPlatform;
}
