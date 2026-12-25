import type { AuditRun, AuditRunConfig } from '../types/audit';

export function canReviewBusiness(run: AuditRun) {
  return (
    run.config.entity_type !== 'person' &&
    run.source !== 'sitemate' &&
    !run.is_sample &&
    !run.responses.length &&
    (run.status === 'awaiting_profile' || run.status === 'awaiting_approval')
  );
}

export function businessFields(config: AuditRunConfig) {
  const [market, language = ''] = config.market.split(/\s+[–—-]\s+/, 2);
  return {
    brand_name: config.brand_name,
    market: market === 'Auto-detect' ? '' : market,
    language,
    industry: config.industry,
    services: config.business_profile?.services ?? '',
    audience: config.business_profile?.audience ?? '',
    competitors: config.competitors.join(', '),
    brand_aliases: config.brand_aliases.join(', '),
    owned_products: (config.owned_products ?? []).join(', '),
  };
}

export type BusinessFields = ReturnType<typeof businessFields>;

export function profileTags(value: string) {
  return [...new Set(value.split(/[,;\n]/).map(item => item.trim()).filter(Boolean))];
}

export function confirmBusiness(config: AuditRunConfig, input: unknown): AuditRunConfig {
  const fields = input as Partial<BusinessFields>;
  function read(key: keyof BusinessFields, required = false) {
    const value = fields?.[key];
    if (typeof value !== 'string' || value.length > 1500 || (required && !value.trim()))
      throw new Error('Kiểm tra các trường bắt buộc và giới hạn 1.500 ký tự mỗi trường.');
    return value.trim();
  }
  const list = (key: keyof BusinessFields) => profileTags(read(key));
  const market = read('market', true);
  if (market === 'Auto-detect') throw new Error('Vui lòng nhập thị trường mục tiêu.');
  return {
    ...config,
    brand_name: read('brand_name', true),
    market: market + ' – ' + read('language', true),
    industry: read('industry', true),
    industry_vi: undefined,
    brand_aliases: list('brand_aliases'),
    competitors: list('competitors'),
    owned_products: list('owned_products'),
    business_profile: { services: read('services'), audience: read('audience') },
  };
}
