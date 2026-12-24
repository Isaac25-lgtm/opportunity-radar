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
FROM (
  SELECT 'oneacrefund' AS board, 'One Acre Fund' AS name, 'https://oneacrefund.org' AS site, '["East Africa","Africa"]' AS geo
  UNION ALL SELECT 'givedirectly', 'GiveDirectly', 'https://www.givedirectly.org', '["Africa","Remote"]'
  UNION ALL SELECT 'moniepoint', 'Moniepoint', 'https://moniepoint.com', '["Nigeria","Kenya","Remote"]'
  UNION ALL SELECT 'raisingthevillage', 'Raising The Village', 'https://raisingthevillage.org', '["Uganda","Canada"]'
  UNION ALL SELECT 'acumen', 'Acumen', 'https://acumen.org', '["Worldwide"]'
  UNION ALL SELECT 'teachforall', 'Teach For All', 'https://teachforall.org', '["Remote","Worldwide"]'
  UNION ALL SELECT 'canonical', 'Canonical', 'https://canonical.com', '["Remote","Worldwide"]'
  UNION ALL SELECT 'wikimedia', 'Wikimedia Foundation', 'https://wikimediafoundation.org', '["Remote","Worldwide"]'
  UNION ALL SELECT 'mozilla', 'Mozilla', 'https://www.mozilla.org', '["Remote","Europe","North America"]'
  UNION ALL SELECT 'gitlab', 'GitLab', 'https://about.gitlab.com', '["Remote","Worldwide"]'
) b;

-- Follow more pages so busy periods are not lost between runs.
UPDATE sources SET config = '{"worldwide":true,"rows":100,"pages":3}', updated_at = '2026-12-24T00:00:00.000Z' WHERE id = 'src_worldbank_ea';
UPDATE system_config SET value = '4', updated_at = '2026-12-24T00:00:00.000Z' WHERE key = 'ingestion.max_tasks_per_tick' AND value = '3';
