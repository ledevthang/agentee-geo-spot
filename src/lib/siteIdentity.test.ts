import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackSiteIdentity,
  deriveAliasesFromBrand,
  deriveBrandFromUrl,
  detectMarketFromText,
  sanitizeOwnedProductNames,
} from './siteIdentity';

test('derives a readable brand from the domain when no title is available', () => {
  assert.equal(deriveBrandFromUrl('https://www.twendeesoft.com'), 'Twendeesoft');
  assert.equal(deriveBrandFromUrl('https://example.org/path'), 'Example');
});

test('derives aliases from brand, domain and legal suffix', () => {
  const aliases = deriveAliasesFromBrand('Twendee Software', 'https://twendeesoft.com');
  assert.ok(aliases.includes('Twendee'));
  assert.ok(aliases.includes('Twendeesoft'));
  assert.ok(!aliases.includes('Twendee Software'));
});

test('detects Vietnamese and English markets', () => {
  assert.equal(
    detectMarketFromText('Chúng tôi cung cấp dịch vụ phát triển phần mềm.', 'https://twendee.vn'),
    'Việt Nam – Tiếng Việt'
  );
  assert.equal(
    detectMarketFromText('We build software for global teams.', 'https://example.com'),
    'Global – English'
  );
});

test('prefers the site title over the domain for brand detection', () => {
  const identity = buildFallbackSiteIdentity({
    websiteUrl: 'https://twendeesoft.com',
    siteContext: 'Title: Twendee Software | Phát triển phần mềm\nMeta: Dịch vụ AI',
    titles: ['Twendee Software | Phát triển phần mềm'],
  });
  assert.equal(identity.brand_name, 'Twendee Software');
  assert.ok(identity.brand_aliases.includes('Twendee'));
  assert.equal(identity.market, 'Việt Nam – Tiếng Việt');
  assert.equal(identity.source, 'heuristic');
});

test('keeps product proper names and drops service categories from owned products', () => {
  assert.deepEqual(
    sanitizeOwnedProductNames([
      'Agentee',
      'AI Agent solutions',
      'ERP systems',
      'Custom software development',
      'Automation workflows',
      'Twendee Cloud',
      'AI Sales Agent',
      'AI Marketing Agent',
      'AI Operations Agent',
      'AI Executive Assistant',
    ]),
    ['Agentee', 'Twendee Cloud']
  );
});

import {businessFields, canReviewBusiness, confirmBusiness, profileTags} from './businessProfile';
import type {AuditRun, AuditRunConfig} from '../types/audit';

test('business confirmation replaces guesses without changing the URL or treating services as aliases',()=>{
 const config={brand_name:'Guess',market:'Malaysia – English',industry:'Beauty',industry_vi:'Làm đẹp',website_url:'https://example.org',brand_aliases:['Guess'],competitors:[]} as unknown as AuditRunConfig;
 const fields=businessFields(config);
 assert.equal(fields.language,'English');
 const next=confirmBusiness(config,{...fields,brand_name:'Example',brand_aliases:'',industry:'Marketing',market:'Việt Nam',language:'Tiếng Việt',services:'SEO',audience:'SME',competitors:'A, B, A',website_url:'x'});
 assert.equal(next.website_url,config.website_url);
 assert.equal(next.market,'Việt Nam – Tiếng Việt');
 assert.equal(next.industry_vi,undefined);
 assert.deepEqual(next.competitors,['A','B']);
 assert.deepEqual(next.brand_aliases,[]);
 assert.deepEqual(next.owned_products,[]);
 assert.equal(businessFields(next).audience,'SME');
 assert.equal(config.brand_name,'Guess');
 for(const key of ['brand_name','industry','language','market'])assert.throws(()=>confirmBusiness(config,{...fields,[key]:' '}));
});

