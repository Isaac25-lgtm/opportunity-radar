-- More automatic sources: official government tenders and employers' own job boards (public job board APIs).
-- Data only. Each can be switched off in Admin → Sources.
INSERT OR IGNORE INTO sources (id, slug, name, owner, website, source_type, connector, config, categories, geography, access_method, terms_url, automation, enabled, refresh_minutes, rate_limit_per_hour, verification_policy, notes, created_at, updated_at) VALUES
('src_za_etenders', 'south-africa-etenders', 'South Africa government tenders (eTenders)', 'National Treasury, South Africa', 'https://www.etenders.gov.za', 'official', 'ocds',
 '{"url":"https://ocds-api.etenders.gov.za/api/OCDSReleases?PageNumber={page}&PageSize={size}&dateFrom={from}&dateTo={to}","country":"South Africa","days":7,"pages":6,"title_from":"description","local_time":true,"portal_url":"https://www.etenders.gov.za/Home/opportunities?id=1","attribution":"Source: National Treasury eTenders, open data (PDDL)."}',
 '["tender","rfq","rfp","eoi"]', '["South Africa"]', 'Public OCDS API: ocds-api.etenders.gov.za', 'https://opendatacommons.org/licenses/pddl/1-0/', 'automated', 1, 360, 12,
 'Official source: published by the National Treasury as open data; marked verified_official.', 'Closing times are local (SAST).', '2026-12-24T00:00:00.000Z', '2026-12-24T00:00:00.000Z'),
('src_uk_fts', 'uk-find-a-tender', 'UK government tenders (Find a Tender)', 'UK Cabinet Office', 'https://www.find-tender.service.gov.uk', 'official', 'ocds',
 '{"url":"https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages?limit=40&stages=tender","country":"United Kingdom","pages":3,"notice_url":"https://www.find-tender.service.gov.uk/Notice/{id}","attribution":"Contains public sector information licensed under the Open Government Licence v3.0."}',
 '["tender","rfq","rfp","eoi"]', '["United Kingdom"]', 'Public OCDS API: find-tender.service.gov.uk', 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', 'automated', 1, 360, 12,
 'Official source; marked verified_official.', 'Overseas suppliers may bid for some contracts; matching asks them to confirm.', '2026-12-24T00:00:00.000Z', '2026-12-24T00:00:00.000Z');

INSERT OR IGNORE INTO sources (id, slug, name, owner, website, source_type, connector, config, categories, geography, access_method, terms_url, automation, enabled, refresh_minutes, rate_limit_per_hour, verification_policy, notes, created_at, updated_at)
SELECT 'src_gh_' || b.board, 'employer-' || b.board, b.name || ' careers', b.name, b.site, 'ats', 'greenhouse',
 json_object('board', b.board, 'employer_name', b.name), '["job","internship","graduate_programme","consultancy"]', b.geo,
 'Public Greenhouse job board API', 'https://developers.greenhouse.io/job-board.html', 'automated', 1, 360, 4,
 'Employer''s own careers site; marked verified_ats.', NULL, '2026-12-24T00:00:00.000Z', '2026-12-24T00:00:00.000Z'
FROM (SELECT value->>'board' AS board, value->>'name' AS name, value->>'site' AS site, value->'geo' AS geo FROM json_each('[
  {"board": "oneacrefund", "name": "One Acre Fund", "site": "https://oneacrefund.org", "geo": ["East Africa", "Africa"]},
  {"board": "givedirectly", "name": "GiveDirectly", "site": "https://www.givedirectly.org", "geo": ["Africa", "Remote"]},
  {"board": "moniepoint", "name": "Moniepoint", "site": "https://moniepoint.com", "geo": ["Nigeria", "Kenya", "Remote"]},
  {"board": "raisingthevillage", "name": "Raising The Village", "site": "https://raisingthevillage.org", "geo": ["Uganda", "Canada"]},
  {"board": "acumen", "name": "Acumen", "site": "https://acumen.org", "geo": ["Worldwide"]},
  {"board": "teachforall", "name": "Teach For All", "site": "https://teachforall.org", "geo": ["Remote", "Worldwide"]},
  {"board": "canonical", "name": "Canonical", "site": "https://canonical.com", "geo": ["Remote", "Worldwide"]},
  {"board": "wikimedia", "name": "Wikimedia Foundation", "site": "https://wikimediafoundation.org", "geo": ["Remote", "Worldwide"]},
  {"board": "mozilla", "name": "Mozilla", "site": "https://www.mozilla.org", "geo": ["Remote", "Europe", "North America"]},
  {"board": "gitlab", "name": "GitLab", "site": "https://about.gitlab.com", "geo": ["Remote", "Worldwide"]}
]')) b;

-- Follow more pages so busy periods are not lost between runs.
UPDATE sources SET config = '{"worldwide":true,"rows":100,"pages":3}', updated_at = '2026-12-24T00:00:00.000Z' WHERE id = 'src_worldbank_ea';
UPDATE system_config SET value = '4', updated_at = '2026-12-24T00:00:00.000Z' WHERE key = 'ingestion.max_tasks_per_tick' AND value = '3';
