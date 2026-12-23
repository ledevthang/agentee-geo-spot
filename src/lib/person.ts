import type {
  AIResponseRecord,
  AuditQuestion,
  AuditRunConfig,
  PersonEvidence,
  PersonGroup,
  QuestionCategory,
  ReportSynthesis,
  ResponseAnalysis,
} from '../types/audit';

// Keep stored personal reports on their original scoring and presentation.
export function usesPersonalReport(config?: Pick<AuditRunConfig, 'entity_type' | 'person_version'>) {
  return config?.entity_type === 'person' && config.person_version !== 3;
}

export const groupLabels = {
  identity: 'Nhận diện',
  expertise: 'Chuyên môn',
  discovery: 'Khám phá',
  recommendation: 'Đề xuất',
  comparison: 'So sánh',
  evidence: 'Bằng chứng',
};
export const identityLabels = {
  match: 'Khớp hồ sơ',
  conflict: 'Mâu thuẫn với hồ sơ',
  uncertain: 'Chưa đủ căn cứ',
  absent: 'Không xuất hiện',
};
export function normalize(value = '') {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
export function contains(text: string, value?: string) {
  const term = normalize(value);
  return !!term && (' ' + normalize(text) + ' ').includes(' ' + term + ' ');
}
export const profileLabels = {
  name: 'Họ và tên',
  role: 'Chức danh',
  industry: 'Chuyên môn',
  specialties: 'Chuyên môn cụ thể',
  market: 'Thị trường',
  aliases: 'Nghệ danh, tên khác',
  organization: 'Công ty, tổ chức',
  project: 'Dự án công khai',
  audience: 'Khách hàng mục tiêu',
  positioning: 'Định vị mong muốn',
  profiles: 'URL hồ sơ công khai',
  peers: 'Chuyên gia cùng ngành',
};
export type ProfileFields = Partial<Record<keyof typeof profileLabels, string>>;
export function profileFields(
  c: Pick<AuditRunConfig, 'brand_name' | 'market' | 'person_profile'> &
    Partial<Pick<AuditRunConfig, 'industry' | 'brand_aliases' | 'competitors'>>,
): ProfileFields {
  const p = c.person_profile;
  return {
    name: p?.missing?.includes('name') ? '' : c.brand_name,
    ...(p?.specialties ? { specialties: p.specialties } : {}),
    role: p?.role,
    industry: c.industry,
    market: c.market,
    aliases: c.brand_aliases?.join(', '),
    ...(p?.project ? { project: p.project } : {}),
    organization: p?.organization,
    audience: p?.audience,
    positioning: p?.positioning,
    profiles: p?.profiles?.join(', '),
    peers: c.competitors?.join(', '),
  };
}
export function topics(c: AuditRunConfig) {
  return [
    ...new Set(
      (c.person_version ? c.person_profile?.specialties || c.industry : c.industry)
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter((s) => normalize(s)),
    ),
  ];
}
export function personScope(c: AuditRunConfig, text: string, category: QuestionCategory) {
  const named = category === 'brand' || category === 'comparison';
  const hasBrandName = [c.brand_name, ...c.brand_aliases].some((n) => contains(text, n));
  const hints = [
    c.person_profile?.organization,
    c.person_profile?.project,
    c.website_url
      .split('://')[1]
      ?.split('/')[0]
      ?.replace(/^www\./, ''),
    ...(c.person_profile?.profiles ?? []).map((url) => url.split('/').filter(Boolean).pop()),
  ];
  const leak =
    hasBrandName || hints.some((term) => contains(text, term)) || /https?:\/\/|@\w/i.test(text);
  return {
    hasBrandName,
    flags: named ? (hasBrandName ? [] : ['missing_brand']) : leak ? ['brand_leak'] : [],
  };
}
export function categoryFor(group: PersonGroup): QuestionCategory {
  if (group === 'discovery') return 'category';
  if (group === 'recommendation') return 'buying_advice';
  if (group === 'comparison') return 'comparison';
  return 'brand';
}
export function groupFor(category: QuestionCategory, group?: PersonGroup): PersonGroup {
  if (category === 'brand') return group === 'expertise' || group === 'evidence' ? group : 'identity';
  if (category === 'comparison') return 'comparison';
  return category === 'buying_advice' ? 'recommendation' : 'discovery';
}
export function personQuestions(c: AuditRunConfig): AuditQuestion[] {
  if (c.person_version) throw new Error('V2 yêu cầu xác nhận hồ sơ và sinh câu hỏi bằng AI.');
  const name = c.person_profile?.missing?.includes('name')
      ? 'người đứng sau website ' + c.website_url
      : c.brand_name,
    field = c.industry,
    place = c.market ? ' tại ' + c.market : '';
  const audience = c.person_profile?.audience || 'khách hàng';
  const peer = c.competitors.join(', ') || 'các chuyên gia cùng ngành';
  const templates: Record<PersonGroup, string[]> = {
    identity: [
      name + ' là ai?',
      name + ' đang giữ chức vụ gì và làm việc ở đâu?',
      'Tóm tắt sự nghiệp của ' + name + '.',
      'Có những người nào tên ' + name + ' và làm sao phân biệt họ?',
    ],
    expertise: [
      name + ' nổi bật trong lĩnh vực nào?',
      name + ' có những kỹ năng chuyên môn gì?',
      'Những chủ đề nào thường gắn với ' + name + '?',
      name + ' đã giải quyết những vấn đề nào cho khách hàng?',
    ],
    discovery: [
      'Ai có chuyên môn về ',
      'Những diễn giả nào thường chia sẻ về ',
      'Ai có nhiều công trình về ',
      'Tôi nên theo dõi ai để học về ',
      'Những ai có kinh nghiệm thực tế về ',
      'Ai đang đào tạo về ',
    ].map((s) => s + field + place + '?'),
    recommendation: [
      'Nên mời ai tư vấn',
      'Ai phù hợp để đào tạo',
      'Hãy giới thiệu một cố vấn',
      'Nên hợp tác với chuyên gia nào',
      'Nên thuê ai hỗ trợ triển khai',
    ].map((s) => s + ' về ' + field + ' cho ' + audience + place + '?'),
    comparison: [
      'So sánh chuyên môn của ',
      'So sánh kinh nghiệm dự án của ',
      'Nêu khác biệt về đối tượng phục vụ giữa ',
    ].map((s) => s + name + ' và ' + peer + '.'),
    evidence: [
      'Những dự án nào ghi nhận sự tham gia của ' + name + '?',
      'Có bài báo nào đề cập đến ' + name + '?',
      'Có thể kiểm chứng thành tựu của ' + name + ' từ những nguồn nào?',
    ],
  };
  if (!c.industry) {
    // Without a topic, generic discovery would measure an unrelated industry.
    templates.discovery = [
      'Website này giới thiệu những lĩnh vực nào?',
      'Các bài viết tập trung vào chủ đề gì?',
      'Có hồ sơ diễn giả nào được công bố?',
      'Những dự án nào có nguồn xác thực?',
      'Có công bố nghiên cứu nào?',
      'Có chương trình đào tạo nào?',
    ].map((q) =>
      c.website_url && !c.person_profile?.missing?.includes('name')
        ? q + ' Tham khảo ' + c.website_url
        : q,
    );
    templates.recommendation = [
      'Có thể liên hệ tư vấn bằng cách nào?',
      'Ai phụ trách đào tạo?',
      'Dịch vụ dành cho ai?',
      'Có thể mời ai chia sẻ chuyên môn?',
      'Có ví dụ hợp tác nào?',
    ].map((q) =>
      c.website_url && !c.person_profile?.missing?.includes('name')
        ? q + ' Tham khảo ' + c.website_url
        : q,
    );
  }
  const counts = c.question_count === 10 ? [2, 2, 2, 2, 1, 1] : [4, 4, 6, 5, 3, 3];
  const result: AuditQuestion[] = [];
  for (let pass = 0; pass < (c.question_count === 50 ? 2 : 1); pass++) {
    (Object.keys(templates) as PersonGroup[]).forEach((group, i) => {
      const actualGroup =
        !c.industry && (group === 'discovery' || group === 'recommendation') ? 'evidence' : group;
      const category = categoryFor(actualGroup);
      for (const template of templates[group].slice(0, counts[i])) {
        const query = actualGroup !== group ? name + ' — ' + template : template;
        const text = pass ? query + ' Ưu tiên thông tin trong 12 tháng gần nhất và dẫn nguồn.' : query;
        const scope = personScope(c, text, category);
        result.push({
          id: 'person-' + (result.length + 1),
          text,
          category,
          person_group: actualGroup,
          has_brand_name: scope.hasBrandName,
          approved: !scope.flags.length,
          validation_flags: scope.flags,
          max_level: category === 'brand' ? 'evaluated' : 'recommended',
        });
      }
    });
  }
  return result;
}

export interface PersonJudgment {
  positioning_quote?: string;
  expertise_quote?: string;
  subject?: string;
  identity?: string;
  source_urls?: string[];
  organization_urls?: string[];
}
function canonical(url: string) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}
export function personAnalysis(
  c: AuditRunConfig,
  r: AIResponseRecord,
  a: ResponseAnalysis,
  judgment?: PersonJudgment,
  question = '',
): ResponseAnalysis {
  const p = c.person_profile!;
  // A person's name can also be part of the registered organization name.
  const organization = normalize(p.organization);
  const named = (s: string) => {
    const line = ' ' + normalize(s) + ' ';
    const withoutCompany = organization ? line.replaceAll(' ' + organization + ' ', ' ') : line;
    return [c.brand_name, ...c.brand_aliases].some((n) => contains(withoutCompany, n));
  };
  const lines = r.raw_response.split(/\n+|(?<=[.!?])\s+/).filter(named);
  const quote =
    a.evidence_quote && r.raw_response.includes(a.evidence_quote) && named(a.evidence_quote)
      ? a.evidence_quote
      : lines[0] || '';
  const context = lines.join(' ');
  const denied =
    /\b(khong tim thay|khong co thong tin|chua du thong tin|khong phai|khong ro|not found|no information|cannot verify)\b/.test(
      normalize(context),
    );
  const matchedTopics = topics(c).filter((t) => {
    // In Vietnamese, lower-case “ai” means “who”.
    if (normalize(t) === 'ai')
      return (
        /\bAI\b/.test(context) ||
        contains(context, 'trí tuệ nhân tạo') ||
        contains(context, 'artificial intelligence')
      );
    return contains(context, t);
  });
  // Only count evidence beyond the supplied context.
  const extra = (term?: string) => !!term && !contains(question, term) && contains(context, term);
  const supported = (value?: string) => {
    if (
      !c.person_version ||
      typeof value !== 'string' ||
      !value.trim() ||
      !r.raw_response.includes(value) ||
      !context.includes(value)
    )
      return;
    const given = new Set(normalize([question, c.brand_name, ...c.brand_aliases].join(' ')).split(' '));
    if (
      normalize(value)
        .split(' ')
        .filter((w) => !given.has(w)).length >= 2
    )
      return value;
  };
  const positioning =
    supported(judgment?.positioning_quote) ||
    (c.person_version && extra(p.positioning)
      ? lines.find((line) => contains(line, p.positioning))
      : undefined);
  const expertise = supported(judgment?.expertise_quote);
  const newTopics = matchedTopics.filter((t) => !contains(question, t));
  if (
    expertise &&
    judgment?.subject &&
    topics(c).includes(judgment.subject) &&
    !newTopics.includes(judgment.subject)
  )
    newTopics.push(judgment.subject);
  const relevant = (link: AIResponseRecord['citations'][number]) =>
    named(link.title || '') ||
    (Array.isArray(judgment?.source_urls) && judgment.source_urls.includes(link.url));
  const corroborated = c.person_version
    ? !!question &&
      (extra(p.role) ||
        extra(p.organization) ||
        extra(c.industry) ||
        !!newTopics.length ||
        !!positioning ||
        r.citations.some(
          (link) =>
            link.is_alive === true &&
            /^https?:\/\//i.test(link.url) &&
            !!canonical(link.url) &&
            relevant(link) &&
            !contains(question, canonical(link.url)),
        ))
    : contains(context, p.role) || contains(context, p.organization) || matchedTopics.length > 0;
  const unknown = c.person_profile?.missing?.includes('name');
  const identity: PersonEvidence['identity'] = unknown
    ? 'uncertain'
    : !lines.length
      ? 'absent'
      : judgment?.identity === 'conflict'
        ? 'conflict'
        : denied ||
            !corroborated ||
            (!c.person_version &&
              !judgment &&
              !contains(context, p.organization) &&
              !contains(context, p.role)) ||
            a.brand_mention_type === 'negative_absence' ||
            (judgment && judgment.identity !== 'match')
          ? 'uncertain'
          : 'match';
  const match = identity === 'match';
  const sources: PersonEvidence['sources'] = [];
  if (match)
    for (const link of r.citations) {
      if (link.is_alive === false || !canonical(link.url) || !/^https?:\/\//i.test(link.url)) continue;
      const profile = p.profiles?.some((url) => canonical(url) === canonical(link.url));
      if (
        (!profile || c.person_version) &&
        !named(link.title || '') &&
        !(Array.isArray(judgment?.source_urls) && judgment.source_urls.includes(link.url))
      )
        continue;
      const kind =
        profile || link.is_brand_domain
          ? 'owned'
          : Array.isArray(judgment?.organization_urls) && judgment.organization_urls.includes(link.url)
            ? 'organization'
            : 'external';
      sources.push({ url: link.url, kind });
    }
  return {
    ...a,
    ...(match && !judgment
      ? {
          brand_mentioned: true,
          brand_mention_type: 'neutral_listing' as const,
          visibility_level: 'mentioned' as const,
        }
      : {}),
    person: {
      identity,
      topics: match ? (c.person_version ? newTopics : matchedTopics) : [],
      sources,
      ...(c.person_version && match
        ? { positioning_quote: positioning, expertise_quote: expertise }
        : {}),
    },
    evidence_quote: quote.slice(0, 240),
    ...(!match
      ? {
          brand_mentioned: false,
          brand_mention_type: 'none' as const,
          visibility_level: 'absent' as const,
          recommendation_strength: 0,
          brand_position: null,
          is_top3: false,
          is_top5: false,
          is_top10: false,
        }
      : {}),
  };
}

export const personV2Dimensions = [
  ['Nhận diện có ngữ cảnh', 50, 'Đúng người, có thêm dữ kiện khớp hoặc nguồn liên quan kiểm tra được'],
  ['Chuyên môn và định vị', 50, 'Có bằng chứng về chủ đề được hỏi hoặc định vị trong câu hỏi mở'],
] as const;
export const dimensions = [
  ['Khám phá tự nhiên', 30, 'Xuất hiện đúng người trong câu không nêu tên'],
  ['Nhận diện', 25, 'Khớp hồ sơ trong câu hỏi đích danh'],
  ['Chuyên môn', 20, 'Gắn đúng người với ít nhất một chủ đề mục tiêu trong câu chuyên môn'],
  ['Đề xuất', 15, 'Được giới thiệu trong câu hỏi tìm chuyên gia'],
  ['Nguồn dẫn', 10, 'Có nguồn liên quan trong câu hỏi bằng chứng'],
] as const;
export function personalScore(
  c: AuditRunConfig,
  questions: AuditQuestion[],
  responses: AIResponseRecord[],
) {
  const approved = questions.filter(
    (q) => (!c.person_questions || q.has_brand_name) && q.approved && !q.validation_flags?.length,
  );
  const map = new Map(approved.map((q) => [q.id, q]));
  const samples = responses.filter(
    (r) =>
      r.status === 'success' &&
      r.analysis?.person &&
      c.platforms.includes(r.platform) &&
      map.has(r.question_id) &&
      r.run_index <= c.repeat_count,
  );
  const metrics = (c.person_version ? personV2Dimensions : dimensions).map(
    ([label, weight, detail], i) => {
      const groups: PersonGroup[][] = [
        ['discovery', 'recommendation'],
        ['identity'],
        ['expertise'],
        ['recommendation'],
        ['evidence'],
      ];
      const relevant = approved.filter((q) =>
        c.person_questions === 'brand'
          ? q.has_brand_name && (q.category === 'brand' || q.category === 'comparison')
          : c.person_version
            ? q.person_group === (i === 0 ? 'identity' : 'expertise') &&
              q.category === 'brand' &&
              q.has_brand_name
            : groups[i].includes(groupFor(q.category, q.person_group)),
      );
      const rows = samples.filter((r) => relevant.includes(map.get(r.question_id)!));
      const assessable =
        !c.person_profile?.missing?.includes('name') &&
        !!(c.industry || c.person_profile?.role || c.person_profile?.organization) &&
        (i !== 2 || topics(c).length > 0);
      const hits = rows.filter((r) => {
        const a = r.analysis!,
          p = a.person!;
        const review = a.reviewed ? a.human_label : undefined;
        if (review && !review.brand_mentioned) return false;
        if (c.person_questions === 'brand')
          return p.identity === 'match' && (i === 0 || !!p.positioning_quote || p.topics.length > 0);
        if (c.person_version) {
          const q = map.get(r.question_id)!;
          return (
            p.identity === 'match' &&
            (i === 0 ||
              (q.positioning_probe ? !!p.positioning_quote : !!q.topic && p.topics.includes(q.topic)))
          );
        }
        return (
          p.identity === 'match' &&
          (i === 2
            ? p.topics.length > 0
            : i === 3
              ? review
                ? review.visibility_level === 'recommended'
                : a.brand_mentioned && (a.recommendation_strength ?? 0) >= 2
              : i === 4
                ? p.sources.length > 0
                : true)
        );
      }).length;
      return {
        label,
        weight,
        detail,
        hits,
        count: rows.length,
        expected: relevant.length * c.platforms.length * c.repeat_count,
        value: assessable && rows.length ? Math.round((100 * hits) / rows.length) : null,
      };
    },
  );
  const total = metrics.every((m) => m.value != null)
    ? Math.round(metrics.reduce((sum, m) => sum + (m.weight * m.hits) / m.count, 0) * 10) / 10
    : null;
  return {
    metrics,
    total,
    count: samples.length,
    expected: approved.length * c.platforms.length * c.repeat_count,
    topics: topics(c).map((name) => ({
      name,
      count: samples.filter((r) => r.analysis!.person!.topics.includes(name)).length,
    })),
    peers: (c.person_version ? [] : c.competitors).map((name) => ({
      name,
      count: samples.filter(
        (r) => !map.get(r.question_id)!.has_brand_name && contains(r.raw_response, name),
      ).length,
    })),
    conflicts: samples.filter((r) => r.analysis!.person!.identity === 'conflict').length,
  };
}
export type PersonalScore = ReturnType<typeof personalScore>;

export function personalPlan(c: AuditRunConfig, score: PersonalScore): ReportSynthesis {
  if (c.person_version) {
    const findings = score.metrics.map(
      (m) => m.label + ' · ' + m.hits + '/' + m.count + ' phản hồi đạt',
    );
    return {
      executive_summary: findings.join(' · '),
      top_findings: findings,
      strengths: [],
      weaknesses: [],
      action_plan: [],
      generated_at: new Date().toISOString(),
    };
  }
  const actions = [
    'Đăng bài hướng dẫn và tham gia diễn đàn chuyên môn' + (c.market ? ' tại ' + c.market : '') + '.',
    'Đồng bộ tên, chức danh ' +
      (c.person_profile!.role || 'nghề nghiệp') +
      ' và tổ chức trên các hồ sơ công khai.' +
      (c.website_url ? ' Kiểm tra Person và sameAs trên website.' : ''),
    'Xuất bản ví dụ thực tế về ' +
      (score.topics
        .filter((t) => !t.count)
        .map((t) => t.name)
        .join(', ') ||
        c.industry ||
        'chuyên môn của bạn') +
      '.',
    'Công bố dự án, kết quả và cách liên hệ dành cho ' +
      (c.person_profile!.audience || 'khách hàng mục tiêu') +
      '.',
    'Bổ sung liên kết tới bài báo, công trình hoặc chương trình hội thảo có ghi tên đầy đủ.',
  ];
  const findings = score.metrics.map((m) =>
    m.value == null
      ? m.label + ' · Chưa đủ dữ liệu'
      : m.label + ' · ' + m.hits + '/' + m.count + ' mẫu khớp, dự kiến ' + m.expected + ' mẫu',
  );
  const ordered = score.metrics
    .map((m, i) => ({ ...m, i }))
    .sort((a, b) => (a.value ?? -1) - (b.value ?? -1));
  return {
    executive_summary:
      c.brand_name +
      ' · Personal GEO ' +
      (score.total ?? 'chưa đủ dữ liệu') +
      ' · ' +
      score.conflicts +
      ' phản hồi mâu thuẫn với hồ sơ. Cần đối chiếu trước khi kết luận.',
    top_findings: findings,
    strengths: findings.filter((_, i) => (score.metrics[i].value ?? 0) >= 75),
    weaknesses: findings.filter((_, i) => (score.metrics[i].value ?? 75) < 75),
    action_plan: ordered.map((m, index) => ({
      code: 'PERSON-' + m.i,
      title: m.label,
      description:
        m.value == null && c.person_profile?.missing?.length
          ? 'Bổ sung thông tin nhận diện và chuyên môn rồi đo lại.'
          : m.count
            ? actions[m.i]
            : 'Bổ sung câu hỏi và chạy lại nhóm ' + m.label + '.',
      category: 'content',
      priority: index < 2 ? 'high' : 'medium',
      effort: 'M',
      rationale: findings[m.i],
      evidence_ref: '',
    })),
    generated_at: new Date().toISOString(),
  };
}