test('business review only applies before collection on interactive audits',()=>{
 const run={config:{entity_type:'business'},status:'awaiting_profile',responses:[]} as unknown as AuditRun;
 assert.ok(canReviewBusiness(run));
 run.status='awaiting_approval';
 assert.ok(canReviewBusiness(run));
 assert.ok(!canReviewBusiness({...run,source:'sitemate'}));
 assert.ok(!canReviewBusiness({...run,config:{...run.config,entity_type:'person'}}));
 assert.ok(!canReviewBusiness({...run,status:'collecting'}));
 assert.ok(!canReviewBusiness({...run,responses:[{} as AuditRun['responses'][number]]}));
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BusinessReview, BusinessSummary } from '../components/BusinessReview';

test('website information is confirmed inline before generation and read-only after measurement', () => {
  const config = {
    entity_type: 'business', brand_name: 'Example', website_url: 'https://example.org',
    market: 'Việt Nam – Tiếng Việt', industry: 'Marketing', brand_aliases: [], competitors: [],
  };
  function render(status: AuditRun['status'], editing = false) {
    const audit = { config, status, responses: [] } as unknown as AuditRun;
    return renderToStaticMarkup(createElement(BusinessReview, {
      audit, busy: false, editing, setEditing: () => {}, submit: async () => {},
    }));
  }
  const view = render('awaiting_approval');
  assert.match(view, /example\.org/);
  assert.match(view, /Marketing/);
  assert.match(view, /Chỉnh sửa thông tin/);
  assert.doesNotMatch(view, /<dialog|<form|Xác nhận/);
  assert.match(render('awaiting_approval', true), /Lưu và tạo lại câu hỏi/);
  const pending = render('awaiting_profile');
  assert.doesNotMatch(pending, /<form|<textarea|disabled/);
  assert.match(pending, /Chỉnh sửa thông tin/);
  const edit = render('awaiting_profile', true);
  assert.match(edit, /<form/);
  assert.equal(edit.match(/<(input|textarea) /g)?.length, 9);
  for (const key of Object.keys(businessFields(config as unknown as AuditRunConfig))) {
    assert.ok(edit.includes('name="' + key + '"'));
  }
  assert.equal(edit.match(/<datalist/g)?.length, 2);
  assert.match(edit, /Khôi phục thông tin ban đầu/);
  assert.match(edit, /Nhận diện thương hiệu/);
  assert.match(pending, /Tự động nhận diện/);
  assert.match(edit, /rows="5" name="services"/);
  assert.match(edit, /rows="5" name="audience"/);
  assert.doesNotMatch(pending, /<details|<summary/);
  assert.match(pending, /<h2[^>]*>Example<\/h2>/);
  assert.equal(pending.match(/<dd /g)?.length, 8);
  assert.match(edit, /Hủy/);
  assert.match(edit, /Xác nhận và tạo câu hỏi/);
  config.industry = '';
  const incomplete = render('awaiting_profile');
  assert.match(incomplete, /bổ sung Ngành nghề/);
  assert.match(incomplete, /disabled=""[^>]*>Xác nhận và tạo câu hỏi/);
  config.industry = 'Marketing';
  assert.match(pending, /Xác nhận và tạo câu hỏi/);
  assert.match(pending, /Marketing/);
  assert.doesNotMatch(pending, /<dialog|Hủy/);
  assert.match(render('done'), /Marketing/);
  assert.doesNotMatch(render('done'), /Chỉnh sửa thông tin/);
});

test('overview shows the saved website profile without opening a form or generating questions', () => {
  const config = {
    entity_type: 'business', brand_name: 'Example', website_url: 'https://example.org',
    market: 'Malaysia – English', industry: 'Training', brand_aliases: ['Example Academy'],
    business_profile: { services: 'SEO', audience: 'SMEs' }, competitors: ['Other Academy'],
    owned_products: ['Example Learn'],
  };
  for (const status of ['awaiting_profile', 'awaiting_approval', 'done']) {
    const audit = { config, status, responses: [] } as unknown as AuditRun;
    const markup = renderToStaticMarkup(createElement(BusinessSummary, { audit }));
    for (const value of Object.values(businessFields(audit.config))) assert.ok(markup.includes(value));
    assert.ok(markup.includes(config.website_url));
    assert.doesNotMatch(markup, /<form|<button|<dialog|<details|<summary/);
    const person = { ...audit, config: { ...audit.config, entity_type: 'person' as const } };
    assert.equal(renderToStaticMarkup(createElement(BusinessSummary, { audit: person })), '');
  }
});

test('business tags accept pasted lists, ignore blanks and preserve the first occurrence', () => {
  assert.deepEqual(profileTags(' Silo Pay, Silo; Silo Pay\n Silo Cloud ,,'), ['Silo Pay','Silo','Silo Cloud']);
});

test('a confirmed profile retains the original detection when editing again', () => {
  const config = {entity_type:'business', brand_name:'Corrected', market:'Global – English',
    website_url:'https://example.org', industry:'Retail', competitors:['Example Co'], brand_aliases:[]};
  const audit = {config,status:'awaiting_approval', responses:[]} as unknown as AuditRun;
  audit.detected_business = {...businessFields(audit.config),brand_name:'Initial'};
  const view = renderToStaticMarkup(createElement(BusinessSummary,{audit}));
  assert.match(view,/Đã xác nhận/);
  assert.doesNotMatch(view,/Initial/);
  const form = renderToStaticMarkup(createElement(BusinessReview,{audit,busy:false,editing:true,
    setEditing:()=>{},submit:async()=>{}}));
  assert.match(form,/Đã sửa/);
  assert.match(form,/Xóa Example Co/);
  assert.match(form,/Khôi phục thông tin ban đầu/);
});
